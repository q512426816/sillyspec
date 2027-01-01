/**
 * 变更范围对账纯函数模块（变更 2026-09-10-change-scope-audit task-01，design §总体方案 Wave 1）。
 *
 * 「计划改动 × 实际改动」机械对账的单一数据源（D-003 同源）：scope-audit 命令（task-03）与
 * execute --done / archive --confirm / quick --done 三处注入（task-04 至 task-06；原 verify --done 注入点随阶段退役）
 * 全部只 import 本模块三个导出，禁止各自实现采集。
 *
 * 双模式自动判定（design 接口定义）：
 *   - quick：changeName 匹配 quick-<8hex> 且 locateQuickSessionGuard 命中 → 重跑
 *     auditQuickCompletion 同款窗口归属（baseline 剔除/他者退栈/软归属），行数对未提交
 *     工作区采集（git diff HEAD --numstat + untracked wc-l），baseAnchor='quick-window:<id>'。
 *   - full-flow：resolveReconcileActualFiles（verify-postcheck.js，task-02 已 export+baseAnchor）
 *     出实际文件集与 diff 基点锚；计划侧解析 design.md 文件清单复用 change-list.js（零自研）。
 *
 * 行数三档（D-002）：tracked → numstat；untracked 新文件 → wc-l 记全 + 行；binary（numstat
 * 两列 '-'）→ additions/deletions=null。三态（full-flow）：planned / unplanned / untouched。
 *
 * quick 画像出口（2026-09-14-quick-exit-tiered-gates task-03，FR-04 / D-008）：quick 模式结果
 * 增量携带 gateProfile（实时态透传 auditQuickCompletion 挂的 review.gateProfile，不重复计算；
 * 冻结重放态透传 quicklog/patches 记录冻结值，旧记录按 rows 清单重算），表格出口按存在性
 * 追加 [gate] 画像段、--json 出口随结果对象序列化——画像的独立可重放出口与阈值校准数据源。
 * 既有三态对账表/归属表/--file 出口与返回字段语义零变化（gateProfile 为增量字段）。
 *
 * 全 advisory（D-006）：不抛错阻断、不写门禁状态；任何异常 catch 后并入 degradedReason。
 * 纯读：不落盘、不改 guard/进度库。Windows 路径 \\→/ 归一，ESM-only，零新依赖。
 *
 * 跨仓分仓真实对账（2026-09-20 scope-audit-cross-repo task-02，design Wave 2）：full-flow
 * 非预执行形态下，计划侧跨仓条目（parseFileChangeListDetailed 的 .repo 标注）按 repoKey 分
 * 组调 collectRepoActual 共享内核（cross-repo-reconcile.js，task-01 单一真相源）在该仓取
 * actual——跨仓行从 v1 恒 untouched（⊘ 本表不含）升级为真实三态 + 行数 + crossRepo 归属；
 * 信封增量 repos[]（main 首位 + 各仓锚点/三态计数/degraded 态，--json 契约 v2 平台消费面）。
 * degraded 仓退 v1 ⊘ 形态不炸主仓表；预执行形态不调内核（跨仓行保持清单形态）。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { runtimeStatePath } from './runtime-paths.js'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { locateQuickSessionGuard, auditQuickCompletion, resolveRuntimeRoot, collectOtherQuickSessionDeclarations, ancestorSpecDirs, isQuickMetadata } from './run/shared.js'
import { computeGateProfile, resolveGateThresholds } from './quick-gate-profile.js'
import { loadSpanRiskPatternsAllProjects } from './span-risk-surface.js'
import { safeGit, unquoteGitPath } from './git-helper.js'
import { parseFileChangeListDetailed, pathMatches } from './change-list.js'
import { classifyToolScaffold, filterDeliverableFiles } from './worktree-apply.js'
// 锚点解析单源（2026-12-28-mm-t3-worktree-evidence task-04）：scope-audit 非证据校验面——
// 不授权读 evidenceBase（默认原锚点链，fail-closed）
import { resolveWorktreeBase } from './worktree-evidence.js'
import { isToolGovernancePath } from './flow-parity.js'
import { parseRepoRegistry } from './stages/plan-postcheck.js'
// 跨仓 per-repo 采集共享内核（2026-09-20 scope-audit-cross-repo task-02 消费 task-01 产物）。
// 无环确认：cross-repo-reconcile 的静态依赖链（git-helper/plan-postcheck/worktree-apply/
// task-review 及其传递闭包）不 import 本模块——内核绝不 import scope-audit（评审 G3 定稿）。
import { collectRepoActual } from './cross-repo-reconcile.js'
import { _readWorktreeMeta } from './contract-matrix.js'

/** quick 会话 id 形态（与 run/command.js :652 QUICK_SID_RE 同款——crypto.randomUUID 前 8 hex） */
const QUICK_SID_RE = /^quick-[0-9a-f]{8}$/

/** 归一：git/porcelain/numstat 产物与调用方入参统一正斜杠（Windows 兼容） */
function toPosix(p) {
  return String(p || '').replace(/\\/g, '/')
}

/**
 * numstat rename 路径提取：`old => new`（整段）或 `prefix/{old => new}/suffix`（花括号折叠）
 * 两种形态都取 rename 后的新路径；非 rename 原样返回。
 * @param {string} raw numstat 第三列原文
 * @returns {string}
 */
function extractRenameTarget(raw) {
  const brace = raw.match(/^(.*)\{([^{}]*)=>([^{}]*)\}(.*)$/)
  if (brace) {
    // git 花括号形态 `src/{old => new}.js`：组3 带前导对齐空格须剥（审查 C-F03——
    // 不剥则拼出 `src/ new.js` 键错，改名文件落 untracked wc-l 档记成整文件新增）
    const merged = brace[1] + brace[3].replace(/^ /, '') + brace[4]
    return merged.replace(/\/{2,}/g, '/')
  }
  const arrow = raw.indexOf(' => ')
  if (arrow >= 0) return raw.slice(arrow + 4).trim()
  return raw
}

/**
 * wc -l 语义计行（untracked 新文件档）：统计 \n 字符数，末行无换行符也计一行（逻辑行口径，
 * advisory 展示够用）。0x0A 在合法 UTF-8 多字节序列中不出现，String 解码后计数等价于字节扫描。
 * 读失败返回 null（不出伪数据）。
 * @param {string} absPath
 * @returns {number|null}
 */
function countLinesOnDisk(absPath) {
  try {
    const buf = readFileSync(absPath)
    if (buf.length === 0) return 0
    const text = buf.toString('utf8')
    let n = 0
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++
    return text.charCodeAt(text.length - 1) === 10 ? n : n + 1
  } catch {
    return null
  }
}

/**
 * 行数三档采集（quick 与 full-flow 共用，D-002 / R-03 单次 git 调用非逐文件）。
 *
 *   - tracked 改动：`git diff --numstat <baseRef>` 单次调用（不带 pathspec：数百文件 pathspec
 *     会超 Windows CreateProcess 命令行长度上限，全量输出后按 paths 过滤等价且更稳）。
 *   - numstat 不含 untracked：paths 中不在 numstat 输出的文件按盘上存在性走 wc-l 档
 *     （additions=全 + 行 / deletions=0 / kind='new'）或 deleted 兜底（0/0）。
 *   - binary（numstat 两列 '-'）：additions/deletions=null，kind='binary'。
 *   - numstat 命中且盘上已不存在 → kind='deleted'（tracked 删除）；存在 → 'modified'。
 *
 * 降级：baseRef 缺失 / git 调用失败 → 空 Map（调用方按「行数列不可得」降级，不出伪数据）。
 *
 * @param {string} cwd git 调用与文件读取根（仓库根；full-flow 形态 A 传 worktree 根）
 * @param {string[]} paths 仓库根相对路径（反斜杠自动归一）
 * @param {{ baseRef?: string }} [opts] diff 基点（full-flow=baseAnchor hash；quick='HEAD'）
 * @returns {Map<string, {additions: number|null, deletions: number|null, kind: 'binary'|'new'|'modified'|'deleted'}>}
 */
export function collectNumstatByPath(cwd, paths, { baseRef } = {}) {
  const result = new Map()
  const wanted = [...new Set((Array.isArray(paths) ? paths : []).map(toPosix).filter(Boolean))]
  if (!cwd || wanted.length === 0 || !baseRef) return result

  const numstatIndex = new Map()
  const r = safeGit(cwd, ['diff', '--numstat', baseRef], { timeout: 30 * 1000 })
  if (!r.error && typeof r.value === 'string') {
    for (const line of r.value.split('\n')) {
      if (!line) continue
      const cols = line.split('\t')
      if (cols.length < 3) continue
      const additions = cols[0]
      const deletions = cols[1]
      const rawPath = cols.slice(2).join('\t')
      const path = toPosix(extractRenameTarget(rawPath.trim()))
      if (!path) continue
      if (additions === '-' && deletions === '-') {
        numstatIndex.set(path, { additions: null, deletions: null, kind: 'binary' })
      } else {
        const a = /^\d+$/.test(additions) ? Number(additions) : null
        const d = /^\d+$/.test(deletions) ? Number(deletions) : null
        // kind 由 addedSet/deletedSet 精判（下方采集），先占位 modified
        numstatIndex.set(path, { additions: a, deletions: d, kind: 'modified' })
      }
    }
  }

  // 相对基点的新增/删除集合（kind 精判：已提交/已暂存的新 tracked 文件 numstat 命中但语义是
  // 'new' 档）。固定常数次 git 调用（非逐文件，R-03 不破坏）；失败 → 空 Set 走盘面兜底。
  const listedSet = (filter) => {
    const out = new Set()
    const lr = safeGit(cwd, ['diff', '--name-only', '--diff-filter=' + filter, baseRef], { timeout: 30 * 1000 })
    if (!lr.error && typeof lr.value === 'string') {
      for (let p of lr.value.split('\n')) {
        p = toPosix(p.replace(/^"|"$/g, '').trim())
        if (p) out.add(p)
      }
    }
    return out
  }
  const addedSet = listedSet('A')
  const deletedSet = listedSet('D')

  for (const [path, entry] of numstatIndex) {
    if (entry.kind === 'binary') continue
    if (addedSet.has(path)) entry.kind = 'new'
    else if (deletedSet.has(path)) entry.kind = 'deleted'
    else entry.kind = existsSync(join(cwd, path)) ? 'modified' : 'deleted'
  }

  for (const p of wanted) {
    const hit = numstatIndex.get(p)
    if (hit) { result.set(p, hit); continue }
    // numstat 不含 untracked（git diff 只看 tracked）：盘上存在 → 新文件 wc-l 档；不存在 → 删除兜底
    if (existsSync(join(cwd, p))) {
      const lines = countLinesOnDisk(join(cwd, p))
      result.set(p, { additions: lines, deletions: 0, kind: 'new' })
    } else {
      result.set(p, { additions: 0, deletions: 0, kind: 'deleted' })
    }
  }
  return result
}

/**
 * QUICKLOG 是否已落该会话条目（「quick 已提交」降级判定）：guard.quicklogId 在
 * <specBase>/quicklog/*.md 中有条目头（`## <qlId> | ...`，quicklog.js allocateQuicklogEntry 契约）。
 * @param {string} guardSpecBase guard 锚定的 spec 根（locateQuickSessionGuard 产物）
 * @param {string|null} qlId guard.quicklogId
 * @returns {boolean}
 */
function quicklogHasEntry(guardSpecBase, qlId) {
  if (!guardSpecBase || !qlId) return false
  const dir = join(guardSpecBase, 'quicklog')
  let files
  try {
    files = readdirSync(dir).filter(f => f.endsWith('.md'))
  } catch {
    return false
  }
  const marker = `## ${qlId} `
  for (const f of files) {
    try {
      if (readFileSync(join(dir, f), 'utf8').includes(marker)) return true
    } catch { /* 单文件读失败跳过 */ }
  }
  return false
}

/** 三态行数兜底档（baseAnchor=null / numstat 不可得时）：不出伪行数，kind 从盘面可判则判 */
function degradedStat(root, path) {
  return { additions: null, deletions: null, kind: existsSync(join(root, path)) ? 'modified' : 'deleted' }
}

/**
 * 变更目录解析（活跃 → 归档两形态）：归档后目录在 changes/archive/<名>/，计划侧 design.md
 * 与「已归档」判定都从这里取（quick-8aa52289：归档变更 scope-audit 可查）。
 * @returns {{ dir: string, archived: boolean }|null}
 */
function resolveChangeDir(sb, changeName) {
  const active = join(sb, 'changes', changeName)
  if (existsSync(active)) return { dir: active, archived: false }
  const archived = join(sb, 'changes', 'archive', changeName)
  if (existsSync(archived)) return { dir: archived, archived: true }
  return null
}

/**
 * diff 执行根解析（computeFullFlowAudit 行数采集与 getFileDiff 单文件 diff 共用，防双实现）：
 * 形态 A（worktree 存活）→ worktree 工作树（改动在那、主仓工作树不是对比面）；其余 → cwd。
 */
function resolveDiffRoot(sb, changeName, form, cwd) {
  if (form === 'worktree') {
    try {
      // 双根读取（坑 platform-dual-root-form-misjudge）：平台模式 sb=specRoot 时项目侧
      // .sillyspec 的 meta 读不到 → worktree 根错落 cwd。_readWorktreeMeta 双候选（contract-matrix
      // 既有样板，gitDir 已含 worktreePath/mode 判定）。
      const found = _readWorktreeMeta(sb || null, cwd, changeName)
      if (found) return found.gitDir
    } catch { /* 读失败 → cwd 兜底（advisory） */ }
  }
  return cwd
}

/**
 * 收口时点快照读取（归档记录态数据源）：结构即 computeFullFlowAudit 返回值 + savedAt。
 * 读取链（2026-10-09-close-trace-single-set）：变更目录 change-patch.json 的 scopeAudit
 * 子对象（单套新形态——顶级 patchSha256/patchStatus/savedAt 原位注入返回值，下游回放
 * 注记与 getFileDiff 防篡改锚口径不变）→ 旧 scope-audit.json（存量归档）→ .runtime/
 * scope-audit-<change>.json（更早存量兼容）→ null（调用方降级，不出伪数据）。
 */
function readScopeSnapshot(changeDir, runtimeRoot, changeName) {
  if (changeDir) {
    try {
      const merged = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
      if (merged && typeof merged === 'object' && merged.scopeAudit && typeof merged.scopeAudit === 'object'
        && Array.isArray(merged.scopeAudit.rows)) {
        return {
          ...merged.scopeAudit,
          ...(merged.patchSha256 ? { patchSha256: merged.patchSha256 } : {}),
          ...(merged.patchStatus ? { patchStatus: merged.patchStatus } : {}),
          ...(merged.savedAt ? { savedAt: merged.savedAt } : {}),
        }
      }
    } catch { /* 新形态缺失/损坏 → 旧名兜底 */ }
    try {
      const snap = JSON.parse(readFileSync(join(changeDir, 'scope-audit.json'), 'utf8'))
      if (snap && typeof snap === 'object' && Array.isArray(snap.rows)) return snap
    } catch { /* 缺失/损坏 → 下一源 */ }
  }
  try {
    const snap = JSON.parse(readFileSync(runtimeStatePath(runtimeRoot, `scope-audit-${changeName}.json`), 'utf8'))
    if (snap && typeof snap === 'object' && Array.isArray(snap.rows)) return snap
  } catch { /* 缺失/损坏 → null */ }
  return null
}

/**
 * flow done 冻结记录读取（2026-10-07-scope-audit-thin-patch-replay）：change-patch.json 是
 * thin 轻量变更 flow done 时点冻结的归属面（files/baseline/head/totals/patchSha256）——thin
 * 通道不落 execute --done 快照，本件即其对账级冻结记录。缺 json / files 非数组 → null
 * （调用方回退实时开放区间，不出伪数据）。
 */
function readChangePatchMeta(changeDir) {
  if (!changeDir) return null
  try {
    const meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
    if (meta && typeof meta === 'object' && Array.isArray(meta.files)) return meta
  } catch { /* 缺失/损坏 → null */ }
  return null
}

/**
 * 冻结 patch 正文读取（thin 回放数据源）：变更目录 change.patch；缺失/空 → null。
 * @returns {string|null}
 */
function readChangePatchText(changeDir) {
  if (!changeDir) return null
  try {
    const text = readFileSync(join(changeDir, 'change.patch'), 'utf8')
    return text && text.trim() ? text : null
  } catch { return null }
}

/**
 * `diff --git a/<旧> b/<新>` 段头路径解析（2026-12-22 r4 P0：路径本身含 " b/" 时
 * 贪婪/懒惰正则均错切——贪婪回溯匹配最后一个 " b/"，路径 `src/模块 b/示例.js` 被
 * 切成 `src/模块 b/示例.js b/src/模块` + `示例.js`，与冻结清单声明路径不等 → 整段
 * 被过滤，冻结清单含文件而补丁缺其 diff（重放构建 exit 1）。
 * 口径：① C-quoted 形态经 unquoteGitPath（git-helper，`\NNN` 八进制字节聚合 UTF-8 解码
 * ——JSON.parse 解不了八进制，r4 QA gap1 印证）；② 裸形态优先对称判定（非 rename 时
 * a/b 两侧全等，长度可解——含 " b/" 的合法路径在此命中）；③ 裸不对称回退 indexOf(" b/")
 * ——**仅对无空格路径可靠**（git quote_c_style 不转义可打印空格，含空格 rename 段头
 * 本质歧义，r4 QA gap2：文本 diff 段由 parseDiffMetaPath 的 ---/+++ 元行接管权威，
 * 段头解析只作无元行段（binary 等）的回退）。行尾 \r 剥离（autocrlf 归档件）。
 * @returns {{old: string, new: string}|null}
 */
export function parseDiffGitHeaderPaths(line) {
  if (typeof line !== 'string' || !line.startsWith('diff --git ')) return null
  const tail = line.slice('diff --git '.length).replace(/\r$/, '')
  if (tail.startsWith('"')) {
    const m = tail.match(/^"((?:[^"\\]|\\.)+)" "((?:[^"\\]|\\.)+)"$/)
    if (!m) return null
    const old = unquoteGitPath(m[1])
    const neu = unquoteGitPath(m[2])
    if (!old.startsWith('a/') || !neu.startsWith('b/')) return null
    return { old: old.slice(2), new: neu.slice(2) }
  }
  const half = (tail.length - 5) / 2
  if (Number.isInteger(half) && half > 0) {
    const p = tail.slice(2, 2 + half)
    if (tail === `a/${p} b/${p}`) return { old: p, new: p }
  }
  const idx = tail.indexOf(' b/')
  if (idx > 1) return { old: tail.slice(2, idx), new: tail.slice(idx + 3) }
  return null
}

/**
 * `--- a/<旧>` / `+++ b/<新>` 元行路径（r4 QA gap2：段路径的**无歧义权威源**——元行以
 * TAB 终止路径，含空格 rename 的裸段头歧义在此消解）。/dev/null（新增/删除对侧）→ null；
 * 引号形态走 unquoteGitPath；行尾 \r 剥离。
 * @returns {string|null} 仓根相对路径（已剥 a//b/ 前缀）
 */
export function parseDiffMetaPath(line, mark) {
  if (typeof line !== 'string' || !line.startsWith(mark)) return null
  let rest = line.slice(mark.length).replace(/\r$/, '')
  const tab = rest.indexOf('\t')
  if (tab >= 0) rest = rest.slice(0, tab)
  if (!rest || rest === '/dev/null') return null
  if (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) rest = unquoteGitPath(rest.slice(1, -1))
  return rest.replace(/^[ab]\//, '')
}

/** `rename from/to <path>` 行路径（整行无 TAB 歧义；引号形态走 unquoteGitPath；\r 剥离）。 */
function _renameLinePath(line, mark) {
  let rest = line.slice(mark.length).replace(/\r$/, '')
  if (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) rest = unquoteGitPath(rest.slice(1, -1))
  return rest || null
}

/**
 * patch 段扫描骨架：按 `diff --git` 段头切分并逐段缓冲，段路径权威链 =
 * `+++ b/` 元行（parseDiffMetaPath）＞ `--- a/` 元行（删除对侧）＞ 段头解析
 * （parseDiffGitHeaderPaths，binary 等无元行段的回退）。回调 perSection 收
 * { lines, newPath, oldPath }（lines 含段头行；路径均为仓根相对原文，消费方自行 toPosix）。
 */
function scanPatchSections(patchText, perSection) {
  let cur = null
  const flush = () => {
    if (cur) perSection(cur)
    cur = null
  }
  for (const line of String(patchText || '').split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush()
      const h = parseDiffGitHeaderPaths(line)
      cur = { lines: [line], header: h, plusPath: null, minusPath: null, plusSeen: false, minusSeen: false, renameFrom: null, renameTo: null }
      continue
    }
    if (!cur) continue
    cur.lines.push(line)
    // 元行只认首个（真实 meta 紧随段头；hunk 内容行可能以 "+++ "/"--- " 开头——只取首个防污染；
    // /dev/null 也占首坑——seen 标记与 path 分离，防后续内容行再冒充元行）
    if (!cur.plusSeen && line.startsWith('+++ ')) { cur.plusSeen = true; cur.plusPath = parseDiffMetaPath(line, '+++ ') }
    else if (!cur.minusSeen && line.startsWith('--- ')) { cur.minusSeen = true; cur.minusPath = parseDiffMetaPath(line, '--- ') }
    // rename from/to 行（-M 补丁流；整行无 TAB 歧义——S3 轮 2 R1：纯 rename/binary rename 段无元行时的权威源）
    else if (cur.renameFrom === null && line.startsWith('rename from ')) cur.renameFrom = _renameLinePath(line, 'rename from ')
    else if (cur.renameTo === null && line.startsWith('rename to ')) cur.renameTo = _renameLinePath(line, 'rename to ')
  }
  flush()
}

/**
 * 冻结 patch 按段行数统计（thin 回放数据源）：段路径权威链同 scanPatchSections
 * （+++ 元行 ＞ 段头解析），段内 +/− 前缀行计数（+++ / --- 文件头与 \ 续行标记不计）；
 * `new file mode` → new、`deleted file mode` → deleted、Binary/GIT binary patch →
 * null 档——三档与 collectNumstatByPath 口径对齐。
 * 自包含解析（不采 git numstat）：冻结面含 done 时点工作树件（治理工件/untracked），且不
 * 依赖 git 对象库存活。
 * @returns {Map<string, {additions: number|null, deletions: number|null, kind: 'binary'|'new'|'modified'|'deleted'}>}
 */
function parseFrozenPatchStats(patchText) {
  const stats = new Map()
  if (!patchText) return stats
  scanPatchSections(patchText, (sec) => {
    const path = sec.plusPath ?? sec.renameTo ?? sec.header?.new
    if (!path) return
    let additions = 0
    let deletions = 0
    let kind = 'modified'
    let binary = false
    for (const line of sec.lines) {
      if (line.startsWith('new file mode')) kind = 'new'
      else if (line.startsWith('deleted file mode')) kind = 'deleted'
      else if (line.startsWith('Binary') || line.startsWith('GIT binary patch')) binary = true
      else if (line.startsWith('+') && !line.startsWith('+++')) additions++
      else if (line.startsWith('-') && !line.startsWith('---')) deletions++
    }
    stats.set(toPosix(path), binary
      ? { additions: null, deletions: null, kind: 'binary' }
      : { additions, deletions, kind })
  })
  return stats
}

/**
 * patch 段过滤（quick-90015473）：全量 diff 按段切分，只保留 files 集合内的段——
 * json rows（退栈归属集）与 patch 同口径，多会话仓不把并行会话改动重复冻结进每份
 * patch（实测 341KB 中 98% 为并行文件）。
 * 段路径权威链同 scanPatchSections（r4 P0：含 " b/" 的合法路径不得被过滤；
 * 含空格 rename 由 +++ 元行消歧）。
 */
export function filterPatchForFiles(patchText, filesSet) {
  const out = []
  scanPatchSections(patchText, (sec) => {
    const p = sec.plusPath ?? sec.renameTo ?? sec.header?.new
    if (p && filesSet.has(toPosix(p))) out.push(...sec.lines)
  })
  return out.join('\n')
}

/**
 * patch sha256——换行归一化口径（quick-ec5fc714）：git autocrlf 会在提交/检出时把 patch
 * 转 CRLF（平台仓实测 mtime 晚落盘一天的假篡改告警）——双侧统一 LF 归一后取 hash。
 */
function sha256PatchNormalized(text) {
  return createHash('sha256').update(String(text).replace(/\r\n/g, '\n'), 'utf8').digest('hex')
}

/**
 * 冻结 patch 完整性校验（A-F01）：json 记录的 patchSha256 与 patch 实文比对（LF 归一口径）。
 * @returns {boolean|null} true=一致；false=不匹配（可能被篡改）；null=未记录 hash（旧记录）
 */
function verifyPatchIntegrity(recordedSha, patchText) {
  if (!recordedSha || typeof recordedSha !== 'string') return null
  return sha256PatchNormalized(patchText) === recordedSha
}

/**
 * 冻结 patch 生成（quick-359a48f1 审计级 / quick-90015473 归属口径修正）：tracked 改动 =
 * `git diff --no-color <baseRef>` 后**按 files 过滤段**（与 rows 同归属口径，不含并行会话
 * 文件）；untracked 新文件（git diff 天然不含）自拼 new file hunk（避 `diff --no-index`
 * exit 1 坑），binary 只记标记行（防 base64 体积爆炸）。
 * @param {string} root diff 执行根（execute=worktree 根 / quick=会话根 / 主仓根）
 * @param {string[]} files 归属文件集（tracked 段过滤 + untracked 判定双重来源）
 * @param {{ baseRef: string }} opts
 * @returns {string|null} null=采集失败（调用方 fail-soft 不落伪 patch）
 */
export function buildFrozenPatch(root, files, { baseRef, headRef } = {}) {
  if (!root || !baseRef) return null
  const wanted = new Set((Array.isArray(files) ? files : []).map(toPosix).filter(Boolean))
  // 2026-12-30-flow-snapshot-dedup A7：空 files 短路——旧实现仍跑 `diff --no-color <baseRef>` + `ls-files`
  // 两次 git 后得 parts 空串返回 ''；空集直接返回 '' 与旧返回值逐字节一致。
  if (wanted.size === 0) return ''
  const parts = []
  try {
    // headRef（2026-09-28-split-guard-and-gate-report 评审 P2 清偿）：缺省 `git diff <baseRef>` 比对
    // 的是**工作树**——共享主仓里并行会话对同文件的未提交 hunk 会漏进冻结件（本变更实证
    // extractTestAnchors hunk 夹带）。传 headRef 时改为提交区间 diff（baseRef..headRef），工作树
    // 在途改动不再入冻；调用方对「治理工件目录的未提交槽位编辑」等确需工作树口径的场景不传
    // headRef（变更目录归本变更独占，无他会话面）。
    const r = safeGit(root, headRef
      ? ['diff', '--no-color', baseRef, headRef]
      : ['diff', '--no-color', baseRef], { timeout: 60 * 1000 })
    // diff 采集失败 fail-closed（2026-09-27-thin-module-scope-persist 评审 P1 清偿：此前失败静默
    // 跳过 tracked 段，untracked 自拼 hunk 仍拼出非空 patch → patchStatus ok 的伪完整件——实证
    // core.bare 被误写 true 时 `git diff <ref>` 报「must be run in a work tree」，change.patch
    // 只剩 proposal.md 一个 hunk 却标 ok。失败即 null（jsdoc 契约：调用方 fail-soft 不落伪 patch））
    if (r.error) return null
    const filtered = filterPatchForFiles(r.value, wanted)
    if (filtered) parts.push(filtered)
    const trackedOut = safeGit(root, ['ls-files'], { timeout: 30 * 1000 })
    const trackedSet = new Set(String(trackedOut.value || '').split('\n').map(toPosix).filter(Boolean))
    for (const f of (Array.isArray(files) ? files : []).map(toPosix).filter(Boolean)) {
      if (trackedSet.has(f)) continue
      const abs = join(root, f)
      if (!existsSync(abs)) continue
      let buf
      try { buf = readFileSync(abs) } catch { continue }
      if (buf.includes(0)) {
        parts.push(`diff --git a/${f} b/${f}\nnew file mode 100644\nBinary file ${f} differs\n`)
        continue
      }
      const lines = buf.toString('utf8').split('\n')
      if (lines.length && lines[lines.length - 1] === '') lines.pop()
      const body = lines.map(l => '+' + l).join('\n')
      parts.push(`diff --git a/${f} b/${f}\nnew file mode 100644\n--- /dev/null\n+++ b/${f}\n@@ -0,0 +1,${lines.length} @@\n${body}\n`)
    }
  } catch {
    return null
  }
  return parts.length > 0 ? parts.join('\n') : ''
}

/**
 * patch 切片（--file 已收尾优先路径）：从全量 patch 文本切出目标文件的 hunk 段
 * （`diff --git a/<old> b/<new>` 到下一个 diff 头）。按 b/ 新路径匹配（rename 兼容旧路径）。
 * @returns {string|null}
 */
function slicePatchForFile(patchText, filePath) {
  if (!patchText || !filePath) return null
  const norm = toPosix(filePath)
  const out = []
  scanPatchSections(patchText, (sec) => {
    const neu = sec.plusPath ?? sec.renameTo ?? sec.header?.new ?? null
    const old = sec.minusPath ?? sec.renameFrom ?? sec.header?.old ?? null
    if ((neu && toPosix(neu) === norm) || (old && toPosix(old) === norm)) out.push(...sec.lines)
  })
  return out.length > 0 ? out.join('\n') : null
}

/**
 * quick 记录态反查（guard 清理后）：扫祖先链各 specBase 的 quicklog/patches/*.json，
 * 按 json 内冗余的 sessionId 匹配。返回记录 + patch 路径（--file 切片源）+ specBase
 * （命中目录——画像重放的 module-map/local.yaml 加载锚，task-03）。
 */
function findQuickPatchRecord(cwd, sessionId) {
  for (const sb of ancestorSpecDirs(cwd)) {
    const dir = join(sb, 'quicklog', 'patches')
    let files
    try { files = readdirSync(dir) } catch { continue }
    for (const f of files.filter(x => x.endsWith('.json'))) {
      try {
        const j = JSON.parse(readFileSync(join(dir, f), 'utf8'))
        if (j && j.sessionId === sessionId && Array.isArray(j.rows)) {
          return { record: j, patchPath: join(dir, f.replace(/\.json$/, '.patch')), qlId: j.qlId || f.replace(/\.json$/, ''), specBase: sb }
        }
      } catch { /* 单文件损坏跳过 */ }
    }
  }
  return null
}

/** QUICKLOG 条目号形态（ql-20260914-001-abcd：日期-序号-短 hash，短 hash 4 hex） */
const QL_ID_RE = /^ql-\d{8}-\d{3}-[0-9a-f]{4}$/

/**
 * 注册仓 key 清单（scope-audit-cross-repo-blindness 改进点 2）：读 <specBase>/local.yaml 的
 * repos 段（parseRepoRegistry 同源，D-003 不另造解析）——design 清单跨仓子段 / `cross-repo:`
 * 前缀只认注册 key（fail-closed，防普通路径误判）。local.yaml 缺失/坏 → 空清单（全部按主仓
 * 解析，行为同改进前）。
 * @param {string} specBase .sillyspec 根
 * @returns {string[]} repoKey 清单
 */
export function loadRegisteredRepoKeys(specBase) {
  try {
    const p = join(specBase || '', 'local.yaml')
    if (!specBase || !existsSync(p)) return []
    return [...parseRepoRegistry(readFileSync(p, 'utf8')).keys()]
  } catch { /* 读取/解析失败 → 空清单（主仓口径兜底） */ return [] }
}

/**
 * ql-xxx → quick-xxx 反查（用户「为什么不直接用 ql-xxx 查」根治，ql-20260910-014 设计：
 * 映射只在本机 guard，会话结束即清；patches 记录按 qlId 命名且 json 冗余 sessionId——
 * 平台可抓的持久映射）。按文件名前缀匹配（qlId=文件名），避免逐文件解析全目录。
 */
function findQuickSessionByQlId(cwd, qlId) {
  const norm = String(qlId || '').trim()
  if (!QL_ID_RE.test(norm)) return null
  for (const sb of ancestorSpecDirs(cwd)) {
    try {
      const jsonPath = join(sb, 'quicklog', 'patches', `${norm}.json`)
      if (!existsSync(jsonPath)) continue
      const j = JSON.parse(readFileSync(jsonPath, 'utf8'))
      if (j && typeof j.sessionId === 'string' && QUICK_SID_RE.test(j.sessionId)) {
        return { sessionId: j.sessionId, record: j, patchPath: join(sb, 'quicklog', 'patches', `${norm}.patch`), qlId: norm, specBase: sb }
      }
    } catch { /* 单文件损坏跳过 */ }
  }
  return null
}

/**
 * quick 记录态回放结果构建（共用：guard 清理后 sessionId 反查 + ql-xxx 反查两入口）。
 * 画像重放（FR-04 / D-008 / task-03）+ 「声明即归属」过滤（quick-ec5fc714）。
 */
async function buildQuickRecordResult(rec, requestedName) {
  let gateProfile = null
  try {
    if (rec.record.gateProfile && typeof rec.record.gateProfile === 'object') {
      gateProfile = rec.record.gateProfile
    } else {
      const rowsPaths = rec.record.rows
        .map(r => (r && typeof r.path === 'string' ? r.path : ''))
        .filter(Boolean)
      if (rowsPaths.length > 0) {
        const thresholds = await resolveReplayGateThresholds(rec.specBase)
        // span 声明面装载（2026-09-19-span-risk-pattern-migration task-03）：重放态 rec 只有
        // specBase 无 projectName 语境 → AllProjects 并集口径（与 verify-postcheck 双跑事实面
        // 同款；单项目仓与实时态 auditQuickCompletion 的 project 装载逐字相同）；无声明 → 空表。
        // :517 pickModuleMapProject 内的 computeGateProfile 唯一消费 unmappedFiles.length，
        // riskTable 不参与——不接线（Grill X-7 避免死接线）
        const riskTable = loadSpanRiskPatternsAllProjects({ specBase: rec.specBase })
        gateProfile = computeGateProfile(
          rowsPaths,
          await loadGateModuleIndex(rec.specBase, rowsPaths),
          { ...(thresholds ? { thresholds } : {}), riskTable },
        )
      }
    }
  } catch { gateProfile = null }
  const filteredRows = rec.record.rows.filter(r => r && !isQuickMetadata(r.path || '', []))
  const filterDropped = rec.record.rows.length - filteredRows.length
  const viaQl = requestedName !== rec.record.sessionId && QL_ID_RE.test(requestedName)
  return {
    mode: 'quick', ok: true, degradedReason: null,
    baseAnchor: rec.record.baseAnchor || `quick-window:${rec.record.sessionId || requestedName}`,
    totals: rec.record.totals && typeof rec.record.totals === 'object' && filterDropped === 0
      ? rec.record.totals
      : { files: filteredRows.length, ...sumTotals(filteredRows) },
    rows: filteredRows,
    excluded: rec.record.excluded && Array.isArray(rec.record.excluded.foreignDeclared)
      ? rec.record.excluded
      : { foreignDeclared: [] },
    frozenPatchPath: rec.patchPath,
    patchSha256: rec.record.patchSha256 || null,
    patchStatus: rec.record.patchStatus || null,
    gateProfile,
    note: `quick 会话已收尾——记录态（quicklog/patches/${rec.qlId}，${rec.record.savedAt ? String(rec.record.savedAt).replace('T', ' ').slice(0, 19) + ' 落盘' : '--done 时点冻结'}）${viaQl ? `；经 ql-Id 反查（会话 ${rec.record.sessionId}）` : ''}${filterDropped > 0 ? `；回放已剔除 ${filterDropped} 个 quick 元数据/并行变更目录文件（范围视图收紧）` : ''}`,
  }
}

/**
 * quick 审计链 module-map 的项目推导（2026-09-14-quick-exit-tiered-gates task-03）：
 * loadQuickModuleIndex（run/shared.js，未 export）的加载路径是
 * <specBase>/docs/<projectName>/modules/_module-map.yaml——scope-audit 侧无 progress 上下文
 * 拿 projectName，按候选 map 推导：
 *   - 单候选 → 直取（绝大多数仓单项目）；
 *   - 多候选 + 样本文件（实时态=guard.allowedFiles 声明面 / 重放态=记录 rows 冻结集）→ 按
 *     「样本归属得分唯一最高」消歧（computeGateProfile.unmappedFiles 同款归属口径，纯函数
 *     零 IO 重用——本仓 dashboard+sillyspec 双 map 实证需要）；
 *   - 零候选 / 无样本 / 得分平分 → null（画像走 degraded 档，fail-open 不猜，兼容策略第 1 条）。
 * @param {string} specBase
 * @returns {string[]} 带 _module-map.yaml 的项目名清单
 */
function listModuleMapProjects(specBase) {
  if (!specBase) return []
  try {
    const docsDir = join(specBase, 'docs')
    return readdirSync(docsDir).filter(n => existsSync(join(docsDir, n, 'modules', '_module-map.yaml')))
  } catch {
    return []
  }
}

/** 单项目 _module-map.yaml 读取（parseModuleMapSimple canonical 解析，与 loadQuickModuleIndex 同款）；不可得/解析空 → null。 */
async function readModuleMap(specBase, project) {
  try {
    const { parseModuleMapSimple } = await import('./modules.js')
    const idx = parseModuleMapSimple(readFileSync(join(specBase, 'docs', project, 'modules', '_module-map.yaml'), 'utf8'))
    return idx && Object.keys(idx).length > 0 ? idx : null
  } catch {
    return null
  }
}

/**
 * 项目名推导（口径见 listModuleMapProjects 头注释）：唯一得分（样本非文档文件中归属最少
 * unmapped 的 map）才采信，平分/无样本/多候选全失败 → null。
 * @param {string} specBase
 * @param {string[]} [sampleFiles] 归属得分样本（声明面 / 记录 rows）
 * @returns {Promise<string|null>}
 */
async function pickModuleMapProject(specBase, sampleFiles = []) {
  const names = listModuleMapProjects(specBase)
  if (names.length === 1) return names[0]
  if (names.length === 0 || !Array.isArray(sampleFiles)) return null
  const files = sampleFiles.map(f => String(f || '')).filter(Boolean)
  if (files.length === 0) return null
  let best = null
  let bestUnmapped = Infinity
  let tie = false
  for (const n of names) {
    const idx = await readModuleMap(specBase, n)
    if (!idx) continue
    const unmapped = computeGateProfile(files, idx).unmappedFiles.length
    if (unmapped < bestUnmapped) { best = n; bestUnmapped = unmapped; tie = false }
    else if (unmapped === bestUnmapped) tie = true
  }
  return tie ? null : best
}

/**
 * 画像重放的 moduleIndex 加载（task-03，FR-04）：与 run/shared.js loadQuickModuleIndex 同链路
 * ——同路径 + parseModuleMapSimple（canonical）解析，项目按记录 rows 样本消歧；不可得 → null
 * （computeGateProfile 走 degraded 档）。动态 import modules.js 隔离依赖（shared.js 同款）。
 * @param {string} specBase quicklog/patches 记录命中的 spec 根
 * @param {string[]} [sampleFiles] 项目消歧样本（记录 rows）
 * @returns {Promise<object|null>}
 */
async function loadGateModuleIndex(specBase, sampleFiles = []) {
  const project = await pickModuleMapProject(specBase, sampleFiles)
  return project ? readModuleMap(specBase, project) : null
}

/**
 * 画像重放的阈值合并（task-03，D-009）：与 auditQuickCompletion 画像挂载段同链路——
 * <specBase>/local.yaml（= 实时态 readLocalYamlRaw(sessionRoot) 读的同一文件）+ js-yaml +
 * resolveGateThresholds；缺失/坏 YAML → null（computeGateProfile 内回 THRESHOLDS 默认）。
 * @param {string} specBase
 * @returns {Promise<object|null>}
 */
async function resolveReplayGateThresholds(specBase) {
  try {
    const p = join(specBase, 'local.yaml')
    if (!existsSync(p)) return null
    const mod = await import('js-yaml')
    const yamlLoad = mod.load || mod.default?.load
    const cfg = yamlLoad(readFileSync(p, 'utf8'))
    return cfg && typeof cfg === 'object' ? resolveGateThresholds(cfg) : null
  } catch {
    return null
  }
}

/** 汇总非 null 行数（binary 与降级 null 不计入，不出伪数据） */
function sumTotals(rows) {
  let additions = 0
  let deletions = 0
  for (const r of rows) {
    if (Number.isFinite(r.additions)) additions += r.additions
    if (Number.isFinite(r.deletions)) deletions += r.deletions
  }
  return { additions, deletions }
}

/**
 * per-repo 汇总（信封 repos[].totals，2026-09-20 scope-audit-cross-repo task-02 --json 契约 v2）：
 * files/additions/deletions 沿 sumTotals 口径（binary 与 null 降级不计行数）+ 三态计数
 * （verdict === 'planned'/'unplanned'/'untouched' 各自计数；行无 verdict 时不计三态——计划侧
 * 降级形态的主仓行只有 files/additions/deletions，不出伪三态）。main 条目只喂主仓行、跨仓
 * 条目只喂该仓行（调用方保证切片，函数本身不区分）。
 */
function repoTotals(rows) {
  const list = Array.isArray(rows) ? rows : []
  const t = { files: list.length, ...sumTotals(list.filter(r => r && typeof r === 'object')), planned: 0, unplanned: 0, untouched: 0 }
  for (const r of list) {
    if (!r || typeof r !== 'object') continue
    if (r.verdict === 'planned') t.planned++
    else if (r.verdict === 'unplanned') t.unplanned++
    else if (r.verdict === 'untouched') t.untouched++
  }
  return t
}

/**
 * quick 模式对账：重跑 auditQuickCompletion 同款窗口归属（不改其判定语义，只消费结果）。
 * 他者会话声明索引与 --done 收尾同源实时采集（complete-handlers :1050 同款 merge），保证
 * foreignDeclared 豁免面与门禁口径一致（R-04：行数只对归属本会话的文件采集）。
 */
async function computeQuickAudit({ cwd, platformOpts, sessionId, located, collectPatch }) {
  const guardSpecBase = located.specBase
  const guard = located.guard
  // 审计在「创建会话的项目根」跑（located.specBase 父目录）：cd 漂移后 cwd 可能是子目录，
  // git 状态对根/子目录等价（同仓），但 wc-l / existsSync 需要仓库根。
  const sessionRoot = dirname(guardSpecBase)

  let audit = null
  let auditFailure = null
  try {
    const mergedGuard = {
      ...guard,
      // 画像输入对齐（2026-09-14-quick-exit-tiered-gates task-03，FR-04）：specBase/projectName
      // 透传——complete-handlers :1050 同款 merge（「--done 收尾同源实时采集」的既有约定）补齐。
      // guard.json 落盘不含这两键，缺省会让 auditQuickCompletion 挂的 review.gateProfile 恒走
      // degraded 档（moduleSpan=null），与 --done 时点 review.gateProfile 字段不一致。projectName
      // 无 progress 上下文，按 module-map 候选推导（声明会话以 allowedFiles 为归属得分样本；
      // 零候选/无样本/平分 → null → degraded，fail-open）。specBase/projectName 在 audit 内只喂
      // quicklog 目录解析（与 cwd 推导同一路径）、docSyncHint 模块归属与 gate 画像（computeQuickAudit
      // 不消费 docSyncHint），不触 status/reasons/归属切分语义。
      specBase: guardSpecBase,
      projectName: await pickModuleMapProject(guardSpecBase, guard.allowedFiles),
      otherSessionsDeclared: collectOtherQuickSessionDeclarations(platformOpts, guardSpecBase, sessionId),
    }
    audit = await auditQuickCompletion(sessionRoot, mergedGuard, {})
  } catch (e) {
    auditFailure = e && e.message ? String(e.message).split('\n')[0] : String(e)
  }

  const base = {
    mode: 'quick',
    ok: true,
    degradedReason: null,
    baseAnchor: `quick-window:${sessionId}`,
    totals: { files: 0, additions: 0, deletions: 0 },
    rows: [],
    excluded: { foreignDeclared: [] },
    note: null,
  }

  if (!audit || typeof audit !== 'object') {
    return { ...base, ok: false, degradedReason: `quick 窗口审计不可用: ${auditFailure || '未知异常'}` }
  }
  // auditQuickCompletion 的 git 锚点失败（status 读不到）会把「审计失败」推入 reasons——此时
  // changedFiles 空是「读不到」不是「没改动」，不可当空表冒充实时。
  const hardFailure = (audit.reasons || []).find(r => typeof r === 'string' && r.startsWith('审计失败'))
  if (hardFailure) {
    return { ...base, ok: false, degradedReason: `quick 窗口审计失败: ${hardFailure}` }
  }

  // 归属切分（quick-ec5fc714 平台实测修正）：scope-audit 是**范围视图**不是门禁——按
  // 「声明即归属」硬切：declared=声明∩窗口；soft=软归属；其余（含 quick 元数据/其他变更
  // 目录/linkedChanges 文件——audit 侧刻意保留它们供审计行落盘不静默挤走，范围视图则不该
  // 把别人的活算进来）归为 undeclared 仅 note 交代。窗口文件全在 undeclared（如声明文件
  // 已提交无 diff）时，undeclared 升格进 rows（范围视图只展示改了的东西）——本 quick
  // 实测：声明两 pi-rpc 文件已提交 + 他者变更目录 19 文件未声明，行数贡献恰来自后者。
  const attributed = Array.isArray(audit.attributedFiles) ? audit.attributedFiles.map(toPosix) : []
  const undeclared = Array.isArray(audit.undeclaredFiles) ? audit.undeclaredFiles.map(toPosix) : []
  const softSet = new Set((Array.isArray(audit.softTestFiles) ? audit.softTestFiles : []).map(toPosix))
  const attrSet = new Set(attributed)
  const linkedChangesArr = Array.isArray(guard.linkedChanges) ? guard.linkedChanges.map(c => String(c).replace(/\\/g, '/')) : []
  const isLinkedLeftover = (f) => linkedChangesArr.some(lc => f.startsWith(`.sillyspec/changes/${lc}/`) || f.startsWith(`.sillyspec/changes/archive/${lc}/`))

  let rowFiles
  let dropNote = null
  if (attributed.length > 0 || softSet.size > 0) {
    // 有归属文件时：undeclared 全部剔出范围视图——undeclared 即「不属于本 quick」的文件
    // （他者变更目录/quicklog 产物/无关未提交），audit 侧留它们供审计行追溯，范围视图不该
    // 展示（平台仓实测：窗口 13 个文件里 11 个是他者变更目录，唯二归属文件已提交）。
    rowFiles = [...new Set([...attributed, ...softSet])]
    if (undeclared.length > 0) {
      dropNote = `${undeclared.length} 个未声明文件不计入范围视图（他者变更目录/quicklog 产物/漏声明——audit 行有追溯）`
    }
  } else {
    // 窗口全 undeclared（如声明文件已提交无 diff）：范围视图仍剔 quick 元数据/变更目录
    // ——audit 侧留它们供审计行追溯，范围视图不展示他者活（platform quick-ffb92f60 实测：
    // 19 个 undeclared 中 17 个是他者变更目录/quicklog 产物，唯二声明文件已提交）。真未知的
    // 源码/业务文件保留进 rows（他者窗口改动或漏声明，note 交代）。
    rowFiles = [...new Set(undeclared.filter(f => !isQuickMetadata(f, linkedChangesArr) && !isLinkedLeftover(f)))]
    if (rowFiles.length < undeclared.length) {
      dropNote = `${undeclared.length - rowFiles.length} 个 quick 元数据/他者变更目录文件不计入范围视图`
    }
  }
  const stats = collectNumstatByPath(sessionRoot, rowFiles, { baseRef: 'HEAD' })

  const rows = rowFiles.map(f => {
    const st = stats.get(f) || degradedStat(sessionRoot, f)
    const attribution = attrSet.has(f) ? 'declared' : (softSet.has(f) ? 'soft' : 'undeclared')
    return {
      path: f,
      declared: attribution === 'declared',
      additions: st.additions,
      deletions: st.deletions,
      kind: st.kind,
      attribution,
    }
  })

  const totals = { files: rows.length, ...sumTotals(rows) }

  // 「quick 已提交」降级（design 总体方案）：窗口空（changedFiles 空）且 QUICKLOG 已有该会话
  // 条目 → 记录态提示读 QUICKLOG，不以空表冒充实时。
  let note = dropNote
  if (rowFiles.length === 0) {
    const qlId = guard.quicklogId || null
    if (quicklogHasEntry(guardSpecBase, qlId)) {
      note = `quick 会话无未提交改动（窗口已提交）——记录态请读 QUICKLOG 条目 ${qlId}（${toPosix(join(guardSpecBase, 'quicklog'))}/）`
    } else {
      note = 'quick 会话当前无未提交改动（QUICKLOG 亦无该会话条目——会话未产生改动或已被清理）'
    }
  }

  // 审查 C-F05：patch 文件集对齐落盘 rows（declared+soft）——undeclared 可能是并行会话的
  // 改动，冻结进本会话审计 patch 违背 filterPatchForFiles 的归属契约（json rows 落盘时
  // complete-handlers 滤 undeclared，patch 必须同口径）
  const patchFiles = [...new Set([...attributed, ...softSet])]
  const frozenPatch = collectPatch
    ? buildFrozenPatch(sessionRoot, patchFiles, { baseRef: 'HEAD' })
    : undefined

  return {
    ...base,
    totals,
    rows,
    excluded: {
      foreignDeclared: Array.isArray(audit.foreignSessionDeclared)
        ? audit.foreignSessionDeclared.filter(x => x && typeof x === 'object')
        : [],
    },
    frozenPatch,
    note,
    // 画像透传（FR-04 / task-03 gateProfile-json）：auditQuickCompletion 挂的 review.gateProfile
    // 原样随 review 携带进结果对象——不重复计算（与 --done 时点同源）；fail-open 时为 null
    // （消费方按存在性读取）。complete-handlers --done 落 quicklog/patches/<qlId>.json 时随
    // 快照对象冻结，供冻结重放路径透传。
    gateProfile: audit.gateProfile && typeof audit.gateProfile === 'object' ? audit.gateProfile : null,
  }
}

/**
 * full-flow 模式对账：design.md 清单（change-list.js 解析，活跃/归档目录均可）×
 * resolveReconcileActualFiles 实际文件集 → 三态 + 行数。降级路径：清单解析失败 → 实际侧
 * only；baseAnchor 缺失 → 行数按 HEAD 未提交窗口兜底（quick 模式同口径，不再恒 —）；
 * 归档且实时窗口空 → execute 时点快照记录态（快照也缺 → 空表诚实说明）。
 */
async function computeFullFlowAudit({ cwd, specBase, changeName, platformOpts, collectPatch, freshActual }) {
  const sb = specBase || join(cwd, '.sillyspec')
  const runtimeRoot = resolveRuntimeRoot(platformOpts, sb)
  const changeDirInfo = resolveChangeDir(sb, changeName)

  // —— 预执行形态（quick-bbb5037c）：执行证据三信号（worktree meta / 分支 sillyspec/<名> /
  // 审计 tag）全无 = 尚未进入 execute——实际侧不存在（B2 会吞整个工作区脏文件误归属本变更，
  // 2026-09-11-cross-change-decision-guard 实证 28 个「计划外」全是并行在途）。出计划清单
  // 视图：rows=design 清单 untouched（待实现），工作区改动归属各自会话不进表。
  // 双根（坑 platform-dual-root-form-misjudge）：平台模式 sb=specRoot 时项目侧 meta 单路径读不到
  const hasWorktreeMeta = !!_readWorktreeMeta(sb || null, cwd, changeName)
  const hasBranch = !!safeGit(cwd, ['rev-parse', '--verify', '--quiet', `sillyspec/${changeName}^{commit}`], { timeout: 15 * 1000 }).value
  const hasAuditTag = !!safeGit(cwd, ['rev-parse', '--verify', '--quiet', `sillyspec-audit/sillyspec/${changeName}^{commit}`], { timeout: 15 * 1000 }).value
  // 审查 C-F02：预执行判定必须排除归档（归档=流程走完，58/77 归档变更三信号全缺被误判
  // 「未执行」实证——tag 只在分支被 review 引用时才打）+ 补四类证据：快照文件本身 /
  // execute-runs change 戳（task-review readExecuteRunChangeStamp 同口径）/ apply-pathspec /
  // execute-cleanup 回执。任一命中 = 进过 execute。快照存在性（2026-10-09-close-trace-
  // single-set）：新形态读 change-patch.json 的 scopeAudit 子对象（非文件裸存在——旧 thin
  // 冻结件无子对象不误判），旧形态 scope-audit.json / .runtime 快照照旧。
  const hasMergedScopeAudit = changeDirInfo ? (() => {
    try {
      const merged = JSON.parse(readFileSync(join(changeDirInfo.dir, 'change-patch.json'), 'utf8'))
      return !!(merged && typeof merged === 'object' && merged.scopeAudit && typeof merged.scopeAudit === 'object')
    } catch { return false }
  })() : false
  const hasSnapshotFile = hasMergedScopeAudit
    || (changeDirInfo
      ? existsSync(join(changeDirInfo.dir, 'scope-audit.json')) || existsSync(runtimeStatePath(runtimeRoot, `scope-audit-${changeName}.json`))
      : existsSync(runtimeStatePath(runtimeRoot, `scope-audit-${changeName}.json`)))
  const hasApplyPathspec = existsSync(runtimeStatePath(runtimeRoot, `apply-pathspec-${changeName}.txt`))
  const hasCleanupReceipt = existsSync(runtimeStatePath(runtimeRoot, `execute-cleanup-${changeName}.json`))
  let hasExecuteRunStamp = false
  if (!hasWorktreeMeta && !hasBranch && !hasAuditTag && !hasSnapshotFile && !hasApplyPathspec && !hasCleanupReceipt) {
    try {
      const runsDir = join(runtimeRoot, 'execute-runs')
      if (existsSync(runsDir)) {
        for (const e of readdirSync(runsDir)) {
          try {
            if (readFileSync(join(runsDir, e, 'change'), 'utf8').trim() === changeName) { hasExecuteRunStamp = true; break }
          } catch { /* 无戳 run 跳过 */ }
        }
      }
    } catch { /* 扫描失败视为无证据（fail-open 到预执行视图，note 有 hedge） */ }
  }
  const isArchived = !!(changeDirInfo && changeDirInfo.archived)
  if (!isArchived && !hasWorktreeMeta && !hasBranch && !hasAuditTag && !hasSnapshotFile && !hasApplyPathspec && !hasCleanupReceipt && !hasExecuteRunStamp) {
    const emptyBase = {
      mode: 'full-flow', ok: true, degradedReason: null, baseAnchor: null,
      totals: { files: 0, additions: 0, deletions: 0 }, rows: [],
      excluded: { foreignDeclared: [] }, frozenPatch: undefined,
    }
    let prePlanned = []
    try {
      prePlanned = parseFileChangeListDetailed(
        join(changeDirInfo ? changeDirInfo.dir : join(sb, 'changes', changeName), 'design.md'),
        { keepSillyspecDocs: true, repoKeys: loadRegisteredRepoKeys(sb) })
    } catch { /* 清单解析失败 → 空清单 + 说明 */ }
    const preRows = prePlanned.map(e => ({
      path: e.path, planned: e.operation || null, additions: 0, deletions: 0,
      kind: 'modified', verdict: 'untouched',
      ...(e.repo ? { crossRepo: e.repo } : {}),
    }))
    return {
      ...emptyBase,
      totals: { files: preRows.length, additions: 0, deletions: 0 },
      rows: preRows,
      note: preRows.length > 0
        ? '变更尚未进入 execute（无 worktree/分支/审计 tag/快照/execute-run 戳/apply 记录）——下表为 design 清单（全部待实现）；工作区其他未提交改动归属各自会话/变更，不在本表（若确已执行过但全部执行证据被清理，此处会误判——git log 核实）'
        : '变更尚未进入 execute（无 worktree/分支/审计 tag/快照/execute-run 戳/apply 记录）且 design 无可解析清单——暂无可对账内容',
    }
  }

  // —— 计划侧（单一真相：change-list.js，禁自研表格解析；归档形态目录兼容）——
  const designMdPath = join(changeDirInfo ? changeDirInfo.dir : join(sb, 'changes', changeName), 'design.md')
  let plannedEntries = []
  let planDegraded = null
  try {
    // keepSillyspecDocs=true：与 actual 侧 filterDeliverableFiles 保留 .sillyspec/docs/** 交付物
    // 的口径对齐（dogfood 模块文档=交付物）；repoKeys=注册仓清单——跨仓子段/`cross-repo:` 前缀
    // 条目带 repo 字段（改进点 2，标注「跨仓（本表不含）」的数据源）
    plannedEntries = parseFileChangeListDetailed(designMdPath, { keepSillyspecDocs: true, repoKeys: loadRegisteredRepoKeys(sb) })
  } catch (e) {
    planDegraded = `design.md 清单解析异常: ${e && e.message ? String(e.message).split('\n')[0] : e}`
  }
  if (!planDegraded && plannedEntries.length === 0) {
    planDegraded = existsSync(designMdPath)
      ? 'design.md 无「文件变更清单」章节或清单为空——降级实际侧 only 视图（不出三态列）'
      : `design.md 不存在（${toPosix(designMdPath)}）——降级实际侧 only 视图（不出三态列）`
  }

  // —— 实际侧采集 ——
  // 形态 A（worktree 存活，quick-ec5fc714）：**自采纯 worktree 口径**——锚（meta baselineCommit
  // 优先）..worktree 工作区 = 本变更真实边界（子代理未提交改动 + 分支已提交）。不沿用
  // resolveVerifyChangedFiles（其语义是「verify 证据核验面」：主仓∪worktree 并集——对证据核验
  // 合理，对本变更范围全是噪音：主仓侧 20 并行文件混入，且它们对 worktree 锚 diff miss 后落
  // wc-l 档记成整文件行数，两放大器叠加出 +11840/22 文件的巨型表）。
  // 形态 B（post-apply）：继续走 resolveReconcileActualFiles 三源（本变更活已回主仓，语义正确）。
  let actual = null
  let actualFailure = null
  try {
    const found = _readWorktreeMeta(sb || null, cwd, changeName)
    if (found) {
      const wtRoot = found.gitDir
      const anchor = resolveWorktreeBase(found.meta).base
      if (anchor) {
        const diffOut = safeGit(wtRoot, ['diff', '--name-only', anchor], { timeout: 30 * 1000 })
        if (!diffOut.error && typeof diffOut.value === 'string') {
          // 过滤口径与 resolveVerifyChangedFiles 的 wtFiles 同款（保留 docs 交付物，排运行时/进度面）
          const wtFilter = (p) => p && p !== '.sillyspec'
            && !p.startsWith('.sillyspec/changes/')
            && !p.startsWith('.sillyspec/.runtime/')
            && !p.startsWith('.sillyspec/quicklog/')
          const files = diffOut.value.split('\n')
            .map(p => toPosix(p.replace(/^"|"$/g, '').trim()))
            .filter(wtFilter)
          // untracked 新文件不在 diff（git diff 只看 tracked）——status --porcelain 并入
          // （与旧链路 includeWorkingTree 的 wtFiles 半边同覆盖，行数侧走 wc-l 档）
          const st = safeGit(wtRoot, ['status', '--porcelain', '--untracked-files=all'], { timeout: 30 * 1000, trim: false })
          if (!st.error && typeof st.value === 'string') {
            for (const line of st.value.split('\n')) {
              if (!line.startsWith('??')) continue
              const p = toPosix(line.slice(3).trim().replace(/^"|"$/g, '').split(' -> ').pop() || '')
              if (wtFilter(p) && !files.includes(p)) files.push(p)
            }
          }
          actual = { ok: true, form: 'worktree', files, sources: ['worktree:diff-anchor..worktree', 'worktree:status-untracked'], foreignExcluded: 0, foreignExcludedFiles: [], degradedReason: null, baseAnchor: anchor }
        } else {
          actual = { ok: false, form: 'worktree', files: [], sources: [], foreignExcluded: 0, foreignExcludedFiles: [], degradedReason: 'worktree 锚定 diff 失败', baseAnchor: null }
        }
      } else {
        // 无锚 meta（baseHash 等字段缺失）：退 HEAD 未提交窗口口径——文件集=status 全量
        // （tracked 改动 + untracked），行数侧由主链路 HEAD 兜底（quick-8aa52289 契约不变）
        const st = safeGit(wtRoot, ['status', '--porcelain', '--untracked-files=all'], { timeout: 30 * 1000, trim: false })
        const files = []
        if (!st.error && typeof st.value === 'string') {
          for (const line of st.value.split('\n')) {
            const p = toPosix(line.slice(3).trim().replace(/^"|"$/g, '').split(' -> ').pop() || '')
            if (p && p !== '.sillyspec'
              && !p.startsWith('.sillyspec/changes/')
              && !p.startsWith('.sillyspec/.runtime/')
              && !p.startsWith('.sillyspec/quicklog/')) files.push(p)
          }
        }
        actual = { ok: true, form: 'worktree', files, sources: ['worktree:status-porcelain(HEAD-window)'], foreignExcluded: 0, foreignExcludedFiles: [], degradedReason: null, baseAnchor: null }
      }
    } else {
      const mod = await import('./verify-postcheck.js')
      if (typeof mod.resolveReconcileActualFiles !== 'function') {
        throw new Error('resolveReconcileActualFiles 未导出（依赖契约未就绪）')
      }
      actual = mod.resolveReconcileActualFiles({ cwd, specBase: sb, runtimeRoot, changeName })
    }
  } catch (e) {
    actualFailure = e && e.message ? String(e.message).split('\n')[0] : String(e)
  }

  const base = {
    mode: 'full-flow',
    ok: false,
    degradedReason: null,
    baseAnchor: null,
    totals: { files: 0, additions: 0, deletions: 0 },
    rows: [],
    excluded: { foreignDeclared: [] },
    note: null,
  }
  let noSnapshotDrift = false

  if (!actual || actual.ok === false) {
    // 实际侧整体失败：三态无锚不出表（fail-soft 单行提示由注入点兑现），计划侧降级信息一并带出
    const reason = actualFailure
      || (actual && actual.degradedReason)
      || '实际侧文件集解析失败'
    return { ...base, degradedReason: [reason, planDegraded].filter(Boolean).join('；') }
  }

  // —— execute --done 采集·apply-pathspec 归属收窄（quick-ec5fc714）：apply 时点在 .runtime
  // 落过本变更精确文件清单（worktree-apply.js 产 apply-pathspec-<change>.txt）——execute 采集
  // 形态（freshActual+collectPatch，仅 printExecuteScopeAudit 组合）下按它收窄 actual.files，
  // 快照/patch 冻**归属面**而非开放区间（平台仓实测：186KB 快照中 23/44 段为并行会话 docs
  // 同步等噪音）。查询面不收窄（快照说什么是什么）；pathspec 缺失退开放区间（in-place 等）。
  let narrowNote = null
  if (freshActual && collectPatch) {
    try {
      const pathspecFile = runtimeStatePath(runtimeRoot, `apply-pathspec-${changeName}.txt`)
      const owned = readFileSync(pathspecFile, 'utf8').split('\n').map(l => toPosix(l.trim())).filter(Boolean)
      if (owned.length > 0) {
        const ownedSet = new Set(owned)
        const before = actual.files.length
        actual = { ...actual, files: actual.files.filter(f => ownedSet.has(toPosix(f))) }
        // 收窄掉的并行噪音可见性保留（审计不静默挤走）
        const dropped = before - actual.files.length
        if (dropped > 0) {
          narrowNote = `快照已按 apply-pathspec 收窄至本变更归属文件（剔除开放区间并行文件 ${dropped} 个——它们归属各自会话/变更）`
        }
      }
    } catch { /* pathspec 缺失 → 开放区间（旧行为） */ }
  }

  // —— 已收尾变更·冻结快照优先（真实 > 冻结记录 > 实时开放区间）：归档变更的范围应封闭在
  // apply 时点，不随后续主仓改动漂移（quick-f5acdeeb）；quick-bd84b852 放宽——**post-apply
  // （分支已删 = execute 已 apply 收尾）的活跃变更同样收尾**，此后实时区间只会被并行演进泡大
  // （multi-agent-platform 2026-09-04 滞留变更实证：741 文件零提示刷屏）。execute --done 落的
  // 快照即冻结记录（含行数）——已收尾一律先出快照；实时窗口（开放区间）只作快照缺失的兜底，
  // note 明示会漂。tag 封闭区间不可用：分支上仅 baseline checkpoint（并行 WIP 快照），本变更
  // 改动经工作树 apply 从未 commit 到分支。 ——
  // freshActual（审查 C-F01）：verify 漂移 current 侧走快照捷径会变成快照比快照恒「一致」
  // （假阴性）；execute --done 采集重跑也会陈旧回写——两处传 true 绕过，快照捷径只留给查询面
  const settled = !freshActual && changeDirInfo && (changeDirInfo.archived || actual.form === 'post-apply')
  if (settled) {
    const snap = readScopeSnapshot(changeDirInfo.dir, runtimeRoot, changeName)
    if (snap && snap.rows.length > 0) {
      const settleLabel = changeDirInfo.archived ? '已归档' : 'execute 已收尾（分支已清理，待 verify/archive）'
      // repos[] 回放透传（2026-09-20 scope-audit-cross-repo，D-002@v1）：新快照（跨仓对账上线后
      // execute --done 落盘，complete.js `...snap` 展开零改动自动携带）原样回放；旧快照无该键
      // → undefined（JSON.stringify 自动省略——单仓/旧快照零新增字段，additive 契约）。
      const snapRepos = Array.isArray(snap.repos) ? snap.repos : undefined
      // 通道标注（2026-10-07-unify-close-trace）：新快照带 closedBy（flow done / execute --done）
      // ——thin 快照回放不再误标 execute --done；旧快照无键缺省兼容。
      const closeChannel = typeof snap.closedBy === 'string' && snap.closedBy ? snap.closedBy : 'execute --done'
      // 旧快照跨仓注记（R-07）：快照冻结于跨仓对账上线前（跨仓行恒 untouched 的 v1 ⊘ 形态、
      // 无 repos 键）——照旧回放不重算（「快照说什么是什么」契约不破），注记指明人工渠道
      // （该仓锚点锡点冻结在 execute-runs reviews，可人工 git diff 核实）。
      const legacyCrossNote = !snapRepos && snap.rows.some(r => r && r.crossRepo)
        ? '；快照冻结于跨仓对账上线前——跨仓段未按仓对账（⊘ 行为历史冻结值；如需跨仓真实态，该仓锚点锡点在 execute-runs reviews，可人工 git diff）'
        : ''
      // 行数补采：快照可能落盘于 apply 后、tag 锚落地前的窗口（行数列全 —）；tag 锚
      // （quick-df1fed77）恢复 merge-base 后，对冻结文件集按锚补采行数——文件集不重算
      // （冻结语义不变），仅行数从 — 复活；含主仓后续演进（同文件被再改会计入），口径标注。
      let rows = snap.rows
      let snapDegraded = snap.degradedReason || null
      // 补采只针对主仓行（评审 G1）：needsStats 排除 crossRepo 行——补采对主仓根跑，跨仓行
      // null 档会被主仓盘面误判成 {0,0,'deleted'} 伪数据（违反「不出伪数据」）；跨仓行数
      // 维持快照冻结值。
      const needsStats = rows.some(r => r && !r.crossRepo && !Number.isFinite(r.additions) && r.kind !== 'binary')
      if (needsStats && actual && actual.ok && actual.baseAnchor) {
        const paths = rows.filter(r => r && !r.crossRepo).map(r => (r && r.path ? toPosix(r.path) : '')).filter(Boolean)
        // 审查 C-F04：补采执行根走共享 resolveDiffRoot（form=worktree 时必须对 worktree 跑，
        // 与主链路 :629/:636 同源配对——直用 cwd 会基点×根错位）
        const stats = collectNumstatByPath(resolveDiffRoot(sb, changeName, actual.form, cwd), paths, { baseRef: actual.baseAnchor })
        let recovered = 0
        rows = rows.map(r => {
          if (!r || !r.path || Number.isFinite(r.additions) || r.kind === 'binary') return r
          if (r.crossRepo) return r // 跨仓行维持快照冻结值（G1：主仓根补采会产伪数据）
          const st = stats.get(toPosix(r.path))
          if (!st) return r
          recovered++
          return { ...r, additions: st.additions, deletions: st.deletions, kind: st.kind }
        })
        if (recovered > 0) snapDegraded = null
        return {
          ...base,
          ok: true,
          degradedReason: snapDegraded,
          baseAnchor: actual.baseAnchor,
          totals: { files: rows.length, ...sumTotals(rows) },
          rows,
          repos: snapRepos,
          excluded: snap.excluded && Array.isArray(snap.excluded.foreignDeclared)
            ? snap.excluded
            : { foreignDeclared: [] },
          patchSha256: snap.patchSha256 || null,
          patchStatus: snap.patchStatus || null,
          note: `${settleLabel}——${closeChannel} 时点冻结快照${snap.savedAt ? '（' + String(snap.savedAt).replace('T', ' ').slice(0, 19) + ' 落盘）' : ''}：文件集封闭在收尾时点，主仓后续新文件不进表；行数按锚 ${actual.baseAnchor.slice(0, 7)}→当前工作树 补采（同文件后续演进会计入）${legacyCrossNote}`,
        }
      }
      return {
        ...base,
        ok: true,
        degradedReason: snapDegraded,
        baseAnchor: typeof snap.baseAnchor === 'string' ? snap.baseAnchor : null,
        totals: snap.totals && typeof snap.totals === 'object'
          ? snap.totals
          : { files: snap.rows.length, ...sumTotals(snap.rows) },
        rows: snap.rows,
        repos: snapRepos,
        excluded: snap.excluded && Array.isArray(snap.excluded.foreignDeclared)
          ? snap.excluded
          : { foreignDeclared: [] },
        patchSha256: snap.patchSha256 || null,
        patchStatus: snap.patchStatus || null,
        note: `${settleLabel}——${closeChannel} 时点冻结快照${snap.savedAt ? '（' + String(snap.savedAt).replace('T', ' ').slice(0, 19) + ' 落盘）' : ''}：范围封闭在收尾时点，主仓后续改动不反映到本表；需要看当前工作区实时状态请跑 git status${legacyCrossNote}`,
      }
    }
    // —— thin flow done 冻结记录回放（2026-10-07-scope-audit-thin-patch-replay）：thin 轻量变更
    // flow done 只冻 change-patch.json + change.patch、不落 execute 快照——快照缺失时回读冻结件
    // 出真实三态（存量归档立即受益），不再落「实时开放区间 → 干净树空 → 清单全行计划未动
    // +0/−0」的失真链。文件集 = meta.files 过 filterDeliverableFiles（与 actual 侧同口径，
    // 治理工件不进表）；行数自冻结 patch 按段统计（parseFrozenPatchStats，自包含）；三态按
    // design 清单 pathMatches 判定（与主链路三态判定同款）；跨仓条目维持 v1 ⊘ untouched 形态
    // （thin 冻结件只有主仓 patch，不假装对账过）。
    const doneMeta = readChangePatchMeta(changeDirInfo.dir)
    if (doneMeta && doneMeta.files.length > 0) {
      const frozenFiles = filterDeliverableFiles([...new Set(doneMeta.files.map(toPosix).filter(Boolean))]).sort()
      const patchOk = doneMeta.patchStatus === 'ok'
      const segStats = patchOk ? parseFrozenPatchStats(readChangePatchText(changeDirInfo.dir)) : new Map()
      const doneRows = []
      const doneMatched = new Set()
      for (const f of frozenFiles) {
        // 段缺失（冻结面零 diff 文件）/ patch 采集失败 → 行数 null 档（—），不出伪数据
        const st = segStats.get(f) || { additions: null, deletions: null, kind: 'modified' }
        const row = { path: f, additions: st.additions, deletions: st.deletions, kind: st.kind }
        if (!planDegraded) {
          const entry = plannedEntries.find(e => pathMatches(f, e.path))
          if (entry) {
            doneMatched.add(entry.path)
            row.planned = entry.operation || null
            row.verdict = 'planned'
          } else {
            row.planned = null
            row.verdict = 'unplanned'
            const facility = classifyToolScaffold(f)
            if (facility) row.facility = facility
          }
        }
        doneRows.push(row)
      }
      // 计划未动补行：清单文件不在冻结面 → untouched 0/0（与主链路补行同款语义）
      for (const e of plannedEntries) {
        if (doneMatched.has(e.path)) continue
        doneRows.push(e.repo
          ? { path: e.path, planned: e.operation || null, additions: 0, deletions: 0, kind: 'modified', verdict: 'untouched', crossRepo: e.repo }
          : { path: e.path, planned: e.operation || null, additions: 0, deletions: 0, kind: 'modified', verdict: 'untouched' })
      }
      const doneSettleLabel = changeDirInfo.archived ? '已归档' : 'execute 已收尾（分支已清理，待 verify/archive）'
      const doneSavedAt = doneMeta.savedAt ? '，' + String(doneMeta.savedAt).replace('T', ' ').slice(0, 19) + ' 落盘' : ''
      return {
        ...base,
        ok: true,
        degradedReason: planDegraded,
        baseAnchor: typeof doneMeta.baseline === 'string' && /^[0-9a-f]{7,40}$/.test(doneMeta.baseline) ? doneMeta.baseline : null,
        totals: { files: doneRows.length, ...sumTotals(doneRows) },
        rows: doneRows,
        excluded: { foreignDeclared: [] },
        patchSha256: doneMeta.patchSha256 || null,
        patchStatus: doneMeta.patchStatus || null,
        // --file 冻结切片消费（getFileDiff 唯一读取方）：指向 change.patch，sha256 校验 A-F01 同款
        ...(patchOk ? { frozenPatchPath: join(changeDirInfo.dir, 'change.patch') } : {}),
        note: `${doneSettleLabel}——flow done 时点冻结 patch 记录（change-patch.json + change.patch${doneSavedAt}）：文件集与行数封闭在 done 时点（thin 轻量变更无 execute 快照），主仓后续改动不反映到本表${patchOk ? '' : '；冻结 patch 当时采集失败——行数列不可得（—），文件集仍为 done 时点冻结面'}；需要看当前工作区实时状态请跑 git status`,
      }
    }
    // 快照缺失 → 实时开放区间兜底（下方主链路），note 追加漂移警告
    noSnapshotDrift = true
  }

  const degraded = []
  if (planDegraded) degraded.push(planDegraded)
  const notes = []
  if (narrowNote) notes.push(narrowNote)
  // 已收尾但快照缺失（上方分支置位）：实时开放区间兜底，明示漂移语义——快照机制上线
  // （2026-09-10）前收尾的旧变更冻结记录无法重建，如实告知替代渠道。
  if (noSnapshotDrift) {
    notes.push('快照缺失（变更已收尾——已归档或 execute 分支已清理；快照与 flow done 冻结 patch 记录（change-patch.json）均无，无法重建冻结记录——快照机制与冻结件留档上线前收尾的变更即此形态）——下表为实时开放区间（基点→当前工作树，含并行会话与后续演进，随主仓改动漂移），非本变更冻结范围；记录态参考 verify-result.md / git log')
  }

  // —— 行数采集根与基点 ——
  // 形态 A（worktree 存活）：改动在 worktree 工作树，baseAnchor 是 meta 锚 commit——numstat
  // 必须对 worktree 跑（worktree 共享主仓对象库可解析锚 commit；对主仓跑会把主仓工作树当对比面）。
  // 判定与 resolveVerifyChangedFiles :1048 同款（读同一份 meta，非另造口径）。
  const numstatRoot = resolveDiffRoot(sb, changeName, actual.form, cwd)

  // 无锚点兜底（post-apply 分支已清理 / 归档形态）：行数按 HEAD 未提交窗口采集——与 quick 模式
  // 同口径（git diff HEAD --numstat 只含未提交改动，untracked 走 wc-l 档）；不再恒降级 —。
  let stats = new Map()
  let usedHeadFallback = false
  if (actual.baseAnchor) {
    stats = collectNumstatByPath(numstatRoot, actual.files, { baseRef: actual.baseAnchor })
  } else if ((actual.files || []).length > 0) {
    stats = collectNumstatByPath(numstatRoot, actual.files, { baseRef: 'HEAD' })
    usedHeadFallback = true
    notes.push('baseAnchor 缺失——行数按 HEAD 未提交窗口采集（不含已提交改动，quick 模式同口径；numstat 采集失败时行列为 —）')
  }

  // 他者声明排除面可见（R-04 同精神）+ 退栈名单消费（scope-audit-cross-repo-blindness 改进点 3）：
  // planned 文件被退栈排除但已写盘 → 该行标 suspectedForeignDone「疑似他者已实现·已退栈」，
  // 与真未动区分（名单来自 resolveReconcileActualFiles 新增的 foreignExcludedFiles）。
  const foreignExcludedSet = new Set((Array.isArray(actual.foreignExcludedFiles) ? actual.foreignExcludedFiles : []).map(toPosix))
  if (actual.foreignExcluded > 0) {
    notes.push(`实际侧另有 ${actual.foreignExcluded} 个文件按他者会话声明退栈未进本表——「计划未动」行标注「疑似他者已实现·已退栈」者即此类（声明即归属，git diff 核实）`)
  }

  // —— 计划侧跨仓段分仓真实对账（2026-09-20 scope-audit-cross-repo task-02，design Wave 2）——
  // 集成逻辑抽共享导出 reconcileCrossRepoPlan（2026-10-10-cross-repo-patch-freeze D-002@v1）：
  // heavy（本函数）与 thin（flow.js done）同源消费防口径漂移；本处行为等价（rows/repos/notes
  // 三产物原样并回）+ collectPatch 时 repos[].patch/patchSha256 增量。
  const crossRecon = reconcileCrossRepoPlan({ cwd, specBase: sb, runtimeRoot, changeName, planEntries: plannedEntries, collectPatch: !!collectPatch })
  const crossRepoRows = crossRecon.rows
  const crossRepoEntries = crossRecon.repos
  for (const n of crossRecon.notes) notes.push(n)
  const crossRepoKeys = crossRepoEntries.map(e => e.key)

  // —— 三态判定 ——
  const rows = []
  const matchedPlanned = new Set()
  for (const f of (Array.isArray(actual.files) ? actual.files : [])) {
    const path = toPosix(f)
    const st = stats.get(path) || degradedStat(numstatRoot, path)
    const row = { path, additions: st.additions, deletions: st.deletions, kind: st.kind }
    if (!planDegraded) {
      // 双向容差匹配（change-list.js pathMatches：相等/目录前缀/glob——design 清单可写 glob）
      const entry = plannedEntries.find(e => pathMatches(path, e.path))
      if (entry) {
        matchedPlanned.add(entry.path)
        row.planned = entry.operation || null
        row.verdict = 'planned'
      } else {
        row.planned = null
        row.verdict = 'unplanned'
        // 工具/平台脚手架（改进点 1 软桶）：CLI/平台自装文件不占「计划外」——硬排档
        // （.worktrees//.sillyspec-platform*/knowledge/local.yaml）已被 filterDeliverableFiles
        // 滤出不进 actual；此处打标的是可能正当交付的软档（.claude/skills/、CLAUDE.md、
        // attachments/），范围视图归入「工具/平台设施」桶。
        const facility = classifyToolScaffold(path)
        if (facility) row.facility = facility
      }
    }
    rows.push(row)
  }
  // 计划未动：清单文件无实际改动 → 补行（行数 0/0）；计划侧降级时不产（plannedEntries 为空天然不跑）
  for (const e of plannedEntries) {
    // 跨仓条目：由上方跨仓链路产出行（真实三态或 degraded ⊘ 形态）——主仓补行不接管
    // （旧行为的 untouched+crossRepo 补行即跨仓恒「计划未动」的失真源头，task-02 接管点）
    if (e.repo) continue
    if (matchedPlanned.has(e.path)) continue
    const row = { path: e.path, planned: e.operation || null, additions: 0, deletions: 0, kind: 'modified', verdict: 'untouched' }
    // 退栈排除 + 盘面已存在 → 他者会话已写盘（改进点 3）；NEW: 前缀剥除后比对（pathMatches 同款口径）
    const norm = toPosix(e.path).replace(/^NEW:/, '')
    if (foreignExcludedSet.has(norm) && existsSync(join(numstatRoot, norm))) row.suspectedForeignDone = true
    rows.push(row)
  }

  // 信封 repos[]（--json 契约 v2，仅计划侧含跨仓条目时输出——单仓变更/预执行视图零新增字段，
  // additive）：main 条目首位（repoPath=null 不冗余；anchor.source='main-<form>' 包装主仓
  // baseAnchor；totals 只计主仓行——跨仓行并入前取）+ 各跨仓仓条目（内核透传锚点/该仓行三态
  // 计数/degraded 态）。顶层 totals 保持全表合计（下方 sumTotals(rows)——跨仓行并入后自然
  // 计入，多仓变更合计随真实化变化正是修复目标：现状恒 0/0 是失真）。
  let reposOut = null
  if (crossRepoKeys.length > 0) {
    reposOut = [
      {
        key: 'main',
        repoPath: null,
        anchor: { source: `main-${actual.form}`, base: actual.baseAnchor || null, head: null, label: `${actual.form} 主仓锚` },
        totals: repoTotals(rows),
        degraded: false,
        degradedReason: null,
      },
      ...crossRepoEntries,
    ]
  }
  // 跨仓行并入总表（主仓行在前、跨仓组按 repoKey 声明序追加——顶层 totals 与 rows 消费方
  // 无序假设，渲染面 task-03 按 crossRepo 分组）
  rows.push(...crossRepoRows)

  // 冻结 patch（collectPatch，execute --done 落盘方消费）：与行数同根同锚（numstatRoot +
  // baseAnchor；无锚 HEAD 兜底同口径），全窗口 diff + untracked 自拼 hunk（buildFrozenPatch）
  const frozenPatch = collectPatch
    ? buildFrozenPatch(numstatRoot, actual.files, { baseRef: actual.baseAnchor || 'HEAD' })
    : undefined

  return {
    ...base,
    ok: true,
    degradedReason: degraded.length > 0 ? degraded.join('；') : null,
    baseAnchor: actual.baseAnchor || (usedHeadFallback ? 'head-uncommitted-window' : null),
    totals: { files: rows.length, ...sumTotals(rows) },
    rows,
    ...(reposOut ? { repos: reposOut } : {}),
    excluded: { foreignDeclared: [] },
    frozenPatch,
    note: notes.length > 0 ? notes.join('；') : null,
  }
}

/**
 * 跨仓对账集成层（2026-10-10-cross-repo-patch-freeze D-002@v1，自 computeFullFlowAudit 内联段
 * 抽出——heavy（computeFullFlowAudit）与 thin（flow.js done）同源消费防两份口径漂移；复用
 * collectRepoActual 共享内核（2026-09-20「单一真相源」哲学））。
 *
 * planEntries 按 e.repo 分组，每组调 collectRepoActual 在**该仓**取 actual（锚点：A
 * reviews-range > B' worktree-baseline > B head~1-window > C head-uncommitted-window >
 * degraded），主仓同款三类差集出真实三态行 + 行数；degraded 仓退 ⊘ 形态（untouched +
 * crossRepo + degradedReason），不炸调用方表（D-006 fail-soft）。行数由本层对内核产物跑
 * collectNumstatByPath（内核不 import 本模块防环，评审 G3——调用方职责）。
 *
 * collectPatch=true 时每仓增 patch 采集（D-001@v1/D-003@v1）：窗口与行数同根同窗——A/B' 档
 * 锚 hash 为 baseRef；B 档字面 HEAD~1、C 档字面 HEAD（工作树口径含 untracked 自拼 hunk）；
 * buildFrozenPatch 失败或空窗 → patch=null 不出伪件；sha256 走 sha256PatchNormalized（LF 归一，
 * autocrlf 跨平台一致）。collectPatch=false 不产 patch 两键（additive 契约，既有读方零感知）。
 *
 * @param {{ cwd: string, specBase: string, runtimeRoot?: string|null, changeName?: string|null,
 *           planEntries: Array<{path, operation?, repo?}>, collectPatch?: boolean }} args
 * @returns {{ rows: Array<object>, repos: Array<object>, notes: string[] }}
 *   rows 带 crossRepo 标记（真实三态或 degraded ⊘）；repos 条目
 *   { key, repoPath, anchor, totals, degraded, degradedReason, patch?, patchSha256? }；
 *   notes 为调用方 note 链的增量行（跨仓计数行 + 降级行）。
 */
export function reconcileCrossRepoPlan({ cwd, specBase, runtimeRoot, changeName, planEntries, collectPatch = false, crossBaselines = null }) {
  const rows = []
  const repos = []
  const notes = []
  const planned = Array.isArray(planEntries) ? planEntries : []
  const crossRepoKeys = [...new Set(planned.map(e => e.repo).filter(Boolean))]
  if (crossRepoKeys.length === 0) return { rows, repos, notes }
  const crossCount = planned.filter(e => e.repo).length
  notes.push(`计划侧含 ${crossCount} 个跨仓文件（repo：${crossRepoKeys.join('、')}）——已按 local.yaml repos 注册表分仓对账（各仓锚点档见 repos[].anchor）`)
  for (const repoKey of crossRepoKeys) {
    const entries = planned.filter(e => e.repo === repoKey)
    const repoRows = []
    let repoActual = null
    let repoFailure = null
    try {
      repoActual = collectRepoActual({ repoKey, specBase, cwd, runtimeRoot, changeName, crossBaselines })
    } catch (e) {
      repoFailure = e && e.message ? String(e.message).split('\n')[0] : String(e)
    }
    if (repoFailure || !repoActual || repoActual.degradedReason) {
      // degraded 仓（内核 fail-soft 产物或调用点异常）：⊘ 形态回退——该组行恒 untouched，
      // 降级原因进 note 与 repos[] 条目（平台消费方可感知），调用方主表不受影响。
      const reason = repoFailure
        ? `内核采集异常: ${repoFailure}`
        : (repoActual && repoActual.degradedReason) || '跨仓采集不可用'
      for (const e of entries) {
        repoRows.push({ path: e.path, planned: e.operation || null, additions: 0, deletions: 0, kind: 'modified', verdict: 'untouched', crossRepo: repoKey })
      }
      notes.push(`跨仓 ${repoKey} 对账降级: ${reason}`)
      repos.push({
        key: repoKey,
        repoPath: repoActual ? repoActual.repoPath : null,
        anchor: repoActual ? repoActual.anchor : { source: 'degraded', base: null, head: null, label: 'degraded' },
        totals: repoTotals(repoRows),
        degraded: true,
        degradedReason: reason,
        ...(collectPatch ? { patch: null, patchSha256: null } : {}),
      })
      rows.push(...repoRows)
      continue
    }
    // 真实三态：该仓 actual（filterDeliverableFiles 过滤，主仓口径）× 该组声明面 pathMatches
    // 双向容差（glob/目录前缀兼容，design 清单可写 glob）→ planned / unplanned / untouched
    // 工具治理模板同源剔除（2026-10-19-cross-repo-face-tool-filter）：跨仓面（rows/totals/
    // patch）与主仓冻结面同口径，不让 .claude/.codex 等注入面刷屏跨仓交付。
    const repoFiles = [...new Set(filterDeliverableFiles(repoActual.files).filter(Boolean))]
      .filter((f) => !isToolGovernancePath(f))
      .map(toPosix).sort()
    const repoStats = collectNumstatByPath(repoActual.repoPath, repoFiles, { baseRef: repoActual.anchor.base })
    const repoMatched = new Set()
    for (const f of repoFiles) {
      const path = toPosix(f)
      const st = repoStats.get(path) || degradedStat(repoActual.repoPath, path)
      const row = { path, planned: null, additions: st.additions, deletions: st.deletions, kind: st.kind, verdict: 'unplanned', crossRepo: repoKey }
      const entry = entries.find(e => pathMatches(path, e.path))
      if (entry) {
        repoMatched.add(entry.path)
        row.planned = entry.operation || null
        row.verdict = 'planned'
      } else {
        // 工具/平台脚手架软桶（主仓 unplanned 行同款）：CLI/平台自装文件不占「计划外」逐条清单
        const facility = classifyToolScaffold(path)
        if (facility) row.facility = facility
      }
      repoRows.push(row)
    }
    // 声明未动：该仓清单文件无实际改动 → 补行（行数 0/0，主仓补行同款；crossRepo 恒带）
    for (const e of entries) {
      if (repoMatched.has(e.path)) continue
      repoRows.push({ path: e.path, planned: e.operation || null, additions: 0, deletions: 0, kind: 'modified', verdict: 'untouched', crossRepo: repoKey })
    }
    // patch 采集（D-001/D-003）：窗口 = 行数窗口——锚 hash 优先；B/C 档降级锚用字面 ref
    // （head~1-window → HEAD~1；head-uncommitted-window → HEAD），工作树口径含 untracked。
    let patch = null
    let patchSha256 = null
    if (collectPatch && repoFiles.length > 0) {
      const patchBase = repoActual.anchor.base
        || (repoActual.anchor.source === 'head~1-window' ? 'HEAD~1'
          : repoActual.anchor.source === 'head-uncommitted-window' ? 'HEAD'
          : null)
      if (patchBase) {
        const text = buildFrozenPatch(repoActual.repoPath, repoFiles, { baseRef: patchBase })
        if (typeof text === 'string' && text.length > 0) {
          patch = text
          patchSha256 = sha256PatchNormalized(text)
        }
      }
    }
    repos.push({
      key: repoKey,
      repoPath: repoActual.repoPath,
      anchor: repoActual.anchor,
      totals: repoTotals(repoRows),
      degraded: false,
      degradedReason: null,
      ...(collectPatch ? { patch, patchSha256 } : {}),
    })
    rows.push(...repoRows)
  }
  return { rows, repos, notes }
}

/**
 * 变更范围对账纯函数（scope-audit 命令与三处阶段注入的唯一数据源，D-003）。
 *
 * 模式自动判定：changeName 匹配 quick-<8hex> 且 locateQuickSessionGuard 命中 → quick；
 * 形态命中但 guard 缺失 → ok=false（命令层 exit 1 提示会话不存在）；否则 full-flow。
 *
 * 全 advisory（D-006）：不抛错、不写门禁状态；任何内部异常 catch 后并入 degradedReason。
 * 纯读无落盘。返回结构见 design.md 接口定义（--json 直接序列化）。
 *
 * @param {{ cwd: string, specBase?: string|null, changeName: string, platformOpts?: object|null }} opts
 *   - cwd：仓库根（git 调用根；quick 模式实际用会话创建根——祖先链定位防 cd 漂移）
 *   - specBase：.sillyspec 根（缺省 join(cwd,'.sillyspec')；平台模式传 specRoot）
 *   - platformOpts：{ runtimeRoot?, specDriftAnchor? }（resolveRuntimeRoot 消费，可 null）
 * @returns {Promise<{
 *   mode: 'quick'|'full-flow', ok: boolean, degradedReason: string|null, baseAnchor: string|null,
 *   totals: { files: number, additions: number, deletions: number },
 *   rows: Array<{ path: string, planned?: string|null, declared?: boolean,
 *                 additions: number|null, deletions: number|null,
 *                 kind: 'binary'|'new'|'modified'|'deleted',
 *                 verdict?: 'planned'|'unplanned'|'untouched', attribution?: 'declared'|'soft'|'undeclared',
 *                 crossRepo?: string, suspectedForeignDone?: boolean, facility?: 'tool'|'platform' }>,
 *   （crossRepo/suspectedForeignDone/facility 为 scope-audit-cross-repo-blindness 改进点 1/2/3
 *     增量字段：跨仓条目标 repoKey / 退栈排除但已写盘的 planned 文件 / 计划外行里的工具平台
 *     脚手架桶——均为按存在性读取，缺省无字段零回归）
 *   excluded: { foreignDeclared: Array<{ file: string, sessions: string[] }> },
 *   repos?: Array<{ key: 'main'|string, repoPath: string|null,
 *                    anchor: { source: string, base: string|null, head: string|null, label: string },
 *                    totals: { files: number, additions: number, deletions: number,
 *                              planned: number, unplanned: number, untouched: number },
 *                    degraded: boolean, degradedReason: string|null }>,
 *   note?: string|null,
 *   gateProfile?: object|null }>}
 *   repos（2026-09-20 scope-audit-cross-repo task-02，--json 契约 v2 增量信封，消费方=平台）：
 *   仅 full-flow 模式且计划侧含跨仓条目、非预执行形态时输出（单仓变更/预执行视图零新增字段，
 *   additive）；main 条目始终首位（只计主仓行），跨仓条目按内核透传锚点档 + 该仓行三态计数，
 *   degraded 仓（未注册/不可达/git 不可用）totals 恒全 untouched、degradedReason 非空。跨仓行
 *   verdict 为真实三态（design 接口定义「行级」表）；degraded 仓/预执行/旧快照回放行保持 v1
 *   ⊘ 语义（恒 untouched + crossRepo）。settled 快照回放原样透传 snap.repos（旧快照无键不输出）。
 *   gateProfile（2026-09-14-quick-exit-tiered-gates task-03 增量字段，消费方按存在性读取）：
 *   仅 quick 模式携带——实时态透传 auditQuickCompletion 挂的 review.gateProfile（不重复计算）；
 *   冻结重放态透传 quicklog/patches 记录冻结值（旧记录无 → rows 文件清单现算重放）。full-flow
 *   全流程变更恒无该字段（零回归契约）。
 */
export async function computeChangeScopeAudit({ cwd, specBase, changeName, platformOpts, collectPatch, freshActual } = {}) {
  const empty = {
    mode: 'full-flow', ok: false, degradedReason: null, baseAnchor: null,
    totals: { files: 0, additions: 0, deletions: 0 },
    rows: [], excluded: { foreignDeclared: [] }, note: null,
  }
  try {
    if (!cwd || !changeName) {
      return { ...empty, degradedReason: '参数缺失：cwd 与 changeName 必填' }
    }
    // ql-xxx 反查（「为什么不直接用 ql-xxx 查」根治）：patches 记录按 qlId 命名且 json 冗余
    // sessionId——ql-xxx → quick-xxx 映射在 patches 里持久可查（guard 已清也能出记录态）。
    // 提升到 quick 判定外层：ql-xxx 不匹配 QUICK_SID_RE，在内部分支永远进不去。
    if (QL_ID_RE.test(changeName)) {
      const byQl = findQuickSessionByQlId(cwd, changeName)
      if (byQl) {
        const rec = { record: byQl.record, patchPath: byQl.patchPath, qlId: byQl.qlId, specBase: byQl.specBase }
        return buildQuickRecordResult(rec, changeName)
      }
      return {
        ...empty,
        mode: 'quick',
        degradedReason: `quick 条目 ${changeName} 在 quicklog/patches/ 无记录——会话未产生改动、早于记录机制，或 patches 目录已被清理`,
      }
    }
    // quick 模式判定（pattern + guard 双条件，与 run/command.js :140/:652 口径一致）
    if (QUICK_SID_RE.test(changeName)) {
      const located = locateQuickSessionGuard(cwd, changeName)
      if (located) {
        return await computeQuickAudit({ cwd, platformOpts, sessionId: changeName, located, collectPatch })
      }
      // guard 已清理（会话收尾）→ quicklog/patches/ 记录态反查（quick-359a48f1）：
      // 命中出冻结记录（行数为 --done 时点真值），patch 可供 --file 切片
      const rec = findQuickPatchRecord(cwd, changeName)
      if (rec) {
        return buildQuickRecordResult(rec, changeName)
      }
      return {
        ...empty,
        mode: 'quick',
        degradedReason: `quick 会话 ${changeName} 不存在（guard 已清理且 quicklog/patches/ 无记录——会话未产生改动或早于记录机制）`,
      }
    }
    return await computeFullFlowAudit({ cwd, specBase, changeName, platformOpts, collectPatch, freshActual })
  } catch (e) {
    // fail-soft 兜底（D-006 / 兼容策略）：注入点只打一行提示，不阻断阶段完成
    return {
      ...empty,
      degradedReason: `scope-audit 内部异常: ${e && e.message ? String(e.message).split('\n')[0] : e}`,
    }
  }
}

/**
 * 单文件 diff 内容查看（quick-63776328）：按对账同源锚点跑 `git diff --no-color <baseRef> -- <file>`
 * 出完整变化内容（git 原生 diff 格式）。锚点/执行根与表格行数同口径——worktree 形态 A 对
 * worktree 工作树跑、quick 对会话根跑、归档冻结形态用快照补采基点；无锚时 HEAD 未提交窗口兜底。
 *
 * 跨仓行路由（2026-09-20 scope-audit-cross-repo task-03，D-002@v1）：filePath 命中结果 rows 的
 * crossRepo 行 → 跳过主仓冻结 patch 捷径与主仓锚链，在该仓根出 diff——A 档（reviews 锡点
 * base..head 封闭区间=跨仓版冻结档）优先，B 档实时窗口兜底，C 档注记看本体；旧快照（无 repos
 * 键）锚点不可得 → 提示人工渠道。主仓行路径零变化。
 *
 * untracked 新文件不在 git diff 内（整个文件都是新增）→ note 提示看文件本体；该锚点窗口
 * 无改动 → diff 空串 + note。纯读 fail-soft。
 *
 * @param {{ cwd: string, specBase?: string|null, changeName: string, platformOpts?: object|null, filePath: string }} opts
 * @returns {Promise<{ ok: boolean, mode: string, root: string, baseRef: string|null,
 *   anchorLabel: string|null, diff: string|null, note: string|null }>}
 */
export async function getFileDiff({ cwd, specBase, changeName, platformOpts, filePath } = {}) {
  if (!cwd || !changeName || !filePath) {
    return { ok: false, mode: 'full-flow', root: cwd || '', baseRef: null, anchorLabel: null, diff: null, note: '参数缺失：cwd / changeName / filePath 必填' }
  }
  try {
    const result = await computeChangeScopeAudit({ cwd, specBase, changeName, platformOpts })
    const norm = toPosix(filePath)
    const sb = specBase || join(cwd, '.sillyspec')

    // —— 跨仓行路由（2026-09-20 scope-audit-cross-repo task-03，D-002@v1）——
    // filePath 命中结果 rows 的跨仓行（crossRepo 字段）→ **先于主仓冻结 patch 捷径**改在该仓
    // 出 diff（防两仓同相对路径被主仓 patch 误切 + 跨仓内容不在主仓 patch 内会被误报「窗口外
    // 文件」，评审交叉点⑤）。A 档（repos[].anchor 的 base+head = execute task reviews 锡点
    // 区间）优先 `git diff base..head -- file` 在该仓根执行（封闭区间 = 跨仓版冻结档，收尾后
    // 不漂）；B 档实时窗口兜底；C 档仅 status 面（无 diff 锚）→ 注记看本体。主仓行不进本分支，
    // 全链零变化。
    const crossRow = Array.isArray(result.rows)
      ? result.rows.find(x => x && typeof x === 'object' && toPosix(x.path) === norm && x.crossRepo)
      : null
    if (crossRow) {
      const repoKey = crossRow.crossRepo
      // 无 repos 键 = 旧快照回放态（v1：跨仓行恒 untouched 无锚）——该仓锚点不可得，不猜：
      // 按快照契约提示人工渠道（R-07 同款语义：锚点锡点冻在 execute-runs reviews）
      if (!Array.isArray(result.repos)) {
        return { ok: true, mode: result.mode, root: cwd, baseRef: null, anchorLabel: null, diff: null,
          note: '跨仓行快照冻结于跨仓对账上线前——请到该仓人工 git diff' }
      }
      const repoEntry = result.repos.find(x => x && typeof x === 'object' && x.key === repoKey)
      if (!repoEntry) {
        return { ok: false, mode: result.mode, root: cwd, baseRef: null, anchorLabel: null, diff: null,
          note: `跨仓 ${repoKey} 的 repos 信封条目缺失——锚点不可得` }
      }
      if (repoEntry.degraded || !repoEntry.repoPath) {
        return { ok: false, mode: result.mode, root: repoEntry.repoPath || cwd, baseRef: null, anchorLabel: null, diff: null,
          note: `跨仓 ${repoKey} 不可达${repoEntry.degradedReason ? '——' + repoEntry.degradedReason : ''}` }
      }
      const anchor = repoEntry.anchor && typeof repoEntry.anchor === 'object' ? repoEntry.anchor : null
      // A 档：reviews base..head 封闭区间（冻结语义，无后续演进混入）
      if (anchor && anchor.base && anchor.head) {
        const range = `${anchor.base}..${anchor.head}`
        const rangeLabel = '跨仓 reviews 锡点区间（冻结语义，无后续演进混入）'
        const rd = safeGit(repoEntry.repoPath, ['diff', '--no-color', range, '--', norm], { timeout: 30 * 1000 })
        if (rd.error) {
          return { ok: false, mode: result.mode, root: repoEntry.repoPath, baseRef: range, anchorLabel: '跨仓 reviews 锡点区间', diff: null,
            note: `git diff 执行失败: ${rd.error}` }
        }
        const diff = rd.value || ''
        if (diff) {
          return { ok: true, mode: result.mode, root: repoEntry.repoPath, baseRef: range, anchorLabel: rangeLabel, diff, note: null }
        }
        // 空 diff：盘上存在且未跟踪 → 新文件看本体（tracked 查询同主仓逻辑）；否则区间内无改动
        if (existsSync(join(repoEntry.repoPath, norm))) {
          const tracked = safeGit(repoEntry.repoPath, ['ls-files', '--', norm], { timeout: 15 * 1000 })
          if (!tracked || !tracked.value || !tracked.value.trim()) {
            return { ok: true, mode: result.mode, root: repoEntry.repoPath, baseRef: range, anchorLabel: '跨仓 reviews 锡点区间', diff: null,
              note: '未跟踪新文件——不在 git diff 内，文件全部行为新增；直接查看文件本体' }
          }
        }
        return { ok: true, mode: result.mode, root: repoEntry.repoPath, baseRef: range, anchorLabel: '跨仓 reviews 锡点区间', diff: '',
          note: '该文件在此区间无 diff（未改动）' }
      }
      // C 档：仅 status 面（该仓无 diff 锚——未提交窗口），git diff 无意义 → 直接指引看本体
      if (anchor && anchor.source === 'head-uncommitted-window') {
        return { ok: true, mode: result.mode, root: repoEntry.repoPath, baseRef: 'HEAD', anchorLabel: anchor.label || 'HEAD 未提交窗口', diff: null,
          note: '该仓无 diff 锚（未提交窗口）——直接查看文件本体' }
      }
      // B 档（head~1-window）及未知降级锚（base=null）：实时窗口兜底——diff HEAD 与主仓无锚
      // 兜底同口径，anchorLabel 带该仓降级锚档位、note 注明含后续演进
      const liveLabel = anchor && typeof anchor.label === 'string' && anchor.label ? anchor.label : 'HEAD 未提交窗口（降级锚兜底）'
      const ld = safeGit(repoEntry.repoPath, ['diff', '--no-color', 'HEAD', '--', norm], { timeout: 30 * 1000 })
      if (ld.error) {
        return { ok: false, mode: result.mode, root: repoEntry.repoPath, baseRef: 'HEAD', anchorLabel: liveLabel, diff: null,
          note: `git diff 执行失败: ${ld.error}` }
      }
      const liveDiff = ld.value || ''
      if (liveDiff) {
        return { ok: true, mode: result.mode, root: repoEntry.repoPath, baseRef: 'HEAD', anchorLabel: liveLabel, diff: liveDiff,
          note: '跨仓降级锚（非 reviews 锡点区间）——实时窗口 diff，含该仓后续演进' }
      }
      if (existsSync(join(repoEntry.repoPath, norm))) {
        const tracked = safeGit(repoEntry.repoPath, ['ls-files', '--', norm], { timeout: 15 * 1000 })
        if (!tracked || !tracked.value || !tracked.value.trim()) {
          return { ok: true, mode: result.mode, root: repoEntry.repoPath, baseRef: 'HEAD', anchorLabel: liveLabel, diff: null,
            note: '未跟踪新文件——不在 git diff 内，文件全部行为新增；直接查看文件本体' }
        }
      }
      return { ok: true, mode: result.mode, root: repoEntry.repoPath, baseRef: 'HEAD', anchorLabel: liveLabel, diff: '',
        note: '该文件在此锚点窗口内无 diff（未改动）' }
    }

    // —— 真·当时内容比对（quick-359a48f1）：已收尾变更优先冻结 patch 切片 ——
    // ① quick 记录态自带 frozenPatchPath；② full-flow 变更目录 change.patch（单套新形态，
    // 2026-10-09-close-trace-single-set）→ scope-audit.patch（存量 heavy 归档兜底）。
    // patch 冻结在收尾时点，不含后续演进——实时锚 diff 只作 patch 缺失的兜底（口径标注）。
    // A-F01：读取时按 json 记录的 patchSha256 校验，不匹配显式告警（防低级篡改）。
    const patchRecord = result.frozenPatchPath
      ? { path: result.frozenPatchPath, sha: result.patchSha256 || null }
      : (() => {
          const d = resolveChangeDir(sb, changeName)
          if (!d) return null
          for (const name of ['change.patch', 'scope-audit.patch']) {
            const p = join(d.dir, name)
            if (existsSync(p)) return { path: p, sha: null }
          }
          return null
        })()
    let recordedSha = patchRecord ? patchRecord.sha : null
    if (patchRecord && !recordedSha && result.rows) {
      // json 里未直接带回 hash（记录态捷径不透传）→ 读 json 原文取（快照/quick 记录都存该
      // 字段）。full-flow 伴生 json：change-patch.json（新形态顶级键）优先，旧形态 heavy
      // 归档（无 change-patch.json）兜底读 scope-audit.json。
      try {
        const d = resolveChangeDir(sb, changeName)
        const companionPath = result.frozenPatchPath
          ? result.frozenPatchPath.replace(/\.patch$/, '.json')
          : (d && existsSync(join(d.dir, 'change-patch.json'))
              ? join(d.dir, 'change-patch.json')
              : join(d.dir, 'scope-audit.json'))
        const snapRaw = JSON.parse(readFileSync(companionPath, 'utf8'))
        recordedSha = snapRaw.patchSha256 || null
      } catch { /* json 不可读 → 无 hash 可校验（null=不校验） */ }
    }
    const frozenPatch = (patchRecord
        && (() => { try { return readFileSync(patchRecord.path, 'utf8') } catch { return null } })())
    if (frozenPatch !== null && frozenPatch !== undefined && patchRecord) {
      const integrity = verifyPatchIntegrity(recordedSha, frozenPatch)
      if (integrity === false) {
        return { ok: false, mode: result.mode, root: cwd, baseRef: null, anchorLabel: '冻结 patch', diff: null, note: '⚠️ 冻结 patch 与快照记录的 patchSha256 不匹配——记录可能被篡改，审计前人工核验（git 历史比对）' }
      }
      const sliced = slicePatchForFile(frozenPatch, norm)
      if (sliced) {
        return { ok: true, mode: result.mode, root: cwd, baseRef: null, anchorLabel: '冻结 patch（收尾时点内容，无后续演进混入）', diff: sliced, note: null }
      }
      return { ok: true, mode: result.mode, root: cwd, baseRef: null, anchorLabel: '冻结 patch', diff: null, note: '该文件不在冻结 patch 内（窗口外文件）' }
    }
    if (result.patchStatus === 'failed') {
      return { ok: true, mode: result.mode, root: cwd, baseRef: null, anchorLabel: '冻结记录', diff: null, note: '冻结 patch 当时采集失败（非无改动）——退实时锚比对' }
    }

    // 锚点解析（语义锚 head-uncommitted-window → 实际 baseRef 'HEAD'；无锚同兜底并标注）
    let baseRef = 'HEAD'
    let anchorLabel = 'HEAD 未提交窗口（无锚点兜底）'
    if (result.baseAnchor && /^[0-9a-f]{7,40}$/.test(result.baseAnchor)) {
      baseRef = result.baseAnchor
      anchorLabel = result.baseAnchor
    } else if (result.baseAnchor === 'head-uncommitted-window') {
      anchorLabel = 'HEAD 未提交窗口'
    }

    // 执行根：quick=会话创建根（防 cd 漂移）；full-flow=resolveDiffRoot 共享口径
    let root = cwd
    if (result.mode === 'quick') {
      const located = locateQuickSessionGuard(cwd, changeName)
      if (located) root = dirname(located.specBase)
    } else {
      const form = _readWorktreeMeta(sb || null, cwd, changeName) ? 'worktree' : 'post-apply'
      root = resolveDiffRoot(sb, changeName, form, cwd)
    }

    const r = safeGit(root, ['diff', '--no-color', baseRef, '--', norm], { timeout: 30 * 1000 })
    if (r.error) {
      return { ok: false, mode: result.mode, root, baseRef, anchorLabel, diff: null, note: `git diff 执行失败: ${r.error}` }
    }
    const diff = r.value || ''
    if (diff) return { ok: true, mode: result.mode, root, baseRef, anchorLabel, diff, note: null }
    // 空 diff：窗口内未改 / untracked 新文件（git diff 不含 untracked）
    if (existsSync(join(root, norm))) {
      const tracked = safeGit(root, ['ls-files', '--', norm], { timeout: 15 * 1000 })
      if (!tracked || !tracked.value || !tracked.value.trim()) {
        return { ok: true, mode: result.mode, root, baseRef, anchorLabel, diff: null, note: '未跟踪新文件——不在 git diff 内，文件全部行为新增；直接查看文件本体' }
      }
    }
    return { ok: true, mode: result.mode, root, baseRef, anchorLabel, diff: '', note: '该文件在此锚点窗口内无 diff（未改动）' }
  } catch (e) {
    return { ok: false, mode: 'full-flow', root: cwd, baseRef: null, anchorLabel: null, diff: null, note: `getFileDiff 内部异常: ${e && e.message ? String(e.message).split('\n')[0] : e}` }
  }
}

/** verdict / attribution → 展示标记（人类可读面；BIN 为 binary 行数占位，— 为降级占位）。
 *  行级标注优先（scope-audit-cross-repo-blindness 改进点 1/2/3）：跨仓 > 疑似他者已实现 > 设施桶 */
const VERDICT_LABEL = {
  planned: '✓ 计划内',
  unplanned: '⚠️ 计划外',
  untouched: '⚠️ 计划未动',
}
const CROSS_REPO_LABEL = '⊘ 跨仓（本表不含）'
const SUSPECTED_FOREIGN_LABEL = '⚠️ 计划未动（疑似他者已实现·已退栈）'
const FACILITY_LABEL = '⚠️ 计划外（工具/平台设施）'
const ATTRIBUTION_LABEL = {
  declared: '✓ 已声明',
  soft: '🔍 软归属',
  undeclared: '⚠️ 未声明',
}

function fmtCount(n) {
  if (Number.isFinite(n)) return String(n)
  return null // binary / 降级 → 由调用侧定占位
}

/**
 * 人类可读表渲染（含汇总行与 ⚠️ 标记；design 接口定义 renderScopeAuditTable）。
 *
 * 防御式：result 任意字段缺失/畸形不抛（advisory 展示层）。opts.maxRows 截断 + 指引行
 * （R-03：大表注入场景由调用方传 60，命令直跑缺省全表）。
 * [gate] 画像段（task-03，gate-table-section）：result.gateProfile 存在时（quick 模式）追加
 * 级别/跨度/模块/风险命中/缺失检查项段；字段缺失/为 null（full-flow / 重放不可得）→ 零输出零回归。
 *
 * @param {object} result computeChangeScopeAudit 返回值
 * @param {{ maxRows?: number }} [opts] 可选截断（缺省不截）
 * @returns {string}
 */
export function renderScopeAuditTable(result, opts = {}) {
  const r = result && typeof result === 'object' ? result : {}
  const rows = Array.isArray(r.rows) ? r.rows : []
  const totals = r.totals && typeof r.totals === 'object' ? r.totals : {}
  const excluded = r.excluded && typeof r.excluded === 'object' ? r.excluded : {}
  const foreignDeclared = Array.isArray(excluded.foreignDeclared) ? excluded.foreignDeclared : []
  const lines = []

  const modeLabel = r.mode === 'quick' ? `quick 会话（${r.baseAnchor || 'quick-window'}）` : 'full-flow 变更'
  lines.push(`📋 变更范围对账（${modeLabel}）`)

  if (r.ok === false) {
    lines.push(`   ⚠️ ${r.degradedReason || '对账不可用'}`)
    return lines.join('\n')
  }

  lines.push(`   基点: ${r.baseAnchor || '（无锚点——行数列降级）'}`)
  if (r.degradedReason) lines.push(`   ⚠️ 降级: ${r.degradedReason}`)

  if (rows.length === 0) {
    lines.push('   （无对账行）')
    if (r.note) lines.push(`   ℹ️ ${r.note}`)
    return lines.join('\n')
  }

  // 表头：full-flow 出三态列（计划侧降级时 rows 无 verdict → 走归属列兜底展示路径）
  const hasVerdict = rows.some(x => x && x.verdict)
  const hasAttribution = rows.some(x => x && x.attribution)
  if (hasVerdict) lines.push('   文件                                    三态          +行   -行   类型')
  else if (hasAttribution) lines.push('   文件                                    归属          +行   -行   类型')
  else lines.push('   文件                                                  +行   -行   类型')

  const maxRows = Number.isFinite(opts.maxRows) && opts.maxRows > 0 ? opts.maxRows : Infinity
  const shown = rows.slice(0, maxRows)
  // ── 跨仓行 label 判定基（2026-09-20 scope-audit-cross-repo task-03，design Wave 2 渲染面）──
  // repos[] 信封存在（task-02 起 full-flow 真实对账产出 / 新快照回放）→ 非 degraded 仓的跨仓行
  // 出真实三态带仓标（`✓ 计划内 [key]` 形态）；degraded 仓与**无 repos 键**的旧形态（v1 快照
  // 回放 / 预执行清单视图——行 verdict 恒 untouched，与真实 untouched 在行内不可区分）保留
  // v1 ⊘ 标记（历史形态兼容，不假装对账过）。
  const reposEnvelope = Array.isArray(r.repos) ? r.repos.filter(x => x && typeof x === 'object') : null
  const crossEnvelopeEntries = reposEnvelope && reposEnvelope.length > 0
    ? reposEnvelope.filter(x => x.key && x.key !== 'main')
    : []
  const hasCrossEnvelope = crossEnvelopeEntries.length > 0
  const degradedRepoKeys = new Set(crossEnvelopeEntries.filter(x => x.degraded).map(x => x.key))
  const crossRepoRowLabel = (row) => {
    if (!hasCrossEnvelope || degradedRepoKeys.has(row.crossRepo)) return CROSS_REPO_LABEL
    const base = row.facility ? FACILITY_LABEL : VERDICT_LABEL[row.verdict]
    return base ? `${base} [${row.crossRepo}]` : CROSS_REPO_LABEL
  }
  for (const row of shown) {
    if (!row || typeof row !== 'object') continue
    const stat = row.kind === 'binary'
      ? { a: 'BIN', d: 'BIN' }
      : { a: fmtCount(row.additions) ?? '—', d: fmtCount(row.deletions) ?? '—' }
    const label = row.crossRepo ? crossRepoRowLabel(row)
      : row.suspectedForeignDone ? SUSPECTED_FOREIGN_LABEL
      : row.facility ? FACILITY_LABEL
      : VERDICT_LABEL[row.verdict] || ATTRIBUTION_LABEL[row.attribution] || ''
    lines.push(`   ${row.path || '(未知路径)'}${' '.repeat(Math.max(1, 40 - String(row.path || '').length))}${label}${' '.repeat(Math.max(1, 12 - label.length))}${String(stat.a).padStart(5)} ${String(stat.d).padStart(5)}   ${row.kind || ''}`)
  }
  if (rows.length > shown.length) {
    lines.push(`   …（其余 ${rows.length - shown.length} 行截断——完整表跑 sillyspec scope-audit --change <name>）`)
  }

  lines.push(`   合计：${totals.files ?? rows.length} 文件  +${totals.additions ?? 0} / -${totals.deletions ?? 0}`)

  // ⚠️ 出口指引（full-flow 三态面）：计划外补声明、计划未动确认遗漏。
  // 行级标注三分（scope-audit-cross-repo-blindness 改进点 1/2/3）：跨仓行/疑似他者已实现行/
  // 工具设施桶各有去向说明，不混入笼统的「计划外/计划未动」计数逼用户排查噪音。
  // 跨仓行不占主仓笼统 ⚠️ 计数（task-03）：非 degraded 仓行已有 per-repo 汇总（见下方跨仓
  // 汇总段）、degraded 仓行有 ⊘ 降级行——planned/unplanned/untouched 三态与 facility 桶的
  // 主仓笼统计数一律排除 crossRepo 行（现状 unplanned 未排除致跨仓行冒充主仓计划外）。
  const unplanned = rows.filter(x => x && x.verdict === 'unplanned' && !x.facility && !x.crossRepo).length
  const facility = rows.filter(x => x && x.verdict === 'unplanned' && x.facility && !x.crossRepo).length
  const untouchedReal = rows.filter(x => x && x.verdict === 'untouched' && !x.suspectedForeignDone && !x.crossRepo).length
  const suspectedForeign = rows.filter(x => x && x.suspectedForeignDone).length
  const crossRepo = rows.filter(x => x && x.crossRepo).length
  if (unplanned > 0 || untouchedReal > 0) {
    const parts = []
    if (unplanned > 0) parts.push(`计划外 ${unplanned} 文件`)
    if (untouchedReal > 0) parts.push(`计划未动 ${untouchedReal} 文件`)
    lines.push(`   ⚠️ ${parts.join('、')}——计划外请补 design.md 声明或 --output 注明原因；计划未动请确认是否遗漏`)
  }
  if (suspectedForeign > 0) {
    lines.push(`   ℹ️ 疑似他者已实现 ${suspectedForeign} 文件（已写盘但被退栈——他者会话声明归属，本表不计未动；git diff 核实归属）`)
  }
  if (facility > 0) {
    lines.push(`   ℹ️ 工具/平台设施 ${facility} 文件（CLI/平台自装脚手架，非本变更改动，不占计划外）`)
  }
  if (crossRepo > 0) {
    // 跨仓汇总段（task-03，design Wave 2）：有 repos[] 信封 → 聚合计数行 + 逐仓一行真实汇总
    // （锚点档 anchor.label + 三态计数 + 行数）；degraded 仓逐仓一行降级原因。无 repos 键
    // （v1 快照回放 / 预执行清单视图——跨仓行 ⊘ 本表不含）保留现行单行文案（历史形态）。
    // 全 degraded 形态下所有跨仓行仍是 ⊘（本表不含）→ 聚合行保留 v1 文案（计数可见 + 逐字
    // 兼容既有断言），非全 degraded 时行已真实进表 → 聚合行改「已按仓对账」措辞。
    if (hasCrossEnvelope) {
      const allDegraded = crossEnvelopeEntries.every(x => x.degraded)
      lines.push(allDegraded
        ? `   ℹ️ 跨仓 ${crossRepo} 文件（⊘ 行——本表不含，请到对应仓跑 scope-audit 对账）`
        : `   ℹ️ 跨仓 ${crossRepo} 文件——已按 local.yaml repos 分仓对账（逐仓汇总如下）`)
      for (const re of crossEnvelopeEntries) {
        if (re.degraded) {
          lines.push(`   ℹ️ 跨仓 ${re.key}：⊘ 对账降级——${re.degradedReason || '未知原因'}`)
          continue
        }
        const t = re.totals && typeof re.totals === 'object' ? re.totals : {}
        const anchorTxt = re.anchor && typeof re.anchor.label === 'string' && re.anchor.label ? re.anchor.label : '—'
        lines.push(`   ℹ️ 跨仓 ${re.key}：锚点 ${anchorTxt}——✓ ${t.planned ?? 0} / ⚠️ 计划外 ${t.unplanned ?? 0} / ⚠️ 未动 ${t.untouched ?? 0}（+${t.additions ?? 0}/-${t.deletions ?? 0}）`)
      }
    } else {
      lines.push(`   ℹ️ 跨仓 ${crossRepo} 文件（⊘ 行——本表不含，请到对应仓跑 scope-audit 对账）`)
    }
  }
  const undeclared = rows.filter(x => x && x.attribution === 'undeclared').length
  if (undeclared > 0) lines.push(`   ⚠️ 未声明 ${undeclared} 文件——超出 allowedFiles 声明面，补 --files 声明或注明原因`)

  // ── [gate] 画像段（2026-09-14-quick-exit-tiered-gates task-03，FR-04 / D-008 gate-table-section）：
  // quick 会话分级门禁画像的表格出口。按 gateProfile 存在性渲染——full-flow 变更 / 画像为 null
  // → 零输出零回归；检查项随级别分层（L1：每文件注记+测试增量；L2：模块文档认领+风险命中），
  // 与 run/quick-audit.js [gate] 打印块同一 review.gateProfile 数据源、同 tier 语义（advisory 展示，
  // 不构成门禁）。防御式：字段缺失/畸形不抛（degraded 无 span、modules 空集等均有占位）。
  const gate = r.gateProfile && typeof r.gateProfile === 'object' ? r.gateProfile : null
  if (gate) {
    const gateModules = Array.isArray(gate.modules) ? gate.modules.filter(m => m && typeof m === 'object') : []
    const spanTxt = gate.degraded
      ? '无 module-map（降级档：span 不参与判级）'
      : `跨 ${gate.moduleSpan ?? '—'} 模块${gateModules.length > 0 ? `（${gateModules.map(m => String(m.id)).join(' · ')}）` : ''}`
    lines.push(`   🚦 [gate] ${gate.level ?? '—'} 规模门（${spanTxt} · ${gate.fileCount ?? '—'} 文件：${gate.codeFileCount ?? '—'} 代码 / ${gate.testFileCount ?? '—'} 测试）——advisory 画像不阻断`)
    if (Array.isArray(gate.unmappedFiles) && gate.unmappedFiles.length > 0) {
      lines.push(`   ⚠️ ${gate.unmappedFiles.length} 个文件未命中 module-map（${gate.unmappedFiles.slice(0, 5).join(', ')}${gate.unmappedFiles.length > 5 ? ' 等' : ''}）`)
    }
    const checks = gate.checks && typeof gate.checks === 'object' ? gate.checks : {}
    if (gate.level === 'L1') {
      if (checks.perFileNotes === false) lines.push('   - 每文件注记缺失——补 --file-notes "path1::注 || path2::注"（覆盖变更文件全集）')
      if (checks.testDelta === 'missing') lines.push(`   - 测试增量缺失——${gate.codeFileCount} 个代码文件改动无测试文件`)
    } else if (gate.level === 'L2') {
      if (checks.docClaim === 'missing') lines.push('   - 模块文档认领缺失——触及模块的卡片文件不在改动集（补模块卡/changelog 或 --no-docs 豁免）')
      if (checks.docClaim === 'exempt-no-docs') lines.push('   - 模块文档认领：--no-docs 显式豁免')
    }
    if (Array.isArray(gate.riskHits) && gate.riskHits.length > 0) {
      lines.push(`   - 风险命中 ${gate.riskHits.length} 处（运行时证据要求——风险路径改动需附运行验证说明）：`)
      for (const h of gate.riskHits.slice(0, 5)) {
        if (h && typeof h === 'object') lines.push(`     · [${h.pattern}] ${h.file}`)
      }
      if (gate.riskHits.length > 5) lines.push(`     … 共 ${gate.riskHits.length} 处`)
    }
  }

  // 他者会话声明排除面（R-04：不进 rows，单列可见）
  if (foreignDeclared.length > 0) {
    lines.push(`   他者会话声明（不进上表，归属对应会话审计）：`)
    for (const x of foreignDeclared) {
      if (!x || typeof x !== 'object') continue
      const sessions = Array.isArray(x.sessions) ? x.sessions.join(', ') : String(x.sessions || '')
      lines.push(`   - ${x.file || '(未知文件)'}（${sessions}）`)
    }
  }

  if (r.note) lines.push(`   ℹ️ ${r.note}`)
  return lines.join('\n')
}

// 2026-12-30-cli-tick-hint-and-review-prompt-slim own 最终态刷新：本文件属 baseline 后他侧 flow-snapshot-dedup 接线面——隔离验证输入快照按本变更 own 物化时需含 HEAD 版（否则 flow-snapshot 等价性断言 A1/A2/A7 在快照内失效）。
