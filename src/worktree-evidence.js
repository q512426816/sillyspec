/**
 * worktree 证据视图单源（2026-12-28-mm-t3-worktree-evidence task-01，D-003@v1 / D-006@v1 / D-008@v1）
 *
 * 两件事的单一来源：
 *
 * 1. 证据起点解析 resolveWorktreeBase(meta, { consumer, authorized })
 *    - 默认返回原锚点链 baselineCommit > actualBaseHash > baseHash（与各消费者既有内联
 *      优先级一致），返回 { base, source }；空 meta / 字段全缺 → { base: null, source: null }。
 *    - 仅当 consumer ∈ EVIDENCE_CONSUMERS 且 authorized === true 且 meta.evidenceBase 为
 *      合法 40 位 sha 时返回 evidenceBase（source: 'evidenceBase'）。
 *    - 非白名单 consumer 即使 authorized: true 也不生效（fail-closed）。
 *    - apply / cleanup / 交付基线路径 MUST NOT 读 evidenceBase（结构隔离，R-01）。
 *
 * 2. 统一交付过滤 classifyDeliverablePath / filterDeliverableFiles
 *    - 排除：.sillyspec/changes/、.sillyspec/.runtime/、.sillyspec/quicklog/、meta.json、
 *      meta.json.bak-*（setBase 备份模式）、platform 档工具脚手架（isPlatformScaffold）。
 *    - 保留：.sillyspec/docs/、合法项目文档与未知语言文件（不做语言白名单过滤）。
 *    - 仅剩元数据或备份时过滤后为空 → 不判有交付。
 *
 * 依赖边界：本模块不 import worktree.js / worktree-apply.js（防环）——platform 档识别在
 * 此单源定义，worktree-apply.js 的 classifyToolScaffold 复用 isPlatformScaffold。
 */

/**
 * 白名单：允许在显式 authorized 下读 meta.evidenceBase 的证据消费者。
 * 仅证据校验面（verify-postcheck）入列；其余消费者一律走原锚点链（fail-closed）。
 */
export const EVIDENCE_CONSUMERS = Object.freeze(['verify-postcheck'])

/** 40 位十六进制 git sha（小写/大写均收） */
const SHA40_RE = /^[0-9a-f]{40}$/i

/** setBase 备份文件模式（旧实现在 worktree 根写 meta.json.bak-set-base-<ts>） */
const META_BACKUP_RE = /^meta\.json\.bak-/

/** 锚点链：baselineCommit 优先于 actualBaseHash 优先于 baseHash（既有内联优先级原样） */
const BASE_CHAIN = ['baselineCommit', 'actualBaseHash', 'baseHash']

/**
 * 解析 worktree 证据起点（锚点）。
 *
 * @param {object|null|undefined} meta worktree meta.json 内容（可为空/缺字段）
 * @param {{ consumer?: string|null, authorized?: boolean }} [opts]
 * @returns {{ base: string|null, source: 'baselineCommit'|'actualBaseHash'|'baseHash'|'evidenceBase'|null }}
 */
export function resolveWorktreeBase(meta, { consumer = null, authorized = false } = {}) {
  const m = (meta && typeof meta === 'object') ? meta : {}
  if (authorized === true && typeof consumer === 'string' && EVIDENCE_CONSUMERS.includes(consumer)) {
    const eb = m.evidenceBase
    if (typeof eb === 'string' && SHA40_RE.test(eb)) {
      return { base: eb, source: 'evidenceBase' }
    }
  }
  for (const source of BASE_CHAIN) {
    const v = m[source]
    if (typeof v === 'string' && v !== '') return { base: v, source }
  }
  return { base: null, source: null }
}

/**
 * platform 档工具脚手架识别单源（classifyToolScaffold 的 platform 档）：
 * 绝无交付语义、回放反而有害的 CLI/平台设施文件。
 *   - .worktrees/：嵌套 worktree 目录
 *   - .sillyspec-platform 系根标记文件（含 -cleaned / -managed / .json 变体）
 *   - .sillyspec/knowledge/：CLI 自维护知识库
 *   - .sillyspec/local.yaml：机器本地配置
 *
 * @param {string} f 仓库根相对路径（正/反斜杠均收，内部归一再判）
 * @returns {boolean}
 */
export function isPlatformScaffold(f) {
  const p = String(f || '').replace(/\\/g, '/')
  if (!p) return false
  return p.startsWith('.worktrees/')
    || /^\.sillyspec-platform(?:-cleaned|-managed)?(?:\.json)?$/.test(p)
    || p.startsWith('.sillyspec/knowledge/')
    || p === '.sillyspec/local.yaml'
}

/**
 * 交付路径分类单源。
 *
 * @param {string} path 仓库根相对路径
 * @returns {'deliverable'|'excluded'}
 */
export function classifyDeliverablePath(path) {
  const p = String(path || '').replace(/\\/g, '/')
  if (!p) return 'deliverable'
  if (
    p.startsWith('.sillyspec/changes/') ||
    p.startsWith('.sillyspec/.runtime/') ||
    p.startsWith('.sillyspec/quicklog/') ||
    p === 'meta.json' ||
    META_BACKUP_RE.test(p) ||
    isPlatformScaffold(p)
  ) return 'excluded'
  return 'deliverable'
}

/**
 * 过滤出可交付文件列表（交付面消费统一入口）。
 *
 * @param {string[]} files
 * @returns {string[]}
 */
export function filterDeliverableFiles(files) {
  return (Array.isArray(files) ? files : []).filter(f => classifyDeliverablePath(f) === 'deliverable')
}
