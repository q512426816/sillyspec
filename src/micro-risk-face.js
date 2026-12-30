/**
 * micro-risk-face.js — micro 升档前置判定的低成本「可信变更面」单一源（2026-12-30-micro-escalation-precheck-recovery FR-01）。
 *
 * 为什么需要：真实案例 2026-12-30-rewrite-agents-instruction-template 在 micro 收口先花 101s 跑完 ledger 实测
 * （77.8s）与 patch 冻结（10.7s），才在最终 risk-recheck 被判 touches_test_files 升档。既有前置预检只算越界。
 * 本模块把「最终冻结才拿得到的输入」以低成本提前算出：文件清单直接复用 flow-preflight 已计算好的 freeze
 * 对象（与最终 filterCommittedFace/collectFreezeFiles/--freeze-dirty 折入规则同源），diff 文本用与最终冻结
 * 同一组构建器（buildOwnHunkPatch / buildFrozenPatch）只为变更面文件生成——不做 numstat、scope-audit、
 * 整包 change-patch.json 冻结、ownership digest 等昂贵步骤。评估规则不在本模块，消费方把
 * `{ files, diffText, patchUnavailable }` 喂给同一个 evaluateMicroEscalation（前置与最终同函数同输入定义）。
 *
 * 纯读零写盘；失败返回 ok:false + patchUnavailable:true（消费方按 patch_unavailable 保守升档）。
 */
import { createHash } from 'node:crypto'
import { gitQuiet } from './git-helper.js'
import { buildFrozenPatch } from './scope-audit.js'
import { buildOwnHunkPatch } from './change-ownership.js'

const sha256Hex = (s) => createHash('sha256').update(String(s)).digest('hex')
const toPosix = (p) => String(p || '').replace(/\\/g, '/')
/** 冻结留痕件排除（与 flow.js patch 子步 ownFiles 过滤同口径——上一轮留痕件不自嵌入新 patch）。 */
const TRACE_ARTIFACT_RE = /(?:change\.patch|change-patch\.json|scope-audit\.json|scope-audit\.patch)$/

/** 变更面指纹：文件清单（去重排序）+ diff 文本哈希，任一变化即不同。 */
export function hashMicroFace({ files = [], diffText = '' } = {}) {
  const list = [...new Set((Array.isArray(files) ? files : []).map(toPosix).filter(Boolean))].sort()
  return sha256Hex(JSON.stringify({ files: list, diffSha: sha256Hex(String(diffText || '')) }))
}

/**
 * 构建低成本可信变更面。
 * @param {{
 *   cwd: string,
 *   baseline: string,
 *   ownership?: object|null,
 *   freeze?: { files?: string[], dirtyAdded?: string[], dirtyWarned?: string[] }|null,
 *   freezeDirty?: boolean,
 * }} opts freeze=flow-preflight.collectCloseoutPreflight 返回的 face（同一次收口已算好的冻结面，零额外 git 调用）
 * @returns {{ files: string[], diffText: string, fingerprint: string|null, ok: boolean, patchUnavailable: boolean, degraded?: string }}
 */
export function buildMicroCheapFace({ cwd, baseline, ownership = null, freeze = null, freezeDirty = false } = {}) {
  const empty = { files: [], diffText: '', fingerprint: null, ok: false, patchUnavailable: false }
  if (!cwd || typeof baseline !== 'string' || !baseline.trim() || !freeze || !Array.isArray(freeze.files)) return empty
  let files = [...new Set(freeze.files.map(toPosix).filter(Boolean))]
  let dirtyAdded = [...new Set((Array.isArray(freeze.dirtyAdded) ? freeze.dirtyAdded : []).map(toPosix).filter(Boolean))]
  // --freeze-dirty 折入（与 flow.js patch 子步同款：dirtyWarned 非 .sillyspec 路径并入冻结面与工作树口径集）
  const dirtyWarned = Array.isArray(freeze.dirtyWarned) ? freeze.dirtyWarned : []
  if (freezeDirty === true && dirtyWarned.length > 0) {
    const extra = dirtyWarned.filter((f) => typeof f === 'string' && f && !f.startsWith('.sillyspec/')).map(toPosix)
    if (extra.length > 0) {
      files = [...new Set([...files, ...extra])]
      dirtyAdded = [...new Set([...dirtyAdded, ...extra])]
    }
  }
  files = files.filter((f) => f && !TRACE_ARTIFACT_RE.test(f))
  if (files.length === 0) return { files: [], diffText: '', fingerprint: hashMicroFace({ files: [], diffText: '' }), ok: true, patchUnavailable: false }
  const worktreeSet = new Set(dirtyAdded.filter((f) => files.includes(f)))
  const committedFace = files.filter((f) => !worktreeSet.has(f))
  let diffText = ''
  let buildFailed = false
  try {
    const head = String(gitQuiet(cwd, ['rev-parse', 'HEAD']) || '').trim() || null
    if (committedFace.length > 0) {
      let committedDiff = null
      if (ownership && ownership.legacyFallback !== true) {
        try {
          const o = buildOwnHunkPatch({ cwd, baseline, head, files: committedFace, ownership, gitFn: (args) => gitQuiet(cwd, args, { trim: false }) })
          committedDiff = o.patchText || ''
        } catch { committedDiff = buildFrozenPatch(cwd, committedFace, { baseRef: baseline, headRef: head }) }
      } else {
        committedDiff = buildFrozenPatch(cwd, committedFace, { baseRef: baseline, headRef: head })
      }
      if (committedDiff === null) buildFailed = true
      else if (committedDiff) diffText = committedDiff
    }
    if (worktreeSet.size > 0) {
      const worktreeDiff = buildFrozenPatch(cwd, [...worktreeSet], { baseRef: baseline })
      if (worktreeDiff === null) buildFailed = true
      else if (worktreeDiff) diffText = [diffText, worktreeDiff].filter(Boolean).join('\n')
    }
  } catch { buildFailed = true }
  const patchUnavailable = Boolean(buildFailed || !diffText)
  const fingerprint = hashMicroFace({ files, diffText })
  return {
    files,
    diffText,
    fingerprint,
    ok: !patchUnavailable,
    patchUnavailable,
    ...(patchUnavailable ? { degraded: buildFailed ? 'diff_build_failed' : 'diff_empty' } : {}),
  }
}

export default { buildMicroCheapFace, hashMicroFace }
