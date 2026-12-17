/**
 * overlap-detect.js — 活跃变更 target-file 声明重叠检测（2026-10-28-overlap-route）
 *
 * 定位：同 target-file 并行的事前路由信号——落地侧机器已厚（worktree apply --3way 三方
 * 合并、main-repo.lock 全仓串行、guard 相交预检、base 漂移 re-anchor），缺的是干活期的
 * 「两个活跃变更声明了同一文件」检测：重叠拖到落地才撞见，错失把后到者分流进 worktree
 * 的窗口。本模块只做检测与呈现（advisory），不做调度不做阻断——「不是禁止，是分流」。
 *
 * 机制：声明加载单一源复用 foreign-declared.loadOwnDeclaredSet（design §6 文件变更
 * 清单 ∪ task 卡 allowed_paths/target_files，quick 会话 guard 形态），构建文件→变更集
 * 反查表，声明同一文件的变更数 ≥2 即重叠条目。瞬时快照零持久状态；归档（目录移入
 * changes/archive/）天然退出反查表。
 *
 * 消费面：sillyspec overlap 仓级查询动词；flow verify-drafts 通过分支的路由 advisory。
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { loadOwnDeclaredSet } from './foreign-declared.js'
import { gitQuiet } from './git-helper.js'

/**
 * 检测活跃变更间的 target-file 声明重叠。
 * @param {{cwd?: string, specBase?: string}} opts 二选一（specBase 优先）
 * @returns {Array<{file: string, changes: string[]}>} file 正斜杠归一、changes 字典序、
 *   条目按 file 排序；无重叠返回 []。任何读取失败 fail-open（该变更空集），绝不抛出。
 */
export function detectDeclaredOverlaps({ cwd, specBase } = {}) {
  const base = specBase || join(cwd || process.cwd(), '.sillyspec')
  const runtimeRoot = join(base, '.runtime')
  let names = []
  try {
    names = readdirSync(join(base, 'changes'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== 'archive')
      .map((e) => e.name)
      // 2026-12-10-archived-residual-overlap-false-positive：归档流程是「复制到
      // archive 而非移走原目录」——残留目录在场不等于活跃，archive/<名>/ 正本
      // 在场即已收口，退出反查表（头注释「归档天然退出」的假设按实际流程修正；
      // 2026-12-10 实证 5 个已归档变更的残留被误报「重叠路由」）。
      .filter((name) => !existsSync(join(base, 'changes', 'archive', name)))
  } catch {
    return [] // 无 changes/ 目录：零活跃变更
  }
  const byFile = new Map()
  for (const name of names) {
    const own = loadOwnDeclaredSet(base, runtimeRoot, name) // 内部 fail-open：解析失败空集
    if (!own || own.size === 0) continue
    for (const f of own) {
      if (!byFile.has(f)) byFile.set(f, new Set())
      byFile.get(f).add(name)
    }
  }
  const overlaps = []
  for (const [file, changes] of byFile) {
    if (changes.size >= 2) overlaps.push({ file, changes: [...changes].sort() })
  }
  return overlaps.sort((a, b) => a.file.localeCompare(b.file))
}

/**
 * 指定变更的重叠路由提示文案（verify-drafts 通过分支钩子用）。
 * @returns {string|null} null=该变更无重叠（调用方零输出）；有则返回一行提示
 *   （分流建议 + 落地序列 + 详查指引）。纯函数：检测异常由上层 try/catch fail-open。
 */
export function overlapAdvisoryFor(changeName, { cwd, specBase } = {}) {
  const name = String(changeName || '')
  if (!name) return null
  const mine = detectDeclaredOverlaps({ cwd, specBase }).filter((o) => o.changes.includes(name))
  if (mine.length === 0) return null
  const others = [...new Set(mine.flatMap((o) => o.changes).filter((c) => c !== name))].join('、')
  const files = mine.slice(0, 3).map((o) => `${o.file}←${o.changes.join(',')}`).join('；') + (mine.length > 3 ? ` 等 ${mine.length} 个` : '')
  return `⚠️ [重叠路由] 本变更与活跃变更 ${others} 声明了相同文件（${files}）——并行改同一文件是冲突地带，建议其一转 worktree 形态（sillyspec worktree apply <名>）；落地序列：先落地干净进、后落地 apply --3way 三方合并（并发由 main-repo.lock 串行）。详见 sillyspec overlap`
}

/**
 * 兄弟子包对集成分支已交付面的重叠检测（T2 2026-12-16-sillyspec-worktree-target-branch task-05，
 * R10-e-T2 / D-008@v1 / D-014@v1）：
 *   已交付面 = git diff --name-only <branches[repo].base>..<branch>（沙加：branch 相对账本 base 的 diff 面）；
 *   声明面   = 活跃受管子包（有 master-ownership.json，未归档）design 文件清单/声明（loadOwnDeclaredSet）。
 * 输出 { overlaps: [{ path, children: [childId...] }], warnings: [] }。读取失败 fail-open（warnings 留痕）。
 * @param {{cwd?: string, specBase?: string, branch?: string}} opts
 */
export function detectOverlapsAgainstBranch({ cwd, specBase, branch } = {}) {
  const root = cwd || process.cwd()
  const base = specBase || join(root, '.sillyspec')
  const runtimeRoot = join(base, '.runtime')
  const warnings = []
  const empty = { overlaps: [], warnings }
  if (!branch || typeof branch !== 'string') {
    throw new Error('overlap --against 需要 branch 参数（sillyspec/master/<parentId> 形态）')
  }
  // 账本 base 锚（master-branch.json：优先从 branch 名字解析 parentId，找不到则扫 changes/ 下的账本）
  let ledgerBase = null
  const m = /^sillyspec\/master\/(.+)$/.exec(branch)
  const candidates = []
  if (m) candidates.push(join(base, 'changes', m[1].split('/')[0], 'master-branch.json'))
  try {
    for (const e of readdirSync(join(base, 'changes'), { withFileTypes: true })) {
      if (e.isDirectory() && e.name !== 'archive') candidates.push(join(base, 'changes', e.name, 'master-branch.json'))
    }
  } catch { /* 无 changes/ → 继续 */ }
  for (const p of candidates) {
    if (!existsSync(p)) continue
    try {
      const j = JSON.parse(readFileSync(p, 'utf8'))
      const rec = Array.isArray(j?.branches) ? j.branches.find((b) => b && b.name === branch) : null
      if (rec && typeof rec.base === 'string' && rec.base) { ledgerBase = rec.base; break }
    } catch { /* 跳过损坏账本 */ }
  }
  let baseRef = ledgerBase
  if (!baseRef) {
    baseRef = gitQuiet(root, ['merge-base', 'HEAD', branch])
    if (baseRef) warnings.push(`账本未记录 ${branch} 的 base——回退用 merge-base(${baseRef.slice(0, 8)}) 作已交付面锚`)
  }
  if (!baseRef) { warnings.push(`无法解析 ${branch} 的已交付面锚（分支不存在或账本缺失）`); return empty }
  const diffRaw = gitQuiet(root, ['diff', '--name-only', `${baseRef}..${branch}`])
  if (diffRaw === null) { warnings.push(`git diff ${baseRef.slice(0, 8)}..${branch} 失败（分支/commit 不可达）`); return empty }
  const delivered = new Set(String(diffRaw).split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean))
  if (delivered.size === 0) return empty
  // 活跃受管子包：changes/ 下非 archive 且无 archive/<name> 正本（复制形态归档退出），须有 master-ownership.json
  let names = []
  try {
    names = readdirSync(join(base, 'changes'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== 'archive')
      .map((e) => e.name)
      .filter((name) => !existsSync(join(base, 'changes', 'archive', name)))
  } catch { return empty }
  const byFile = new Map()
  for (const name of names) {
    const ownMeta = join(base, 'changes', name, 'master-ownership.json')
    if (!existsSync(ownMeta)) continue
    let childId = name
    try { const o = JSON.parse(readFileSync(ownMeta, 'utf8')); if (o && typeof o.childId === 'string' && o.childId) childId = o.childId } catch { /* 归属文件损坏 → 用目录名兜底 */ }
    const own = loadOwnDeclaredSet(base, runtimeRoot, name)
    if (!own || own.size === 0) continue
    for (const f of own) {
      const norm = String(f).replace(/\\/g, '/')
      if (!delivered.has(norm)) continue
      if (!byFile.has(norm)) byFile.set(norm, new Set())
      byFile.get(norm).add(childId)
    }
  }
  const overlaps = [...byFile.entries()]
    .map(([path, set]) => ({ path, children: [...set].sort() }))
    .sort((a, b) => a.path.localeCompare(b.path))
  return { overlaps, warnings }
}

export default { detectDeclaredOverlaps, overlapAdvisoryFor, detectOverlapsAgainstBranch }
