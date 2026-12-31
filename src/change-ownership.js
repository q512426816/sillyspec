/**
 * change-ownership.js — 变更归属单一来源（2026-12-18-shared-repo-change-ownership task-02）。
 *
 * 定位：产出「本变更实际拥有文件 + 修改内容」的 ChangeOwnership 快照（文件级 + hunk 级
 * attribution/basis/anchors/anchorOwnership），供六消费面（tick 候选面 / 归档提交清单与蒸馏暂存 /
 * dirty 门 / module-impact / 冻结面 / 评审漂移）统一读取，不再各自扫 git status。
 *
 * 证据口径（design v4 + 「task-02 返修口径补充」2026-12-19 / D-002@v4 / D-003@v4 / D-006@v1）：
 *   - 三个侧面独立计算后聚合：已提交侧（baseline..HEAD）、暂存侧（HEAD→index）、未暂存侧
 *     （index→worktree）。每侧「全部 hunk own → own、全 foreign → foreign、混合/部分 → ambiguous」；
 *     无 hunk 时取该侧 fileLevel；任一侧 ambiguous/foreign → 文件不整文件 own（禁止 fileLevel 被已有
 *     hunk 覆盖；保护他侧已 staged 内容）。
 *   - 已提交 hunk：`git diff -U0 baseline..HEAD` 切 hunk；新增侧 `git blame --line-porcelain` 行归属，
 *     删除侧逐提交反查（按该提交自身 `git diff -U0 <sha>^ <sha>` 删除行三元锚，父版本坐标）严格三元匹配，
 *     两侧取并集判定（混合 → ambiguous）；逐锚点记录 anchorOwnership。删除锚点无法匹配 → 按该文件提交
 *     归属退化并标 degraded（禁止按 content+lineNo 放宽）。
 *   - 未提交 hunk：① 本变更可用 claim（verified、锚点非空、positionAmbiguous!==true、change 绑定成立
 *     或唯一声明者、未被 claim-bindings 绑他变更、会话按 sessionId 原文精确匹配）三元匹配且**唯一**
 *     （同一锚点不得被 >1 个可用 claim 命中）→ own(claim)；② 独占 worktree（真实 linked worktree +
 *     meta.changeName 登记本变更 + worktreePath 一致）→ own(exclusive-worktree)；③ flow-state
 *     freeze_dirty 显式声明且**该侧**内容哈希/锚点匹配 → own(explicit-declaration)；④ 其余 → ambiguous。
 *     他会话/他变更 claim 命中 → claimedBy=other → ambiguous，优先于 ②。
 *   - 降级不扩大认领：超帽/二进制等无 hunk 的文件级判定**逐侧**进行（暂存侧 HEAD→index、未暂存侧
 *     index→worktree 各自写前可信链）；**竞争 claim 检查独立于 own 可信链且优先于独占 worktree/显式声明**
 *     （核验竞争方 preHash 落在本链产物、postHash 落在本链/目标内容；公共基线不算竞争）。
 *   - 二进制字节保真：文件级内容比较与指纹一律用 git blob sha（原始字节内容寻址），禁止 UTF-8 解码后比较；
 *     **文本证据无损门**——claim 可信链/freeze_dirty/hunk 锚点匹配/竞争哈希仅在该侧内容为无损 UTF-8 时可用；
 *     有损分支（标 lossy-utf8）竞争检查仍前置（同路径存在他方可用 claim → ambiguous），再落独占 worktree，
 *     own 时只以字节证据（该侧 blob 入 fileLevelOwned）参与 digest，不靠有损文本锚点。
 *   - 文件级可信链逐节点唯一：链上每个节点只能由唯一 claimId 产生（多 claim 同转换/同产物 → ambiguous），
 *     并保留 fileLevelChain 作为证据来源。
 *   - 声明面（design 清单 ∪ taskcard allowed_paths/target_files ∪ requirements 测试绑定，own 与 foreign
 *     同来源集合）只限定候选与提升范围，本身不是 own 依据；单活跃变更不自动认领。
 *   - 仅真实登记的 SillySpec 自管 worktree（linked worktree + meta.changeName===change）的 meta.json
 *     不进入归属面，任何流程不得自动还原或改写它；普通仓同名 meta.json 仍是普通文件。
 *   - digest（混合粒度）：own hunk 锚点序列（去绝对位置、保留有序内容）与文件级 own 侧 blob **同时**入 digest，
 *     已有 hunk 不得遮蔽文件级变化；他侧相邻/远端提交不改变 own 行 digest（FR-07）。
 *   - legacyFallback 仅环境性不可归属（无 git / 无 baseline / 无 HEAD）；其余降级标 degraded 不抛错。
 *
 * 约束：纯 ESM、无新运行时依赖；不修改 resolveVerifyChangedFiles 签名与语义。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { safeGit, git as gitRaw, batchCatFileContent } from './git-helper.js'
import { sharedCommitLogText, sharedStatusRaw, sharedNameStatusRaw, noteFlowSnapshotHead, snapshotStatusZ } from './flow-snapshot.js'
import { splitUnifiedDiffByFile } from './diff-split.js'
import {
  changesDirPrefixFor, collectForeignDeclaredFiles, loadOwnDeclaredSet,
  parseCommitLog, partitionCommitsByOwnership,
} from './foreign-declared.js'
import { parseFileChangeListDetailed, scopeEntryMatches } from './change-list.js'
import { readFlowState } from './flow-state.js'
import { anchorFor, isLosslessUtf8, normalizeLF, readWriteClaims, sha256Text } from './write-claims.js'

/** blame/锚点计算的文件行数帽（R-02：超帽退化文件级并标 degraded，不抛错）。 */
const DEFAULT_MAX_LINES = 5000
/** 其他变更声明陈旧判定（镜像 collectForeignDeclaredFiles：目录内最新 mtime 超 7 天 → 不再抢文件）。 */
const STALE_CHANGE_MS = 7 * 24 * 60 * 60 * 1000

function safeId(value) {
  return String(value == null ? 'unknown' : value).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80)
}

function toPosix(p) {
  return String(p || '').replace(/\\/g, '/')
}

/** 文本 → 行数组（CRLF/CR 归一为 LF；去掉末尾换行产生的空串，行号从 1 起）。 */
function toLines(text) {
  const arr = normalizeLF(String(text == null ? '' : text)).split('\n')
  if (arr.length > 0 && arr[arr.length - 1] === '') arr.pop()
  return arr
}

/** 锚点三元严格相等键（contentKey + contextKey + lineNo；change 仅区分增删侧）。 */
function anchorKey(a) {
  return `${a.change}|${a.contentKey}|${a.contextKey}|${a.lineNo}`
}

/** 路径是否落在声明面内（与 write-claims.promoteSessionClaims 同口径：精确或目录前缀，剥 NEW:）。 */
function pathMatches(path, declared) {
  const p = toPosix(path)
  for (const d of declared || []) {
    const dd = toPosix(d).replace(/^NEW:/, '')
    if (dd.endsWith('/')) { if (p.startsWith(dd)) return true } else if (p === dd) return true
  }
  return false
}

function readJsonl(p) {
  try {
    if (!existsSync(p)) return []
    return readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  } catch { return [] }
}

/** worktree 根 meta.json（SillySpec worktree create 落盘）：changeName/baselineCommit/worktreePath。非 worktree 目录 → null。 */
function readWorktreeMeta(root) {
  try {
    const p = join(root, 'meta.json')
    if (!existsSync(p)) return null
    const obj = JSON.parse(readFileSync(p, 'utf8'))
    return obj && typeof obj === 'object' ? obj : null
  } catch { return null }
}

/** requirements.md「验证方式 / 测试绑定」行的 test 路径（`FR-NN: … test/x.mjs「…」`）——声明面的第三来源。 */
function parseRequirementBindings(requirementsPath) {
  const out = []
  try {
    const text = readFileSync(requirementsPath, 'utf8')
    // 2026-12-31-test-strategy-slimming：验证方式行首 token 可为「自动化测试」等，改为行内扫描路径 token
    const pathTokenRe = /[A-Za-z0-9_/.-]+\.(?:mjs|cjs|tsx|ts|js|py)/g
    for (const line of text.split('\n')) {
      // FR 行与 `统一：` 共享行（2026-12-31 P1-2：统一行锚同属本变更声明面）都扫路径 token
      if (!/^(?:FR|NFR)-[A-Za-z0-9]+[：:]/.test(line) && !/^\s*统一[：:]/.test(line)) continue
      for (const m of line.matchAll(pathTokenRe)) {
        const p = toPosix(m[0])
        if (p && !out.includes(p)) out.push(p)
      }
    }
  } catch { /* 无 requirements.md → 空 */ }
  return out
}

/** 某变更的声明路径集合（own 与 foreign 同来源：design 清单 ∪ taskcard allowed_paths/target_files ∪ requirements 测试绑定 ∪ micro_anchor.scope〔仅 micro，经 loadOwnDeclaredSet 并入〕）。 */
function declaredPathsOf(specBase, runtimeRoot, changeName) {
  const set = loadOwnDeclaredSet(specBase, runtimeRoot, changeName)
  const changeDir = join(specBase, 'changes', changeName)
  let designOk = false
  try { designOk = parseFileChangeListDetailed(join(changeDir, 'design.md')).length > 0 } catch { designOk = false }
  let taskcard = false
  try { taskcard = readdirSync(join(changeDir, 'tasks')).some((f) => /^task-\d+\.md$/.test(f)) } catch { taskcard = false }
  const req = parseRequirementBindings(join(changeDir, 'requirements.md'))
  for (const p of req) set.add(p)
  // micro 声明来源标注（2026-12-24-micro-scope-delivery-governance）：scope 非空即计入 sources（声明面扩展可审计）
  let microScope = false
  try {
    const st = readFlowState(changeDir)
    microScope = Boolean(st && st.mode === 'micro' && st.micro_anchor && Array.isArray(st.micro_anchor.scope) && st.micro_anchor.scope.length > 0)
  } catch { microScope = false }
  return { set, sources: [...(designOk ? ['design'] : []), ...(taskcard ? ['taskcard'] : []), ...(req.length ? ['requirements'] : []), ...(microScope ? ['micro_anchor'] : [])] }
}

/**
 * 统一口径的他者声明集：collectForeignDeclaredFiles（quick guard + design 清单，含 archive/排除、
 * 归档残留在场排除、7 天陈旧排除、活性收敛）为底，补齐其他活跃变更的 taskcard 与 requirements 声明
 * （与 own 同来源集合）——否则他变更经 taskcard/requirements 声明的文件对「唯一声明者」判定不可见。
 * @returns {Map<string, string[]>} file → 声明者列表
 */
function collectForeignDeclarersUnified(cwd, currentChange, { specBase, runtimeRoot }) {
  const foreign = collectForeignDeclaredFiles(cwd, currentChange, { specBase, runtimeRoot })
  const add = (file, owner) => {
    const f = toPosix(file)
    if (!f) return
    if (!foreign.has(f)) foreign.set(f, [])
    if (!foreign.get(f).includes(owner)) foreign.get(f).push(owner)
  }
  try {
    const changesDir = join(specBase, 'changes')
    for (const cn of readdirSync(changesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)) {
      if (cn === currentChange || cn === 'archive') continue
      if (existsSync(join(changesDir, 'archive', cn))) continue // 归档残留目录（正本在 archive/）
      try {
        const changePath = join(changesDir, cn)
        let newest = 0
        for (const fe of readdirSync(changePath)) {
          try { const m = statSync(join(changePath, fe)).mtimeMs; if (m > newest) newest = m } catch { /* 单文件 stat 失败跳过 */ }
        }
        if (newest > 0 && Date.now() - newest > STALE_CHANGE_MS) continue // 陈旧变更声明不抢文件
      } catch { /* stat 失败保守保留 */ }
      try { for (const p of declaredPathsOf(specBase, runtimeRoot, cn).set) add(p, cn) } catch { /* 单变更损坏跳过 */ }
    }
  } catch { /* changes 目录缺失 → 仅 quick/design 来源 */ }
  return foreign
}

/**
 * 解析 `git diff -U0` 输出为 hunk 列表（行号 1 基；-U0 无上下文行）。
 * 行文本按 hunk 体首字符判定（-/+/\\），行内容自身的 `--`/`++` 前缀不会误判——文件头只在首个 @@ 之前。
 */
function parseUnifiedHunks(text) {
  const hunks = []
  let cur = null
  let o = 0
  let n = 0
  for (const raw of String(text || '').split('\n')) {
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw)
    if (m) {
      cur = {
        oldStart: Number(m[1]), oldLen: m[2] === undefined ? 1 : Number(m[2]),
        newStart: Number(m[3]), newLen: m[4] === undefined ? 1 : Number(m[4]),
        removed: [], added: [], lines: [],
      }
      hunks.push(cur)
      o = cur.oldStart
      n = cur.newStart
      continue
    }
    if (!cur) continue
    if (raw.startsWith('\\')) continue // "\ No newline at end of file"
    // 行文本按 toLines 口径归一：CRLF 文件的 diff 行尾带 \r，normalizeLF 会把它换成 \n 而非剥掉，
    // 必须经 toLines 取首行才能与钩子 computeChangedAnchors 的锚点一致（T22）
    if (raw.startsWith('-')) { cur.removed.push({ lineNo: o++, text: toLines(raw.slice(1))[0] ?? '' }); cur.lines.push(raw); continue }
    if (raw.startsWith('+')) { cur.added.push({ lineNo: n++, text: toLines(raw.slice(1))[0] ?? '' }); cur.lines.push(raw); continue }
    if (raw.startsWith(' ')) { o++; n++ }
  }
  return hunks
}

// splitUnifiedDiffByFile 已迁为独立叶模块 src/diff-split.js（2026-12-24-micro-escalation-governance：flow-micro 复用）；
// 此处 re-export 保持 A 变更的 API 与 test/change-ownership-batch.test.mjs T01 等价性测试不变。
export { splitUnifiedDiffByFile } from './diff-split.js'

/** rev 列表去重（保持首现顺序）；任一 rev 含换行 → null（stdin 行协议不可表达，调用方回退逐文件）。 */
function dedupeRevs(refs) {
  const unique = []
  const seen = new Set()
  for (const r of refs || []) {
    const s = String(r)
    if (/[\r\n]/.test(s)) return null
    if (!seen.has(s)) { seen.add(s); unique.push(s) }
  }
  return unique
}

/**
 * 批量对象内容读取（2026-12-24-change-ownership-batch-git）：一次 `git cat-file --batch` 取回全部 rev
 * （`<sha>:<path>` / `HEAD:<path>` / `:<path>` 等任意 revision 语法）的原始字节，替代逐文件 `git show <rev>`。
 * 返回 { ok, map }：ok=false 表示整批不可用（调用失败 / 输入含换行 / 条目数失配），调用方回退逐文件口径；
 * map 值 Buffer|null（null = missing / 不可解析，与逐文件 show 失败同向）。二进制安全：Buffer.subarray 视图。
 * 约束：unmerged 条目的 `:path`（cat-file 回 ambiguous）必须由调用方排除在批量之外——底层
 * batchCatFileContent 遇 ambiguous 中断解析会把后续条目全置 null（与真 missing 不可区分）。
 * @param {string} root 仓根（git -C 基准）
 * @param {string[]} refs revision 语法列表
 * @returns {{ ok: boolean, map: Map<string, Buffer|null> }}
 */
export function readCatFileBatch(root, refs) {
  const unique = dedupeRevs(refs)
  if (unique === null) return { ok: false, map: new Map() }
  if (unique.length === 0) return { ok: true, map: new Map() }
  let map
  try { map = batchCatFileContent(root, unique) } catch { return { ok: false, map: new Map() } }
  if (!(map instanceof Map) || map.size !== unique.length) return { ok: false, map: new Map() }
  return { ok: true, map }
}

/**
 * 批量对象 id 解析（2026-12-24-change-ownership-batch-git）：一次 `git cat-file --batch-check`（stdin 逐行 rev）
 * 替代逐文件 `rev-parse HEAD:path`。响应按输入序回流：`<sha> <type> <size>` / `<ref> missing` / `<ref> ambiguous`。
 * 返回 { ok, map }：ok=false 整批不可用（调用方回退逐文件）；map 值 sha|null。
 * @param {string} root
 * @param {string[]} refs
 * @param {{ timeout?: number }} [opts]
 * @returns {{ ok: boolean, map: Map<string, string|null> }}
 */
export function readCatFileShaBatch(root, refs, { timeout = 15000 } = {}) {
  const unique = dedupeRevs(refs)
  if (unique === null) return { ok: false, map: new Map() }
  const map = new Map()
  if (unique.length === 0) return { ok: true, map }
  const r = safeGit(root, ['cat-file', '--batch-check'], { trim: false, timeout, input: unique.join('\n') + '\n' })
  if (r.value === null) return { ok: false, map }
  const out = r.value.split('\n')
  if (out.length > 0 && out[out.length - 1] === '') out.pop()
  if (out.length !== unique.length) return { ok: false, map }
  for (let i = 0; i < unique.length; i++) {
    const parts = out[i].trim().split(/\s+/)
    map.set(unique[i], parts.length === 3 && /^[0-9a-f]{40,64}$/.test(parts[0]) ? parts[0] : null)
  }
  return { ok: true, map }
}

/** ls-files 分块 pathspec 的单块路径数上限（Windows 命令行长度保险；⌈N/64⌉ 次调用仍是常数级）。 */
const LS_FILES_CHUNK = 64

/**
 * 批量工作区 blob sha（2026-12-24-change-ownership-batch-git）：一次 `git hash-object --stdin-paths` 替代逐文件
 * `hash-object -- <path>`（stdin-paths 与命令行路径同款应用 .gitattributes clean filter）。
 * 工作区不存在/非普通文件的路径预置 null 且不进 stdin（stdin-paths 对缺失文件整批 fatal）——与逐文件失败 → null 同向。
 * 返回 { ok, map }：ok=false 整批不可用（输入含换行 / 调用失败 / 行数失配），调用方回退逐文件。
 * @param {string} root 仓根
 * @param {string[]} paths 仓根相对路径
 * @param {{ timeout?: number }} [opts]
 * @returns {{ ok: boolean, map: Map<string, string|null> }}
 */
export function hashObjectsBatch(root, paths, { timeout = 15000 } = {}) {
  const unique = dedupeRevs(paths)
  if (unique === null) return { ok: false, map: new Map() }
  const map = new Map()
  const present = []
  for (const p of unique) {
    let isFile = false
    try { isFile = statSync(join(root, p)).isFile() } catch { isFile = false }
    if (isFile) present.push(p)
    else map.set(p, null)
  }
  if (present.length === 0) return { ok: true, map }
  const r = safeGit(root, ['hash-object', '--stdin-paths'], { trim: false, timeout, input: present.join('\n') + '\n' })
  if (r.value === null) return { ok: false, map: new Map() }
  const out = r.value.split('\n')
  if (out.length > 0 && out[out.length - 1] === '') out.pop()
  if (out.length !== present.length) return { ok: false, map: new Map() }
  for (let i = 0; i < present.length; i++) {
    const s = out[i].trim()
    map.set(present[i], /^[0-9a-f]{40,64}$/.test(s) ? s : null)
  }
  return { ok: true, map }
}

/**
 * 批量 index 条目 blob sha（2026-12-24-change-ownership-batch-git）：`git ls-files -s -z -- <分块 pathspec>` 替代逐文件
 * `ls-files -s -- <path>`。同路径多行（unmerged 多 stage）取首行——与逐文件正则取首行一致；未出现 → null。
 * pathspec 用 `:(literal)` 禁用 glob 解释（文件名含 * ? [ 时逐文件形态会被当通配匹配到他人——批量口径取精确路径）。
 * 返回 { ok, map }：ok=false 整批不可用（调用方回退逐文件）。
 * @param {string} root
 * @param {string[]} paths
 * @param {{ timeout?: number, chunkSize?: number }} [opts]
 * @returns {{ ok: boolean, map: Map<string, string|null> }}
 */
export function lsFilesStageBatch(root, paths, { timeout = 15000, chunkSize = LS_FILES_CHUNK } = {}) {
  const unique = dedupeRevs(paths)
  if (unique === null) return { ok: false, map: new Map() }
  const map = new Map()
  if (unique.length === 0) return { ok: true, map }
  const size = Number(chunkSize) > 0 ? Number(chunkSize) : LS_FILES_CHUNK
  for (let i = 0; i < unique.length; i += size) {
    const chunk = unique.slice(i, i + size)
    const r = safeGit(root, ['ls-files', '-s', '-z', '--', ...chunk.map((p) => `:(literal)${p}`)], { trim: false, timeout })
    if (r.value === null) return { ok: false, map: new Map() }
    for (const rec of r.value.split('\0')) {
      if (!rec) continue
      const m = /^(\d+) ([0-9a-f]+) (\d+)\t/.exec(rec)
      if (!m) return { ok: false, map: new Map() } // 形态意外：整批作废回退
      const p = rec.slice(m[0].length)
      if (!map.has(p)) map.set(p, m[2])
    }
  }
  for (const p of unique) if (!map.has(p)) map.set(p, null)
  return { ok: true, map }
}

/** `git blame --line-porcelain` → Map<行号, sha>。 */
function parseBlamePorcelain(text) {
  const map = new Map()
  let sha = null
  let finalLine = 0
  let remaining = 0
  for (const raw of String(text || '').split('\n')) {
    const m = /^([0-9a-f]{40,64}) (\d+) (\d+)(?: (\d+))?$/.exec(raw) // 40（sha1）/64（sha256 对象格式仓）
    if (m) { sha = m[1]; finalLine = Number(m[3]); remaining = m[4] === undefined ? 1 : Number(m[4]); continue }
    if (raw.startsWith('\t') && sha && remaining > 0) {
      map.set(finalLine, sha)
      finalLine++
      remaining--
    }
  }
  return map
}

/** `git status --porcelain=v1 -z` → [{x, y, path, orig}]（rename 的 orig 为旧路径）。 */
function parseStatusZ(text) {
  const parts = String(text || '').split('\0')
  const out = []
  let i = 0
  while (i < parts.length) {
    const e = parts[i]
    if (!e) { i++; continue }
    const x = e[0]
    const y = e[1]
    const entry = { x, y, path: toPosix(e.slice(3)), orig: null }
    if ((x === 'R' || x === 'C') && i + 1 < parts.length) { entry.orig = toPosix(parts[i + 1]); i += 2 } else i += 1
    out.push(entry)
  }
  return out
}

/** `git diff --name-status -z -M` → [{status, path, orig}]（rename 的 orig 为旧路径）。 */
function parseNameStatusZ(text) {
  const parts = String(text || '').split('\0')
  const out = []
  let i = 0
  while (i < parts.length) {
    const st = parts[i]
    if (!st) { i++; continue }
    if ((st[0] === 'R' || st[0] === 'C') && i + 2 < parts.length) {
      out.push({ status: st[0], path: toPosix(parts[i + 2]), orig: toPosix(parts[i + 1]) })
      i += 3
    } else {
      out.push({ status: st[0], path: toPosix(parts[i + 1]), orig: null })
      i += 2
    }
  }
  return out
}

/** hunk 骨架 + 位置增强行锚（added 取新文本上下文，removed 取旧文本上下文；与钩子 computeChangedAnchors 同口径）。 */
function buildHunk(h, idx, side, path, oldLines, newLines, { omitAnchors = false } = {}) {
  const base = {
    id: `h${idx}`,
    side,
    oldRange: [h.oldStart, h.oldLen],
    newRange: [h.newStart, h.newLen],
    patchHash: sha256Text(h.lines.join('\n')),
  }
  if (omitAnchors) {
    // 行锚点省略形态（2026-12-28-ownership-snapshot-slim）：own 锚点只可能落在声明面（loadClaims usable 约束），
    // 非声明面 untracked 的逐行锚点无消费价值却是快照体积主因；anchorsOmitted 显式留痕供消费面识别
    return { ...base, anchors: [], anchorOwnership: [], byteEvidenceOnly: false, anchorsOmitted: true, attribution: 'ambiguous', basis: 'unknown', commits: [], degraded: false }
  }
  const added = h.added.map((a) => anchorFor({
    path, line: a.text, prevLine: newLines[a.lineNo - 2] || '', nextLine: newLines[a.lineNo] || '', lineNo: a.lineNo, change: 'added',
  }))
  const removed = h.removed.map((r) => anchorFor({
    path, line: r.text, prevLine: oldLines[r.lineNo - 2] || '', nextLine: oldLines[r.lineNo] || '', lineNo: r.lineNo, change: 'removed',
  }))
  return {
    ...base,
    anchors: [...added, ...removed],
    anchorOwnership: [],
    byteEvidenceOnly: false, // 有损 own：仅字节证据（该侧 blob 入 fileLevelOwned），锚点不参与 digest
    attribution: 'ambiguous',
    basis: 'unknown',
    commits: [],
    degraded: false,
  }
}

/**
 * 载入 claims 并按本变更可用性切分（D-003@v4 写入期绑定 + 唯一声明者规则）：
 *   own   = 本变更提升账本（claims-<change>.jsonl，跨会话共享的权威投影，优先）∪ 本会话账本中 verified 且
 *           （claim.change===当前 change 且 path ∈ 声明面）或（change 为空且 path 唯一声明于当前 change）的 claims，
 *           且未被 claim-bindings 绑定到他变更；会话归属按 claim.sessionId 与 claimSessionId **原文精确相等**
 *           （账本文件名归一碰撞不得视为同会话；claim.sessionId 缺失时退回文件名匹配）；
 *   other = 其余 verified claims（他会话未提升 / 他变更 / 绑定不定）——用于 claimedBy=other 判定。
 * positionAmbiguous / 空锚点的 claim 由调用方在匹配前过滤（不得作为自动认领依据）。
 */
function loadClaims({ stateDir, spec, change, claimSessionId, declaredList, uniqueDeclared }) {
  const own = []
  const other = []
  const bound = new Map()
  try {
    const p = join(stateDir, 'claim-bindings.json')
    if (existsSync(p)) {
      const obj = JSON.parse(readFileSync(p, 'utf8'))
      for (const [id, v] of Object.entries(obj || {})) bound.set(id, v && v.change ? String(v.change) : null)
    }
  } catch { /* 绑定记录损坏 → 不按绑定排除（claims 自身规则仍生效） */ }
  const usable = (c) => {
    const b = bound.get(c.claimId)
    if (b && b !== change) return false
    const ch = c.change || c.promotedTo || null
    if (ch === change) return pathMatches(c.path, declaredList)
    if (ch == null) return uniqueDeclared.has(toPosix(c.path))
    return false
  }
  const seen = new Set()
  const take = (c, mine) => {
    if (!c || c.verified !== true || !c.claimId || seen.has(c.claimId)) return
    seen.add(c.claimId)
    ;(mine && usable(c) ? own : other).push({ ...c, path: toPosix(c.path) })
  }
  // 提升账本优先：同一 claimId 已提升 → 以提升记录判 own，其会话副本经 seen 去重跳过
  for (const c of readWriteClaims({ specBase: spec, sessionId: null, change })) take(c, true)
  // 会话账本：仅本会话文件可构成 own；其他会话未提升的 claims 只作 other 判定
  const mySid = claimSessionId ? safeId(claimSessionId) : null
  try {
    for (const name of readdirSync(stateDir)) {
      if (!name.startsWith('write-claims-') || !name.endsWith('.jsonl')) continue
      const sid = name.slice('write-claims-'.length, -'.jsonl'.length)
      for (const c of readJsonl(join(stateDir, name))) {
        const mine = mySid !== null && sid === mySid && (c.sessionId == null || String(c.sessionId) === String(claimSessionId))
        take(c, mine)
      }
    }
  } catch { /* state 目录缺失 → 无会话 claims */ }
  return { own, other }
}

/** freeze_dirty 显式声明（D-004@v4 约束 4）：当次内容哈希全等或 hunk 锚点三元全匹配才算声明覆盖。 */
function matchFreezeDirty(flowState, path, workText, hunk) {
  const fd = flowState && flowState.freeze_dirty
  if (!fd || typeof fd !== 'object' || !Array.isArray(fd.files)) return false
  const raw = workText == null ? null : sha256Text(workText)
  const norm = workText == null ? null : sha256Text(normalizeLF(workText))
  for (const f of fd.files) {
    if (!f || toPosix(f.path) !== path) continue
    if (typeof f.contentSha256 === 'string' && (f.contentSha256 === raw || f.contentSha256 === norm)) return true
    if (Array.isArray(f.anchors) && f.anchors.length > 0 && hunk && hunk.anchors.length > 0) {
      const keys = new Set(f.anchors.map(anchorKey))
      if (hunk.anchors.every((a) => keys.has(anchorKey(a)))) return true
    }
  }
  return false
}

/** 文本内容哈希集（原文 + LF 归一版，二者不同时才都记）。 */
function textHashes(text) {
  if (text == null) return []
  const raw = sha256Text(text)
  const norm = normalizeLF(text)
  return norm !== text ? [raw, sha256Text(norm)] : [raw]
}

/** 无损解码：utf8 解码再编码能还原原始字节才算无损（与 Post Hook 写后验证同一判定源）；有损时文本证据不可用。 */
function decodeText(buf) {
  if (!Buffer.isBuffer(buf)) return { text: null, lossy: false }
  return { text: buf.toString('utf8'), lossy: !isLosslessUtf8(buf) }
}

/**
 * 写前可信链可达集与证据来源：从该侧写前内容哈希出发，经同路径本变更可用 claims 的 preHash→postHash
 * 依次链接（多轮直至收敛）；producers 记录每个链节点由哪些 claimId 产生（唯一性核验用）。
 */
function chainReach(baseText, ownClaims) {
  const reach = new Set(textHashes(baseText))
  const list = ownClaims.filter((c) => typeof c.preHash === 'string' && typeof c.postHash === 'string')
  for (let pass = 0; pass <= list.length; pass++) {
    let grew = false
    for (const c of list) {
      if (reach.has(c.preHash) && !reach.has(c.postHash)) { reach.add(c.postHash); grew = true }
    }
    if (!grew) break
  }
  const producers = new Map()
  for (const c of list) {
    if (!reach.has(c.preHash)) continue
    if (!producers.has(c.postHash)) producers.set(c.postHash, new Set())
    producers.get(c.postHash).add(c.claimId)
  }
  return { reach, producers }
}

/**
 * 从目标节点沿 producers 回溯到基线，返回链上 claimId 序列；任一节点无生产者或多生产者（证据不唯一）→ null。
 */
function chainUniqueTo({ reach, producers, baseH, targetH, ownClaims }) {
  const node = targetH.find((h) => reach.has(h))
  if (!node) return null
  const byId = new Map(ownClaims.map((c) => [c.claimId, c]))
  const chain = []
  let cur = node
  for (let guard = 0; guard < 64; guard++) {
    if (baseH.includes(cur)) return chain
    const prods = producers.get(cur)
    if (!prods || prods.size !== 1) return null
    const c = byId.get([...prods][0])
    if (!c) return null
    chain.unshift(c.claimId)
    cur = c.preHash
  }
  return null
}

/**
 * 无 hunk 可比（二进制/超帽）时的**单侧**文件级判定——降级不得扩大认领：
 * ⓪ 文本证据无损门：该侧写前/写后内容任一有损 UTF-8 → 禁止文本证据（链/竞争哈希/显式声明），仅剩独占 worktree；
 * ① 竞争 claim 检查独立于 own 可信链且优先于独占 worktree/显式声明：竞争方 postHash 落在本变更链或目标内容上，
 *    或 preHash 落在本变更链**产物**上（链起点基线是公共起点，单凭同起点不构成竞争）→ ambiguous；
 * ② 该侧目标内容须由本变更 claims 的写前可信链从该侧写前内容到达，且链上每个节点由唯一 claimId 产生 → own(claim)；
 * ③ 独占 worktree；④ 按侧内容的显式声明；⑤ 否则 ambiguous。
 */
function degradedSideLevel({ baseText, targetText, textEvidence, ownClaims, otherClaims, exclusiveWorktree, flowState, path }) {
  const baseH = textHashes(baseText)
  const targetH = textHashes(targetText)
  if (!textEvidence) {
    // 有损分支竞争检查前置（与无损路径同口径）：无法做哈希/锚点关联核验，同路径存在他方可用 claim 即竞争
    if (otherClaims.length > 0) return { attribution: 'ambiguous', basis: 'unknown', claimedBy: 'other' }
    if (exclusiveWorktree) return { attribution: 'own', basis: 'exclusive-worktree' }
    return { attribution: 'ambiguous', basis: 'unknown' }
  }
  const { reach, producers } = ownClaims.length > 0 ? chainReach(baseText, ownClaims) : { reach: new Set(baseH), producers: new Map() }
  const chainProducts = [...reach].filter((h) => !baseH.includes(h))
  const relatedPost = new Set([...reach, ...targetH])
  const relatedPre = new Set([...chainProducts, ...targetH])
  const competing = otherClaims.some((c) => (typeof c.postHash === 'string' && relatedPost.has(c.postHash))
    || (typeof c.preHash === 'string' && relatedPre.has(c.preHash)))
  if (competing) return { attribution: 'ambiguous', basis: 'unknown', claimedBy: 'other' }
  if (targetText != null && ownClaims.length > 0) {
    const chain = chainUniqueTo({ reach, producers, baseH, targetH, ownClaims })
    if (chain) return { attribution: 'own', basis: 'claim', chain }
  }
  if (exclusiveWorktree) return { attribution: 'own', basis: 'exclusive-worktree' }
  if (matchFreezeDirty(flowState, path, targetText, null)) return { attribution: 'own', basis: 'explicit-declaration' }
  return { attribution: 'ambiguous', basis: 'unknown' }
}

/** 二进制 diff 判定必须行锚：源码/文档内容里出现该字样不得被误判（复审回归 R1）。 */
const BINARY_DIFF_RE = /^Binary files .* differ$/m

/**
 * 收尾：聚合 degraded、计算 own 交付面 digest、落盘审计快照。
 * 2026-12-31-flow-done-perf：cacheSignature（输入签名）仅在快照非 legacyFallback 且无瞬态 git 读失败
 * （cacheUnsafe）时随缓存副本落盘（`inputSignature` 字段）——确定性降级（over-max-lines/lossy-utf8/
 * file-level/deletion-unmatched 等，输入签名已覆盖其内容输入，输入变即失效）仍可缓存复用；瞬态失败
 * （blame/status/log/diff 超时或批量失败）或回退快照不带签名，永不被跨进程复用（fail-closed）。
 */
function finishSnapshot(snap, { spec, cacheSignature = null, cacheUnsafe = false }) {
  snap.degraded = snap.degraded === true || snap.files.some((f) => f.degraded === true)
  snap.digest = computeOwnershipDigest(snap)
  if (snap.change) {
    const cacheObj = cacheSignature && cacheUnsafe !== true && snap.legacyFallback !== true
      ? { ...snap, inputSignature: String(cacheSignature) }
      : snap
    writeOwnershipCache({ specBase: spec, change: snap.change, snapshot: cacheObj })
  }
  return snap
}

/**
 * 解析本变更归属快照。
 * @param {{ cwd?: string, specBase?: string, change: string, sessionId?: string|null, now?: number|null, opts?: object }} args
 *   opts: { claimSessionId?, baselineCommit?, maxBlameLines?, exclusiveWorktree?, runtimeRoot?, gitTimeout?, cacheSignature? }
 *   cacheSignature（2026-12-31-flow-done-perf）：非降级快照落盘缓存时附带 inputSignature 字段（返回值形态不变）
 * @returns {Promise<object>} ChangeOwnership 快照（design v4 结构）
 */
export async function resolveChangeOwnership({ cwd, specBase, change, sessionId = null, now = null, opts = {} } = {}) {
  const o = opts || {}
  let root = resolve(cwd || process.cwd())
  const git = (args, gitOpts = {}) => safeGit(root, args, { timeout: o.gitTimeout || 15000, ...gitOpts })
  // 2026-12-30-flow-snapshot-dedup A6：四个前置 rev-parse（is-inside / show-toplevel / HEAD / git-dir /
  // git-common-dir）合并为一次调用；槽位不足/失败（空仓 unborn HEAD、非 git 目录等）回退逐项调用
  // ——与旧实现逐字相同的降级语义（legacyFallback / no-head / toplevel 缺省）。
  let _rp = null
  try {
    const r = git(['rev-parse', '--is-inside-work-tree', '--show-toplevel', '--git-dir', '--git-common-dir', 'HEAD'], { trim: false })
    if (r.value !== null) {
      const lines = String(r.value).split(/\r?\n/)
      if (lines.length >= 5) {
        _rp = {
          inside: lines[0].trim(), toplevel: lines[1].trim(),
          gitDir: lines[2].trim(), gitCommon: lines[3].trim(), head: lines[4].trim(),
        }
      }
    }
  } catch { _rp = null }
  const inside = _rp ? { value: _rp.inside } : git(['rev-parse', '--is-inside-work-tree'])
  const claimSessionId = o.claimSessionId || process.env.CLAUDE_CODE_SESSION_ID || sessionId || process.env.SILLYSPEC_SESSION_ID || null
  const snap = {
    schemaVersion: 1,
    change: change || null,
    sessionId: sessionId || null,
    claimSessionId,
    baseline: null,
    head: null,
    generatedAt: new Date(now == null ? Date.now() : now).toISOString(),
    degraded: false,
    legacyFallback: false,
    degradedReasons: [],
    declarations: { files: [], sources: [], foreignDeclared: {}, uniqueDeclaredPaths: [] },
    commits: [],
    files: [],
    snapshot: { index: {}, worktree: {} },
    digest: null,
  }
  if (inside.value === null || inside.value.trim() !== 'true') {
    snap.legacyFallback = true
    snap.degraded = true
    snap.degradedReasons.push('no-git')
    return finishSnapshot(snap, { spec: specBase || join(root, '.sillyspec') })
  }
  // 仓内子目录调用：统一提升到 git toplevel——status（相对 cwd）与 --name-status（相对 toplevel）
  // 的路径口径必须一致，独占 worktree 的 meta.json 也只存在于工作树根
  const toplevel = _rp ? _rp.toplevel : git(['rev-parse', '--show-toplevel']).value
  if (toplevel) root = resolve(toplevel)
  const spec = specBase || join(root, '.sillyspec')
  const runtimeRoot = o.runtimeRoot || join(spec, '.runtime')
  const stateDir = join(runtimeRoot, 'state')
  const maxLines = Number(o.maxBlameLines) > 0 ? Number(o.maxBlameLines) : DEFAULT_MAX_LINES
  const cacheSignature = typeof o.cacheSignature === 'string' && o.cacheSignature ? o.cacheSignature : null
  // 瞬态 git 读失败标记：确定性降级可缓存，瞬态失败产出的快照不落签名（不跨进程复用，fail-closed）
  let _transientFailure = false
  const _markTransient = (reason) => {
    _transientFailure = true
    if (reason && !snap.degradedReasons.includes(reason)) snap.degradedReasons.push(reason)
  }
  const finish = () => finishSnapshot(snap, { spec, cacheSignature, cacheUnsafe: _transientFailure })
  snap.head = (_rp ? _rp.head : git(['rev-parse', 'HEAD']).value) || null
  try { noteFlowSnapshotHead(root, snap.head) } catch { /* 快照播种 no-op 失败不影响本体 */ }
  const meta = readWorktreeMeta(root)
  // 独占 worktree 证据必须真实成立：git 层为 linked worktree（git-dir ≠ git-common-dir）、cwd 根 meta.json
  // 登记给本变更、且 meta.worktreePath（若给出）解析后等于 cwd；meta.mode 不得单独生效
  const gitDir = resolve(root, (_rp ? _rp.gitDir : git(['rev-parse', '--git-dir']).value) || '.git')
  const gitCommon = resolve(root, (_rp ? _rp.gitCommon : git(['rev-parse', '--git-common-dir']).value) || '.git')
  const linkedWorktree = gitDir !== gitCommon
  const metaMatches = !!meta && typeof meta.changeName === 'string' && meta.changeName === change
  const exclusiveWorktree = o.exclusiveWorktree === true
    || (o.exclusiveWorktree !== false && linkedWorktree && metaMatches && (!meta.worktreePath || resolve(meta.worktreePath) === root))
  // SillySpec 自管 worktree meta.json（仅真实登记的 linked worktree：工作树根、登记变更名）不进入归属面，
  // 也不得被还原/改写；普通仓根同名 meta.json 仍是普通文件
  const managedMetaAbs = linkedWorktree && metaMatches ? join(root, 'meta.json') : null
  const flowState = change ? readFlowState(join(spec, 'changes', change)) : null
  let baseline = o.baselineCommit || null
  if (!baseline && metaMatches && meta.baselineCommit) baseline = String(meta.baselineCommit)
  if (!baseline && flowState && flowState.baseline_commit) baseline = String(flowState.baseline_commit)
  if (!baseline || !snap.head) {
    snap.legacyFallback = true
    snap.degraded = true
    snap.degradedReasons.push(snap.head ? 'no-baseline' : 'no-head')
    return finish()
  }
  snap.baseline = baseline
  // 无效 baseline（拼写错/被 rebase 删除）：不得静默成空窗口
  if (git(['rev-parse', '--verify', `${baseline}^{commit}`]).value === null) {
    snap.degraded = true
    snap.degradedReasons.push('invalid-baseline')
  }

  // ── 声明面（own 与 foreign 同来源集合）：只限定候选与提升范围，不是 own 依据 ──
  const own = declaredPathsOf(spec, runtimeRoot, change)
  const ownDeclared = own.set
  const foreignMap = collectForeignDeclarersUnified(root, change, { specBase: spec, runtimeRoot })
  const declaredList = [...ownDeclared]
  // 声明标志匹配（2026-12-24-micro-scope-delivery-governance D-011@v1 矩阵）：Set.has 精确 → scopeEntryMatches
  // ——目录 scope（micro `src/`）与 design 目录条目下的文件 declared=true，与 own 优先 / dirty 门同判。
  const isDeclaredPath = (p) => declaredList.length > 0 && declaredList.some((d) => scopeEntryMatches(p, d))
  const uniqueDeclared = new Set(declaredList.filter((p) => !foreignMap.has(p)))
  snap.declarations = {
    files: [...declaredList].sort(),
    sources: own.sources,
    foreignDeclared: Object.fromEntries([...foreignMap.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => [k, [...v].sort()])),
    uniqueDeclaredPaths: [...uniqueDeclared].sort(),
  }

  // ── 提交归属（复用 foreign-declared 三值切分：own / foreign / ambiguous）──
  const prefix = changesDirPrefixFor(root, spec)
  // A1：基线窗口 COMMIT_LOG 走快照共享（无快照/关闭开关/不匹配 cwd 回退原 safeGit 调用）
  const logText = sharedCommitLogText(root, `${baseline}..HEAD`, { timeout: o.gitTimeout || 15000 })
  if (logText === null) _markTransient('commit-log-failed')
  const commits = logText === null ? [] : parseCommitLog(logText).filter((c) => c.sha)
  const part = partitionCommitsByOwnership(commits, change, prefix)
  const ownershipOf = new Map()
  for (const c of part.own) ownershipOf.set(c.sha, 'own')
  for (const c of part.foreign) ownershipOf.set(c.sha, 'foreign')
  for (const c of part.ambiguous) ownershipOf.set(c.sha, 'ambiguous')
  snap.commits = commits.map((c) => ({ sha: c.sha, subject: c.subject, ownership: ownershipOf.get(c.sha) || 'ambiguous', files: c.files }))
  const commitsTouching = (path) => commits.filter((c) => c.files.includes(path))
  const fileLevelByCommits = (path) => {
    const shas = commitsTouching(path).map((c) => c.sha)
    if (shas.length === 0) return { attribution: 'ambiguous', basis: 'unknown', commits: [] }
    const kinds = new Set(shas.map((s) => ownershipOf.get(s) || 'ambiguous'))
    if (kinds.size === 1) return { attribution: [...kinds][0], basis: 'commit-blame', commits: shas }
    return { attribution: 'ambiguous', basis: 'commit-blame', commits: shas }
  }
  const files = new Map()
  const entryFor = (path) => {
    let e = files.get(path)
    if (!e) {
      e = {
        path, status: null, attribution: 'ambiguous', basis: 'unknown',
        declared: isDeclaredPath(path), competingDeclarers: [...(foreignMap.get(path) || [])].sort(),
        working: false, staged: false, claimedBy: null,
        fileLevelOwned: {}, fileLevelChain: {},
        hunks: [], commits: [], degraded: false, degradedReasons: [], fileLevels: {},
        blobs: { head: null, index: null, work: null },
      }
      files.set(path, e)
    }
    return e
  }
  const showText = (rev) => {
    const r = git(['show', rev], { trim: false })
    return r.value === null ? null : r.value
  }
  // 原始字节读取（无损门用）：utf8 解码会合并非法字节，字节身份核验必须拿原始 Buffer
  const showBytes = (rev) => {
    try { return gitRaw(root, ['show', rev], { encoding: 'buffer', timeout: o.gitTimeout || 15000 }) } catch { return null }
  }
  const parseDiff = (diffText) => (diffText === null || BINARY_DIFF_RE.test(diffText) ? null : parseUnifiedHunks(diffText))
  // 二进制字节保真：文件级内容比较与指纹一律用 git blob sha（原始字节内容寻址），禁止 UTF-8 解码后比较——
  // 不同字节不得因解码替换字符合并为同一内容；hash-object 与 add 同口径应用 clean 过滤，和 index/HEAD blob 可直接比较
  const headBlobOf = (p) => (git(['rev-parse', `HEAD:${p}`]).value || null)
  const indexBlobOf = (p) => {
    const ls = git(['ls-files', '-s', '--', p]).value
    const m = ls ? /^(\d+) ([0-9a-f]+) (\d+)\t/.exec(ls) : null
    return m ? m[2] : null
  }
  const workBlobOf = (p) => (git(['hash-object', '--', p]).value || null)

  // ── 已提交侧：baseline..HEAD（新增侧 blame + 删除侧逐提交反查，逐锚点归属）──
  const nsText = sharedNameStatusRaw(root, `${baseline}..HEAD`, { timeout: o.gitTimeout || 15000 })
  if (nsText === null) _markTransient('name-status-failed')
  const committedItems = nsText === null ? [] : parseNameStatusZ(nsText)
  const committedVisible = committedItems.filter((it) => !(managedMetaAbs && join(root, it.path) === managedMetaAbs)) // SillySpec 自管 meta.json 不进归属面（已提交侧同样排除）
  // 批量预取（2026-12-24-change-ownership-batch-git）：两端版本内容一次 cat-file、全量 diff 一次 + 按文件切分——
  // 循环内零 git（blame 除外，git 无批量 blame）。任一批不可用 → 访问器回退逐文件（null 语义与逐文件失败一致）
  const committedTexts = readCatFileBatch(root, committedVisible.flatMap((it) => [`${baseline}:${it.orig || it.path}`, `HEAD:${it.path}`]))
  const committedDiffFull = git(['diff', '-U0', '--no-color', '-M', `${baseline}..HEAD`], { trim: false }).value
  if (committedDiffFull === null) _markTransient('committed-diff-failed')
  const committedDiffs = committedDiffFull === null ? null : splitUnifiedDiffByFile(committedDiffFull, { knownPaths: committedVisible.map((it) => it.path) })
  const committedTextOf = (rev) => {
    if (committedTexts.ok) { const b = committedTexts.map.get(rev); return b == null ? null : b.toString('utf8') }
    return showText(rev)
  }
  const committedDiffOf = (it) => (committedDiffs
    ? committedDiffs.get(it.path) ?? null
    : git(['diff', '-U0', '--no-color', '-M', `${baseline}..HEAD`, '--', ...(it.orig ? [it.orig, it.path] : [it.path])], { trim: false }).value)
  // removedKeys 预取（惰性集合的等价预判）：只有「非超帽、有 hunk 且存在删除行」的文件会触发逐提交反查——
  // 预扫描复用同一判定确定 (sha, path) 对；再按提交去重一次 `diff -U0 --no-renames sha^ sha` 全量 + 切分
  // （单路径 pathspec 下 rename 本就不配对，--no-renames 全量段与逐文件口径一致；root commit 无父 → 整条失败 → 键集空，同逐文件），
  // 父版本内容一次 cat-file
  const removedNeed = new Map() // sha → Set<path>
  for (const it of committedVisible) {
    const oldLines = toLines(committedTextOf(`${baseline}:${it.orig || it.path}`))
    const newLines = toLines(committedTextOf(`HEAD:${it.path}`))
    if (oldLines.length > maxLines || newLines.length > maxLines) continue
    const parsed = parseDiff(committedDiffOf(it))
    if (!parsed || parsed.length === 0 || !parsed.some((h) => h.removed.length > 0)) continue
    for (const c of commitsTouching(it.path)) {
      if (!removedNeed.has(c.sha)) removedNeed.set(c.sha, new Set())
      removedNeed.get(c.sha).add(it.path)
    }
  }
  const removedDiffBySha = new Map()
  for (const sha of removedNeed.keys()) {
    const d = git(['diff', '-U0', '--no-color', '--no-renames', `${sha}^`, sha], { trim: false }).value
    removedDiffBySha.set(sha, d === null ? null : splitUnifiedDiffByFile(d, { knownPaths: [...removedNeed.get(sha)] }))
  }
  const removedPre = readCatFileBatch(root, [...removedNeed.entries()].flatMap(([sha, ps]) => [...ps].map((p) => `${sha}^:${p}`)))
  // 本文件各提交的 removed 锚点键集（逐提交反查缓存，键 sha|path 跨文件共享）：按该提交自身 `git diff -U0 <sha>^ <sha>` 的删除行
  // 三元锚（父版本坐标 prev|line|next + lineNo）计算——严格三元，禁止按 content+lineNo 放宽（删除溯源反例）；
  // 不走 LCS：重复内容删除行不再因 LCS 重复内容保守丢锚点，他侧远端提交不改变 own 删除行归属（T17）
  const removedKeysCache = new Map()
  const removedKeysOf = (c, path) => {
    const ck = `${c.sha}|${path}`
    let keys = removedKeysCache.get(ck)
    if (!keys) {
      keys = new Set()
      const preRef = `${c.sha}^:${path}`
      let pre
      if (removedPre.ok) { const b = removedPre.map.get(preRef); pre = b == null ? null : b.toString('utf8') } else pre = showText(preRef)
      const byFile = removedDiffBySha.get(c.sha)
      const d = byFile === undefined
        ? git(['diff', '-U0', '--no-color', `${c.sha}^`, c.sha, '--', path], { trim: false }).value // 预取未覆盖（防御）：逐文件
        : byFile === null ? null : byFile.get(path) ?? null
      if (d === null) _markTransient('removed-diff-failed')
      if (pre !== null && d !== null && !BINARY_DIFF_RE.test(d)) {
        const preLines = toLines(pre)
        for (const h of parseUnifiedHunks(d)) {
          for (const rLine of h.removed) {
            keys.add(anchorKey(anchorFor({
              path, line: rLine.text, prevLine: preLines[rLine.lineNo - 2] || '', nextLine: preLines[rLine.lineNo] || '', lineNo: rLine.lineNo, change: 'removed',
            })))
          }
        }
      }
      removedKeysCache.set(ck, keys)
    }
    return keys
  }
  for (const it of committedVisible) {
    const e = entryFor(it.path)
    e.status = it.status
    if (it.orig) e.renamedFrom = it.orig
    e.commits = commitsTouching(it.path).map((c) => c.sha)
    const oldLines = toLines(committedTextOf(`${baseline}:${it.orig || it.path}`))
    const newLines = toLines(committedTextOf(`HEAD:${it.path}`))
    if (oldLines.length > maxLines || newLines.length > maxLines) {
      e.fileLevels.committed = fileLevelByCommits(it.path)
      e.degraded = true
      e.degradedReasons.push('over-max-lines')
      continue
    }
    const parsed = parseDiff(committedDiffOf(it))
    if (parsed === null || parsed.length === 0) {
      // 二进制/重命名无 hunk：退化文件级并标注（hunk 级不可得 → degraded，消费面可感知）
      e.fileLevels.committed = fileLevelByCommits(it.path)
      e.degraded = true
      e.degradedReasons.push('file-level')
      continue
    }
    // blame 调用失败（常规）标记 degraded：瞬态超时/失败产出的归属不可靠，不得被输入签名缓存复用
    // （2026-12-31-flow-done-perf）。空值 '' 解析为空 Map 属正常；value === null 才是 git 失败。
    let blameMap = new Map()
    if (newLines.length > 0) {
      const blameRes = git(['blame', '--line-porcelain', 'HEAD', '--', it.path], { trim: false })
      if (blameRes.value === null) {
        e.degraded = true
        if (!e.degradedReasons.includes('blame-failed')) e.degradedReasons.push('blame-failed')
        _markTransient()
      } else {
        blameMap = parseBlamePorcelain(blameRes.value)
      }
    }
    parsed.forEach((h, idx) => {
      const hk = buildHunk(h, idx, 'committed', it.path, oldLines, newLines)
      const ownership = new Array(hk.anchors.length).fill('ambiguous')
      const shas = new Set()
      // 新增侧：blame 行归属（缺失/窗口外 → 保守 ambiguous）
      h.added.forEach((a, i) => {
        const s = blameMap.get(a.lineNo)
        if (!s || !ownershipOf.has(s)) { ownership[i] = 'ambiguous'; return }
        shas.add(s)
        ownership[i] = ownershipOf.get(s)
      })
      // 删除侧：逐提交反查 removed 锚点（三元匹配）
      let unmatched = false
      h.removed.forEach((r, j) => {
        const ai = h.added.length + j
        const k = anchorKey(hk.anchors[ai])
        const matched = commitsTouching(it.path).filter((c) => removedKeysOf(c, it.path).has(k)).map((c) => c.sha)
        if (matched.length === 0) { ownership[ai] = null; unmatched = true; return }
        for (const s of matched) shas.add(s)
        const kinds = new Set(matched.map((s) => ownershipOf.get(s) || 'ambiguous'))
        ownership[ai] = kinds.size === 1 ? [...kinds][0] : 'ambiguous'
      })
      if (unmatched) {
        // 删除锚点无法匹配（行号漂移等）→ 按该文件提交归属退化并留痕
        const fl = fileLevelByCommits(it.path)
        for (let i = 0; i < ownership.length; i++) if (ownership[i] === null) ownership[i] = fl.attribution
        for (const s of fl.commits) shas.add(s)
        hk.degraded = true
        e.degraded = true
        if (!e.degradedReasons.includes('deletion-unmatched')) e.degradedReasons.push('deletion-unmatched')
      }
      hk.anchorOwnership = ownership
      hk.commits = [...shas]
      const kinds = new Set(ownership)
      hk.attribution = kinds.size === 1 ? [...kinds][0] : 'ambiguous'
      hk.basis = 'commit-blame'
      e.hunks.push(hk)
    })
  }

  // ── 工作区：暂存侧（HEAD→index）与未暂存侧（index→worktree）分层独立解析 ──
  // A3：status 原始文本走快照共享（本文件仍用本地 parseStatusZ 解析，输出与旧实现逐字一致）
  const stText = sharedStatusRaw(root, { timeout: o.gitTimeout || 15000 })
  if (stText === null) _markTransient('status-failed')
  const statusList = stText === null ? [] : parseStatusZ(stText)
  const claims = statusList.length === 0 ? { own: [], other: [] }
    : loadClaims({ stateDir, spec, change, claimSessionId, declaredList, uniqueDeclared })
  // 批量预取（2026-12-24-change-ownership-batch-git）：路径集合 = 工作区条目 ∪ 已提交侧条目（归并阶段对已提交侧文件
  // 补算 index/work blob 也在表内）。HEAD blob sha 一次 batch-check、index 一次 ls-files 分块、工作区一次 hash-object、
  // HEAD/:path 内容一次 cat-file、暂存/未暂存各一次全量 diff + 切分——循环内零 git。unmerged 条目的 `:path` 不进
  // cat-file 批量（cat-file 回 ambiguous 会让底层解析中断，后续条目全置 null 与真 missing 不可区分）：该形态逐文件
  // `show :path` 本就失败 → null，表 miss 同值。任一批不可用 → 访问器回退逐文件（null 语义与逐文件失败一致）。
  const gitTimeout = o.gitTimeout || 15000
  const statusVisible = statusList.filter((s) => !(managedMetaAbs && join(root, s.path) === managedMetaAbs)) // SillySpec 自管 meta.json 不进归属面
  const isUnmerged = (s) => s.x === 'U' || s.y === 'U' || (s.x === 'A' && s.y === 'A') || (s.x === 'D' && s.y === 'D')
  const trackedStatus = statusVisible.filter((s) => s.x !== '?')
  const allPaths = [...new Set([...files.keys(), ...statusVisible.map((s) => s.path)])]
  const headShaBatch = readCatFileShaBatch(root, allPaths.map((p) => `HEAD:${p}`), { timeout: gitTimeout })
  const indexBatch = lsFilesStageBatch(root, allPaths, { timeout: gitTimeout })
  const workBatch = hashObjectsBatch(root, allPaths, { timeout: gitTimeout })
  const contentBatch = readCatFileBatch(root, [
    ...trackedStatus.map((s) => `HEAD:${s.path}`),
    ...trackedStatus.filter((s) => !isUnmerged(s)).map((s) => `:${s.path}`),
  ])
  if (!headShaBatch.ok || !indexBatch.ok || !workBatch.ok || !contentBatch.ok) _markTransient('git-batch-fallback')
  // 显式 a/ b/ 前缀：覆盖用户 diff.mnemonicPrefix / noprefix 配置，切分键解析口径恒定
  const stagedDiffFull = git(['diff', '--cached', '-U0', '--no-color', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', 'HEAD'], { trim: false }).value
  const unstagedDiffFull = git(['diff', '-U0', '--no-color', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/'], { trim: false }).value
  if (stagedDiffFull === null || unstagedDiffFull === null) _markTransient('working-diff-failed')
  const statusKnown = [...statusVisible.map((s) => s.path), ...statusVisible.map((s) => s.orig).filter(Boolean)]
  // freeze_dirty 显式声明路径集（2026-12-28-ownership-snapshot-slim：声明的 untracked 文件保留行锚点供 matchFreezeDirty 覆盖判定）
  const freezeDirtyPaths = new Set((((flowState || {}).freeze_dirty || {}).files || []).map((f) => (f && typeof f.path === 'string' ? toPosix(f.path) : null)).filter(Boolean))
  // 已签收在案路径集（accept_dirty_gap.files）：保留行锚点供 acceptedGapCovers 三元覆盖判定（评审 P1 修复——
  // 省略后 workingHunkAnchors 返回空会使 anchorsCoveredBy(recorded, []) 真空真、签收后内容再改也恒覆盖）
  const acceptedGapPaths = new Set(((((flowState || {}).accept_dirty_gap || {}).files) || []).map(toPosix))
  const stagedDiffs = stagedDiffFull === null ? null : splitUnifiedDiffByFile(stagedDiffFull, { knownPaths: statusKnown })
  const unstagedDiffs = unstagedDiffFull === null ? null : splitUnifiedDiffByFile(unstagedDiffFull, { knownPaths: statusKnown })
  const headBlobFor = (p) => (headShaBatch.ok ? headShaBatch.map.get(`HEAD:${p}`) ?? null : git(['rev-parse', `HEAD:${p}`]).value || null)
  const indexBlobFor = (p) => (indexBatch.ok ? indexBatch.map.get(p) ?? null : indexBlobOf(p))
  const workBlobFor = (p) => (workBatch.ok ? workBatch.map.get(p) ?? null : workBlobOf(p))
  const bytesFor = (rev) => {
    if (contentBatch.ok) return contentBatch.map.get(rev) ?? null
    return showBytes(rev)
  }
  for (const s of statusVisible) {
    const e = entryFor(s.path)
    e.working = true
    e.staged = s.x !== '?' && s.x !== ' '
    if (!e.status) e.status = s.x !== '?' && s.x !== ' ' ? s.x : (s.y !== ' ' && s.y !== '?' ? s.y : 'A')
    if (s.orig) e.renamedFrom = s.orig
    // 文件级内容比较用 blob（字节保真）；文本仅用于锚点与可信链
    e.blobs.head = s.x === '?' ? null : headBlobFor(s.path)
    e.blobs.index = s.x === '?' ? null : indexBlobFor(s.path)
    e.blobs.work = workBlobFor(s.path)
    // 字节身份核验：原始 Buffer 无损解码后才允许文本证据（链/freeze/锚点）；有损解码（非法字节被替换）只剩 blob 比较与独占 worktree
    const headDec = decodeText(s.x === '?' ? null : bytesFor(`HEAD:${s.path}`))
    const indexDec = decodeText(s.x === '?' ? null : bytesFor(`:${s.path}`))
    let workBytes = null
    try { workBytes = readFileSync(join(root, s.path)) } catch { workBytes = null }
    const workDec = decodeText(workBytes)
    const headText = headDec.text
    const indexText = indexDec.text
    const workText = workDec.text
    const stagedTextEvidence = !headDec.lossy && !indexDec.lossy
    const unstagedTextEvidence = !indexDec.lossy && !workDec.lossy
    if (headDec.lossy || indexDec.lossy || workDec.lossy) {
      e.degraded = true
      if (!e.degradedReasons.includes('lossy-utf8')) e.degradedReasons.push('lossy-utf8')
    }
    const headLines = toLines(headText)
    const indexLines = toLines(indexText)
    const workLines = toLines(workText)
    // positionAmbiguous / 空锚点的 claim 不得作为自动认领依据（即使 verified=true）
    const ownClaims = claims.own.filter((c) => c.path === s.path && Array.isArray(c.anchors) && c.anchors.length > 0 && c.positionAmbiguous !== true)
    const otherClaims = claims.other.filter((c) => c.path === s.path && Array.isArray(c.anchors) && c.anchors.length > 0 && c.positionAmbiguous !== true)
    const ownKeys = ownClaims.map((c) => new Set(c.anchors.map(anchorKey)))
    const otherKeys = otherClaims.map((c) => new Set(c.anchors.map(anchorKey)))
    // 未提交 hunk 归属：⓪ 文本证据无损门 → ① claim 三元唯一匹配 → ② 独占 worktree → ③ 显式声明（按该侧内容校验）→ ④ ambiguous；逐锚点记录归属
    const attributeHunk = (hk, sideText, textEvidence) => {
      const ownership = new Array(hk.anchors.length).fill('ambiguous')
      if (!textEvidence) {
        // 有损分支竞争检查前置（与无损路径同口径）：同路径存在他方可用 claim → ambiguous；
        // 否则仅剩独占 worktree——own 时锚点不记 own（digest 不得依赖有损解码文本），以 byteEvidenceOnly 标记改记该侧 blob
        if (otherClaims.length > 0) {
          hk.attribution = 'ambiguous'; hk.basis = 'unknown'; hk.claimedBy = 'other'
          if (e.claimedBy !== 'self') e.claimedBy = 'other'
        } else if (exclusiveWorktree) {
          hk.attribution = 'own'; hk.basis = 'exclusive-worktree'; hk.byteEvidenceOnly = true
        } else {
          hk.attribution = 'ambiguous'; hk.basis = 'unknown'
        }
        hk.anchorOwnership = ownership
        return
      }
      let allOwn = hk.anchors.length > 0
      let anyOwn = false
      let anyOther = false
      let multiOwn = false
      hk.anchors.forEach((a, i) => {
        const k = anchorKey(a)
        if (otherKeys.some((set) => set.has(k))) { anyOther = true; return }
        const hits = ownKeys.filter((set) => set.has(k)).length
        if (hits > 1) { multiOwn = true; anyOwn = true; allOwn = false; return } // 多个 claim 命中同一锚点 → 不唯一
        if (hits === 1) { anyOwn = true; ownership[i] = 'own'; return }
        allOwn = false
      })
      if (anyOther) { hk.attribution = 'ambiguous'; hk.basis = 'unknown'; hk.claimedBy = 'other' } else if (allOwn) { hk.attribution = 'own'; hk.basis = 'claim' } else if (anyOwn || multiOwn) { hk.attribution = 'ambiguous'; hk.basis = 'unknown' } else if (exclusiveWorktree) { hk.attribution = 'own'; hk.basis = 'exclusive-worktree'; ownership.fill('own') } else if (matchFreezeDirty(flowState, s.path, sideText, hk)) { hk.attribution = 'own'; hk.basis = 'explicit-declaration'; ownership.fill('own') } else { hk.attribution = 'ambiguous'; hk.basis = 'unknown' }
      hk.anchorOwnership = ownership
      if (anyOwn) e.claimedBy = 'self'
      else if (anyOther && e.claimedBy !== 'self') e.claimedBy = 'other'
    }
    const sideLevel = (side, baseText, targetText, textEvidence) => {
      const fl = degradedSideLevel({ baseText, targetText, textEvidence, ownClaims, otherClaims, exclusiveWorktree, flowState, path: s.path })
      e.fileLevels[side] = { attribution: fl.attribution, basis: fl.basis }
      if (fl.chain) e.fileLevelChain[side] = fl.chain // 证据来源：该侧链上 claimId 序列
      if (fl.claimedBy === 'other' && e.claimedBy !== 'self') e.claimedBy = 'other'
    }
    // 侧是否变化：按 blob（字节）比较，二进制不同字节不得被解码合并
    const stagedChanged = e.blobs.head !== e.blobs.index
    const unstagedChanged = e.blobs.index !== e.blobs.work
    if (headLines.length > maxLines || indexLines.length > maxLines || workLines.length > maxLines) {
      // 超帽：无法切 hunk → 逐侧文件级（暂存侧 HEAD→index、未暂存侧 index→worktree 各自写前可信链；竞争 claim 判 ambiguous）
      e.degraded = true
      e.degradedReasons.push('over-max-lines')
      if (s.x === '?') {
        if (workText !== null && workLines.length > 0) sideLevel('unstaged', '', workText, !workDec.lossy)
      } else {
        if (e.blobs.index === null) sideLevel('staged', headText, null, stagedTextEvidence) // 从 index 删除
        else {
          if (stagedChanged) sideLevel('staged', headText, indexText, stagedTextEvidence)
          if (unstagedChanged) sideLevel('unstaged', indexText, workText, unstagedTextEvidence)
        }
      }
      continue
    }
    if (s.x === '?') {
      // untracked：整文件新增（单一未暂存侧）
      if (workLines.length === 0) continue
      const hunkIdBase = e.hunks.length
      // 行锚点省略判定（2026-12-28-ownership-snapshot-slim）：声明面命中 ∪ freeze_dirty 显式声明 ∪ 他侧 claim 竞争在场
      // ∪ exclusive-worktree（hunk own 证据靠锚点进 computeOwnershipDigest）∪ 已签收在案（accept_dirty_gap 三元覆盖判定）
      // → 保留逐行锚点；其余省略（省略 hunk 在无 claim 场景的归属判定链与全量锚点等价——attributeHunk 分支序
      // 仅 anyOther 检测依赖锚点逐个比对，故他侧 claim 在场时不省略）
      const keepAnchors = isDeclaredPath(s.path) || freezeDirtyPaths.has(toPosix(s.path)) || otherClaims.length > 0
        || exclusiveWorktree || acceptedGapPaths.has(toPosix(s.path))
      const hk = buildHunk({ oldStart: 0, oldLen: 0, newStart: 1, newLen: workLines.length, removed: [], added: workLines.map((t, i) => ({ lineNo: i + 1, text: t })), lines: workLines.map((t) => `+${t}`) }, hunkIdBase, 'unstaged', s.path, [], workLines, { omitAnchors: !keepAnchors })
      attributeHunk(hk, workText, !workDec.lossy)
      e.hunks.push(hk)
      continue
    }
    // 暂存侧：HEAD → index（--no-renames 全量段与逐文件单路径 pathspec 口径一致：单路径下 rename 本就不配对）
    const stagedParsed = parseDiff(stagedDiffs ? stagedDiffs.get(s.path) ?? null : git(['diff', '--cached', '-U0', '--no-color', 'HEAD', '--', s.path], { trim: false }).value)
    if (stagedParsed === null) {
      if (stagedChanged) {
        sideLevel('staged', headText, indexText, stagedTextEvidence) // 二进制暂存内容：按暂存侧链判定
        e.degraded = true
        e.degradedReasons.push('file-level')
      }
    } else {
      stagedParsed.forEach((h) => {
        const hk = buildHunk(h, e.hunks.length, 'staged', s.path, headLines, indexLines)
        attributeHunk(hk, indexText, stagedTextEvidence)
        e.hunks.push(hk)
      })
    }
    // 未暂存侧：index → worktree（index 中不存在则无此侧）
    if (indexText !== null) {
      const unstagedParsed = parseDiff(unstagedDiffs ? unstagedDiffs.get(s.path) ?? null : git(['diff', '-U0', '--no-color', '--', s.path], { trim: false }).value)
      if (unstagedParsed === null) {
        if (unstagedChanged) {
          sideLevel('unstaged', indexText, workText, unstagedTextEvidence) // 二进制工作区内容：按未暂存侧链判定
          e.degraded = true
          e.degradedReasons.push('file-level')
        }
      } else {
        unstagedParsed.forEach((h) => {
          const hk = buildHunk(h, e.hunks.length, 'unstaged', s.path, indexLines, workLines)
          attributeHunk(hk, workText, unstagedTextEvidence)
          e.hunks.push(hk)
        })
      }
    }
  }

  // ── 文件级归并：三侧独立结果聚合（任一侧非 own → 不得整文件 own）+ 指纹 ──
  for (const e of files.values()) {
    const parts = []
    const ownBases = { unstaged: null, staged: null, working: null, committed: null }
    let anyBasis = 'unknown'
    for (const side of ['committed', 'staged', 'unstaged', 'working']) {
      const hs = e.hunks.filter((h) => h.side === side)
      if (hs.length > 0) {
        const kinds = new Set(hs.map((h) => h.attribution))
        parts.push(kinds.size === 1 ? [...kinds][0] : 'ambiguous')
        const ob = hs.find((h) => h.attribution === 'own')
        if (ob) ownBases[side] = ob.basis
        const ab = hs.find((h) => h.basis !== 'unknown')
        if (ab && anyBasis === 'unknown') anyBasis = ab.basis
      } else if (e.fileLevels[side]) {
        parts.push(e.fileLevels[side].attribution)
        if (e.fileLevels[side].attribution === 'own') ownBases[side] = e.fileLevels[side].basis
        if (e.fileLevels[side].basis !== 'unknown' && anyBasis === 'unknown') anyBasis = e.fileLevels[side].basis
      }
    }
    const kinds = new Set(parts)
    if (parts.length === 0) { e.attribution = 'ambiguous'; e.basis = 'unknown' } else if (kinds.size === 1 && kinds.has('own')) { e.attribution = 'own'; e.basis = ownBases.unstaged || ownBases.staged || ownBases.working || ownBases.committed || 'unknown' } else if (kinds.size === 1 && kinds.has('foreign')) { e.attribution = 'foreign'; e.basis = 'commit-blame' } else { e.attribution = 'ambiguous'; e.basis = anyBasis }
    // 文件级 own 侧指纹：按拥有侧取该侧 blob（committed→HEAD、staged→index、unstaged/working→worktree），
    // 与 own hunk 锚点序列同时参与 digest——已有 hunk 不得遮蔽文件级变化；非拥有侧变化不进 digest
    for (const [side, fl] of Object.entries(e.fileLevels)) {
      if (fl.attribution !== 'own') continue
      const blob = side === 'committed' ? (e.blobs.head ?? headBlobFor(e.path)) : side === 'staged' ? (e.blobs.index ?? indexBlobFor(e.path)) : (e.blobs.work ?? workBlobFor(e.path))
      e.fileLevelOwned[side] = blob || 'none'
    }
    // 有损 own 的 hunk 侧（byteEvidenceOnly）：字节证据入 digest——记该侧 blob，不靠有损文本锚点
    for (const h of e.hunks) {
      if (h.byteEvidenceOnly !== true || h.attribution !== 'own' || e.fileLevelOwned[h.side]) continue
      const blob = h.side === 'staged' ? (e.blobs.index ?? indexBlobFor(e.path)) : (e.blobs.work ?? workBlobFor(e.path))
      e.fileLevelOwned[h.side] = blob || 'none'
    }
    delete e.fileLevels
    // 快照指纹（字节保真）：index/工作区均记 git blob sha，缺失记 null（仅已提交侧处理的条目此处补算——批量表已覆盖）
    if (e.blobs.index === null) e.blobs.index = indexBlobFor(e.path)
    if (e.blobs.work === null) e.blobs.work = workBlobFor(e.path)
    snap.snapshot.index[e.path] = e.blobs.index
    snap.snapshot.worktree[e.path] = e.blobs.work
    delete e.blobs
    snap.files.push(e)
  }
  snap.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return finish()
}

/**
 * own 交付面 digest：非 `.sillyspec/**` 文件两类条目**同时**参与（混合粒度，已有 hunk 不得遮蔽文件级变化）：
 *   ① `path|<ownSeq>`：按 hunk 顺序 × 锚点顺序取 anchorOwnership===own 的 `(change:contentKey)` 序列
 *      （去绝对位置、保留有序内容）；
 *   ② `path|filelevel:<side>:<blob>`：每个文件级 own 侧一条，取该侧 git blob（字节保真）。
 * 文件级条目拼接排序后 sha256。位置维度不入 digest：他侧在 own 行前后插删行只移动位置、不改 own 内容，
 * 不得让 own 交付面 digest 漂移（FR-07；相邻合并 hunk 按 anchorOwnership 取 own 行；非拥有侧变化不进 digest）。
 */
export function computeOwnershipDigest(snapshot) {
  const entries = []
  for (const f of (snapshot && snapshot.files) || []) {
    if (String(f.path || '').startsWith('.sillyspec/')) continue
    const ownSeq = []
    for (const h of f.hunks || []) {
      const ow = Array.isArray(h.anchorOwnership) ? h.anchorOwnership : []
      ;(h.anchors || []).forEach((a, i) => { if (ow[i] === 'own') ownSeq.push(`${a.change}:${a.contentKey}`) })
    }
    if (ownSeq.length > 0) entries.push(`${f.path}|${ownSeq.join(',')}`)
    for (const [side, blob] of Object.entries(f.fileLevelOwned || {})) entries.push(`${f.path}|filelevel:${side}:${blob}`)
  }
  return sha256Text(entries.sort().join('\n'))
}

/** tick 候选面：own 且 working（工作区或暂存区未提交，含 untracked）的非 `.sillyspec` 路径。 */
export function ownedWorkingFiles(snapshot) {
  const out = []
  for (const f of (snapshot && snapshot.files) || []) {
    if (f.attribution !== 'own' || !f.working || String(f.path || '').startsWith('.sillyspec/')) continue
    if (!out.includes(f.path)) out.push(f.path)
  }
  return out.sort()
}

/**
 * 落盘 ownership 快照的轻量新鲜度判定（2026-12-30-task-tick-fast-path FR-01）：task tick 候选面
 * 是 advisory（「候选仍需核对后抄」），不属权威门——复用 readOwnershipCache 的落盘快照免掉全量
 * resolveChangeOwnership（大仓 15-40s）前，先按「HEAD 未变 + 工作区改动文件路径集合未变」判新鲜。
 * 纯函数零 git 依赖（读数由调用方喂入）。权威判定（flow done / preflight / dirty 门）仍以即时
 * 计算为准（R-03），不得用本函数替代。
 * @param {object|null} snapshot readOwnershipCache 产物
 * @param {{ head?: string|null, statusPaths?: string[] }} cur 当前读数（rev-parse HEAD + status 路径集）
 * @returns {'fresh'|'stale-head'|'stale-status'|'missing'|'legacy'}
 */
export function ownershipSnapshotFresh(snapshot, { head, statusPaths } = {}) {
  if (!snapshot || typeof snapshot !== 'object') return 'missing'
  if (snapshot.legacyFallback === true) return 'legacy' // 环境性不可归属：回退旧口径（与 ownership=null 同向）
  if (typeof snapshot.head !== 'string' || !snapshot.head) return 'missing'
  if (String(head || '') !== snapshot.head) return 'stale-head'
  const snapWorking = [...new Set((Array.isArray(snapshot.files) ? snapshot.files : [])
    .filter((f) => f && f.working === true && typeof f.path === 'string')
    .map((f) => toPosix(f.path)))].sort()
  const cur = [...new Set((Array.isArray(statusPaths) ? statusPaths : [])
    .map((p) => toPosix(String(p || ''))).filter(Boolean))].sort()
  if (snapWorking.length !== cur.length || snapWorking.some((p, i) => p !== cur[i])) return 'stale-status'
  return 'fresh'
}

/** module-impact/冻结用交付面：非 `.sillyspec` 且（文件级 own 或含 own hunk）的路径（含已提交 own 文件与 own 工作区文件）。 */
export function ownershipFacePaths(snapshot) {
  const out = []
  for (const f of (snapshot && snapshot.files) || []) {
    if (String(f.path || '').startsWith('.sillyspec/')) continue
    if (f.attribution === 'own' || (f.hunks || []).some((h) => h.attribution === 'own')) out.push(f.path)
  }
  return [...new Set(out)].sort()
}

/** dirty 门三流：按文件级 attribution 分组的工作区（含 untracked）路径。 */
export function dirtyGapEntries(snapshot) {
  const out = { own: [], ambiguous: [], foreign: [] }
  for (const f of (snapshot && snapshot.files) || []) {
    if (!f.working) continue
    const bucket = f.attribution === 'own' ? 'own' : f.attribution === 'foreign' ? 'foreign' : 'ambiguous'
    out[bucket].push(f.path)
  }
  for (const k of Object.keys(out)) out[k].sort()
  return out
}

/** 指定文件的 hunk 指纹（锚点 + patchHash）。 */
export function hunkFingerprints(snapshot, path) {
  const f = ((snapshot && snapshot.files) || []).find((x) => x.path === path)
  return ((f && f.hunks) || []).map((h) => ({ anchors: h.anchors, patchHash: h.patchHash }))
}

/** 文件是否含本变更 own 证据（消费面共用）：文件级 own、任一锚点 own、或文件级 own 侧 blob 在场；快照无该文件 → false。 */
export function ownershipHasOwn(snapshot, path) {
  const f = ((snapshot && snapshot.files) || []).find((x) => x.path === path)
  if (!f) return false
  if (f.attribution === 'own') return true
  if (Object.keys(f.fileLevelOwned || {}).length > 0) return true
  return (f.hunks || []).some((h) => (h.anchorOwnership || []).includes('own'))
}

/** 指定文件工作区侧（staged/unstaged）hunk 的三元锚点集合——dirty 缺口签收记录与覆盖判定用。 */
export function workingHunkAnchors(snapshot, path) {
  const f = ((snapshot && snapshot.files) || []).find((x) => x.path === path)
  return ((f && f.hunks) || []).filter((h) => h.side === 'staged' || h.side === 'unstaged').flatMap((h) => h.anchors || [])
}

/** 该文件在快照中的 hunk 是否走了锚点省略形态（anchorsOmitted）。 */
export function hunkAnchorsOmitted(snapshot, path) {
  const f = ((snapshot && snapshot.files) || []).find((x) => x.path === path)
  return !!f && (f.hunks || []).some((h) => h.anchorsOmitted === true)
}

/**
 * 省略锚点的 untracked 文件在签收/覆盖判定时的现算三元锚点（2026-12-28-ownership-snapshot-slim 评审 P1 修复）：
 * 与 buildHunk 的 untracked 分支逐字段同构（全量 added 锚点，prevLine/nextLine 取工作区文本相邻行），
 * 使首次 --accept-dirty-gap 签收的省略文件也带完整锚点入库——签收后内容再变时三元键不同 → 重入缺口（不被恒覆盖）。
 */
export function workingUntrackedAnchors(path, text) {
  const lines = toLines(text)
  if (lines.length === 0) return []
  return lines.map((t, i) => anchorFor({
    path, line: t, prevLine: lines[i - 1] || '', nextLine: lines[i + 1] || '', lineNo: i + 1, change: 'added',
  }))
}

/**
 * 签收覆盖判定：当前锚点集合全部落在签收锚点集合内（三元键 contentKey+contextKey+lineNo 相等）才算已签收；
 * 签收集为空 → 未覆盖（无锚点记录的旧签收按文件级由调用方另行判定）。新增或异位重现的 hunk 三元键不同 → 未覆盖。
 */
export function anchorsCoveredBy(acceptedAnchors, currentAnchors) {
  const keys = new Set((acceptedAnchors || []).map(anchorKey))
  if (keys.size === 0) return false
  return (currentAnchors || []).every((a) => keys.has(anchorKey(a)))
}

/** 把 `git diff` 文本切成 header 行 + hunk 原文块（@@ 行起、到下一个 @@ 前），供按 hunk 过滤重组补丁。 */
function splitDiffBlocks(diffText) {
  const lines = String(diffText || '').split('\n')
  const first = lines.findIndex((l) => l.startsWith('@@'))
  if (first === -1) return { header: null, blocks: [] }
  const header = lines.slice(0, first)
  const blocks = []
  let cur = null
  for (let i = first; i < lines.length; i++) {
    if (lines[i].startsWith('@@')) { cur = [lines[i]]; blocks.push(cur) } else if (cur) cur.push(lines[i])
  }
  return { header, blocks }
}

/**
 * 冻结补丁（ownership 口径，task-04）：对提交面文件按与快照 committed 侧**同参数**的
 * `git diff -U0 --no-color -M baseline..HEAD -- <path>` 切 hunk（同解析器同序对齐），只保留含 own 锚点的
 * hunk；无 own 锚点的 hunk 记入 excludedHunks 留痕；own 与他侧锚点同在的 hunk（确定混合）保留并记入
 * mixedHunks；own 与归属不明锚点同在的 hunk 保留并记入 ambiguousHunks（留痕口径：mixed 只记确定混合）。
 * 对齐逐块校验（Wave4 复审 W2）：快照可能陈旧（快照后 HEAD 又有提交，-U0 下相邻行与既有 hunk 合并、块数
 * 巧合相等）——块数相等不等于对齐，逐块比 patchHash（体行内容）与 old/new Range，任一失配 → 该文件整文件
 * 回退（保守：宁含他侧行不漏 own 行）并记入 fallbackWholeFile 留痕（reason: block-count-mismatch |
 * patch-hash-mismatch）。
 * 快照无记录的文件（治理面/重命名旧路径等）、二进制 own 文件与 byteEvidenceOnly own（该侧 blob 为证据
 * fileLevelOwned.committed，锚点不参与）按整文件 diff 保留（文件级归属已由冻结面判定）——属既定路径非回退。
 * 经 hunk 级过滤的文件记入 hunkFilteredFiles，其补丁为 -U0 形态（git apply 需 --unidiff-zero），applyHint 标注。
 * @returns {{ patchText: string|null, excludedHunks: Array, mixedHunks: Array, ambiguousHunks: Array,
 *   fallbackWholeFile: Array, hunkFilteredFiles: string[], applyHint: string|null }}
 */
export function buildOwnHunkPatch({ cwd, baseline, head, files, ownership, gitFn = null }) {
  const run = gitFn || ((args) => { const r = safeGit(cwd, args, { trim: false }); return r.value })
  const out = []
  const excludedHunks = []
  const mixedHunks = []
  const ambiguousHunks = []
  const fallbackWholeFile = []
  const hunkFilteredFiles = []
  for (const p of files || []) {
    const fe = ((ownership && ownership.files) || []).find((x) => x.path === p)
    const pathspecs = fe && fe.renamedFrom ? [fe.renamedFrom, p] : [p]
    const full = run(['diff', '--binary', '--no-color', '-M', `${baseline}..${head}`, '--', ...pathspecs])
    if (!full) continue
    const committed = fe ? (fe.hunks || []).filter((h) => h.side === 'committed') : null
    const byteOwn = !!(fe && fe.fileLevelOwned && fe.fileLevelOwned.committed)
    if (!fe || !committed || committed.length === 0 || BINARY_DIFF_RE.test(full) || byteOwn) { out.push(full); continue }
    // 文本 hunk 级：-U0 与快照同参数切 hunk，块序与 committed hunk 一一对应
    const u0 = run(['diff', '-U0', '--no-color', '-M', `${baseline}..${head}`, '--', ...pathspecs])
    const { header, blocks } = splitDiffBlocks(u0)
    const parsed = parseUnifiedHunks(u0)
    if (!header || blocks.length !== parsed.length || parsed.length !== committed.length) {
      fallbackWholeFile.push({ file: p, reason: 'block-count-mismatch', snapshotHunks: committed.length, diffBlocks: blocks.length, parsedBlocks: parsed.length })
      out.push(full); continue
    }
    // 逐块内容校验：patchHash（-/+ 体行内容）与 old/new Range 任一失配 → 整文件回退（不得按旧快照标签过滤）
    const mismatch = parsed.findIndex((h, i) => sha256Text(h.lines.join('\n')) !== committed[i].patchHash
      || h.oldStart !== committed[i].oldRange[0] || h.oldLen !== committed[i].oldRange[1]
      || h.newStart !== committed[i].newRange[0] || h.newLen !== committed[i].newRange[1])
    if (mismatch !== -1) {
      fallbackWholeFile.push({ file: p, reason: 'patch-hash-mismatch', block: mismatch, hunkId: committed[mismatch].id, snapshotHunks: committed.length, diffBlocks: blocks.length })
      out.push(full); continue
    }
    hunkFilteredFiles.push(p)
    const keep = []
    blocks.forEach((blk, i) => {
      const h = committed[i]
      const ow = h.anchorOwnership || []
      const hasOwn = ow.includes('own')
      const hasForeign = ow.includes('foreign') || h.attribution === 'foreign'
      if (hasOwn) {
        keep.push(blk)
        if (hasForeign) mixedHunks.push({ file: p, id: h.id, oldRange: h.oldRange, newRange: h.newRange })
        else if (ow.includes('ambiguous') || h.attribution === 'ambiguous') ambiguousHunks.push({ file: p, id: h.id, oldRange: h.oldRange, newRange: h.newRange })
      } else {
        excludedHunks.push({ file: p, id: h.id, oldRange: h.oldRange, newRange: h.newRange, attribution: h.attribution })
      }
    })
    if (keep.length === 0) continue
    // 块间以空行分隔无意义：重组为 header + 保留块（去掉尾部空串行），块间直接拼接
    const body = keep.map((blk) => blk.filter((l, idx) => !(idx === blk.length - 1 && l === ''))).flat()
    out.push([...header, ...body].join('\n'))
  }
  const patchText = out.length > 0 ? out.join('\n') : null
  return { patchText, excludedHunks, mixedHunks, ambiguousHunks, fallbackWholeFile, hunkFilteredFiles, applyHint: hunkFilteredFiles.length > 0 ? 'git apply --unidiff-zero' : null }
}

function cachePath(specBase, change) {
  return join(specBase, '.runtime', 'state', `ownership-${safeId(change)}.json`)
}

/** 读取落盘快照（审计/跨命令复用；判定仍以即时计算为准，R-03）。缺失/损坏 → null。 */
export function readOwnershipCache({ specBase, change }) {
  try {
    if (!specBase || !change) return null
    const p = cachePath(specBase, change)
    if (!existsSync(p)) return null
    const obj = JSON.parse(readFileSync(p, 'utf8'))
    return obj && typeof obj === 'object' ? obj : null
  } catch { return null }
}

/** 落盘快照（temp + rename 原子替换）。 */
export function writeOwnershipCache({ specBase, change, snapshot }) {
  try {
    if (!specBase || !change || !snapshot) return false
    const p = cachePath(specBase, change)
    mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
    const tmp = `${p}.tmp-${process.pid}`
    writeFileSync(tmp, JSON.stringify(snapshot, null, 0) + '\n', 'utf8')
    renameSync(tmp, p)
    return true
  } catch { return false }
}

/** 稳定序列化（对象键递归排序；undefined → null）——签名输入规范化，键序变化不产生假失效。 */
function stableJson(value) {
  const norm = (v) => {
    if (Array.isArray(v)) return v.map(norm)
    if (v && typeof v === 'object') {
      const out = {}
      for (const k of Object.keys(v).sort()) out[k] = norm(v[k])
      return out
    }
    return v === undefined ? null : v
  }
  return JSON.stringify(norm(value))
}

/**
 * ownership 快照输入签名（2026-12-31-flow-done-perf P1-10）：跨进程/重入复用 ownership 快照的
 * 新鲜度判据。覆盖 resolveChangeOwnership 实际读取的全部输入：
 *   - root / head / baseline（opts.baselineCommit > worktree meta.baselineCommit > flow-state.baseline_commit）
 *   - flow-state 归属相关字段（baseline_commit / mode / freeze_dirty / accept_dirty_gap / micro_anchor / spec_baseline）
 *   - worktree meta.json 原文与 linked worktree 事实
 *   - `status --porcelain -z -uall` 全量条目（xy/path/orig）
 *   - 脏文件工作区字节内容 sha256 与 index blob（ls-files -s）
 *   - claims 状态文件内容（write-claims-*.jsonl / claims-*.jsonl / cli-claims-*.json / claim-bindings.json）
 *   - 本变更声明面（declaredPathsOf）与他者声明面（collectForeignDeclarersUnified，含时效/活性收敛）
 *   - 解析选项（maxBlameLines / claimSessionId / exclusiveWorktree / runtimeRoot）
 * 任一输入读取失败或环境不可归属（无 git/无 HEAD/无 baseline/status 或 index 不可得）→ null——
 * 调用方不得复用缓存，必须重解析（fail-closed）。纯读零写盘；与 resolveChangeOwnership 共用
 * 同一读源口径（snapshotStatusZ/shared 读快照），任一输入变化必然得到不同签名。
 * @param {{ cwd?: string, specBase?: string, change: string, sessionId?: string|null, opts?: object }} args
 * @returns {{ sig: string, head: string, baseline: string, statusSha: string, contentSha: string,
 *   indexSha: string, claimsSha: string, declarationsSha: string, foreignSha: string,
 *   flowSha: string, metaSha: string } | null}
 */
export function ownershipInputSignature({ cwd, specBase, change, sessionId = null, opts = {} } = {}) {
  try {
    if (!change) return null
    const o = opts || {}
    let root = resolve(cwd || process.cwd())
    const git = (args, gitOpts = {}) => safeGit(root, args, { timeout: o.gitTimeout || 15000, ...gitOpts })
    let toplevel = null
    let head = null
    let gitDir = null
    let gitCommon = null
    {
      const r = git(['rev-parse', '--is-inside-work-tree', '--show-toplevel', '--git-dir', '--git-common-dir', 'HEAD'], { trim: false })
      const rv = r && r.value != null ? String(r.value) : ''
      const lines = rv.split(/\r?\n/)
      if (lines.length >= 5 && lines[0].trim() === 'true') {
        toplevel = lines[1].trim()
        gitDir = lines[2].trim()
        gitCommon = lines[3].trim()
        head = lines[4].trim()
      }
    }
    if (!head) return null
    if (toplevel) root = resolve(toplevel)
    const spec = specBase || join(root, '.sillyspec')
    const runtimeRoot = o.runtimeRoot || join(spec, '.runtime')
    const stateDir = join(runtimeRoot, 'state')
    const maxLines = Number(o.maxBlameLines) > 0 ? Number(o.maxBlameLines) : DEFAULT_MAX_LINES
    const claimSessionId = o.claimSessionId || process.env.CLAUDE_CODE_SESSION_ID || sessionId || process.env.SILLYSPEC_SESSION_ID || null
    const linkedWorktree = !!(gitDir && gitCommon && resolve(root, gitDir) !== resolve(root, gitCommon))
    const meta = readWorktreeMeta(root)
    let metaSha = '<absent>'
    try { metaSha = createHash('sha256').update(readFileSync(join(root, 'meta.json'))).digest('hex') } catch { /* 无 meta.json */ }
    const flowState = readFlowState(join(spec, 'changes', change))
    let baseline = o.baselineCommit || null
    if (!baseline && meta && typeof meta.changeName === 'string' && meta.changeName === change && meta.baselineCommit) baseline = String(meta.baselineCommit)
    if (!baseline && flowState && flowState.baseline_commit) baseline = String(flowState.baseline_commit)
    if (!baseline) return null
    // status 全量条目（与 resolveChangeOwnership 同一共享读源；含 .sillyspec 可见条目）
    const entries = snapshotStatusZ(root)
    if (entries === null) return null
    const statusLines = []
    const statusPaths = []
    const addPath = (p) => { const n = toPosix(p); if (n && !statusPaths.includes(n)) statusPaths.push(n) }
    for (const e of entries) {
      if (!e || typeof e.path !== 'string') continue
      statusLines.push(`${e.x || ''}${e.y || ''}\0${e.path}\0${e.orig || ''}`)
      addPath(e.path)
      if (e.orig) addPath(e.orig)
    }
    const contentParts = []
    for (const p of statusPaths) {
      let digest = '<absent>'
      try { digest = createHash('sha256').update(readFileSync(join(root, p))).digest('hex') } catch { /* 删除态/不可读 → 占位 */ }
      contentParts.push(`${p}\0${digest}`)
    }
    const indexBatch = lsFilesStageBatch(root, statusPaths, { timeout: o.gitTimeout || 15000 })
    if (!indexBatch.ok) return null
    const indexParts = statusPaths.map((p) => `${p}\0${indexBatch.map.get(p) || '<none>'}`)
    // claims 状态文件内容（loadClaims 的 stateDir 与 readWriteClaims 的 specBase/.runtime/state 两处）
    const claimsParts = []
    try {
      const stateDirs = [...new Set([resolve(stateDir), resolve(join(spec, '.runtime', 'state'))])]
      const files = []
      for (const d of stateDirs) {
        try {
          for (const f of readdirSync(d)) {
            if (!/^(?:write-claims-.*\.jsonl|claims-.*\.jsonl|cli-claims-.*\.json|claim-bindings\.json)$/.test(f)) continue
            files.push(join(d, f))
          }
        } catch { /* 目录缺失 → 无文件 */ }
      }
      files.sort()
      for (const p of files) {
        let h = '<err>'
        try { h = createHash('sha256').update(readFileSync(p)).digest('hex') } catch { /* 读失败占位 */ }
        claimsParts.push(`${toPosix(p)}\0${h}`)
      }
    } catch { claimsParts.push('<err>') }
    // 声明面（与 resolve 同一计算口径：own 声明集 ∪ 他者声明者表；含时效/活性收敛结果）
    const own = declaredPathsOf(spec, runtimeRoot, change)
    const ownDecl = [...own.set].map(toPosix).sort()
    const sources = [...(own.sources || [])].map(String).sort()
    let foreignEntries = []
    try {
      const foreignMap = collectForeignDeclarersUnified(root, change, { specBase: spec, runtimeRoot })
      foreignEntries = [...foreignMap.entries()]
        .map(([f, os]) => `${toPosix(f)}:${[...(os || [])].map(String).sort().join(',')}`)
        .sort()
    } catch { foreignEntries = ['<err>'] }
    const flowFields = flowState && typeof flowState === 'object' ? {
      baseline_commit: flowState.baseline_commit == null ? null : String(flowState.baseline_commit),
      mode: flowState.mode == null ? null : flowState.mode,
      freeze_dirty: flowState.freeze_dirty == null ? null : flowState.freeze_dirty,
      accept_dirty_gap: flowState.accept_dirty_gap == null ? null : flowState.accept_dirty_gap,
      micro_anchor: flowState.micro_anchor == null ? null : flowState.micro_anchor,
      spec_baseline: flowState.spec_baseline == null ? null : flowState.spec_baseline,
    } : null
    const optSig = {
      maxLines,
      claimSessionId: claimSessionId == null ? null : String(claimSessionId),
      exclusiveWorktree: o.exclusiveWorktree === true ? true : (o.exclusiveWorktree === false ? false : null),
      runtimeRoot: toPosix(resolve(runtimeRoot)),
    }
    const sha = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex')
    const comp = {
      v: 'ownsig-v1',
      root: toPosix(root),
      head,
      baseline: String(baseline),
      linkedWorktree,
      metaSha,
      flowSha: sha(stableJson(flowFields)),
      statusSha: sha(statusLines.join('\n')),
      contentSha: sha(contentParts.join('\n')),
      indexSha: sha(indexParts.join('\n')),
      claimsSha: sha(claimsParts.join('\n')),
      declarationsSha: sha(stableJson({ own: ownDecl, sources })),
      foreignSha: sha(foreignEntries.join('\n')),
      optsSha: sha(stableJson(optSig)),
    }
    return { ...comp, sig: sha(stableJson(comp)) }
  } catch { return null }
}

/**
 * 带输入签名缓存的归属解析（2026-12-31-flow-done-perf P1-10）：签名一致且落盘快照带同一
 * inputSignature、非降级、非 legacyFallback、head/baseline 一致 → 直接复用（跨进程/重入）；
 * 否则重解析并把签名随快照落盘。任何不确定/输入变化 → 重解析（fail-closed）。
 * @param {{ cwd?: string, specBase?: string, change: string, sessionId?: string|null, now?: number|null, opts?: object }} args
 * @returns {Promise<{ snapshot: object|null, cached: boolean, sig: string|null, reason: string }>}
 */
/**
 * 缓存快照可复用判定（纯函数，2026-12-31-flow-done-perf）：omitted 缓存无 inputSignature（旧版/
 * 瞬态失败快照）、签名/head/baseline 任一不一致、legacyFallback → false（必须重解析）。
 * 确定性降级快照（如 over-max-lines）仍可携带签名并复用——其输入已由签名全量覆盖。
 */
export function ownershipCacheReusable(cached, sigInfo) {
  if (!cached || typeof cached !== 'object') return false
  if (!sigInfo || typeof sigInfo.sig !== 'string' || !sigInfo.sig) return false
  if (cached.legacyFallback === true) return false
  if (cached.inputSignature !== sigInfo.sig) return false
  if (cached.head !== sigInfo.head) return false
  if (cached.baseline !== sigInfo.baseline) return false
  return true
}

/**
 * 带输入签名缓存的归属解析（2026-12-31-flow-done-perf P1-10）：签名一致且落盘快照带同一
 * inputSignature、非 legacyFallback、head/baseline 一致 → 直接复用（跨进程/重入）；
 * 否则重解析并把签名随快照落盘（瞬态失败/回退快照不带签名）。任何不确定/输入变化 →
 * 重解析（fail-closed）。
 * @param {{ cwd?: string, specBase?: string, change: string, sessionId?: string|null, now?: number|null, opts?: object }} args
 * @returns {Promise<{ snapshot: object|null, cached: boolean, sig: string|null, reason: string }>}
 */
export async function resolveChangeOwnershipCached({ cwd, specBase, change, sessionId = null, now = null, opts = {} } = {}) {
  const o = opts || {}
  const sigInfo = ownershipInputSignature({ cwd, specBase, change, sessionId, opts: o })
  const sig = sigInfo && sigInfo.sig ? sigInfo.sig : null
  let missReason = sig ? 'cache-missing' : 'sig-unavailable'
  if (sig) {
    const cached = readOwnershipCache({ specBase, change })
    if (cached) {
      if (ownershipCacheReusable(cached, sigInfo)) return { snapshot: cached, cached: true, sig, reason: 'hit' }
      missReason = cached.legacyFallback === true ? 'legacy-cache'
        : (cached.inputSignature !== sig ? (cached.inputSignature ? 'signature-mismatch' : 'unsigned-cache') : 'baseline-or-head-mismatch')
    }
  }
  const snap = await resolveChangeOwnership({
    cwd, specBase, change, sessionId, now,
    opts: { ...o, ...(sig ? { cacheSignature: sig } : {}) },
  })
  const usable = snap && snap.legacyFallback !== true ? snap : null
  return { snapshot: usable, cached: false, sig, reason: missReason }
}

export default {
  resolveChangeOwnership, resolveChangeOwnershipCached, ownershipInputSignature, ownershipCacheReusable,
  computeOwnershipDigest, ownedWorkingFiles, ownershipFacePaths,
  dirtyGapEntries, hunkFingerprints, readOwnershipCache, writeOwnershipCache,
  ownershipHasOwn, workingHunkAnchors, anchorsCoveredBy, buildOwnHunkPatch,
  hunkAnchorsOmitted, workingUntrackedAnchors, ownershipSnapshotFresh,
}

// 2026-12-30-cli-tick-hint-and-review-prompt-slim own 最终态刷新：本文件属 baseline 后他侧 flow-snapshot-dedup 接线面——隔离验证输入快照按本变更 own 物化时需含 HEAD 版（否则 flow-snapshot 等价性断言 A1/A2/A7 在快照内失效）。
