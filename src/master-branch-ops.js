/**
 * master-branch-ops.js — MASTER 集成分支命令族与共享 helpers
 * （2026-12-16-sillyspec-worktree-target-branch / T2；D-003@v1 字段分工、D-009@v1 方案 A 对象库 plumbing、
 * D-012@v1 四元组、D-013@v1 重放锚定 base）。
 *
 * 本模块只做「对象库」操作：不切主仓 checkout、不建临时 worktree、不产生 merge commit。
 * - 账本 helpers（masterBranchPath / loadMasterBranch / writeMasterBranch）：自 master-cli.js 迁出共享，
 *   schema 不变（T1 写 base/baseBindings/baseHistory/归属；T2 只写 integrated[]/lastMerge/lastJoint）。
 * - plumbingApplyToRef：临时 index（GIT_INDEX_FILE）+ git apply --cached --3way → write-tree → commit-tree
 *   → update-ref CAS，把 patch 落为目标分支 tip 之上的单父提交（主仓 index/工作区零触碰）。
 * - linearReplayOnto：以账本 branches[].base 为锚，git merge-tree --write-tree 逐提交线性重放到 onto 之上
 *   （无 merge commit；保留原 author/message；冲突/失祖 fail-closed 不推进 ref）。
 * - fourTupleCheck：读 joint-acceptance.json current 四元组（D-028@v1 / D-012@v1）逐项全等比较。
 *
 * 依赖方向：master-cli.js → 本模块（本模块不 import master-cli.js，避免循环）；命令层（syncMain /
 * mergeToMain / dropBranch / syncChildrenBases）由 task-04 追加。
 */
import { existsSync, readFileSync, unlinkSync, writeFileSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { join, resolve, dirname, isAbsolute, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { git, gitQuiet } from './git-helper.js'
import { writeAtomicSync } from './fs-atomic.js'
// r10 D-040@v1：交付证据共享模块（bootstrap 核验的文件面存活性与 master-cli 同源，禁止两份 liveness 口径）
// 2027-01-02-crossrepo-merge-integrated-gate：assessCrossRepoChildDelivery——CRI 跨仓直达交付核验（与 inspectChild 跨仓 delivered 同源）
import { readDeliveryEvidence, evaluateLiveness, blobId, assessCrossRepoChildDelivery } from './master-delivery-evidence.js'
import { parseRepoRegistry } from './stages/plan-postcheck.js'
import { computeManifestDigest } from './delivery-canonical.js'
import { findChildOwnershipForParent, readOwnershipEvidence } from './master-relations.js'
import { withStrictLock } from './delivery-lock.js'
import { readMaster } from './master-manifest.js'

const DEFAULT_GIT_TIMEOUT = 60000

/** 与 master-cli.js 同款 codedError（命令层/账本 helpers 共用）。 */
export function codedError(code, message, extra) {
  const e = new Error(message || code)
  e.code = code
  if (extra && typeof extra === 'object') for (const [k, v] of Object.entries(extra)) e[k] = v
  return e
}

export function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

export function readJsonSafe(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
}

export function gitOut(cwd, args, opts = {}) {
  try { return String(gitQuiet(cwd, args, opts) ?? '').trim() } catch { return '' }
}

export function isAncestor(repoRoot, ancestor, descendant) {
  if (!repoRoot || !ancestor || !descendant) return false
  try { git(repoRoot, ['merge-base', '--is-ancestor', String(ancestor), String(descendant)]); return true } catch { return false }
}

/** 默认分支解析（与 master-cli.js 同口径）：origin/HEAD symbolic-ref → main → master；解析不到 null。 */
export function resolveDefaultBranch(repoRoot) {
  const sym = gitOut(repoRoot, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
  if (sym) {
    const m = sym.replace(/^origin\//, '').trim()
    if (m) return m
  }
  for (const b of ['main', 'master']) {
    if (gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`])) return b
  }
  return null
}

export function sha256File(abs) {
  return createHash('sha256').update(readFileSync(abs)).digest('hex')
}

// ── 账本 helpers（自 master-cli.js:588-601 迁出；schema 不变）──────────────────────────────

export function masterBranchPath(parentDir) { return join(parentDir, 'master-branch.json') }

/** 读 master-repos.json（T1 读侧校验；D-003@v3 / D-031@v1）。返回 { valid, data, path, issue }。
 *  2026-12-18-master-worktree-delivery-routing task-01：自 master-cli.js 迁出共享（函数体 byte-equal）——
 *  交付路径判定单源 src/worktree-delivery-routing.js 须读仓映射但不得引用 master-cli.js（其静态 import
 *  worktree-apply.js，与判定模块经 worktree-apply 回指成环），读侧校验落本无依赖账本模块。 */
export function readMasterReposFile(parentDir) {
  const p = join(parentDir, 'master-repos.json')
  if (!existsSync(p)) return { valid: false, data: null, path: p, issue: 'missing' }
  const j = readJsonSafe(p)
  if (!isPlainObject(j) || j.schemaVersion !== 1 || !isPlainObject(j.childRepos)) {
    return { valid: false, data: null, path: p, issue: 'invalid' }
  }
  return { valid: true, data: j, path: p, issue: null }
}

export function loadMasterBranch(parentDir, parentId) {
  const p = masterBranchPath(parentDir)
  if (!existsSync(p)) return { schemaVersion: 1, parent: parentId, branches: [], lastJoint: null }
  const j = readJsonSafe(p)
  if (!isPlainObject(j) || !Array.isArray(j.branches)) throw codedError('master_branch_corrupted', `master-branch.json 损坏：${p}`)
  if (!j.parent) j.parent = parentId
  return j
}

export function writeMasterBranch(parentDir, data) {
  writeAtomicSync(masterBranchPath(parentDir), JSON.stringify(data, null, 2) + '\n')
}

// ── plumbing：临时 index 落提交（方案 A，D-009@v1 / D-004@v1）──────────────────────────────

/** 临时 index 路径（os.tmpdir()，调用方 finally 清理）。 */
function tempIndexPath() {
  return join(tmpdir(), `sillyspec-tmp-index-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.idx`)
}

/** 子进程直跑 git（需要退出码/stderr 的场景：apply --cached、merge-tree）。 */
function runGitRaw(cwd, args, { env = null, timeout = DEFAULT_GIT_TIMEOUT, input = undefined } = {}) {
  try {
    const stdout = execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, windowsHide: true,
      stdio: input === undefined ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'],
      ...(input === undefined ? {} : { input }),
      env: env ? { ...process.env, ...env, GIT_OPTIONAL_LOCKS: '0' } : { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    })
    return { status: 0, stdout, stderr: '' }
  } catch (e) {
    return { status: typeof e?.status === 'number' ? e.status : 1, stdout: String(e?.stdout ?? ''), stderr: String(e?.stderr ?? '') }
  }
}

/** 临时 index 下的未合并路径（apply --cached --3way 冲突面 / merge 冲突面）：`git ls-files -u` 去重。 */
export function listUnmergedPaths(repoRoot, env) {
  const out = gitOut(repoRoot, ['ls-files', '-u'], { env })
  const set = new Set()
  for (const line of out.split(/\r?\n/)) {
    const p = line.split('\t')[1]
    if (p) set.add(p)
  }
  return [...set]
}

/** 临时 index 相对 <against> 提交的变更面（name-status），供 manifest deleted[] / changed 记录。 */
function indexChangeSet(repoRoot, env, against) {
  const out = gitOut(repoRoot, ['diff', '--cached', '--name-status', against], { env })
  const added = [], modified = [], deleted = []
  for (const line of out.split(/\r?\n/)) {
    if (!line.trim()) continue
    const [st, ...rest] = line.split('\t')
    const p = rest[rest.length - 1]
    if (!p) continue
    if (st === 'A') added.push(p)
    else if (st === 'D') deleted.push(p)
    else modified.push(p)
  }
  return { added, modified, deleted }
}

/**
 * 把 patch 文件落为目标分支 tip 之上的单父提交（不切 checkout、不写主仓 index/工作区）。
 * @param {{ repoRoot: string, targetBranch: string, patchPaths: string[], message: string, author?: {name,email,date}? }} opts
 * @returns {{ ok: true, commit: string, tree: string, parent: string, files: {added:string[],modified:string[],deleted:string[]} }
 *          | { ok: false, code: 'target_branch_apply_conflict'|'target_branch_apply_failed'|'target_branch_cas_failed'|'target_branch_missing', conflicts?: string[], message?: string, commit?: string }}
 */
export function plumbingApplyToRef({ repoRoot, targetBranch, patchPaths, message, author = null }) {
  const tip = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${targetBranch}`])
  if (!tip) return { ok: false, code: 'target_branch_missing', message: `目标分支不存在：${targetBranch}` }
  if (!Array.isArray(patchPaths) || patchPaths.length === 0) return { ok: false, code: 'target_branch_apply_failed', message: 'patch 文件清单为空' }
  const tmpIndex = tempIndexPath()
  const env = { GIT_INDEX_FILE: tmpIndex }
  try {
    const rt = runGitRaw(repoRoot, ['read-tree', tip], { env })
    if (rt.status !== 0) return { ok: false, code: 'target_branch_apply_failed', message: rt.stderr.trim() || 'read-tree 失败' }
    const ap = runGitRaw(repoRoot, ['apply', '--cached', '--3way', ...patchPaths], { env })
    const conflicts = listUnmergedPaths(repoRoot, env)
    if (ap.status !== 0 || conflicts.length > 0) {
      if (conflicts.length > 0) return { ok: false, code: 'target_branch_apply_conflict', conflicts, message: ap.stderr.trim() }
      return { ok: false, code: 'target_branch_apply_failed', conflicts: [], message: (ap.stderr || ap.stdout).trim().slice(0, 2000) }
    }
    const files = indexChangeSet(repoRoot, env, tip)
    const tree = gitOut(repoRoot, ['write-tree'], { env })
    if (!tree) return { ok: false, code: 'target_branch_apply_failed', message: 'write-tree 失败' }
    const tipTree = gitOut(repoRoot, ['rev-parse', `${tip}^{tree}`])
    if (tipTree && tree === tipTree) {
      return { ok: true, noop: true, commit: null, tree, parent: tip, files: { added: [], modified: [], deleted: [] } }
    }
    const authorEnv = author && author.name ? { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email || 'sillyspec@local', GIT_AUTHOR_DATE: author.date || '' } : {}
    const ct = runGitRaw(repoRoot, ['commit-tree', tree, '-p', tip], { env: { ...env, ...authorEnv }, input: message })
    const commit = ct.stdout.trim().split(/\r?\n/)[0]
    if (ct.status !== 0 || !commit) return { ok: false, code: 'target_branch_apply_failed', message: ct.stderr.trim() || 'commit-tree 失败' }
    const ur = runGitRaw(repoRoot, ['update-ref', `refs/heads/${targetBranch}`, commit, tip], { env })
    if (ur.status !== 0) return { ok: false, code: 'target_branch_cas_failed', commit, message: `update-ref CAS 失败（分支已被并发推进）：${ur.stderr.trim()}` }
    return { ok: true, commit, tree, parent: tip, files }
  } finally {
    try { if (existsSync(tmpIndex)) unlinkSync(tmpIndex) } catch { /* 临时 index 清理失败不掩盖主结果 */ }
  }
}

// ── plumbing：线性重放（sync-main 核心，D-013@v1）──────────────────────────────────────────

/** 解析 merge-tree 冲突输出：`CONFLICT (content): Merge conflict in <path>` → 去重路径。 */
export function parseMergeTreeConflicts(stdout) {
  const set = new Set()
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = /^CONFLICT \([^)]*\): Merge conflict in (.+)$/.exec(line.trim())
    if (m) set.add(m[1].trim())
  }
  return [...set]
}

// ── sync-main 等价重放（2026-12-28-master-sync-main-idempotent-replay，D-001@v1~D-010@v1）──────
// main 被「同变更不同 SHA」的压扁重写后，集成分支独有提交的改动可能已等价存在于默认分支。
// 判定信号：空 diff 等价 → patch-id 命中主分支独有提交池 → 冲突块级 ours 包含 theirs 核对
//   → 同变更归属兜底（D-010@v1 supersedes D-005@v1）。
// 任何解析失败/异常一律降级真冲突 fail-closed。

const normLineEnd = (s) => String(s || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')

/** 提交 c 相对第一父的稳定 patch-id（无父/空 diff/失败 → ''）。 */
function commitPatchId(repoRoot, commit) {
  const p = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${commit}^1`])
  if (!p) return ''
  const diff = runGitRaw(repoRoot, ['diff', '--no-color', '--no-ext-diff', p, commit])
  if (diff.status !== 0 || !diff.stdout) return ''
  const pid = runGitRaw(repoRoot, ['patch-id', '--stable'], { input: diff.stdout })
  if (pid.status !== 0) return ''
  const first = pid.stdout.trim().split(/\s+/)[0] || ''
  return /^[0-9a-f]{40,64}$/.test(first) ? first : ''
}

/** 从文本（commit subject/body 等）提取 change 名（YYYY-MM-DD-kebab）——诊断与同变更归属兜底（D-010@v1）共用。 */
function extractChangeName(text) {
  const m = /\b(\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*)\b/.exec(String(text || ''))
  return m ? m[1] : null
}

/** 主分支独有提交池（`^<tip> <onto>` 非 merge）元数据：patch-id→提交索引 + change 名集合/同名提交表；惰性构建、单次重放调用内缓存。 */
function buildMainOnlyMeta(repoRoot, tip, onto) {
  const patchIndex = new Map()
  const changeNames = new Set()
  const byChange = new Map()
  for (const m of gitOut(repoRoot, ['rev-list', '--no-merges', `^${tip}`, onto]).split(/\r?\n/).filter(Boolean)) {
    const pid = commitPatchId(repoRoot, m)
    if (pid && !patchIndex.has(pid)) patchIndex.set(pid, m)
    const cn = extractChangeName(gitOut(repoRoot, ['log', '-1', '--format=%B', m]))
    if (cn) {
      changeNames.add(cn)
      if (!byChange.has(cn)) byChange.set(cn, [])
      byChange.get(cn).push(m)
    }
  }
  return { patchIndex, changeNames, byChange }
}

/** 真冲突诊断（D-005@v1）：区分「同变更内容有差异」与「默认分支无同变更的新内容冲突」，附可操作建议（不含破坏性操作建议）。 */
function buildConflictDiagnosis({ repoRoot, commit, skippedEquivalentCount, getMainOnlyMeta }) {
  const baseHint = `已跳过 ${skippedEquivalentCount} 个等价重复提交`
  try {
    const changeName = extractChangeName(gitOut(repoRoot, ['log', '-1', '--format=%B', commit]))
    const matched = changeName && getMainOnlyMeta().changeNames.has(changeName) ? changeName : null
    if (matched) {
      return {
        diagnosis: 'same_change_content_differs', matchedChange: matched,
        suggestion: `真冲突：默认分支已存在同名变更 ${matched} 但内容有差异（非等价重复；${baseHint}）——请核对冲突文件后由子包重交付或人工对齐，勿丢弃提交。`,
      }
    }
    return {
      diagnosis: 'new_content_conflict', matchedChange: null,
      suggestion: `真冲突：默认分支尚无该提交的新内容（${baseHint}）——请核对冲突文件后由子包重交付或人工对齐，勿丢弃提交。`,
    }
  } catch {
    return { diagnosis: 'new_content_conflict', matchedChange: null, suggestion: `真冲突（${baseHint}）——请核对冲突文件后由子包重交付或人工对齐，勿丢弃提交。` }
  }
}

/** 解析 `git merge-file --diff3` 冲突块（`<<<<<<< ours / ||||||| base / ======= / >>>>>>> theirs`）。结构不完整 → null。 */
function parseMergeFileConflictBlocks(text) {
  const lines = normLineEnd(text).split('\n')
  const blocks = []
  let i = 0
  while (i < lines.length) {
    if (lines[i] !== '<<<<<<< ours') { i++; continue }
    const ours = []; const base = []; const theirs = []
    i++
    while (i < lines.length && lines[i] !== '||||||| base' && lines[i] !== '=======') ours.push(lines[i++])
    if (lines[i] === '||||||| base') {
      i++
      while (i < lines.length && lines[i] !== '=======') base.push(lines[i++])
    }
    if (lines[i] === '=======') {
      i++
      while (i < lines.length && lines[i] !== '>>>>>>> theirs') theirs.push(lines[i++])
    }
    if (lines[i] !== '>>>>>>> theirs') return null
    blocks.push({ ours, base, theirs })
    i++
  }
  return blocks
}

function lineCounts(lines) {
  const m = new Map()
  for (const l of lines) m.set(l, (m.get(l) || 0) + 1)
  return m
}

/** 冲突块包含判定：theirs 相对 base 的新增行须已被 ours 覆盖（oursCount>=theirsCount）、删除行须已被 ours 去除（oursCount<=theirsCount）。 */
function conflictBlockContained(block) {
  const bc = lineCounts(block.base); const oc = lineCounts(block.ours); const tc = lineCounts(block.theirs)
  for (const k of new Set([...bc.keys(), ...oc.keys(), ...tc.keys()])) {
    const b = bc.get(k) || 0; const o = oc.get(k) || 0; const t = tc.get(k) || 0
    if (t > b && o < t) return false
    if (t < b && o > t) return false
  }
  return true
}

/** 解析 merge-tree 输出的 stage 行（`<mode> <blob> <stage>\t<path>`）→ Map<path,{1?,2?,3?}>。 */
function parseMergeTreeStageBlobs(stdout) {
  const map = new Map()
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = /^[0-7]{6} ([0-9a-f]{40,64}) ([123])\t(.+)$/.exec(line)
    if (!m) continue
    if (!map.has(m[3])) map.set(m[3], {})
    map.get(m[3])[m[2]] = m[1]
  }
  return map
}

/** 同变更归属兜底信号（D-010@v1，supersedes D-005@v1）：主分支独有提交存在同名 change 提交、c 改动文件被同名提交文件面覆盖、
 *  且与同名提交内容高度一致（identical 比例 ≥0.8 且差异文件 ≤1）→ same_change_in_default_branch。 */
function classifySameChangeEquivalence({ repoRoot, commit, getMainOnlyMeta }) {
  try {
    const changeName = extractChangeName(gitOut(repoRoot, ['log', '-1', '--format=%B', commit]))
    if (!changeName) return null
    const matched = getMainOnlyMeta().byChange.get(changeName) || []
    if (!matched.length) return null
    const cp = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${commit}^1`])
    if (!cp) return null
    const fcRaw = runGitRaw(repoRoot, ['diff', '--name-only', cp, commit])
    if (fcRaw.status !== 0) return null
    const fc = String(fcRaw.stdout).split(/\r?\n/).filter(Boolean)
    if (!fc.length) return null
    const unionFiles = new Set()
    let best = null
    for (const m of matched) {
      const mp = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${m}^1`])
      if (!mp) continue
      const fmRaw = runGitRaw(repoRoot, ['diff', '--name-only', mp, m])
      if (fmRaw.status !== 0) continue
      for (const p of String(fmRaw.stdout).split(/\r?\n/)) if (p) unionFiles.add(p)
      const dmRaw = runGitRaw(repoRoot, ['diff', '--name-only', '--no-renames', commit, m, '--', ...fc])
      if (dmRaw.status !== 0) continue
      const diffSet = new Set(String(dmRaw.stdout).split(/\r?\n/).filter(Boolean))
      const identical = fc.filter((p) => !diffSet.has(p)).length
      if (!best || identical > best.identical) best = { matchedCommit: m, identical }
    }
    if (!best || !fc.every((p) => unionFiles.has(p))) return null
    if (best.identical / fc.length >= 0.8 && (fc.length - best.identical) <= 1) {
      return { equivalent: true, reason: 'same_change_in_default_branch', evidence: { matchedChange: changeName, matchedCommit: best.matchedCommit, filesCovered: fc.length, identicalFiles: best.identical } }
    }
    return null
  } catch { return null }
}

/** 冲突文件包含核对（-X ours 归约树 === 父树 且逐冲突块 ours 包含 theirs）。非 content 冲突/缺 stage/异常 → false。 */
function conflictFilesContained({ repoRoot, commit, mergeBase, parent, parentTree, mergeStdout, conflictFiles }) {
  if (!conflictFiles || conflictFiles.length === 0) return false
  // 仅接受 content/add-add 类冲突（带 "Merge conflict in" 文案）；其它 CONFLICT 形态一律非等价
  for (const line of String(mergeStdout || '').split(/\r?\n/)) {
    if (line.startsWith('CONFLICT ') && !/^CONFLICT \([^)]*\): Merge conflict in .+$/.test(line)) return false
  }
  const oursMt = runGitRaw(repoRoot, ['merge-tree', '--write-tree', `--merge-base=${mergeBase}`, '-X', 'ours', parent, commit])
  const oursTree = String(oursMt.stdout || '').split(/\r?\n/)[0].trim()
  if (oursMt.status !== 0 || !oursTree || oursTree !== parentTree) return false
  const stageBlobs = parseMergeTreeStageBlobs(mergeStdout)
  const readBlob = (sha) => { const r = runGitRaw(repoRoot, ['cat-file', 'blob', sha]); return r.status === 0 ? r.stdout : null }
  const dir = mkdtempSync(join(tmpdir(), 'sillyspec-replay-eq-'))
  try {
    for (const path of conflictFiles) {
      const st = stageBlobs.get(path)
      if (!st || !st[2]) return false
      const oursText = readBlob(st[2])
      const theirsText = st[3] ? readBlob(st[3]) : ''
      const baseText = st[1] ? readBlob(st[1]) : ''
      if (oursText === null || theirsText === null || baseText === null) return false
      const fO = join(dir, 'ours.txt'); const fB = join(dir, 'base.txt'); const fT = join(dir, 'theirs.txt')
      writeFileSync(fO, oursText); writeFileSync(fB, baseText); writeFileSync(fT, theirsText)
      const mf = runGitRaw(repoRoot, ['merge-file', '--diff3', '-p', '-L', 'ours', '-L', 'base', '-L', 'theirs', fO, fB, fT])
      if (mf.status === 0) {
        // 无冲突块：仅当合并输出与 ours 等价（无新增内容）才算包含
        if (normLineEnd(mf.stdout) !== normLineEnd(oursText)) return false
        continue
      }
      if (!(mf.status >= 1 && mf.status <= 127)) return false // 冲突数 1..127；其余退出码 → 异常
      const blocks = parseMergeFileConflictBlocks(mf.stdout)
      if (!blocks || blocks.length === 0) return false
      if (!blocks.every(conflictBlockContained)) return false
    }
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* 临时目录清理失败不掩盖主结果 */ }
  }
  return true
}

/**
 * 冲突提交 c 的等价判定（D-001@v1 + D-010@v1）：
 * ① patch-id 命中主分支独有提交池 → patch_id_match；
 * ② `merge-tree --merge-base=<c^1> -X ours <parent> <c>` 归约树 === parent 树，且逐冲突文件
 *    `git merge-file --diff3` 冲突块全部满足「ours 包含 theirs」→ contained_in_default_branch；
 * ③ 兜底：主分支同名 change 提交 + 文件面覆盖 + 内容贴近（identical 比例≥0.8 且差异文件≤1）→ same_change_in_default_branch
 *    （覆盖 main 后续变更重写冲突块 / 轻微 lint 差异场景；D-010@v1 supersedes D-005@v1）。
 * 任一解析失败/异常 → { equivalent:false }（真冲突 fail-closed）。
 */
function classifyConflictEquivalence({ repoRoot, commit, mergeBase, parent, parentTree, mergeStdout, conflictFiles, getMainOnlyMeta }) {
  try {
    const pid = commitPatchId(repoRoot, commit)
    if (pid) {
      const hit = getMainOnlyMeta().patchIndex.get(pid)
      if (hit) return { equivalent: true, reason: 'patch_id_match', evidence: { patchId: pid, matchedCommit: hit } }
    }
    if (conflictFilesContained({ repoRoot, commit, mergeBase, parent, parentTree, mergeStdout, conflictFiles })) {
      return { equivalent: true, reason: 'contained_in_default_branch', evidence: { conflictFiles: [...conflictFiles] } }
    }
    const sc = classifySameChangeEquivalence({ repoRoot, commit, getMainOnlyMeta })
    if (sc) return sc
    return { equivalent: false }
  } catch {
    return { equivalent: false }
  }
}

/**
 * 把集成分支上「尚未进入默认分支历史」的提交逐个用 `git merge-tree --write-tree` 重放到 `onto`（默认分支 HEAD）
 * 之上——线性、无 merge commit、保留原 author/message；全部成功才 update-ref CAS。
 *
 * 重放范围（2026-12-19 r5 / D-024@v1）：`git rev-list --reverse --first-parent ^<onto> <tip>`——按默认分支**全图可达**排除
 * （经第二父链进入 main 的公共提交与 criss-cross 多共同祖先均正确排除；禁止以账本 base..tip 或 merge-base 单值为下界：
 * 前者会把已进 main 的公共提交重复重放产生 diff3 伪冲突，后者在多共同祖先下仍会列入 main 祖先）。
 * 账本 `base` 只作身份/改写/孤儿门：非 onto 祖先 → `sync_main_base_orphaned`；非 tip 祖先（分支被重建/改写）→
 * `sync_main_branch_rewritten`。被排除的提交按 base 第一父链逐条列入 `skipped[]`（不静默截断）。
 * `mergedThrough`（可选）：merge-to-main 以单父 commit-tree 合入，集成分支提交 SHA 不进 main 历史；再 sync 时 ≤ 锚
 * （内容已完整合入）的第一父链提交跳过（reason `squash_merged`），只重放其后新提交；锚不在重放集 → 忽略。
 * @param {{ repoRoot: string, branch: string, base: string, onto: string, mergedThrough?: string|null }} p
 * @returns {{ ok: true, newTip: string, oldTip: string, mapping: Array<{from:string,to:string,empty?:true}>, replayed: string[], skipped: Array<{commit:string,reason:'already_in_default_branch'|'squash_merged'}>, noop?: true, fastForward?: true }
 *          | { ok: false, code: 'sync_main_base_orphaned'|'sync_main_branch_rewritten'|'sync_main_conflict'|'integration_branch_missing'|'integration_branch_cas_failed'|'replay_base_missing', ... }}
 */
export function linearReplayOnto({ repoRoot, branch, base, onto, mergedThrough = null }) {
  const skippedEquivalent = []
  const replayReport = []
  const tip = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
  if (!tip) return { ok: false, code: 'integration_branch_missing', message: `集成分支不存在：${branch}`, skippedEquivalent, replayReport }
  if (!base || !onto) return { ok: false, code: 'sync_main_base_orphaned', message: '缺少 base 或 onto 锚点', base, onto, tip, skippedEquivalent, replayReport }
  if (!isAncestor(repoRoot, base, onto)) {
    return { ok: false, code: 'sync_main_base_orphaned', message: `base ${String(base).slice(0, 8)} 不是默认分支 HEAD ${String(onto).slice(0, 8)} 的祖先（main 历史被改写？）——不改 base/tip，请用户裁决丢弃重建`, base, onto, tip, skippedEquivalent, replayReport }
  }
  if (!isAncestor(repoRoot, base, tip)) {
    return { ok: false, code: 'sync_main_branch_rewritten', message: `账本 base ${String(base).slice(0, 8)} 不是集成分支 ${branch} tip ${String(tip).slice(0, 8)} 的祖先（分支被重建/改写？）——不改 base/tip，请核实账本或 drop 后重建`, base, onto, tip, skippedEquivalent, replayReport }
  }
  let mainOnlyMeta = null // 主分支独有提交池元数据（patch-id 索引 + change 名集合）；仅冲突判定/诊断时惰性构建、单次调用内缓存
  const getMainOnlyMeta = () => { if (!mainOnlyMeta) mainOnlyMeta = buildMainOnlyMeta(repoRoot, tip, onto); return mainOnlyMeta }
  const splitLines = (s) => String(s || '').split(/\r?\n/).filter(Boolean)
  const chain = splitLines(gitOut(repoRoot, ['rev-list', '--reverse', '--first-parent', `${base}..${tip}`]))
  const replayable = new Set(splitLines(gitOut(repoRoot, ['rev-list', '--reverse', '--first-parent', `^${onto}`, tip])))
  let commits = chain.filter((c) => replayable.has(c))
  // 已在默认分支历史中的公共提交：不重放，逐条留痕
  const skipped = chain.filter((c) => !replayable.has(c)).map((commit) => ({ commit, reason: 'already_in_default_branch' }))
  const anchorIdx = mergedThrough ? commits.indexOf(mergedThrough) : -1
  const anchorApplied = anchorIdx >= 0
  if (anchorApplied) {
    // squash 合入锚：≤ 锚的提交内容已经 merge-to-main 单父提交进入默认分支（SHA 不在 main 历史，不可按祖先判定）
    for (const c of commits.slice(0, anchorIdx + 1)) skipped.push({ commit: c, reason: 'squash_merged' })
    commits = commits.slice(anchorIdx + 1)
  }
  let parent = onto
  const mapping = []
  const replayed = []
  // 树等价短路（2026-12-29 r13 / D-001@v1）：当前重放位置树 === 分支 tip 树 → 剩余提交累积净效果为零，
  // 整体判已等价应用（reason tree_equivalent）——覆盖「同变更多次迭代被 push 压扁成一笔」形态下
  // 逐提交重放必在初版迭代撞伪冲突、而两树早已相同（git diff <onto> <branch> 为空）的场景。
  // idx=0（parent=onto）即「重放前整体树检查」；idx>0 覆盖前缀真实 applied 后树回到 tip 树的迭代抵消形态。
  // 优先于 merge-tree 与 r12 四信号执行；rev-parse 异常/空值不短路（fail-closed 走既有逐提交路径）。
  const tipTree = gitOut(repoRoot, ['rev-parse', `${tip}^{tree}`])
  // 广义树等价兜底（2026-12-29 r15 / D-001@v1）：分支 tip 树 === onto 可达历史中某提交的树（如 main 前进后
  // 曾达同树）→ 分支内容已全部在默认分支历史（无独有内容）。在冲突路径 r12 四信号（patch-id/冲突块包含/
  // 同变更归属）判不出时作为兜底信号（不抢占既有 r12 分类）；要求此前无 applied 提交（parent 仍为 onto）。
  // 精确 tree-id 相等；git log 失败/输出空 → tipTreeHistoryMatch=null 不短路（fail-closed 走既有逐提交路径）。
  let tipTreeHistoryMatch = null
  if (tipTree) {
    const lg = runGitRaw(repoRoot, ['log', '--format=%H %T', onto])
    if (lg.status === 0) {
      for (const line of String(lg.stdout || '').split(/\r?\n/)) {
        const sp = line.indexOf(' ')
        if (sp <= 0) continue
        if (line.slice(sp + 1).trim() === tipTree) { tipTreeHistoryMatch = line.slice(0, sp).trim(); break }
      }
    }
  }
  for (let idx = 0; idx < commits.length; idx++) {
    const c = commits[idx]
    const parentTree = gitOut(repoRoot, ['rev-parse', `${parent}^{tree}`])
    if (tipTree && parentTree && tipTree === parentTree) {
      for (const rest of commits.slice(idx)) {
        mapping.push({ from: rest, to: parent, empty: true })
        skippedEquivalent.push({ commit: rest, reason: 'tree_equivalent' })
        replayReport.push({ commit: rest, status: 'skipped_equivalent', reason: 'tree_equivalent' })
      }
      break // parent 不动；ref 移动沿既有尾部三态逻辑（CAS update-ref / noop / 锚保护不变，D-002@v1）
    }
    const cp = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${c}^`])
    if (!cp) return { ok: false, code: 'replay_base_missing', message: `提交 ${c.slice(0, 8)} 无父提交，无法确定重放基`, commit: c, tip, skipped, skippedEquivalent, replayReport }
    const mt = runGitRaw(repoRoot, ['merge-tree', '--write-tree', `--merge-base=${cp}`, parent, c])
    const tree = mt.stdout.split(/\r?\n/)[0].trim()
    const conflicts = parseMergeTreeConflicts(mt.stdout)
    if (mt.status !== 0 || conflicts.length > 0 || !tree) {
      // 冲突提交先判「已等价应用」（D-001@v1）：patch-id / 冲突块包含核对命中 → 跳过并写空映射
      const eq = classifyConflictEquivalence({ repoRoot, commit: c, mergeBase: cp, parent, parentTree, mergeStdout: mt.stdout, conflictFiles: conflicts, getMainOnlyMeta })
      if (eq && eq.equivalent) {
        mapping.push({ from: c, to: parent, empty: true })
        skippedEquivalent.push({ commit: c, reason: eq.reason, ...(eq.evidence ? { evidence: eq.evidence } : {}) })
        replayReport.push({ commit: c, status: 'skipped_equivalent', reason: eq.reason })
        continue
      }
      // 广义树等价兜底（2026-12-29 r15 / D-001@v1）：r12 四信号判不出时，若分支 tip 树 === onto 可达历史中
      // 某提交的树（main 前进后曾达同树）且此前无 applied 提交（parent 仍为 onto）→ 剩余整体 tree_equivalent 跳过。
      if (tipTreeHistoryMatch && replayed.length === 0) {
        for (const rest of commits.slice(idx)) {
          mapping.push({ from: rest, to: parent, empty: true })
          skippedEquivalent.push({ commit: rest, reason: 'tree_equivalent', evidence: { matchedCommit: tipTreeHistoryMatch } })
          replayReport.push({ commit: rest, status: 'skipped_equivalent', reason: 'tree_equivalent' })
        }
        break
      }
      const diag = buildConflictDiagnosis({ repoRoot, commit: c, skippedEquivalentCount: skippedEquivalent.length, getMainOnlyMeta })
      const reportEntry = { commit: c, status: 'conflict', conflicts, suggestion: diag.suggestion, diagnosis: diag.diagnosis, ...(diag.matchedChange ? { matchedChange: diag.matchedChange } : {}) }
      replayReport.push(reportEntry)
      return {
        ok: false, code: 'sync_main_conflict', commit: c, conflicts, message: mt.stderr.trim() || `重放 ${c.slice(0, 8)} 冲突`, tip, skipped, skippedEquivalent, replayReport,
        suggestion: diag.suggestion, diagnosis: diag.diagnosis, ...(diag.matchedChange ? { matchedChange: diag.matchedChange } : {}), skippedEquivalentCount: skippedEquivalent.length,
      }
    }
    if (tree === parentTree) {
      // 空提交（重放后树与父相同）：不另建提交，映射到前一新提交（映射完整性优先）
      mapping.push({ from: c, to: parent, empty: true })
      skippedEquivalent.push({ commit: c, reason: 'empty_diff' })
      replayReport.push({ commit: c, status: 'skipped_equivalent', reason: 'empty_diff' })
      continue
    }
    const an = gitOut(repoRoot, ['log', '-1', '--format=%an', c])
    const ae = gitOut(repoRoot, ['log', '-1', '--format=%ae', c])
    const ad = gitOut(repoRoot, ['log', '-1', '--format=%aD', c])
    const msg = gitOut(repoRoot, ['log', '-1', '--format=%B', c])
    const ct = runGitRaw(repoRoot, ['commit-tree', tree, '-p', parent], {
      env: { GIT_AUTHOR_NAME: an, GIT_AUTHOR_EMAIL: ae, GIT_AUTHOR_DATE: ad }, input: msg,
    })
    const nc = ct.stdout.trim().split(/\r?\n/)[0]
    if (ct.status !== 0 || !nc) {
      const suggestion = `重放失败：生成重放提交失败（非内容冲突；已跳过 ${skippedEquivalent.length} 个等价重复提交）——请核对 git 状态后重试，勿丢弃提交。`
      replayReport.push({ commit: c, status: 'conflict', conflicts: [], suggestion, diagnosis: 'merge_failed' })
      return { ok: false, code: 'sync_main_conflict', commit: c, conflicts: [], message: ct.stderr.trim() || 'commit-tree 失败', tip, skipped, skippedEquivalent, replayReport, suggestion, diagnosis: 'merge_failed', skippedEquivalentCount: skippedEquivalent.length }
    }
    mapping.push({ from: c, to: nc })
    replayed.push(nc)
    replayReport.push({ commit: c, status: 'applied', to: nc })
    parent = nc
  }
  if (parent === tip || commits.length === 0) {
    // 锚把重放集切光（anchorApplied）时不 fast-forward：把 tip 移到 onto 会使 squash 载体锚失祖（D-026@v1 ④），落 noop 不改 ref
    if (commits.length === 0 && parent !== tip && !anchorApplied) {
      // 集成分支无独有提交（或独有提交全部为空映射）：tip 直接快进到 onto（仍是线性，无 merge commit）
      const ur = runGitRaw(repoRoot, ['update-ref', `refs/heads/${branch}`, parent, tip])
      if (ur.status !== 0) return { ok: false, code: 'integration_branch_cas_failed', message: ur.stderr.trim(), tip, skippedEquivalent, replayReport }
      return { ok: true, newTip: parent, oldTip: tip, mapping, replayed, skipped, skippedEquivalent, replayReport, fastForward: true }
    }
    return { ok: true, newTip: tip, oldTip: tip, mapping, replayed, skipped, skippedEquivalent, replayReport, noop: true }
  }
  const ur = runGitRaw(repoRoot, ['update-ref', `refs/heads/${branch}`, parent, tip])
  if (ur.status !== 0) return { ok: false, code: 'integration_branch_cas_failed', message: `update-ref CAS 失败（集成分支已被并发推进）：${ur.stderr.trim()}`, newTip: parent, oldTip: tip, skippedEquivalent, replayReport }
  return { ok: true, newTip: parent, oldTip: tip, mapping, replayed, skipped, skippedEquivalent, replayReport }
}

/**
 * 合入提交 S 是否「内容承载」targetTip（r6 审查返修 P1-1：禁止直信 mergeHistory.targetTip）：
 * `tree(S) == tree(targetTip)`（tip 快进形态），或 `git merge-tree --write-tree S^ targetTip` 结果树 == tree(S) 且无冲突
 * （合入时 main 已推进的三方合并树形态）。S 无父且树不等 → false。squashMergeAnchor 逐提交判定复用本 helper（单一语义源）。
 * `pre`：调用方已解析的 sTree / sParent（null=已解析且无父；undefined=未解析）。
 */
function mergeCommitCarriesTarget(repoRoot, mergeCommit, targetTip, pre = {}) {
  if (!targetTip) return false
  const sT = pre.sTree !== undefined && pre.sTree !== null ? pre.sTree : gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${mergeCommit}^{tree}`])
  if (!sT) return false
  if (gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${targetTip}^{tree}`]) === sT) return true
  const sParent = pre.sParent !== undefined ? pre.sParent : gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${mergeCommit}^`])
  if (!sParent) return false
  const mt = runGitRaw(repoRoot, ['merge-tree', '--write-tree', sParent, targetTip])
  const tree = mt.stdout.split(/\r?\n/)[0].trim()
  return mt.status === 0 && Boolean(tree) && tree === sT && parseMergeTreeConflicts(mt.stdout).length === 0
}

/**
 * squash 合入锚定位（r5 D-024@v1 ④ / 审查返修 D-026@v1）：merge-to-main 以单父 commit-tree 合入，集成分支提交 SHA 不进
 * 默认分支历史。以合入提交 S 的树在集成分支第一父链（`^defHead tip`，自 tip 向下）定位「内容已完整合入」的提交：
 * 候选 c 满足 mergeCommitCarriesTarget(S, c)（树相等或三方合并树形态——复现 mergeToMain `merge-tree defHead tip` 的合入语义，
 * 不依赖账本新增字段）。首个命中为 tip 本身 → fullyMerged；否则 → anchor；均不命中 → anchor:null。syncMain 与 mergeToMain 共用（判定不漂移）。
 * @returns {{ sTree: string|null, fullyMerged: boolean, anchor: string|null }}
 */
function squashMergeAnchor({ repoRoot, mergeCommit, defHead, tip, anchorAllowed = null }) {
  const sTree = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${mergeCommit}^{tree}`])
  if (!sTree) return { sTree, fullyMerged: false, anchor: null }
  // r9 审查返修 P0：候选锚须经 anchorAllowed（其之前不得存在无独立合入证据的轮次——撤销提交不得充当合入锚）
  const allowed = (c) => (typeof anchorAllowed === 'function' ? anchorAllowed(c) : true)
  // 树相等快速路径不依赖 S^（复审 P3-N1：lastMerge.commit 为根提交时仍可按内容判定）
  if (gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${tip}^{tree}`]) === sTree && allowed(tip)) return { sTree, fullyMerged: true, anchor: tip }
  const sParent = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${mergeCommit}^`])
  if (!sParent) return { sTree, fullyMerged: false, anchor: null }
  for (const c of gitOut(repoRoot, ['rev-list', '--first-parent', `^${defHead}`, tip]).split(/\r?\n/).filter(Boolean)) {
    if (mergeCommitCarriesTarget(repoRoot, mergeCommit, c, { sTree, sParent }) && allowed(c)) return { sTree, fullyMerged: c === tip, anchor: c }
  }
  return { sTree, fullyMerged: false, anchor: null }
}

// ── 交付处置唯一权威判定源（r6 2026-12-19 / D-027@v1）────────────────────────────────────
// 历史合入事实（lastMerge「曾合入」）≠ 当前交付完整合入。所有「当前交付是否已处置」的消费者
// （drop / merge-to-main / sync-main / revert-child / status 快照 / 归档硬门 / change-delete）只消费本判定，
// 禁止各自读 lastMerge.status 推断。

/** 展开 integrated[] 条目及其 priorRounds[] 为逐轮次列表（新→旧；commit:null 为空交付；replayEmpty=sync-main 空映射产物）。 */
function* iterDeliveryRounds(integrated) {
  for (const int of Array.isArray(integrated) ? integrated : []) {
    if (!int || typeof int !== 'object') continue
    yield { childId: int.childId ?? null, deliveryRoundId: int.deliveryRoundId ?? null, commit: int.commit ?? null, empty: int.empty === true || int.commit == null, replayEmpty: int.replayEmpty === true, prior: false }
    for (const p of Array.isArray(int.priorRounds) ? int.priorRounds : []) {
      if (!p || typeof p !== 'object') continue
      yield { childId: int.childId ?? null, deliveryRoundId: p.deliveryRoundId ?? null, commit: p.commit ?? null, empty: p.empty === true || p.commit == null, replayEmpty: p.replayEmpty === true, prior: true }
    }
  }
}

/**
 * squash 锚候选合法性回调（r9 独立对抗审查返修 P0）：锚之前（更旧）的轮次若无独立合入证据——非默认分支祖先 ∧ 无有效历史
 * targetTip 承载——则该候选不得作锚。人工在集成分支上 revert 载体使树回到上次合入树时，撤销提交（树 == S 树且在链顶）会被
 * squashMergeAnchor 误认为合入锚：其下轮次按位置判 merged、unmanaged 清零 → already_merged 零警告 + 归档放行，被撤销轮次的交付
 * 静默丢失（审查探针实证）。拒绝该候选后轮次回 pending、撤销提交列 unmanaged；assess 与 syncMain（mergedThrough）同源消费。
 */
function makeSquashAnchorAllowed({ repoRoot, integrated, chainIdx, defHead, validHistory, onReject = null }) {
  return (candidate) => {
    const cIdx = chainIdx.get(candidate)
    if (cIdx === undefined) return true
    for (const r of iterDeliveryRounds(integrated)) {
      if (r.empty || r.replayEmpty) continue
      const rIdx = chainIdx.get(r.commit)
      if (rIdx === undefined || rIdx <= cIdx) continue
      if (isAncestor(repoRoot, r.commit, defHead)) continue
      if (validHistory.some((h) => h && h.targetTip && isAncestor(repoRoot, r.commit, h.targetTip))) continue
      if (onReject) onReject(r, candidate)
      return false
    }
    return true
  }
}

/** 当前 pending 轮次集合（r6 审查返修 P1-2：连同 unmanaged 提交）的规范化键（waiver 审批绑定：排序 `childId@round#commit` + `#unmanaged:<commits>` 的 sha256）。 */
export function pendingKeyOf(pendingRounds, unmanaged = []) {
  const norm = (Array.isArray(pendingRounds) ? pendingRounds : [])
    .map((r) => r ? `${r.childId ?? ''}@${r.deliveryRoundId ?? ''}#${r.commit ?? ''}` : null)
    .filter((s) => typeof s === 'string').sort()
  const unm = (Array.isArray(unmanaged) ? unmanaged : []).filter(Boolean).sort()
  return createHash('sha256').update(norm.join('\n') + (unm.length ? `\n#unmanaged:${unm.join(',')}` : '')).digest('hex')
}

/**
 * 单仓交付处置判定：以集成分支第一父链（`^defHead tip`，自 tip 向下）为坐标，squash 合入锚
 * （`lastMerge.status==='merged'` ∧ commit 为 defHead 祖先 ∧ squashMergeAnchor 内容定位）之前的轮次 = 已合入；
 * 逐轮次 disposition ∈ {merged, pending, empty, unknown}，unmanaged = 锚之后不属于任何轮次/处置动作的提交。
 * state ∈ {none, fully_merged, pending, waived, unknown}；unknown 一律 fail-closed（消费者拒绝）。
 * 只读：不写 ref/账本。
 * @param {{ repoRoot: string, rec: object, specBase?: string|null }} p  specBase 用于解析 waiver 审批文件（相对 specBase）
 */
export function assessBranchDelivery({ repoRoot, rec, specBase = null }) {
  const integrated = Array.isArray(rec?.integrated) ? rec.integrated : []
  const out = {
    repo: rec?.repo ?? null, branch: rec?.name ?? null, branchExists: false, tip: null,
    defBranch: null, defHead: null, lastMergeStatus: rec?.lastMerge?.status ?? null,
    anchor: null, anchorMergeCommit: null,
    rounds: [], pending: [], unknown: [], unmanaged: [],
    boundChildren: (Array.isArray(rec?.baseBindings) ? rec.baseBindings : []).map((b) => b && typeof b.childId === 'string' ? b.childId : null).filter(Boolean),
    state: 'unknown', reasons: [], waiver: rec?.deliveryWaiver && isPlainObject(rec.deliveryWaiver) ? rec.deliveryWaiver : null, waiverInvalid: null,
  }
  if (!rec || typeof rec !== 'object' || !rec.name) { out.reasons.push('record_missing'); return out }
  const pushRound = (r, disposition, basis) => {
    const item = { childId: r.childId, deliveryRoundId: r.deliveryRoundId, commit: r.commit, prior: r.prior, disposition, basis }
    out.rounds.push(item)
    if (disposition === 'pending') out.pending.push(item)
    if (disposition === 'unknown') out.unknown.push(item)
  }
  const defBranch = repoRoot && existsSync(repoRoot) ? resolveDefaultBranch(repoRoot) : null
  const defHead = defBranch ? gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${defBranch}`]) : ''
  out.defBranch = defBranch
  if (!defHead) {
    for (const r of iterDeliveryRounds(integrated)) pushRound(r, r.empty ? 'empty' : 'unknown', 'def_head_unresolved')
    out.reasons.push('def_head_unresolved')
    out.state = 'unknown'
    return out
  }
  out.defHead = defHead
  const tip = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${rec.name}`])
  if (!tip) {
    out.reasons.push('branch_missing')
    for (const r of iterDeliveryRounds(integrated)) pushRound(r, r.empty ? 'empty' : 'unknown', 'branch_missing')
    if (out.unknown.length) { out.reasons.push('branch_missing_with_records'); out.state = 'unknown' } else out.state = out.rounds.length ? 'fully_merged' : 'none'
    return out
  }
  out.branchExists = true
  out.tip = tip
  const chain = gitOut(repoRoot, ['rev-list', '--first-parent', `^${defHead}`, tip]).split(/\r?\n/).filter(Boolean)
  const chainIdx = new Map(chain.map((c, i) => [c, i]))
  const lm = rec.lastMerge
  const validHistory = effectiveMergeHistory(repoRoot, rec, defHead)
  const hist = validHistory.length ? validHistory[validHistory.length - 1] : null
  if (lm && lm.status === 'reverted') out.reasons.push('merge_reverted')
  out.lastSuccessfulMerge = hist && hist.commit ? hist.commit : null
  let mergedThroughTip = null
  if (hist && hist.commit) {
    // 最新一次合入时刻的集成分支 tip（D-029 账本事实）：其祖先链上的轮次在合入时已全部进入 S 树——即使 sync-main 的
    // squash 锚跳过使载体提交不在当前第一父链，仍可判定「已合入」。存量账本无 targetTip → 回退链位置锚（squashMergeAnchor）。
    if (typeof hist.targetTip === 'string' && hist.targetTip && gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${hist.targetTip}^{commit}`])) {
      mergedThroughTip = hist.targetTip
      if (chainIdx.has(hist.targetTip)) { out.anchor = hist.targetTip; out.anchorMergeCommit = hist.commit }
    }
    if (!out.anchor) {
      const a = squashMergeAnchor({
        repoRoot, mergeCommit: hist.commit, defHead, tip,
        // r9 审查返修 P0：回退路径的候选锚之前不得存在无独立合入证据的轮次（人工 revert 载体不得充当锚）
        anchorAllowed: makeSquashAnchorAllowed({ repoRoot, integrated, chainIdx, defHead, validHistory, onReject: (r) => { const w = `squash_anchor_rejected:${r.childId}@${r.deliveryRoundId}`; if (!out.reasons.includes(w)) out.reasons.push(w) } }),
      })
      if (a.anchor && chainIdx.has(a.anchor)) { out.anchor = a.anchor; out.anchorMergeCommit = hist.commit }
    }
  } else if (lm && lm.status === 'merged' && lm.commit) {
    // 默认分支历史被改写（合入提交不再是 HEAD 祖先）：不猜内容等价，无锚 → 非 ancestor 轮次一律 pending
    out.reasons.push('last_merge_not_ancestor')
  }
  out.mergedThroughTip = mergedThroughTip
  out.mergeHistoryCount = validHistory.length
  const anchorIdx = out.anchor ? chainIdx.get(out.anchor) : -1
  for (const r of iterDeliveryRounds(integrated)) {
    if (r.empty) { pushRound(r, 'empty', 'empty'); continue }
    if (isAncestor(repoRoot, r.commit, defHead)) { pushRound(r, 'merged', 'ancestor'); continue }
    // 任一有效历史合入的 targetTip 祖先 → 该轮次在合入时已在集成分支上，内容已进入那次 squash 提交
    const histHit = validHistory.find((h) => h.targetTip && isAncestor(repoRoot, r.commit, h.targetTip))
    if (histHit) { pushRound(r, 'merged', histHit === hist ? 'merge_target_tip' : 'merge_history_tip'); continue }
    const idx = chainIdx.get(r.commit)
    if (idx === undefined) {
      const readable = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${r.commit}^{tree}`])
      // r9 独立对抗审查返修 P1：replayEmpty（sync-main 空映射——重放时刻内容已在默认分支；apply 侧同按非真实载体处理）→ merged；
      // 对象不可读仍 unknown（fail-closed）。曾判 commit_not_in_chain 使联验签发/合入/drop(--force)/归档全拦且无出路
      if (r.replayEmpty && readable) { pushRound(r, 'merged', 'replay_empty'); continue }
      pushRound(r, 'unknown', readable ? 'commit_not_in_chain' : 'commit_unreadable')
      continue
    }
    if (out.anchor && idx >= anchorIdx) pushRound(r, 'merged', 'squash_anchor')
    else pushRound(r, 'pending', out.anchor ? 'after_anchor' : 'no_anchor')
  }
  // unmanaged：锚之后第一父链上不属于任何轮次提交、也不属于 revertedChild 处置动作（from 被回退轮次 / to 反向提交）的提交
  const excluded = new Set(out.rounds.map((r) => r.commit).filter(Boolean))
  for (const t of Array.isArray(rec.revertedChild) ? rec.revertedChild : []) {
    if (!t || typeof t !== 'object') continue
    // r6 审查返修 P3-①：tombstone 的反向提交 to 必须是当前 tip 祖先（真实反向提交）才排除——伪造 to/from 不得消除 unmanaged
    if (!t.to || !isAncestor(repoRoot, t.to, tip)) continue
    excluded.add(t.to)
    if (t.from) excluded.add(t.from)
    for (const p of Array.isArray(t.priorRounds) ? t.priorRounds : []) if (p && p.commit) excluded.add(p.commit)
  }
  out.unmanaged = (out.anchor ? chain.slice(0, anchorIdx) : chain).filter((c) => !excluded.has(c))
  if (out.unmanaged.length) out.reasons.push('unmanaged_commits')
  if (out.unknown.length) out.state = 'unknown'
  else if (out.pending.length || out.unmanaged.length) out.state = 'pending'
  else if (out.rounds.length) out.state = 'fully_merged'
  else out.state = 'none'
  // 正式放弃审批（D-028@v1）：审批文件在场 ∧ sha256 一致 ∧ 与当前 pending 集合（含 unmanaged，审查返修 P1-2）绑定 → waived；
  // 审批只覆盖声明的轮次——存在来源不明提交（unmanaged）时不进 waived（fail-closed）；任一不符 → 仍 pending 并记原因
  if (out.state === 'pending' && out.waiver) {
    const w = out.waiver
    const invalid = (why) => { out.waiverInvalid = why; out.reasons.push(`waiver_invalid:${why}`) }
    if (out.unmanaged.length) invalid('unmanaged_present')
    else if (!specBase) invalid('specBase_missing')
    else if (typeof w.approvalRef !== 'string' || !w.approvalRef) invalid('approval_ref_missing')
    else {
      const ap = isAbsolute(w.approvalRef) ? w.approvalRef : join(specBase, w.approvalRef)
      if (!existsSync(ap)) invalid('approval_missing')
      else if (sha256File(ap) !== w.approvalSha256) invalid('approval_sha_mismatch')
      else if (pendingKeyOf(out.pending, out.unmanaged) !== w.pendingKey) invalid('pending_key_mismatch')
      else out.state = 'waived'
    }
  }
  return out
}

/**
 * 父包逐仓交付处置聚合（D-027@v1 ②）：`master-branch.json` 缺失 → `{ok:true, skipped:'no_integration_ledger'}`
 * （历史 MASTER / 普通变更零约束）；存在 → 逐 branches[] 评估，任一仓 ∉ {none, fully_merged, waived} → ok:false 并列 blockers。
 * 只读；repoRoots 缺省按 local.yaml 同步解析（与 syncMain/mergeToMain/dropBranch 同口径）。
 * @returns {{ ok: boolean, skipped?: string, repos: Array<object>, blockers: Array<object> }}
 */
export function assessParentDeliveries({ specBase, parentId = null, parentDir = null, repoRoots = null, cwd = null }) {
  const dir = parentDir || join(specBase, 'changes', parentId)
  if (!existsSync(masterBranchPath(dir))) return { ok: true, skipped: 'no_integration_ledger', repos: [], blockers: [] }
  let mb
  try { mb = loadMasterBranch(dir, parentId) } catch (e) {
    return { ok: false, repos: [], blockers: [{ repo: null, state: 'unknown', reasons: [e && e.code ? e.code : 'master_branch_corrupted'] }] }
  }
  const roots = repoRoots || repoRootsForOpsSync({ cwd: cwd || dirname(specBase), specBase })
  const repos = []
  const blockers = []
  for (const rec of Array.isArray(mb.branches) ? mb.branches : []) {
    if (!rec || typeof rec !== 'object') { blockers.push({ repo: null, state: 'unknown', reasons: ['record_invalid'] }); continue }
    const rr = roots[rec.repo]
    let a
    if (!rr || !existsSync(rr)) {
      a = { repo: rec.repo, branch: rec.name ?? null, state: 'unknown', reasons: ['repo_unavailable'], rounds: [], pending: [], unknown: [], unmanaged: [] }
      repos.push(a)
    } else {
      a = assessBranchDelivery({ repoRoot: rr, rec, specBase })
      repos.push(a)
    }
    if (!['none', 'fully_merged', 'waived'].includes(a.state)) {
      blockers.push({ repo: a.repo, state: a.state, reasons: a.reasons, pending: a.pending.map((r) => `${r.childId}@${r.deliveryRoundId}`), unknown: a.unknown.map((r) => `${r.childId}@${r.deliveryRoundId}:${r.basis}`), unmanagedCount: a.unmanaged.length, waiverInvalid: a.waiverInvalid ?? null })
    }
  }
  return { ok: blockers.length === 0, repos, blockers }
}

/**
 * 有效历史合入事实（r6 D-027/D-029）：mergeHistory[] 逐次记录成功合入（append-only）；lastMerge 仍是「最近一次尝试结果」
 * （失败会覆盖为 failed，不得抹掉历史事实）。lastMerge.status==='reverted' → 该次合入（lm.reverted）已被 revert-merge
 * 反向撤销，排除；其余仍有效。默认分支历史被改写（合入提交非 HEAD 祖先）→ 该条无效。兼容无 mergeHistory 的存量：
 * 回退 lastSuccessfulMerge / lastMerge=merged 单条。只读。
 */
function effectiveMergeHistory(repoRoot, rec, defHead) {
  const lm = rec?.lastMerge
  const revertedCommit = lm && lm.status === 'reverted' ? lm.reverted : null
  // r6 审查返修 P1-1/P2-1：每条历史须「合入提交是默认分支祖先 ∧ 内容承载 targetTip（树相等/三方合并树）∧ 未被 revert-merge 持久撤销」
  const valid = (Array.isArray(rec?.mergeHistory) ? rec.mergeHistory : [])
    .filter((h) => h && typeof h.commit === 'string' && typeof h.targetTip === 'string' && !h.revertedAt && h.commit !== revertedCommit && isAncestor(repoRoot, h.commit, defHead) && mergeCommitCarriesTarget(repoRoot, h.commit, h.targetTip))
  if (valid.length) return valid
  // 存量单条（无 mergeHistory）：lastSuccessfulMerge 或 lastMerge=merged；有 targetTip 时同样须内容承载，无 targetTip 时由调用方走链位置锚（squashMergeAnchor）回退
  const single = rec?.lastSuccessfulMerge && isPlainObject(rec.lastSuccessfulMerge) && !rec.lastSuccessfulMerge.revertedAt ? rec.lastSuccessfulMerge : (lm && lm.status === 'merged' && isPlainObject(lm) ? lm : null)
  if (single && single.commit && single.commit !== revertedCommit && lm && lm.status !== 'reverted' && isAncestor(repoRoot, single.commit, defHead)) {
    if (typeof single.targetTip !== 'string' || !single.targetTip || mergeCommitCarriesTarget(repoRoot, single.commit, single.targetTip)) return [single]
  }
  return []
}

/**
 * 当前轮次交付证据核验（r8 D-032@v1 / FR-17；纯读无 git）：`master.json active.children` 中 roundState=delivered 的每个子包
 * （必需与可选同等——已签发交付就须有集成事实；pending/invalidated/cancelled 跳过），其 ownership 当前 `deliveryRoundId`
 * 须在各归属仓（`master-repos.json childRepos[childId]`）的 `branches[repo].integrated[]` 有**当前条目**
 * （`childId ∧ deliveryRoundId` 精确匹配——`priorRounds[]`/`lastMerge.rounds[]`/`mergeHistory[].rounds[]` 一律不算当前轮次）。
 * 边界：bootstrapDirect 自举子包不经集成分支——以集成分支记录 `baseBindings` 含该子包为证据（缺失 `round_delivery_bootstrap_unbound`）；
 * childRepos 不可解析 → `round_delivery_repo_unresolved`（fail-closed——有集成分支账本即有集成事实，归属必须可解析）；
 * 合法空交付 `empty:true` 与同内容复用 `reusedContent:true` 当前条目计入；无 `master-branch.json` → skipped（无集成交付事实零约束）。
 * 消费：verifyJointForMerge ⑧（合入门：⑦ joint↔ownership + ⑧ ownership↔integrated 链路闭合）/ verifyJointBeforeArchive /
 * verifyDeliveriesDisposed（不依赖 joint）/ mergeToMain 幂等分支前 / acceptJoint 签发前预检（r9）。只读。
 * r9 D-035@v1 / FR-18 ②：交付提交有效性——归属仓可解析（repoRoots 或 cwd）时对当前条目消费 `assessBranchDelivery`
 * 的 disposition（统一判定源，不另算祖先：squash 合入锚 / sync-main 重映射 / 历史已合入载体 / empty / reusedContent 全由 r6 既有逻辑兼容）：
 * `unknown` → `round_delivery_commit_unknown:<childId>@<round>:<repo>:<basis>`（脱链 commit_not_in_chain / 不可读 commit_unreadable /
 * 分支缺失 branch_missing / 默认分支 HEAD 不可解析 def_head_unresolved / 仓不可达 repo_unavailable）；`merged`/`pending`/`empty` 放行。
 * 无 roots 的纯读调用跳过 git 核验并在 entries 标 `dispositionChecked:false`（不静默——mergeToMain / disposed / drop 传 roots 强制）。
 * 2027-01-02-crossrepo-merge-integrated-gate：跨仓直达交付子包（`childRepos[childId]` 首个非 main 归属仓，与 master-status
 * `resolveChildSpecBase` 同口径）内容直落子仓默认分支、从未经集成分支 apply → `integrated[]` 恒空。该仓无当前条目时改核
 * 「子仓直达交付证据」（`assessCrossRepoChildDelivery`，判据与 inspectChild 跨仓 delivered 同源）：子仓根经 roots 或
 * specBase/local.yaml `repos:` 注册表解析；子仓真实 specBase（`<子仓根>/.sillyspec`）可用且证据齐备 → 放行（entries 记
 * `crossRepo:true` / `lane` / `evidence`）；证据不完整 → `round_delivery_crossrepo_evidence_missing:<childId>@<round>:<repo>:<basis>`
 * （basis：dir_missing / not_archived / close_patch_missing / substeps_incomplete / manifest_mismatch / execute_incomplete /
 * qa_missing / qa_not_pass / lane_undecided）；子仓 specBase 不可用（仓未注册/路径缺失/无 .sillyspec）→ 落回既有
 * `round_delivery_missing`；integrated 当前条目命中时走既有逐条核验零变化；非 main 归属仓（rk==='main'）缺条目判定原样。
 * @returns {{ ok: boolean, skipped?: string, reasons: string[], entries: Array<object> }}
 */
export function verifyCurrentRoundIntegrated({ specBase, parentId, parentDir = null, repoRoots = null, cwd = null } = {}) {
  const pDir = parentDir || join(specBase, 'changes', parentId)
  if (!existsSync(masterBranchPath(pDir))) return { ok: true, skipped: 'no_integration_ledger', reasons: [], entries: [] }
  let mb
  // r8 复审 N3：账本损坏 → fail-closed 返回（曾抛 master_branch_corrupted；drop/merge 虽各自捕获，但判定源 API 形态须一致）
  try { mb = loadMasterBranch(pDir, parentId) } catch (e) { return { ok: false, reasons: ['round_delivery_ledger_unreadable'], entries: [] } }
  // 空账本（branches[] 为空——collectAndAcceptJoint 的 lastJoint 写入会创建此形态）= 无集成交付事实，同 r6「空账本零约束」；
  // 有分支记录才要求 childRepos 归属可解析（历史账本缺 master-repos.json 须补登记——design r8 显式行为变化）
  if (!(Array.isArray(mb.branches) && mb.branches.length)) return { ok: true, skipped: 'no_integration_ledger', reasons: [], entries: [] }
  const reposFile = readMasterReposFile(pDir)
  const childRepos = reposFile.valid && isPlainObject(reposFile.data.childRepos) ? reposFile.data.childRepos : null
  const bootstrapDirect = reposFile.valid && Array.isArray(reposFile.data.bootstrapDirect) ? reposFile.data.bootstrapDirect : []
  let children = []
  // r8 审查返修 P2-B：父清单不可确立时 fail-closed（master.json 损坏/缺失/parentId 非法 → 空集曾使 drop/change-delete 判定源静默放行）
  if (!parentId || typeof parentId !== 'string') return { ok: false, reasons: ['round_delivery_parent_unresolved:parent_id_missing'], entries: [] }
  try {
    const m = readMaster({ specBase, parentId, allowArchivedParent: true })
    if (!m || !isPlainObject(m.active) || !Array.isArray(m.active.children)) return { ok: false, reasons: ['round_delivery_parent_unresolved:manifest_unreadable'], entries: [] }
    // r8 复审 N1：清单可读但被篡改（children 移出/翻转 required 而 digest 未重算）→ 子包集合缩水使 drop 放行——
    // 复用 r7 P2-A 的 digest 根锚（合入门 ①-ter 已消费，CRI 此前未消费）
    let recomputed = null
    try { recomputed = computeManifestDigest(m.active) } catch { recomputed = null }
    if (recomputed !== m.active.digest) return { ok: false, reasons: ['round_delivery_parent_unresolved:manifest_tampered'], entries: [] }
    children = m.active.children
  } catch (e) { return { ok: false, reasons: [`round_delivery_parent_unresolved:${(e && e.code) || 'manifest_unreadable'}`], entries: [] } }
  // ownership 直读（与 inspectChild 的 baseDir 口径一致：活动优先/归档回退）——不经 master-relations 指纹缓存：签发后同毫秒内缓存可能返回旧轮次，
  // 「当前轮次」判定不可依赖缓存（r7 登记的同毫秒边界在 r8 测试中实证命中）
  const reasons = []
  const entries = []
  // r9 D-035@v1：交付提交有效性核验的仓根（显式 repoRoots 或按 cwd 同步解析——与 assessParentDeliveries 同口径）；逐分支记录 assess 一次
  const roots = repoRoots || (cwd ? repoRootsForOpsSync({ cwd, specBase }) : null)
  // 2027-01-02-crossrepo-merge-integrated-gate：跨仓直达交付核验的子仓根解析——roots 优先，缺省回落 specBase/local.yaml
  // repos: 注册表（非 main 仓键解析不依赖 cwd，纯读调用同样可核；未注册/路径缺失 → 落回既有 round_delivery_missing fail-closed）
  let localRepoRoots
  const crossRepoRootOf = (rk) => {
    if (roots && typeof roots[rk] === 'string' && roots[rk]) return roots[rk]
    if (rk === 'main') return null
    if (localRepoRoots === undefined) {
      localRepoRoots = null
      try {
        const reg = parseRepoRegistry(readFileSync(join(specBase, 'local.yaml'), 'utf8'))
        if (reg && typeof reg.forEach === 'function') {
          const m = {}
          for (const [key, p] of reg.entries()) {
            if (!key || typeof p !== 'string' || !p) continue
            m[key] = isAbsolute(p) ? resolve(p) : resolve(dirname(specBase), p)
          }
          localRepoRoots = m
        }
      } catch { localRepoRoots = null }
    }
    return localRepoRoots ? (localRepoRoots[rk] || null) : null
  }
  const isDirPath = (p) => { try { return statSync(p).isDirectory() } catch { return false } }
  const assessByRepo = new Map()
  const assessOf = (rk, rec) => {
    if (!assessByRepo.has(rk)) {
      const rr = roots?.[rk]
      assessByRepo.set(rk, rr && existsSync(rr) ? assessBranchDelivery({ repoRoot: rr, rec, specBase }) : null)
    }
    return assessByRepo.get(rk)
  }
  for (const c of Array.isArray(children) ? children : []) {
    if (!c || typeof c.id !== 'string' || typeof c.dir !== 'string') continue
    // r8 审查返修 P2-B：ownership 损坏/不可读、活动与归档并存（歧义）→ fail-closed（曾静默跳过 → delivered 子包集合缩水）
    const activeOwn = join(specBase, 'changes', c.dir, 'master-ownership.json')
    const archivedOwn = join(specBase, 'changes', 'archive', c.dir, 'master-ownership.json')
    if (existsSync(activeOwn) && existsSync(archivedOwn)) { reasons.push(`round_delivery_ownership_ambiguous:${c.id}`); entries.push({ childId: c.id, repos: [], found: false, ambiguous: true }); continue }
    const ownPath = [activeOwn, archivedOwn].find((pp) => existsSync(pp))
    const ownEv = ownPath ? readOwnershipEvidence(ownPath) : { state: 'missing', record: null }
    if (ownEv.state !== 'ok' && ownEv.state !== 'missing') { reasons.push(`round_delivery_ownership_unreadable:${c.id}`); entries.push({ childId: c.id, repos: [], found: false, unreadable: true }); continue }
    const own = ownEv.state === 'ok' ? ownEv.record : null
    if (!own || own.roundState !== 'delivered' || typeof own.deliveryRoundId !== 'string' || !own.deliveryRoundId) continue
    if (bootstrapDirect.includes(c.id)) {
      // r8 审查返修 P2-A：自举证据须绑定**当前**轮次——真实绑定（branch create --rebind 写入）携带 deliveryRoundId；
      // 换轮后旧绑定即失效（轮次无关的静态在场判定曾让 r2 未直合 main 的自举子包合入/归档放行）
      // r9 D-036@v1 / FR-18 ③：逐归属仓核验——曾 flatMap 汇总所有仓 baseBindings 匹配，绑定放在非归属仓记录上也放行
      // （独立复现 r9-repro P1：子包归属 other、绑定在 main 仓记录 → other 仓 unmanaged 推进 main）。
      // r10 D-040@v1 / FR-19 ①：统一生产契约——绑定结构由生产写者决定：`{ childId, deliveryRoundId, evidence: { commit: M, by, source, … } }`
      // （master-cli evaluateBindingEvidence manifest+content / change-patch-head / attest 三路径）；r10 D-040@v2：热修 bc8f595c 起写者另写
      // `binding.base`=绑定时刻默认分支 HEAD（信息字段，CRI 不消费——仓库基线只取分支记录 rec.base）；r9 曾只读 `binding.base`
      // 对真实平台 MASTER 恒 base_unresolvable 误拒（独立复现 logs/r10-repro-platform.log）。核验链逐归属仓：
      // ① childRepos 解析（repo_unresolved）② 分支记录在场（branch_missing）③ 绑定当前轮次在场（unbound/stale）
      // ④ 交付证据提交 M=binding.evidence.commit：存在（evidence_missing）/ 可解析（evidence_unresolvable）/ 为归属仓默认分支 HEAD 祖先
      //    （evidence_stale:not_in_default_branch）——不要求 M 早于仓库 base（真实 T1/T2 交付晚于 base）
      // ⑤ 仓库基线取分支记录 `rec.base`（非绑定）且为集成分支 tip 祖先（base_stale——分支重建/改写使 base 脱链；与 master-cli
      //    integration_base_orphaned 同口径）
      // ⑥ 文件面存活性（写者三路径均依赖 apply-manifest/change-patch 产生候选，故 bootstrap 子包必有文件面）：roundBound 失配
      //    → stale:evidence_round_unbound；evaluateLiveness（共享模块同源）HEAD/M/base 三点 delivery_deleted/reverted/delete_undone/
      //    empty_face 或文件面缺失/损坏 → evidence_dead:<reason>（fail-closed：写者曾以文件面产生绑定，核验时消失即失效）。
      // 无 roots 的纯读调用跳过 ④⑤⑥ 并在 entries.perRepo[].evidenceVerified=false（不静默——合入门/归档门/disposed/drop 传 cwd/roots 强制）。
      const repoKeysB = childRepos && Array.isArray(childRepos[c.id]) ? childRepos[c.id].filter((k) => typeof k === 'string' && k) : null
      if (!repoKeysB || repoKeysB.length === 0) { reasons.push(`round_delivery_repo_unresolved:${c.id}`); entries.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId, repos: [], bootstrap: true, found: false }); continue }
      const perRepo = []
      let allFound = true
      for (const rk of repoKeysB) {
        const recB = (mb.branches || []).find((b) => b && b.repo === rk)
        if (!recB) { reasons.push(`round_delivery_branch_missing:${c.id}@${rk}`); perRepo.push({ repo: rk, code: 'branch_missing' }); allFound = false; continue }
        const bindings = Array.isArray(recB.baseBindings) ? recB.baseBindings.filter((x) => x && x.childId === c.id) : []
        const boundNow = bindings.find((x) => x.deliveryRoundId === own.deliveryRoundId)
        if (!bindings.length) { reasons.push(`round_delivery_bootstrap_unbound:${c.id}@${rk}`); perRepo.push({ repo: rk, code: 'unbound' }); allFound = false; continue }
        if (!boundNow) { reasons.push(`round_delivery_bootstrap_stale:${c.id}@${rk}`); perRepo.push({ repo: rk, code: 'stale' }); allFound = false; continue }
        const M = boundNow.evidence && typeof boundNow.evidence.commit === 'string' ? boundNow.evidence.commit : null
        if (!roots) { perRepo.push({ repo: rk, code: 'bound', evidenceVerified: false, baseVerified: false, ...(M ? { evidenceCommit: M } : {}) }); continue }
        const rrB = roots[rk]
        const repoOk = Boolean(rrB && existsSync(rrB))
        const defBranchB = repoOk ? resolveDefaultBranch(rrB) : null
        const defHeadB = defBranchB ? gitOut(rrB, ['rev-parse', '--verify', '--quiet', `refs/heads/${defBranchB}`]) : ''
        // ④ 交付证据提交
        if (!M) { reasons.push(`round_delivery_bootstrap_evidence_missing:${c.id}@${rk}`); perRepo.push({ repo: rk, code: 'evidence_missing', evidenceVerified: false }); allFound = false; continue }
        if (!repoOk || !defHeadB) { reasons.push(`round_delivery_bootstrap_evidence_unresolvable:${c.id}@${rk}`); perRepo.push({ repo: rk, code: 'evidence_unresolvable', basis: !repoOk ? 'repo_unavailable' : 'def_head_unresolved', evidenceCommit: M, evidenceVerified: false }); allFound = false; continue }
        const mOk = gitOut(rrB, ['rev-parse', '--verify', '--quiet', `${M}^{commit}`])
        if (!mOk) { reasons.push(`round_delivery_bootstrap_evidence_unresolvable:${c.id}@${rk}`); perRepo.push({ repo: rk, code: 'evidence_unresolvable', basis: 'commit_not_found', evidenceCommit: M, evidenceVerified: false }); allFound = false; continue }
        if (!isAncestor(rrB, M, defHeadB)) { reasons.push(`round_delivery_bootstrap_evidence_stale:${c.id}@${rk}:not_in_default_branch`); perRepo.push({ repo: rk, code: 'evidence_stale', basis: 'not_in_default_branch', evidenceCommit: M, evidenceVerified: false }); allFound = false; continue }
        // ⑤ 仓库基线：分支记录 base 为集成分支 tip 祖先
        const tipB = gitOut(rrB, ['rev-parse', '--verify', '--quiet', `refs/heads/${recB.name}`])
        const baseOk = typeof recB.base === 'string' && recB.base ? gitOut(rrB, ['rev-parse', '--verify', '--quiet', `${recB.base}^{commit}`]) : ''
        const baseVerified = Boolean(tipB && baseOk && isAncestor(rrB, recB.base, tipB))
        if (!baseVerified) {
          const basis = !baseOk ? 'base_unresolvable' : !tipB ? 'branch_missing' : 'base_not_ancestor'
          reasons.push(`round_delivery_bootstrap_base_stale:${c.id}@${rk}`); perRepo.push({ repo: rk, code: 'base_stale', basis, baseVerified: false, evidenceCommit: M, evidenceVerified: true }); allFound = false; continue
        }
        // ⑥ 文件面存活性（与 master-cli evaluateLiveness 同源共享模块）
        const ev = readDeliveryEvidence(specBase, c.dir, rrB)
        if (ev.corrupted || ev.kind === null) { reasons.push(`round_delivery_bootstrap_evidence_dead:${c.id}@${rk}:manifest_missing`); perRepo.push({ repo: rk, code: 'evidence_dead', basis: 'manifest_missing', baseVerified: true, evidenceCommit: M, evidenceVerified: false }); allFound = false; continue }
        if (ev.roundBound !== own.deliveryRoundId) { reasons.push(`round_delivery_bootstrap_stale:${c.id}@${rk}:evidence_round_unbound`); perRepo.push({ repo: rk, code: 'stale', basis: 'evidence_round_unbound', baseVerified: true, evidenceCommit: M, evidenceVerified: false }); allFound = false; continue }
        // r10 审查返修 P1-2（视角 A）：交付证据提交 MUST 承载全部交付文件面——liveness 对「M 无该文件」按演进放行，
        // attest 候选（grep 回退最近提交）可选出 init 等不承载任何交付的旧提交为 evidence.commit（独立复现 r10-repro-attest-init.log）
        const notCarried = ev.files.find((fp) => !ev.deleted.includes(fp) && blobId(rrB, M, fp) === null)
        if (notCarried) { reasons.push(`round_delivery_bootstrap_evidence_dead:${c.id}@${rk}:evidence_not_carried:${notCarried}`); perRepo.push({ repo: rk, code: 'evidence_dead', basis: `evidence_not_carried:${notCarried}`, baseVerified: true, evidenceCommit: M, evidenceVerified: false }); allFound = false; continue }
        const live = evaluateLiveness({ specBase, childDir: c.dir, evidenceCommit: M, repoRoot: rrB, defHead: defHeadB, evidence: ev })
        if (!live.ok) { reasons.push(`round_delivery_bootstrap_evidence_dead:${c.id}@${rk}:${live.reason}`); perRepo.push({ repo: rk, code: 'evidence_dead', basis: live.reason, baseVerified: true, evidenceCommit: M, evidenceVerified: false, liveness: live }); allFound = false; continue }
        perRepo.push({ repo: rk, code: 'bound', baseVerified: true, evidenceVerified: true, evidenceCommit: M, liveness: { ok: true, reason: null, warnings: live.warnings || [] } })
      }
      entries.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId, repos: repoKeysB, bootstrap: true, found: allFound, perRepo })
      continue
    }
    const repoKeys = childRepos && Array.isArray(childRepos[c.id]) ? childRepos[c.id].filter((k) => typeof k === 'string' && k) : null
    if (!repoKeys || repoKeys.length === 0) { reasons.push(`round_delivery_repo_unresolved:${c.id}`); entries.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId, repos: [], found: false }); continue }
    // 2027-01-02-crossrepo-merge-integrated-gate：跨仓直达交付归属仓（首个非 main 仓 key，与 master-status resolveChildSpecBase 同口径）
    const crossRepoKey = repoKeys.find((k) => k !== 'main') || null
    for (const rk of repoKeys) {
      const rec = (mb.branches || []).find((b) => b && b.repo === rk)
      if (!rec) { reasons.push(`round_delivery_branch_missing:${c.id}@${rk}`); entries.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId, repos: [rk], found: false }); continue }
      const hit = (Array.isArray(rec.integrated) ? rec.integrated : []).find((i) => i && i.childId === c.id && i.deliveryRoundId === own.deliveryRoundId)
      if (!hit) {
        // 2027-01-02-crossrepo-merge-integrated-gate：跨仓直达交付（内容直落子仓默认分支，未经集成分支 apply → integrated[] 恒空）——
        // 首个非 main 归属仓缺当前条目时改核子仓直达交付证据（assessCrossRepoChildDelivery，与 inspectChild 跨仓 delivered 同源）：
        // 齐备 → 视为满足集成要求（entries 记 crossRepo/lane/evidence）；证据不完整 → round_delivery_crossrepo_evidence_missing；
        // 子仓 specBase 不可用（仓未注册/路径缺失/无 .sillyspec）→ 不进入跨仓分支，落回既有 round_delivery_missing（fail-closed 原语义）。
        if (crossRepoKey && rk === crossRepoKey) {
          const rr = crossRepoRootOf(rk)
          const childSpecBase = rr ? join(rr, '.sillyspec') : null
          if (childSpecBase && isDirPath(childSpecBase)) {
            const assess = assessCrossRepoChildDelivery({ childSpecBase, childDir: c.dir, roundState: own.roundState, deliveryRoundId: own.deliveryRoundId })
            if (assess.ok) {
              entries.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId, repos: [rk], found: true, crossRepo: true, lane: assess.lane, evidence: assess.evidence })
              continue
            }
            reasons.push(`round_delivery_crossrepo_evidence_missing:${c.id}@${own.deliveryRoundId}:${rk}:${assess.basis}`)
            entries.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId, repos: [rk], found: false, crossRepo: true, lane: assess.lane, basis: assess.basis, evidence: assess.evidence })
            continue
          }
        }
        reasons.push(`round_delivery_missing:${c.id}@${own.deliveryRoundId}:${rk}`)
        entries.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId, repos: [rk], found: false })
        continue
      }
      // r8 审查返修 P3：同内容复用条目账本一致性——commit 须等于 reusedFrom.commit ∧ priorRounds 含对应载体（apply 产物形态）；
      // 手写 reusedContent 指向非载体/无载体链的条目不认（账本写权限级伪造的最低成本交叉核验；git 祖先位置由 assess 承担）
      if (hit.reusedContent === true) {
        const rf = hit.reusedFrom
        const carrierInChain = Array.isArray(hit.priorRounds) && hit.priorRounds.some((p) => p && p.deliveryRoundId === rf?.deliveryRoundId && p.commit === rf?.commit)
        if (!rf || typeof rf.commit !== 'string' || rf.commit !== hit.commit || !carrierInChain) reasons.push(`round_delivery_reuse_inconsistent:${c.id}`)
      }
      // r9 D-035@v1：交付提交有效性——当前条目的 commit 须在归属仓判定源下有明确处置（reusedContent 条目 commit===reusedFrom.commit，
      // 按载体同判）；unknown（脱链/不可读/分支缺失/HEAD 不可解析/仓不可达）不得被联验盖章推进默认分支
      let disp = { disposition: null, dispositionChecked: false }
      if (hit.empty === true || hit.commit == null) disp = { disposition: 'empty', dispositionChecked: true }
      else if (roots) {
        const a = assessOf(rk, rec)
        const rd = a ? a.rounds.find((r) => r && r.childId === c.id && r.deliveryRoundId === own.deliveryRoundId && r.prior === false) : null
        disp = a
          ? (rd ? { disposition: rd.disposition, basis: rd.basis, dispositionChecked: true } : { disposition: 'unknown', basis: 'round_not_assessed', dispositionChecked: true })
          : { disposition: 'unknown', basis: 'repo_unavailable', dispositionChecked: true }
      }
      if (disp.disposition === 'unknown') reasons.push(`round_delivery_commit_unknown:${c.id}@${own.deliveryRoundId}:${rk}:${disp.basis}`)
      entries.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId, repos: [rk], found: true, ...disp })
    }
  }
  const uniq = [...new Set(reasons)]
  return { ok: uniq.length === 0, reasons: uniq, entries }
}

/**
 * 父包归档硬门本体（r6 D-028@v1；r8 D-032@v1 增「当前轮次交付证据」维度）：存在受管集成交付事实的 MASTER（`master-branch.json` 在场）
 * 须「当前交付全部处置 ∧ 每个 delivered 子包当前轮次已在归属仓集成」——逐仓 state ∈ {none, fully_merged, waived} 放行；
 * 否则给出与入口/准入/终写守卫/自愈/旁路 change-delete 同源的原因码：
 * `delivery_pending:<repo>:<childId@round,…>` / `delivery_unknown:<repo>:<reason>` / `delivery_waiver_invalid:<repo>:<reason>` /
 * `delivery_round_unintegrated:round_delivery_*`（r8——不依赖 joint，joint 缺失/损坏时仍拦）。
 * 不按 lastMerge.status 机械判定（空交付仓、bootstrapDirect 仓、已回退仓、多仓各自满足即可）；无账本（历史 MASTER / 普通变更）零约束。只读。
 * @returns {{ ok: boolean, skipped?: string, reasons: string[], blockers?: Array<object> }}
 */
export function verifyDeliveriesDisposed({ specBase, parentId = null, parentDir = null, repoRoots = null, cwd = null }) {
  const agg = assessParentDeliveries({ specBase, parentId, parentDir, repoRoots, cwd })
  if (agg.skipped) return { ok: true, skipped: agg.skipped, reasons: [] }
  const reasons = []
  if (!agg.ok) {
    for (const b of agg.blockers) {
      if (!b) continue
      if (b.state === 'unknown') reasons.push(`delivery_unknown:${b.repo}:${(b.reasons || []).join('+') || 'unknown'}`)
      else if (b.waiverInvalid) reasons.push(`delivery_waiver_invalid:${b.repo}:${b.waiverInvalid}`)
      else reasons.push(`delivery_pending:${b.repo}:${(b.pending || []).join(',') || `unmanaged:${b.unmanagedCount ?? 0}`}`)
    }
  }
  // r8 D-032@v1：当前轮次交付证据——delivered 子包当前轮次须在归属仓 integrated 有当前条目（不依赖 joint；joint 缺失/损坏时仍拦）。
  // r2 已签发未 apply 的形态下 assess 可能判 fully_merged（旧轮次已合入）——本维度是唯一能拦住「联验盖了空章」的处置门
  if (parentId || parentDir) {
    // r9：传 roots——交付提交有效性（disposition）在处置硬门强制核验（assess 已判 unknown 的仓在此同码登记）
    for (const r of verifyCurrentRoundIntegrated({ specBase, parentId, parentDir, repoRoots, cwd: cwd || dirname(specBase) }).reasons) reasons.push(`delivery_round_unintegrated:${r}`)
  }
  if (reasons.length === 0) return { ok: true, reasons: [], blockers: [] }
  return { ok: false, reasons, blockers: agg.blockers }
}

/**
 * `master branch waive-delivery --change <父包> --repo <key> --approval <父包目录内 approvals/*.json> --reason <文本> [--expect-tip <sha>] [--revoke] [--json]`
 * （r6 D-028@v1 ③）：用户明确放弃尚未合入的集成交付——须正式审批文件可追溯并与**当前** pending 集合绑定
 * （approvalRef + sha256 + pendingKey）；评估时三者一致 → 该仓 `waived` 放行归档/drop；新轮次再 pending → pendingKey 失配自动失效。
 * 审批文件须位于父包目录内（随归档留存），JSON：`{ decision:"waive_delivery", project, parentId, repo, approver, pending:[{childId, deliveryRoundId, commit}] }`。
 * `--revoke` 显式删除 waiver。任何校验不符零写。
 * @returns {Promise<{ok:boolean, repo?:string, waiver?:object|null, pending?:string[], approval?:object, code?:string, error?:string, expected?:string, actual?:string}>}
 */
export async function waiveDelivery({ cwd, specBase, parentId, repoKey = null, approvalRef = null, reason = null, expectTip = null, revoke = false }) {
  const out = { ok: true, repo: repoKey || null, waiver: null, pending: [], approval: null }
  if (!repoKey || typeof repoKey !== 'string') return { ...out, ok: false, code: 'repo_scope_required', error: 'waive-delivery 需显式 --repo <key>（逐仓）' }
  try {
    const withMainRepoLock = await MAIN_LOCK_FN()
    await withMainRepoLock(cwd, parentId, 'master-waive-delivery', async () => {
      const fail = (code, error, extra = {}) => { throw codedError(code, error, extra) }
      const parentDir = join(specBase, 'changes', parentId)
      if (!existsSync(masterBranchPath(parentDir))) fail('integration_branch_missing', `父包 ${parentId} 无 master-branch.json（非受管集成交付事实，无需放弃）`)
      const mb = loadMasterBranch(parentDir, parentId)
      const rec = (mb.branches || []).find((b) => b && b.repo === repoKey)
      if (!rec) fail('integration_branch_missing', `master-branch.json 无 repo=${repoKey} 集成分支记录`)
      const roots = repoRootsForOpsSync({ cwd, specBase })
      const rr = roots[repoKey]
      if (!rr || !existsSync(rr)) fail('repo_unavailable', `仓 ${repoKey} 不可达`)
      if (expectTip) {
        const pre = verifyPreconditions({ repoRoot: rr, branch: rec.name, expectTip })
        if (!pre.ok) { const mm = pre.mismatches[0]; fail('precondition_tip_mismatch', `前置条件未满足：tip ${mm.actual ?? '无'} ≠ 预期 ${mm.expected}`, { expected: mm.expected, actual: mm.actual }) }
      }
      if (revoke) {
        if (!rec.deliveryWaiver) fail('waiver_record_missing', `仓 ${repoKey} 无 deliveryWaiver 记录`)
        const removed = rec.deliveryWaiver
        delete rec.deliveryWaiver
        writeMasterBranch(parentDir, mb)
        out.waiver = removed
        return
      }
      const assess = assessBranchDelivery({ repoRoot: rr, rec, specBase })
      if (assess.state === 'unknown') fail('delivery_unknown', `仓 ${repoKey} 交付处置状态无法确定（${assess.reasons.concat(assess.unknown.map((r) => r.basis)).join('、')}）——先修复账本/集成分支再放弃`)
      if (assess.state !== 'pending') fail('waiver_nothing_pending', `仓 ${repoKey} 当前交付状态为 ${assess.state}——无尚未合入的交付可放弃`)
      // 复审 P3-7：来源不明提交不在审批覆盖面内（评估永不 waived）——登记即无效，直接拒绝而非返回 ok:true
      if (assess.unmanaged.length) fail('waiver_unmanaged_present', `仓 ${repoKey} 集成分支存在 ${assess.unmanaged.length} 个不属于任何交付轮次的提交（${assess.unmanaged.map((c) => String(c).slice(0, 8)).join('、')}）——审批只覆盖声明的轮次；请先核实并处置这些提交（归入轮次 / revert-child / 修复账本）`)
      if (!approvalRef || typeof approvalRef !== 'string') fail('waiver_approval_required', '放弃交付须提供正式审批文件：--approval <父包目录内 approvals/*.json>')
      const apAbs = resolve(isAbsolute(approvalRef) ? approvalRef : join(cwd, approvalRef))
      const parentAbs = resolve(parentDir)
      const rel = relative(parentAbs, apAbs)
      const sep = process.platform === 'win32' ? '\\' : '/'
      if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) fail('waiver_approval_outside_parent', `审批文件须位于父包目录内（随归档留存可追溯）：${apAbs}`)
      if (!existsSync(apAbs)) fail('waiver_approval_missing', `审批文件不存在：${apAbs}`)
      const appr = readJsonSafe(apAbs)
      const masterRec = readJsonSafe(join(parentDir, 'master.json'))
      const project = masterRec && typeof masterRec.project === 'string' ? masterRec.project : (masterRec && isPlainObject(masterRec.active) && typeof masterRec.active.project === 'string' ? masterRec.active.project : null)
      const pendingSet = (arr) => (Array.isArray(arr) ? arr : []).map((p) => p && `${p.childId}@${p.deliveryRoundId}#${p.commit ?? ''}`).filter(Boolean).sort()
      const invalid = (why) => fail('waiver_approval_invalid', `审批文件无效：${why}`, { approval: apAbs })
      if (!isPlainObject(appr)) invalid('非 JSON 对象')
      if (appr.decision !== 'waive_delivery') invalid(`decision=${appr.decision ?? '无'}（须 waive_delivery）`)
      if (!project) invalid('父包 master.json project 不可解析，无法绑定审批')
      if (appr.project !== project) invalid(`project=${appr.project ?? '无'} ≠ ${project}`)
      if (appr.parentId !== parentId) invalid(`parentId=${appr.parentId ?? '无'} ≠ ${parentId}`)
      if (appr.repo !== repoKey) invalid(`repo=${appr.repo ?? '无'} ≠ ${repoKey}`)
      if (typeof appr.approver !== 'string' || !appr.approver.trim()) invalid('approver 缺失')
      const cur = assess.pending.map((r) => `${r.childId}@${r.deliveryRoundId}#${r.commit ?? ''}`).sort()
      const declared = pendingSet(appr.pending)
      if (declared.length !== cur.length || declared.some((v, i) => v !== cur[i])) {
        fail('waiver_pending_drift', `审批声明的 pending 集合与当前不符（审批：${declared.join(',') || '空'}；当前：${cur.join(',') || '空'}）——审批须针对当前未合入轮次`, { approval: apAbs })
      }
      rec.deliveryWaiver = {
        approvalRef: relative(specBase, apAbs).split('\\').join('/'),
        approvalSha256: sha256File(apAbs),
        pendingKey: pendingKeyOf(assess.pending, assess.unmanaged),
        reason: reason || appr.reason || null,
        at: new Date().toISOString(),
      }
      writeMasterBranch(parentDir, mb)
      out.waiver = rec.deliveryWaiver
      out.pending = assess.pending.map((r) => `${r.childId}@${r.deliveryRoundId}`)
      out.approval = { path: apAbs, decision: appr.decision, approver: appr.approver, sha256: rec.deliveryWaiver.approvalSha256 }
    })
  } catch (e) {
    return { ...out, ok: false, code: e && e.code ? e.code : 'waive_delivery_failed', error: e && e.message ? e.message : String(e), ...(e && e.expected ? { expected: e.expected, actual: e.actual } : {}) }
  }
  return out
}

/** 判定结果投影（r6）：drop / sync-main / merge-to-main 回执与 status 快照共用同一形态。 */
export function summarizeDelivery(a) {
  if (!a || typeof a !== 'object') return { state: 'unknown', rounds: [], pending: [], unmanagedCount: 0, boundChildren: [], waiver: null, waiverInvalid: 'assessment_missing' }
  return {
    state: a.state,
    rounds: (Array.isArray(a.rounds) ? a.rounds : []).map((r) => ({ childId: r.childId ?? null, deliveryRoundId: r.deliveryRoundId ?? null, disposition: r.disposition })),
    pending: (Array.isArray(a.pending) ? a.pending : []).map((r) => `${r.childId}@${r.deliveryRoundId}`),
    unmanagedCount: Array.isArray(a.unmanaged) ? a.unmanaged.length : 0,
    boundChildren: Array.isArray(a.boundChildren) ? a.boundChildren : [],
    waiver: a.waiver && isPlainObject(a.waiver) ? { approvalRef: a.waiver.approvalRef ?? null, reason: a.waiver.reason ?? null, at: a.waiver.at ?? null } : null,
    ...(a.waiverInvalid ? { waiverInvalid: a.waiverInvalid } : {}),
  }
}

// ── 四元组重验（merge-to-main 前置，父包 D-028@v1 / D-012@v1）──────────────────────────────

/** 读 joint-acceptance.json current 四元组所需字段；缺失 → null（fail-closed 由调用方处理）。 */
export function readJointFourTuple(specBase, parentId) {
  const p = join(specBase, 'changes', parentId, 'joint-acceptance.json')
  if (!existsSync(p)) return { joint: null, current: null, missing: ['joint_acceptance'] }
  const j = readJsonSafe(p)
  const cur = j && isPlainObject(j) ? j.current : null
  if (!cur) return { joint: j, current: null, missing: ['current'] }
  const missing = []
  if (!isPlainObject(cur.mainHeadAtJoint)) missing.push('mainHeadAtJoint')
  if (!isPlainObject(cur.integrationTipAtJoint)) missing.push('integrationTipAtJoint')
  if (!Array.isArray(cur.childDeliveryRounds)) missing.push('childDeliveryRounds')
  if (!Array.isArray(cur.evidenceRefs)) missing.push('evidenceRefs')
  return { joint: j, current: cur, missing }
}

/**
 * 四元组全等比较（git 侧）：mainHeadAtJoint[repo] == 默认分支当前 HEAD；integrationTipAtJoint[repo] == 集成分支当前 tip；
 * childDeliveryRounds == 各子包 master-ownership 当前轮次（r7 D-030@v1：经 findChildOwnershipForParent 同源解析活动/归档归属——
 * 已归档子包轮次一致即放行，活动与归档并存 → dir_duplicated 拒；不复制路径逻辑）。
 * r7 起 evidenceRefs 内容 sha 校验移交 verifyJointForMerge（需 qaAltForChild 归档留档回退，本模块不可静态引用 master-status.js）；
 * mergeToMain 不再以本函数为唯一依据（D-030@v1/D-031@v1：联验有效性由判定源锁内先验）。
 * @returns {{ ok: boolean, code: 'joint_four_tuple_missing'|'merge_four_tuple_mismatch'|null, mismatches: Array<object>, defBranch?: string, defHead?: string, tip?: string }}
 */
export function fourTupleCheck({ specBase, parentId, repoKey = 'main', repoRoot, branchRecord = null }) {
  const { current, missing } = readJointFourTuple(specBase, parentId)
  if (!current || missing.length > 0) {
    return { ok: false, code: 'joint_four_tuple_missing', mismatches: [{ which: 'joint-acceptance.json', reason: `四元组字段缺失：${missing.join('、') || 'current'}` }] }
  }
  const mismatches = []
  const defBranch = resolveDefaultBranch(repoRoot)
  const defHead = defBranch ? gitOut(repoRoot, ['rev-parse', '--verify', `refs/heads/${defBranch}`]) : null
  if (!defHead) mismatches.push({ which: 'defaultBranch', reason: `仓 ${repoKey} 默认分支不可解析` })
  const expMain = current.mainHeadAtJoint[repoKey]
  if (!expMain) mismatches.push({ which: 'mainHeadAtJoint', repo: repoKey, reason: '联验记录缺该仓键' })
  else if (defHead && expMain !== defHead) mismatches.push({ which: 'mainHeadAtJoint', repo: repoKey, expected: expMain, actual: defHead, mergeBaseDrifted: true })
  const tip = branchRecord?.name ? gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branchRecord.name}`]) : null
  const expTip = current.integrationTipAtJoint[repoKey]
  if (!expTip) mismatches.push({ which: 'integrationTipAtJoint', repo: repoKey, reason: '联验记录缺该仓键' })
  else if (!tip) mismatches.push({ which: 'integrationTipAtJoint', repo: repoKey, reason: '集成分支不存在', expected: expTip })
  else if (expTip !== tip) mismatches.push({ which: 'integrationTipAtJoint', repo: repoKey, expected: expTip, actual: tip })
  // 各子包当前轮次：master.json active.children 按 childId 定位 dir，归属经 master-relations 同源扫描（活动 + 归档）判并存/缺失；
  // 轮次取值直读（与 inspectChild/verifyCurrentRoundIntegrated 同口径：活动优先/归档回退）——不经指纹缓存（r8：签发后同毫秒缓存可能返回旧轮次）
  const master = readJsonSafe(join(specBase, 'changes', parentId, 'master.json'))
  const children = Array.isArray(master?.active?.children) ? master.active.children : []
  const owned = findChildOwnershipForParent(specBase, parentId)
  for (const r of current.childDeliveryRounds) {
    if (!r || typeof r.childId !== 'string') { mismatches.push({ which: 'childDeliveryRounds', reason: 'entry_invalid' }); continue }
    const child = children.find((c) => c && c.id === r.childId)
    if (!child?.dir) { mismatches.push({ which: 'childDeliveryRounds', childId: r.childId, reason: 'child_not_in_active' }); continue }
    const hits = owned.filter((o) => o.dir === child.dir)
    if (hits.length > 1) { mismatches.push({ which: 'childDeliveryRounds', childId: r.childId, reason: 'dir_duplicated', expected: r.deliveryRoundId, actual: null }); continue }
    const ownPath = [join(specBase, 'changes', child.dir, 'master-ownership.json'), join(specBase, 'changes', 'archive', child.dir, 'master-ownership.json')].find((pp) => existsSync(pp))
    const ownEv = ownPath ? readOwnershipEvidence(ownPath) : { state: 'missing', record: null }
    const own = ownEv.state === 'ok' ? ownEv.record : null
    const curRound = own?.deliveryRoundId ?? null
    if (curRound !== r.deliveryRoundId || own?.roundState !== 'delivered') {
      mismatches.push({ which: 'childDeliveryRounds', childId: r.childId, expected: r.deliveryRoundId, actual: curRound, roundState: own?.roundState ?? null, ...(hits[0]?.archived ? { archived: true } : {}) })
    }
  }
  return { ok: mismatches.length === 0, code: mismatches.length ? 'merge_four_tuple_mismatch' : null, mismatches, defBranch, defHead, tip }
}

// ── 执行前置条件与默认分支检出保护 helpers（task-07 / D-006@v1 / D-017@v2）──────────────

/** 锁内执行前置条件比较：tip / mainHead / round 三类，返回 which/expected/actual 失配清单。 */
function verifyPreconditions({ repoRoot, branch = null, expectTip = null, expectMainHead = null, defBranch = null, ownership = null, expectRound = null } = {}) {
  const mismatches = []
  if (expectTip !== undefined && expectTip !== null && String(expectTip) !== '') {
    const actual = branch && repoRoot ? gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]) : ''
    if (!actual || actual !== String(expectTip)) mismatches.push({ which: 'tip', expected: String(expectTip), actual: actual || null, ...(branch ? { branch } : {}) })
  }
  if (expectMainHead !== undefined && expectMainHead !== null && String(expectMainHead) !== '') {
    const db = defBranch || (repoRoot ? resolveDefaultBranch(repoRoot) : null)
    const actual = db && repoRoot ? gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${db}`]) : ''
    if (!actual || actual !== String(expectMainHead)) mismatches.push({ which: 'mainHead', expected: String(expectMainHead), actual: actual || null, ...(db ? { defBranch: db } : {}) })
  }
  if (expectRound !== undefined && expectRound !== null && String(expectRound) !== '') {
    const actual = ownership && typeof ownership === 'object' ? (ownership.deliveryRoundId ?? null) : null
    if (String(actual ?? '') !== String(expectRound)) mismatches.push({ which: 'round', expected: String(expectRound), actual })
  }
  return { ok: mismatches.length === 0, mismatches }
}

function listWorktrees(repoRoot) {
  const r = runGitRaw(repoRoot, ['worktree', 'list', '--porcelain'])
  if (r.status !== 0) return { ok: false, error: (r.stderr || '').trim() || 'worktree list 失败', worktrees: [] }
  const worktrees = []
  for (const block of String(r.stdout || '').split(/\r?\n\r?\n/)) {
    if (!block.trim()) continue
    let path = null, head = null, branch = null, detached = false
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('worktree ')) path = line.slice('worktree '.length)
      else if (line.startsWith('HEAD ')) head = line.slice('HEAD '.length).trim()
      else if (line.startsWith('branch ')) branch = line.slice('branch '.length).trim()
      else if (line.trim() === 'detached') detached = true
    }
    if (path) worktrees.push({ path, head, branch, detached })
  }
  return { ok: true, worktrees }
}

function currentSymbolicRef(cwd) {
  const r = runGitRaw(cwd, ['symbolic-ref', '--quiet', 'HEAD'])
  return r.status === 0 ? r.stdout.trim() : null
}

function statusSnapshot(cwd) {
  const r = runGitRaw(cwd, ['status', '--porcelain=v1', '-z'])
  return r.status === 0 ? r.stdout : null
}

function headsSnapshot(cwd, defBranch) {
  const r = runGitRaw(cwd, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads'])
  if (r.status !== 0) return null
  const skip = `refs/heads/${defBranch} `
  return String(r.stdout || '').split(/\r?\n/).filter((l) => l && !l.startsWith(skip)).join('\n')
}

function revOf(cwd, ref) { return gitOut(cwd, ['rev-parse', '--verify', '--quiet', ref]) }

/**
 * 推进默认分支（D-017@v2）：写前核验实际检出分支身份与真实 def ref，写后复核真实 ref/工作树/暂存区。
 * helper 自身不写账本；失败返回 code/message（写后复核失败附 refAdvanced:true，调用方不得回滚或写成功账本）。
 *
 * 对外出口（r4 D-023@v1）：所有失败回执附显式 `writeState` 三态，供 P3 以决策表消费、不再从
 * refAdvanced/unexpectedAdvances 组合推断（契约 §7 第 8 条旧表述「refAdvanced 缺省/false 即零写可重试」
 * 与 §9.3「refAdvanced:false + unexpectedAdvances 表示其他分支已被意外推进」矛盾）：
 *   - 'none'           写前零写（拓扑变化/身份不符/dirty/CAS 失败/写前快照失败）→ 可修正后重试
 *   - 'default_branch' refAdvanced:true，默认分支已推进 → 禁止盲重试/自动覆盖，needs_user 按恢复序列处理
 *   - 'other_ref'      默认分支未推进但 unexpectedAdvances 非空（其他分支/HEAD 被意外推进）→ 同上
 */
function advanceDefaultBranch(opts) {
  const r = advanceDefaultBranchInner(opts)
  if (r.ok) return r
  const writeState = r.refAdvanced === true
    ? 'default_branch'
    : (Array.isArray(r.unexpectedAdvances) && r.unexpectedAdvances.length > 0 ? 'other_ref' : 'none')
  return { ...r, writeState }
}

function advanceDefaultBranchInner({ repoRoot, defBranch, defHead, newCommit, casFailedCode = 'merge_cas_failed', hooks = null } = {}) {
  if (!repoRoot || !defBranch || !defHead || !newCommit) return { ok: false, code: casFailedCode, message: 'advanceDefaultBranch 缺参数' }
  const fail = (code, message, extra = {}) => ({ ok: false, code: code || casFailedCode, message: message || code, ...extra })
  const hook = (name, payload) => { try { if (hooks && typeof hooks[name] === 'function') hooks[name](payload) } catch { /* 测试钩子异常不吞主流程判定 */ } }
  const normWorktreePath = (p) => (p ? resolve(p) : null)
  const commonFields = (mode, worktreePath = null) => {
    const wp = normWorktreePath(worktreePath)
    return { mode, defBranch, defHead, newCommit, ...(wp ? { worktreePath: wp } : {}) }
  }
  const recoveryFor = (worktreePath = null, extra = {}) => {
    const wp = normWorktreePath(worktreePath)
    return {
      action: 'manual_reconcile', ref: newCommit, expectedOldHead: defHead,
      ...(wp ? { worktreePath: wp } : {}),
      ...extra,
      note: 'writeState=none（写前零写）可修正后安全重试；writeState=default_branch/other_ref（默认分支或其他分支/HEAD 已被推进，无论 refAdvanced 取值）禁止盲重试/自动回滚，必须保留其他会话改动后按确定性恢复核对',
    }
  }
  const parseHeadsSnapshot = (txt) => {
    const m = new Map()
    for (const line of String(txt || '').split(/\r?\n/).filter(Boolean)) {
      const i = line.indexOf(' ')
      if (i > 0) m.set(line.slice(0, i), line.slice(i + 1))
    }
    return m
  }
  const diffHeadsSnapshots = (beforeTxt, afterTxt) => {
    const before = parseHeadsSnapshot(beforeTxt); const after = parseHeadsSnapshot(afterTxt)
    const out = []
    for (const [ref, to] of after.entries()) {
      const from = before.get(ref)
      if (from !== to) out.push({ ref, from: from ?? null, to })
    }
    return out
  }
  const resolveCandidates = () => {
    const listed = listWorktrees(repoRoot)
    if (!listed.ok) return { ok: false, error: listed.error || 'worktree list 失败' }
    const candidates = listed.worktrees.filter((w) => w.branch === `refs/heads/${defBranch}`)
    return { ok: true, worktrees: listed.worktrees, candidates }
  }
  const candidateSig = (cands) => cands.map((w) => `${w.path}\0${w.branch || ''}`).sort().join('\n')
  const initial = resolveCandidates()
  if (!initial.ok) return fail('default_branch_head_mismatch', initial.error)
  hook('afterResolve', { repoRoot, defBranch, defHead, newCommit, candidates: initial.candidates.map((w) => w.path), worktrees: initial.worktrees })
  // 写前拓扑重解析（D-020@v1）：afterResolve 后重新 listWorktrees 并比对候选签名（路径+分支）。
  // 初始无检出→出现 checkout、初始检出→切走/detached/消失/多候选/路径变化 均须写前零写拒绝。
  const rechecked = resolveCandidates()
  if (!rechecked.ok) return fail('default_branch_head_mismatch', rechecked.error)
  if (candidateSig(initial.candidates) !== candidateSig(rechecked.candidates)) {
    return fail('default_branch_head_mismatch',
      `默认分支检出拓扑在定位后发生变化（候选: [${initial.candidates.map((c) => c.path).join(', ')}] → [${rechecked.candidates.map((c) => c.path).join(', ')}]）——写前零写拒绝，请重试`,
      { ...commonFields(initial.candidates.length > 0 ? 'worktree-ff' : 'update-ref', rechecked.candidates[0]?.path || null), topologyChanged: true, expectedCandidates: initial.candidates.map((c) => c.path), actualCandidates: rechecked.candidates.map((c) => c.path), recovery: recoveryFor(rechecked.candidates[0]?.path || null) })
  }
  const candidates = rechecked.candidates
  if (candidates.length > 1) return fail('default_branch_head_mismatch', `多个工作树检出默认分支 ${defBranch}：${candidates.map((c) => c.path).join(', ')}`, commonFields('worktree-ff', candidates[0].path))
  if (candidates.length === 0) {
    // 写前最后一次拓扑断言：update-ref 前仍无默认分支检出且候选签名与重解析一致（残余窗口仍可能存在，写后复核 + refAdvanced 兜底）
    const preListed = resolveCandidates()
    if (!preListed.ok) return fail('default_branch_head_mismatch', preListed.error, commonFields('update-ref'))
    if (preListed.candidates.length > 0 || candidateSig(preListed.candidates) !== candidateSig(rechecked.candidates)) {
      return fail('default_branch_head_mismatch', `默认分支 ${defBranch} 写前最后检查时检出拓扑发生变化——零写拒绝，请重试`, {
        ...commonFields('update-ref', preListed.candidates[0]?.path || null), topologyChanged: true,
        expectedCandidates: rechecked.candidates.map((c) => c.path), actualCandidates: preListed.candidates.map((c) => c.path),
        recovery: recoveryFor(preListed.candidates[0]?.path || null),
      })
    }
    const refsBefore = headsSnapshot(repoRoot, defBranch)
    if (refsBefore === null) return fail('default_branch_head_mismatch', '无法读取其他分支 refs 写前快照', commonFields('update-ref'))
    hook('beforeWrite', { mode: 'update-ref', repoRoot, defBranch, defHead, newCommit })
    const ur = runGitRaw(repoRoot, ['update-ref', `refs/heads/${defBranch}`, newCommit, defHead])
    if (ur.status !== 0) return fail(casFailedCode, `默认分支 update-ref CAS 失败：${(ur.stderr || '').trim().slice(0, 300)}`, commonFields('update-ref'))
    hook('afterWrite', { mode: 'update-ref', repoRoot, defBranch, defHead, newCommit })
    if (revOf(repoRoot, `refs/heads/${defBranch}`) !== newCommit) {
      return fail('default_branch_head_mismatch', '写后真实默认分支 ref 与 newCommit 不符', { ...commonFields('update-ref'), refAdvanced: true, recovery: recoveryFor() })
    }
    const afterList = listWorktrees(repoRoot)
    if (!afterList.ok) {
      return fail('default_branch_head_mismatch', `写后工作树拓扑复核失败（不得按成功放行）：${afterList.error || 'worktree list 失败'}`, { ...commonFields('update-ref'), refAdvanced: true, recovery: recoveryFor() })
    }
    if (afterList.worktrees.some((w) => w.branch === `refs/heads/${defBranch}`)) {
      const raced = afterList.worktrees.find((w) => w.branch === `refs/heads/${defBranch}`)
      return fail('default_branch_head_mismatch',
        `默认分支 ${defBranch} 在 update-ref 后被工作树检出，存在 ref/工作区分离风险（不自动回滚 ref/不自动 reset 检出树；请保留其他会话改动后人工核对恢复）`,
        { ...commonFields('update-ref', raced?.path || null), refAdvanced: true, recovery: recoveryFor(raced?.path || null) })
    }
    const refsAfter = headsSnapshot(repoRoot, defBranch)
    if (refsAfter === null) {
      return fail('default_branch_head_mismatch', '写后其他分支 refs 快照读取失败（不得按成功放行）', { ...commonFields('update-ref'), refAdvanced: true, recovery: recoveryFor() })
    }
    if (refsAfter !== refsBefore) {
      const unexpectedAdvances = diffHeadsSnapshots(refsBefore, refsAfter)
      return fail('default_branch_head_mismatch', '写后其他分支 refs 被推进', { ...commonFields('update-ref'), refAdvanced: true, unexpectedAdvances, recovery: recoveryFor(null, { unexpectedAdvances }) })
    }
    return { ok: true, mode: 'update-ref' }
  }
  const wt = candidates[0]
  const actualBranch = currentSymbolicRef(wt.path)
  if (actualBranch !== `refs/heads/${defBranch}`) {
    return fail('default_branch_head_mismatch', `检出树实际分支身份不符：期望 refs/heads/${defBranch}，实际 ${actualBranch || 'detached/无法解析'}`, commonFields('worktree-ff', wt.path))
  }
  if (revOf(wt.path, 'HEAD') !== defHead) return fail('default_branch_head_mismatch', '检出树 HEAD 与 defHead 不符', commonFields('worktree-ff', wt.path))
  if (revOf(repoRoot, `refs/heads/${defBranch}`) !== defHead) return fail('default_branch_head_mismatch', '默认分支真实 ref 与 defHead 不符', commonFields('worktree-ff', wt.path))
  const statusBefore = statusSnapshot(wt.path)
  if (statusBefore === null) return fail('default_branch_worktree_dirty', '无法读取默认分支检出树 status', commonFields('worktree-ff', wt.path))
  const refsBefore = headsSnapshot(repoRoot, defBranch)
  if (refsBefore === null) return fail('default_branch_head_mismatch', '无法读取其他分支 refs 快照', commonFields('worktree-ff', wt.path))
  // 写前最后拓扑复核（防 afterResolve 后候选变化；残余窗口仍由 beforeWrite 钩子/写后复核覆盖）
  const preListed = resolveCandidates()
  if (!preListed.ok || preListed.candidates.length !== 1 || preListed.candidates[0].path !== wt.path) {
    return fail('default_branch_head_mismatch', '默认分支检出候选在写前复核时发生变化——零写拒绝，请重试', { ...commonFields('worktree-ff', wt.path), topologyChanged: true, recovery: recoveryFor(wt.path) })
  }
  hook('beforeWrite', { mode: 'worktree-ff', repoRoot, defBranch, defHead, newCommit, worktreePath: wt.path })
  const mr = runGitRaw(wt.path, ['merge', '--ff-only', newCommit])
  if (mr.status !== 0) {
    const detail = (mr.stderr || mr.stdout || '').trim().slice(0, 300)
    const low = detail.toLowerCase()
    const nonFf = /not possible to fast-forward|diverging branches|not a fast-forward/.test(low)
    return fail(nonFf ? casFailedCode : 'default_branch_worktree_dirty',
      nonFf ? `非 fast-forward：${detail}` : `检出树存在阻挡快进的本地改动或合并冲突：${detail}`,
      commonFields('worktree-ff', wt.path))
  }
  hook('afterWrite', { mode: 'worktree-ff', repoRoot, defBranch, defHead, newCommit, worktreePath: wt.path })
  // 残余窗口归因：merge 前若检出树被外部切到其他分支/detached，git merge --ff-only 实际推进的是当前符号分支
  // 而非默认分支。须先核对实际符号引用与 refs 差异，避免误报 refAdvanced:true 暗示默认分支已推进。
  const symAfterMerge = currentSymbolicRef(wt.path)
  if (symAfterMerge !== `refs/heads/${defBranch}`) {
    const refsNowTxt = headsSnapshot(repoRoot, defBranch)
    const unexpectedAdvances = refsNowTxt !== null ? diffHeadsSnapshots(refsBefore, refsNowTxt) : []
    if (symAfterMerge && !unexpectedAdvances.some((x) => x.ref === symAfterMerge)) {
      const to = revOf(repoRoot, symAfterMerge)
      if (to) unexpectedAdvances.push({ ref: symAfterMerge, from: defHead, to })
    }
    const defaultAdvanced = revOf(repoRoot, `refs/heads/${defBranch}`) === newCommit
    return fail('default_branch_head_mismatch',
      `写后检出树实际分支身份已变为 ${symAfterMerge || 'detached/无法解析'}（期望 refs/heads/${defBranch}）——默认分支${defaultAdvanced ? '可能' : '未'}推进，可能误推进其他分支；不自动回滚/重置，请人工核对`,
      {
        ...commonFields('worktree-ff', wt.path), refAdvanced: defaultAdvanced,
        actualBranch: symAfterMerge, unexpectedAdvances,
        recovery: recoveryFor(wt.path, { actualBranch: symAfterMerge, unexpectedAdvances, defaultRefAdvanced: defaultAdvanced }),
      })
  }
  if (revOf(repoRoot, `refs/heads/${defBranch}`) !== newCommit) {
    return fail('default_branch_head_mismatch', '写后真实默认分支 ref 与 newCommit 不符', { ...commonFields('worktree-ff', wt.path), refAdvanced: true, recovery: recoveryFor(wt.path) })
  }
  if (revOf(wt.path, 'HEAD') !== newCommit) return fail('default_branch_head_mismatch', '写后检出树 HEAD 与 newCommit 不符', { ...commonFields('worktree-ff', wt.path), refAdvanced: true, recovery: recoveryFor(wt.path) })
  const statusAfter = statusSnapshot(wt.path)
  if (statusAfter !== statusBefore) return fail('default_branch_worktree_dirty', '写后工作树/暂存区 status 快照变化', { ...commonFields('worktree-ff', wt.path), refAdvanced: true, recovery: recoveryFor(wt.path) })
  const refsAfter = headsSnapshot(repoRoot, defBranch)
  if (refsAfter === null) return fail('default_branch_head_mismatch', '写后其他分支 refs 快照读取失败（不得按成功放行）', { ...commonFields('worktree-ff', wt.path), refAdvanced: true, recovery: recoveryFor(wt.path) })
  if (refsAfter !== refsBefore) {
    const unexpectedAdvances = diffHeadsSnapshots(refsBefore, refsAfter)
    return fail('default_branch_head_mismatch', '写后其他分支 refs 被推进', { ...commonFields('worktree-ff', wt.path), refAdvanced: true, unexpectedAdvances, recovery: recoveryFor(wt.path, { unexpectedAdvances }) })
  }
  return { ok: true, mode: 'worktree-ff', worktreePath: resolve(wt.path) }
}

// ── 命令层（task-04：syncMain / mergeToMain / dropBranch / syncChildrenBases）──────────────────

/** 仓根同步解析（与 master-cli.js loadRepoRoots 同口径：main=主仓根；其余按 local.yaml repos 注册表）。r6：供同步判定源复用，不复制 YAML 规则。 */
function repoRootsForOpsSync({ cwd, specBase }) {
  const roots = { main: resolve(cwd) }
  try {
    const reg = parseRepoRegistry(readFileSync(join(specBase, 'local.yaml'), 'utf8'))
    if (reg && typeof reg.forEach === 'function') {
      for (const [key, p] of reg.entries()) {
        if (!key || typeof p !== 'string' || !p) continue
        roots[key] = isAbsolute(p) ? resolve(p) : resolve(dirname(specBase), p)
      }
    }
  } catch { /* local.yaml 缺失/解析失败 → 仅 main（该仓解析失败由调用方 fail-closed） */ }
  return roots
}
async function repoRootsForOps({ cwd, specBase }) { return repoRootsForOpsSync({ cwd, specBase }) }

const MAIN_LOCK_FN = () => import('./worktree-apply.js').then((m) => m.withMainRepoLock)

/**
 * `master branch sync-main --change <parentId> [--repo <key>]`（D-013@v1 / R10-g-T2；范围语义 r5 D-024@v1）。
 * 主仓锁内逐仓：报告 behind/diverged；默认分支 HEAD 不是 tip 祖先 → linearReplayOnto 按默认分支可达排除线性重放到
 * defHead 之上（无 merge commit；已是 defHead 祖先的公共提交不重放、列 `branches[].skipped[]`），更新 tip 与
 * integrated[].commit / priorRounds[].commit 重映射（累计 rebasedFrom[]；已是 defHead 祖先或被跳过的锚静默）。
 * squash 合入锚：`lastMerge=merged` 且其 commit 在默认分支历史时——tip 树与之相等 → noop（`alreadyMerged:true`，不改 ref）；
 * 否则第一父链上 ≤ 锚（首个树相等提交）跳过（reason `squash_merged`），锚定位不到且冲突 → warning `branch_already_squash_merged:<repo>`。
 * base 非 onto 祖先 → fail-closed sync_main_base_orphaned；base 非 tip 祖先 → sync_main_branch_rewritten（均不改 base/tip）。
 * @returns {Promise<{ok:boolean, branches:Array<object>, errors:Array<object>, warnings:string[]}>}
 *   branches[] 条目：`{ repo, name, base, tip, behind, behindMain, diverged, replayed(mapping), skipped:[{commit,reason}], noop?, fastForward?, alreadyMerged?, conflicts? }`
 */
export async function syncMain({ cwd, specBase, parentId, repoKeys, expectTip = null }) {
  const out = { ok: true, branches: [], errors: [], warnings: [], repos: [] }
  const keys = Array.isArray(repoKeys) ? [...new Set(repoKeys.filter((k) => typeof k === 'string' && k))] : []
  if (keys.length === 0) {
    out.errors.push({ repo: null, code: 'repo_scope_required', message: 'sync-main 需显式仓范围（--repo <key> 或 --all-repos）' })
    out.ok = false
    return out
  }
  out.repos = keys
  if (expectTip && keys.length > 1) {
    out.errors.push({ repo: null, code: 'precondition_requires_single_repo', message: '--expect-tip 与多仓同用非法，请逐仓调用' })
    out.ok = false
    return out
  }
  try {
    const withMainRepoLock = await MAIN_LOCK_FN()
    await withMainRepoLock(cwd, parentId, 'master-sync-main', async () => {
      const parentDir = join(specBase, 'changes', parentId)
      const mb = loadMasterBranch(parentDir, parentId)
      const roots = await repoRootsForOps({ cwd, specBase })
      const targets = (mb.branches || []).filter((b) => b && keys.includes(b.repo))
      if (targets.length === 0) { out.errors.push({ repo: keys.join(','), code: 'integration_branch_missing', message: 'master-branch.json 无匹配分支记录' }); return }
      let changed = false
      for (const rec of targets) {
        const rr = roots[rec.repo]
        if (!rr || !existsSync(rr)) { out.errors.push({ repo: rec.repo, code: 'repo_unavailable', message: `仓 ${rec.repo} 不可达（未注册或路径失效）` }); continue }
        const defBranch = resolveDefaultBranch(rr)
        const defHead = defBranch ? gitOut(rr, ['rev-parse', '--verify', '--quiet', `refs/heads/${defBranch}`]) : ''
        const tip = gitOut(rr, ['rev-parse', '--verify', '--quiet', `refs/heads/${rec.name}`])
        if (!tip) { out.errors.push({ repo: rec.repo, code: 'integration_branch_missing', message: `集成分支 ${rec.name} 不存在（不自动重建）` }); continue }
        if (!defHead) { out.errors.push({ repo: rec.repo, code: 'default_branch_unresolved', message: `仓 ${rec.repo} 默认分支不可解析` }); continue }
        if (expectTip) {
          const pre = verifyPreconditions({ repoRoot: rr, branch: rec.name, expectTip })
          if (!pre.ok) {
            const mm = pre.mismatches[0]
            out.errors.push({ repo: rec.repo, code: 'precondition_tip_mismatch', expected: mm.expected, actual: mm.actual, mismatches: pre.mismatches, message: `前置条件未满足：tip ${mm.actual ?? '无'} ≠ 预期 ${mm.expected}` })
            out.branches.push({ repo: rec.repo, name: rec.name, base: rec.base || null, tip, behindMain: null, diverged: null, replayed: [] })
            continue
          }
        }
        const behindMain = Number(gitOut(rr, ['rev-list', '--count', `${rec.name}..${defBranch}`]) || 0)
        const ahead = Number(gitOut(rr, ['rev-list', '--count', `${defBranch}..${rec.name}`]) || 0)
        const info = { repo: rec.repo, name: rec.name, base: rec.base || null, tip, behind: behindMain, behindMain, diverged: behindMain > 0 && ahead > 0, replayed: [], skipped: [], skippedEquivalent: [], replayReport: [] }
        if (isAncestor(rr, defHead, tip)) {
          // 已含默认分支全部提交：无需重放——仍透传交付处置（r6：P3 据此判断是否可 merge / 是否仍有未合入轮次）
          info.delivery = summarizeDelivery(assessBranchDelivery({ repoRoot: rr, rec, specBase }))
          out.branches.push(info); continue
        }
        // r5（D-024@v1 ④ / D-026@v1）squash 合入锚：merge-to-main 以单父 commit-tree 合入，集成分支提交 SHA 不进 main 历史——
        // lastMerge=merged 且其 commit 在默认分支历史时，经 squashMergeAnchor 在第一父链上定位「内容已完整合入」的提交：
        // tip 即载体 → noop（不 fast-forward：会使 integrated[].commit 失祖，破坏 revert-child 判定）；
        // 否则 ≤ 锚的提交跳过，只重放其后新轮次；链上定位不到（分支被改写）→ 无锚常规重放，冲突时追加 warning。
        // r6（D-027@v1 ③）：已完整合入的 noop 判定统一消费判定源（所有轮次 merged/empty ∧ 无 unmanaged ∧ lastMerge=merged）；
        // 合入锚（供 linearReplayOnto 跳过 ≤ 锚的 squash 载体）沿用 r5 内容定位——链上锚缺失（载体被跳过）时不设锚
        let mergedThrough = null
        let squashHint = false
        const lm = rec.lastMerge
        const assessPre = assessBranchDelivery({ repoRoot: rr, rec, specBase })
        if (assessPre.state === 'fully_merged' && assessPre.lastSuccessfulMerge) {
          info.noop = true
          info.alreadyMerged = true
          info.delivery = summarizeDelivery(assessPre)
          out.branches.push(info)
          continue
        }
        const histList = effectiveMergeHistory(rr, rec, defHead)
        const hist = histList.length ? histList[histList.length - 1] : null
        if (hist && hist.commit) {
          // r9 审查返修 P0 / 复审 P3：锚口径与 assessBranchDelivery 同源——targetTip 仍在第一父链时直接取 targetTip
          // （曾恒走内容锚：压在真实 targetTip 之上的等树提交被当 squash_merged 跳过而从链上消失，unmanaged 审计痕丢失）；
          // 不在链（载体被跳过/存量无 targetTip）才回退内容锚，且候选锚须经 anchorAllowed（其之前不得存在无独立合入证据的轮次）
          const chainM = gitOut(rr, ['rev-list', '--first-parent', `^${defHead}`, tip]).split(/\r?\n/).filter(Boolean)
          const chainIdxM = new Map(chainM.map((c, i) => [c, i]))
          if (typeof hist.targetTip === 'string' && hist.targetTip && chainIdxM.has(hist.targetTip)) {
            mergedThrough = hist.targetTip
          } else {
            const a = squashMergeAnchor({
              repoRoot: rr, mergeCommit: hist.commit, defHead, tip,
              anchorAllowed: makeSquashAnchorAllowed({ repoRoot: rr, integrated: rec.integrated, chainIdx: chainIdxM, defHead, validHistory: histList }),
            })
            if (a.sTree) {
              if (a.anchor) mergedThrough = a.anchor
              else squashHint = true
            }
          }
        }
        const r = linearReplayOnto({ repoRoot: rr, branch: rec.name, base: rec.base, onto: defHead, mergedThrough })
        if (!r.ok) {
          out.errors.push({
            repo: rec.repo, code: r.code, message: r.message || r.code,
            ...(Array.isArray(r.conflicts) && r.conflicts.length ? { conflicts: r.conflicts } : {}),
            ...(r.suggestion ? { suggestion: r.suggestion } : {}),
            ...(r.diagnosis ? { diagnosis: r.diagnosis } : {}),
            ...(r.matchedChange ? { matchedChange: r.matchedChange } : {}),
            ...(typeof r.skippedEquivalentCount === 'number' ? { skippedEquivalentCount: r.skippedEquivalentCount } : {}),
          })
          if (Array.isArray(r.conflicts) && r.conflicts.length) info.conflicts = r.conflicts
          info.skipped = Array.isArray(r.skipped) ? r.skipped : []
          info.skippedEquivalent = Array.isArray(r.skippedEquivalent) ? r.skippedEquivalent : []
          info.replayReport = Array.isArray(r.replayReport) ? r.replayReport : []
          if (squashHint && r.code === 'sync_main_conflict') {
            const w = `branch_already_squash_merged:${rec.repo}`
            if (!out.warnings.includes(w)) out.warnings.push(w)
          }
          out.branches.push(info)
          continue
        }
        const map = new Map((r.mapping || []).map((m) => [m.from, m]))
        const skippedSet = new Set((r.skipped || []).map((s) => s && s.commit))
        const remapEntry = (entry, childId, isPrior = false) => {
          if (!entry || !entry.commit) return
          const m = map.get(entry.commit)
          if (m) {
            if (m.empty) {
              entry.replayEmpty = true
            } else if (m.to && m.to !== entry.commit) {
              if (!isPrior) entry.rebasedFrom = Array.isArray(entry.rebasedFrom) ? [...entry.rebasedFrom, entry.commit] : [entry.commit]
              // r8 审查返修 P3-4：同内容复用的 reusedFrom.commit 与载体同值 → 随载体同映射（否则重放后指向脱链旧载体）
              if (entry.reusedFrom && entry.reusedFrom.commit === entry.commit) entry.reusedFrom = { ...entry.reusedFrom, commit: m.to }
              entry.commit = m.to
            }
          } else if (!r.noop && !r.fastForward && !skippedSet.has(entry.commit) && !isAncestor(rr, entry.commit, defHead)) {
            // r5（D-024@v1 ⑤）：已是默认分支祖先或被 squash 锚跳过的锚无需重映射——静默（不改写、不打 replayEmpty、不警告）
            const w = `${isPrior ? 'prior_round_anchor_not_in_replay' : 'integrated_anchor_not_in_replay'}:${childId}`
            if (!out.warnings.includes(w)) out.warnings.push(w)
          }
        }
        for (const int of (rec.integrated || [])) {
          if (!int) continue
          if (int.commit) remapEntry(int, int.childId)
          if (Array.isArray(int.priorRounds)) {
            for (const pr of int.priorRounds) if (pr && pr.commit) remapEntry(pr, int.childId, true)
          }
        }
        // r9 独立对抗审查返修 P2：tombstone（revert-child 反向提交 to / 被回退载体 from / priorRounds）随 mapping 同映射——
        // 否则重放后旧 SHA 脱链，assess 的 unmanaged 排除（要求 to 为 tip 祖先）失效，合法回退被误列「来源不明」阻断归档
        const remapSha = (sha) => { if (!sha) return sha; const m = map.get(sha); return m && m.to && !m.empty ? m.to : sha }
        for (const t of (Array.isArray(rec.revertedChild) ? rec.revertedChild : [])) {
          if (!t || typeof t !== 'object') continue
          if (t.to) t.to = remapSha(t.to)
          if (t.from) t.from = remapSha(t.from)
          if (Array.isArray(t.priorRounds)) for (const p of t.priorRounds) if (p && p.commit) p.commit = remapSha(p.commit)
        }
        rec.tip = r.newTip
        changed = true
        info.tip = r.newTip
        info.replayed = r.mapping || []
        info.skipped = Array.isArray(r.skipped) ? r.skipped : []
        info.skippedEquivalent = Array.isArray(r.skippedEquivalent) ? r.skippedEquivalent : []
        info.replayReport = Array.isArray(r.replayReport) ? r.replayReport : []
        // r6：回执透传重放后的交付处置（P3 据此判定可否 merge / 是否仍有未合入轮次）
        info.delivery = summarizeDelivery(assessBranchDelivery({ repoRoot: rr, rec, specBase }))
        if (r.fastForward) info.fastForward = true
        if (r.noop) info.noop = true
        out.branches.push(info)
      }
      if (changed) writeMasterBranch(parentDir, mb)
    })
  } catch (e) {
    out.errors.push({ repo: keys.join(',') || null, code: e && e.code ? e.code : 'sync_main_failed', message: e && e.message ? e.message : String(e) })
  }
  out.ok = out.errors.length === 0
  return out
}

/**
 * `master branch merge-to-main --change <parentId> [--repo <key>]`（父包 D-028@v1 / D-007@v1 / R10-f-T2）。
 * 主仓锁内逐仓：fourTupleCheck 全等才合入；merge-tree 算树 → 单父 commit-tree（parent=mainHead）→
 * update-ref CAS（main 侧线性、无 merge commit）；逐仓 lastMerge{status,commit,at}；部分失败 partialMerge[] 不自动回滚（T16）。
 * @returns {Promise<{ok:boolean, merged:Array<object>, partialMerge:Array<object>, mergeBaseDrifted:boolean, mismatches:Array<object>, errors:Array<object>, warnings:string[]}>}
 */
export async function mergeToMain({ cwd, specBase, parentId, repoKeys, expectTip = null, expectMainHead = null, hooks = null }) {
  const out = { ok: true, merged: [], partialMerge: [], mergeBaseDrifted: false, mismatches: [], errors: [], warnings: [], repos: [] }
  const keys = Array.isArray(repoKeys) ? [...new Set(repoKeys.filter((k) => typeof k === 'string' && k))] : []
  if (keys.length === 0) {
    out.errors.push({ repo: null, code: 'repo_scope_required', message: 'merge-to-main 需显式 --repo <key>' })
    out.ok = false
    return out
  }
  out.repos = keys
  if ((expectTip || expectMainHead) && keys.length > 1) {
    out.errors.push({ repo: null, code: 'precondition_requires_single_repo', message: '--expect-tip/--expect-main-head 与多仓同用非法，请逐仓调用' })
    out.ok = false
    return out
  }
  try {
    const withMainRepoLock = await MAIN_LOCK_FN()
    await withMainRepoLock(cwd, parentId, 'master-merge-to-main', async () => {
      const parentDir = join(specBase, 'changes', parentId)
      const mb = loadMasterBranch(parentDir, parentId)
      const roots = await repoRootsForOps({ cwd, specBase })
      const targets = (mb.branches || []).filter((b) => b && keys.includes(b.repo))
      if (targets.length === 0) { out.errors.push({ repo: keys.join(','), code: 'integration_branch_missing', message: 'master-branch.json 无匹配分支记录' }); return }
      // r7 D-031@v1：主仓锁 ⊃ master 锁（与 apply 临界区同序 worktree-target-apply.js；锁键 project 与 acceptJoint 同源 readMaster）——
      // 与 acceptJoint（写 joint）/ apply（签发轮次写 ownership）互斥，杜绝判定源读到半写状态；checkOrder 既有守卫拒绝反向/重入
      let lockProject = null
      try { lockProject = readMaster({ specBase, parentId })?.project ?? null } catch { lockProject = null }
      return await withStrictLock({ kind: 'master', project: lockProject || 'unknown', key: parentId, specBase, purpose: 'merge-to-main' }, async () => {
      let changed = false
      const nowIso = () => new Date().toISOString()
      // r7 D-030@v1：合入前联合验收统一判定源（锁内一次、与仓无关）——联验无效则未合入仓一律拒（零写、不覆写 lastMerge：
      // 联验无效是前置事实，不是合入尝试失败，不得抹掉 r6 D-027 历史合入事实）；already_merged 幂等分支先于本判定消费（历史事实语义）
      const { verifyJointForMerge } = await import('./master-status.js')
      const jv = verifyJointForMerge({ specBase, parentId, cwd })
      // r7 sha 快照比对（r8 D-033@v1 降为快速路径）：joint 文件 / 必需子包 ownership 原字节变化即刻判失效
      const jointChangedNow = () => {
        const jp = join(parentDir, 'joint-acceptance.json')
        const js = existsSync(jp) ? sha256File(jp) : null
        if (js !== jv.snapshot.jointSha256) return 'joint-acceptance.json'
        for (const c of jv.summary?.requiredChildren || []) {
          if (!c.baseDir) continue
          const op = join(c.baseDir, 'master-ownership.json')
          const os = existsSync(op) ? sha256File(op) : null
          if (os !== jv.snapshot.ownershipSha256[c.childId]) return `master-ownership.json:${c.dir}`
        }
        return null
      }
      // r8 D-033@v1 每仓正式推进前完整重验：重跑判定源全量（报告/QA/证据/清单/冻结/轮次——不只 sha 快照）；
      // 失效 → 本仓零推进 + 停止后续仓写入（stopped，未尝试仓 skipped）+ 不回滚已合入仓、不自动重试
      const reverifyNow = () => {
        const drifted = jointChangedNow()
        const now = verifyJointForMerge({ specBase, parentId, cwd })
        if (drifted) return { ok: false, changed: drifted, reasons: now.ok ? [`joint_input_changed:${drifted}`] : now.reasons }
        if (!now.ok) return { ok: false, changed: null, reasons: now.reasons }
        return { ok: true }
      }
      let stopped = false // r8 D-033：联验失效后停止后续仓写入（未尝试仓循环后标 skipped）
      for (const rec of targets) {
        if (stopped) continue // 已失效：本仓不尝试任何 git/账本操作
        const rr = roots[rec.repo]
        if (!rr || !existsSync(rr)) { out.errors.push({ repo: rec.repo, code: 'repo_unavailable', message: `仓 ${rec.repo} 不可达` }); continue }
        const defBranch = resolveDefaultBranch(rr)
        const curDefHead = defBranch ? gitOut(rr, ['rev-parse', '--verify', '--quiet', `refs/heads/${defBranch}`]) : ''
        // 前置条件：锁内、任何写入前重验；不符零写零账本
        const pre = verifyPreconditions({ repoRoot: rr, branch: rec.name, expectTip, expectMainHead, defBranch })
        if (!pre.ok) {
          const mm = pre.mismatches[0]
          const code = mm.which === 'tip' ? 'precondition_tip_mismatch' : 'precondition_main_head_mismatch'
          out.errors.push({ repo: rec.repo, code, expected: mm.expected, actual: mm.actual, mismatches: pre.mismatches, message: `前置条件未满足（${mm.which}）：${mm.actual ?? '无'} ≠ 预期 ${mm.expected}` })
          continue
        }
        // r9 D-035@v1：合入前判定源快照（已完整合入幂等 / unmanaged 登记共用；assess 自行解析默认分支 HEAD，不依赖 curDefHead）
        const assessNow = assessBranchDelivery({ repoRoot: rr, rec, specBase })
        // 幂等：该仓已 merged 且「当前集成分支交付已完整合入」→ already_merged（r6 D-027/D-029：统一消费判定源并附机器可读证据；
        // 仅查 lastMerge.status 或 commit ∈ 默认分支祖先会把 squash 后的新轮次交付静默跳过）
        if (curDefHead && assessNow.state === 'fully_merged') {
          // r8 D-032@v1：当前轮次未集成（r2 已签发未 apply——集成分支只有旧轮次）时不得返回 already_merged：
          // 「已完整合入」的是旧轮次，当前轮次尚无交付证据——落入下方联验门拒 merge_joint_invalid（round_delivery_missing）
          // r9 D-035@v1：传 roots——交付提交脱链（unknown）同样不得冒充已合入（判定源 state 为 fully_merged 时 rounds 无 unknown，
          // 但 CRI 维度独立核验当前条目 disposition，与合入门同源）
          const cri = verifyCurrentRoundIntegrated({ specBase, parentId, parentDir, repoRoots: roots })
          if (cri.ok) {
            const histNow = assessNow.lastSuccessfulMerge
            out.merged.push({
              repo: rec.repo, commit: histNow, status: 'already_merged',
              evidence: {
                mergeCommit: histNow, defaultBranch: resolveDefaultBranch(rr), mainHeadBefore: rec.lastSuccessfulMerge?.defHeadBefore ?? rec.lastMerge?.defHeadBefore ?? null,
                targetTip: assessNow.tip, integrationBranch: rec.name, rounds: assessNow.rounds.map((r) => ({ childId: r.childId ?? null, deliveryRoundId: r.deliveryRoundId ?? null, commit: r.commit ?? null })), anchor: assessNow.anchor, assessed: 'fully_merged',
              },
            })
            continue
          }
        }
        // r7 D-030@v1：联验有效性门（already_merged 之后——已完整合入的历史事实不因联验随后损坏而不可收尾）
        if (!jv.ok) {
          out.errors.push({ repo: rec.repo, code: jv.code, reasons: jv.reasons, message: `联合验收无效（未合入）：${jv.reasons.join('；').slice(0, 400)}` })
          continue
        }
        const ft = fourTupleCheck({ specBase, parentId, repoKey: rec.repo, repoRoot: rr, branchRecord: rec })
        if (!ft.ok) {
          const mainMismatch = (ft.mismatches || []).find((m) => m.which === 'mainHeadAtJoint')
          if (mainMismatch && mainMismatch.mergeBaseDrifted) out.mergeBaseDrifted = true
          out.mismatches.push(...(ft.mismatches || []).map((m) => ({ repo: rec.repo, ...m })))
          out.errors.push({ repo: rec.repo, code: ft.code, message: `四元组重验未通过：${JSON.stringify(ft.mismatches).slice(0, 400)}` })
          rec.lastMerge = { status: 'failed', error: ft.code, at: nowIso() }
          changed = true
          continue
        }
        if (!ft.tip || !ft.defHead || !ft.defBranch) {
          out.errors.push({ repo: rec.repo, code: 'missing_refs', message: 'tip 或默认分支 HEAD 缺失' })
          rec.lastMerge = { status: 'failed', error: 'missing_refs', at: nowIso() }
          changed = true
          continue
        }
        const mt = runGitRaw(rr, ['merge-tree', '--write-tree', ft.defHead, ft.tip])
        const tree = mt.stdout.split(/\r?\n/)[0].trim()
        const conflicts = parseMergeTreeConflicts(mt.stdout)
        if (mt.status !== 0 || conflicts.length > 0 || !tree) {
          const msg = `merge-tree 冲突/失败：${conflicts.join(', ') || mt.stderr.trim().slice(0, 300)}`
          out.errors.push({ repo: rec.repo, code: 'merge_conflict', message: msg, ...(conflicts.length ? { conflicts } : {}) })
          rec.lastMerge = { status: 'failed', error: msg.slice(0, 500), at: nowIso() }
          changed = true
          continue
        }
        const msgText = `feat(master): merge ${rec.name} → ${ft.defBranch}（${parentId}，四元组重验通过）`
        const ct = runGitRaw(rr, ['commit-tree', tree, '-p', ft.defHead], { input: msgText })
        const newCommit = ct.stdout.trim().split(/\r?\n/)[0]
        if (ct.status !== 0 || !newCommit) {
          out.errors.push({ repo: rec.repo, code: 'commit_tree_failed', message: ct.stderr.trim().slice(0, 300) })
          rec.lastMerge = { status: 'failed', error: 'commit_tree_failed', at: nowIso() }
          changed = true
          continue
        }
        // r7 D-031 写前 sha 复核 → r8 D-033 每仓完整重验：正式推进默认分支前重跑判定源全量（含 sha 快速路径）——
        // 锁内已与 acceptJoint/apply 互斥，本重验覆盖不持锁的外部写者/手工编辑（报告/QA/证据/清单/冻结，r7 sha 快照对此失明）；
        // 失效 → 本仓零推进、不覆写 lastMerge、停止后续仓写入（已合入仓不回滚——回滚须用户裁决 revert-merge；不自动重试）
        const rv = reverifyNow()
        if (!rv.ok) {
          out.errors.push({ repo: rec.repo, code: 'merge_joint_invalidated_during_merge', ...(rv.changed ? { changed: rv.changed } : {}), reasons: rv.reasons, message: `合入前联验已失效（${rv.reasons.slice(0, 3).join('；')}），默认分支未推进，已停止后续仓写入——核实后对各仓重跑 merge-to-main` })
          out.stopped = 'joint_invalidated'
          stopped = true
          continue
        }
        const adv = advanceDefaultBranch({ repoRoot: rr, defBranch: ft.defBranch, defHead: ft.defHead, newCommit, casFailedCode: 'merge_cas_failed', hooks })
        if (!adv.ok) {
          out.errors.push({
            repo: rec.repo, code: adv.code || 'merge_cas_failed', message: adv.message || adv.code || '默认分支推进失败',
            ...(adv.mode ? { mode: adv.mode } : {}),
            ...(adv.defBranch ? { defBranch: adv.defBranch } : {}),
            ...(adv.defHead ? { defHead: adv.defHead } : {}),
            ...(adv.newCommit ? { commit: adv.newCommit } : {}),
            ...(adv.worktreePath ? { worktreePath: adv.worktreePath } : {}),
            ...(adv.topologyChanged ? { topologyChanged: true } : {}),
            ...(adv.expectedCandidates ? { expectedCandidates: adv.expectedCandidates } : {}),
            ...(adv.actualCandidates ? { actualCandidates: adv.actualCandidates } : {}),
            ...(adv.actualBranch !== undefined ? { actualBranch: adv.actualBranch } : {}),
            ...(Array.isArray(adv.unexpectedAdvances) ? { unexpectedAdvances: adv.unexpectedAdvances } : {}),
            ...(adv.refAdvanced ? { refAdvanced: true } : {}),
            ...(adv.writeState ? { writeState: adv.writeState } : {}),
            ...(adv.recovery ? { recovery: adv.recovery } : {}),
          })
          // 既有 merge-to-main 语义：写前失败记 lastMerge failed（显式例外）；写后复核失败 ref 已推进时不得覆写账本
          // r4 独立审查 P3-6：other_ref（默认分支未推进但其他分支被误推进）账本同样标注 writeState/unexpectedAdvances，崩溃丢回执后 P3 重读账本仍可区分 none/other_ref
          if (!adv.refAdvanced) { rec.lastMerge = { status: 'failed', error: adv.code || 'merge_cas_failed', at: nowIso(), ...(adv.writeState && adv.writeState !== 'none' ? { writeState: adv.writeState, ...(Array.isArray(adv.unexpectedAdvances) ? { unexpectedAdvances: adv.unexpectedAdvances } : {}) } : {}) }; changed = true }
          else out.warnings.push(`default_branch_postcheck_failed:${rec.repo}:${adv.code || 'unknown'}`)
          continue
        }
        // r6 D-029@v1：记录「本次合入」的历史事实——合入时刻集成分支 tip（targetTip）、默认分支/HEAD、覆盖轮次快照。
        // lastSuccessfulMerge 只在成功时写（失败尝试不覆盖——lastMerge 另承载「最近一次尝试结果」的既有语义），供判定源作锚
        // r9 D-035@v1 unmanaged 处置规则：锚之后不属于任何轮次/处置动作的提交（3-way 冲突后人工解决 / 人工集成 / 兄弟直提）不阻断合入
        // ——随 merge-tree 进入默认分支，但回执 MUST 登记 warning + 机器可读 evidence（可审计，P3 可见）；归档门 disposed 维持 pending 阻断。
        // 审查返修 F7：同时持久化进 mergeHistory[]（合入后 anchor 前移、判定源 unmanaged 清零——账本须留「来源不明提交已进默认分支」的审计痕）
        const unmanagedNow = [...assessNow.unmanaged]
        if (unmanagedNow.length) out.warnings.push(`unmanaged_commits:${rec.repo}:${unmanagedNow.length}`)
        const mergeFacts = {
          commit: newCommit, at: nowIso(),
          defBranch: ft.defBranch, defHeadBefore: ft.defHead, targetTip: ft.tip,
          rounds: (Array.isArray(rec.integrated) ? rec.integrated : []).filter(Boolean).map((i) => ({ childId: i.childId ?? null, deliveryRoundId: i.deliveryRoundId ?? null, commit: i.commit ?? null })),
          priorRoundsCount: (Array.isArray(rec.integrated) ? rec.integrated : []).reduce((n, i) => n + (Array.isArray(i?.priorRounds) ? i.priorRounds.length : 0), 0),
          ...(unmanagedNow.length ? { unmanaged: unmanagedNow } : {}),
        }
        rec.lastMerge = { status: 'merged', ...mergeFacts }
        rec.lastSuccessfulMerge = mergeFacts
        rec.mergeHistory = [...(Array.isArray(rec.mergeHistory) ? rec.mergeHistory.filter((h) => h && h.commit !== newCommit) : []), mergeFacts]
        out.defaultBranchMode = adv.mode
        changed = true
        // r6 D-029@v1：合入后用判定源自验（当前交付须 fully_merged）并给 P3 机器可读「本次合入」证据
        const post = assessBranchDelivery({ repoRoot: rr, rec, specBase })
        if (post.state !== 'fully_merged') out.warnings.push(`merge_postcheck_not_fully_merged:${rec.repo}`)
        // r9 D-035@v1 unmanaged 处置规则：锚之后不属于任何轮次/处置动作的提交（3-way 冲突后人工解决 / 人工集成 / 兄弟直提）不阻断合入
        // ——随 merge-tree 进入默认分支，但回执 MUST 登记 warning + 机器可读 evidence（可审计，P3 可见）；归档门 disposed 维持 pending 阻断。
        // 审查返修 F7：同时持久化进 mergeHistory[]（合入后 anchor 前移、判定源 unmanaged 清零——账本须留「来源不明提交已进默认分支」的审计痕）
        out.merged.push({
          repo: rec.repo, commit: newCommit, status: 'merged', defaultBranchMode: adv.mode, ...(adv.worktreePath ? { worktreePath: adv.worktreePath } : {}),
          evidence: {
            mergeCommit: newCommit, defaultBranch: ft.defBranch, mainHeadBefore: ft.defHead, targetTip: ft.tip, integrationBranch: rec.name,
            rounds: rec.lastMerge.rounds, assessed: post.state,
            ...(unmanagedNow.length ? { unmanaged: unmanagedNow } : {}),
          },
        })
      }
      if (stopped) out.skippedRepos = targets.filter((t) => !out.merged.some((m) => m.repo === t.repo) && !out.errors.some((e) => e.repo === t.repo)).map((t) => t.repo)
      if (changed) writeMasterBranch(parentDir, mb)
      }, { timeoutMs: 60_000 })
    })
  } catch (e) {
    out.errors.push({ repo: keys.join(',') || null, code: e && e.code ? e.code : 'merge_to_main_failed', message: e && e.message ? e.message : String(e) })
  }
  // r8 审查返修 P3-1：stopped 时无论 merged 是否为空都组装 partialMerge（首仓即失效形态曾为空数组，P3 漏看 skipped 仓）
  if ((out.merged.length > 0 && out.errors.length > 0) || (out.stopped === 'joint_invalidated' && Array.isArray(out.skippedRepos) && out.skippedRepos.length)) {
    out.partialMerge = [
      ...out.merged.map((m) => ({ repo: m.repo, status: m.status })),
      ...out.errors.map((e) => ({ repo: e.repo, status: 'failed' })),
      // r8 D-033：联验失效停止后未尝试的仓如实标 skipped（不产生错误条目、不回滚已合入仓）
      ...(Array.isArray(out.skippedRepos) ? out.skippedRepos.map((r) => ({ repo: r, status: 'skipped' })) : []),
    ]
  }
  out.ok = out.errors.length === 0
  return out
}

/**
 * `master branch drop --change <parentId> [--force] [--repo <key>]`（R10-i-T2 / D-014@v1；r6 D-027@v1 改按判定源）。
 * 交付处置只消费 `assessBranchDelivery`：pending（有未合入轮次或未归属提交）→ 普通拒绝 `delivery_pending`（列轮次），
 * `--force` 打 tag 锚 `sillyspec-drop-<parentId>-<repo>-<YYYYMMDDTHHMMSSZ>` 后删分支并删 branches[] 条目（warning 留痕）；
 * unknown → 普通与 `--force` 均拒 `delivery_unknown`（fail-closed）；fully_merged → `cleanupOnly:true`；waived → `deliveryWaived:true`；none → 放行。
 * @returns {Promise<{ok:boolean, dropped:Array<object>, refused:Array<object>, errors:Array<object>, warnings:string[]}>}
 */
export async function dropBranch({ cwd, specBase, parentId, repoKeys, force = false, expectTip = null }) {
  const out = { ok: true, dropped: [], refused: [], errors: [], warnings: [], repos: [] }
  const keys = Array.isArray(repoKeys) ? [...new Set(repoKeys.filter((k) => typeof k === 'string' && k))] : []
  if (keys.length === 0) {
    out.errors.push({ repo: null, code: 'repo_scope_required', message: 'drop 需显式 --repo <key>' })
    out.ok = false
    return out
  }
  out.repos = keys
  if (expectTip && keys.length > 1) {
    out.errors.push({ repo: null, code: 'precondition_requires_single_repo', message: '--expect-tip 与多仓同用非法，请逐仓调用' })
    out.ok = false
    return out
  }
  try {
    const withMainRepoLock = await MAIN_LOCK_FN()
    await withMainRepoLock(cwd, parentId, 'master-branch-drop', async () => {
      const parentDir = join(specBase, 'changes', parentId)
      const mb = loadMasterBranch(parentDir, parentId)
      const roots = await repoRootsForOps({ cwd, specBase })
      const targets = (mb.branches || []).filter((b) => b && keys.includes(b.repo))
      if (targets.length === 0) { out.errors.push({ repo: keys.join(','), code: 'integration_branch_missing', message: 'master-branch.json 无匹配分支记录' }); return }
      let changed = false
      for (const rec of targets) {
        const rr = roots[rec.repo]
        if (!rr || !existsSync(rr)) { out.errors.push({ repo: rec.repo, code: 'repo_unavailable', message: `仓 ${rec.repo} 不可达` }); continue }
        const tip = gitOut(rr, ['rev-parse', '--verify', '--quiet', `refs/heads/${rec.name}`])
        if (expectTip) {
          const pre = verifyPreconditions({ repoRoot: rr, branch: rec.name, expectTip })
          if (!pre.ok) {
            const mm = pre.mismatches[0]
            out.errors.push({ repo: rec.repo, code: 'precondition_tip_mismatch', expected: mm.expected, actual: mm.actual, mismatches: pre.mismatches, message: `前置条件未满足：tip ${mm.actual ?? '无'} ≠ 预期 ${mm.expected}` })
            continue
          }
        }
        // r6（D-027@v1 ③ / P0）：只消费判定源——「r1 曾合入（lastMerge=merged）」不再被当作「当前交付已完整合入」。
        // pending：普通 refused（列轮次）；--force 打 tag 锚保全后放行并留 warning；unknown：普通与 --force 均拒（fail-closed）。
        const assess = assessBranchDelivery({ repoRoot: rr, rec, specBase })
        const delivery = summarizeDelivery(assess)
        const cleanupOnly = assess.state === 'fully_merged'
        if (assess.state === 'unknown') {
          // r6 审查返修 P2-2：仅「集成分支缺失但有交付记录」给显式出路——分支已不存在，交付可能已丢失；用户确认后 --force 清理账本记录（无 tag 可打）。
          // 其他 unknown basis（对象不可读/脱链/HEAD 不可解析）普通与 --force 均拒：交付内容仍可能可达，禁止丢弃证据。
          const onlyMissingBranch = !assess.branchExists && assess.unknown.length > 0 && assess.unknown.every((r) => r.basis === 'branch_missing')
          if (force && onlyMissingBranch) {
            const idx = mb.branches.indexOf(rec)
            if (idx >= 0) { mb.branches.splice(idx, 1); changed = true }
            out.warnings.push(`branch_missing_records_dropped:${rec.repo}（集成分支已不存在，账本记录经 --force 显式清理——交付内容若需找回须从 tag/备份恢复）`)
            out.dropped.push({ repo: rec.repo, deliveryMissingBranch: true, delivery })
            continue
          }
          out.refused.push({
            repo: rec.repo, code: 'delivery_unknown', delivery,
            reason: onlyMissingBranch
              ? `集成分支 ${rec.name} 已不存在但账本仍有交付记录（${assess.unknown.map((r) => `${r.childId}@${r.deliveryRoundId}`).join('、')}）——交付可能已丢失：请先从 tag/备份恢复分支或修复账本；确认可丢弃时显式 --force 清理账本记录（无 tag 锚）`
              : `交付处置状态无法确定（${(assess.reasons || []).concat(assess.unknown.map((r) => r.basis)).join('、') || 'unknown'}）——普通与 --force 均不删除；请先修复账本/集成分支对象/仓可达性`,
          })
          continue
        }
        if (assess.state === 'pending' && !force) {
          out.refused.push({
            repo: rec.repo, code: 'delivery_pending', pending: delivery.pending, delivery,
            reason: `有尚未合入默认分支的集成交付（${delivery.pending.join('、') || '无轮次记录'}${assess.unmanaged.length ? `；另有 ${assess.unmanaged.length} 个未归属提交` : ''}）——先 sync-main + merge-to-main；确需丢弃须 --force（打 tag 锚）或正式放弃审批 waive-delivery`,
          })
          continue
        }
        // r8 D-032@v1 同根因旁路：集成分支已承载过交付（state ≠ none）且已签发 delivered 轮次尚未留下当前条目
        // （r1 已合入 + r2 签发未 apply）时，assess 判 fully_merged 会放行删分支——r2 的集成目标与 r1 的 priorRounds 锚一起消失。
        // 按当前轮次交付证据拒（普通与 --force 均拒：未集成的交付不在「可丢弃」范围，须先 apply 或 invalidate/cancel 该轮次）。
        // none 态（从未 apply，分支无交付内容）保留 r6 放行语义——可 branch create 重建后 apply，零内容损失
        if (assess.state !== 'none') {
          // r8 审查返修 P3：全部 round_delivery_* 码纳入（branch_missing/parent_unresolved/ownership_*/bootstrap_stale/reuse_inconsistent 曾被过滤器静默丢弃）
          // r9：传 roots——交付提交脱链（commit_unknown）同码纳入
          const criReasons = verifyCurrentRoundIntegrated({ specBase, parentId, parentDir, repoRoots: roots }).reasons.filter((x) => x.startsWith('round_delivery_'))
          // round_delivery_missing:<id>@<r>:<repo>（无 basis 段，贪婪到行尾——仓键含冒号亦正确）/ round_delivery_commit_unknown:<id>@<r>:<repo>:<basis>
          // （basis 恒在、不含冒号，非贪婪切分）只拦本仓（他仓由该仓自己的 drop 拦）；其余 round_delivery_*（branch_missing/parent_unresolved/
          // ownership_*/bootstrap_*/reuse_inconsistent）= 账本不完整 → fail-closed 全拦
          const blocking = criReasons.filter((x) => {
            if (x.startsWith('round_delivery_missing:')) { const m = /^round_delivery_missing:[^@]+@[^:]+:(.+)$/.exec(x); return m ? m[1] === rec.repo : true }
            if (x.startsWith('round_delivery_commit_unknown:')) { const m = /^round_delivery_commit_unknown:[^@]+@[^:]+:(.+?):[^:]+$/.exec(x); return m ? m[1] === rec.repo : true }
            return true
          })
          if (blocking.length) {
            out.refused.push({
              repo: rec.repo, code: 'delivery_round_unintegrated', reasons: blocking, delivery,
              reason: `子包已签发交付轮次但尚未集成到集成分支（${blocking.join('、')}）——先 worktree apply --target-branch 交付该轮次（或 cancel/invalidate 该轮次）再 drop；--force 不可丢弃尚未集成的轮次`,
            })
            continue
          }
        }
        const forcedPending = assess.state === 'pending' && force
        if (forcedPending) out.warnings.push(`drop_forced_with_pending:${rec.repo}`)
        let tag = null
        if (force && tip) {
          const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
          tag = `sillyspec-drop-${parentId}-${rec.repo}-${ts}`
          const tr = runGitRaw(rr, ['tag', tag, tip])
          if (tr.status !== 0) { out.errors.push({ repo: rec.repo, code: 'tag_failed', message: tr.stderr.trim().slice(0, 300) }); continue }
        } else if (force && !tip) {
          out.warnings.push(`drop_tag_skipped:${rec.repo}:branch_missing`)
        }
        if (tip) {
          const dr = runGitRaw(rr, ['branch', '-D', rec.name])
          if (dr.status !== 0) { out.errors.push({ repo: rec.repo, code: 'branch_delete_failed', message: dr.stderr.trim().slice(0, 300) }); continue }
        } else {
          out.warnings.push(`branch_missing:${rec.repo}（账本有记录但分支缺失，仅删账本条目）`)
        }
        const idx = mb.branches.indexOf(rec)
        if (idx >= 0) { mb.branches.splice(idx, 1); changed = true }
        out.dropped.push({
          repo: rec.repo, ...(tag ? { tag } : {}), ...(cleanupOnly ? { cleanupOnly: true } : {}), delivery,
          ...(assess.state === 'waived' ? { deliveryWaived: true, waiver: delivery.waiver } : {}),
        })
      }
      if (changed) writeMasterBranch(parentDir, mb)
    })
  } catch (e) {
    out.errors.push({ repo: keys.join(',') || null, code: e && e.code ? e.code : 'branch_drop_failed', message: e && e.message ? e.message : String(e) })
  }
  out.ok = out.errors.length === 0 && out.refused.length === 0
  return out
}

/**
 * `master sync-children-bases --change <parentId> [--child <id>…]`（R10-d-T2 批量形态）。
 * 逐受管子包走 WorktreeManager.syncBase 同一路径并汇总；单个失败不吞。
 * @returns {Promise<{ok:boolean, children:Array<object>, errors:Array<object>}>}
 */
export async function syncChildrenBases({ cwd, specBase, parentId, childIds = null }) {
  const out = { ok: true, children: [], errors: [] }
  const parentDir = join(specBase, 'changes', parentId)
  const from = `sillyspec/master/${parentId}`
  const master = readJsonSafe(join(parentDir, 'master.json'))
  const kids = (master && master.active && Array.isArray(master.active.children)) ? master.active.children : []
  if (kids.length === 0) { out.errors.push({ childId: null, code: 'no_children', message: `master.json active.children 为空（${parentId}）` }); out.ok = false; return out }
  const { WorktreeManager } = await import('./worktree.js')
  const wm = new WorktreeManager({ cwd })
  for (const k of kids) {
    if (!k || !k.dir) continue
    if (Array.isArray(childIds) && childIds.length > 0 && !childIds.includes(k.id) && !childIds.includes(k.dir)) continue
    let r
    try { r = wm.syncBase(k.dir, { from, specBase }) } catch (e) { r = { merged: false, conflicts: [], error: e && e.message ? e.message : String(e), code: e && e.code ? e.code : 'sync_base_failed' } }
    out.children.push({ childId: k.id || null, childDir: k.dir, ...r })
    if (!r.merged) {
      out.ok = false
      out.errors.push({ childId: k.id || null, code: r.code || 'sync_base_failed', message: r.error || (Array.isArray(r.conflicts) && r.conflicts.length ? `conflicts: ${r.conflicts.join(', ')}` : 'sync-base 失败') })
    }
  }
  return out
}

export { verifyPreconditions, advanceDefaultBranch }
