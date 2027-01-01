/**
 * run/complete-handlers.js（W6 Step5 从 run.js 抽出）。
 *
 * completeStep 的子 handler + archive 收尾（自洽叶子模块，仅被 completeStep 调用）：
 *   - handleArchiveConfirmStep：archive「确认归档」步骤 --confirm 门控 + 推荐文档校验
 *   - handlePlanGeneratePlanStep：plan「generate_plan」完成后动态插入 coordinator + postcheck 步骤
 *   - handleScanProjectListStep：scan step 2 完成后注册扫描项目（用 sanitizeProjectName/validateParsedProjects）
 *   - archiveChangeDirectory：归档移动变更目录（移动前所有权硬校验 + 未 apply 交付面门（--skip-apply 留痕）+ 6 处 process.exit(1) + worktree 清理；handleArchiveConfirmStep 内部调用）
 *     srcDir 缺失时走 findAlreadyArchivedDir 幂等自愈（issue archive-stage-physical-tracking-desync）；
 *     archiveChangeDirectory + findAlreadyArchivedDir 已 export 供 test 直接 import
 *   - sanitizeProjectName / validateParsedProjects：项目名清洗 + 列表校验纯函数（handleScanProjectListStep 专用）
 *   - assertWaveTasksComplete：execute「Wave N 执行」步骤 --done 前的完成度门（task-08 / FR-12——
 *     本 Wave 任一 task 的 tasks.md checkbox 未勾 → exit 1；completeStep 在 status='completed' 赋值前
 *     调用，异常 fail-open），实现收拢文件尾（同知识闭环段先例）
 *
 * 安全锚：run.js 始终 barrel。3 handler 由 run.js import 回来；sanitizeProjectName + validateParsedProjects
 * 被 test 直接 import（run-sanitize-project-name / run-scan-project-parse），run.js barrel re-export 契约保留。
 * 4 目标 handler 无 test 直接 import；archiveChangeDirectory + findAlreadyArchivedDir 供自愈 test 直接 import，无需 barrel re-export。completeStep（Step7 搬）将把 import 行带走。
 *   - 知识闭环收尾渲染（2026-09-14-knowledge-loop-close task-03）：归类提议（quick --done 进程内
 *     outputText 根因 × matchKnowledge）+ knowledge-baseline 棘轮（quick/archive 双宿主）+ archive
 *     抽审清单（近 7 天 classify 审计）；countUncategorizedEntries / checkKnowledgeBaselineRatchet /
 *     extractQuickCauseField export 供 test/knowledge-baseline.test.mjs 直接 import（实现收拢文件尾）。
 *
 * 路径修正（相对 src/run/）：
 *   - resolveChangeDir 从 './shared.js'；renameSyncRetry 从 '../fs-atomic.js'
 *   - 动态 import './stages/plan.js' / './worktree.js' → '../'（src/ 下，退一层；真环依赖保留动态）
 *   - 删除 archiveChangeDirectory 内死代码 `const { renameSync } = await import('fs')`（renameSync 解构未用，实际走 renameSyncRetry）
 *
 * archiveChangeDirectory 的 6 处 process.exit 全 exit(1)：5 个顶层 guard 直接终止；L1325 在 catch 内主动 exit
 * （非被外层吞）；process.exit 不可被 try 捕获 → 搬迁行为完全等价。
 */
import { basename, dirname, join, resolve, relative, isAbsolute } from 'node:path'
import { runtimeStatePath, runtimeStateFileNames } from '../runtime-paths.js'
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, unlinkSync, rmSync, appendFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { renameSyncRetry, writeAtomicSync } from '../fs-atomic.js'
import { gitQuiet } from '../git-helper.js'
import { resolveChangeDir, resolveQuickSessionsDir, safeGit, auditQuickCompletion, triggerSync, isQuickMetadata, isQuicklogFileLineNoise, resolveRuntimeRoot, collectOtherQuickSessionDeclarations, mergeQuickBoundaryFiles, QUICK_SID_RE, isPlaceholderProjectName, resolveProjectName } from './shared.js'
import { detectConcurrentChanges, formatConcurrentWarning, resolveConcurrentAnchor } from './concurrent-detect.js'
import { readDocTrackingFromRepo } from '../config-schema.js'
import { SCAN_STATUS, POINTER_STATUS } from '../constants.js'
import { printQuickAuditReview, runQuickTestLintGate, printQuickTestLintGate, buildGateAuditNote } from './quick-audit.js'
import { validateQuickResult, allocateQuicklogEntry, appendQuicklogEntryWithId, findQuicklogEntry, completeQuicklogEntry, extractTitleFromResult, parseFileNotes, getQuickFileNotes, countQuicklogEntries, collectGuardReservedQuicklogIds } from '../quicklog.js'
import { getRule } from '../stage-contract-spec.js'
import { archiveDestDirName } from '../stage-contract.js'
import { collectNumstatByPath } from '../scope-audit.js'
import { recordFrictionEvent, consumeFrictionHint } from '../friction-tally.js'
import { mergeFrictionEntrySync } from '../friction-ledger.js'
import { resolveSessionIdentity } from '../progress.js'
// ql-20260915-001 修复④：chunkPaths（argv 分批）供归档窄化 add / minePaths 精确补暂存用。
// 无环：worktree-apply 静态闭包（worktree/task-review/quicklog 等）不引本文件；既有
// withMainRepoLock 走动态 import 是归档链防环的历史形态，chunkPaths 纯函数无此约束。
// checkDbScriptDeclarationGate（task-04 / FR-05）同排静态引入：门函数自身纯文件集 ×
// 文本声明对账（verify-probes 文法经 worktree-apply 顶层动态绑定），同样无环约束。
import { chunkPaths, checkDbScriptDeclarationGate } from '../worktree-apply.js'
import { parseModulePathsSubset } from '../decision-distill.js'
import { parseUncategorizedEntries } from '../knowledge-classify.js'
import { withStrictLock } from '../delivery-lock.js'
import { readBoundaryFreezeState } from '../delivery-canonical.js'
import { identifyManagedRelation, readMaster } from '../master-manifest.js'
import { verifyDeliveriesDisposed } from '../master-branch-ops.js'
import { inspectChildren, collectRelationConflicts, checkJointReportRefs, preservedQaPathFor, validateJointRecord, verifyParentQaCurrent, childEvidenceCoverage, resolveCurrentExecuteQa } from '../master-status.js'

/**
 * micro 极简变更子包归档证据（2026-12-21-micro-spec-core）：归档 flow-state mode: micro 时，
 * 交付证据 = tasks.md + close-receipt.md（+ flow-state / change-patch），无三件规格文档。
 * 返回 { isMicro, issues }（纯读；非 micro 恒 { isMicro: false, issues: [] }）。
 */
export function inspectMicroChildArchiveEvidence({ baseDir } = {}) {
  let stText = ''
  try { stText = readFileSync(join(baseDir, 'flow-state.yaml'), 'utf8') } catch { return { isMicro: false, issues: [] } }
  const isMicro = /^mode:\s*micro\s*$/m.test(stText)
  if (!isMicro) return { isMicro: false, issues: [] }
  const issues = []
  if (!existsSync(join(baseDir, 'tasks.md'))) issues.push('child_evidence_missing:tasks.md')
  return { isMicro, issues }
}

/**
 * 清洗项目名：只保留 ASCII 字母/数字/横线/下划线/点，过滤中文和特殊字符。
 * - 必须含至少一个字母（拒绝纯数字 "0"/"7"/"07"，避免脏项目名落盘 projects/）
 * - 长度必须 ≥ 2（拒绝单字符 "a"/"0"）
 * @param {string} name - 原始项目名候选
 * @returns {string | null} 合法项目名或 null（拒绝）
 */
export function sanitizeProjectName(name) {
  if (!name) return null
  const clean = String(name).replace(/[^a-zA-Z0-9_\-.]/g, '').trim()
  if (!clean) return null
  if (!/[a-zA-Z]/.test(clean)) return null    // 纯数字/符号拒绝（"0"/"7"/"07"）
  if (clean.length < 2) return null           // 单字符拒绝（"a"/"0"）
  return clean
}
/**
 * 校验从 step 2 解析出的项目列表。
 * 不通过则不落盘 projects/*.yaml。
 *
 * @param {Array<{id: string, path?: string}>} projects - 项目列表（含可选 path）
 * @param {string} sourceRoot - 源码根目录，用于 path 安全校验
 */
export function validateParsedProjects(projects, sourceRoot) {
  const errors = []
  if (!projects || projects.length === 0) {
    return { ok: false, errors: ['项目列表为空'] }
  }
  if (projects.length > 10) {
    return { ok: false, errors: [`项目数量 ${projects.length} 超过上限 10，疑似误解析`] }
  }
  const safeRoot = resolve(sourceRoot)
  const seen = new Set()
  for (const proj of projects) {
    const id = proj.id || proj
    if (seen.has(id)) {
      errors.push(`重复项目名: ${id}`)
    }
    seen.add(id)
    // slug 合法性：只允许 a-z 0-9 _ - .，长度 2-64
    if (!/^[a-zA-Z][\w\-.]{1,63}$/.test(id)) {
      errors.push(`项目名 "${id}" 不合法（需 slug 格式：字母开头，只含 a-zA-Z0-9_-., 长度 2-64）`)
    }
    // path 安全校验（如果提供了 path）
    if (proj.path) {
      if (proj.path.includes('..')) {
        errors.push(`项目 "${id}" 的 path 包含 .. ，拒绝越界`)
      } else {
        const absPath = resolve(safeRoot, proj.path)
        const rel = relative(safeRoot, absPath)
        if (rel.startsWith('..') || isAbsolute(rel)) {
          errors.push(`项目 "${id}" 的 path "${proj.path}" 解析后超出 source_root`)
        }
        if (!existsSync(absPath)) {
          errors.push(`项目 "${id}" 的 path "${proj.path}" 不存在`)
        }
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, errors: [] }
}
/**
 * 在 changes/archive/ 下查找变更 <changeName> 是否已被归档（archive 脱钩自愈用）。
 *
 * 归档目录名 = 原变更名（直接移入 archive/，不重命名）。
 * 精确匹配 + 要求目录含 plan.md（归档必备产物，防止同名巧合误判）。
 * issue: archive-stage-physical-tracking-desync。
 *
 * @param {string} archiveDir - changes/archive 绝对路径
 * @param {string} changeName - 变更名（currentChange）
 * @returns {string|null} 命中的归档目录绝对路径，无则 null
 */
export function findAlreadyArchivedDir(archiveDir, changeName) {
  if (!existsSync(archiveDir)) return null
  let entries
  try {
    entries = readdirSync(archiveDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  } catch {
    return null
  }
  // 精确原名命中
  const exact = entries.find((e) => e === changeName && existsSync(join(archiveDir, e, 'plan.md')))
  if (exact) return join(archiveDir, exact)
  return null
}

/**
 * reviewedFiles[0] → 归属变更名。契约为 `changes/<change>/<doc>`（stage-review.js
 * getLatestStageReviewRunId）。取 `changes/` 后第一路径段精确相等——`includes('changes/'+name+'/')`
 * 会让短名 login 命中 2026-08-01-login（坑 marker-suffix-overmatch 同类）。
 * @returns {string|null}
 */
function ownerFromReviewedFiles(reviewedFiles) {
  const r0 = Array.isArray(reviewedFiles) ? String(reviewedFiles[0] || '') : ''
  const m = r0.replace(/\\/g, '/').match(/(?:^|\/)changes\/([^/]+)\//)
  return m ? m[1] : null
}

/**
 * 归档后按 change 精确回收 .runtime 取证（ql-20260908-005-7549）。
 *
 * 调用时点：handleArchiveConfirmStep 已把 reconcile/apply-pathspec 吃进 delta.md 之后
 * （fail-soft 生成失败也不阻断——变更已终态，runtime 取证无读者）。自愈归档 / quick 轻量
 * 归档 / change-delete 无 delta 同样可删。
 *
 * 归属 fail-closed（禁 mtime 猜、禁后缀匹配）：
 *   state/ 全家族散文件 + 根目录同名兜底（runtime-paths.js runtimeStateFileNames 唯一清单：
 *   draft-ledger / watcher 三件套 / test 台账 / ceremony 档位 / 冲突标记 / marker 等，
 *   含 apply-pathspec-<change>.txt、prompt-inject-<change>.json 两个历史登记家族）
 *   execute-runs/<runId>/ 仅当 `change` 戳全等（无戳旧 run 留下，不按覆盖度启发式删）
 *   stage-reviews/<dir>/ 仅当 review.json reviewedFiles 首段 === changeName
 *   verify-runs/<ts>/ 仅当目录内 JSON 的 change 字段集合 size=1 且等于本变更
 * 本轮不扩 endpoint-baselines / contract-artifacts / last-delta.json。
 *
 * fail-open：卫生动作失败不抛，返回 { ok:true }。
 *
 * 台账兜底滚动（2026-09-15-tax-governance FR-02）：删 friction tally 前读残余
 * events[type].count（X-10：tally 结构 events:{type:{count,lastAt}}，无 counts 字段）merge
 * 进 <runtimeRoot>/friction-ledger.json 同 change 条目并落 archivedAt——verify 收尾 consume
 * 已滚主账，此处只兜残余（tally 缺失/全零/坏 JSON 跳过，归档照常）。走 mergeFrictionEntrySync
 * （同步契约：既有 {ok,removed} 消费方与测试直调，拿不了 async 锁；无锁读改写并发丢失按
 * design R-02 P3 容忍）。台账写失败 fail-soft 只反映在 ledgerAppend:false，不抛不阻断归档。
 *
 * @param {string} runtimeRoot
 * @param {string} changeName
 * @returns {{ ok: true, removed: number, ledgerAppend: boolean }}
 */
export function pruneArchivedChangeRuntime(runtimeRoot, changeName) {
  if (!runtimeRoot || !changeName || !existsSync(runtimeRoot)) return { ok: true, removed: 0, ledgerAppend: false }
  let removed = 0
  let ledgerAppend = false
  const gone = (p, recursive = false) => {
    try {
      if (recursive) rmSync(p, { recursive: true, force: true })
      else unlinkSync(p)
      removed++
    } catch { /* 单份失败不连坐，下次归档/删变更再收 */ }
  }

  // 2026-10-18 布局分层：per-change 散文件全部落 state/，回收名单从三家族扩到全家族
  // （runtime-paths.js STATE_FAMILIES 唯一清单源，禁 glob 的精确名形态不变）。
  // 每个精确名试双路径：state/（新布局）+ 根目录（未迁移旧仓/混版本迟到文件兜底——
  // 迁移幂等收敛后根路径命中恒为零）。friction-tally 删前残余滚台账语义保留（见函数头）。
  try {
    for (const name of runtimeStateFileNames(changeName)) {
      for (const p of [runtimeStatePath(runtimeRoot, name), join(runtimeRoot, name)]) {
        try {
          if (!existsSync(p)) continue
          if (name === `friction-tally-${changeName}.json`) {
            const merged = mergeFrictionEntrySync(runtimeRoot, {
              change: changeName,
              counts: residualFrictionCounts(p),
              archivedAt: new Date().toISOString(),
            })
            ledgerAppend = !!(merged && merged.ok && !merged.skipped)
          }
          gone(p)
        } catch { /* 单路径失败不连坐 */ }
      }
    }
  } catch {}

  try {
    const execDir = join(runtimeRoot, 'execute-runs')
    if (existsSync(execDir)) {
      for (const runId of readdirSync(execDir)) {
        const stampFile = join(execDir, runId, 'change')
        if (!existsSync(stampFile)) continue
        let stamp = ''
        try { stamp = readFileSync(stampFile, 'utf8').trim() } catch { continue }
        if (stamp !== changeName) continue
        gone(join(execDir, runId), true)
      }
    }
  } catch {}

  try {
    const srDir = join(runtimeRoot, 'stage-reviews')
    if (existsSync(srDir)) {
      for (const entry of readdirSync(srDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const rjPath = join(srDir, entry.name, 'review.json')
        if (!existsSync(rjPath)) continue
        let owner = null
        try {
          const rj = JSON.parse(readFileSync(rjPath, 'utf8'))
          owner = ownerFromReviewedFiles(rj.reviewedFiles)
        } catch { continue }
        if (owner !== changeName) continue
        gone(join(srDir, entry.name), true)
      }
    }
  } catch {}

  try {
    const vrDir = join(runtimeRoot, 'verify-runs')
    if (existsSync(vrDir)) {
      for (const entry of readdirSync(vrDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const dir = join(vrDir, entry.name)
        let files = []
        try { files = readdirSync(dir).filter(f => f.endsWith('.json')) } catch { continue }
        const owners = new Set()
        for (const f of files) {
          try {
            const data = JSON.parse(readFileSync(join(dir, f), 'utf8'))
            if (data && typeof data.change === 'string' && data.change) owners.add(data.change)
          } catch { /* 单文件坏 JSON 跳过，不据此猜归属 */ }
        }
        if (owners.size === 1 && owners.has(changeName)) gone(dir, true)
      }
    }
  } catch {}

  return { ok: true, removed, ledgerAppend }
}

/**
 * 残余摩擦计数读取（tax-governance FR-02 prune 兜底用）：tally 的 events 结构是
 * { type: { count, lastAt } }（X-10——无 counts 字段），转成 mergeFrictionEntry 认的
 * counts 平面映射（只收三枚举类型且 count>0，与 consumeFrictionHint 的 counts 形态一致）。
 * 文件缺失/坏 JSON/脏型 → {}（跳过入账，归档照常）。
 */
function residualFrictionCounts(tallyPath) {
  try {
    const raw = JSON.parse(readFileSync(tallyPath, 'utf8'))
    const events = raw && typeof raw === 'object' && raw.events && typeof raw.events === 'object' && !Array.isArray(raw.events) ? raw.events : {}
    const counts = {}
    for (const type of ['gate_rollback', 'verify_run_failed', 'review_rejected']) {
      const n = Number(events[type] && events[type].count)
      if (Number.isFinite(n) && n > 0) counts[type] = n
    }
    return counts
  } catch {
    return {}
  }
}

/**
 * 归档时清理可能残留的 worktree（execute 自动清理未走到 / 有未 apply 变更被遗弃）。
 * 安全策略：有未 apply 变更时保留 worktree 并警告，避免误删用户未应用的代码。
 * 同时清理该变更的 execute / stage-review runId marker（只写不删的累积物，
 * 见 stage.js execute 启动固定 executeRunId / stage-review.js stageReviewMarkerPath）
 * 以及归档后无读者的 runtime 取证（pruneArchivedChangeRuntime）。
 * 从 archiveChangeDirectory 抽出，供正常归档 + 自愈归档复用。
 */
export async function archiveWorktreeCleanup(cwd, archiveChangeName, specBase, platformOpts = {}) {
  // ── 清理 runId marker：execute（current-execute-run-id-<change>）与 stage-review
  //    （current-stage-review-run-id-<stage>-<change>）。marker 只服务 execute→verify→archive
  //    期间，归档后无读者；不删则 .runtime 随变更数无限累积。runtimeRoot 解析同写入侧
  //    （resolveRuntimeRoot 锚主仓），避免平台模式清理错位置。
  try {
    const runtimeRoot = resolveRuntimeRoot(platformOpts, specBase)
    if (existsSync(runtimeRoot)) {
      // stage-review marker 精确匹配（坑 marker-suffix-overmatch）：marker 名是
      // current-stage-review-run-id-<stage>-<change>，按 endsWith('-'+change) 后缀匹配会在归档
      // 手工短名变更（如 login）时误删自动日期前缀变更（2026-08-01-login 天然以 '-login' 结尾）
      // 的 marker。stage 集合与写入侧 stageReviewMarkerPath 的调用方一致。
      // verify 已退役（2026-11-26-verify-stage-retire）——marker 清理集合随四阶段收缩
      const REVIEW_STAGES = ['brainstorm', 'plan', 'execute', 'archive']
      // 2026-10-18 布局分层后 marker 落 state/；根目录扫描保留为旧布局兜底（迁移幂等收敛）
      const markerDirs = [join(runtimeRoot, 'state'), runtimeRoot]
      let markerCleaned = 0
      for (const markerDir of markerDirs) {
        let names = []
        try { names = readdirSync(markerDir) } catch { continue }
        const markers = names.filter((f) =>
          f === `current-execute-run-id-${archiveChangeName}` ||
          REVIEW_STAGES.some(st => f === `current-stage-review-run-id-${st}-${archiveChangeName}`),
        )
        for (const m of markers) {
          try { unlinkSync(join(markerDir, m)); markerCleaned++ } catch {}
        }
      }
      if (markerCleaned > 0) {
        console.log(`🧹 归档清理 ${markerCleaned} 个 runId marker（execute/stage-review）`)
      }
      // 取证回收必须在下方 worktree 块的 `if (!meta) return` 之前：无 meta 早退是常态
      // （apply 已 cleanup），漏接就会让 execute-runs/verify-runs 继续按变更数累积。
      const pruned = pruneArchivedChangeRuntime(runtimeRoot, archiveChangeName)
      if (pruned.removed > 0) {
        console.log(`🧹 归档回收 ${pruned.removed} 项 runtime 取证（execute-runs/stage-reviews/verify-runs/apply-pathspec/prompt-inject，按 change 精确匹配）`)
      }
    }
  } catch (e) {
    console.warn(`⚠️  归档 runId marker 清理失败（不阻断归档）: ${e.message}`)
  }
  try {
    const { WorktreeManager } = await import('../worktree.js')
    const wm = new WorktreeManager({ cwd })
    const meta = wm.getMeta(archiveChangeName)
    if (!meta) {
      // 无 meta 兜底（坑 archive-cleanup-orphan-physical-dir，2026-08-21 实证）：meta 已被先行
      // 流程注销（apply 自动 cleanup / doctor 幽灵清理）时此前直接 return——若物理目录因中途
      // 失败残留下就是孤儿（无 meta=无锚定基准，残留即孤儿）。force 清理（幂等：什么都不存在
      // 时 cleanup 返回 skipped 零副作用）。
      const orphan = wm.cleanup(archiveChangeName, { force: true })
      if (orphan.result === 'cleaned' || orphan.result === 'force-cleaned' || orphan.result === 'partial') {
        console.log(`🧹 归档清理孤儿 worktree 残留（meta 已注销）: ${archiveChangeName}${orphan.residual?.length ? '（残留: ' + orphan.residual.join('; ') + '）' : ''}`)
      }
    } else {
      const check = meta.mode !== 'in-place-fallback' ? wm.hasUnappliedChanges(archiveChangeName) : { hasChanges: false }
      if (check.hasChanges) {
        console.warn(`⚠️  归档时 worktree 仍有 ${check.changedFiles.length} 个未 apply 变更，保留 worktree`)
        console.warn(`   确认不需要后手动清理: sillyspec worktree cleanup ${archiveChangeName} --force`)
      } else {
        const cleanResult = wm.cleanup(archiveChangeName)
        if (cleanResult.residual?.length > 0) {
          console.warn(`⚠️  归档 worktree 清理残留: ${cleanResult.residual.join('; ')}`)
          console.warn(`   手动处理: sillyspec worktree cleanup ${archiveChangeName} --force`)
        }
      }
    }
  } catch (e) {
    console.warn(`⚠️  归档 worktree 清理失败（不阻断归档）: ${e.message}`)
  }
  // ── 跨仓兜底（坑 cross-wt-ghost-metadata 缺口②，fire-equipment 2026-10-10 实证）：此前
  //    归档链只清主仓，跨仓 worktree 清理只挂在 apply/execute reset/手工 cleanup 四个时机，
  //    归档作为最后一道收口不补刀——apply 侧任何一次 partial，跨仓注册/目录就永久滞留。
  //    此处对齐主仓语义收口：force=false（有未 apply 交付的跨仓仓保留并警告），幂等，fail-open
  //    不阻断归档。目录不在的幽灵注册由 cleanupCrossWorktrees 双清复核兜（缺口①），doctor
  //    --prune-cross-worktrees 是终网（缺口③）。──
  try {
    const { cleanupCrossWorktrees } = await import('../worktree-cross.js')
    const cross = cleanupCrossWorktrees({ cwd, changeName: archiveChangeName, specBase, force: false })
    for (const r of cross.results) {
      if (r.result === 'cleaned') {
        console.log(`🧹 归档兜底清理跨仓 worktree（${r.repoKey}）: ${(r.details || []).join('; ')}`)
      } else if (r.result === 'partial') {
        console.warn(`⚠️  归档跨仓 worktree 清理 partial（${r.repoKey}）: ${(r.details || []).join('; ')}`)
        console.warn(`   处理: sillyspec worktree cleanup ${archiveChangeName} --force（有交付需 apply）或 sillyspec doctor --prune-cross-worktrees（悬空注册）`)
      }
    }
  } catch (e) {
    console.warn(`⚠️  归档跨仓 worktree 兜底清理失败（不阻断归档）: ${e.message}`)
  }
}

/**
 * 提取 module-impact.md「更新结果」表中的未清文档同步死信行（债单 D-5）。
 *
 * 只在「## 更新结果」段内扫描表格行（| 分隔），状态判定取**末列** trim 后精确匹配
 * pending / 待办 / 未同步 / not-done（大小写不敏感）。不做全文 grep——
 * sync_manual_get_pending / pending_review / pending-leases 等代码标识符出现在
 * 矩阵摘要列是合法内容，不能误报（实证：archive 全量扫描唯一死信形态是末列 pending）。
 *
 * 纯函数：无 fs/git 调用，export 供 test 直接 import。
 * @param {string} content module-impact.md 全文（CRLF/LF 均容）
 * @returns {string[]} 死信行原文（去首尾空白），空数组 = 无死信
 */
export function extractPendingDocSyncRows(content) {
  if (!content || typeof content !== 'string') return []
  const normalized = content.replace(/\r\n/g, '\n')
  const sectionStart = normalized.search(/^#{2,3}\s*更新结果\s*$/m)
  if (sectionStart === -1) return []
  // 跳过标题行本身（matchFirstLine 吃掉标题），再找下一个章节边界
  const titleMatch = normalized.slice(sectionStart).match(/^#{2,3}\s*更新结果\s*$/m)
  const bodyStart = sectionStart + titleMatch[0].length
  const afterTitle = normalized.slice(bodyStart)
  const nextSection = afterTitle.search(/^#{1,3}\s/m)
  const section = nextSection === -1 ? afterTitle : afterTitle.slice(0, nextSection)
  const PENDING_STATUSES = new Set(['pending', '待办', '未同步', 'not-done', 'todo'])
  const rows = []
  for (const line of section.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|')) continue
    const cells = trimmed.split('|').map(c => c.trim())
    // split 首尾产生空串（行首行尾的 |），真实单元格在中间；末列 = 最后一个非空单元格之后
    // 表格行结构 | 模块文档 | 操作 | 状态 | → cells = ['', '模块文档', '操作', '状态', '']
    const lastCell = cells[cells.length - 1]
    if (lastCell === '' && cells.length >= 2) cells.pop()
    const statusCell = cells[cells.length - 1]
    if (statusCell && PENDING_STATUSES.has(statusCell.toLowerCase())) rows.push(trimmed)
  }
  return rows
}

/**
 * module-impact.md pending 死信一键回填（2026-10-07-flow-friction-batch3 task-04）：verify 硬拦
 * 「更新结果」表 pending/待办行后，agent 实测写一次性 node 脚本批量回填——CLI 化。语义对齐
 * 文件内规则行「确定不同步的行改 skipped 并在操作列写明原因」：状态列 pending/待办→skipped，
 * --reason 追加进操作列（`——skipped：<reason>`）；done/其余状态行与表外内容逐字不动；幂等
 * （无 pending 行时零写盘）。与 extractPendingDocSyncRows 同一节段解析口径（不二算规则集）。
 * @param {string} mdPath module-impact.md 路径
 * @param {{ reason?: string }} opts reason 追加进操作列的一句话原因（缺省只翻状态）
 * @returns {{ filled: number, ok: boolean, error?: string }} filled=回填行数；ok=false 时 error 带原因
 */
export function fillModuleImpactSkipped(mdPath, { reason = '' } = {}) {
  let content
  try { content = readFileSync(mdPath, 'utf8') } catch (e) {
    return { filled: 0, ok: false, error: `module-impact.md 不可读：${mdPath}（${e && e.message ? e.message : e}）` }
  }
  const normalized = content.replace(/\r\n/g, '\n')
  const sectionStart = normalized.search(/^#{2,3}\s*更新结果\s*$/m)
  if (sectionStart === -1) return { filled: 0, ok: false, error: 'module-impact.md 无「更新结果」小节——无可回填行（先核对文件是否为骨架未填形态）' }
  const titleMatch = normalized.slice(sectionStart).match(/^#{2,3}\s*更新结果\s*$/m)
  const bodyStart = sectionStart + titleMatch[0].length
  const afterTitle = normalized.slice(bodyStart)
  const nextSection = afterTitle.search(/^#{1,3}\s/m)
  const section = nextSection === -1 ? afterTitle : afterTitle.slice(0, nextSection)
  const sectionEnd = nextSection === -1 ? normalized.length : bodyStart + nextSection
  const PENDING_STATUSES = new Set(['pending', '待办', '未同步', 'not-done', 'todo'])
  let filled = 0
  const newSection = section.split('\n').map((line) => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|')) return line
    const cells = trimmed.split('|').map(c => c.trim())
    const lastCell = cells[cells.length - 1]
    if (lastCell === '' && cells.length >= 2) cells.pop()
    const statusCell = cells[cells.length - 1]
    if (!statusCell || !PENDING_STATUSES.has(statusCell.toLowerCase())) return line
    filled++
    // 结构 | 目标 | 操作 | 状态 | → cells ['', 目标, 操作, 状态]；操作列 = 倒数第二格
    if (cells.length >= 3 && reason) {
      cells[cells.length - 2] = `${cells[cells.length - 2]}——skipped：${reason}`
    }
    cells[cells.length - 1] = 'skipped'
    // 重拼保留「| a | b | c |」空格形态（cells[0] 是行首 | 产生的空串）；行首缩进对齐原行
    const indent = line.slice(0, line.indexOf('|'))
    return `${indent}| ${cells.slice(1).join(' | ')} |`
  }).join('\n')
  if (filled === 0) return { filled: 0, ok: true }
  const next = normalized.slice(0, bodyStart) + newSection + normalized.slice(sectionEnd)
  try {
    writeFileSync(mdPath, next, 'utf8')
    return { filled, ok: true }
  } catch (e) {
    return { filled: 0, ok: false, error: `回填写盘失败：${e && e.message ? e.message : e}` }
  }
}

/**
 * 提取 module-impact.md「更新结果」表中的已完成（done）行声明的目标文档路径（债单 D-4 窄口径）。
 *
 * done 行首列是目标标识：`modules/<id>.md`（模块卡片）、`_module-map.yaml`（映射索引）、
 * `.sillyspec/docs/<project>/modules/<f>.md`（含仓库前缀的全路径）等。本函数提取首列里
 * 能解析出的文档路径 token，供调用方校验文件存在性——声明 done 但目标文件不存在 = 假申报。
 *
 * 提取规则（保守，宁可漏报不误报）：
 *   - 首列以反引号包裹或裸写的 `.md`/`.yaml` 结尾路径 token（含路径分隔符 /）
 *   - `modules/<id>.md` 相对写法解析为 `<specBase>/docs/<project>/modules/<id>.md`——但 project
 *     归属需读 _module-map，此处只返回原样 token，路径解析留给调用方（有 specBase 上下文）
 *   - `_module-map.yaml` 裸名跳过（存在性由 map 本身保证，且各项目都有）
 *
 * 纯函数：无 fs/git 调用，export 供 test 直接 import。
 * @param {string} content module-impact.md 全文
 * @returns {string[]} done 行声明的文档路径 token（去重）
 */
export function extractDoneDocTargets(content) {
  if (!content || typeof content !== 'string') return []
  const normalized = content.replace(/\r\n/g, '\n')
  const sectionStart = normalized.search(/^#{2,3}\s*更新结果\s*$/m)
  if (sectionStart === -1) return []
  const titleMatch = normalized.slice(sectionStart).match(/^#{2,3}\s*更新结果\s*$/m)
  const bodyStart = sectionStart + titleMatch[0].length
  const afterTitle = normalized.slice(bodyStart)
  const nextSection = afterTitle.search(/^#{1,3}\s/m)
  const section = nextSection === -1 ? afterTitle : afterTitle.slice(0, nextSection)
  const targets = new Set()
  for (const line of section.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|')) continue
    const cells = trimmed.split('|').map(c => c.trim())
    if (cells.length >= 2) cells.pop() // 行尾空 cell
    const statusCell = cells[cells.length - 1]
    if (!statusCell || statusCell.toLowerCase() !== 'done') continue
    // 首个非空 cell（跳过 split 产生的行首空串）
    const firstCell = cells.slice(1).find(c => c !== '') || ''
    // 从首列提取 .md/.yaml 结尾且含 / 的路径 token（modules/x.md 或 a/b/c.yaml）；
    // 反引号包裹优先，裸写次之。_module-map.yaml 无 / 跳过（见 docstring）。
    const m = firstCell.match(/`([^`]*\.(?:md|yaml))`/) || firstCell.match(/(^|\s|（)([\w./-]+\/[\w./-]*\.(?:md|yaml))/)
    if (m) {
      const token = (m[2] !== undefined && m[2] !== null && m[1] !== '`') ? m[2] : m[1]
      if (token && !token.endsWith('_module-map.yaml')) targets.add(token)
    }
  }
  return [...targets]
}

/**
 * 归档 docs 侧窄化 add 的目标解析：module-impact「更新结果」done 行 token → 仓相对 POSIX 路径
 * （ql-20260915-001 修复④，坑 archive-git-add-sweeps-parallel-docs：2026-09-14 实证归档自动
 * git add 用目录级 pathspec .sillyspec/docs/ 把并行会话同目录未提交文件夹带进共享暂存区）。
 *
 * 解析规则（与 extractDoneDocTargets 的 token 形态对齐，保守宁漏勿误扫）：
 *   - `.sillyspec/docs/...` 全路径 token → 相对 cwd 解析，存在才收
 *   - `modules/<id>.md` 相对写法（module-impact 骨架的规范形态）→ 扫 <specBase>/docs/ 下各
 *     project 目录的 modules/<id>.md——project 归属不猜单值，多项目同名命中各自收（仍是
 *     确定性文件级，不回退目录级）
 *   - 其他形态 / 仓库外（relative 出 ..） / 不存在 → 跳过
 *
 * 纯函数（只读 fs），export 供 test 直接 import。
 * @param {string} cwd 仓库根
 * @param {string} specBase .sillyspec 绝对路径
 * @param {string[]} tokens extractDoneDocTargets 产物
 * @returns {string[]} 仓相对 POSIX 路径（去重）
 */
export function resolveArchiveDocAddPaths(cwd, specBase, tokens) {
  const out = new Set()
  const pushIfExists = (abs) => {
    try {
      if (abs && existsSync(abs)) {
        const rel = relative(cwd, abs).replace(/\\/g, '/')
        if (rel && !rel.startsWith('..')) out.add(rel)
      }
    } catch { /* 单 token 解析失败跳过（不收即不误 add） */ }
  }
  for (const t of (Array.isArray(tokens) ? tokens : [])) {
    if (!t || typeof t !== 'string') continue
    const norm = String(t).replace(/\\/g, '/')
    if (norm.startsWith('.sillyspec/docs/')) {
      pushIfExists(resolve(cwd, norm))
      continue
    }
    const m = /^modules\/(.+\.md)$/.exec(norm)
    if (m) {
      const docsDir = join(specBase, 'docs')
      if (!existsSync(docsDir)) continue
      let projEntries
      try { projEntries = readdirSync(docsDir, { withFileTypes: true }) } catch { continue }
      for (const proj of projEntries) {
        if (!proj.isDirectory()) continue
        pushIfExists(join(docsDir, proj.name, 'modules', m[1]))
      }
    }
  }
  return [...out]
}

/**
 * 归档源侧移动补暂存（坑 archive-stage-claim，2026-10-06-module-map-list-leak 收口实测发现）。
 *
 * safeGit 契约是返回 {value, error} 不抛错——此前调用方忽略返回值无条件打成功提示，add 失败
 * （index.lock 竞态等）时「已补暂存 N 项」假成功、暂存面实际缺项（实测声称 1 项暂存面为空，
 * 靠核对暂存面纪律兜住后手工补提交）。本助手逐批 add 并校验 error，失败明细返回给调用方
 * 择路打印（fail-soft：不抛错不阻断归档链，幂等 add 重跑同值）。
 *
 * @param {{ cwd: string, paths: string[] }} opts paths 已按本变更目录名过滤的精确 pathspec
 * @returns {{ ok: boolean, count: number, failures: Array<{ path: string, error: string }> }}
 */
export function stageArchiveSourceSideMoves({ cwd, paths }) {
  const failures = []
  let count = 0
  for (const batch of chunkPaths(paths)) {
    const r = safeGit(cwd, ['add', '--', ...batch])
    if (r && r.error) {
      for (const p of batch) failures.push({ path: p, error: r.error })
    } else {
      count += batch.length
    }
  }
  return { ok: failures.length === 0, count, failures }
}

/**
 * 补暂存结果文案（成功=既有提示逐字不变；失败=⚠️ 告警含失败路径与 error 首行 + 手工兜底指引；
 * 空清单零文案）。独立导出供测试断言两半（返回值与文案），打印决策归调用方。
 * @param {{ ok: boolean, count: number, failures: Array<{ path: string, error: string }> }} r
 * @returns {string}
 */
export function renderStageSourceSideMovesMessage(r) {
  if (!r || r.count === 0 && (!r.failures || r.failures.length === 0)) return ''
  if (r.ok) return `🧾 已补暂存本变更归档的源侧移动（${r.count} 项，归档成单次原子提交）`
  const lines = [`⚠️ 补暂存本变更归档的源侧移动失败（${r.failures.length} 个路径，成功 ${r.count} 项）——暂存面可能缺项，归档提交前请核对 git diff --cached --name-only：`]
  for (const f of r.failures.slice(0, 10)) lines.push(`   - ${f.path}（${f.error}）`)
  if (r.failures.length > 10) lines.push(`   … 共 ${r.failures.length} 个`)
  lines.push(`   手工兜底：git add -- <上述路径> 后重跑收口命令（归档子步幂等续）`)
  return lines.join('\n')
}

/**
 * 归档收尾的窄化 git add（ql-20260915-001 修复④，坑 archive-git-add-sweeps-parallel-docs）。
 *
 * changes 侧：本变更归档目录精确 pathspec（closeSingleQuickLinkedChange 的 :1641 先例）——
 * 目录级 .sillyspec/changes/archive/ 会把并行会话停在 archive/ 下的未提交归档包一并扫进
 * 共享暂存区。docs 侧：从（已移动到归档目录的）module-impact.md「## 更新结果」done 行提取
 * 目标文档逐文件 add；**无表 / 文件缺失 / 读取异常时不 add docs 面**（2026-11-30 起——此前
 * 回退目录级 add 已五次夹带并行会话/旧残留 docs，flow 轻量道恒无 module-impact.md 故恒走此
 * 分支），只输出精确提交指引。表在且解析成功（含空集 = 无声明文档，docs 面零 add）。
 * 幂等：git add 重复执行无有害副作用。
 *
 * 独立函数（非内联）+ export 供 test 直接构造双变更目录场景驱动（不依赖 process.exit 的
 * archiveChangeDirectory 主链）。
 *
 * @param {{ cwd: string, specBase: string, destDir: string, destName: string, extraDocs?: string[]|null, docTracking?: string, ownedDistillPaths?: string[]|null, distillLedgerMissing?: boolean }} opts
 *   docTracking（2026-11-27-changes-dir-platform-default FR-02）：'platform'|'never' 时 changes/
 *   侧 add 短路（.gitignore 在位时 git add ignored 路径报 fatal——每轮收口必现告警面）；
 *   knowledge/extraDocs/docs 面与枚举解耦照常。未传='repo'——旧调用方零回归（新调用方显式传）。
 *   ownedDistillPaths（2026-12-18-shared-repo-change-ownership task-04 / FR-05）：蒸馏台账内可信且与磁盘
 *   一致的 own 路径——传入数组时 knowledge 面只 add 这些路径（不再按 status 前缀扫描，他侧并行会话
 *   同目录 WIP 不入暂存）；distillLedgerMissing=true 时不扫不 add 并说明；未传保持旧行为。
 * @returns {{ docsAdded: string[]|null, fallbackDocs: boolean }} docsAdded=null 表示走了目录级回退
 */
export function archiveNarrowedGitAdd({ cwd, specBase, destDir, destName, extraDocs = null, docTracking = 'repo', ownedDistillPaths = undefined, distillLedgerMissing = false }) {
  // changes 侧：本变更归档目录精确收窄（quick 轻量归档 closeSingleQuickLinkedChange 同款）；
  // doc_tracking 非 repo 时短路（D-004@v2——变更文档不入库，归档面不进暂存区）。
  if (docTracking !== 'platform' && docTracking !== 'never') {
    safeGit(cwd, ['add', '--', `.sillyspec/changes/archive/${destName}/`])
  }

  // knowledge 侧（cli-protocol-trust / R17 臂3 实证 distill 产物 untracked 漏提交）：本归档链
  // distill 刚写的 fr 域文件/decisions/INDEX 必在 status 面——按 status 窄化逐文件精确 add
  // （非目录级：避免扫入他侧并行会话的同目录 WIP；追加型共享面整文件提交与既有惯例一致）。
  if (Array.isArray(ownedDistillPaths)) {
    // 台账口径：只 add 可信凭证且与磁盘一致的 own 路径（逐文件精确 pathspec，不触碰他会话 staged 条目）
    const knFiles = ownedDistillPaths.map((p) => String(p).replace(/\\/g, '/'))
      .filter((p) => p.startsWith('.sillyspec/knowledge/') || p.startsWith('.sillyspec/docs/'))
      .filter((p) => { try { return existsSync(join(cwd, p)) } catch { return false } })
    try {
      for (const batch of chunkPaths(knFiles)) safeGit(cwd, ['add', '--', ...batch])
      if (knFiles.length > 0) console.log(`   📚 knowledge 蒸馏产物入暂存（蒸馏台账 own 路径，逐文件精确 add）：${knFiles.length} 个文件`)
      else if (distillLedgerMissing) console.log('   🧾 无归属蒸馏台账——knowledge 面不按前缀扫描入暂存（需落库请按实际写入凭证重跑收口或手工精确 add）')
      else console.log('   ℹ️ knowledge 面无待入暂存的 own 蒸馏文件（台账无可信条目或均已入库）')
    } catch (e) {
      console.warn(`⚠️ knowledge 侧 add 失败（fail-soft，不阻断归档链）：${e && e.message ? e.message : e}`)
    }
  } else try {
    // -uall（2026-11-27-changes-dir-platform-default FR-02）：untracked 逐文件列出——缺省聚合形态
    // 在 .sillyspec/ 整体 untracked 时输出顶层 `?? .sillyspec/` 一行，knowledge 前缀过滤零命中
    // （platform 值下 changes 面不 add 恒现此形态，knowledge 面出口失效）。
    const _knSt = gitQuiet(cwd, ['status', '--porcelain', '-uall'])
    if (_knSt) {
      const knFiles = String(_knSt).split('\n').map((l) => {
        const p = l.slice(3).trim().replace(/^"|"$/g, '')
        const arrow = p.indexOf(' -> ')
        return arrow !== -1 ? p.slice(arrow + 4) : p // rename 形态取新路径（评审 P3 清偿）
      }).filter((p) => p.replace(/\\/g, '/').startsWith('.sillyspec/knowledge/'))
      for (const batch of chunkPaths(knFiles)) safeGit(cwd, ['add', '--', ...batch])
      if (knFiles.length > 0) console.log(`   📚 knowledge 蒸馏产物入暂存：${knFiles.length} 个文件（fr 域/decisions/INDEX）`)
      else console.log('   ℹ️ knowledge 面无待入暂存文件（本归档无蒸馏产物变更）')
    }
  } catch (e) {
    console.warn(`⚠️ knowledge 侧 add 失败（fail-soft，不阻断归档链）：${e && e.message ? e.message : e}`)
  }

  // extraDocs（2026-10-12-thin-module-gate-and-feed 二档）：thin 变更索引回写文件精确入暂存
  // （文件级 pathspec；与下方 module-impact 精确集/目录级回退对本文件集是幂等重复 add——
  // 本通道不依赖回退路径存活，回退面未来收紧时回写暂存不受影响）。
  if (Array.isArray(extraDocs) && extraDocs.length > 0) {
    try {
      const posixDocs = [...new Set(extraDocs.map((p) => String(p).replace(/\\/g, '/')))]
      for (const batch of chunkPaths(posixDocs)) safeGit(cwd, ['add', '--', ...batch])
      console.log(`   📖 模块变更索引回写入暂存：${posixDocs.length} 个文件`)
    } catch (e) {
      console.warn(`⚠️ 回写文件入暂存失败（fail-soft，不阻断归档链）：${e && e.message ? e.message : e}`)
    }
  }

  // docs 侧：module-impact「更新结果」done 行 → 精确文件集。
  // 四态（存在性 × 表存在性）：
  //   - 文件不存在（flow 轻量道常态）→ docPaths=null → 静默零 add
  //   - 存在但无「## 更新结果」段（archive 道 agent 漏填）→ warning 提示补表/手动 add，零 add
  //   - 表在但无 done 行（全 skipped / 只有表头）→ 精确空集 → docs 面零 add（不回退——
  //     本变更声明了不同步，目录级扫入他者文件才是错）
  //   - 表在有 done 行 → 逐文件精确 add
  let docPaths = null
  try {
    const impactPath = join(destDir, 'module-impact.md')
    if (existsSync(impactPath)) {
      const content = readFileSync(impactPath, 'utf8')
      // 段存在性判定与 extractDoneDocTargets/extractPendingDocSyncRows 同一标题正则口径
      if (/^#{2,3}\s*更新结果\s*$/m.test(content.replace(/\r\n/g, '\n'))) {
        docPaths = resolveArchiveDocAddPaths(cwd, specBase, extractDoneDocTargets(content))
      } else {
        console.warn(`⚠️ module-impact.md 存在但无「## 更新结果」表——docs 面无法精确暂存（agent 漏填表？补表后重跑收口，或按下方清单手动精确 add）`)
      }
    }
  } catch (e) {
    docPaths = null
    console.warn(`⚠️ 归档 docs 精确 add 目标提取失败（${e && e.message ? e.message : e}）——docs 面不自动暂存，请手动精确 add`)
  }
  if (Array.isArray(docPaths)) {
    for (const batch of chunkPaths(docPaths)) {
      safeGit(cwd, ['add', '--', ...batch])
    }
    return { docsAdded: docPaths, fallbackDocs: false }
  }

  // 无 module-impact 声明面（flow 轻量道不产该文件——恒走此分支）：**不再目录级 add 整树**。
  // 2026-11-30 第五次实证：整树 add 反复夹带并行会话/旧残留 docs（dashboard/SillyHub scan
  // 文档），且 flow 道无 docs 声明时本变更通常无 docs 产物。改为只输出精确提交指引——需要
  // 暂存 docs 的变更按清单手动 add（extraDocs/knowledge 通道不受影响，照常入暂存）。
  try {
    const raw = gitQuiet(cwd, ['status', '--porcelain', '--', '.sillyspec/docs/'], { trim: false })
    const swept = (raw ? String(raw).split('\n') : []).filter(Boolean)
      .filter(l => l.length > 3 && (l.slice(0, 2).includes('?') || l[1] !== ' '))
      .map(l => l.slice(3).trim().replace(/^"|"$/g, ''))
    if (swept.length > 0) {
      console.warn(`⚠️ 归档 docs 面未自动暂存（无 module-impact「## 更新结果」声明面——flow 轻量道常态；2026-11-30 起不再目录级 add 防夹带）——以下 ${swept.length} 个未提交 docs 文件如属本变更请精确 add：`)
      for (const p of swept.slice(0, 10)) console.warn(`   - ${p}`)
      if (swept.length > 10) console.warn(`   … 共 ${swept.length} 个（git status --porcelain -- .sillyspec/docs/ 查看全量）`)
    }
  } catch { /* 差集探测失败不阻断（advisory） */ }
  return { docsAdded: null, fallbackDocs: false }
}

/**
 * flow 变更交付面推导（资产三小件③）——flow.js changedFilesSinceBaseline 同口径本仓实现
 * （flow.js 为并行会话在改，不 cross-import；两处语义等价：diff 基线→HEAD + porcelain dirty，
 * 排除 .sillyspec/ 内部产物）。docsIncrement 单列 .sillyspec/docs/**（文档认领增量信号）。
 * @returns {{ deliverableFiles: string[], docsIncrement: string[] }|null}
 *   非 flow 变更（无 flow-state.yaml / 无 baseline_commit / 读取异常）→ null（调用方跳过 advisory）
 */
export function deriveFlowDeliverableFace({ cwd, srcDir }) {
  let baseline = null
  try {
    const raw = readFileSync(join(srcDir, 'flow-state.yaml'), 'utf8')
    const m = raw.match(/^baseline_commit:\s*'?([0-9a-f]{7,40})'?\s*$/m)
    baseline = m ? m[1] : null
  } catch { return null }
  if (!baseline) return null
  const all = new Set()
  const addAll = (out) => {
    if (!out) return
    for (const l of String(out).split('\n')) {
      const p = l.trim().replace(/\\/g, '/')
      if (p) all.add(p)
    }
  }
  addAll(gitQuiet(cwd, ['diff', '--name-only', `${baseline}..HEAD`]))
  const s = gitQuiet(cwd, ['status', '--porcelain'])
  if (s) {
    for (const line of String(s).split('\n')) {
      if (!line || line.length < 4) continue
      const p = line.slice(3).trim().replace(/^"|"$/g, '')
      const arrow = p.indexOf(' -> ')
      all.add((arrow !== -1 ? p.slice(arrow + 4) : p).replace(/\\/g, '/'))
    }
  }
  return {
    deliverableFiles: [...all].filter((p) => !p.startsWith('.sillyspec/')),
    docsIncrement: [...all].filter((p) => p.startsWith('.sillyspec/docs/')),
  }
}

/**
 * 模块文档认领 advisory（资产三小件③，advisory 不阻断归档链）。
 *
 * 背景：flow done/burst 收口不产生模块文档增量（旧流程的文档同步挂在 execute/verify 步骤里）
 * ——R7-L 重放实证零模块文档的资产缺口。判定：deliverableFiles 交付面 × module-map
 * （discoverModuleIndex 同源解析 parseModulePathsSubset，按项目扫描保卡片路径归属）交集
 * ≥1 且本次变更无 .sillyspec/docs/** 增量 → 一行警告列出未认领模块卡路径。
 * --no-docs 豁免仅存在于 quick 出口（run/command.js L2 docClaim），archive 链无该 flag——
 * 出现豁免语义时在 runArchiveChain 接线处尊重。
 * @returns {string|null} 命中 → 警告文案；负例（纯 spec 变更/有文档增量/无交集/无 map）→ null
 */
export function buildArchiveModuleDocAdvisory({ specBase, deliverableFiles, docsIncrement }) {
  if (!Array.isArray(deliverableFiles) || deliverableFiles.length === 0) return null
  if (Array.isArray(docsIncrement) && docsIncrement.length > 0) return null
  const posix = deliverableFiles.map((f) => String(f).replace(/\\/g, '/')).filter((f) => f && !f.startsWith('.sillyspec/'))
  if (posix.length === 0) return null
  const docsDir = join(specBase, 'docs')
  if (!existsSync(docsDir)) return null
  const cards = []
  for (const d of readdirSync(docsDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    const mapPath = join(docsDir, d.name, 'modules', '_module-map.yaml')
    if (!existsSync(mapPath)) continue
    let mods
    try { mods = parseModulePathsSubset(readFileSync(mapPath, 'utf8')) } catch { continue }
    for (const [id, m] of Object.entries(mods || {})) {
      const prefixes = [...(m && m.paths ? m.paths : []), ...(m && m.core_files ? m.core_files : [])]
        .map((p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '')).filter(Boolean)
      const hit = prefixes.some((p) => posix.some((f) => f === p || f.startsWith(p + '/')))
      if (hit && m && typeof m.doc === 'string' && m.doc.trim() !== '') {
        // doc 值相对 docs/<项目>/（如 modules/core-engine.md），不再叠 modules/ 段
        const card = `.sillyspec/docs/${d.name}/${m.doc.replace(/^\.\//, '').replace(/\\/g, '/')}`
        if (!cards.some((c) => c.card === card)) cards.push({ id, card })
      }
    }
  }
  if (cards.length === 0) return null
  return `⚠️ 模块文档认领 advisory：交付面命中 ${cards.map((c) => c.id).join('、')} 模块但本次变更无 .sillyspec/docs/** 增量——未认领模块卡：${cards.map((c) => c.card).join('、')}（advisory 不阻断归档；确认无需文档增量可忽略，需落盘则先补模块卡再归档）`
}

// ── 归档时间线烤制（2026-09-28-archive-timeline-bake）──
// 事件流（.runtime/watcher-events-<change>.jsonl）机本位：gitignore + 平台同步排除区，归档后
// 本机清理/跨机 clone 均无从合成时间线。本函数在归档链 rename 后调用：用与 `watcher timeline`
// CLI 同一合成面（readWatcherEvents × parseTaskLines/readBirthTs/flow-state tier ×
// resolveCommitAnchors(gitLook)）把渲染文本写 destDir/timeline.md、原始事件字节副本写
// destDir/watcher-events.jsonl（尺寸帽防巨型事件流污染 git，超帽只烤渲染面）。整体 fail-open：
// 异常返回 {ok:false} 由调用方一行警告，不阻断归档。runtimeRoot 解析与 spawnWatcher 写侧同链
// （resolvePlatformOpts > resolveRuntimeRoot）——平台模式下事件流在平台 runtime 目录也能读对。
// gitLook/写读函数/尺寸帽/nowIso 为测试注入面（缺省 gitQuiet 包装与 index.js timeline 接线同形）。
export const BAKE_EVENTS_COPY_MAX_BYTES = 2 * 1024 * 1024

export async function bakeArchiveTimeline({ cwd, specBase, changeName, destDir, gitLook = null, writeImpl = writeFileSync, readRawImpl = readFileSync, eventsCopyMaxBytes = BAKE_EVENTS_COPY_MAX_BYTES, nowIso = null }) {
  try {
    const { resolvePlatformOpts } = await import('../progress.js')
    const runtimeRoot = resolveRuntimeRoot(resolvePlatformOpts(cwd), specBase)
    const { readWatcherEvents, watcherEventsPath } = await import('../watcher.js')
    const res = readWatcherEvents({ runtimeRoot, change: changeName })
    if (!res.exists) return { ok: true, skipped: true, reason: `无事件流（${watcherEventsPath(runtimeRoot, changeName)}）` }
    // 侧车透传（2026-10-14-timeline-ticktime-anchor-scope）：destDir 内 task-ticks.jsonl 已随归档包
    // ——烤制面读包内侧车（与 tasks.md 同源同路径形态），精确勾选时刻跨机可读；锚收敛 changeName
    // 进解析（消息不含变更名的提交不锚任务行）。
    const { parseTaskLines, renderBakedTimeline, resolveCommitAnchors, parseTickLog, readBirthTs } = await import('../timeline.js')
    let tasks = null
    try { tasks = parseTaskLines(readRawImpl(join(destDir, 'tasks.md'), 'utf8')) } catch { /* 任务面缺失照烤（渲染层有降级段） */ }
    let tickLog = []
    try { tickLog = parseTickLog(readRawImpl(join(destDir, 'task-ticks.jsonl'), 'utf8')) } catch { /* 侧车缺失照烤（时刻退推断面） */ }
    let tier = null
    try { const m = /^tier:\s*(\S+)/m.exec(readRawImpl(join(destDir, 'flow-state.yaml'), 'utf8')); if (m) tier = m[1] } catch { /* 头脑风暴预段等无 flow-state 按未知 */ }
    const look = gitLook || ((hash) => {
      const out = gitQuiet(cwd, ['log', '-1', '--format=%h%x1f%aI%x1f%B', hash])
      if (typeof out !== 'string' || !out.trim()) return null
      const sep = out.indexOf('\x1f')
      const rest = out.slice(sep + 1)
      const sep2 = rest.indexOf('\x1f')
      return { hash: out.slice(0, sep), dateISO: rest.slice(0, sep2), message: rest.slice(sep2 + 1) }
    })
    const anchors = resolveCommitAnchors(res.events, look, changeName)
    let eventsRaw = null
    try { eventsRaw = readRawImpl(watcherEventsPath(runtimeRoot, changeName), 'utf8') } catch { /* 副本缺源只烤渲染面 */ }
    const oversize = eventsRaw != null && Buffer.byteLength(eventsRaw, 'utf8') > eventsCopyMaxBytes
    // 评审 P3-1 清偿：副本未落盘（读源失败或超帽）时头注记必须显式「未随包」，不虚报在场
    const timelineMd = renderBakedTimeline({ change: changeName, events: res.events, tasks, anchors, birthTs: readBirthTs(destDir), tier, bakedAtIso: nowIso || new Date().toISOString(), eventsCopySkipped: eventsRaw == null || oversize, tickLog })
    writeImpl(join(destDir, 'timeline.md'), timelineMd)
    const files = ['timeline.md']
    if (eventsRaw != null && !oversize) {
      writeImpl(join(destDir, 'watcher-events.jsonl'), eventsRaw)
      files.push('watcher-events.jsonl')
    }
    return { ok: true, skipped: false, files, eventsCopySkipped: oversize }
  } catch (e) {
    return { ok: false, skipped: false, error: e && e.message ? e.message : String(e) }
  }
}

/**
 * 归档落库判定（2026-10-23-flow-done-shared-repo-multi-session-frictions 缺陷③）：HEAD 树中
 * 是否已含本变更的归档目录条目（.sillyspec/changes/archive/<changeName>/ 下一层首段）。
 * 目录名口径：archiveDestDirName 现行=裸变更名；`-<changeName>` 后缀兼容历史日期前缀形态。
 * 纯函数（headTreeFiles 由调用方 git ls-tree 取好传入，测试零 git 依赖）。
 * @param {{headTreeFiles:string, changeName:string}} p
 * @returns {boolean}
 */
// ── 2026-11-09-archive-landing-visibility FR-01：终态归档落库重算 + 渲染 ──────────
// 动机（multi-agent-platform 仓 2026-11-09 三变更实证）：runArchiveChain 内的「🚨 归档提交
// 未落库」打在输出中段，最后一行是「✅ flow done 完成」——agent/人尾部消费（tail）得到假
// 成功，归档件滞留共享暂存区（并行 index 手术可丢）。flow.js 终态打印时用 computeArchiveLanding
// 独立重算（不依赖归档子步中间变量——断点续跑轮归档子步 skip 同样生效），渲染结果作为输出
// 最后内容。归档提交执行主体不变（agent 手工执行，共享仓竞态 + hook 纪律见上方注释）。
export function computeArchiveLanding({ cwd, changeName, ownedDistillPaths = undefined }) {
  const stagedRaw = gitQuiet(cwd, ['diff', '--cached', '--name-status'])
  const headTreeFiles = String(gitQuiet(cwd, ['ls-tree', '-r', '--name-only', 'HEAD']) || '')
  const landed = archiveLandedInHeadTree({ headTreeFiles, changeName })
  let commitCommand = null
  if (!landed) {
    const { pathspecs, untrackedArchive } = resolveArchiveCommitPathspecs({
      changeName,
      stagedNameStatus: String(stagedRaw || ''),
      headTreeFiles,
      existsFn: (p) => { try { return existsSync(join(cwd, p)) } catch { return false } },
      ownedDistillPaths,
    })
    // 未跟踪的蒸馏面文件（?? 前缀，knowledge/docs 共享面）——`git commit -- <untracked>` 会被 git
    // fatal，需与未暂存归档目录一并前置信 `git add`（2026-11-30-archive-commit-untracked-selfadd）。
    const untrackedShared = collectUntrackedSharedPaths(cwd, ownedDistillPaths)
    const addList = []
    if (untrackedArchive) addList.push(`.sillyspec/changes/archive/${changeName}/`)
    for (const p of untrackedShared) if (!addList.includes(p)) addList.push(p)
    const finalPathspecs = [...pathspecs]
    for (const p of untrackedShared) if (!finalPathspecs.includes(p)) finalPathspecs.push(p)
    if (finalPathspecs.length > 0) {
      const prefix = addList.length > 0 ? `git add -- ${addList.join(' ')} && ` : ''
      commitCommand = `${prefix}git commit -m "chore(archive): ${changeName} 归档留档" -- ${finalPathspecs.join(' ')}`
    }
  }
  return { landed, commitCommand }
}

/**
 * 未跟踪的蒸馏面文件（skill 蒸馏产物新产 A 形态 → porcelain `??`，knowledge/docs 共享面）。
 * 2026-11-30-archive-commit-untracked-selfadd：这些文件不在 `git diff --cached`（未暂存），但
 * `git commit -- <untracked>` 会 fatal——由 computeArchiveLanding 收集后前置信 `git add`。
 * 纯读（git status 子进程）；仅取 `??` 且本文档面前缀，不扫变更文档/他侧路径。
 * @param {string} cwd
 * @returns {string[]} 相对路径（正斜杠）
 */
function collectUntrackedSharedPaths(cwd, ownedDistillPaths = undefined) {
  const raw = gitQuiet(cwd, ['status', '--porcelain', '-uall'], { trim: false })
  if (!raw) return []
  const ownedSet = Array.isArray(ownedDistillPaths) ? new Set(ownedDistillPaths.map((p) => String(p).replace(/\\/g, '/'))) : null
  const out = []
  for (const line of String(raw).split('\n')) {
    if (!line.startsWith('?? ')) continue
    const p = line.slice(3).trim().replace(/^"|"$/g, '').replace(/\\/g, '/')
    if (p.startsWith('.sillyspec/knowledge/') || p.startsWith('.sillyspec/docs/')) {
      // 台账口径（task-04 / FR-05）：untracked 蒸馏面只收 own 路径——他会话新产蒸馏文件不前置 add
      if (ownedSet && !ownedSet.has(p)) continue
      out.push(p)
    }
  }
  return out
}

/** FR-01 渲染纯函数：落库 → 单行确认；未落库 → 🚨 尾块（作为 flow done 输出最后内容）。 */
export function renderArchiveLandingEpilogue({ landed, commitCommand }) {
  if (landed) return '✅ 归档提交已落库（HEAD 树含本变更归档路径）。'
  const lines = [
    '🚨 归档提交尚未落库：归档件停在暂存区——pull/清理/工作区重置会丢归档（终态重算判定）。',
    '   立即执行（幂等；pathspec 限本变更面）：',
  ]
  if (commitCommand) lines.push(`   ${commitCommand}`)
  lines.push('   执行后核对：git log --oneline -1 应见「chore(archive): <变更名> 归档留档」。')
  return lines.join('\n')
}

// ── 2026-11-27-changes-dir-platform-default FR-02：doc_tracking 两段式 epilogue ──────────
// platform/never 值下替换 renderArchiveLandingEpilogue 的输出：①changes/ 面单行形态说明+回退
// 指引（内联「需入库请设 repo」——cli-copy-selfsufficient 探针：报错一次给全）；②knowledge/docs
// 面若暂存区存在本变更蒸馏面则保留落库指引（该面出口不因枚举消失——Design Grill 首轮 fail
// 修复「暂存面无限累积无出口」）。repo 值不经本函数（现行为逐字不变）。纯函数零 git 依赖。
export function renderDocTrackingEpilogue({ docTracking, changeName, stagedKnowledgeCells, distillLedgerMissing = false, distillExcluded = null }) {
  const cells = (Array.isArray(stagedKnowledgeCells) ? stagedKnowledgeCells : []).map((p) => String(p).replace(/\\/g, '/'))
  const lines = [
    `📁 变更文档不入库（changes.doc_tracking=${docTracking}）：spec 以平台同步为准（未接平台时仅存本机）；需入库请设 changes.doc_tracking: repo`,
  ]
  // ownership 口径（2026-12-18-shared-repo-change-ownership task-04 / FR-05）：cells 由调用方按蒸馏台账喂入
  //（可信凭证且与磁盘一致的 own 路径），不再按 .sillyspec/knowledge|docs 前缀扫描整个暂存区；台账缺失如实说明。
  if (distillLedgerMissing) {
    lines.push(`🧾 无归属蒸馏台账（.runtime/state/cli-claims-${changeName}.json 缺失）——不按前缀扫描暂存区认领蒸馏面；需落库的蒸馏产物请按实际写入凭证重跑收口，或核对后手工精确 add`)
  } else if (cells.length > 0) {
    lines.push('📚 knowledge/docs 蒸馏面（蒸馏台账内可信凭证且与磁盘一致的 own 路径）——落库指引（幂等；pathspec 限本变更 own 蒸馏面，不触碰他会话 staged 条目）：')
    lines.push(`   git add -- ${cells.join(' ')} && git commit -m "chore(archive): ${changeName} 归档蒸馏留档" -- ${cells.join(' ')}`)
    // 失效检测（2026-12-03-closeout-guidance-polish FR-01）：指引与提交时机脱节——打印时暂存的
    // N 个蒸馏文件，agent 执行时可能已被并行会话落库或卷走，照抄报 pathspec did not match /
    // nothing to commit 却无释义。repo 路径（renderArchiveCommitHint）早有同款提示，platform
    // 路径漏了。渲染时无法预知未来，失效检测只能以「教 agent 自检」形态给出（零 git 调用）。
    lines.push(`   执行前核对（应全在列）：git diff --cached --name-only -- ${cells.join(' ')}`)
    lines.push(`   （若报 pathspec did not match / nothing to commit：蒸馏面在打印→执行间被并行会话落库或卷走——git log --oneline -1 -- ${cells.join(' ')} 逐文件核对，已在 HEAD 即闭环；仍未入库者 git diff --cached --name-only 重核暂存面后以其为 pathspec 重跑，勿盲目 git add）`)
  } else {
    lines.push('🧾 蒸馏台账无可自动暂存的 own 路径（本变更无蒸馏产物，或凭证不可信/与磁盘不一致）——蒸馏面不自动入暂存')
  }
  for (const ex of (Array.isArray(distillExcluded) ? distillExcluded : []).slice(0, 5)) {
    lines.push(`   ⚠️ 蒸馏凭证排除：${ex.path}（${ex.reason}）——修改保留在工作区，请手工核对后精确 add`)
  }
  return lines.join('\n')
}

export function archiveLandedInHeadTree({ headTreeFiles, changeName }) {
  const prefix = '.sillyspec/changes/archive/'
  const name = String(changeName || '')
  if (!name) return false
  for (const line of String(headTreeFiles || '').split('\n')) {
    const p = line.trim().replace(/\\/g, '/')
    if (!p.startsWith(prefix)) continue
    const first = p.slice(prefix.length).split('/')[0]
    if (first === name || first.endsWith('-' + name)) return true
  }
  return false
}

/**
 * 归档提交 pathspec 构成（2026-10-06-archive-cmd-race-and-brief：共享暂存区竞态加固）。
 *
 * 背景：旧实现照抄 `git diff --cached --name-status` 单元格——多 agent 共享仓下，兄弟会话/
 * 后台同步可在「打印→执行」窗口瞬改暂存区（实测 flow-status-json 收尾：建议命令含转瞬即逝
 * 的源侧 A 条目，照抄执行报 pathspec did not match；单会话镜像复盘命令干净=竞态即现即逝）。
 *
 * 构成按稳定性分级：
 *   - src 侧（changes/<名>/ 非归档）：仅取 HEAD 树在册路径——HEAD 不可变，不受暂存区竞态
 *     影响；rename src / 删除 D 恒在册，转瞬即逝的源侧 A 条目恒不在册（天然滤幽灵）。
 *   - dst 侧：本变更专属归档目录单条 pathspec（archive/<名>/ 与窄化 add 同一专属前提），
 *     目录在场即匹配，条目级抖动无感。
 *   - knowledge/docs 共享面：HEAD 在册（M 形态）或工作区在场（蒸馏新产 A 形态）才入列。
 *   - 其余丢弃并回报（dropped），由调用方显式提示。
 *
 * 纯函数（git 读数由调用方喂入），单测直接钉构成口径。
 * @param {{changeName:string, stagedNameStatus:string, headTreeFiles:string, existsFn?:(p:string)=>boolean, ownedDistillPaths?:string[]|null}} p
 *   ownedDistillPaths（2026-12-18-shared-repo-change-ownership task-04 / FR-05）：蒸馏台账内可信且与磁盘一致的
 *   own 路径——传入数组时 knowledge/docs 共享面只收其中路径（他会话 staged 条目不进 pathspec、不被动），
 *   其余共享面条目进 dropped；未传（undefined）保持旧前缀口径；null 等价空数组（台账缺失/无可信条目）。
 * @returns {{pathspecs:string[], dropped:string[]}}
 */
export function resolveArchiveCommitPathspecs({ changeName, stagedNameStatus, headTreeFiles, existsFn, ownedDistillPaths = undefined }) {
  const changesPrefix = '.sillyspec/changes/'
  const ownedSet = Array.isArray(ownedDistillPaths) ? new Set(ownedDistillPaths.map((p) => String(p).replace(/\\/g, '/'))) : (ownedDistillPaths === null ? new Set() : null)
  // 与旧实现同源的单元格收集（--name-status：R 行 src<TAB>dst 两格，A/M 单格）
  const mineCells = new Set()
  // 暂存删除 src 侧（坑 2026-11-26-flow-done-archive-delete-pathspec-uncommittable）：R/D 行的
  // 源路径 = 已暂存删除——部分 git 环境对「index 已无此路径」的 pathspec 提交报 did not match
  // （本仓 2.5x 实测可过、坑环境不可过，版本/环境行为分裂）。单独收集供提示层给删除侧专用
  // 指引（不进 pathspecs——能过的环境 src 侧照旧在列，本集合只是披露面）。
  const stagedDeletionSrcSet = new Set()
  for (const line of String(stagedNameStatus || '').split('\n')) {
    if (!line.trim()) continue
    const cells = line.split('\t')
    const status = (cells[0] || '').trim()
    for (const cell of cells.slice(1)) {
      const p = cell.trim().replace(/^"|"$/g, '')
      if (!p) continue
      if (p.startsWith(changesPrefix + changeName + '/')
        || p.startsWith(changesPrefix + 'archive/' + changeName + '/')
        || p.startsWith('.sillyspec/knowledge/')
        || p.startsWith('.sillyspec/docs/')) mineCells.add(p)
      if ((status.startsWith('R') || status.startsWith('D')) && cell === cells[1]) {
        stagedDeletionSrcSet.add(p) // R/D 行首格（cells[1]）即源路径
      }
    }
  }
  const headSet = new Set(String(headTreeFiles || '').split('\n').map((s) => s.trim()).filter(Boolean))
  const srcPaths = []
  let archiveHit = false
  const sharedPaths = []
  const dropped = []
  for (const p of mineCells) {
    if (p.startsWith(changesPrefix + 'archive/' + changeName + '/')) {
      archiveHit = true
    } else if (p.startsWith(changesPrefix + changeName + '/')) {
      if (headSet.has(p)) srcPaths.push(p)
      else dropped.push(p)
    } else {
      // 蒸馏共享面：台账口径下只收 own 路径（他会话 staged 条目不进 pathspec——提交不触碰其暂存内容）
      if (ownedSet && !ownedSet.has(p.replace(/\\/g, '/'))) { dropped.push(p); continue }
      if (headSet.has(p) || (typeof existsFn === 'function' && existsFn(p))) sharedPaths.push(p)
      else dropped.push(p)
    }
  }
  // 归档目录磁盘在场但未暂存（2026-11-30-archive-commit-untracked-selfadd）：断点续跑轮归档子步
  // skip / 窄化 add 未生效时，暂存区无归档条目 → archiveHit=false，但目录已在磁盘。此时纯
  // `git commit -- <untracked>` 会被 git 直接 fatal（pathspec did not match，实证），故目录须纳入
  // pathspecs 并由调用方前置信 `git add`。已暂存（archiveHit）行为不变。
  const archiveDirPath = `${changesPrefix}archive/${changeName}/`
  const archiveOnDisk = typeof existsFn === 'function'
    && (() => { try { return existsFn(`${changesPrefix}archive/${changeName}`) } catch { return false } })()
  const untrackedArchive = archiveOnDisk && !archiveHit
  const pathspecs = [...((archiveHit || untrackedArchive) ? [archiveDirPath] : []), ...srcPaths, ...sharedPaths]
  const stagedDeletionSrc = [...stagedDeletionSrcSet].filter((p) => p.startsWith(changesPrefix + changeName + '/'))
  return { pathspecs, dropped, stagedDeletionSrc, untrackedArchive }
}

/**
 * 归档提交提示渲染（2026-12-01-archive-epilogue-doctracking）。
 *
 * 动机：runArchiveChain 尾部内联块无条件输出「归档目录已进暂存区（A/R）」+ 🚨——platform
 * （doc_tracking 缺省=不入库）下归档目录实为 untracked，文案与 git 实态不符；且该块把
 * untracked 归档目录纳入 pathspec 却不前置 git add，照抄命令 fatal。策略经用户拍板：
 * platform/never 归档件不入库（D-004@v2 语义），提示改为如实说明 + 蒸馏面落库指引。
 *
 * 纯函数（git 读数由调用方喂入）：
 *   - docTracking 非 repo → 复用 renderDocTrackingEpilogue（📁 不入库说明 + 蒸馏面落库指引），
 *     不产归档 commit 命令、无 🚨；
 *   - repo → resolveArchiveCommitPathspecs + archiveLandedInHeadTree，按暂存实态分措辞：
 *     已暂存未落库断言 A/R；仅 untracked 磁盘目录 → 说明未暂存并前置 git add。
 * @param {{docTracking:string, changeName:string, stagedNameStatus:string, headTreeFiles:string,
 *   existsFn?:(p:string)=>boolean, untrackedShared?:string[], ownedDistillPaths?:string[]|null, distillLedgerMissing?:boolean, distillExcluded?:Array<{path:string,reason:string}>|null}} p
 *   ownedDistillPaths/distillLedgerMissing（task-04 / FR-05）：蒸馏台账 own 路径——platform/never 分支落库指引只列
 *   台账可信路径（缺失如实说明，不回退前缀扫描）；repo 分支共享面 pathspec 只收 own 路径，他会话 staged 不触碰。
 *   distillExcluded：台账内不可信/失配条目（随落库指引披露，与 flow done 终端同款）。
 * @returns {{lines: Array<{level:'log'|'warn'|'error', text:string}>}}
 */
export function renderArchiveCommitHint({ docTracking, changeName, stagedNameStatus, headTreeFiles, existsFn, untrackedShared = [], ownedDistillPaths = undefined, distillLedgerMissing = false, distillExcluded = null }) {
  const staged = String(stagedNameStatus || '')
  const stagedCells = staged.split('\n').flatMap((l) => {
    if (!l.trim()) return []
    return l.split('\t').slice(1).map((c) => c.trim().replace(/^"|"$/g, '').replace(/\\/g, '/'))
  })

  if (docTracking !== 'repo') {
    // 台账口径：只列 own 蒸馏路径（未传 ownedDistillPaths 保持旧前缀口径——旧调用方零回归）
    const cells = Array.isArray(ownedDistillPaths)
      ? ownedDistillPaths.map((p) => String(p).replace(/\\/g, '/'))
      : stagedCells.filter((p) => p.startsWith('.sillyspec/knowledge/') || p.startsWith('.sillyspec/docs/'))
    return { lines: [{ level: 'log', text: renderDocTrackingEpilogue({ docTracking, changeName, stagedKnowledgeCells: cells, distillLedgerMissing, distillExcluded }) }] }
  }

  const { pathspecs, dropped, stagedDeletionSrc, untrackedArchive } = resolveArchiveCommitPathspecs({
    changeName,
    stagedNameStatus: staged,
    headTreeFiles,
    existsFn,
    ownedDistillPaths,
  })
  if (pathspecs.length === 0) return { lines: [] }

  const ownedSet = Array.isArray(ownedDistillPaths) ? new Set(ownedDistillPaths.map((p) => String(p).replace(/\\/g, '/'))) : null
  const finalPathspecs = [...pathspecs]
  const addList = []
  if (untrackedArchive) addList.push(`.sillyspec/changes/archive/${changeName}/`)
  for (const p of untrackedShared) {
    if (ownedSet && !ownedSet.has(p.replace(/\\/g, '/'))) continue // 台账外 untracked 蒸馏面：不前置 add、不进 pathspec
    if (!addList.includes(p)) addList.push(p)
    if (!finalPathspecs.includes(p)) finalPathspecs.push(p)
  }
  const prefix = addList.length > 0 ? `git add -- ${addList.join(' ')} && ` : ''
  const commitCommand = `${prefix}git commit -m "chore(archive): ${changeName} 归档留档" -- ${finalPathspecs.join(' ')}`

  const landed = archiveLandedInHeadTree({ headTreeFiles, changeName })
  const archivePrefix = `.sillyspec/changes/archive/${changeName}/`
  const archiveStaged = stagedCells.some((p) => p.startsWith(archivePrefix))

  const lines = []
  const cmdLevel = landed ? 'log' : 'error'
  if (landed) {
    lines.push({ level: 'log', text: `🧾 归档提交一笔到位（归档路径已在 HEAD 树——余下 staged 面一笔带走；src 锚 HEAD 树/归档侧目录 pathspec/共享面按在场——共享暂存区竞态加固）：` })
  } else if (archiveStaged) {
    lines.push({ level: 'error', text: `🚨 归档提交未落库：归档目录已进暂存区（A/R）但 HEAD 树中无 .sillyspec/changes/archive/ 下本变更路径——只打印不执行 ≠ 归档成功（共享仓竞态：命令未被本会话执行或被并行会话抢跑）` })
    lines.push({ level: 'error', text: `   立即执行（幂等；pathspec 限本变更面）：` })
  } else if (untrackedArchive) {
    lines.push({ level: 'error', text: `🚨 归档提交未落库：归档目录在工作区（未暂存，doc_tracking=repo 下应入库）但 HEAD 树中无本变更归档路径——下列命令已前置 git add，照抄执行即可落库` })
  } else {
    lines.push({ level: 'error', text: `🚨 归档提交未落库：暂存区与工作区均未见本变更归档目录，HEAD 树亦无——请核对归档是否成功（.sillyspec/changes/archive/${changeName}/）` })
  }
  lines.push({ level: cmdLevel, text: `   ${commitCommand}` })
  if (stagedDeletionSrc.length > 0) {
    lines.push({ level: 'warn', text: `   ⚠️ ${stagedDeletionSrc.length} 个源目录路径为已暂存删除（${stagedDeletionSrc.length > 3 ? stagedDeletionSrc.slice(0, 3).join('、') + ' 等' : stagedDeletionSrc.join('、')}）——部分 git 环境对删除路径的 pathspec 提交报 did not match：若上命令失败，先用实际在场 pathspec（archive 目录+共享面）提交主体，删除侧单独走临时 index plumbing（read-tree 父树→force-remove 源→write-tree→commit-tree→update-ref CAS，见坑 2026-11-26-flow-done-archive-delete-pathspec-uncommittable 规程），勿裸 git commit（共享暂存区会卷并行会话文件）` })
  }
  if (dropped.length > 0) {
    lines.push({ level: 'warn', text: `   ⚠️ 丢弃 ${dropped.length} 个瞬时暂存条目（HEAD 不在册且工作区不在场——并行会话动了共享暂存区，未入命令）：${dropped.join('、')}` })
  }
  lines.push({ level: cmdLevel, text: `   （若执行报 pathspec 不匹配：共享仓暂存区在打印→执行间又被并行会话改动——git diff --cached --name-only 全量重核，以实际面替换 pathspec 后再提交）` })
  if (!landed) {
    const where = archiveStaged ? '只存在于暂存区' : '只存在于工作区'
    lines.push({ level: 'error', text: `   不执行的后果：归档件${where}——下一次 pull/清理/工作区重置会丢归档。执行后核对：git log --oneline -1 应见「chore(archive): ${changeName} 归档留档」。` })
  }
  return { lines }
}

// ============ C 统一归档终写重验（2026-12-14-master-lifecycle task-07 / D-004@v1、D-007@v2） ============

export class ArchiveGuardError extends Error {
  constructor(reasons, message) {
    const arr = Array.isArray(reasons) && reasons.length > 0 ? reasons : [String(reasons || 'archive_guard_blocked')]
    super(message || arr.join('；'))
    this.name = 'ArchiveGuardError'
    this.code = arr[0] || 'archive_guard_blocked'
    this.reasons = arr
  }
}

function _sha256Bytes(p) { return createHash('sha256').update(readFileSync(p)).digest('hex') }

function _resolveArchiveEvidence(specBase, refPath, parentId, destName) {
  if (!refPath || typeof refPath !== 'string') return null
  let rp = refPath
  if (destName && rp.startsWith(`changes/${parentId}/`)) rp = `changes/archive/${destName}/` + rp.slice(`changes/${parentId}/`.length)
  if (isAbsolute(rp) && existsSync(rp)) return rp
  let p = join(specBase, rp)
  if (existsSync(p)) return p
  // 联合验收记录后子包再独立归档：证据路径由 changes/<child>/ 迁到 changes/archive/<child>/，
  // 若原路径不在场则按归档真实路径解析（sha256 仍按原字节校验）。
  const m = /^changes\/([^/]+)\/(.+)$/.exec(rp)
  if (m && m[1] !== 'archive') {
    const alt = join(specBase, 'changes', 'archive', m[1], m[2])
    if (existsSync(alt)) return alt
  }
  return p
}

function verifyJointArchiveEvidence({ specBase, parentId, baseDir, destName = null, cwd = null }) {
  const reasons = []
  let master = null
  let joint = null
  try { master = JSON.parse(readFileSync(join(baseDir, 'master.json'), 'utf8')) } catch { return { ok: false, reasons: ['master_corrupted'] } }
  if (!master || typeof master !== 'object' || !master.active) return { ok: false, reasons: ['master_not_active'] }
  if (master.pending) reasons.push('pending_revision_unconfirmed')
  if (master.intent) reasons.push('apply_interrupted')
  try { joint = JSON.parse(readFileSync(join(baseDir, 'joint-acceptance.json'), 'utf8')) } catch { return { ok: false, reasons: ['joint_acceptance_missing_or_corrupted'] } }
  if (!joint || typeof joint !== 'object' || joint.schemaVersion !== 1 || !joint.current) return { ok: false, reasons: ['joint_acceptance_corrupted'] }
  const cur = joint.current
  if (cur.revision !== master.active.revision || cur.digest !== master.active.digest) reasons.push('joint_acceptance_stale')
  // 记录结构严格校验（对抗审查 P1-A）：手造/残缺 joint（project/parentId 错、无 verdict、lane 不符、计数不齐）不得通过终写重验
  {
    const inspectedForRecord = inspectChildren(specBase, parentId, master, { project: master.project })
    const summaryLike = { master, requiredChildren: inspectedForRecord.filter((c) => c.required !== false) }
    for (const r of validateJointRecord(joint, summaryLike, { parentId })) reasons.push(r)
  }
  try {
    const fr = readBoundaryFreezeState(baseDir)
    if (fr.present && fr.hasPendingReassessment) reasons.push(`delivery_reassessment_pending:${fr.targetRevision ?? '?'}`)
    if (fr.present && fr.handoffStatus === 'pending_c_apply') reasons.push('delivery_handoff_pending_c_apply')
  } catch (e) { reasons.push(e && e.code ? e.code : 'boundary_file_corrupted') }
  const checkRef = (r, childDir = null) => {
    if (!r || typeof r.path !== 'string' || typeof r.sha256 !== 'string') { reasons.push('evidence_ref_invalid'); return }
    let p = _resolveArchiveEvidence(specBase, r.path, parentId, destName)
    // 子包 QA 评审引用：子包先于父归档后 .runtime/stage-reviews 取证已回收 → 回退归档目录内留档副本（原字节 SHA-256 仍须一致）
    if ((!p || !existsSync(p)) && childDir && /^\.runtime\/stage-reviews\//.test(String(r.path).replace(/\\/g, '/'))) {
      const alt = preservedQaPathFor(join(specBase, 'changes', 'archive', String(childDir)))
      if (existsSync(alt)) p = alt
    }
    if (!p || !existsSync(p)) { reasons.push(`evidence_missing:${r.path}`); return }
    let actual
    try { actual = _sha256Bytes(p) } catch { reasons.push(`evidence_unreadable:${r.path}`); return }
    if (actual !== r.sha256) reasons.push(`evidence_sha_mismatch:${r.path}`)
  }
  if (cur.parentQaRef) checkRef({ path: cur.parentQaRef, sha256: cur.parentQaSha256 })
  else reasons.push('parent_qa_missing')
  // Wave 7 / D-013@v1：当前有效父 QA 登记核验（终写锁内，含自愈#1/#2 恢复补注销）——旧 QA 文件在场且 SHA 一致不算有效；
  // 新登记（pass/fail）/登记丢失/指向错误/同路径内容替换一律阻断；父包归档前 runtime 登记须在场（手工搬目录不回收 runtime）
  for (const r of verifyParentQaCurrent(specBase, parentId, cur)) reasons.push(r)
  const reports = Array.isArray(cur.acceptanceReportRefs) ? cur.acceptanceReportRefs : []
  if (reports.length === 0) reasons.push('acceptance_report_refs_empty')
  for (const r of reports) checkRef(r)
  // task-11 / D-012@v1：锁内重解析报告绑定（子包重开/轮次变化后旧报告即过期）；证据路径按归档重映射解析
  {
    const inspectedForReports = inspectChildren(specBase, parentId, master, { project: master.project })
    const summaryLike = { parentId, active: master.active, requiredChildren: inspectedForReports.filter((c) => c.required !== false) }
    for (const rr of checkJointReportRefs(specBase, reports, summaryLike, { resolveRef: (p) => _resolveArchiveEvidence(specBase, p, parentId, destName) })) reasons.push(rr)
  }
  // task-10 / D-010@v1：子包身份核验/交付/轮次判定统一消费 master-status（inspectChildren + orphan 检测），
  // 与 inspectMaster/checkAdmission/acceptJoint/verifyJointBeforeArchive 同源；证据路径仍按归档重映射解析
  const required = (master.active.children || []).filter((c) => c.required !== false)
  const cds = Array.isArray(cur.childDeliveries) ? cur.childDeliveries : []
  for (const rc of collectRelationConflicts(specBase, parentId, master.active)) reasons.push(rc)
  const inspected = inspectChildren(specBase, parentId, master, { project: master.project })
  for (const ch of required) {
    const dir = String(ch.dir)
    const id = String(ch.id)
    const cIns = inspected.find((c) => c.childId === id && c.dir === dir)
    if (!cIns) { reasons.push(`child_missing:${dir}`); continue }
    if (cIns.identityOk === false) { reasons.push(`child_identity_conflict:${dir}`); continue }
    if (!cIns.delivered) {
      reasons.push(`child_not_delivered:${dir}`)
      for (const b of cIns.blockers || []) reasons.push(`${dir}:${b}`)
      continue
    }
    const cd = cds.find((x) => x && x.childId === id && x.childDir === dir) || cds.find((x) => x && (x.childId === id || x.childDir === dir))
    if (!cd) { reasons.push(`child_evidence_missing:${dir}`); continue }
    if (cd.deliveryRoundId !== cIns.deliveryRoundId) reasons.push(`child_round_mismatch:${dir}`)
    const evs = Array.isArray(cd.evidenceRefs) ? cd.evidenceRefs : []
    if (evs.length === 0) reasons.push(`child_evidence_refs_empty:${dir}`)
    for (const r of evs) checkRef(r, dir)
    // Wave 7 / D-013@v1：子包证据集合须与派生集合一一对应（证据路径按归档重映射与留档副本回退解析；自造自洽引用不算）
    for (const r of childEvidenceCoverage(specBase, cIns, master.active, cd, { resolveRef: (p) => _resolveArchiveEvidence(specBase, p, parentId, destName) })) reasons.push(r)
  }
  // r6 D-028@v1：父包归档硬门（终写守卫锁内 rename 前重验；自愈 selfHeal 走同函数传归档目录）——与归档入口/准入/旁路 change-delete 同源
  // r9 审查返修 F4：传 cwd——判定源按真实仓根解析（specBase 仓外/平台 specRoot 形态下 dirname(specBase) 回退会把 roots.main 指到非仓目录，
  // 同一事实在不同入口给出 def_head_unresolved 误导码）；归档门强制核验交付提交有效性（disposition）
  for (const r of verifyDeliveriesDisposed({ specBase, parentId, parentDir: baseDir, cwd }).reasons) reasons.push(r)
  return { ok: reasons.length === 0, reasons, project: master.project }
}

/**
 * 统一归档终写重验守卫（三入口共用）：非受管普通单变更零加锁快路径；父包持 master 锁重验
 * master.json/joint-acceptance.json/冻结/证据原字节 SHA-256；受管子包持 child 锁校验归属与
 * deliveryRoundId（子包可先于父独立归档，不要求父 joint）。锁域仅包「重验→rename→注销」，
 * 锁回调内失败一律 throw 经 finally 放锁，锁内不调用 process.exit。
 */
export async function verifyAndExecuteProtectedArchive({ pm, cwd, specBase, changeName, srcDir, destDir, archivedDir = null, selfHeal = false, archiveCtx = null, finalizeEvidence = null } = {}) {
  const baseDir = selfHeal ? (archivedDir || destDir) : srcDir
  const doUnregister = () => pm.unregisterChange(cwd, changeName, { archiveStepNames: typeof pm.archiveStepNamesForArchive === 'function' ? pm.archiveStepNamesForArchive() : null })
  // 终裁先于注销（九次复核返修 P1-1）：评审证据终裁失败时 change 必须保持 active——
  // 注销（发布 archived 终态）只发生在终裁成功之后；失败抛 ArchiveGuardError 由调用方阻断。
  const finalizeBeforeUnregister = () => {
    if (!finalizeEvidence) return
    try {
      enforceArchiveReviewEvidence({ destDir: selfHeal ? (archivedDir || destDir) : destDir, evidence: finalizeEvidence })
    } catch (e) {
      throw new ArchiveGuardError(['archive_finalize_failed'], `评审证据终裁失败（${(e && e.code) || (e && e.message) || e}）——保持 change 活跃，不注销不发布终态；重入将自动恢复终裁`)
    }
  }
  // task-09 / D-009@v1：受管关系唯一识别源——外层快路径与内层守卫同一判定（三源三态：master.json / approvals 独立回执 /
  // 活动+归档子包归属；另计 joint-acceptance.json 在场）。仅在 not_managed 时走普通单变更零加锁快路径；
  // 仅有回执（approval_without_master）、清单与回执双灭失但子包归属仍在（parent_relation_lost，含全部子包已归档形态）、
  // 损坏/不可读一律 fail-closed 阻断，不移动、不注销（含自愈#1/#2 补注销入口）。
  const rel = identifyManagedRelation({ specBase, parentId: changeName, changeDir: baseDir })
  if (rel.code === 'not_managed') {
    // 非受管普通单变更：零加锁快路径
    if (selfHeal) { finalizeBeforeUnregister(); doUnregister(); return { protected: false, moved: false, healed: true } }
    // 2027-01-01-master-child-delivered-gaps：跨仓子包在子仓无 ownership 走本分支归档——与受管子包分支同源同规则，
    // execute QA 当前登记有效且 pass 时把评审原字节留档进变更目录随包移动（无登记/登记无效/未 pass 零行为变化）。
    try {
      const curQa = resolveCurrentExecuteQa(specBase, changeName)
      const qaCopy = preservedQaPathFor(srcDir)
      if (curQa.state === 'ok' && curQa.qa && curQa.qa.pass && curQa.qa.path && existsSync(curQa.qa.path)) {
        writeFileSync(qaCopy, readFileSync(curQa.qa.path))
      } else if (existsSync(qaCopy)) {
        // 无有效 pass 登记时移除预植副本（与受管子包分支同规则：伪造副本不得随包留存蒙混 delivered）
        unlinkSync(qaCopy)
      }
    } catch (e) {
      throw new ArchiveGuardError(['execute_qa_preserve_failed'], `execute QA 留档副本写入失败：${e && e.message ? e.message : e}`)
    }
    mkdirSync(dirname(destDir), { recursive: true })
    try { renameSyncRetry(srcDir, destDir) } catch (e) {
      throw new ArchiveGuardError(['archive_move_failed'], `移动变更目录时出错（${e.message}）`)
    }
    if (!existsSync(destDir) || existsSync(srcDir)) throw new ArchiveGuardError(['archive_move_verify_failed'], '移动操作异常')
    finalizeBeforeUnregister()
    doUnregister()
    return { protected: false, moved: true }
  }
  // 角色混用（对抗审查 P0-A）：父包证据与本目录归属并存 → 不得走子包分支跳过父包联验重验，一律阻断
  if (rel.code === 'mixed_role' || (rel.childOwnership.state !== 'missing' && rel.kind !== 'child')) {
    throw new ArchiveGuardError(['mixed_role'], `目录 ${changeName} 同时持有父包证据与 master-ownership.json——父包与子包身份不可并存（疑似植入/错位），禁止归档：${rel.message || ''}`)
  }
  // approvals/ 不可读而清单在场（QA 审查 gap 4b）：回执无法核验 → 终写守卫独立阻断（入口门 classifyDefect 之外的第二道）
  if (rel.approvals.state === 'unreadable' && rel.kind !== 'child') {
    throw new ArchiveGuardError(['approvals_unreadable'], `父包 ${changeName} 的 approvals/ 目录不可读（${rel.approvals.reason}）——批准回执无法核验，禁止归档`)
  }
  if (rel.childOwnership.state !== 'missing') {
    const own = rel.childOwnership.record
    if (!own || typeof own !== 'object' || !own.parentId || !own.childId) {
      throw new ArchiveGuardError([rel.childOwnership.state === 'unreadable' ? 'ownership_unreadable' : 'ownership_corrupted'], `master-ownership.json ${rel.childOwnership.state === 'unreadable' ? '不可读' : '损坏'}（${rel.childOwnership.reason}）`)
    }
    const ownPath = join(baseDir, 'master-ownership.json')
    try {
      return await withStrictLock({ kind: 'child', project: own.project, key: own.childId, specBase, purpose: 'archive-guard-child' }, () => {
        const curOwn = JSON.parse(readFileSync(ownPath, 'utf8'))
        if (curOwn.project !== own.project || curOwn.parentId !== own.parentId || curOwn.childId !== own.childId) throw new ArchiveGuardError(['ownership_mismatch'], '子包归属记录与锁前身份不一致')
        // 父包侧独立核验（终轮审查 P1-1 洗白变体）：归属自述不作自证——父包 master.json（活动或已归档）须真实在场且
        // active 清单包含本 childId/dir、project 一致；指向不存在/未收录的父包一律 fail-closed，禁止把植入归属的目录当子包归档
        let pMasterVerified = null
        try {
          const pMaster = readMaster({ specBase, parentId: curOwn.parentId, allowArchivedParent: true })
          if (!pMaster || !pMaster.active) throw new ArchiveGuardError(['ownership_parent_unverified'], `父包 ${curOwn.parentId} 无有效 master.json（活动或归档）——子包归属无法独立核验，禁止归档`)
          if (pMaster.project !== curOwn.project) throw new ArchiveGuardError(['ownership_parent_unverified'], `父包 project=${pMaster.project} ≠ 归属 project=${curOwn.project}——禁止归档`)
          const entry = (pMaster.active.children || []).find((c) => String(c.id) === String(curOwn.childId) && String(c.dir) === String(changeName))
          if (!entry) throw new ArchiveGuardError(['ownership_parent_unverified'], `父包 ${curOwn.parentId} active 清单未包含子包 ${curOwn.childId}/${changeName}（orphan/错位归属）——禁止归档`)
          pMasterVerified = pMaster
        } catch (e) {
          if (e instanceof ArchiveGuardError) throw e
          throw new ArchiveGuardError(['ownership_parent_unverified'], `父包侧核验异常（${e && e.code ? e.code : e.message}）——fail-closed 禁止归档`)
        }
        // 2026-12-25-thin-skip-apply-pre-cancelled（FR-02）：--skip-apply 显式留痕归档接受已终态冻结（cancelled）的轮次
        //（cancel-child 先行处置、再补归档形态）；archiveCtx.skipApply 缺省/false 时仍只认 delivered——pending/invalidated 一律拒。
        const _roundArchivable = curOwn.roundState === 'delivered'
          || (Boolean(archiveCtx && archiveCtx.skipApply === true) && curOwn.roundState === 'cancelled')
        if (!_roundArchivable || !curOwn.deliveryRoundId) throw new ArchiveGuardError(['child_round_not_delivered'], `子包 ${own.childId} 尚未签发有效 deliveryRoundId（roundState=${curOwn.roundState}）——禁止归档`)
        if (archiveCtx && archiveCtx.deliveryRoundId && archiveCtx.deliveryRoundId !== curOwn.deliveryRoundId) throw new ArchiveGuardError(['child_round_mismatch'], `归档上下文 deliveryRoundId=${archiveCtx.deliveryRoundId} ≠ 归属记录 ${curOwn.deliveryRoundId}`)
        if (archiveCtx && archiveCtx.parentId && archiveCtx.parentId !== curOwn.parentId) throw new ArchiveGuardError(['ownership_mismatch'], '归档上下文 parentId 与归属记录不一致')
        // 路径身份按真实完成事实（Wave 7 对抗审查 P2-D：与 inspectChild 同源——flow-state 残留不改 run 路径身份，终写守卫不得按「flow-state 在场」放行完整子包）；
        // 父包侧无法派生时回退 flow-state 启发式
        const laneFull = (() => {
          try {
            const kids = pMasterVerified ? inspectChildren(specBase, curOwn.parentId, pMasterVerified, { project: curOwn.project }) : []
            const me = kids.find((c) => c.childId === String(curOwn.childId) && c.dir === String(changeName))
            return me ? me.lane === 'full' : !existsSync(join(baseDir, 'flow-state.yaml'))
          } catch { return !existsSync(join(baseDir, 'flow-state.yaml')) }
        })()
        // 交付证据核验：轻量须 close-receipt.md + change-patch.json；完整须四件套 + execute QA review 依据
        const evIssues = []
        // micro 极简变更消费者分支（2026-12-21-micro-spec-core）：无三件规格文档——证据核验接受
        // tasks.md + close-receipt.md（+ flow-state / change-patch）；不补三件；蒸馏口径由 distill 子步自带容错。
        const _microEv = inspectMicroChildArchiveEvidence({ baseDir })
        const _isMicroChild = _microEv.isMicro
        if (!laneFull) {
          if (!existsSync(join(baseDir, 'flow-state.yaml'))) evIssues.push('child_evidence_missing:flow-state.yaml')
          if (!existsSync(join(baseDir, 'close-receipt.md'))) evIssues.push('child_evidence_missing:close-receipt.md')
          if (!existsSync(join(baseDir, 'change-patch.json'))) evIssues.push('child_evidence_missing:change-patch.json')
          evIssues.push(..._microEv.issues)
        } else {
          for (const f of ['design.md', 'requirements.md', 'tasks.md']) if (!existsSync(join(baseDir, f))) evIssues.push(`child_evidence_missing:${f}`)
          const qaMarker = join(specBase, '.runtime', 'state', `current-stage-review-run-id-execute-${changeName}`)
          if (!existsSync(qaMarker)) evIssues.push('child_qa_review_missing')
        }
        if (evIssues.length > 0) throw new ArchiveGuardError(evIssues, `子包交付证据核验失败：${evIssues.join('；')}`)
        // 完整子包：execute QA 评审留档副本随目录归档（.runtime/stage-reviews 取证归档后回收；父包联验/归档重验改读留档副本——task-12）；
        // 以 runtime 评审为权威原字节覆盖写入（预植/伪造副本不得留存——对抗审查 P2-4）
        // Wave 7 对抗审查 P2-3：当前登记须三件自洽且 pass 才移动/写副本——marker 指向丢失目录或新登记 fail 时 fail-closed 不移动、不删除既有副本
        if (laneFull && !selfHeal) {
          const curQa = resolveCurrentExecuteQa(specBase, changeName)
          if (curQa.state !== 'ok') throw new ArchiveGuardError([`child_qa_${curQa.state}`], `子包 execute QA 当前登记无效（${curQa.reasons.join('；')}）——禁止归档，先经 register-stage-review 核实/重新登记有效评审`)
          if (!curQa.qa.pass) throw new ArchiveGuardError(['child_qa_not_pass'], `子包 execute QA 当前登记未 pass（spec=${curQa.qa.specVerdict} quality=${curQa.qa.qualityVerdict}）——不得以失真留档封存，禁止归档`)
          const qaCopy = preservedQaPathFor(baseDir)
          const qa = curQa.qa
          if (qa?.path && existsSync(qa.path)) {
            try { writeFileSync(qaCopy, readFileSync(qa.path)) } catch (e) { throw new ArchiveGuardError(['child_qa_preserve_failed'], `execute QA 留档副本写入失败：${e.message}`) }
          } else {
            // 无 runtime 评审可留档：既有副本来源不可证，移除防止预植件随包留存（终写守卫的 qa marker 校验已在上方拦截无评审形态）
            try { if (existsSync(qaCopy)) unlinkSync(qaCopy) } catch { /* ignore */ }
          }
        }
        if (!selfHeal) {
          mkdirSync(dirname(destDir), { recursive: true })
          try { renameSyncRetry(srcDir, destDir) } catch (e) { throw new ArchiveGuardError(['archive_move_failed'], `移动变更目录时出错（${e.message}）`) }
          if (!existsSync(destDir) || existsSync(srcDir)) throw new ArchiveGuardError(['archive_move_verify_failed'], '移动操作异常')
        }
        finalizeBeforeUnregister()
        doUnregister()
        return { protected: true, moved: !selfHeal, healed: selfHeal, lane: 'child', deliveryRoundId: curOwn.deliveryRoundId }
      })
    } catch (e) {
      if (e instanceof ArchiveGuardError) throw e
      throw new ArchiveGuardError([e && e.code ? e.code : 'archive_guard_failed'], e && e.message ? e.message : String(e))
    }
  }
  // 父包（master/joint）：master 锁内重验联合证据 → rename → 注销
  // task-09：清单缺失/损坏/不可读（含仅有回执、清单与回执双灭失但子包归属仍在、仅联验记录在场）在此统一 fail-closed，
  // 不再从 master-ownership.json 反推项目身份进入父包锁（禁止从目录反向重建批准关系）
  if (rel.master.state !== 'present') {
    throw new ArchiveGuardError([rel.code], `父包 ${changeName} 关系账本异常（${rel.code}）：${rel.message || ''}——禁止归档，请核实恢复`)
  }
  const project = rel.master.record.project
  try {
    return await withStrictLock({ kind: 'master', project, key: changeName, specBase, purpose: 'archive-guard-parent' }, () => {
      const destName = selfHeal ? basename(baseDir) : null
      const v = verifyJointArchiveEvidence({ specBase, parentId: changeName, baseDir, destName, cwd })
      if (!v.ok) throw new ArchiveGuardError(v.reasons.map((r) => `archive_guard:${r}`), `归档前联合验收终写重验未通过：${v.reasons.join('；')}`)
      if (!selfHeal) {
        mkdirSync(dirname(destDir), { recursive: true })
        try { renameSyncRetry(srcDir, destDir) } catch (e) { throw new ArchiveGuardError(['archive_move_failed'], `移动变更目录时出错（${e.message}）`) }
        if (!existsSync(destDir) || existsSync(srcDir)) throw new ArchiveGuardError(['archive_move_verify_failed'], '移动操作异常')
      }
      finalizeBeforeUnregister()
      doUnregister()
      return { protected: true, moved: !selfHeal, healed: selfHeal, lane: 'parent' }
    })
  } catch (e) {
    if (e instanceof ArchiveGuardError) throw e
    throw new ArchiveGuardError([e && e.code ? e.code : 'archive_guard_failed'], e && e.message ? e.message : String(e))
  }
}

/**
 * runArchiveChain —— 归档执行链（R7 切片二 task-02 从 archiveChangeDirectory 抽出，纯搬运）。
 *
 * 链面：未 apply 交付面检查（--skip-apply 留痕旁路）→ plan.md 硬校验（skipPlanCheck 旁路：
 * flow thin 轻量工件面无 plan.md，task-03 flow done 归档子步传 true；既有 archive 流程缺省
 * false 行为零变化）→ module-impact pending 死信校验 → 目标目录检查 → 目录搬移（rename 重试）
 * → 时间线烤制（fail-open，2026-09-28-archive-timeline-bake）→ unregisterChange 终态一致化
 * → archiveNarrowedGitAdd 窄化暂存 → 他者半归档残留探测。
 * 消费方：archiveChangeDirectory（既有 archive 流程）与 flow done 归档子步（R7）。
 *
 * @returns {Promise<void>} 失败面沿链内既有 process.exit 语义（纯搬运不改）。
 */
/**
 * 归档评审证据终裁（2026-12-18-thin-flow-doc-protocol 七次复核返修）：目录搬迁后以
 * 守卫确认的快照 raw（内存传递，不依赖搬迁期间可能被篡改的快照文件）重放归档证据——
 * review.json 与快照 digest 一致则不动；不一致/缺失则把在场文件隔离为
 * review.json.late-<ts>（随归档留痕）后 writeAtomicSync 重放（atomic rename 替换 inode，
 * 持旧 fd 的迟到写入落不到新证据路径）。review-evidence.json 本体被篡改时同源重放。
 * 豁免/turbo/v2 无证据（evidence=null）零行为。搬迁后目录归本链独占，此处是终裁点。
 */
export function enforceArchiveReviewEvidence({ destDir, evidence = null }) {
  if (!evidence || typeof evidence.raw !== 'string' || !evidence.sha256) {
    return { applied: false, consistent: false, reason: 'no-evidence' }
  }
  const digestOf = (t) => createHash('sha256').update(String(t).replace(/\r\n/g, '\n'), 'utf8').digest('hex')
  const reviewPath = join(destDir, 'review.json')
  let current = null
  try { current = readFileSync(reviewPath, 'utf8') } catch { /* 缺失按重放处理 */ }
  const curDigest = current == null ? null : digestOf(current)
  let applied = false
  let quarantinedTo = null
  if (curDigest !== evidence.sha256) {
    if (current != null) {
      // 故障注入钩子（仅测试 SILLYSPEC_TEST_FAULT_INJECT=late-quarantine-eperm，生产零行为）
      if (process.env.SILLYSPEC_TEST_FAULT_INJECT === 'late-quarantine-eperm') {
        const eInj = new Error('注入：迟到件隔离 EPERM'); eInj.code = 'EPERM'; throw eInj
      }
      const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '')
      quarantinedTo = `${reviewPath}.late-${ts}`
      let n = 1
      while (existsSync(quarantinedTo)) quarantinedTo = `${reviewPath}.late-${ts}-${n++}`
      renameSyncRetry(reviewPath, quarantinedTo)
    }
    // 故障注入钩子（仅测试 SILLYSPEC_TEST_FAULT_INJECT=evidence-replay-eperm，生产零行为）
    if (process.env.SILLYSPEC_TEST_FAULT_INJECT === 'evidence-replay-eperm') {
      const eInj = new Error('注入：证据重放 EPERM'); eInj.code = 'EPERM'; throw eInj
    }
    writeAtomicSync(reviewPath, evidence.raw)
    applied = true
    console.warn(`⚠️ 评审证据终裁：归档 review.json 与已确认快照不一致（冻结后迟到覆盖），迟到件已隔离为 ${basename(quarantinedTo || 'review.json.late-missing')}，归档证据以确认快照为准`)
  }
  // 快照文件本体同源重放（搬迁期间被篡改则恢复为守卫确认的 raw）
  let evidenceReplayed = false
  const evidencePath = join(destDir, 'review-evidence.json')
  let evidenceNow = null
  try { evidenceNow = readFileSync(evidencePath, 'utf8') } catch { /* 缺失按重放处理 */ }
  if (evidenceNow == null || digestOf(evidenceNow) !== evidence.sha256) {
    writeAtomicSync(evidencePath, evidence.raw)
    evidenceReplayed = true
  }
  return { applied, quarantinedTo, missing: applied && current == null, consistent: !applied, evidenceReplayed }
}

export async function runArchiveChain({ pm, cwd, specBase, changeName, srcDir, destDir, skipApply = false, skipPlanCheck = false, deliverableFiles = null, docsIncrement = null, extraDocs = null, graphWarmImpl = null, archiveCtx = null, confirmedReviewEvidence = null, resumeFinalize = false } = {}) {
  const archiveDir = dirname(destDir) // 抽取补：原闭包变量（changes/archive），从 destDir 推导等价
  // ── 模块文档认领 advisory（资产三小件③，2026-09-23）──
  // flow done/burst 收口不产生模块文档增量（旧流程挂在 execute/verify 步骤）——交付面 ×
  // module-map 交集 ≥1 且无 .sillyspec/docs/** 增量 → 一行警告列未认领模块卡。advisory 不
  // 阻断；fail-open（异常零输出）。交付面来源：调用方显式清单优先（burst 等未来调用方），
  // 缺省从 srcDir/flow-state.yaml 的 baseline_commit 自算（deriveFlowDeliverableFace）；非 flow
  // 变更（无 flow-state.yaml）跳过——legacy archive 已有 module-impact「更新结果」死信硬门。
  try {
    const face = (deliverableFiles !== null && docsIncrement !== null)
      ? { deliverableFiles, docsIncrement }
      : deriveFlowDeliverableFace({ cwd, srcDir })
    const docMsg = face ? buildArchiveModuleDocAdvisory({ specBase, ...face }) : null
    if (docMsg) console.warn(docMsg)
  } catch { /* advisory fail-open：任何异常不碰归档链 */ }
  // ── 归档收口（2026-09-14-change-ownership-guards task-03 / FR-02 / D-002@v1）──
  // worktree 有未 apply 交付面 → 归档阻断：归档会注销 change + 清理 worktree（目录/分支/meta），
  // 交付物失去进主仓通道，形成「归档完成但交付物未进主仓」悬空态（troubleshooting §65 事件①
  // 的代劳窗口放大器）。只拦不代跑（design 非目标：脏重叠场景人确认更稳）。--skip-apply 显式
  // 跳过并留痕（控制台输出 + skip-apply.record.json 随归档包留存，可审计）。无 worktree
  // （meta 缺失/in-place/native）或零交付面 → 零行为变化。探测用 applyWorktree checkOnly
  // （只读零写盘，Gate 全收集不落盘、不短路）。
  try {
    // 2026-12-25-thin-managed-skip-apply（四轮评审 P1）：终裁恢复模式（resumeFinalize）下 srcDir 已搬走——
    // 闸门按归档侧 skip-apply.record.json 派生 skipApply（重入未必再带旗标），留痕写入落点按
    // resumeFinalize ? destDir : srcDir（归档侧已存在则不重写，冻结件保持原字节）。
    const _gateSkipApply = skipApply || (resumeFinalize === true && existsSync(join(destDir, 'skip-apply.record.json')))
    const writeSkipApplyRecord = (obj) => {
      const p = join(resumeFinalize ? destDir : srcDir, 'skip-apply.record.json')
      if (resumeFinalize && existsSync(p)) return
      writeFileSync(p, JSON.stringify(obj, null, 2) + '\n')
    }
    const { WorktreeManager } = await import('../worktree.js')
    const wmGate = new WorktreeManager({ cwd })
    const gateMeta = wmGate.getMeta(changeName)
    if (gateMeta
      && gateMeta.mode !== 'in-place-fallback'
      && gateMeta.mode !== 'native-worktree'
      && gateMeta.worktreePath
      && existsSync(gateMeta.worktreePath)) {
      const { applyWorktree } = await import('../worktree-apply.js')
      // 交付路径分流（2026-12-18-master-worktree-delivery-routing task-07）：MASTER 受管子包先按 lane 判——
      // 已集成（integrated[] 同轮在场）→ 放行归档；未集成 → 阻断并指路 apply --target-branch（不是普通 apply）；
      // defect → 阻断指路人工核实。ordinary / bootstrap_direct 保持原 checkOnly 探测零变化。
      const { resolveDeliveryRouting, resolveRoutingSpecBase, DELIVERY_LANE } = await import('../worktree-delivery-routing.js')
      const _specBaseForGate = specBase || resolveRoutingSpecBase({ cwd })   // 调用方传入的 spec 根优先（平台模式 specRoot 在仓外），缺省回平台指针/仓内
      let _routing = null
      try { _routing = resolveDeliveryRouting({ specBase: _specBaseForGate, cwd, changeName }) } catch { _routing = null }
      const _lane = _routing ? _routing.lane : DELIVERY_LANE.DEFECT
      if (_lane === DELIVERY_LANE.INTEGRATION_BRANCH || _lane === DELIVERY_LANE.DEFECT) {
        if (_lane === DELIVERY_LANE.DEFECT) {
          const _defects = _routing ? _routing.defects.join('、') : 'identification_failed'
          if (!_gateSkipApply) {
            console.error(`❌ 归档失败：受管关系/交付目标账本异常（${_defects}）——禁止归档、apply 与 cleanup；请人工核实 master-ownership.json 与父包账本`)
            console.error(`   确认无需处理（纯探索性变更等）: 轻量跑道 sillyspec flow done --change ${changeName} --skip-apply；完整流程 sillyspec run archive --done --confirm --skip-apply（显式跳过并留痕归档记录）`)
            process.exit(1)
          }
          // 对抗审查返修（A gap2）：defect + --skip-apply 与 integration_branch / ordinary 同款留痕（此前零输出零记录）
          console.warn(`⚠️  已按 --skip-apply 跳过受管关系异常检查（defects: ${_defects}）——留痕归档记录`)
          writeSkipApplyRecord({ schemaVersion: 1, change: changeName, flag: '--skip-apply', skippedAt: new Date().toISOString(), deliverableCount: null, deliverableFiles: [], managedChild: { childId: _routing?.childId ?? null, targetBranch: null, round: null }, routingDefect: _routing?.defects ?? ['identification_failed'], note: '归档时显式跳过受管关系异常检查（--skip-apply）：归属/目标账本异常未处理，本记录随归档包留存供审计' })
        } else if (!_routing.alreadyIntegrated) {
          if (!_gateSkipApply) {
            console.error(`❌ 归档失败：受管子包 ${_routing.childId} 尚未集成到 ${_routing.targetBranch?.name || '集成分支'}（roundState=${_routing.roundState ?? 'none'} deliveryRoundId=${_routing.deliveryRoundId ?? '无'}）——归档会清理 worktree，交付将失去进集成分支的通道`)
            console.error(`   先完成目标分支预检与正式交付: sillyspec worktree assess ${changeName}${_routing.readyForApply ? `；预检: sillyspec worktree apply ${changeName} --target-branch ${_routing.targetBranch.name} --repo ${_routing.targetBranch.repo} --expect-tip ${_routing.targetBranch.tip} --expect-round ${_routing.deliveryRoundId} --check-only --json` : ''}`)
            if (!_routing.readyForApply) console.error(`   轮次未签发/已失效：先完成 run execute --done 由父包签发 deliveryRoundId；禁止 apply 与 cleanup`)
            // 2026-12-25-thin-managed-skip-apply：处方双通道化——轻量跑道（flow-state 在场）用 flow done --skip-apply
            //（cancel 当轮 + 留痕归档）；完整流程保留 run archive 通道。此前轻量跑道跑 run archive 会被轻量跑道门拒（死路实证）。
            console.error(`   确认无需 apply（轻量跑道: sillyspec flow done --change ${changeName} --skip-apply——轮次终态冻结 cancelled + 留痕归档；完整流程: sillyspec run archive --done --confirm --skip-apply）——⚠️ required 子包慎用：冻结后父包按未交付阻断`)
            process.exit(1)
          }
          console.warn(`⚠️  已按 --skip-apply 跳过受管子包未集成检查（${_routing.childId} → ${_routing.targetBranch?.name}）——留痕归档记录`)
          writeSkipApplyRecord({ schemaVersion: 1, change: changeName, flag: '--skip-apply', skippedAt: new Date().toISOString(), deliverableCount: null, deliverableFiles: [], managedChild: { childId: _routing.childId, targetBranch: _routing.targetBranch?.name ?? null, round: _routing.deliveryRoundId ?? null }, note: '归档时显式跳过受管子包未集成检查（--skip-apply）：交付物未确认进集成分支，本记录随归档包留存供审计' })
        }
        // alreadyIntegrated → 放行（已落地集成分支，归档门无未 apply 面）
      } else {
      const checkApply = applyWorktree(changeName, { cwd, checkOnly: true })
      const face = (checkApply && Array.isArray(checkApply.changedFiles)) ? checkApply.changedFiles : []
      if (face.length > 0) {
        const facePreview = `${face.slice(0, 5).join('、')}${face.length > 5 ? ' 等' : ''}`
        if (!_gateSkipApply) {
          console.error(`❌ 归档失败：worktree 存在未 apply 的交付面（${face.length} 个文件：${facePreview}）`)
          console.error(`   归档会清理 worktree（目录+分支+meta），交付物将失去进主仓的通道，形成「归档完成但交付物未进主仓」悬空态。`)
          console.error(`   先 apply 再归档: sillyspec worktree apply ${changeName}`)
          console.error(`   确认无需 apply（交付面已由其他会话落地/纯探索性变更等）: sillyspec run archive --done --confirm --skip-apply（显式跳过并留痕归档记录）`)
          process.exit(1)
        }
        console.warn(`⚠️  已按 --skip-apply 跳过未 apply 交付面检查（${face.length} 个文件未确认落地主仓：${facePreview}）——留痕归档记录`)
        writeSkipApplyRecord({
          schemaVersion: 1,
          change: changeName,
          flag: '--skip-apply',
          skippedAt: new Date().toISOString(),
          deliverableCount: face.length,
          deliverableFiles: face,
          note: '归档时显式跳过未 apply 交付面检查（--skip-apply）：交付物未确认进主仓，本记录随归档包留存供审计',
        })
      }
      } // ordinary / bootstrap_direct 分支闭合（task-07 交付路径分流 else）
    }
  } catch (e) {
    // 探测自身异常 fail-open 留痕：归档主流程既有失败面（rename/git/清理）不叠加；正常路径
    // 的阻断语义不受影响（无异常时 face 判定照常生效）。
    console.warn(`⚠️  归档前未 apply 交付面探测失败（不阻断归档）: ${e && e.message ? e.message : e}`)
  }
  // 移动前硬校验：变更包必须含 plan.md，否则不该归档。
  // 在移动前阻断（而非移动后），目录尚未动，用户可直接修复后重试。
  // skipPlanCheck（R7 切片二 / task-03 flow 轻量工件面）：flow-state 在场的 thin change 无
  // plan.md（轻量工件面四件套），flow done 归档子步传 true 旁路；既有 archive 流程缺省 false 零变化。
  if (!skipPlanCheck && !existsSync(join(srcDir, 'plan.md'))) {
    console.error(`❌ 归档失败：变更目录缺少 plan.md（${srcDir}）`)
    console.error(`   plan.md 是归档的必需产物。请先补全 plan 阶段产出再归档。`)
    process.exit(1)
  }
  // 移动前硬校验（债单 D-5）：module-impact.md「更新结果」表存在 pending 死信 → 阻断。
  // 修复场景：perf-remediation 类变更把文档同步显式推给 archive（「（execute 完成后由 archive
  // 阶段同步）| 待办 | pending」），archive 又没做 → 带 pending 归档且 verify 全 PASS，死信无人回填。
  // 只查「## 更新结果」段内表格行的状态列（末列）精确匹配 pending/待办/未同步——不做全文 grep，
  // 防 sync_manual_get_pending / pending_review 等代码标识符误报。
  const impactPath = join(srcDir, 'module-impact.md')
  if (existsSync(impactPath)) {
    const pendingRows = extractPendingDocSyncRows(readFileSync(impactPath, 'utf8'))
    if (pendingRows.length > 0) {
      console.error(`❌ 归档失败：module-impact.md「更新结果」表存在 ${pendingRows.length} 个未清 pending/待办项（死信）`)
      for (const row of pendingRows) console.error(`   - ${row}`)
      console.error(`   这些文档同步项从未落地。请先完成同步并回填状态为 done/skipped（说明原因），再归档。`)
      process.exit(1)
    }
  }
  if (resumeFinalize) {
    // 终裁恢复模式（八次复核返修）：目录已搬迁到位、终裁失败阻断后重入——跳过一切
    // 搬迁前校验与搬迁动作，直接执行评审证据终裁与归档收尾（注销/暂存幂等）。
    if (!existsSync(destDir)) {
      console.error(`❌ 归档终裁恢复失败：归档目录不在场（${destDir}）——无可恢复终裁面，核对后处置`)
      process.exit(1)
    }
    console.log('🔁 终裁恢复模式：目录已搬迁到位，跳过搬迁动作，直接执行评审证据终裁与归档收尾')
  } else if (existsSync(destDir)) {
    // 幂等自愈（坑 2026-11-13-flow-done-timeout-archive-half-state，2026-11-13 实证）：flow done
    // 外层超时被杀在 archive 子步中途——归档目录已写全（flow-state 子步全 done）但源目录残留
    // 少量后续写入的未跟踪件；重跑撞「目标目录已存在」硬错，误删源目录则连恢复锚点都丢。
    // 归档件完备（substeps 全 done）即判定上次归档已完成：自愈收口（注销+清理+成功返回）。
    // 不完备（子步有非 done/无 flow-state）= 真冲突（同名重名/半写归档），维持硬错。
    let _archivedComplete = false
    try {
      const fst = readFileSync(join(destDir, 'flow-state.yaml'), 'utf8')
      const mm = /^substeps:\n((?:[ \t]+[\w-]+:[^\n]*\n?)+)/m.exec(fst)
      if (mm) {
        const entries = [...mm[1].matchAll(/[ \t]+([\w-]+):\s*(\S+)/g)]
        _archivedComplete = entries.length > 0 && entries.every(([, , v]) => v === 'done')
      }
    } catch { /* 归档 flow-state 缺失/不可读 → 不完备 → 硬错 */ }
    if (_archivedComplete) {
      const _dn = basename(destDir)
      console.log(`ℹ️ 归档目录已存在且 flow-state 子步全 done（${_dn}）——判定上次归档实际已完成（外层超时中断形态），自愈收口`)
      try {
        await verifyAndExecuteProtectedArchive({ pm, cwd, specBase, changeName, srcDir, destDir, archivedDir: destDir, selfHeal: true, archiveCtx, finalizeEvidence: confirmedReviewEvidence })
      } catch (e) {
        console.error(`❌ 归档自愈终写重验未通过（${e.code || e.message}）：${e.message || e}`)
        if (Array.isArray(e.reasons)) for (const r of e.reasons) console.error(`   - ${r}`)
        console.error('   禁止补注销；请核对归档件/证据或搬回 changes/ 补齐联合验收后重试。')
        process.exit(1)
      }
      // 自愈路径终裁已在 verifyAndExecuteProtectedArchive 内完成（终裁先于注销，九次复核返修 P1-1）
      await archiveWorktreeCleanup(cwd, changeName, specBase, {})
      if (existsSync(srcDir)) {
        console.warn(`   源目录残留 ${srcDir}（上次中断后的未跟踪件）——核对后可手工清理；残留件可能比归档件新，勿直接覆盖归档目录`)
      }
      console.log(`📦 已自愈归档：${changeName} → archive/${_dn}/`)
      return destDir
    }
    console.error(`❌ 归档失败：目标目录已存在 ${destDir}`)
    console.error(`   且其 flow-state 子步未全 done（不完整归档/同名冲突）——核对 destName 与归档件完整性；确认作废可整目录移走后重跑`)
    process.exit(1)
  }
  // task-09 / D-009@v1：快路径判定与内层守卫同源——唯一识别源判 not_managed 才走零加锁快路径；
  // 仅有回执 / 清单与回执双灭失但（活动或归档）子包归属仍在 / 仅联验记录在场 / 损坏不可读 一律进受管守卫 fail-closed
  // resumeFinalize（八次复核返修）：目录已搬迁到位，整段搬迁动作跳过，直接进入终裁与收尾。
  let _protectedArchive = true
  let _archiveGuarded = false
  if (!resumeFinalize) {
    try {
      _protectedArchive = identifyManagedRelation({ specBase, parentId: changeName, changeDir: srcDir }).code !== 'not_managed'
    } catch {
      _protectedArchive = true // 识别异常 fail-closed：交给受管守卫报错
    }
    if (_protectedArchive) {
      try {
        await verifyAndExecuteProtectedArchive({ pm, cwd, specBase, changeName, srcDir, destDir, archiveCtx, finalizeEvidence: confirmedReviewEvidence })
        _archiveGuarded = true
      } catch (e) {
        console.error(`❌ 归档终写重验/移动失败（${e.code || e.message}）：${e.message || e}`)
        if (Array.isArray(e.reasons)) for (const r of e.reasons) console.error(`   - ${r}`)
        console.error('   保留现场；修复联合证据或在 changes/ 补齐联验后重试（禁止少验/手造 JSON 绕过）。')
        process.exit(1)
      }
    } else {
      // 非受管普通单变更：零加锁快路径（原行为等价）
      mkdirSync(archiveDir, { recursive: true })
      // 故障注入钩子（仅测试 SILLYSPEC_TEST_FAULT_INJECT=archive-move-eperm，生产零行为）：
      // 模拟 renameSyncRetry 重试耗尽失败路径（目录被占用形态），验证搬迁失败重入的冻结语义。
      if (process.env.SILLYSPEC_TEST_FAULT_INJECT === 'archive-move-eperm') {
        console.error('❌ 归档失败：移动变更目录时出错（注入 EPERM）')
        console.error('   常见原因：变更目录内文件被 IDE / 杀毒 / 索引占用，已重试 5 次仍失败。请关闭相关程序后重试。')
        process.exit(1)
      }
      try {
        renameSyncRetry(srcDir, destDir)
      } catch (e) {
        console.error(`❌ 归档失败：移动变更目录时出错（${e.message}）`)
        console.error(`   常见原因：变更目录内文件被 IDE / 杀毒 / 索引占用，已重试 5 次仍失败。请关闭相关程序后重试。`)
        process.exit(1)
      }
      if (!existsSync(destDir) || existsSync(srcDir)) {
        console.error('❌ 归档校验失败：移动操作异常')
        process.exit(1)
      }
    }
  }

  // ── 归档评审证据终裁（2026-12-18-thin-flow-doc-protocol 七次复核返修）──搬迁后目录归
  // 本链独占：以守卫确认的快照重放 review.json / review-evidence.json，收据落盘（证据冻结
  // 点）后迟到覆盖一律隔离留痕，不污染归档证据。豁免/turbo/v2 传 null 零行为。
  // 终裁失败必须阻断成功状态（八次复核返修）：证据未确认不得注销/标记归档完成——
  // 目录已搬迁属「待终裁」可恢复态，重入 flow done 从归档目录可信快照自动续终裁。
  try {
    enforceArchiveReviewEvidence({ destDir, evidence: confirmedReviewEvidence })
  } catch (e) {
    console.error(`❌ 归档评审证据终裁失败（${(e && e.code) || (e && e.message) || e}）——归档目录已搬迁但证据未确认，不宣告归档完成`)
    console.error(`   重跑 sillyspec flow done --change ${changeName} 将从归档目录可信快照自动恢复终裁（无需人工搬回目录）`)
    process.exit(1)
  }

  // ── 时间线烤制（2026-09-28-archive-timeline-bake）──事件流机本位（.runtime gitignore），
  // 归档时把合成时间线 + 原始事件副本烤进归档目录（跨机进 git）；fail-open：跳过/失败一行
  // 注记不阻断归档。位于 rename 之后（目录归本链独占、destName 文件面完整）、窄化 git add
  // 之前（烤制文件随 archiveNarrowedGitAdd 确定性进暂存）。受管路径已在终写锁内完成注销（最小锁域）。
  try {
    const baked = await bakeArchiveTimeline({ cwd, specBase, changeName, destDir })
    if (baked.skipped) console.log(`⏭️ 时间线烤制跳过：${baked.reason}`)
    else if (baked.ok) console.log(`📦 时间线烤制完成：${baked.files.join('、')}（随归档包进 git）`)
    else console.warn(`⚠️ 时间线烤制失败（不阻断归档）: ${baked.error}`)
  } catch (e) {
    console.warn(`⚠️ 时间线烤制异常（不阻断归档）: ${e && e.message ? e.message : e}`)
  }

  // 正常路径同样走终态一致化（坑 manual-archive-desync-status-only）：标准 --done --confirm 流程
  // 中 completeStep 随后也会逐项完成，此处先收尾是幂等写同值——保证任何走出本函数的归档终态一致。
  // 受管路径已在终写锁内注销，此处不重复调用。
  if (!_archiveGuarded) {
    pm.unregisterChange(cwd, changeName, { archiveStepNames: typeof pm.archiveStepNamesForArchive === 'function' ? pm.archiveStepNamesForArchive() : null })
  }

  // CLI 下沉 git add（坑4，FR-04）：确定性暂存归档目录 + 模块文档，不靠 step5 prompt 驱动。
  // step5 prompt 的 git add 保留作幂等兜底；POSIX 路径跨平台（git 接受正斜杠）。
  // safeGit 内部已 try-catch（返回 {value,error} 不抛），外层 try 兜底防御；失败不阻断归档
  // （目录已移动 + change 已注销），由 step5 prompt git add + agent git status 核对兜底。
  // ql-20260915-001 修复④（坑 archive-git-add-sweeps-parallel-docs，2026-09-14 实证：目录级
  // pathspec 把并行会话同目录未提交文件夹带进共享暂存区）：改为窄化——changes 侧只 add 本变更
  // 归档目录 archive/<destName>/，docs 侧按 module-impact「更新结果」done 行精确文件集；无
  // 声明面时不 add docs（2026-11-30 起，见 archiveNarrowedGitAdd）。
  // destName 推导（2026-10-05-flow-tail-polish 根因修复）：本链签名无 destName——此前下方
  // 调用引用未声明标识符抛 ReferenceError 被空 catch 静默吞，archiveNarrowedGitAdd 在 flow
  // done 路径从未生效（归档目录/knowledge/docs 自动暂存全失效，靠 agent 手工兜底——实测
  // porcelain 实证）。basename(destDir) 与调用方 destDir 恒一致（flow.js 与 run archive 同构）。
  const destName = basename(destDir)
  // FR-02（2026-11-27-changes-dir-platform-default / D-004@v2）：changes/ 面暂存按
  // changes.doc_tracking 分支——platform/never（不入库）下归档面短路（.gitignore 在位时
  // add ignored 路径报 fatal=每轮收口告警面）；knowledge/docs 面与枚举解耦照常。
  const docTracking = readDocTrackingFromRepo(cwd).value
  // 蒸馏台账（2026-12-18-shared-repo-change-ownership task-04 / FR-05）：本归档链 distill 产物只认
  // cli-claims 台账内可信凭证（preStateTrusted && writeVerified && afterHash 与磁盘一致）——窄化 add 与
  // 提交指引共用同一清单；台账缺失如实说明，不按 .sillyspec/knowledge|docs 前缀扫描暂存区/工作区认领。
  let distillLedger = { ok: false, paths: [], excluded: [] }
  try {
    const { ownedDistillPathsFromLedger } = await import('../write-claims.js')
    distillLedger = ownedDistillPathsFromLedger({ specBase, change: changeName, repoRoot: cwd })
  } catch { /* 台账读取失败按缺失处理（不回退前缀扫描） */ }
  try {
    archiveNarrowedGitAdd({ cwd, specBase, destDir, destName, extraDocs, docTracking, ownedDistillPaths: distillLedger.paths, distillLedgerMissing: !distillLedger.ok })
  } catch (e) {
    console.warn(`⚠️ 归档窄化 git add 异常（不阻断归档，交付面靠下方探测块兜底/agent git status 核对）: ${(e && e.message) || e}`)
  }

  // ── 他者半归档残留探测（坑 archive-other-residual-rename，2026-08-21 实证）──
  // 并行变更的手动归档把 R 残留（源目录 rename 目标行）留在暂存区；本变更归档提交时
  // git status 显示它们，agent 会误判「还没提交完 / 要做第二次提交」。区分：
  //   本变更：未暂存的源侧移动（` D changes/<me>/...` + 未跟踪 archive/<me>/...）→ 补暂存
  //           让归档成单次原子提交；
  //   他者：已暂存的 rename（`R  changes/<他人>/... -> changes/archive/<他人>/...`）→ 只 warn
  //         提示归属（不 stage 不动——别人的归别人的）。
  try {
    // -uall 同 knowledge 段（2026-11-27-changes-dir-platform-default）：untracked 逐文件化——
    // 非 repo 值下 changes 面不 add，.sillyspec/ 顶层聚合会让 knowledgePending 漏检。
    const raw = gitQuiet(cwd, ['status', '--porcelain', '-uall'], { trim: false, timeout: 30000 })
    if (raw && raw.trim()) {
      const changesPrefix = '.sillyspec/changes/'
      const minePaths = []
      const othersResidual = []
      // 兜底信号（2026-10-05-flow-tail-polish）：正常路径 archiveNarrowedGitAdd 已暂存归档目录
      // 与 knowledge——这两个信号只在窄化 add 失败降级时非空/置位
      let untrackedArchiveHit = false
      const knowledgePending = []
      for (const line of raw.split('\n')) {
        if (!line || line.length < 4) continue
        const x = line[0], y = line[1]
        const body = line.slice(3).trim()
        const arrow = body.indexOf(' -> ')
        const src = arrow !== -1 ? body.slice(0, arrow).replace(/^"|"$/g, '') : null
        const dst = (arrow !== -1 ? body.slice(arrow + 4) : body).replace(/^"|"$/g, '')
        if (x === 'R' && y === ' ' && arrow !== -1 && dst.startsWith(changesPrefix + 'archive/')) {
          // 已暂存 rename → 半归档残留；按目标目录名归属他者变更
          const m = /^\.sillyspec\/changes\/archive\/([^/]+)\//.exec(dst)
          const owner = m ? m[1] : '?'
          if (owner !== changeName) othersResidual.push(owner)
        } else if (x === ' ' && (y === 'D' || y === 'A' || y === 'M')) {
          // 未暂存的源侧移动：源目录 D / 新位置 A——指向本变更的补暂存
          const p = dst || src
          if (p && (p.startsWith(changesPrefix + changeName + '/')
                    || p.startsWith(changesPrefix + 'archive/' + changeName + '/'))) {
            minePaths.push(p)
          }
        } else if (x === '?' && y === '?') {
          // 未跟踪兜底：归档新目录（目录聚合/逐文件两形态都收，archive/<me>/ 专属本变更零共享）
          if (dst === `${changesPrefix}archive/${changeName}/` || dst.startsWith(`${changesPrefix}archive/${changeName}/`)) {
            untrackedArchiveHit = true
          } else if (dst.startsWith('.sillyspec/knowledge/')) {
            knowledgePending.push(dst)
          }
        } else if (x === ' ' && y === 'M' && dst.startsWith('.sillyspec/knowledge/')) {
          // knowledge 未暂存修改（同兜底语义）
          knowledgePending.push(dst)
        }
      }
      if (minePaths.length > 0 && docTracking === 'repo') {
        // ql-20260915-001 修复④：补暂存源侧移动改精确 pathspec（minePaths 已按本变更目录名
        // 过滤，chunkPaths 分批防 Windows argv 上限）——原 add -A -- .sillyspec/changes/ 目录级
        // 会顺带扫入并行会话在 changes/ 下的未提交文件（坑 archive-git-add-sweeps-parallel-docs
        // 同坑不同点；git add -- <已删路径> 即暂存删除，语义等价 -A 限本变更面）。
        // 坑 archive-stage-claim（2026-10-06-module-map-list-leak 收口实测）：safeGit 不抛错返回
        // {value,error}——此前忽略返回值无条件打成功提示，add 失败（index.lock 竞态等）时假成功。
        const staged = stageArchiveSourceSideMoves({ cwd, paths: minePaths })
        const msg = renderStageSourceSideMovesMessage(staged)
        if (msg) (staged.ok ? console.log : console.warn)(msg)
      }
      if (untrackedArchiveHit && docTracking === 'repo') {
        // 非 repo（不入库）时同样短路——untracked 的 archive/<me>/ 面是设计态，不补暂存不打提示
        // 文件级枚举补暂存（守 AGENTS.md 规则 11 不用目录级 add；实际仅窄化 add 降级时可达）
        try {
          const archFiles = []
          const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else archFiles.push(p) } }
          walk(destDir)
          const rel = archFiles.map((p) => relative(cwd, p).replace(/\\/g, '/'))
          for (const batch of chunkPaths(rel)) safeGit(cwd, ['add', '--', ...batch])
          console.log(`🧾 已补暂存未跟踪的归档目录文件（${rel.length} 项，archive/${changeName}/ 专属本变更——窄化 add 降级兜底）`)
        } catch (e) {
          console.warn(`⚠️ 归档目录兜底补暂存失败（请手工 git add -- .sillyspec/changes/archive/${changeName}/ 下文件）: ${(e && e.message) || e}`)
        }
      }
      if (knowledgePending.length > 0) {
        console.log(`📎 归档提交待办（knowledge 蒸馏产物未暂存——核对归属后随归档提交一并带上）：`)
        console.log(`   git add -- ${knowledgePending.join(' ')}`)
      }
// 归档提交一笔到位提示（2026-10-06-litest-p1-fixes 实测 b112d738/2c8fd25c：git commit
// -- <pathspec> 是部分提交——rename 条目 pathspec 只匹配 archive/ 侧时提交树里源文件
// 不会被删（D 留暂存区，源侧得再来一笔）。补暂存只保证暂存面完整，提交 pathspec 仍由
// agent 掌握）。聚合本变更归档面全量 staged 路径打印可直接执行的一笔到位 commit 命令。
// 2026-10-06-archive-cmd-race-and-brief 竞态加固：真仓实测（flow-status-json 收尾）照抄执行报
// pathspec did not match——共享仓多会话/后台同步可在「打印→执行」窗口瞬改暂存区，单会话镜像
// 复盘命令干净（竞态即现即逝）。照抄暂存面不可靠，pathspec 构成按稳定性分级（见
// resolveArchiveCommitPathspecs JSDoc）；无 staged 面不打印（幂等重入）。
// 2026-12-01-archive-epilogue-doctracking：改由纯函数 renderArchiveCommitHint 渲染——按
// doc_tracking 分支（platform/never=不入库说明，无 A/R 断言与 🚨；repo=按暂存实态分措辞，
// untracked 归档目录前置 git add），消除「平台态硬编码 A/R」与「照抄 fatal」两处缺陷。
try {
  const stagedRaw = gitQuiet(cwd, ['diff', '--cached', '--name-status'])
  const headTreeRaw = gitQuiet(cwd, ['ls-tree', '-r', '--name-only', 'HEAD'])
  const hint = renderArchiveCommitHint({
    docTracking,
    changeName,
    stagedNameStatus: String(stagedRaw || ''),
    headTreeFiles: String(headTreeRaw || ''),
    existsFn: (p) => { try { return existsSync(join(cwd, p)) } catch { return false } },
    untrackedShared: collectUntrackedSharedPaths(cwd, distillLedger.paths),
    ownedDistillPaths: distillLedger.paths,
    distillLedgerMissing: !distillLedger.ok,
    distillExcluded: distillLedger.excluded,
  })
  for (const { level, text } of hint.lines) {
    if (level === 'error') console.error(text)
    else if (level === 'warn') console.warn(text)
    else console.log(text)
  }
} catch { /* 提示失败不阻断归档（advisory） */ }
      if (othersResidual.length > 0) {
        const owners = [...new Set(othersResidual)].filter(Boolean)
        console.warn(`⚠️  检测到「他者半归档」残留（暂存区存在其他变更的 rename 记录）：${owners.join('、')}`)
        console.warn(`   这些是别的变更此前手动归档留下的暂存项，不属于本次归档——git status 里看到它们是正常的，`)
        console.warn(`   本变更归档已完成，无需为其做第二次提交；如需清理走它们自己的收尾（或 git restore --staged 后核对）。`)
      }
    }
  } catch { /* 探测失败不阻断归档（advisory） */ }

  // ── 图谱缓存归档后预构建（2026-12-02-knowledge-graph-cache-no-ttl FR-02）──
  // 图谱缓存去 TTL 后只在指纹变化时失效，而指纹含 dirStamp(changes/archive)——每次归档都让
  // 下一读者（平台图谱页 / daemon 30s 超时）付 ~40s 全量重建。归档写盘后立刻 detached 后台
  // 重建（rebuildKnowledgeCache 强制全量，顺带收敛指纹盲区陈旧），父进程零等待。fail-soft：
  // 任何状态/异常只打一行，归档结果与 exit 语义零变化。graphWarmImpl 为测试注入缝（缺省真实）。
  // 位于全部 git 操作之后（子进程只 stat/读文件不碰 git，但保持归档链 git 面串行更易推理）。
  try {
    const warm = graphWarmImpl
      ? await graphWarmImpl(specBase)
      : await (await import('../knowledge-graph-warm.js')).spawnGraphCacheWarm(specBase)
    if (warm && warm.status === 'spawned') {
      console.log('🧠 图谱缓存后台预构建已触发（归档写盘后刷新 knowledge-graph 缓存；失败不影响归档）')
    } else if (warm && warm.status === 'failed') {
      console.warn(`⚠️  图谱缓存预构建 spawn 失败（不阻断归档）: ${warm.error || warm.reason || 'unknown'}`)
    }
    // skipped（逃生阀 / 无 specRoot）静默——显式关闭不打扰
  } catch (e) {
    console.warn(`⚠️  图谱缓存预构建触发异常（不阻断归档）: ${(e && e.message) || e}`)
  }
}

export async function archiveChangeDirectory(pm, cwd, progress, specBase, platformOpts = {}, gateOpts = {}) {
  const archiveChangeName = progress.currentChange
  if (!archiveChangeName) {
    console.error('❌ 归档失败：未找到当前变更名（currentChange）')
    process.exit(1)
  }
  const changesDir = join(specBase, 'changes')
  const archiveDir = join(changesDir, 'archive')
  const srcDir = join(changesDir, archiveChangeName)
  const date = new Date().toISOString().slice(0, 10)
  const destName = archiveDestDirName(date, archiveChangeName)
  const destDir = join(archiveDir, destName)

  if (!existsSync(srcDir)) {
    // 幂等自愈（issue archive-stage-physical-tracking-desync）：源目录已不存在，但变更可能已被
    // 手动 / 部分流程移到 changes/archive/ 并 commit，而 --done --confirm 从未正式跑完 → 进度 DB
    // 卡 archive 阶段、active 列表仍列此 change。检测到已归档则回填进度（unregisterChange）并
    // 成功返回，让收尾流程把 archive 阶段标完成，而非 exit(1) 死路（source 已移走无法重跑 move）。
    const alreadyArchivedDir = findAlreadyArchivedDir(archiveDir, archiveChangeName)
    if (alreadyArchivedDir) {
      console.log(`ℹ️  源目录不存在但变更已在 archive/（${basename(alreadyArchivedDir)}），判定已归档，自愈进度 DB`)
      // 终态一致化（坑 manual-archive-desync-status-only）：手动搬目录绕过标准归档后，本自愈路径
      // 不能只翻 status——同时收尾 archive 阶段（steps/stages/current_stage），否则推送平台的终态
      // 是「已归档 + 归档 0/5 + 停在 execute」的矛盾体，详情页渲染成「进度丢失」。
      // task-07：自愈#2 也必须从 archive/<name>/ 全量终写重验（受管父/子）后方可补注销。
      try {
        await verifyAndExecuteProtectedArchive({ pm, cwd, specBase, changeName: archiveChangeName, srcDir, destDir, archivedDir: alreadyArchivedDir, selfHeal: true, archiveCtx: gateOpts.archiveCtx || null })
      } catch (e) {
        console.error(`❌ 归档自愈终写重验未通过（${e.code || e.message}）：${e.message || e}`)
        if (Array.isArray(e.reasons)) for (const r of e.reasons) console.error(`   - ${r}`)
        console.error('   禁止补注销；请从 archive 目录核对证据，或将目录搬回 changes/ 补齐联合验收后重试。')
        process.exit(1)
      }
      await archiveWorktreeCleanup(cwd, archiveChangeName, specBase, platformOpts)
      console.log(`📦 已自愈归档：${archiveChangeName} → archive/${basename(alreadyArchivedDir)}/`)
      return alreadyArchivedDir
    }
    console.error(`❌ 归档失败：源目录不存在 ${srcDir}`)
    console.error(`   且 changes/archive/ 下未找到该变更的归档目录。若已手动归档请核对目录名；否则先补全变更产物。`)
    process.exit(1)
  }
  // ── 所有权护栏（2026-09-14-change-ownership-guards task-03 / FR-01 / D-001@v1 接线点）──
  // 归档=接管类操作（注销 change + 移目录 + 清 worktree），他人活跃 change 硬拒。判定在
  // withMainRepoLock 锁内（handleArchiveConfirmStep 调用点），判定-执行无 TOCTOU；放行分支
  // no-owner/takeover-stale 重写 owner=本会话（setChangeOwner 同事务刷新 last_active，心跳从
  // 接管时刻起算）。会话标识三级解析：--session > env SILLYSPEC_SESSION_ID > anon@host（降级
  // 时 resolveSessionIdentity 自带教学 warning）。消费 task-02 契约（assertChangeOwnership
  // 纯读不写库），不重复实现判定语义。
  {
    const { session } = resolveSessionIdentity({ flagSession: gateOpts.sessionFlag || null, cwd })
    const check = pm.assertChangeOwnership(cwd, archiveChangeName, { selfSession: session, nowMs: Date.now() })
    if (!check.allowed) {
      console.error(`🚫 归档失败：变更 ${archiveChangeName} 正被其他会话持有（owner: ${check.owner}，最后活跃: ${check.lastActive || '未知'}），活跃窗口 ${Math.round(check.heartbeatMs / 60000)} 分钟内拒绝归档`)
      console.error(`   等对方会话收尾后重试（窗口过后自动接管）；确认对方已放弃且本会话应接管：先经 sillyspec worktree apply/cleanup ${archiveChangeName} --takeover 显式接管（重写 owner 留痕）再归档`)
      process.exit(1)
    }
    if (check.action !== 'self') pm.setChangeOwner(cwd, archiveChangeName, session)
  }
  // ── 归档执行链（task-02 抽取：链体在 runArchiveChain，行为等价纯搬运）──
  await runArchiveChain({ pm, cwd, specBase, changeName: archiveChangeName, srcDir, destDir, skipApply: Boolean(gateOpts.skipApply), skipPlanCheck: false, archiveCtx: gateOpts.archiveCtx || null })

  // 归档时清理可能残留的 worktree（自愈路径也复用，见上方 srcDir 缺失分支）。
  await archiveWorktreeCleanup(cwd, archiveChangeName, specBase, platformOpts)

  console.log(`📦 已归档：${archiveChangeName} → archive/${destName}/`)
  return destDir
}
/**
 * archive 阶段「确认归档」步骤的收尾处理器（从 completeStep 抽出，行为保持）。
 *
 * 两件事：
 *   1. --confirm 门控：缺 --confirm → 回退 step 状态、提示、返回 early-return 对象（completeStep 透传）
 *   2. --confirm 通过 → archiveChangeDirectory 移动变更目录 + 推荐文档（design.md / module-impact.md）校验
 *      （contracts.archive.validators 为空，两个 validator 生效窗口互斥；plan.md 已在移动前硬校验阻断）
 *
 * @returns {{stageCompleted:false,currentIdx,nextPendingIdx:number}|null}
 */
export async function handleArchiveConfirmStep({ stageName, steps, currentIdx, confirm, outputText, pm, cwd, progress, changeName, specBase, platformOpts = {}, isSkipApply = false, sessionFlag = null }) {
  if (stageName !== 'archive' || steps[currentIdx]?.name !== '确认归档') return null
  if (!confirm) {
    steps[currentIdx].status = 'pending'
    steps[currentIdx].completedAt = null
    if (outputText) steps[currentIdx].output = null
    pm._write(cwd, progress, changeName)
    console.log('⚠️  请添加 --confirm 确认归档，例如：sillyspec run archive --done --confirm --output "确认归档"')
    return { stageCompleted: false, currentIdx, nextPendingIdx: currentIdx }
  }
  // ── db/*.sql 声明门·归档前置（2026-09-17-pass-cap-semantics task-04 / FR-05 / D-007/D-012
  // 兜底第二门）── --confirm 已过、目录移动前：apply-manifest.json 的 files 过 worktree-apply
  // 同款门（对账 verify-result.md 声明，含 db-script handover 互斥）。缺失/互斥 → 复用 !
  // confirm 早退形态（status 回 pending + pm._write + early return），变更目录不动、输出修复
  // 指引；apply-manifest.json 缺失 → 门空转不阻断（无 apply 面，主门在 verify 侧事实③）；
  // manifest 读取/解析异常 → fail-open warn 放行（门异常不锁死归档）。
  const dbGateManifestPath = join(specBase, 'changes', changeName, 'apply-manifest.json')
  if (existsSync(dbGateManifestPath)) {
    try {
      const dbGateManifest = JSON.parse(readFileSync(dbGateManifestPath, 'utf8'))
      const dbGateFiles = (dbGateManifest && Array.isArray(dbGateManifest.files) ? dbGateManifest.files : [])
        .map((e) => (e && typeof e === 'object' ? e.path : e)).filter(Boolean)
      const dbGate = checkDbScriptDeclarationGate({ projectRoot: cwd, specBase, changeName, files: dbGateFiles })
      if (!dbGate.ok) {
        steps[currentIdx].status = 'pending'
        steps[currentIdx].completedAt = null
        if (outputText) steps[currentIdx].output = null
        pm._write(cwd, progress, changeName)
        console.error(`⛔ db 脚本执行声明对账未过（归档阻断，变更目录未移动）：\n${dbGate.error}`)
        return { stageCompleted: false, currentIdx, nextPendingIdx: currentIdx }
      }
      if (dbGate.warning) console.warn(`⚠️  ${dbGate.warning}`)
    } catch (e) {
      console.warn(`⚠️  db 声明门异常降级放行（apply-manifest.json 读取/解析失败，fail-open）: ${(e && e.message) || e}`)
    }
  }
  // Ceremony 双跑收口·第二出口（task-04 / FR-03 / D-003）：实现在文件尾 runArchiveCeremonyDualRunExit——mismatch 阻断级警告+记账+种子，不回滚归档（D-006）
  await runArchiveCeremonyDualRunExit({ cwd, specBase, changeName, sessionFlag, platformOpts, progress })
  // ── 归档前 delta.md 自动生成（P3d task-02，fail-soft 零阻断）──
  // 目录移走前在 changes/<name>/ 落一份 Before/Delta/After 三段式快照（四源采集容缺，
  // buildDeltaReport 见 ../archive-delta.js），随归档包留存。失败只 console.error 留痕、
  // 提示 sillyspec delta --change 手动补，绝不抛出——归档主流程既有失败面（rename/git/清理）
  // 一个不叠加。specRoot 同 complete.js :87 口径（specBase 已含 platform specRoot）；
  // runtimeRoot 同本文件 archiveWorktreeCleanup 既有用法 resolveRuntimeRoot(platformOpts, specBase)。
  const deltaChangeName = progress.currentChange || changeName
  if (deltaChangeName) {
    try {
      const { buildDeltaReport, writeLastDeltaSidecar } = await import('../archive-delta.js')
      const deltaChangeDir = join(specBase, 'changes', deltaChangeName)
      const deltaResult = buildDeltaReport({
        changeDir: deltaChangeDir,
        specRoot: specBase,
        // project 缺参可 null（loadModuleMap null 降级路径已支持，报告内逐段降级注记）
        project: progress?.project || null,
        runtimeRoot: resolveRuntimeRoot(platformOpts, specBase),
        // IR 回灌 sidecar（2026-09-07-ir-hardening D-006）：与手动补跑同源数据
        withSummary: true,
      })
      writeFileSync(join(deltaChangeDir, 'delta.md'), deltaResult.markdown)
      writeLastDeltaSidecar(resolveRuntimeRoot(platformOpts, specBase), deltaResult)
      console.log(`📊 归档前已生成 delta.md: ${join(deltaChangeDir, 'delta.md')}`)
    } catch (e) {
      console.error(`⚠️  归档前 delta.md 自动生成失败（不阻断归档）: ${e.message}`)
      console.error(`   可手动补: sillyspec delta --change ${deltaChangeName} --spec-dir ${specBase}`)
    }
  }
  // 主仓互斥锁（坑 main-repo-no-mutex 二批）：archiveChangeDirectory 改主仓共享状态（目录
  // rename + 共享 index 的 git add + marker 删除 + worktree 清理），与并行会话的 apply/cleanup
  // 互踩。exit 钩子兜底：其内部 guard 失败 exit(1) 时锁也会被清（见 withMainRepoLock）。
  const { withMainRepoLock } = await import('../worktree-apply.js')
  // gateOpts（task-03）：--skip-apply（归档收口跳过留痕）+ --session（所有权会话标识）随链
  // 透传——所有权硬校验与未 apply 交付面门都在 archiveChangeDirectory 内（即锁内）执行。
  const archivedDir = await withMainRepoLock(cwd, changeName, 'archive-finalize', () => archiveChangeDirectory(pm, cwd, progress, specBase, platformOpts, { skipApply: isSkipApply, sessionFlag }))
  if (archivedDir && existsSync(archivedDir)) {
    // 内存快照同步（坑 archive-progress-show-stale，2026-08-21 实证）：archiveChangeDirectory 内
    // unregisterChange 已在 DB 写 current_stage='archive'（终态一致化），但本进程 progress 是命令
    // 开始时读的旧快照——不同步的话，completeStep 后续 _write 会用旧值（如停在 verify）把
    // DB 覆盖回去，progress show 就一直显示归档前的阶段
    progress.currentStage = 'archive'
    const recommendedDocs = ['design.md', 'module-impact.md']
    const missingRecommended = recommendedDocs.filter(d => !existsSync(join(archivedDir, d)))
    if (missingRecommended.length > 0) {
      console.warn(`\n⚠️ 归档校验警告：归档目录缺少推荐文档`)
      for (const d of missingRecommended) console.warn(`   - ${d}（${archivedDir}）`)
    } else {
      console.log(`\n✅ 归档校验通过：核心文档齐全`)
    }
    // D-4 窄口径：更新结果表 done 行声明的目标文档存在性对账（warning 不阻断——
    // 目标路径写法多样（modules/x.md 相对/全路径）+ 语义对账推 sillyhub，此处只抓
    // 能确定性解析且确实不存在的假申报）。
    const impactContent = existsSync(join(archivedDir, 'module-impact.md'))
      ? readFileSync(join(archivedDir, 'module-impact.md'), 'utf8') : ''
    const doneTargets = extractDoneDocTargets(impactContent)
    if (doneTargets.length > 0) {
      const missing = doneTargets.filter(t => {
        // 相对 specBase 解析：modules/<x> → docs/<project>/modules/<x> 由 _module-map 归属，
        // CLI 不猜 project——只对全路径（.sillyspec/docs/ 开头或含 3+ 段路径）做存在性判定
        if (!t.includes('/')) return false
        const abs = isAbsolute(t) ? t : resolve(cwd, t)
        return !existsSync(abs)
      })
      if (missing.length > 0) {
        console.warn(`\n⚠️ 归档校验警告：module-impact「更新结果」声明 done 的文档路径不存在（假申报嫌疑）`)
        for (const t of missing) console.warn(`   - ${t}`)
        console.warn(`   相对写法（modules/<id>.md）不在此校验范围；全路径声明但文件不存在请核实。`)
      }
    }
  }
  // ── 知识闭环收尾渲染（2026-09-14-knowledge-loop-close task-03，X-006 定锚）──
  // ① knowledge-baseline 棘轮（FR-03/R-05）：与 quick --done 收尾同款三态（超线软警告不阻断 /
  //    降线自动收紧 / 基线缺失跳过），archive 时刻是归类清欠的另一自然卡点。
  renderKnowledgeBaselineRatchet(specBase)
  // ② 自动归类抽审清单：近 7 天 hits.jsonl 里 type:classify 的记录数——归类是机器提案经
  //    classify 落地，人闸收敛到归档时抽审（R-01：错误归类 revert 的发现面）。读实现为
  //    task-01 交付的 src/knowledge-hits.js（readKnowledgeHits 坏行容忍）；runtimeRoot 解析
  //    与本文件既有 delta sidecar 同源（resolveRuntimeRoot，平台模式对齐）。无记录/读失败零输出。
  try {
    const { readKnowledgeHits } = await import('../knowledge-hits.js')
    const classifyCount = readKnowledgeHits(resolveRuntimeRoot(platformOpts, specBase), { sinceDays: 7 })
      .filter((h) => h && h.type === 'classify').length
    if (classifyCount > 0) {
      console.log(`\n🧪 本周期自动归类 ${classifyCount} 条（近 7 天 knowledge classify 审计），建议抽审：sillyspec knowledge stats`)
    }
  } catch { /* 抽审清单读取失败不影响归档（advisory fail-open） */ }
  return null
}
/**
 * plan 阶段「generate_plan」步骤完成后，动态插入任务蓝图（coordinator）+ postcheck 步骤
 * （从 completeStep 抽出，行为保持）。使用稳定 id 匹配，不依赖中文标题。
 *
 * plan.md 已含任务时，buildPlanSteps 返回 [fixedPrefix(classify/generate_plan/review_plan),
 * coordinator, postcheck]；本函数把 generate_plan 之后的 coordinator+postcheck 插到当前步后。
 */
export async function handlePlanGeneratePlanStep({ stageName, steps, currentIdx, defStepsForCurrent, cwd, progress }) {
  if (stageName !== 'plan') return
  const currentStepDef = defStepsForCurrent?.[currentIdx]
  const currentStepEntry = steps[currentIdx]
  const stepId = currentStepDef?.id || currentStepEntry?.id || currentStepEntry?._stepId
  if (stepId !== 'generate_plan') return
  const changeDir = resolveChangeDir(cwd, progress)
  if (!changeDir) return
  const planFile = join(changeDir, 'plan.md')
  if (!existsSync(planFile)) return
  const planContent = readFileSync(planFile, 'utf8')
  const { buildPlanSteps, fixedPrefix, fixedSuffix } = await import('../stages/plan.js')
  const fullSteps = buildPlanSteps(changeDir, planContent)
  const prefixLen = fixedPrefix.length
  const suffixLen = fixedSuffix.length
  // 新结构：[...fixedPrefix, coordinatorStep?, postcheckStep?]；fixedSuffix 为空，coordinator+postcheck 都在 prefix 之后
  const coordinatorSteps = fullSteps.slice(prefixLen, suffixLen > 0 ? -suffixLen : undefined)
  if (coordinatorSteps.length === 0) return
  for (let i = 0; i < coordinatorSteps.length; i++) {
    const stepDef = coordinatorSteps[i]
    const stepEntry = {
      id: stepDef.id,
      name: stepDef.name,
      status: 'pending',
      prompt: stepDef.prompt || '',
      outputHint: stepDef.outputHint,
      optional: stepDef.optional
    }
    // 传递 noAI / _cliAction 属性
    if (stepDef.noAI) stepEntry.noAI = true
    if (stepDef._cliAction) stepEntry._cliAction = stepDef._cliAction
    steps.splice(currentIdx + 1 + i, 0, stepEntry)
  }
  console.log(`  📝 已动态插入 ${coordinatorSteps.length} 个步骤（${coordinatorSteps.map(s => s.name).join(', ')}）`)
}
/**
 * scan 阶段 step 2「构建扫描项目列表」完成后注册项目（从 completeStep 抽出，行为保持）。
 *
 * 只接受结构化输出（scan_projects YAML block 或 BEGIN_PROJECT_LIST 标记块），校验通过后
 * 自动注册 projects/<id>.yaml（path 写相对源码根的 posix 路径）。不展开步骤表——多项目
 * 语义由后续 step prompt「对扫描列表中的每个项目分别执行」循环承载。
 * 不提前 return（失败只记 validationError，由 completeStep 继续推进下一步）。
 */
export async function handleScanProjectListStep({ stageName, steps, currentIdx, outputText, stageData, specBase, cwd, platformOpts }) {
  if (stageName !== 'scan' || steps[currentIdx]?.name !== '构建扫描项目列表') return
  // 解析项目列表：只接受结构化输出（YAML block 或 BEGIN_PROJECT_LIST 标记）
  // 不再从自由文本猜测项目名——自由文本列表的误解析会导致垃圾项目落盘
  let parsedProjects = [] // Array<{id, path?}>
  let parsedFromStructuredOutput = false
  if (outputText) {
    // 格式 A: YAML block — 匹配 scan_projects: 下所有 - id: xxx 条目（含多行属性）
    const yamlBlock = outputText.match(/scan_projects:\s*\n([\s\S]+?)(?=$|\n[^\s])/)
    if (yamlBlock) {
      const entries = [...yamlBlock[1].matchAll(/-\s+id:\s*(\S+)(?:[\s\S]*?)(?=\n\s+-\s+id:|$)/g)]
      for (const m of entries) {
        const id = sanitizeProjectName(m[1])
        if (!id) continue
        // 提取可选 path 字段
        const pathMatch = m[0].match(/path:\s*(\S+)/)
        const entry = pathMatch ? { id, path: pathMatch[1].trim() } : { id }
        parsedProjects.push(entry)
      }
      parsedFromStructuredOutput = parsedProjects.length > 0
    }
    // 格式 B: BEGIN_PROJECT_LIST ... END_PROJECT_LIST 标记块
    if (!parsedFromStructuredOutput) {
      const blockMatch = outputText.match(/BEGIN_PROJECT_LIST\s*\n([\s\S]*?)\n*END_PROJECT_LIST/)
      if (blockMatch) {
        const raw = [...blockMatch[1].matchAll(/^-\s+(\S+)/gm)].map(m => m[1])
        parsedProjects = raw.map(s => sanitizeProjectName(s)).filter(Boolean).map(id => ({ id }))
        parsedFromStructuredOutput = parsedProjects.length > 0
      }
    }
  }

  const projectNames = parsedProjects.map(p => p.id)

  if (parsedFromStructuredOutput) {
    stageData.scanMeta = stageData.scanMeta || {}
    stageData.scanMeta.projectListParsed = true
  } else {
    // 结构化输出未解析到 → 回退读取已有 projects/*.yaml
    // 读取时也校验：path 不存在的 yaml 视为垃圾，直接跳过
    console.warn('⚠️  step 2 未输出结构化项目列表，回退扫描已注册项目')
    stageData.scanMeta = stageData.scanMeta || {}
    stageData.scanMeta.projectListParsed = false
    const projectsDir = join(specBase, 'projects')
    if (existsSync(projectsDir)) {
      const yamlFiles = readdirSync(projectsDir).filter(f => f.endsWith('.yaml'))
      const fallbackProjects = []
      const fallbackSkipped = []
      for (const yf of yamlFiles) {
        const pName = yf.replace(/\.yaml$/, '')
        const yamlContent = readFileSync(join(projectsDir, yf), 'utf8')
        const pathMatch = yamlContent.match(/^path:\s*(.+)/m)
        const pPath = pathMatch ? pathMatch[1].trim() : pName
        // 校验 path 是否存在且在 source_root 内。
        // 用 relative 判越界（与 validateParsedProjects 同口径）：startsWith 前缀比较
        // 无分隔符，C:\repo 会放行兄弟目录 C:\repository2（体检 BUG-13）
        const absPath = resolve(cwd, pPath)
        const rel = relative(resolve(cwd), absPath)
        if (rel.startsWith('..') || isAbsolute(rel)) {
          fallbackSkipped.push(`${pName} (path 越界: ${pPath})`)
          continue
        }
        if (!existsSync(absPath)) {
          fallbackSkipped.push(`${pName} (path 不存在: ${pPath})`)
          continue
        }
        fallbackProjects.push({ id: pName, path: pPath })
      }
      if (fallbackSkipped.length > 0) {
        console.warn(`⚠️  跳过 ${fallbackSkipped.length} 个垃圾/过期项目配置：${fallbackSkipped.join(', ')}`)
        console.warn('   建议清理 projects/ 下的无效 yaml 文件')
      }
      parsedProjects = fallbackProjects
      projectNames.length = 0
      projectNames.push(...fallbackProjects.map(p => p.id))
    }
    if (parsedProjects.length === 0) {
      // 无结构化输出 + 无合法已有项目 → step 2 失败
      console.error('❌ step 2 未输出结构化项目列表，且 projects/ 下无合法项目配置')
      console.error('   请在 --output 中输出 scan_projects YAML block 或 BEGIN_PROJECT_LIST 标记块')
      steps[currentIdx].validationError = '未输出结构化项目列表且无合法 fallback'
      // 不注册项目，直接跳到下一步
    }
  }

  // 校验解析出的项目列表（原子守卫：不通过就不落盘）
  const validation = validateParsedProjects(parsedProjects, cwd)
  if (!validation.ok) {
    console.error(`❌ 项目列表校验失败: ${validation.errors.join('; ')}`)
    console.error('   step 2 完成，但项目未注册。请检查 --output 中的项目列表。')
    steps[currentIdx].validationError = validation.errors.join('; ')
  }

  // 自动注册 projects/<id>.yaml（仅在校验通过时）。多项目语义由后续 step prompt
  // 「对扫描列表中的每个项目分别执行」循环承载——不按项目展开步骤表：旧展开机制
  // （2026-11-30-scan-perproject-expand-retire 移除）插入的 [项目] 后缀步在下一条命令
  // 入口被 ensureStageSteps 按精确名重播种必然丢弃，原始 perProject 步残留反造成每次
  // scan 必现的假「步骤表漂移」警告。
  const projectsDir = join(specBase, 'projects')
  if (validation.ok) {
    for (const proj of parsedProjects) {
      const pName = proj.id
      const projYaml = join(projectsDir, `${pName}.yaml`)
      if (!existsSync(projYaml)) {
        mkdirSync(projectsDir, { recursive: true })
        const candidates = [
          join(cwd, pName),
          join(cwd, 'backend', pName),
          join(cwd, 'packages', pName),
          join(cwd, 'apps', pName),
          join(cwd, 'services', pName),
        ]
        const detected = candidates.find(c => existsSync(c))
        const regPath = detected || join(cwd, pName)
        // path 写相对源码根的 posix 路径：projects/ 可能被 git 追踪，绝对路径跨机器失效后
        // fallback 会把它当垃圾配置静默跳过；scan-incremental 已按 `\`→`/`、剥 `./` 归一消费。
        const relPath = relative(cwd, regPath).replace(/\\/g, '/') || '.'
        writeFileSync(projYaml, `name: ${pName}\npath: ${relPath}\nstatus: active\n`)
        console.log(`  📝 自动注册子项目: ${pName} → ${relPath}`)
      }
    }
    // 本次扫描项目列表落进度库（2026-11-30-scan-toolchain-fixes FR-03）：scanFinalize 收尾
    // 据此把 git add 收窄到本次项目 scan 目录，不再整树夹带其他项目的未提交改动。
    stageData.scanMeta = stageData.scanMeta || {}
    stageData.scanMeta.projectNames = [...projectNames]
    console.log(`  📁 扫描项目：${projectNames.join(', ')}`)
  }
}
/**
 * Workflow post_check（W6 Step6 从 completeStep 内联块抽出）：
 *   - scan「深度扫描」完成 → 跑 scan-docs workflow postcheck，失败阻断推进（early-return）
 *   - archive「extract-module-impact」完成 → 跑 archive-impact workflow postcheck（impact-analyzer 结果）
 * 返回 early-return 对象（{stageCompleted:false,...}）由 completeStep 透传；null = 放行。
 *
 * ctx 字段：stageName/steps/currentIdx/cwd/specBase/progress/platformOpts/changeName（completeStep 局部）。
 * 辅助函数直接 import：basename/join/existsSync/readdirSync（顶部静态）；loadWorkflow/runPostCheck/
 * formatCheckReport/saveWorkflowRun 动态 import ../workflow.js（真环依赖保留动态）。
 *
 *搬迁清理：删除死代码 `typeof change !== 'undefined'`（completeStep 作用域无 change 变量，恒 null）。
 */
export async function handleWorkflowPostCheck({ stageName, steps, currentIdx, cwd, specBase, progress, platformOpts, changeName }) {
  // Workflow post_check：scan 深度扫描完成后自动检查产物
  if (stageName === 'scan' && steps[currentIdx]?.name?.includes('深度扫描')) {
    try {
      const { loadWorkflow, runPostCheck, formatCheckReport, saveWorkflowRun } = await import('../workflow.js')
      const wf = loadWorkflow(cwd, 'scan-docs')
      if (wf) {
        // 确定当前项目（优先级链）：
        //   progress.project (dbProjectName，平台模式真实项目名，与 outputStep 占位符渲染对齐)
        //   > change?.project (变更对象的项目字段，平台模式 change 创建时传入)
        //   > steps[idx].project (旧 perProject 展开标记，存量进度库兼容)
        //   > steps[idx].name 正则提取 [xxx] 后缀
        //   > null（回退检查所有项目）
        // task-05 修复：日志显示项目名变 frontend 是 perProject 误展开 bug，
        // 用 progress.project（与 outputStep 占位符渲染路径一致）修正 myaaa/frontend 分裂。
        const currentProjectName = (isPlaceholderProjectName(progress.project) ? null : progress.project)
          || steps[currentIdx].project
          || (steps[currentIdx].name.match(/\[([^\]]+)\]\s*$/) || [])[1]
          || null

        // 确定要检查的项目列表
        let projectsToCheck = []
        if (currentProjectName) {
          // 已确定当前项目：只检查该项目
          projectsToCheck = [currentProjectName]
        } else {
          // 未确定项目：检查所有项目
          const projectsDir = join(specBase, 'projects')
          const projectFiles = existsSync(projectsDir)
            ? readdirSync(projectsDir).filter(f => f.endsWith('.yaml'))
            : []
          projectsToCheck = projectFiles.map(f => f.replace(/\.yaml$/, ''))
        }

        let anyFailed = false
        for (const pName of projectsToCheck) {
          const result = runPostCheck(wf, cwd, pName, {}, specBase)
          const report = formatCheckReport(result)
          console.log(report)
          if (result.status === 'fail') {
            anyFailed = true
            // retry_prompts 由 _checkWorkflow 自动生成
            for (const rp of (result.retry_prompts || [])) {
              console.log(`\n🔄 重试提示（项目 ${pName}）：\n`)
              console.log(rp.prompt)
            }
          }
          const saved = saveWorkflowRun(result, {
            cwd,
            source: 'run.js',
            stage: 'scan',
            step: steps[currentIdx]?.name,
            ...(platformOpts.runtimeRoot ? { runtimeRoot: platformOpts.runtimeRoot } : {}),
            ...(platformOpts.scanRunId ? { scanRunId: platformOpts.scanRunId } : {})
          })
          if (saved) console.log(`📁 结果已归档：${saved}`)
        }
        if (anyFailed) {
          console.log(`\n⚠️ 存在检查失败项，请按上面的重试提示修复后再继续。`)
          // task-07: 阻断推进（与 task-06 平台模式 scan-postcheck 失败分支 return 结构对齐）
          // scan 深度扫描产物校验未通过时，不允许 clean success / 进入下一 step，
          // 让上层走"完成但不推进"分支，--done 被拒。
          return { stageCompleted: false, currentIdx, nextPendingIdx: currentIdx }
        }
      }
    } catch (e) {
      console.warn(`⚠️ workflow 检查跳过：${e.message}`)
    }
  }

  // Workflow post_check：archive extract-module-impact 完成后检查产物
  if (stageName === 'archive' && steps[currentIdx]?.name?.includes('extract-module-impact')) {
    try {
      const { loadWorkflow, runPostCheck, formatCheckReport, saveWorkflowRun } = await import('../workflow.js')
      const wf = loadWorkflow(cwd, 'archive-impact')
      if (wf && changeName) {
        const raw = JSON.stringify(wf)
        const resolved = JSON.parse(raw.replace(/<change-name>/g, changeName))
        const result = runPostCheck(resolved, cwd, resolveProjectName(progress.project, cwd), {}, specBase)
        // 只报告 impact-analyzer 的结果（doc-syncer 是后续步骤）
        const impactResult = (result.roles || []).find(r => r.id === 'impact-analyzer')
        if (impactResult) {
          const icon = impactResult.status === 'pass' ? '✅' : '❌'
          console.log(`${icon} module-impact.md 检查${impactResult.status === 'pass' ? '通过' : '失败'}`)
          for (const f of (result.failures || []).filter(f => f.role_id === 'impact-analyzer')) {
            // f 是 {level,role_id,output,check,message} 对象——直接 ${f} 打印裸 [object Object]（ql-20260819-006）；
            // message 才是人类可读 detail（如「缺少章节: …」），缺字段时 stringify 兜底防再退化成不可诊断输出
            console.log(`   └─ ${f.message ?? JSON.stringify(f)}`)
          }
        }
        const saved = saveWorkflowRun(
          // 坑 archive-batch-31-tool-notes ①（2026-08-30 实证）：archive-impact workflow 的
          // 整体 status 含下一步 doc-syncer 角色（sync-module-docs 步才执行，本步恒 fail）——
          // 按整体 status 命名会把本步已通过的产物误标 -fail.json（与「✅ module-impact.md
          // 检查通过」矛盾，存量 75 个实证）。落盘记录按本步最终校验（impact-analyzer）定
          // status/文件名；doc-syncer 的角色明细保留在 roles/failures 字段（另记字段不丢信息），
          // status_scope 标注口径。impact-analyzer 角色缺失时维持整体 status（行为不变）。
          impactResult && impactResult.status !== result.status
            ? { ...result, status: impactResult.status, status_scope: 'step:extract-module-impact' }
            : result,
          {
          cwd,
          source: 'run.js',
          stage: 'archive',
          step: steps[currentIdx]?.name,
          ...(platformOpts.runtimeRoot ? { runtimeRoot: platformOpts.runtimeRoot } : {}),
          ...(platformOpts.scanRunId ? { scanRunId: platformOpts.scanRunId } : {})
        })
        if (saved) console.log(`📁 结果已归档：${saved}`)
      }
    } catch (e) {
      console.warn(`⚠️ workflow 检查跳过：${e.message}`)
    }
  }
  return null
}
/**
 * guard.linkedChanges/linkedChangesAuto 并入 --done 显式声明（R4-S-Q 缺陷 B 纯函数核）：
 * 持久化值 ∪ 显式值（去重保序，persisted 在前）；显式 ['none'] 语义为清空 manual 面（auto 不动）；
 * 无变化返回原对象引用（调用点以此判「是否需要回写」）。guard 非对象原样返回。
 */
export function mergeGuardLinkedChanges(guard, explicitLinked, explicitAuto) {
  if (!guard || typeof guard !== 'object') return guard
  const cur = Array.isArray(guard.linkedChanges) ? guard.linkedChanges : []
  const curAuto = Array.isArray(guard.linkedChangesAuto) ? guard.linkedChangesAuto : []
  const ex = (Array.isArray(explicitLinked) ? explicitLinked : []).filter(Boolean)
  const exAuto = (Array.isArray(explicitAuto) ? explicitAuto : []).filter(Boolean)
  const next = ex.length === 1 && ex[0] === 'none' ? [] : [...new Set([...cur, ...ex])]
  const nextAuto = exAuto.length === 0 ? curAuto : [...new Set([...curAuto, ...exAuto])]
  const unchanged = next.length === cur.length && next.every((v, i) => v === cur[i])
    && nextAuto.length === curAuto.length && nextAuto.every((v, i) => v === curAuto[i])
  if (unchanged) return guard
  return { ...guard, linkedChanges: next, linkedChangesAuto: nextAuto }
}

/**
 * quick 阶段完成收尾（W6 Step6b 从 completeStep 内联块抽出）：
 * 强校验 QUICKLOG 条目 + 审计（auditQuickCompletion）+ 结果摘要结构校验 + 翻状态/勾 tasks.md
 * （CLI 接管 QUICKLOG 分配/写入/收尾）。blocked → process.exit(1)（无 early-return，调用点纯 await）。
 *
 * ctx：stageName/steps/currentIdx/cwd/progress/changeName/specBase/outputText/confirm/
 * isForceBaseline/isAllowNew/platformOpts。辅助函数直接 import（safeGit/auditQuickCompletion ← shared，
 * printQuickAuditReview ← quick-audit，4 个 quicklog fns ← quicklog，unlinkSync/rmSync ← fs 静态）。
 */
export async function handleQuickStageCompletion({ stageName, steps, currentIdx, cwd, progress, changeName, specBase, outputText, confirm, isForceBaseline, isAllowNew, isAllowDelete, isNoDocs, sessionFlag = null, platformOpts, pm, quickFiles = [], linkedChanges = [], linkedChangesAuto = [] }) {
  // quick 收尾：强校验 QUICKLOG 条目 + 翻状态 + 勾 tasks.md（CLI 接管）
  if (stageName === 'quick') {
    // §4.6 从 session guard.json 读 guard（不依赖 progress.quickGuard）。
    // D-003@v1：progress._write 不持久化顶层 quickGuard，跨进程 --done 时读出的 progress 无 quickGuard，
    // 若仍用 if (progress.quickGuard) 驱动收尾会整体跳过，导致 .runtime/quick-sessions/<sessionId>/ 残留僵尸。
    // 改为从文件读 guard：优先 session 目录 guard.json，回退旧单文件 quick-guard.json（task-03 前兼容）。
    // sessionId == changeName == quick-<uuid8>（completeStep 作用域内 changeName 已解构自 options）。
    // session 目录经 resolveQuickSessionsDir 单一解析（multi-agent-review Q4）：与 stage.js 写入路径对齐，
    // 平台模式 runtimeRoot 与 specBase/.runtime 不同时不再读不到 guard。
    const sessionGuardFile = join(resolveQuickSessionsDir(platformOpts, specBase), changeName, 'guard.json')
    const legacyGuardFile = join(specBase, '.runtime', 'quick-guard.json')
    let guard = null
    try {
      guard = existsSync(sessionGuardFile)
        ? JSON.parse(readFileSync(sessionGuardFile, 'utf8'))
        : (existsSync(legacyGuardFile) ? JSON.parse(readFileSync(legacyGuardFile, 'utf8')) : null)
    } catch {}

    // R4-S-Q 缺陷 B：--done 时显式 --linked-changes 并入 guard（启动持久化值 ∪ 本次显式值，
    // 'none' 清空）再回写 sessionGuardFile。下游关账 closeQuickLinkedChanges / 资产尾蒸馏 /
    // quicklog「关联变更」渲染全读 guard——不并入则 --done 时声明的关联被静默丢弃（R4-S-Q
    // 实测：--linked-changes 两次都在命令行上，资产尾零触发 + 条目渲染「（无）」）。
    // guard 缺失（brownfield）不造对象——保持 D-3 无 guard 降级语义不变。
    try {
      if (guard && (linkedChanges.length > 0 || linkedChangesAuto.length > 0)) {
        const merged = mergeGuardLinkedChanges(guard, linkedChanges, linkedChangesAuto)
        if (merged !== guard) {
          guard = merged
          writeAtomicSync(sessionGuardFile, JSON.stringify(guard, null, 2))
          console.log(`🔗 --done 显式关联变更已并入 guard: ${(guard.linkedChanges ?? []).join(', ') || '（none 清空）'}`)
        }
      }
    } catch { /* 并入/回写失败不拦完成，guard 内存原值兜底 */ }

    // 强校验 / 收尾：本会话必须有一条真实 QUICKLOG 条目（治「报 SAFE 但漏写」bug）。
    // guard 缺失（brownfield：新代码前启动的会话）不阻断——兜底补写一条记录，保住「完成必有记录」不变量。
    const gitUser = safeGit(cwd, ['config', 'user.name']).value || 'unknown'
    let qlId = guard?.quicklogId || null
    const linkedChanges = Array.isArray(guard?.linkedChanges) ? guard.linkedChanges : []
    // 机器自动关联溯源（坑 quick-single-change-auto-link）：单候选信号门控命中自动关联的
    // 子集——归档闸消费（这类变更不触发轻量归档），显式 --linked-changes 关联不在此列
    const linkedChangesAuto = Array.isArray(guard?.linkedChangesAuto) ? guard.linkedChangesAuto : []
    // 审计结果（仅 guard 存在时填充）。提到 if(guard) 外声明，供下方回填 QUICKLOG 文件行复用
    // review.changedFiles；brownfield 无 guard 时保持 null → 文件行不回填（降级，不报错）。
    let review = null

    // --done --files 一步并入边界（坑 quick-audit-warning-no-guidance 2026-09-03，与
    // ql-20260713-002-7628 同族——flag 在 --done 被解析却不生效）：此前追加声明只能先
    // 「恢复会话带 --files」再 --done 两步走。并入语义与 stage.js 恢复路径同款（追加不
    // 替换、去重保序 + allowedFilesHash 记录），持久化回 guard.json——本轮审计与他者会话
    // 声明豁免同源消费。guard 缺失（brownfield）不补建，跳过并入。
    if (guard && Array.isArray(quickFiles) && quickFiles.filter(Boolean).length > 0) {
      const { added } = mergeQuickBoundaryFiles(guard, quickFiles, cwd)
      if (added.length > 0) {
        try { writeAtomicSync(sessionGuardFile, JSON.stringify(guard, null, 2)) } catch { /* 持久化失败降级：本轮审计仍用内存合并值 */ }
        console.log(`🛡️ quick 边界已追加: ${added.length} 个文件（累计 ${guard.allowedFiles.length} 个）: ${added.join(', ')}`)
      }
    }
    // --file-notes 路径同源并入边界（2026-09-08 用户反馈①：step3 只带 --file-notes 未带
    // --files 时，QUICKLOG 文件行写进了这些文件、审计却按「超出 allowedFiles + 未声明」
    // 拦——两条声明通道口径打架）。--file-notes 是显式的改动文件声明（路径部分参与落盘
    // 文件行），与 --files 同语义追加；括注只是展示不参与。读取用 getQuickFileNotes（与
    // 下方 completeQuicklogEntry 消费同一 per-process 值，读不清）。
    {
      const fileNotePaths = parseFileNotes(getQuickFileNotes()).map(n => n.path).filter(Boolean)
      if (guard && fileNotePaths.length > 0) {
        const { added } = mergeQuickBoundaryFiles(guard, fileNotePaths, cwd)
        if (added.length > 0) {
          try { writeAtomicSync(sessionGuardFile, JSON.stringify(guard, null, 2)) } catch { /* 同上：内存合并值兜底 */ }
          console.log(`🛡️ quick 边界已追加（--file-notes 声明与文件行同源）: ${added.length} 个文件（累计 ${guard.allowedFiles.length} 个）: ${added.join(', ')}`)
        }
      }
    }
    // 审计：仅在有 guard 时跑（brownfield 无 guard 跳过，兼容 D-003 brownfield 行为）。
    // task-02：mergedGuard 提升到 if 外声明，供下方并发预检钩子复用与 auditQuickCompletion
    // 同源的 guard 字段（baselineFiles/linkedChanges）。brownfield 无 guard 时保持 null，
    // 钩子 ownFiles/linkedChanges 走 ?? [] 兜底（D-003 不抛 TypeError）。
    let mergedGuard = null
    if (guard) {
      // --done 的 --force-baseline/--allow-new 并入 guard（与 step1 持久化值取或）。
      // 修复 ql-20260713-002-7628：旧代码解析了这两个 flag 但只传 {isConfirm} 给审计，
      // 致 --done --force-baseline 静默无效、用户被误导「重跑 --confirm」也无法解锁。
      mergedGuard = {
        ...guard,
        forceBaseline: guard.forceBaseline || isForceBaseline,
        allowNew: guard.allowNew || isAllowNew,
        allowDelete: guard.allowDelete || isAllowDelete,
        // O-1（docs-signals-o12）：specBase/projectName 透传给审计——docSyncHint 模块归属用
        // （平台模式 resolveSpecDir(cwd) 会 miss specRoot 静默丢信号，plan 审查 gap-5）
        specBase,
        projectName: progress?.project || null,
        // 他者 active 会话声明索引（坑 foreign-session-declared-false-block）：多 agent 并发时
        // 并行会话 --files 声明的文件退栈归该会话审计，不再误拦本会话。与上方 guard 读取同源
        // （resolveQuickSessionsDir 同参，平台模式 runtimeRoot 对齐）；fail-open：采集失败 → 空
        // → 回到无豁免现状。
        otherSessionsDeclared: collectOtherQuickSessionDeclarations(platformOpts, specBase, changeName),
      }
      review = await auditQuickCompletion(cwd, mergedGuard, {
        isConfirm: confirm,
        // task-02（FR-03）：--no-docs 豁免 + --file-notes 覆盖率透传进门禁画像（per-process 值与
        // 上方边界并入、下方 completeQuicklogEntry 消费同源；不传 → 纯默认画像）
        noDocs: isNoDocs === true,
        fileNotes: parseFileNotes(getQuickFileNotes()),
      })
      printQuickAuditReview(review)
      if (review.status === 'blocked') {
        steps[currentIdx].status = 'pending'
        steps[currentIdx].completedAt = null
        if (outputText) steps[currentIdx].output = null
        // 摩擦计数（friction-signal-hint task-04）：quick 审计被拦也是摩擦信号——exit 前记
        // 一笔（changeName=quick 会话 id，tally 落 session 目录，成功收尾 consume 后随目录清理）。
        await recordFrictionEvent({ cwd, changeName, platformOpts, type: 'gate_rollback', detail: 'quick-audit' })
        process.exit(1)
      }
      // P0-2（2026-09-02 跨 agent 工单）：触及 src/test 的 quick --done 内置 test+lint
      // 实测门禁——把 CLAUDE.md 规则 8 从 agent 自律下沉为 CLI 卡点（fail → step 回
      // pending + exit 1，重跑不丢进度；纯 doc/配置与未配置命令自动跳过不阻断）。
      // declaredFiles 兜底（2026-09-07）：倒推 B 模式（代码先行 --done 收尾）的文件全部
      // 早于会话启动被基线吸收 → 审计 changedFiles 空 → 此前静默 skip；声明边界触及
      // src/test 时实测仍应跑（quick-f9138c2f 实证）。
      const gate = await runQuickTestLintGate({
        cwd,
        specBase,
        changedFiles: review.changedFiles,
        declaredFiles: Array.isArray(mergedGuard?.allowedFiles) ? mergedGuard.allowedFiles : [],
        changeName,
      })
      printQuickTestLintGate(gate)
      if (gate.action === 'fail') {
        steps[currentIdx].status = 'pending'
        steps[currentIdx].completedAt = null
        if (outputText) steps[currentIdx].output = null
        // 摩擦计数（friction-signal-hint task-04）：test/lint 实测门禁拦下同记摩擦——exit 前
        // 落 session tally，与 quick-audit 同款静默降级。
        await recordFrictionEvent({ cwd, changeName, platformOpts, type: 'gate_rollback', detail: 'quick-test-lint' })
        process.exit(1)
      }
      progress.lastQuickReview = review
    }

    // ── quick 资产尾（2026-09-20-quick-asset-tail，D-001/D-002/D-005）：门禁过后三件机械
    // 事，agent 零新增命令/零写作义务，fail-open 全链（任何异常 warn 不拦 quick 完成）。
    // ① 轻量通道蒸馏尾：linked 真变更（非 quick-<hex>）→ decision-distill + fr-index（幂等）
    //    + lite 归档（治「轻量通道零资产 + 僵尸 brainstorm 态」——autocompact 对撞实证）。
    //    挂点在门禁后（D-002 时序：防未实现设计进索引）。
    // ② 模块 changelog 机械追加：changedFiles×moduleIndex join → 边车存在才 append 一行
    //    （纯 quick 的检索面——QUICKLOG 是时间流水账，模块边车是空间索引）。
    // ③ 根因 classify 提示：--cause 原文 × INDEX 关键词命中 → 打一行确切命令（非空提示）。
    try {
      // linkedChangesAuto 排除（S2 执行审查缺陷③）：auto-link 命中的他者中途/僵尸变更不走蒸馏
      // 尾（quick-single-change-auto-link §3 契约——即便 requirements.md 在场也不蒸馏不归档，
      // 防未实现设计进索引 + 误归档他者 brainstorm 进行中变更）
      const linkedChanges = Array.isArray(mergedGuard?.linkedChanges) ? mergedGuard.linkedChanges : []
      const autoLinked = new Set(Array.isArray(mergedGuard?.linkedChangesAuto) ? mergedGuard.linkedChangesAuto : [])
      const manualLinked = linkedChanges.filter((c) => c && !QUICK_SID_RE.test(c) && !autoLinked.has(c))
      const { distillLinkedChangeAssets } = await import('./complete-handlers.js')
      const tail = await distillLinkedChangeAssets({ pm, cwd, specBase, changeName, linkedChanges: manualLinked, platformOpts })
      for (const w of tail.warnings) console.warn(`⚠️ [资产尾] ${w}`)
    } catch (e) {
      console.warn(`⚠️ [资产尾] 蒸馏尾异常（fail-open 不拦 quick 完成）：${e && e.message ? e.message : e}`)
    }
    try {
      // ② changelog 边车追加——projectName 同源修复（S2 执行审查缺陷①a）：progress.project
      // （与 outputStep 占位符渲染同源，平台模式真实项目名）三级回退，不再硬编码 null。
      const projName = (isPlaceholderProjectName(progress.project) ? null : progress.project)
        || steps[currentIdx].project
        || (steps[currentIdx].name.match(/\[([^\]]+)\]\s*$/) || [])[1]
        || null
      const { loadQuickModuleIndex } = await import('./shared.js')
      const moduleIndex2 = await loadQuickModuleIndex(specBase, projName)
      const changed2 = (progress.lastQuickReview?.changedFiles ?? []).map(f => String(f).replace(/\\/g, '/'))
      if (changed2.length > 0 && moduleIndex2 && projName) {
        const touchedMods = new Map()
        for (const [modId, mod] of Object.entries(moduleIndex2)) {
          const prefixes = [...(mod && Array.isArray(mod.paths) ? mod.paths : []), ...(mod && Array.isArray(mod.core_files) ? mod.core_files : [])]
          for (const raw of prefixes) {
            const p = String(raw).replace(/\\/g, '/').replace(/\/+$/, '')
            if (p && changed2.some(f => f === p || f.startsWith(p + '/'))) { touchedMods.set(modId, mod); break }
          }
        }
        // 修复①b：边车路径补 <project> 段——map 的 doc 字段相对 docs/<project>/（如 modules/x.md）
        const modulesDir = join(specBase, 'docs', projName)
        for (const [modId, mod] of touchedMods) {
          try {
            const docRel = mod && mod.doc
            if (!docRel) continue
            const docNorm = String(docRel).replace(/\\/g, '/')
            const sidecarRel = docNorm.replace(/\.md$/, '.changelog.md')
            const target = join(modulesDir, sidecarRel)
            if (!existsSync(target)) continue // 边车不存在静默跳过（建卡是 scan 职责）
            const line = `- ${changeName} | quick 机械留痕（${changed2.length} 文件触达 ${modId}；详账见 QUICKLOG）`
            appendFileSync(target, line + '\n')
            console.log(`🗂️ 模块留痕：${modId} changelog 边车 +1 行（${changeName}）`)
          } catch { /* 单模块失败不连坐 */ }
        }
      }
    } catch (e) {
      console.warn(`⚠️ [资产尾] changelog 追加异常（fail-open）：${e && e.message ? e.message : e}`)
    }
    // ③ 根因 classify 提示——S2 复审缺陷②终裁：**删除本块**。既有「待归类提议」块
    // （下方 extractQuickCauseField → matchKnowledge → 确切 classify 命令）已完全承担此职责
    // 且传参/qlId/文件路径全正确（1836-1844）；本块首版传对象给字符串参数（TypeError 被吞）
    // 二版仍是重复建设——机械件③的 classify 职责由既有块唯一承担，本变更不再另造。

    // task-02 并发预检（FR-05/FR-07，纯副作用 advisory）：auditQuickCompletion 返回后、推进前
    // 扫工作树，识别他者未提交改动 / 他者脏变更目录，有则 console.warn。不改 status/gate、
    // 不 exit、不 return early（FR-07 铁律）。ownFiles 必含 baselineFiles（D-001：脏工作树 quick
    // 完成时本会话 baseline 不被他者误报）；review/mergedGuard 均可能为 null（brownfield 无 guard，
    // D-003），用 ?. + ?? [] 兜底防 spread undefined 抛 TypeError（B-005）。整钩子 try/catch 隔离
    // ——detect 本就 fail-open，保守再包一层，任何异常只吞不 bubble，主完成流程不受影响。
    try {
      // ownFiles 锚点（2026-08-18 误归属修复）：声明会话 = baselineFiles ∪ allowedFiles（声明即归属），
      // 不再用 changedFiles 全量——他者窗口文件已被污染进 changedFiles，旧口径自吞致预检对
      // ql-20260818-003 形态结构性失明。未声明会话维持旧口径（changed ∪ baseline）：无声明无归属
      // 信息，收窄锚点会把自身未声明改动全误报他者。resolveConcurrentAnchor 纯函数（concurrent-detect）。
      const ownFiles = resolveConcurrentAnchor({
        changedFiles: review?.changedFiles ?? [],
        baselineFiles: mergedGuard?.baselineFiles ?? [],
        allowedFiles: mergedGuard?.allowedFiles ?? [],
      })
      const detected = detectConcurrentChanges(cwd, {
        changeName,
        linkedChanges: mergedGuard?.linkedChanges ?? [],
        ownFiles,
      })
      const warn = formatConcurrentWarning(detected)
      if (warn) console.warn(warn)
    } catch (e) {
      // fail-open：并发预检异常绝不阻断主完成流程（FR-07）。
    }

    // 结果摘要结构校验（最后一步、isDone 且带了 --output 时）：--output 是 QUICKLOG「结果：」
    // 归档的唯一来源，要求按 需求/根因/方案/结果 模板给全（见 stages/quick.js step3 prompt）。
    // 确定性校验：只查必填字段是否齐全，不判内容质量。缺字段 → 本次不完成（回滚 step 状态 +
    // exit 1），保留「进行中」条目，agent 补全 --output 后重跑 --done 即可，不丢进度。
    // 仅 completeQuicklogEntry 会实际持久化时才校验；前两个 step 的 --done output 不入 QUICKLOG，不校验。
    // Q6：quick 末步 --done 必须带 --output（四字段结果是 QUICKLOG「结果：」唯一来源）。缺则回退 pending +
    // exit(1)，不静默落空结果条目（原 if(outputText) 守卫致 outputText 为空时跳过校验，completeQuicklogEntry
    // 又用 outputText||'' 兜底 → 结果块为空却翻「已完成」）。handleQuickStageCompletion 仅在阶段完成（=末步）时触发。
    const isLastStep = currentIdx === steps.length - 1
    if (isLastStep && !outputText) {
      console.error('\n❌ quick 最后一步 --done 必须带 --output（四字段结果模板）。')
      console.error('   --output 是 QUICKLOG「结果：」归档的唯一来源。补全后重跑 --done（不丢进度），推荐四参数形式（CLI 自动合成，无嵌套冒号事故面）：')
      console.error('     sillyspec run quick --done --change <changeName> --req "一句话语义化短标题" --cause "为什么这样改" --solution "怎么改的" --result "验证情况（测试数 / lint / typecheck / 部署状态）"')
      console.error('   兼容旧形式：--output "需求：… 根因：… 方案：… 结果：…"')
      steps[currentIdx].status = 'pending'
      steps[currentIdx].completedAt = null
      process.exit(1)
    }
    if (outputText) {
      const resultCheck = validateQuickResult(outputText)
      if (!resultCheck.ok) {
        console.error('\n' + getRule('quick.result-labels').failMessage.replaceAll('${missing}', resultCheck.missing.join('、')))
        console.error(`   --output 是 QUICKLOG「结果：」归档的唯一来源，四个标签必须放在 --output 里（不是 --input）。`)
        console.error(`   补全后重跑 --done（不丢进度）。推荐四参数形式（CLI 自动合成结构化模板，避免旧形式嵌套全角冒号被拆分判定缺字段）：`)
        console.error(`     sillyspec run quick --done --change <changeName> --req "一句话语义化短标题（即 QUICKLOG 条目标题）" --cause "为什么这样改（纯新增/样式则写「无，纯新增/纯样式」）" --solution "怎么改的" --result "验证情况（测试数 / lint / typecheck / 部署状态）"`)
        console.error(`   或照抄旧形式模板：`)
        console.error(`     sillyspec run quick --done --change <changeName> --output "需求：用户/任务要什么`)
        console.error(`     根因：为什么这样改（纯新增/样式则写「无，纯新增/纯样式」）`)
        console.error(`     方案：怎么改的`)
        console.error(`     结果：验证情况（测试数 / lint / typecheck / 部署状态）"`)
        steps[currentIdx].status = 'pending'
        steps[currentIdx].completedAt = null
        if (outputText) steps[currentIdx].output = null
        process.exit(1)
      }
      // ── 结果虚报提交核对（坑 quicklog-result-false-commit-claim，2026-09-18 实证：ql 条目
      // 写「已提交 <hash> 推送」但 git show 核查该提交不含本会话任何文件——代码滞留暂存区
      // 11 小时，台账账实不符）。advisory warn 不阻断（hash 可能是组合/merge 提交，命中判定
      // 模糊），但把 CLI 端能机械核实的部分摆上台面：结果文本声称提交（40 位 hex，或短 hash
      // 紧跟「已提交/已推送」类字样）且会话声明文件（guard.allowedFiles）无一命中该提交面 →
      // 醒目警告要求 git show 复核；确认是正常形态可照常落账（警告留痕即审计面）。
      try {
        const m40 = outputText.match(/\b[0-9a-f]{40}\b/)
        const mShort = outputText.match(/\b([0-9a-f]{7,12})\b(?=[^\n]{0,40}(?:已提交|已推送|推送|提交入库|落库))/)
        const claimed = m40 || mShort
        if (claimed) {
          const hash = m40 ? m40[0] : mShort[1]
          const declared = Array.isArray(guard?.allowedFiles) ? guard.allowedFiles : []
          let commitFiles = null
          try {
            const out = safeGit(cwd, ['show', '--name-only', '--pretty=format:', hash])
            const raw = typeof out === 'string' ? out : (out && out.value) || ''
            commitFiles = String(raw).split('\n').map(s => s.trim()).filter(Boolean)
          } catch { /* 引用不存在/解析失败 → commitFiles 保持 null 走提示分支 */
          }
          if (Array.isArray(commitFiles) && commitFiles.length > 0 && declared.length > 0) {
            const hit = declared.some(f => commitFiles.includes(f)
              || commitFiles.some(c => c.endsWith('/' + f) || f.endsWith('/' + c) || c === f.replace(/^\.?\//, '')))
            if (!hit) {
              console.warn('')
              console.warn(`⚠️ 结果声称已提交 ${String(hash).slice(0, 12)}，但本会话声明的 ${declared.length} 个文件均不在该提交面内——疑似「计划提交的 hash」被当成「已提交的 hash」（git add 整体失败 / commit pathspec 漏文件的已知形态）。`)
              console.warn(`   核实：git show ${String(hash).slice(0, 12)} --stat 对照本会话文件；确未落库则补提交后重跑 --done 更正「结果：」。`)
              console.warn(`   组合/merge 提交等正常形态确认后照常落账（本警告留痕即审计面）。`)
            }
          } else if (commitFiles === null) {
            console.warn(`⚠️ 结果引用提交 ${String(hash).slice(0, 12)} 但该引用无法解析（git show 失败）——落账前请 git show 核实。`)
          }
        }
      } catch { /* 校验自身异常不阻断 --done（advisory） */ }
    }

    if (!qlId) {
      // 坑 platform-takeover-phantom-progress-db 同日变体：guard 缺失时兜底**优先复用启动
      // 分配的 ql-ID**（进度库 changes.quicklog_id，quick 启动时 stage.js 回填）——落码
      // 注释/模块文档的 ql-ID 是启动时就给出的，补分配新号必然制造引用劈叉（同一次会话
      // 两个 ID、两份 QUICKLOG 各半）。ID 的条目不在当前 specBase（启动/完成分裂库形态）
      // → 用原 ID 补建骨架，完成态落在同一 ID 上。库中也无（真 brownfield/极老会话）才
      // 补分配。
      try {
        const dbQlId = pm.getQuicklogId(cwd, changeName)
        if (dbQlId) {
          const re = await appendQuicklogEntryWithId(specBase, gitUser, dbQlId, {
            description: guard?.taskDescription || '(guard 缺失补建)',
            linkedChanges,
            allowedFiles: Array.isArray(guard?.allowedFiles) ? guard.allowedFiles : [],
          })
          qlId = dbQlId
          console.log(`📝 QUICKLOG 兜底补写复用启动 ql-ID: ${qlId}（guard 缺失，ID 取自进度库 quicklog_id${re.existed ? '' : '，条目已补建'}）`)
        }
      } catch { /* 读取/补建失败退回补分配，不阻断 */ }
    }
    if (!qlId) {
      // 无 ql-ID（库中也未回填，真 brownfield）：补分配后立即完成，不阻断。
      try {
        const alloc = await allocateQuicklogEntry(specBase, gitUser, {
          description: guard?.taskDescription || '(补分配)',
          linkedChanges,
          allowedFiles: Array.isArray(guard?.allowedFiles) ? guard.allowedFiles : [],
          // 他者 guard 预留让位（坑 ql-id-double-occupancy）：与启动分配同源
          sessionsDir: resolveQuickSessionsDir(platformOpts, specBase),
        })
        qlId = alloc.qlId
        console.log(`📝 QUICKLOG 兜底补写: ${qlId}（guard 缺失/brownfield 会话）`)
      } catch (e) {
        console.error(`\n❌ QUICKLOG 补分配失败: ${e.message}`)
        steps[currentIdx].status = 'pending'
        steps[currentIdx].completedAt = null
        if (outputText) steps[currentIdx].output = null
        process.exit(1)
      }
    }
    // 占用校验（坑 ql-id-double-occupancy，2026-09-13 实证 007-1351 双占用）：启动预留 ql-ID
    // 写入 guard.json 后，QUICKLOG 条目丢失/分裂窗口内并行会话可分得同一 ID。--done 落最终
    // ID 前两级校验：
    //   ① 盘上同 ID 条目 ≥2 → 记录已损坏，fail-closed 硬拦（不猜哪条属于本会话，手工去重后重跑）
    //   ② 他者活跃会话 guard 仍预留同 ID → 本会话换新号完成（原 ID 让位他者，双方记录不混写）
    const sessionsDirForClaims = resolveQuickSessionsDir(platformOpts, specBase)
    const occupancy = countQuicklogEntries(specBase, qlId)
    if (occupancy.count >= 2) {
      console.error(`\n❌ QUICKLOG 条目 ${qlId} 双占用：${occupancy.count} 处命中（${occupancy.files.join('、')}）——分配竞态残留已损坏记录。`)
      console.error(`   手工去重：编辑上述文件，同 ID 只保留属于本会话的一条（对照时间戳/任务描述），删除其余后重跑 --done。`)
      steps[currentIdx].status = 'pending'
      steps[currentIdx].completedAt = null
      if (outputText) steps[currentIdx].output = null
      process.exit(1)
    }
    const claimants = (collectGuardReservedQuicklogIds(specBase, sessionsDirForClaims).get(qlId) || []).filter(s => s !== changeName)
    if (claimants.length > 0) {
      const oldId = qlId
      try {
        const alloc = await allocateQuicklogEntry(specBase, gitUser, {
          description: guard?.taskDescription || '(占用换号补分配)',
          linkedChanges,
          allowedFiles: Array.isArray(guard?.allowedFiles) ? guard.allowedFiles : [],
          sessionsDir: sessionsDirForClaims,
        })
        qlId = alloc.qlId
        console.warn(`⚠️ 预留 ql-ID ${oldId} 被并行会话占用（${claimants.join('、')}）——分配竞态残留（坑 ql-id-double-occupancy）。`)
        console.warn(`   本会话已换新号完成：${qlId}；原 ID 让位该会话（其 --done 正常落原条目），双方 QUICKLOG 记录不混写。`)
      } catch (e) {
        console.error(`\n❌ 占用换号失败: ${e.message}`)
        steps[currentIdx].status = 'pending'
        steps[currentIdx].completedAt = null
        if (outputText) steps[currentIdx].output = null
        process.exit(1)
      }
    }
    // 最终 ID 回写 guard（坑 ql-id-double-occupancy 建议项）：换号/兜底分配路径下预留 ID ≠
    // 最终 ID 时对齐 guard 记录，会话期内 hook/审计读到的不说谎。
    if (guard && guard.quicklogId !== qlId) {
      guard.quicklogId = qlId
      try { writeAtomicSync(sessionGuardFile, JSON.stringify(guard, null, 2)) } catch { /* 回写失败降级：本进程内已对齐 */ }
    }
    // 条目缺失自愈（原硬拦改补建，坑 ql-id-double-occupancy 同族）：条目在会话期间丢失
    // （并行 git 操作回滚未提交 QUICKLOG 等）时，用最终 ID 补建「进行中」骨架再走完成翻态
    // ——与 guard 缺失分支同 cure（坑 platform-takeover-phantom-progress-db 分裂形态），
    // 消「检查后重跑」的人工一轮。占用校验已在前：补建不会压到他者条目/预留。
    if (!findQuicklogEntry(specBase, gitUser, qlId)) {
      try {
        await appendQuicklogEntryWithId(specBase, gitUser, qlId, {
          description: guard?.taskDescription || '(条目丢失补建)',
          linkedChanges,
          allowedFiles: Array.isArray(guard?.allowedFiles) ? guard.allowedFiles : [],
        })
        console.warn(`⚠️ QUICKLOG 条目 ${qlId} 会话期间丢失，已按原 ID 补建骨架（并行 git 操作回滚未提交 QUICKLOG 所致，详见坑 ql-id-double-occupancy）。`)
      } catch (e) {
        console.error(`\n❌ quick 阶段完成校验失败：QUICKLOG 条目 ${qlId} 不存在且补建失败（${e.message}）。`)
        console.error(`   请检查 .sillyspec/quicklog/ 后重跑 --done。`)
        steps[currentIdx].status = 'pending'
        steps[currentIdx].completedAt = null
        if (outputText) steps[currentIdx].output = null
        process.exit(1)
      }
    }
    // 翻状态进行中→已完成 + 追加结果 + 勾选关联 tasks.md
    // resultText 不再截断：结构化结果块（需求/根因/方案/结果）完整落盘，多行写成字段化块。
    try {
      // 回填实际改动文件：review.changedFiles 含 quick 自身元数据（quicklog/.runtime 等），
      // 过滤掉只留真实业务文件——但**模块卡 + changelog sidecar 保留**（isQuicklogFileLineNoise，
      // 2026-09-08 用户反馈①：收尾必改项此前每回手工补录；审计豁免面与记录面分叉）。brownfield
      // 无 review → 空数组，文件行不动。
      // 归属口径（2026-08-18 误归属修复）：声明会话优先 attributedFiles（窗口∩声明∪同文件并发命中），
      // 他者窗口文件不进文件行；未声明会话/旧 review 无 attributedFiles → 兜底 changedFiles 全量。
      const auditFiles = Array.isArray(review?.attributedFiles)
        ? review.attributedFiles
        : (Array.isArray(review?.changedFiles) ? review.changedFiles : [])
      const realFiles = auditFiles.filter(f => !isQuicklogFileLineNoise(f, linkedChanges))
      // 软归属（2026-09-10 用户反馈：--file-notes 括注只落声明文件，同模块测试文件漏声明时文件行
      // 不自动补齐，连续多批手工核对）：auditQuickCompletion 判定的「窗口内未声明同模块测试文件」
      // → 补入文件行 bullet 带软归属括注；审计面单列 🔍 行（可追溯、错认可手工剔除），⚠️ 不进
      // attributedFiles——硬归属口径「声明即归属」不变（2026-08-18 误归属修复）。
      const softFiles = (Array.isArray(review?.softTestFiles) ? review.softTestFiles : [])
        .map(f => String(f).replace(/\\/g, '/')).filter(f => !isQuickMetadata(f, linkedChanges))
      // task-06（FR-04）：文件行/审计行并上 numstat 行数——attachQuickLineCounts 见文件尾（声明提升）
      const { annotatedRealFiles, annotatedSoftFiles, fmtLineCounts } = attachQuickLineCounts({ cwd, realFiles, softFiles, review, auditFiles, qlId })
      // D-8 落盘（2026-08-18 修）：advisory 欠账信号从「纯打印」升级为「随条目落盘」——修复
      // 「欠账已记录（QUICKLOG reasons）」的不实承诺（交叉审查实证 reasons 纯 stdout，事后不可审计）。
      // 两周实测（2026-08-31 裁决，doc-consistency-debt §七）需要分母：信号触发次数必须可追溯。
      const auditNotes = []
      if (review?.docSyncHint && review.docSyncHint.touchedSource > 0 && review.docSyncHint.docFiles.length === 0) {
        const mods = Array.isArray(review.docSyncHint.modules) && review.docSyncHint.modules.length > 0
          ? `（涉及模块：${review.docSyncHint.modules.map((m) => m.id).join(' · ')}）` : ''
        auditNotes.push(`📝 文档欠账（D-8）：${review.docSyncHint.touchedSource} 个源码文件改动未同步任何模块文档${mods}`)
      }
      if (review?.docsCheckHint && review.docsCheckHint.invalid > 0) {
        auditNotes.push(`📎 文档引用失效：${review.docsCheckHint.invalid}/${review.docsCheckHint.total} 处 file:line 失效（sillyspec docs check 可复现）`)
        // 逐条指名（2026-09-11 同 quick-audit 侧：门禁输出直接带文件:行号，封顶 5 保持注记紧凑）
        for (const i of (review.docsCheckHint.invalidRefs || []).slice(0, 5)) {
          auditNotes.push(`   ❌ [${i.doc}:${i.docLine}] ${i.ref} → ${i.reason}`)
        }
        // 行号漂移自动重锚（2026-09-08 用户反馈②：活文档 file:line 硬编码随任何插入失效，
        // 每回手跑 docs check --fix 是机械活）：autoReanchorDocRefs = --fix 主链路编程化封装
        // （fixable 唯一/优选命中才改 + 定点替换 + 同口径回执），只作用于本次改动的文档。
        // fail-open：重锚任何异常只退化为上方 advisory 文案，绝不阻断 --done。
        try {
          const deletedSet = new Set(review.deletedFiles || [])
          const mdChanged = (review.changedFiles || [])
            .filter(f => f.endsWith('.md') && !deletedSet.has(f) && !isQuickMetadata(f, linkedChanges))
          if (mdChanged.length > 0) {
            const { autoReanchorDocRefs, readDocsCheckConfig } = await import('../docs-check.js')
            let fixCfg = {}
            try { fixCfg = readDocsCheckConfig(cwd) || {} } catch { fixCfg = {} }
            const r = autoReanchorDocRefs(cwd, mdChanged, fixCfg)
            if (r.applied > 0) {
              auditNotes.push(`🔧 行号漂移已自动重锚 ${r.applied} 处（同口径复跑：${r.invalidBefore} → ${r.invalidAfter}；剩余 ${r.remaining} 处需人工 sillyspec docs check）`)
              console.log(`🔧 文档行号漂移自动重锚：${r.applied} 处已改写，剩余 ${r.remaining} 处需人工（sillyspec docs check 可复现）`)
            }
          }
        } catch { /* 自动重锚失败退化为纯 advisory（上方 auditNote 已落盘） */ }
      }
      // ── [gate] 分级门禁落账（FR-03，2026-09-14-quick-exit-tiered-gates task-02）：L1/L2 画像
      // 经 buildGateAuditNote 组装单行 [gate] 注记随既有 auditNotes 通道落 QUICKLOG（L1 每文件
      // 注记+测试增量；L2 模块文档认领+风险命中；--no-docs 豁免同通道留痕）；L0/无画像 → null
      // 零落账。纯 advisory：不阻断完成、不改 review.status 语义（D-003）；未声明脏文件维持上方
      // 归属切分注（⚖️/🔍）不并入文档认领判定（D-005）。
      const gateAuditNote = buildGateAuditNote(review?.gateProfile)
      if (gateAuditNote) auditNotes.push(gateAuditNote)
      // 归属切分注（2026-08-18 误归属修复）：窗口内未声明脏文件不进「文件：」行，但必须落盘可追溯
      // （多 agent 并发仓他者窗口改动 / 本会话漏声明均可能），防真实改动被静默挤走。
      // 软归属拆分（2026-09-10）：softFiles 中的同模块测试文件已补入文件行，不再占 ⚖️「未计入」
      // 文案（否则审计行与文件行自相矛盾），单列 🔍 行交代软归属依据与剔除指引。
      if (Array.isArray(review?.undeclaredFiles) && review.undeclaredFiles.length > 0) {
        const softSet = new Set(softFiles)
        const undeclared = review.undeclaredFiles.filter(f => !isQuickMetadata(f, linkedChanges) && !softSet.has(String(f).replace(/\\/g, '/')))
        if (undeclared.length > 0) {
          auditNotes.push(`⚖️ 归属切分：${undeclared.length} 个窗口内未声明脏文件未计入文件行（并行会话改动或本会话漏声明）：${undeclared.map(f => `${f}${fmtLineCounts(f)}`).join(', ')}`)
        }
        if (softFiles.length > 0) {
          auditNotes.push(`🔍 软归属：${softFiles.length} 个窗口内未声明同模块测试文件已补入文件行（若属并行会话改动请手工剔除）：${annotatedSoftFiles.join(', ')}`)
          console.log(`🔍 软归属：${softFiles.length} 个窗口内未声明同模块测试文件已按软归属补入文件行（若属并行会话改动请手工剔除）：${annotatedSoftFiles.join(', ')}`)
        }
      }
      await completeQuicklogEntry(specBase, gitUser, qlId, {
        resultText: outputText || '',
        linkedChanges,
        changedFiles: annotatedRealFiles,
        auditNotes,
        softFiles,
      })
      console.log(`📝 QUICKLOG 条目 ${qlId} 已标记完成`)
      // ── ql 绑定行落盘（2026-09-24-fr-test-bindings task-05，fr-test-binding §3.2/D-004@v1）：
      //    窗口测试文件（命名三信号）机械落 candidate（discovery=machine/confirmed_by=null——
      //    gate 实测证明「跑过且过」，不证明绑定关系正确，诚实恒 candidate；确认走 tests --bind）。
      //    fail-open：落行异常不拦收尾。──
      try {
        const stripAnno = (f) => String(f).replace(/（[^）]*）$/,'').trim()
        const isTestFile = (p) => /(^|\/)(test|tests|__tests__)(\/|$)/i.test(p) || /^test_/i.test(p.slice(p.lastIndexOf('/')+1)) || /[._](test|spec)\.[^.]+$/i.test(p)
        const testFiles = [...new Set((annotatedRealFiles || []).map(stripAnno).filter(isTestFile))]
        if (testFiles.length > 0) {
          const { upsertQlBindings } = await import('../test-bindings.js')
          upsertQlBindings({
            specBase, qlId,
            rows: testFiles.map((f, i) => ({
              anchor: qlId, row_id: `${changeName}:win-${i}:${f}`, tests: [f],
              reason: 'regression', state: 'candidate', discovery: 'machine', confirmed_by: null,
              source_change: changeName,
            })),
          })
          console.log(`🔗 ql 绑定候选落盘：${testFiles.length} 行（${qlId}，candidate——确认走 sillyspec tests --bind）`)
        }
      } catch { /* ql 绑定落行 fail-open */ }
      // 范围快照/patch 审计级落盘（quick-359a48f1）：quicklog/patches/<qlId>.json+.patch——按
      // ql-ID 对齐 QUICKLOG 条目（平台按条目抓取），json 冗余 sessionId 供 guard 清理后记录态
      // 反查（computeQuickAudit → findQuickPatchRecord 同链）。patch 为 --done 时点全量冻结
      // （HEAD 未提交窗口，untracked 自拼 hunk）。fail-soft：失败只提示，不阻断收尾。
      try {
        const { computeChangeScopeAudit, collectNumstatByPath, buildFrozenPatch } = await import('../scope-audit.js')
        // changeName == sessionId（handleQuickStageCompletion 作用域内，§4.6 注释同款约定）
        const snapResult = await computeChangeScopeAudit({ cwd, specBase, changeName, platformOpts, collectPatch: true })
        let quickRows = snapResult && snapResult.mode === 'quick' && Array.isArray(snapResult.rows)
          ? snapResult.rows.filter(r => r && r.attribution !== 'undeclared')
          : null
        let frozenPatch = snapResult ? snapResult.frozenPatch : undefined
        // 窗口空兜底（baseline 会话常态）：--files 声明文件是会话启动时预存脏（audit baseline
        // 剔除后窗口空，quickRows 空），但声明即归属——改用声明文件集构造 rows + patch（行数按
        // HEAD 未提交窗口采集，同口径）。
        if ((!quickRows || quickRows.length === 0) && Array.isArray(guard?.allowedFiles) && guard.allowedFiles.length > 0) {
          const sessionRoot = dirname(specBase)
          const declaredPosix = guard.allowedFiles.map(f => String(f).replace(/\\/g, '/')).filter(Boolean)
          const stats = collectNumstatByPath(sessionRoot, declaredPosix, { baseRef: 'HEAD' })
          quickRows = declaredPosix.filter(f => stats.has(f) || existsSync(join(sessionRoot, f)))
            .map(f => {
              const st = stats.get(f) || { additions: null, deletions: null, kind: existsSync(join(sessionRoot, f)) ? 'modified' : 'deleted' }
              return { path: f, declared: true, additions: st.additions, deletions: st.deletions, kind: st.kind, attribution: 'declared' }
            })
          frozenPatch = buildFrozenPatch(sessionRoot, quickRows.map(r => r.path), { baseRef: 'HEAD' })
        }
        if (quickRows && quickRows.length > 0) {
          const patchesDir = join(specBase, 'quicklog', 'patches')
          mkdirSync(patchesDir, { recursive: true })
          const { frozenPatch: _fp, ...snapRest } = snapResult || {}
          const snapObj = {
            ...snapRest,
            rows: quickRows,
            totals: { files: quickRows.length, additions: quickRows.reduce((n, r) => n + (Number.isFinite(r.additions) ? r.additions : 0), 0), deletions: quickRows.reduce((n, r) => n + (Number.isFinite(r.deletions) ? r.deletions : 0), 0) },
            qlId,
            sessionId: changeName,
            savedAt: new Date().toISOString(),
          }
          snapObj.note = 'quick --done 时点冻结（本文件落盘时采集）'
          if (typeof frozenPatch === 'string' && frozenPatch) {
            const patchText = frozenPatch.endsWith('\n') ? frozenPatch : frozenPatch + '\n'
            writeFileSync(join(patchesDir, `${qlId}.patch`), patchText)
            snapObj.patchSha256 = createHash('sha256').update(patchText.replace(/\r\n/g, '\n'), 'utf8').digest('hex')
            snapObj.patchStatus = 'ok'
          } else if (frozenPatch === null) {
            snapObj.patchStatus = 'failed'
          }
          writeFileSync(join(patchesDir, `${qlId}.json`), JSON.stringify(snapObj, null, 2) + '\n')
          console.log(`📦 范围快照已落 quicklog/patches/${qlId}.json${snapObj.patchStatus === 'ok' ? ' + .patch（--done 时点冻结，sha256 已锚）' : snapObj.patchStatus === 'failed' ? '——patch 采集失败已留痕' : ''}`)
        }
      } catch (e) {
        console.warn(`   ⚠️ quick 范围快照落盘失败（不阻断收尾）：${e && e.message ? String(e.message).split('\n')[0] : e}`)
      }
      // 刷新 DB title：从 step3「需求：」提取（agent 可改 title 的途径），覆盖启动时的兜底快照。
      // 与 QUICKLOG 标题刷新（flipEntryInContent 内 extractTitleFromResult）同源，保持 DB↔QUICKLOG 一致。
      try {
        const refinedTitle = extractTitleFromResult(outputText || '');
        if (refinedTitle) pm.updateChangeMeta(cwd, changeName, { title: refinedTitle });
      } catch { /* title 刷新失败不阻断完成 */ }
    } catch (e) {
      console.warn(`⚠️ QUICKLOG 完成态写入失败: ${e.message}`)
    }

    // ── 归类提议（2026-09-14-knowledge-loop-close task-03，FR-01/D-001@v1）──
    // QUICKLOG 已落盘，用进程内已过四字段校验的 outputText（免读回盘）提取「根因：」拼查询串跑
    // matchKnowledge（复用 knowledge-match 既有引擎；INDEX.md 缺失/未命中 matched:false 全链路
    // no-op）。只渲染不自动执行：确认归类须 agent 显式跑 knowledge classify（R-01，错误归类靠
    // archive/doctor 抽审 revert）。根因为「无，纯新增/纯样式」形态（无坑可归）或未命中时不渲染
    // 任何提议（拿不准不写，零输出变化）。实现与口径见文件尾（函数声明提升 + B1 断言窗口约束）。
    try {
      const causeText = extractQuickCauseField(outputText)
      if (causeText && !PURE_NEW_CAUSE_RE.test(causeText)) {
        const { matchKnowledge } = await import('../knowledge-match.js')
        const km = matchKnowledge(join(specBase, 'knowledge'), causeText)
        if (km && km.matched && Array.isArray(km.entries) && km.entries.length > 0) {
          const hit = km.entries[0]
          const target = hit.anchor ? `${hit.file}#${hit.anchor}` : hit.file
          console.log(`\n📚 待归类提议：${qlId} 根因疑似命中 ${target}`)
          console.log(`   确认归类跑：sillyspec knowledge classify --ql ${qlId} --file ${hit.file}`)
        }
      }
    } catch { /* 提议渲染失败零副作用（advisory fail-open，不阻断 --done 收尾） */ }

    // 轻量归档任务已全勾选的关联真实变更
    try {
      // quickSessionName/sessionFlag（task-03 / FR-01）：quick 轻量归档链所有权校验入参——
      // quick 会话标识（changeName=quick-<hex>，三级解析第三层）+ --session 显式标识。
      const closeResult = await closeQuickLinkedChanges({ pm, cwd, specBase, linkedChanges, linkedChangesAuto, platformOpts, quickSessionName: changeName, sessionFlag })
      if (closeResult.closed.length > 0) {
        console.log(`📦 已自动归档 ${closeResult.closed.length} 个关联变更：${closeResult.closed.join(', ')}`)
      }
      if (closeResult.skipped.length > 0) {
        for (const s of closeResult.skipped) {
          console.log(`⏭️ 关联变更 ${s.name} 未归档：${s.reason}`)
        }
      }
    } catch (e) {
      console.warn(`⚠️ 关联变更轻量归档失败（不阻断 quick 完成）: ${e.message}`)
    }

    // 摩擦信号消费（friction-signal-hint task-04）：必须在 session 目录清理**前**——清理后
    // tally 随目录删除，晚于此就读不到。QUICKLOG 完成打印之后 consume，提示里的 postmortem
    // 建议有落点可循；全零/读失败零输出，摩擦提示失败不影响收尾。
    try {
      const fr = await consumeFrictionHint({ cwd, changeName, platformOpts })
      if (fr && fr.hint) console.log(`\n${fr.hint}`)
    } catch { /* 摩擦提示失败不影响收尾 */ }

    // 清理 session 目录（rmSync/unlinkSync 容忍不存在）。路径与写入对齐（Q4 resolveQuickSessionsDir）。
    try {
      if (changeName) {
        const sessionDir = join(resolveQuickSessionsDir(platformOpts, specBase), changeName)
        rmSync(sessionDir, { recursive: true, force: true })
      }
      if (existsSync(legacyGuardFile)) unlinkSync(legacyGuardFile)
    } catch {}

    // 注销 quick 会话注册的 changes 行（quick-<uuid8>），避免 active 行随每次 quick 单调累积污染
    // listChanges / doctor / resolveQuickLinkedChanges（multi-agent-review Q1）。quick 是收尾型会话，
    // 不走 archive，旧代码从不调 unregisterChange → DB 里 active 的 quick-<hex> 行只增不减。
    // 仅对 quick-<8hex> sessionId 注销——非 sessionId 形态的变更名是旧兼容路径/真实关联变更，
    // 误注销会把用户真实变更标 archived（与 command.js:569 sessionId 守卫同形正则）。
    if (changeName && /^quick-[0-9a-f]{8}$/.test(changeName)) {
      try {
        pm.unregisterChange(cwd, changeName)
      } catch (e) {
        console.warn(`⚠️ 注销 quick 会话 changes 行失败（不阻断完成）: ${e.message}`)
      }
    }

    // ── knowledge-baseline 棘轮（2026-09-14-knowledge-loop-close task-03，FR-03/R-05）──
    // uncategorized 待归类条数对比基线：超线 ⚠️ 软警告（不阻断不抛错）、降线自动收紧写回、
    // 基线文件缺失 = 未启用直接跳过（存量仓零迁移）。实现收拢文件尾（B1 断言窗口约束同上）。
    renderKnowledgeBaselineRatchet(specBase)
  }

  return null
}

/**
 * 判定变更 tasks.md 是否全部勾选完成。
 * 无 tasks.md 或有未勾选项均返回 false（保守策略）。
 *
 * @param {string} specBase - .sillyspec 根目录
 * @param {string} changeName - 变更名
 * @returns {boolean}
 */
function isChangeTasksComplete(specBase, changeName) {
  const tasksPath = join(specBase, 'changes', changeName, 'tasks.md')
  if (!existsSync(tasksPath)) return false
  try {
    const content = readFileSync(tasksPath, 'utf8').replace(/\r\n/g, '\n')
    return !/^-\s*\[\s*\]\s+/m.test(content)
  } catch {
    return false
  }
}

/**
 * 对单个已完成的关联真实变更执行轻量归档（不校验 plan.md/module-impact.md）。
 *
 * @param {Object} opts
 * @param {ProgressManager} opts.pm
 * @param {string} opts.cwd
 * @param {string} opts.specBase
 * @param {string} opts.changeName
 * @param {Object} [opts.platformOpts]
 * @returns {Promise<{closed:boolean, destDir?:string, reason?:string}>}
 */
export async function closeSingleQuickLinkedChange({ pm, cwd, specBase, changeName, platformOpts = {} }) {
  const srcDir = join(specBase, 'changes', changeName)
  if (!existsSync(srcDir)) {
    return { closed: false, reason: '源目录不存在' }
  }
  const changesDir = join(specBase, 'changes')
  const archiveDir = join(changesDir, 'archive')
  const date = new Date().toISOString().slice(0, 10)
  const destName = archiveDestDirName(date, changeName)
  const destDir = join(archiveDir, destName)

  // 幂等：目标目录已存在或已在 archive/ 中
  if (existsSync(destDir) || findAlreadyArchivedDir(archiveDir, changeName)) {
    return { closed: false, reason: `目标目录已存在（${destName}）` }
  }

  mkdirSync(archiveDir, { recursive: true })
  // r6 审查返修 P2-3：quick linked 旁路同源——受管父包（存在 master-branch.json）当前集成交付未处置时禁止直接 rename 归档
  if (existsSync(join(srcDir, 'master-branch.json'))) {
    const dd = verifyDeliveriesDisposed({ specBase, parentId: changeName, parentDir: srcDir, cwd })
    if (!dd.ok) {
      return { closed: false, reason: `集成交付未处置（${dd.reasons.join('；')}）——先 sync-main + merge-to-main 合入默认分支，或经正式放弃审批 waive-delivery 后再归档`, delivery: dd.reasons }
    }
  }
  try {
    renameSyncRetry(srcDir, destDir)
  } catch (e) {
    return { closed: false, reason: `移动目录失败：${e.message}` }
  }

  // 终态一致化同标准归档（坑 manual-archive-desync-status-only）：轻量归档路径不能只翻 status
  pm.unregisterChange(cwd, changeName, { archiveStepNames: typeof pm.archiveStepNamesForArchive === 'function' ? pm.archiveStepNamesForArchive() : null })
  await archiveWorktreeCleanup(cwd, changeName, specBase, platformOpts)
  safeGit(cwd, ['add', '--', `.sillyspec/changes/archive/${destName}/`])

  console.log(`📦 关联变更已自动归档：${changeName} → archive/${destName}/`)
  return { closed: true, destDir }
}

/**
 * quick 轻量归档的阶段闸允许集：仅「从未进入完整流程」的变更可被 quick --done 自动归档
 * （d192f89 原始场景：评估 small 转 quick、停在 brainstorm 的僵尸变更）。execute 完成后
 * tasks.md 必然全勾选而流程未收尾——不看 current_stage 会把 verify/中途的完整流程变更
 * 绕过 verify/archive 校验直接归档注销（quick-close-midflight 缺陷）。
 *
 * 阶段名允许集之外还有「阶段完成态」闸（ql-20260819-010，quick-done-autoarchive-misfire
 * 缺陷①）：current_stage=brainstorm 但该阶段 status=completed（brainstorm 收尾到 plan
 * 开始之间的空窗）≠ 僵尸变更——此时关联 quick --done 会把即将进 plan 的进行中变更误
 * 轻量归档。stage_status=completed 一律走原流程收尾。
 *
 * 转轨放行（2026-09-20 僵尸状态实证缺口）：缺陷①②两闸把 d192f89 的原始目标场景——
 * brainstorm 精判 scale:small、设计裁定实现路径即 `quick --linked-changes <本变更>` 的
 * 刻意转轨变更——也拦成了永真（brainstorm --done 必然置 completed、转轨间隔天然分钟级
 * 必中时近性闸），linked quick --done 后变更永留 active/brainstorm 成僵尸。识别信号用
 * brainstorm 末步已落盘的机器可读产物：current_stage=brainstorm + stage_status=completed
 * + design.md frontmatter scale:small（readDesignScale，gates.js）三条件齐 = 转轨变更，
 * 放行两闸且 tasks 判定按 quick 语义（无 tasks.md=无待办）；scale=large/未写 scale 的
 * 在途变更两闸原样生效（缺陷①②防护面不变）。
 */
const QUICK_CLOSE_ALLOWED_STAGES = new Set(['', 'scan', 'brainstorm'])

/** 时近性闸窗口（缺陷②复潮实现）：最近进度活动 60 分钟内的变更不自动归档——活跃会话
 * 步进间隔为分钟级（brainstorm 8 步通常 <1h），僵尸的最后活动以小时/天计。 */
const QUICK_CLOSE_ACTIVITY_WINDOW_MS = 60 * 60 * 1000

/**
 * quick --done 完成后，自动关闭任务已全部完成的关联真实变更。
 * quick-<hex> sessionId 自身不在此处理（由调用方单独注销）。
 * 单个归档失败 catch warn，不阻断 quick 完成。
 *
 * 阶段闸（fail-closed）：先查 changes.current_stage——无 DB 记录（未注册目录桩）或停在
 * scan/brainstorm 才继续 tasks 判定；plan/execute/verify/archive 一律 skip 走原流程收尾。
 * pm 缺 getChangeStage 接口或查询抛错同样 skip，不静默放行。
 *
 * 转轨放行：current_stage=brainstorm + stage_status=completed + design.md scale:small =
 * brainstorm 精判裁定走 quick 的刻意转轨变更（见 QUICK_CLOSE_ALLOWED_STAGES 上注释），
 * 豁免「阶段完成态」「时近性」两闸与「无 tasks.md」判定，linked quick --done 即收尾。
 *
 * @param {Object} opts
 * @param {ProgressManager} opts.pm
 * @param {string} opts.cwd
 * @param {string} opts.specBase
 * @param {string[]} [opts.linkedChanges]
 * @param {Object} [opts.platformOpts]
 * @param {string|null} [opts.quickSessionName] quick 会话名（quick-<hex>，所有权三级标识第三层）
 * @param {string|null} [opts.sessionFlag] --session 显式会话标识（所有权三级标识最高层）
 * @returns {Promise<{closed:string[], skipped:{name:string,reason:string}[]}>}
 */
export async function closeQuickLinkedChanges({ pm, cwd, specBase, linkedChanges = [], linkedChangesAuto = [], platformOpts = {}, quickSessionName = null, sessionFlag = null }) {
  const closed = []
  const skipped = []
  // 只处理真实变更，跳过 quick 会话 sessionId
  const realChanges = linkedChanges.filter((name) => !/^quick-[0-9a-f]{8}$/.test(name))
  for (const changeName of realChanges) {
    try {
      // 止血（坑 quick-single-change-auto-link 配套）：仅被机器自动关联（单候选信号门控命中
      // 的猜测，非 --linked-changes 显式协作声明）的变更不触发轻量归档——归档是破坏性动作，
      // 机器猜的关联声明不够格；显式关联的僵尸清理通道（D-002@v1/v2 契约）不受影响。
      if (linkedChangesAuto.includes(changeName)) {
        skipped.push({
          name: changeName,
          reason: '自动关联（信号命中机器猜测，非显式协作声明），不触发自动归档——确要归档请走原流程收尾（sillyspec progress show）',
        })
        continue
      }
      if (typeof pm.getChangeStage !== 'function') {
        skipped.push({ name: changeName, reason: '进度库接口缺失（getChangeStage），无法判定流程阶段，不自动归档' })
        continue
      }
      const stageInfo = pm.getChangeStage(cwd, changeName)
      if (stageInfo !== null && !QUICK_CLOSE_ALLOWED_STAGES.has(stageInfo.current_stage || '')) {
        skipped.push({
          name: changeName,
          reason: `变更处于完整流程「${stageInfo.current_stage}」阶段（tasks.md 全勾不等于流程收尾），不自动归档——请走原流程收尾（sillyspec progress show 查看进度）`,
        })
        continue
      }
      // 刻意转轨判定（见 QUICK_CLOSE_ALLOWED_STAGES 上注释「转轨放行」段）：scale:small 是
      // brainstorm 末步写进 design.md frontmatter 的精判产物（stages/brainstorm.js「生成规范
      // 文件」步），其设计实现路径就是本 quick 会话——linked quick --done 即本变更流程收尾点。
      // readDesignScale 动态导入破环（gates.js 静态导入本模块，其 :1175 反向动态 import 先例）；
      // 导入/执行异常 fail-safe 按「非转轨」走原闸，不废既有护栏。
      let quickHandoff = false
      if (stageInfo !== null && stageInfo.current_stage === 'brainstorm' && stageInfo.stage_status === 'completed') {
        try {
          const { readDesignScale } = await import('./gates.js')
          quickHandoff = readDesignScale(specBase, changeName) === 'small'
        } catch { /* fail-safe：识别不了按非转轨走原闸 */ }
      }
      // ql-20260819-010（quick-done-autoarchive-misfire 缺陷①）：当前阶段已完成 ≠
      // 从未进入完整流程的僵尸。brainstorm 收尾到 plan 开始之间的空窗里 current_stage
      // 仍读 brainstorm，只看阶段名会把即将进 plan 的变更误轻量归档（propose 骨架
      // tasks.md 除 quick 追加的 ql 行外没有任务行，「无未勾选框=全勾」恒真）。
      // stage_status=completed 一律原流程收尾；null（无阶段行/brownfield）与旧调用方
      // mock 缺字段（undefined）均按未完成放行，僵尸逃生通道行为不变。
      if (!quickHandoff && stageInfo !== null && stageInfo.stage_status === 'completed') {
        skipped.push({
          name: changeName,
          reason: `变更当前阶段「${stageInfo.current_stage || '(空)'}」已完成（推进/收尾中，非僵尸变更），不自动归档——请走原流程收尾（sillyspec progress show 查看进度）`,
        })
        continue
      }
      // 时近性闸（quick-done-autoarchive-misfire 缺陷②，D-002@v1 复潮，2026-09-11
      // cross-change-decision-guard 实证）：阶段态区分不了「活跃在途」与「启动后弃单」——
      // brainstorm in_progress + tasks.md 仅含他者 quick 行时「全勾」是空洞真值（完整流程
      // plan 前无自有任务行），关联 quick --done 勾掉 ql 行即触发在途变更被轻量归档。
      // 信号取时近性：最近一次 stage/step 完成时刻在窗口内 = 会话分钟级在推进（在途），
      // 不自动归档；僵尸的最后活动必然陈旧（或无完成步 → null），逃生通道语义不变
      //（既有「真·僵尸 in_progress→closed」行为保留）。pm 无此方法（旧 mock/旧进度库）
      // 按无近期活动放行——与 getChangeStage 缺失 skip 的 fail-safe 不同向：本闸误放行的
      // 最坏后果是回到缺陷②现状（有 D-002 防护兜底），误拦截则僵尸永不清——权衡取放行。
      // （转轨变更例外：brainstorm --done → quick 启动/--done 间隔天然分钟级，时近性对它
      // 是永真拦截信号——quickHandoff 已用 scale:small 坐实「等 quick 落地」，不在「在途」
      // 语义面内，放行。）
      if (!quickHandoff && typeof pm.getLatestActivityAt === 'function') {
        const latest = pm.getLatestActivityAt(cwd, changeName)
        if (latest && Date.now() - new Date(latest).getTime() < QUICK_CLOSE_ACTIVITY_WINDOW_MS) {
          skipped.push({
            name: changeName,
            reason: `变更 ${Math.round((Date.now() - new Date(latest).getTime()) / 60000)} 分钟内仍有进度活动（在途会话，非僵尸），不自动归档——确已弃单请走原流程收尾或窗口过后重试`,
          })
          continue
        }
      }
      // tasks 判定（转轨例外）：scale=small 按 brainstorm 末步约定不生成 tasks.md
      //（「proposal/requirements/tasks 对 quick 无用」）——转轨变更无 tasks.md = 无待办
      // 放行；文件存在（propose 骨架等）仍按全勾判定，未勾任务行照拦。
      const tasksComplete = quickHandoff && !existsSync(join(specBase, 'changes', changeName, 'tasks.md'))
        ? true
        : isChangeTasksComplete(specBase, changeName)
      if (!tasksComplete) {
        skipped.push({ name: changeName, reason: 'tasks.md 未全勾选或不存在' })
        continue
      }
      // ── 所有权护栏（2026-09-14-change-ownership-guards task-03 / FR-01 接线点）──
      // closeSingleQuickLinkedChange 归档移动前对 linked full-flow change 校验（消费 task-02
      // 契约，不重复实现）：他人活跃 → 跳过该 linked 归档 + warning（不炸 quick --done）；无主/
      // 窗口外/本会话自有 → 放行，接管分支重写 owner。quick 会话标识=quick-<hex>（三级解析
      // 第三层，quickChangeName 传入）；quick 面互斥恒 self（design 非目标声明），本闸只拦
      // full-flow change 的「他人活跃」态。pm 缺接口（旧 mock/旧进度库）fail-open 放行留痕
      //（同 command.js claim fail-open 先例：护栏退回 no-owner 语义，不废僵尸逃生通道）；
      // 校验自身异常则跳过该归档（fail-closed 不误归档）。
      if (typeof pm.assertChangeOwnership !== 'function') {
        console.warn(`⚠️ 进度库接口缺失（assertChangeOwnership），关联变更 ${changeName} 跳过所有权校验（fail-open 放行）`)
      } else {
        try {
          const { session } = resolveSessionIdentity({
            flagSession: sessionFlag || null,
            quickChangeName: quickSessionName || null,
            cwd,
          })
          const ownCheck = pm.assertChangeOwnership(cwd, changeName, { selfSession: session, nowMs: Date.now() })
          if (!ownCheck.allowed) {
            skipped.push({
              name: changeName,
              reason: `变更正被其他会话持有（owner: ${ownCheck.owner}，最后活跃: ${ownCheck.lastActive || '未知'}），跳过自动归档——由其会话自行收尾（sillyspec progress show 查看进度）`,
            })
            continue
          }
          if (ownCheck.action !== 'self') {
            try { pm.setChangeOwner(cwd, changeName, session) } catch { /* 接管写库失败不阻断放行语义 */ }
          }
        } catch (e) {
          skipped.push({ name: changeName, reason: `所有权校验异常（${e && e.message ? e.message : e}），跳过自动归档` })
          continue
        }
      }
      const result = await closeSingleQuickLinkedChange({ pm, cwd, specBase, changeName, platformOpts })
      if (result.closed) {
        closed.push(changeName)
      } else {
        skipped.push({ name: changeName, reason: result.reason || '未知原因' })
      }
    } catch (e) {
      console.warn(`⚠️ 关联变更 ${changeName} 轻量归档失败（不阻断 quick 完成）: ${e.message}`)
      skipped.push({ name: changeName, reason: e.message })
    }
  }
  return { closed, skipped }
}

/**
 * execute「Wave N 执行」步骤完成后扫 worktree 提取 provider endpoint artifact（W6 Step6c 从
 * completeStep 内联块抽出）。供 verify 阶段 parity 对账 + consumer task 上游契约注入。
 * 接线自 contract-matrix pipeline。step 级（每个 Wave 执行步骤后跑），无 early-return（try/catch warn）。
 *
 * ctx：stageName/steps/currentIdx/changeName/specBase/cwd。extractArtifactsForChange ← 动态 ../contract-matrix.js，
 * WorktreeManager ← 动态 ../worktree.js（真环依赖保留动态）。
 */
export async function handleExecuteWaveArtifact({ stageName, steps, currentIdx, changeName, specBase, cwd, platformOpts }) {
  if (stageName === 'execute' && /^Wave \d+ 执行$/.test(steps[currentIdx]?.name || '')) {
    try {
      const { extractArtifactsForChange } = await import('../contract-matrix.js')
      let worktreePath = null
      try {
        const { WorktreeManager } = await import('../worktree.js')
        const meta = new WorktreeManager({ cwd }).getMeta(changeName)
        if (meta?.worktreePath && existsSync(meta.worktreePath)) worktreePath = meta.worktreePath
      } catch {}
      // 写侧与读侧（gates.js verify parity / prompt.js consumer 注入）同走 resolveRuntimeRoot：
      // 平台模式 runtimeRoot ≠ specBase/.runtime，分裂时 artifact 写一处读另一处恒空
      const runtimeRoot = resolveRuntimeRoot(platformOpts || {}, specBase)
      const msg = extractArtifactsForChange({ changeDir: join(specBase, 'changes', changeName), specBase, changeName, worktreePath, runtimeRoot })
      if (msg) console.log(msg)
    } catch (e) { console.warn(`⚠️ 契约 artifact 提取跳过: ${e?.message || e}`) }
  }
  return null
}

/**
 * 聚合最新 execute run 各 task review.json 的 changedFiles（主仓 repo 过滤）。
 *
 * 复用 resolveLatestExecuteRunIdWithTasks（task-review.js:684，规避 marker 漂移）+ readReview。
 * 仅主仓 repo（review.repo 缺省或 'main'）的 changedFiles 参与主仓核验；跨仓 repo 的 task 文件
 * 由跨仓仓独立落地，不在主仓 worktree/分支，混入会误报 missing（Grill M11）。
 *
 * @param {{ runtimeRoot: string, changeName: string }} opts
 * @returns {Promise<string[]>} 主仓 changedFiles 聚合（去重保序）；无 run / 无 tasks / 读取失败 → []
 */
export async function collectExecuteChangedFiles({ runtimeRoot, changeName }) {
  if (!runtimeRoot || !changeName) return []
  const { resolveLatestExecuteRunIdWithTasks, readReview, normalizeRepoKey } = await import('../task-review.js')
  // changeName 透传：run 解析按 change 戳优先归属（坑 worktree-cleanup-marker-chain），
  // 避免 marker 断裂后聚合到其他变更 run 的 changedFiles 误报 missing
  const runId = resolveLatestExecuteRunIdWithTasks({ runtimeRoot, changeName })
  if (!runId) return []
  const tasksDir = join(runtimeRoot, 'execute-runs', runId, 'tasks')
  if (!existsSync(tasksDir)) return []
  let taskIds
  try {
    taskIds = readdirSync(tasksDir)
  } catch {
    return []
  }
  const files = []
  for (const taskId of taskIds) {
    const r = readReview(join(tasksDir, taskId, 'review.json'))
    if (!r.ok || !r.review) continue
    // 跨仓 repo 过滤：仅主仓（repo 缺省视 'main'）参与主仓核验，避免误报
    if (normalizeRepoKey(r.review.repo) !== 'main') continue
    if (Array.isArray(r.review.changedFiles)) {
      for (const f of r.review.changedFiles) {
        // 交付物过滤（与 worktree.js hasUnappliedChanges isDeliverable 同口径）：.sillyspec/ 蓝图/
        // runtime 产物与 meta.json 不参与落盘核验——它们随主仓/并行 session 维护，不在 worktree 分支，
        // 混入会误报 missing
        if (typeof f !== 'string' || f.trim() === '') continue
        if (f.startsWith('.sillyspec/') || f === 'meta.json') continue
        files.push(f)
      }
    }
  }
  return [...new Set(files)]
}

/**
 * execute 阶段级核验（防空跑谎报，D-002@v1 / FR-04/05/06）：聚合最新 execute run 各 task review 声称的
 * 交付文件，用 findMissingDeliverables 核验其存在于 worktree 分支 tree 或 worktree 工作区。
 *
 * - missing 文件 → console.warn 列清单，提示"apply 将无源可复制"（宽松非阻断，不 exit 不 throw）。
 * - checked:false（worktree 目录 / 分支不存在）→ 保守提示"无法核验，请人工确认"。
 * - 与 Task Review Gate 既有校验（零改动伪造 / 不相交伪造，task-review.js:590-623）互补不重复拦截：
 *   本核验的真实增量窗口是「review 通过后文件被删且未 commit」+「无法核验时给人工确认提示」。
 *
 * 由 handleExecuteWorktreeCleanup 开头调用：核验发生在 worktree cleanup 之前，目录被清前先判定
 * 交付文件是否落盘。整个钩子 try/catch 兜底——任何异常只 warn，绝不影响 execute 完成（FR-07）。
 *
 * ctx：stageName/changeName/cwd。WorktreeManager + findMissingDeliverables ← 动态 ../worktree.js；
 * task-review 读取 ← 动态 ../task-review.js。runtimeRoot 用本地 specBase 解析（无 platformOpts 传入
 * 时平台 runtimeRoot 不在本函数作用域，降级为本仓 .runtime，读不到 review 则跳过，零误报）。
 */
export async function handleExecuteDeliverableCheck({ stageName, changeName, cwd }) {
  if (stageName !== 'execute' || !changeName) return null
  try {
    const { WorktreeManager, findMissingDeliverables } = await import('../worktree.js')
    const wm = new WorktreeManager({ cwd })
    const meta = wm.getMeta(changeName)
    if (!meta) return null // 无 worktree meta（非 worktree execute / 已清），无需核验
    const specBase = join(cwd, '.sillyspec')
    const runtimeRoot = resolveRuntimeRoot({}, specBase)
    const changedFiles = await collectExecuteChangedFiles({ runtimeRoot, changeName })
    if (changedFiles.length === 0) return null
    const { missing, checked } = findMissingDeliverables({
      worktreePath: meta.worktreePath,
      branch: meta.branch,
      changedFiles,
    })
    if (!checked) {
      console.warn('⚠️ execute 阶段级核验：无法核验（worktree 目录或分支不存在），请人工确认交付文件已落盘。')
      return null
    }
    if (missing.length > 0) {
      console.warn(`⚠️ execute 阶段级核验：以下 ${missing.length} 个声称实现的交付文件既不在分支也不在工作区，疑似空跑/从未落盘：`)
      for (const f of missing) console.warn(`   ${f}`)
      console.warn('   请检查子代理是否真实实现，或先 commit 到分支；apply 将无源可复制。')
    }
  } catch (e) {
    console.warn(`⚠️ execute 阶段级核验跳过: ${e?.message || e}`)
  }
  return null
}

/**
 * execute 阶段完成时条件性清理 worktree（W6 Step6c 从 completeStep 完成路径内联块抽出）。
 * 不依赖 AI agent 的完成确认步骤：有未 apply 变更 → 保留 worktree；否则 cleanup（含 in-place 安全清理）。
 * stage 级（execute 阶段全部完成时跑），无 early-return（try/catch warn）。
 *
 * ctx：stageName/changeName/cwd。WorktreeManager ← 动态 ../worktree.js。
 */
export async function handleExecuteWorktreeCleanup({ stageName, changeName, cwd }) {
  // 阶段级核验（D-002@v1，防空跑谎报）：cleanup 之前判定 review 声称实现的交付文件是否落盘。
  // 宽松非阻断：缺失 warn / 无法核验保守提示 / 异常只 warn，均不影响下方 cleanup 与 execute 完成。
  await handleExecuteDeliverableCheck({ stageName, changeName, cwd })
  if (stageName === 'execute' && changeName) {
    try {
      const { WorktreeManager } = await import('../worktree.js');
      const wm = new WorktreeManager({ cwd });
      const meta = wm.getMeta(changeName);
      if (!meta) {
        console.log('🔗 Worktree: n/a (no meta)');
      } else if (meta.mode === 'native-worktree') {
        console.log('🔗 Worktree: kept (外部隔离环境)');
      } else {
        // in-place 模式不再短路：cleanup 现在能安全处理 in-place（只清 meta，不碰主工作区）。
        // 主仓互斥锁（坑 main-repo-no-mutex 二批）：检查+清理与并行会话的 apply/cleanup 互斥
        // （防 TOCTOU：检查时他者正在 apply → 判定漂移）。best-effort：锁超时不阻断 execute
        // 完成，降级为保留 worktree + 手动清理指引。
        try {
          const { withMainRepoLock } = await import('../worktree-apply.js')
          const cleanResult = await withMainRepoLock(cwd, changeName, 'execute-cleanup', () => {
            const check = wm.hasUnappliedChanges(changeName);
            if (check.hasChanges) {
              return { kept: true, check }
            }
            return { kept: false, result: wm.cleanup(changeName) }
          })
          if (cleanResult.kept) {
            console.log(`🔗 Worktree: pending apply (${cleanResult.check.changedFiles.length} 个未应用变更)`);
            // 交付路径分流（task-07）：受管子包的「下一步」是目标分支预检/正式命令，不是普通 apply
            let _next = `sillyspec worktree apply ${changeName}`
            try {
              const { resolveDeliveryRouting, resolveRoutingSpecBase, DELIVERY_LANE } = await import('../worktree-delivery-routing.js')
              const r = resolveDeliveryRouting({ specBase: resolveRoutingSpecBase({ cwd }), cwd, changeName })
              if (r.lane === DELIVERY_LANE.INTEGRATION_BRANCH) {
                if (r.alreadyIntegrated) _next = `子包 ${r.childId} 已集成到 ${r.targetBranch?.name}（轮次 ${r.deliveryRoundId}）——工作树可回收，后续走父包 sync-main/merge-to-main`
                else if (r.readyForApply) _next = `受管子包 ${r.childId} 待集成到 ${r.targetBranch?.name}（repo=${r.targetBranch?.repo} round=${r.deliveryRoundId}）——先预检: sillyspec worktree apply ${changeName} --target-branch ${r.targetBranch.name} --repo ${r.targetBranch.repo} --expect-tip ${r.targetBranch.tip} --expect-round ${r.deliveryRoundId} --check-only --json；预检通过后去掉 --check-only 正式交付`
                else _next = `轮次 roundState=${r.roundState ?? 'none'}（deliveryRoundId=${r.deliveryRoundId ?? '无'}）不可 apply --target-branch——先完成 run execute --done 由父包签发；禁止 apply 与 cleanup`
              } else if (r.lane === DELIVERY_LANE.DEFECT) {
                _next = `受管关系/交付目标账本异常（${r.defects.join('、')}）——禁止 apply 与 cleanup，人工核实 master-ownership.json 与父包账本`
              }
            } catch { /* 判定异常回退普通 apply 指引 */ }
            console.log(`   下一步: ${_next}`);
          } else {
            console.log(`🔗 Worktree: ${cleanResult.result.result}`);
            // 正当清理回执（坑 deps-gate-cleanup-order，2026-08-28 实证：cleanup 后重试 --done 被
            // deps 门拦「worktree 不可用」，逼 doctor --align-execute-progress 手工对齐）：execute 完成时的
            // 正当清理（无未应用变更）落 durable 标记，enforceDepsGate 读它区分「正当收尾」与「意外丢失」。
            // apply 路径不写——apply-pathspec-<change>.txt 已是既定 apply 凭据，双标记冗余。
            if (['cleaned', 'force-cleaned', 'partial'].includes(cleanResult.result.result)) {
              try {
                const runtimeDir = join(cwd, '.sillyspec', '.runtime');
                mkdirSync(runtimeDir, { recursive: true });
                try { mkdirSync(join(runtimeDir, 'state'), { recursive: true }); } catch { /* 回执 fail-open */ }
                writeFileSync(runtimeStatePath(runtimeDir, `execute-cleanup-${changeName}.json`), JSON.stringify({
                  change: changeName, cleanedAt: new Date().toISOString(),
                  reason: 'execute-completed-no-unapplied-changes',
                }, null, 2) + '\n', 'utf8');
              } catch { /* 回执失败只损失 deps 门的放行判据，不影响 cleanup 结果 */ }
            }
            if (cleanResult.result.residual?.length > 0) {
              console.warn(`   ⚠️ 清理残留: ${cleanResult.result.residual.join('; ')}`);
              console.warn(`   手动处理: sillyspec worktree cleanup ${changeName} --force`);
            } else if (cleanResult.result.details?.length > 0) {
              for (const d of cleanResult.result.details) {
                if (d.startsWith('⚠️')) console.log(`   ${d}`);
              }
            }
          }
        } catch (lockErr) {
          if (/互斥锁被占用/.test(String(lockErr.message))) {
            console.log(`🔗 Worktree 自动清理跳过（主仓互斥锁被他者会话持有）——稍后手动: sillyspec worktree cleanup ${changeName}`);
          } else {
            console.warn(`⚠️ worktree 清理异常（不阻断）: ${lockErr.message}`);
          }
        }
      }
    } catch (e) {
      console.warn(`🔗 Worktree: check failed — ${e.message}`);
    }
    // 跨仓 worktree（坑 cross-repo-no-worktree-isolation）：execute 完成时不自动清——交付还在
    // 跨仓 worktree 分支上未回落主工作副本，与主仓「pending apply」同语义，报状态 + 下一步指引
    try {
      const { listCrossWorktreeMetas } = await import('../worktree-cross.js')
      const specBase = join(cwd, '.sillyspec')
      for (const { repoKey, meta: cm } of listCrossWorktreeMetas(specBase, changeName)) {
        let pending = 0
        try {
          const d = safeGit(cm.worktreePath, ['diff', '--name-only', cm.baseHash], { timeout: 30000 })
          const u = safeGit(cm.worktreePath, ['ls-files', '--others', '--exclude-standard'], { timeout: 30000 })
          pending = ((d.value || '') + '\n' + (u.value || '')).split('\n').filter(Boolean).length
        } catch { /* 状态探测失败按未知处理 */ }
        if (pending > 0) {
          console.log(`🔗 跨仓 worktree repo=${repoKey}: pending apply (${pending} 个未回落变更)`)
          // 交付路径分流（task-07）：受管子包指路目标分支预检（跨仓子包经 childRepos 登记仓 apply --target-branch），不是普通 apply
          let _crossNext = `sillyspec worktree apply ${changeName}（跨仓与主仓一并回落）`
          try {
            const { resolveDeliveryRouting, resolveRoutingSpecBase, DELIVERY_LANE } = await import('../worktree-delivery-routing.js')
            const r = resolveDeliveryRouting({ specBase: resolveRoutingSpecBase({ cwd }), cwd, changeName })
            if (r.lane === DELIVERY_LANE.INTEGRATION_BRANCH) {
              _crossNext = r.readyForApply
                ? `受管子包 ${r.childId}：集成分支交付按 childRepos 逐仓 apply --target-branch（${r.targetBranches?.map((t) => `${t.repo}→${t.name}`).join('、') || r.targetBranch?.name}）——先 sillyspec worktree assess ${changeName} 预检`
                : `轮次 roundState=${r.roundState ?? 'none'} 不可 apply --target-branch——先完成 run execute --done 由父包签发；禁止 apply 与 cleanup`
            } else if (r.lane === DELIVERY_LANE.DEFECT) {
              _crossNext = `受管关系/交付目标账本异常（${r.defects.join('、')}）——禁止 apply 与 cleanup，人工核实`
            }
          } catch { /* 判定异常回退普通指引 */ }
          console.log(`   下一步: ${_crossNext}`)
        } else {
          console.log(`🔗 跨仓 worktree repo=${repoKey}: 无未回落变更（apply 时将自动清理）`)
        }
      }
    } catch { /* 跨仓状态报告 best-effort */ }
  }
  return null
}
/**
 * scan 阶段完成后处理（W6 Step6d 从 completeStep 完成路径内联块抽出）：
 *   - 平台模式（specRoot/runtimeRoot）：写 manifest.json + 跑 scan-postcheck + 结构化结果 +
 *     更新平台指针（SCAN_COMPLETED）+ failed_post_check 阻断（exit 1 / early-return）
 *   - 非平台模式：轻量 postcheck + 结构化结果写 .runtime/
 * 返回 early-return 对象（platform failed_post_check 非 exit 路径）由 completeStep 透传；null = 放行。
 *
 * ctx：stageName/currentIdx/cwd/progress/pm/stageData/changeName/outputText/platformOpts。
 * safeGit/triggerSync ← shared；writeAtomicSync ← fs-atomic；SCAN_STATUS/POINTER_STATUS ← constants；
 * mkdirSync/writeFileSync/readFileSync/unlinkSync/join ← 顶部静态；runScanPostCheck 等 ← 动态 ../scan-postcheck.js。
 *
 * 搬迁清理：删 4 个冗余动态 builtin import（fs/path/child_process，execSync 死代码）+ _readFileSync 别名改回 readFileSync。
 */
export async function handleScanStageCompleted({ stageName, currentIdx, cwd, progress, pm, stageData, changeName, outputText, platformOpts }) {
  // 平台模式：scan 完成后生成 manifest.json + post-check
  if (stageName === 'scan' && (platformOpts.specRoot || platformOpts.runtimeRoot)) {
    if (!platformOpts.specRoot) {
      // 只传 runtimeRoot 无 specRoot（command.js 允许的组合）：manifest 无处落盘。
      // 显式 fail-closed 报错——此前 mkdirSync(null) 抛 TypeError 被外层 catch 吞掉，
      // postcheck/指针升级/阻断全部静默跳过，scan 失败也"干净成功"（体检 BUG-12）
      console.error(`❌ 平台模式缺少 --spec-root，无法写 manifest.json（scan postcheck 中止）`)
      stageData.scanMeta = stageData.scanMeta || {}; stageData.scanMeta.manifestWritten = false
      stageData.scanMeta.manifestError = 'missing specRoot'
      return
    }
    try {
      stageData.scanMeta = stageData.scanMeta || {}; stageData.scanMeta.manifestWritten = false; // 默认失败
      const manifestDir = platformOpts.specRoot
      mkdirSync(manifestDir, { recursive: true })
      let sourceCommit = null
      let sourceCommitError = null
      try {
        const gitResult = safeGit(cwd, ['rev-parse', 'HEAD'])
        sourceCommit = gitResult.value
        sourceCommitError = gitResult.error
      } catch (e) {
        sourceCommitError = e.message
      }
      const manifest = {
        workspace_id: platformOpts.workspaceId || null,
        scan_run_id: platformOpts.scanRunId || null,
        source_root: cwd,
        spec_root: platformOpts.specRoot || null,
        runtime_root: platformOpts.runtimeRoot || null,
        source_commit: sourceCommit,
        source_commit_error: sourceCommit === null ? (sourceCommitError || 'unknown') : undefined,
        generated_at: new Date().toISOString(),
        schema_version: 1,
        scan_profile: stageData.scanProfile
          ? { mode: stageData.scanProfile.mode, reason: stageData.scanProfile.reason }
          : null,
        postcheck_result_path: null,
        workflow_runs_dir: platformOpts.runtimeRoot
          ? join(platformOpts.runtimeRoot, 'scan-runs', platformOpts.scanRunId || 'unknown', 'workflow-runs')
          : null,
        platform_pointer_path: join(cwd, '.sillyspec-platform.json'),
        platform_pointer_status: POINTER_STATUS.ACTIVE,
      }
      const manifestPath = join(manifestDir, 'manifest.json')
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
      console.log(`📄 manifest.json 已写入: ${manifestPath}`)
      stageData.scanMeta = stageData.scanMeta || {}; stageData.scanMeta.manifestWritten = true;
      if (!sourceCommit) {
        console.log(`⚠️  source_commit 无法获取（可能非 git 目录），已设为 null`)
      }
      // 清理平台参数临时文件
      const platformOptsFile = join(manifestDir, '.runtime', 'platform-scan.json')
      try { unlinkSync(platformOptsFile) } catch {}

      // CLI 层 post-check（替代旧的简单检查）
      const { runScanPostCheck, printScanPostCheckResult, formatStructuredResult, writeStructuredResult, stampScanDocHeaders } = await import('../scan-postcheck.js')
      // ② frontmatter CLI 盖章（2026-09-05，幂等兜底——正常已在 scanFinalize / quick postcheck 盖过）
      stampScanDocHeaders({ cwd, specDir: platformOpts.specRoot, mode: stageData.scanProfile?.mode })
      const postResult = runScanPostCheck({
        cwd,
        specDir: platformOpts.specRoot,
        outputText,
        scanMeta: {
          projectListParsed: stageData.scanMeta?.projectListParsed ?? null,
          manifestWritten: stageData.scanMeta?.manifestWritten ?? null,
        },
        scanProfile: stageData.scanProfile || null,
      })
      printScanPostCheckResult(postResult)

      // 生成结构化 JSON 并写入 runtime（供 SillyHub 消费）
      const structured = formatStructuredResult(postResult, {
        workspace_id: platformOpts.workspaceId,
        scan_run_id: platformOpts.scanRunId,
        source_root: cwd,
        spec_root: platformOpts.specRoot,
        runtime_root: platformOpts.runtimeRoot,
      })
      const postcheckJsonPath = writeStructuredResult(structured, platformOpts.specRoot, {
        runtimeRoot: platformOpts.runtimeRoot,
        scanRunId: platformOpts.scanRunId,
      })
      if (postcheckJsonPath) {
        console.log(`📄 postcheck-result.json 已写入: ${postcheckJsonPath}`)
        manifest.postcheck_result_path = postcheckJsonPath
      }

      // 将 post-check 结果写入 manifest
      manifest.scan_post_check = {
        status: postResult.status,
        checks: postResult.checks,
      }
      // 更新 manifest
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
      console.log(`📄 manifest.json 已更新（含 post-check 结果）`)

      // 更新平台指针状态为 scan_completed
      const pointerPath = join(cwd, '.sillyspec-platform.json')
      try {
        const pointer = JSON.parse(readFileSync(pointerPath, 'utf8'))
        pointer.status = POINTER_STATUS.SCAN_COMPLETED
        pointer.completedAt = new Date().toISOString()
        pointer.scanStatus = postResult.status
        writeAtomicSync(pointerPath, JSON.stringify(pointer, null, 2) + '\n')
      } catch (e) {
        // 不阻断 scan 主流程，但暴露失败——pointer 写失败会让平台看不到 scan_completed，
        // 与项目 fail-loud 原则一致：宁可可见地 warn，也不静默吞错。
        console.warn(`⚠️ 更新平台指针状态失败（scan_completed 可能未落盘）: ${e.message}`)
      }

      // failed_post_check 时强制阻止 clean success
      if (postResult.status === 'failed_post_check') {
        stageData.status = SCAN_STATUS.FAILED_POST_CHECK
        stageData.completedAt = new Date().toLocaleString('zh-CN',{hour12:false})
        pm._write(cwd, progress, changeName)
        triggerSync(cwd, changeName, platformOpts)
        console.error(`\n❌ scan post-check 失败，状态设为 failed_post_check。不允许 clean success。`)
        console.error(`   请检查上方错误信息并修复后重新 scan。`)
        // 平台模式：exit(1) 让 daemon/SillyHub 感知非 0 退出码（manifest.json 已落盘，不会被撤销）
        if (platformOpts.specRoot || platformOpts.runtimeRoot) {
          console.error('   平台模式：CLI 将以 exit code 1 退出，通知 SillyHub scan 失败。')
          process.exit(1)
        }
        // 接口与 plan contract (run.js:2551 附近 plan 失败分支) 对齐：
        // 返回 { stageCompleted:false, currentIdx, nextPendingIdx: currentIdx }
        // 让上层 runStage 走"完成但不推进"分支，--done 被拒
        return { stageCompleted: false, currentIdx, nextPendingIdx: currentIdx }
      } else if (postResult.status === 'completed_with_warnings') {
        // 警告不阻止完成，但记录
        stageData.status = 'completed'
        stageData.completedAt = new Date().toLocaleString('zh-CN',{hour12:false})
        pm._write(cwd, progress, changeName)
      }
    } catch (e) {
      console.warn(`⚠️  manifest.json 写入失败: ${e.message}`)
    }
  }

  // 非 platform 模式 scan 也做轻量 post-check + 结构化输出
  if (stageName === 'scan' && !platformOpts.specRoot && !platformOpts.runtimeRoot) {
    const { runScanPostCheck, printScanPostCheckResult, formatStructuredResult, writeStructuredResult, stampScanDocHeaders } = await import('../scan-postcheck.js')
    // ② frontmatter CLI 盖章（2026-09-05，幂等兜底）
    stampScanDocHeaders({ cwd, specDir: null, mode: stageData.scanProfile?.mode })
    const postResult = runScanPostCheck({ cwd, specDir: null, outputText, scanProfile: stageData.scanProfile || null })
    printScanPostCheckResult(postResult)
    // 结构化结果写入 .sillyspec/.runtime/
    const structured = formatStructuredResult(postResult, { source_root: cwd })
    const postcheckJsonPath = writeStructuredResult(structured, join(cwd, '.sillyspec'))
    if (postcheckJsonPath) {
      console.log(`📄 postcheck-result.json 已写入: ${postcheckJsonPath}`)
    }
    // 本地与平台同款收紧（2026-11-30-scan-postcheck-hardening FR-01）：failed_post_check 落状态
    // 并阻断完成——stage-contract 的 scan→下游转阶段门控（:872）随之生效。修复文档后重跑 scan 恢复。
    if (postResult.status === 'failed_post_check') {
      stageData.status = SCAN_STATUS.FAILED_POST_CHECK
      stageData.completedAt = new Date().toLocaleString('zh-CN', { hour12: false })
      pm._write(cwd, progress, changeName)
      triggerSync(cwd, changeName, platformOpts)
      console.error(`\n❌ scan post-check 失败，状态设为 failed_post_check。补齐文档后重跑 scan 再进入下游。`)
      return { stageCompleted: false, currentIdx, nextPendingIdx: currentIdx }
    }
  }
  return null
}

// ── task-06（2026-09-10-change-scope-audit，FR-04）：quick 文件行/审计行 numstat 行数注入 ──
// collectNumstatByPath 与 scope-audit 命令同源采集（D-003 单一真相；R-03 单次 git 调用非逐文件）。
// 基点 'HEAD' = 未提交工作区窗口（D-004：quick 无 merge-base 锚，对未提交窗口采集语义自洽；
// untracked 新文件 wc-l 记全 + 行、binary 显 BIN）。纯展示列（advisory，D-006）：采集失败/行数
// 不可得 → 括注省略不出伪数据；不改 auditQuickCompletion 判定、runQuickTestLintGate 与任何门禁。
// 放文件尾（函数声明提升）而不内联进 handleQuickStageCompletion：docs/platform-interface-map
// 行号锚在上方（complete-handlers.js:1695 handleScanStageCompleted），内联大块会把 doc-ref 锚
// 推出关键词窗口。
//
// 消费分工（调用方 quick 收尾）：
//   - annotatedRealFiles → completeQuicklogEntry changedFiles（QUICKLOG「文件：」行/bullet 带括注；
//     fileNotes 模式下 realFiles 本就不渲染，括注只出现在回退渲染面）
//   - annotatedSoftFiles → 🔍 软归属审计行 + console；softFiles 传参保持**裸路径**——
//     flipEntryInContent 用它与 fileNotes.path 精确等值去重（带括注会不等值 → 同文件双 bullet）
//   - fmtLineCounts → ⚖️ 归属切分审计行逐文件括注（降级返回空串 → 原样不带）
//   - 已提交降级（D-004）：窗口空（改动已 commit/会话未产生改动）且 QUICKLOG 条目已存在 →
//     记录态提示读 QUICKLOG 条目文件行，不以空表冒充实时（与 scope-audit quick 模式 note 同口径）
function attachQuickLineCounts({ cwd, realFiles, softFiles, review, auditFiles, qlId }) {
  const posix = (f) => String(f).replace(/\\/g, '/')
  const lineCountFiles = [...new Set([...(realFiles || []).map(posix), ...(softFiles || [])])]
  let numstatByPath = new Map()
  if (lineCountFiles.length > 0) {
    try {
      numstatByPath = collectNumstatByPath(cwd, lineCountFiles, { baseRef: 'HEAD' })
    } catch { /* 采集异常 → 行数列整体降级省略（fail-soft） */ }
  }
  const fmtLineCounts = (f) => {
    const st = numstatByPath.get(posix(f))
    if (!st) return ''
    if (st.kind === 'binary') return '（BIN）'
    if (!Number.isFinite(st.additions) || !Number.isFinite(st.deletions)) return ''
    return `（+${st.additions}/-${st.deletions}）`
  }
  const annotatedRealFiles = (realFiles || []).map(f => `${f}${fmtLineCounts(f)}`)
  const annotatedSoftFiles = (softFiles || []).map(f => `${f}${fmtLineCounts(f)}`)
  if (lineCountFiles.length > 0) {
    console.log(`📊 变更行数（vs HEAD 未提交窗口）：${[...annotatedRealFiles, ...annotatedSoftFiles].join(', ')}`)
  } else if (review && Array.isArray(auditFiles) && auditFiles.length === 0) {
    console.log(`ℹ️ 本会话无未提交改动（窗口已提交或会话未产生改动）——实时行数不可采，文件行请读 QUICKLOG 条目 ${qlId}（记录态）`)
  }
  return { annotatedRealFiles, annotatedSoftFiles, fmtLineCounts }
}

// ── 知识闭环收尾渲染（2026-09-14-knowledge-loop-close task-03，FR-01/FR-03）──
// 放文件尾（函数声明提升，同 attachQuickLineCounts 先例）：归类提议/棘轮渲染挂在 quick --done 与
// archive 收尾两处，插码位置受 concurrent-preflight-hooks.test.mjs B1 源码文本级断言窗口约束
// （detectConcurrentChanges ±[200,600] 字符内禁 process.exit、须保 try/catch）——实现收拢在此，
// 调用点只留小段调用，避免大段内联把断言锚推出窗口。全段 fail-open：任何异常只吞不阻断收尾。

/**
 * 数 knowledge/uncategorized.md 待归类条目数。计数正则与 `sillyspec knowledge` validate 同款
 * /^#{2,3}\s+\S/gm（X-010 口径对齐，防双数字打架）；文件缺失算 0（未启用知识库的仓不警告）。
 * 已 export 供 test/knowledge-baseline.test.mjs 直接断言计数口径。
 */
export function countUncategorizedEntries(knowledgeDir) {
  const uncPath = join(knowledgeDir, 'uncategorized.md')
  if (!existsSync(uncPath)) return 0
  try {
    return (readFileSync(uncPath, 'utf8').match(/^#{2,3}\s+\S/gm) || []).length
  } catch {
    return 0
  }
}

/**
 * 读 .sillyspec/knowledge-baseline 单整数（uncategorized 条数上限，语义/读写形态对齐
 * docs-check-baseline：trim 后 parseInt，非负整数才有效）。缺失/不可解析 → null（未启用）。
 */
function readKnowledgeBaseline(specBase) {
  try {
    const baselinePath = join(specBase, 'knowledge-baseline')
    if (!existsSync(baselinePath)) return null
    const n = parseInt(readFileSync(baselinePath, 'utf8').trim(), 10)
    return Number.isInteger(n) && n >= 0 ? n : null
  } catch {
    return null
  }
}

/**
 * knowledge-baseline 棘轮三态对比（FR-03/R-05）：
 *   - 基线缺失 → { status:'disabled' }（未启用，调用方零输出零写盘）
 *   - count > baseline → { status:'over' }（软警告，不阻断——棘轮起步只警告）
 *   - count < baseline → 自动收紧：基线文件改写为当前值（writeAtomicSync，Windows 兼容），
 *     → { status:'tightened' }；写盘失败降级 steady（下次收尾再试，不谎报收紧）
 *   - count == baseline → { status:'steady' }
 * 已 export 供 test/knowledge-baseline.test.mjs 断言三态与收紧副作用。
 */
export function checkKnowledgeBaselineRatchet(specBase) {
  const baseline = readKnowledgeBaseline(specBase)
  const count = countUncategorizedEntries(join(specBase, 'knowledge'))
  if (baseline === null) return { status: 'disabled', count, baseline: null }
  if (count > baseline) return { status: 'over', count, baseline }
  if (count < baseline) {
    try {
      writeAtomicSync(join(specBase, 'knowledge-baseline'), `${count}\n`)
      return { status: 'tightened', count, baseline }
    } catch {
      return { status: 'steady', count, baseline }
    }
  }
  return { status: 'steady', count, baseline }
}

/**
 * 知识收件箱横幅纯函数（2026-09-23 知识可见性 quick）：待审条数 > 0 即渲染（不再基线内静默——
 * 用户反馈「聊天过程中完全不知道有待审知识」），标题直出聊天面（前 3 条 + 余量指引），超基线
 * 升级 ⚠️ 前缀。零条目零输出（降噪：清空即静默）。已 export 供 test/knowledge-inbox.test.mjs。
 */
export function buildKnowledgeInboxLines({ count = 0, baseline = null, over = false, titles = [] } = {}) {
  if (!Number.isFinite(count) || count <= 0) return []
  const head = over
    ? `\n⚠️  知识收件箱：uncategorized 待审 ${count} 条，超 knowledge-baseline 基线 ${baseline}（软警告不阻断）——请转达用户审阅，别只留在文件里`
    : `\n📚 知识收件箱：uncategorized 待审 ${count} 条——请转达用户审阅，别只留在文件里`
  const lines = [head]
  const shown = titles.filter(Boolean).slice(0, 3)
  shown.forEach((t, i) => lines.push(`   ${i + 1}. ${t}`))
  if (count > shown.length) lines.push(`   …（另 ${count - shown.length} 条，sillyspec knowledge inbox 看全文）`)
  lines.push(`   归类：sillyspec knowledge classify --title "…" --file conventions|patterns|known-issues.md`)
  return lines
}

/** uncategorized 待审标题清单（前 limit+1 条，供横幅与余量计算）。fail-open：读失败空集。 */
function listUncategorizedTitles(specBase, limit = 3) {
  try {
    const p = join(specBase, 'knowledge', 'uncategorized.md')
    if (!existsSync(p)) return []
    return parseUncategorizedEntries(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))
      .slice(0, limit + 1).map((e) => e.title)
  } catch { return [] }
}

/**
 * 棘轮对比 + console 渲染（quick --done 与 archive 收尾共用）：over → 收件箱横幅 ⚠️ 升级形态；
 * 基线内但有存量 → 📚 横幅（可见性修复：不再静默）；tightened → 📉 单行留痕；零条目零输出。
 * 自身 try/catch fail-open（R-05：棘轮误伤的兜底就是什么都不做）。
 */
function renderKnowledgeBaselineRatchet(specBase) {
  try {
    const r = checkKnowledgeBaselineRatchet(specBase)
    if (r && r.status === 'over') {
      for (const l of buildKnowledgeInboxLines({ count: r.count, baseline: r.baseline, over: true, titles: listUncategorizedTitles(specBase) })) {
        console.warn(l)
      }
      return
    }
    if (r && r.status === 'tightened') {
      console.log(`📉 knowledge-baseline 已自动收紧：${r.baseline} → ${r.count}（uncategorized 待归类条数下降）`)
    }
    // 可见性修复（2026-09-23 用户反馈）：基线内存量不再静默——有待审即出横幅，清空才静默
    if (r && Number.isFinite(r.count) && r.count > 0) {
      for (const l of buildKnowledgeInboxLines({ count: r.count, baseline: r.baseline, over: false, titles: listUncategorizedTitles(specBase) })) {
        console.log(l)
      }
    }
  } catch { /* 棘轮渲染失败零副作用（fail-open，R-05） */ }
}

/** 根因「无，纯新增/纯样式」形态：无坑可归，归类提议不渲染（拿不准不写）。 */
const PURE_NEW_CAUSE_RE = /^无(?:[，,].*)?$/

/**
 * 从 quick --done 四字段 outputText 提取「根因：」字段值（归类提议的查询串来源；进程内已过
 * validateQuickResult 校验，免读回盘）。多行字段块与单行压缩形态都支持；根因块内嵌套子字段
 * 列表行（- 现象：/- 根因： 等 D-004@v1 合法形态）随正文保留——只是匹配查询串，多文本无害。
 * 提取失败/无根因字段返回 ''。已 export 供测试断言提取口径。
 */
export function extractQuickCauseField(outputText) {
  const text = String(outputText || '')
  const m = text.match(/根因\s*[：:]\s*([\s\S]*?)(?=(?:^|\n|\s)(?:方案|结果)\s*[：:]|$)/)
  if (!m) return ''
  return m[1].replace(/\s+/g, ' ').trim()
}

// ── Wave 步骤完成度门（2026-09-17-pass-cap-semantics task-08 / FR-12 / D-013@v1）──
// 动机锚：2026-09-17 本变更执行中 Wave 2 越位实证——review write 退出码被 shell 管道吞掉后
// --done 落在下一 Wave，「Wave 2 执行」步骤被静默标 completed；既有防护（--step 意图断言
// 可选、并发 60s 横幅仅 warn）均非阻断。本门 fail-closed 补执行期缺口，放文件尾（函数声明
// 提升 + B1 源码文本级断言窗口约束，同知识闭环段先例——门内含 process.exit，收拢在此避免
// 推挪 handleQuickStageCompletion 附近 detectConcurrentChanges ±[200,600] 的断言锚）。

/**
 * 解析 plan.md 第 seq 个显式 Wave 段的任务 ID 列表。
 *
 * 同源口径孪生（不造第二套解析）：src/stages/execute.js 的 parseWavesFromPlan 未导出，且
 * execute.js 不在本任务 allowed_paths，无法直接 import——正则与段边界守卫逐字对齐：
 *   - Wave 标题 /^#+\s*Wave\s*(\d+)/i（空格可选、编号后缀任意——解析侧宁可多收不可静默丢）
 *   - 引用行 /^[-*]\s+task-(\d+)\s*$/i → 归一 task-NN（padStart(2,'0')）
 *   - 任何非 Wave 标题行（/^#{1,6}\s+/）退出当前段（「## 自检」等后续段的行不收）
 *   - 段序 = 出现顺序（buildExecuteSteps 的步骤名 `Wave ${i+1} 执行` 取 waves 数组位次，
 *     非段内编号——显式段存在时两者通常一致，乱序编号时位次与 prompt 实际下发任务一致）
 * 差异（有意）：不做 parseWavesFromPlan 的隐式 Wave 合成——门只核对显式段，plan 无显式段
 * 一律 null 交由调用方 warn 放行（D-003@v1 隐式串行语义无段可核对，不误伤）。
 * 漂移风险由 test/wave-task-complete-gate.test.mjs 断言锁定。
 *
 * @param {string} planContent plan.md 全文
 * @param {number} seq 1-based 显式段位次（步骤名编号同源）
 * @returns {string[]|null} 该段 task ID 列表；null = 显式段不足 seq 个（隐式/light/兜底形态）
 */
function parseExplicitWaveTaskIds(planContent, seq) {
  const WAVE_HEADING_RE = /^#+\s*Wave\s*(\d+)/i   // ← execute.js parseWavesFromPlan 同源正则
  const waveRefRe = /^[-*]\s+task-(\d+)\s*$/i     // ← execute.js parseWavesFromPlan 同源正则
  const sections = []   // [{ index, ids }] 按出现顺序（不合成隐式 Wave）
  let current = null
  for (const rawLine of String(planContent || '').split('\n')) {
    const line = rawLine.replace(/\r$/, '')
    const waveMatch = line.match(WAVE_HEADING_RE)
    if (waveMatch) {
      current = { index: parseInt(waveMatch[1], 10), ids: [] }
      sections.push(current)
      continue
    }
    if (/^#{1,6}\s+/.test(line)) { current = null; continue }
    const refMatch = line.match(waveRefRe)
    if (refMatch && current) current.ids.push(`task-${refMatch[1].padStart(2, '0')}`)
  }
  const target = sections[seq - 1]
  return target ? target.ids : null
}

/**
 * Wave 步骤完成度门（task-08 / FR-12 / D-013@v1）：execute 阶段名为「Wave N 执行」的步骤
 * --done 时 fail-closed 核对本 Wave 全部 task 的 tasks.md checkbox 已勾（勾选唯一真源是
 * CLI：review write 落盘即勾 + autoCheckPlanFromReviews 兜底）。任一未勾 → console.error
 * 列未勾清单与两条出路 + process.exit(1)，步骤保持待完成（接线点在 completeStep 的
 * status='completed' 赋值之前，exit 时 DB 不落假完成态）。
 *
 * 生效面与放行面：
 *   - 仅 steps[currentIdx].name 匹配 /^Wave (\d+) 执行$/ 时生效，其他步骤名直接 return（零行为）
 *   - ① autoCheckPlanFromReviews 幂等先行（review pass 自动勾选——先补勾再核对，「review 已
 *     pass 但 checkbox 未回填」形态不误拦；该函数自身全路径 try/catch 从不抛）
 *   - plan.md 无第 N 个显式 Wave 段（隐式 Wave/light 计划）→ warn 放行（D-003@v1 不误伤）
 *   - plan.md/tasks.md 缺失或读取失败 → warn 放行（fail-open，文档瞬态不锁死流程）
 *   - 门自身意外异常不在本函数内吞——上抛给接线层（complete.js）fail-open warn 放行；
 *     正常判定路径（读到未勾）必须硬拦，process.exit 不受 try/catch 影响
 *
 * @param {{ steps: Array<{name:string}>, currentIdx: number, changeName: string, cwd: string, specBase?: string, platformOpts?: object }} opts
 *   changeDir 锚定与 autoCheckPlanFromReviews 写入侧同口径（driftAnchor > specRoot > specBase >
 *   cwd/.sillyspec）——tasks.md 是 autoCheck 写的，门必须读同一份，防双真源分裂。
 */
export async function assertWaveTasksComplete({ steps, currentIdx, changeName, cwd, specBase, platformOpts = {} }) {
  const stepName = String(steps?.[currentIdx]?.name || '')
  const waveMatch = /^Wave (\d+) 执行$/.exec(stepName)
  if (!waveMatch) return   // 非「Wave N 执行」步骤：零行为（其他 execute 步骤 / 其他阶段不门）
  const waveSeq = parseInt(waveMatch[1], 10)
  if (!changeName || !cwd) {
    console.warn(`⚠️ [wave-complete-gate] 缺 changeName/cwd，跳过「${stepName}」完成度核对（fail-open）`)
    return
  }

  // ① autoCheck 幂等先行（D-013）：兜底 catch 仅防动态 import 自身失败——warn 后继续核对
  //   （checkbox 才是门的判定依据；勾选补偿失败留给两条出路①重跑 --done 再试，不锁死）。
  //   autoCheckPlanFromReviews 定义于 ./complete.js（grep 实证 :1172 export；任务卡原文写
  //   ../task-review.js 系定位笔误，该文件仅有引用注释无定义）；动态 import 防顶层环
  //   （complete.js 静态 import 本文件，运行时调用时 complete.js 已在模块缓存，无死锁）。
  try {
    const { autoCheckPlanFromReviews } = await import('./complete.js')
    await autoCheckPlanFromReviews({ stageName: 'execute', changeName, cwd, platformOpts })
  } catch (e) {
    console.warn(`⚠️ [wave-complete-gate] autoCheck 先行勾选失败，按 tasks.md 现状继续核对: ${(e && e.message) || e}`)
  }

  const gateSpecBase = platformOpts?.specDriftAnchor || platformOpts?.specRoot || specBase || join(cwd, '.sillyspec')
  const changeDir = join(gateSpecBase, 'changes', changeName)
  const planPath = join(changeDir, 'plan.md')
  const tasksPath = join(changeDir, 'tasks.md')

  let planContent, tasksContent
  try {
    if (!existsSync(planPath) || !existsSync(tasksPath)) {
      console.warn(`⚠️ [wave-complete-gate] plan.md/tasks.md 缺失（${changeDir}），跳过「${stepName}」完成度核对（fail-open 放行）`)
      return
    }
    planContent = readFileSync(planPath, 'utf8')
    tasksContent = readFileSync(tasksPath, 'utf8')
  } catch (e) {
    console.warn(`⚠️ [wave-complete-gate] plan.md/tasks.md 读取失败（${(e && e.message) || e}），跳过核对（fail-open 放行）`)
    return
  }

  // ② 本 Wave 任务 ID 列表（parseExplicitWaveTaskIds：execute.js parseWavesFromPlan 同源孪生）
  const waveTaskIds = parseExplicitWaveTaskIds(planContent, waveSeq)
  if (waveTaskIds === null) {
    console.warn(`⚠️ [wave-complete-gate] plan.md 无第 ${waveSeq} 个显式 Wave 段（隐式 Wave/light 计划无显式段头），跳过完成度核对（fail-open 放行——D-003@v1 隐式串行语义不误伤）`)
    return
  }
  if (waveTaskIds.length === 0) {
    // 段在但无引用行：execute 启动时 validatePlanForExecute 已拦（空 Wave 段诊断），不重复拦
    return
  }

  // ③ tasks.md checkbox 逐 ID 核对（parseTaskRegistry 是 execute.js 导出的同源解析，复用不另造）
  const { parseTaskRegistry } = await import('../stages/execute.js')
  const registry = parseTaskRegistry(tasksContent)
  const regById = new Map(registry.map(t => [t.id, t]))
  const unchecked = waveTaskIds.filter(id => regById.get(id)?.done !== true)

  if (unchecked.length > 0) {
    // ④ fail-closed 硬拦：沿用仓内 console.error + process.exit(1) 既有形态（错误信息
    //    process.exit 前同步打印完整——Windows 下 UV_HANDLE_CLOSING 退出码坑不复现）
    console.error(`❌ Wave ${waveSeq} 完成度门未过：本 Wave ${waveTaskIds.length} 个 task 中 ${unchecked.length} 个的 tasks.md checkbox 未勾——本次 --done 未完成，步骤「${stepName}」保持待完成。`)
    console.error('   未勾任务：')
    for (const id of unchecked) {
      const reg = regById.get(id)
      console.error(`   - ${id}${reg && reg.name ? `（${reg.name}）` : '（tasks.md 注册表无此行——plan 悬空引用）'}`)
    }
    console.error('   两条出路：')
    console.error(`   ① 任务确未完成：补实现与 review write（sillyspec review write --change ${changeName} --task <task-NN> --spec pass --quality pass --force --changed-files <文件>）后重跑 --done——review pass 落盘即自动勾选`)
    console.error(`   ② 确属误推进（步骤被越位标完成）：sillyspec run execute --reopen --from-step ${currentIdx + 1}${changeName ? ` --change ${changeName}` : ''} 退回本步重走完成`)
    process.exit(1)
  }
  console.log(`🛡️ 「${stepName}」完成度门通过：${waveTaskIds.length} 个 task checkbox 全勾（${waveTaskIds.join('、')}）`)
}

/**
 * Ceremony 双跑收口·第二出口（2026-09-18-ceremony-risk-pricing task-04 / FR-03 / D-003）：
 * archive confirm（--confirm 已过）目录移动前，与 verify --done 出口同款检查函数对账——
 * 实际 diff 经 resolveReconcileActualFiles 单点重跑 blast+span，vs .runtime/ceremony-tier-
 * <change>.json 开跑声明档。mismatch → 阻断级警告（⛔ console.error 列声明档/事实档/超阈
 * 分量）+ 摩擦账 + 事实面预价种子——但只警告不回滚归档步骤（archive=终态铁律，D-006 防复潮：
 * 不 reopen、不改归档终态语义，与上方 db 门「回 pending 阻断」刻意不同形）。显式降级被
 * 事实面支持 → 放行并在 warning 披露（D-004）；skipped（档位文件缺失等）/ degraded
 * （git 不可用）零噪音放行；检查整体 fail-soft，异常降级放行不阻断归档。
 *
 * 检查实现 + 记账 + 种子全部收敛在 verify-postcheck.runCeremonyDualRunCheck 单点（两出口
 * 同一实现），本函数只做接线 + 会话标识（resolveSessionIdentity 同 :604 所有权护栏三级口径：
 * --session > env > anon@host；warn:false——机器消费路径，教学 warning 归所有权护栏面）。
 * 动态 import 是 gates.js 消费 verify-postcheck 的既有防环形态（verify-probes 闭包含
 * run/shared）。实现放文件尾与 assertWaveTasksCompleted 同一考量：platform-interface-map.md
 * 锚 handleScanStageCompleted 于 [2216,2223] 行窗（doc-ref-check 层2），handleArchiveConfirmStep
 * 内联大块会把锚推出窗口——调用点只留两行，注释与实现全落此处。
 */
async function runArchiveCeremonyDualRunExit({ cwd, specBase, changeName, platformOpts = {}, sessionFlag = null, progress = null }) {
  try {
    const { runCeremonyDualRunCheck, printCeremonyDualRunCheck } = await import('../verify-postcheck.js')
    const ceremonyChangeName = (progress && progress.currentChange) || changeName
    if (!ceremonyChangeName) return
    const { session: ceremonySession } = resolveSessionIdentity({ flagSession: sessionFlag || null, cwd, warn: false })
    const ceremonyCheck = await runCeremonyDualRunCheck({
      cwd, specBase, changeName: ceremonyChangeName,
      runtimeRoot: resolveRuntimeRoot(platformOpts, specBase),
      session: ceremonySession,
    })
    printCeremonyDualRunCheck(ceremonyCheck)
  } catch (e) {
    console.warn(`⚠️  Ceremony 双跑对账异常降级放行（不阻断归档，fail-soft）: ${(e && e.message) || e}`)
  }
}


// ── quick 资产尾（2026-09-20-quick-asset-tail，D-001/D-002/D-004）─────────────────

/**
 * lite 归档（D-004）：轻量通道（brainstorm→linked quick）变更的轻量收口——所有权 assert →
 * 命名 → rename → unregisterChange。不复用 archiveChangeDirectory 的 9 处重门（未 apply
 * 交付面等 worktree 导向，linked quick 变更无 worktree 语义会被误拦）；重件
 * （module-impact/ROADMAP/delta）明确豁免。自愈：源目录缺失但已在 archive/ 时补
 * unregister 不留永久 skipped（与重路径 586-604 同款语义）。
 * @returns {Promise<{archivedTo: string}|{skipped: string}>}
 */
export async function liteArchiveChange({ pm, cwd, specBase, changeName, platformOpts = {} }) {
  const changesDir = join(specBase, 'changes')
  const archiveDir = join(changesDir, 'archive')
  const srcDir = join(changesDir, changeName)
  // 所有权（同重路径语义：他人活跃拒；self/stale/forced 放行并接管）
  const { session } = resolveSessionIdentity({ flagSession: platformOpts.sessionFlag || null, cwd })
  const check = pm.assertChangeOwnership(cwd, changeName, { selfSession: session, nowMs: Date.now() })
  if (!check.allowed) return { skipped: `所有权拒（owner=${check.owner}，活跃窗内）` }
  if (check.action !== 'self') pm.setChangeOwner(cwd, changeName, session)
  // 自愈：目录已被手动/前次部分流程移到 archive/ → 只补 unregister（不留永久 desync）
  if (!existsSync(srcDir)) {
    // lite 变更目录常无 plan.md（findAlreadyArchivedDir 精确命中的硬条件）——本场景放宽：
    // archive/ 下有以变更名为末段的目录且含 requirements.md 或 decisions.md 即认自愈
    const already = (() => {
      try {
        const entries = readdirSync(archiveDir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)
        const hit = entries.find(e => (e === changeName || e.endsWith('-' + changeName)) &&
          (existsSync(join(archiveDir, e, 'requirements.md')) || existsSync(join(archiveDir, e, 'decisions.md'))))
        return hit ? join(archiveDir, hit) : null
      } catch { return null }
    })()
    if (already) {
      // Wave 7（跨入口旁路收口）：受管父/子包的自愈补注销须经统一终写守卫重验（与 archiveChangeDirectory 自愈#2 同源）；非受管普通变更零加锁补注销
      await verifyAndExecuteProtectedArchive({ pm, cwd, specBase, changeName, srcDir, destDir: already, archivedDir: already, selfHeal: true, archiveCtx: platformOpts.archiveCtx || null })
      console.log(`📦 lite 自愈归档：${changeName} 已在 archive/（${basename(already)}），补注销 DB 行`)
      return { archivedTo: already }
    }
    return { skipped: `源目录不存在且 archive/ 无此变更（requirements/decisions 均缺的空关联）` }
  }
  const destName = archiveDestDirName(new Date().toISOString().slice(0, 10), changeName)
  const destDir = join(archiveDir, destName)
  mkdirSync(archiveDir, { recursive: true })
  // Wave 7（跨入口旁路收口）：受管父/子包须经统一归档终写守卫（联验/当前 QA 登记/轮次/身份重验；守卫失败 throw → 调用方 fail-open 留痕但目录不动）；
  // 非受管普通变更由守卫走零加锁快路径（先 rename 后 unregister，与原 lite 行为等价，D-004 顺序保证）
  await verifyAndExecuteProtectedArchive({ pm, cwd, specBase, changeName, srcDir, destDir, archiveCtx: platformOpts.archiveCtx || null })
  console.log(`📦 lite 归档：${changeName} → archive/${destName}/（轻量通道轻收口：蒸馏已先行，module-impact/ROADMAP 豁免）`)
  return { archivedTo: destDir }
}

/**
 * 轻量通道蒸馏尾（D-001/D-002）：quick --done 门禁过后对 linked 真变更（非 quick-<hex>）跑
 * decision-distill + fr-index（均幂等）→ lite 归档。挂点在质量闸后（D-002：防未实现设计进
 * 索引——quick 中途废弃永不 --done 永不蒸馏）；两文件均缺失零打扰跳过；fail-open 全链
 * （任何异常 warn 留痕不拦 quick 完成）。
 * @returns {Promise<{distilled: boolean, frCount: number, decisionCount: number, archived: boolean, warnings: string[]}>}
 */
export async function distillLinkedChangeAssets({ pm, cwd, specBase, changeName, linkedChanges = [], platformOpts = {} }) {
  const out = { distilled: false, frCount: 0, decisionCount: 0, archived: false, warnings: [], frFiles: [] }
  const realChanges = (linkedChanges || []).filter((c) => c && !QUICK_SID_RE.test(c))
  if (realChanges.length === 0) return out // 纯 quick：无关联真变更，零打扰
  try {
    const knowledgeRoot = join(specBase, 'knowledge')
    let anyDistilled = false
    for (const linked of realChanges) {
      const changeDir = join(specBase, 'changes', linked)
      if (!existsSync(changeDir)) { out.warnings.push(`linked 变更目录缺失：${linked}`); continue }
      const hasReqs = existsSync(join(changeDir, 'requirements.md'))
      const hasDecisions = existsSync(join(changeDir, 'decisions.md'))
      if (!hasReqs && !hasDecisions) continue // quick/scale:small 无索引义务（fr-index 既有语义对齐）
      // 决策蒸馏（decisions.md → knowledge/decisions/，幂等；无文件内部自跳过）
      if (hasDecisions) {
        try {
          const { distillIntoKnowledge } = await import('../decision-distill.js')
          const r = distillIntoKnowledge(changeDir, knowledgeRoot, '')
          const writtenCount = r && Array.isArray(r.written) ? r.written.length : 0
          if (writtenCount > 0) { out.decisionCount += writtenCount; anyDistilled = true }
        } catch (e) { out.warnings.push(`decision-distill ${linked} 异常跳过：${e && e.message ? e.message : e}`) }
      }
      // FR 索引（requirements.md → knowledge/fr/，幂等：同变更名 no-op）
      if (hasReqs) {
        try {
          const { indexRequirements, archiveDeliverableFiles } = await import('../fr-index.js')
          // greenfield-bootstrap：供 deliverableFiles（同 archive-distill 口径——防域路由退化 unmapped）
          const r = indexRequirements({ changeDir, knowledgeRoot, headHash: '', deliverableFiles: archiveDeliverableFiles(changeDir) })
          if (r && Array.isArray(r.written) && r.written.length > 0) { out.frCount += r.written.length; r.written.forEach((w) => { if (w && w.file && !out.frFiles.includes(w.file)) out.frFiles.push(w.file) }); anyDistilled = true }
        } catch (e) { out.warnings.push(`fr-index ${linked} 异常跳过：${e && e.message ? e.message : e}`) }
      }
    }
    out.distilled = anyDistilled
    // lite 归档（蒸馏后；仅四件套容器变更——requirements.md 在场=brainstorm 承接的轻量通道形态；
    // 纯信号自动关联的 proposal-only 变更不归档〔quick-single-change-auto-link §3 契约钉死〕）
    for (const linked of realChanges) {
      if (!existsSync(join(specBase, 'changes', linked, 'requirements.md'))) continue
      try {
        const r = await liteArchiveChange({ pm, cwd, specBase, changeName: linked, platformOpts })
        if (r.archivedTo) out.archived = true
        else if (r.skipped) out.warnings.push(`lite 归档 ${linked}：${r.skipped}`)
      } catch (e) { out.warnings.push(`lite 归档 ${linked} 异常跳过：${e && e.message ? e.message : e}`) }
    }
    if (anyDistilled || out.archived) {
      const frDetail = out.frFiles.length > 0 ? `（${out.frFiles.join('、')}）` : ''
      console.log(`📚 quick 资产尾：${out.frCount} 条 FR 入索引${frDetail}、${out.decisionCount} 条决策入 knowledge${out.archived ? '、linked 变更 lite 归档' : ''}（门禁后自动，agent 零新增命令）`)
    }
  } catch (e) {
    out.warnings.push(`蒸馏尾异常（fail-open 不拦 quick 完成）：${e && e.message ? e.message : e}`)
  }
  return out
}

