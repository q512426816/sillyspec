/**
 * verify-code-identity.js — 验证证据的内容身份计算（2026-12-30-verify-plan-dedup-and-reuse FR-04）。
 *
 * 为什么不直接比 commit 哈希 / 审批记账字段：
 * - `codeVersion.head` 旧口径取 `git rev-parse HEAD`——amend/merge 重放只改提交元信息（提交哈希变、
 *   代码树内容不变）仍会被判漂移而全量重跑。改取 `git rev-parse HEAD^{tree}`（内容树指纹）：
 *   文件内容/路径/模式完全一致 → tree 相同 → 不判漂移；内容真变 tree 必变（fail-closed 仍失效）。
 * - v3 `anchorHash` 旧口径 = sha256(JSON.stringify(spec_baseline)) 整对象——重新批准时
 *   recorded_at/recorded_by/source 等审批记账字段变化（design 内容与验证计划均未变）也会使
 *   验证证据失效重跑。改取设计语义字段（design_sha256 + blocks + order）的稳定哈希：
 *   设计内容变仍漂移失效，记账字段变不失效。
 */
import { createHash } from 'node:crypto'
import { gitQuiet } from './git-helper.js'

const sha256Hex = (text) => createHash('sha256').update(text).digest('hex')

/** 稳定 JSON（对象键排序）——语义锚哈希不受对象键插入序影响。 */
function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null)
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  const keys = Object.keys(v).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`
}

/**
 * 代码树内容指纹：`git rev-parse HEAD^{tree}` 的 40/64 位 hex；git 不可用/解析失败 → null（fail-closed）。
 * @param {{ cwd?: string }} opts
 * @returns {string|null}
 */
export function computeCodeTreeHash({ cwd = '' } = {}) {
  const raw = gitQuiet(cwd || process.cwd(), ['rev-parse', 'HEAD^{tree}'])
  if (typeof raw !== 'string') return null
  const h = raw.trim()
  return /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(h) ? h : null
}

/**
 * 设计语义锚：只取 spec_baseline 的设计语义字段（design_sha256 / blocks / order），
 * 不含 recorded_at / recorded_by / source 等审批记账字段；非对象 → null。
 * @param {object|null|undefined} specBaseline
 * @returns {string|null}
 */
export function semanticAnchorHash(specBaseline) {
  if (!specBaseline || typeof specBaseline !== 'object') return null
  return sha256Hex(stableStringify({
    design_sha256: specBaseline.design_sha256 ?? null,
    blocks: specBaseline.blocks ?? null,
    order: specBaseline.order ?? null,
  }))
}
