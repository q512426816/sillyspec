/**
 * SillySpec applyWorktree — 将 worktree 中的变更应用到主工作区
 *
 * 流程：
 * 1. 读取 meta.json 获取 baseHash
 * 2. git diff --name-only baseHash 获取 worktree 中所有变更文件
 * 3. 从 design.md 解析文件变更清单（无清单 = 允许所有）
 * 4. 校验：变更文件 ⊆ 清单（review 声明与 allow 面相交过滤，D-003：外来声明不并入放行面）
 * 5. 校验：主工作区文件 base hash 一致
 * 6. --check-only 模式只输出检查结果
 * 7. 非 checkOnly：生成 patch → apply --check → apply --3way
 * 8. 成功后自动 cleanup
 */

import { existsSync, unlinkSync, writeFileSync, mkdtempSync, rmSync, readdirSync, readFileSync, mkdirSync } from 'fs';
import { writeAtomicSync } from './fs-atomic.js';
import { runtimeStatePath } from './runtime-paths.js'
import { join, resolve } from 'path';
import { tmpdir } from 'os';
import { createHash } from 'crypto';
import { WorktreeManager, detectDeliverableContained } from './worktree.js';
import { getCrossWorktreeMeta, cleanupCrossWorktrees } from './worktree-cross.js';
import { parseFileChangeList, parseFileChangeListDetailed, pathMatches } from './change-list.js';
import { parseAllowedPaths, parseRepo } from './stages/plan-postcheck.js';
import { git, gitQuiet, safeGit, gitRead, batchCatFileContent, batchStageBlobSha256, unquoteGitPath } from './git-helper.js';
import { resolveLatestExecuteRunId, resolveLatestExecuteRunIdWithTasks, readReview, readExecuteRunChangeStamp, normalizeRepoKey } from './task-review.js';
import { collectActiveQuickGuardFiles } from './quicklog.js';
import { appendWriteAudit, WRITE_AUDIT_FILE_CAP } from './write-audit.js';
import { detectCommittedDrift, formatCommittedDriftWarning } from './run/concurrent-detect.js';
import { readWorktreePolicy } from './worktree-policy.js';
import { resolveDeliveryRouting, deliveryTargetView, classifyChangeScale, resolveRoutingSpecBase, DELIVERY_LANE } from './worktree-delivery-routing.js';
import { reAnchorChangePatch } from './patch-reanchor.js';
import { isPlatformScaffold, filterDeliverableFiles as filterDeliverableFilesUnified } from './worktree-evidence.js';

const CHANGES_REL = '.sillyspec/changes';

/**
 * cleanup 返回值必须消费（坑 ghost-dir-junction-pierce，2026-08-23 实证：apply 后 partial
 * 残留被静默丢弃，用户以为已干净、人工 rm -rf 时穿透 junction 删主仓 node_modules）。
 * 模块级共享：applyWorktree 无变更早退 / skip-overlap / applyByMerge 成功路径三处统一走此消费。
 */
function consumeCleanupResult(cr, result) {
  if (cr && (cr.result === 'partial' || (Array.isArray(cr.residual) && cr.residual.length > 0))) {
    result.warnings = result.warnings || [];
    result.warnings.push(
      `⚠️ worktree 部分清理残留（${cr.result}）：${(cr.residual || []).join('; ') || 'worktree 目录'}` +
      `——Windows 勿直接 rm -rf（会穿透 node_modules junction 删主仓依赖）：先 cmd /c rmdir "<worktree>\\node_modules" 解链再删目录，或跑 sillyspec worktree doctor --fix`
    );
  }
  return cr;
}

/**
 * 工具/平台脚手架分类（scope-audit-cross-repo-blindness 改进点 1，2026-09-15）：
 * CLI/平台自己写进仓的文件，不是本变更的交付改动。分硬排（filterDeliverableFiles
 * 直接滤除）与软桶（classifyToolScaffold 打标、scope-audit 归入「工具/平台设施」
 * 不占「计划外」）两档——区分依据是 apply 语义：filterDeliverableFiles 的滤除会让
 * apply 不回放该文件（坑 apply-glob-manifest 静默丢失类），故只有「绝无交付语义、
 * 回放反而有害」的进硬排；可能被 design 清单正当声明的（SKILL.md/CLAUDE.md 改写
 * 本身是合法交付）只打标不滤除。
 *
 *   硬排（platform 设施，绝不交付）：
 *     - .worktrees/：嵌套 worktree 目录（cp 回放会把整个 worktree 副本塞进主仓）
 *     - .sillyspec-platform 系根标记文件（含 -cleaned / -managed / .json 变体）：平台元数据
 *     - .sillyspec/knowledge/：CLI 自维护知识库（路由 INDEX 等，机器本地态）
 *     - .sillyspec/local.yaml：机器本地配置（gitignore 约定；回放会覆盖主仓本地配置）
 *   软桶（tool 脚手架，可能正当交付 → 只打标）：
 *     - .claude/skills/（含 sillyspec-*）：CLI 自装 skill 脚手架
 *     - CLAUDE.md：CLI/平台维护的 agent 指引
 *     - attachments/：brainstorm 需求附件（docx/html/截图等流程产物）
 * @param {string} f 仓库根相对路径（正斜杠）
 * @returns {'platform'|'tool'|null}
 */
export function classifyToolScaffold(f) {
  const p = String(f || '').replace(/\\/g, '/');
  if (!p) return null;
  // platform 档识别单源：worktree-evidence.js isPlatformScaffold（2026-12-28-mm-t3-worktree-evidence task-03）
  if (isPlatformScaffold(p)) return 'platform';
  if (p.startsWith('.claude/skills/')
    || p === 'CLAUDE.md'
    || p.startsWith('attachments/')) return 'tool';
  return null;
}

/**
 * 过滤掉 worktree 基础设施文件（非交付物），让 apply 只关心真正的变更产出：
 *   - meta.json：worktree 元数据，baseline commit 中被跟踪、working-tree 被 CLI 改写
 *     （provisioning→linked 等）。它必须保持 modified（其 baselineCommit 字段是 apply diff
 *     的锚点，保证 baseline overlay 文件不被误判为变更）。若不排除，modified-tracked 的
 *     meta.json 会落入 changedFiles，触发「不在 design.md 清单」误判，导致每个 execute 的
 *     assess 恒 BLOCKED。
 *   - .sillyspec/changes/：变更文档（worktree 专属，apply 回主仓污染进度库）。
 *   - .sillyspec/.runtime/：运行时产物（进度库/锁/review 产物，非源码）。
 *   - .sillyspec/quicklog/：quicklog 条目（worktree 进度，非交付物）。
 *   保留 .sillyspec/docs/（dogfood 模块规范文档 = 交付物，apply 回主仓）。
 *   - classifyToolScaffold 的 platform 档（.worktrees/、.sillyspec-platform 系根标记、
 *     .sillyspec/knowledge/、.sillyspec/local.yaml）：工具/平台设施，绝无交付语义
 *     （scope-audit-cross-repo-blindness 改进点 1——锚点窗口内 CLI 自装文件曾全量
 *     落「计划外」；回放有害类直接硬排）。
 *   对 modified-tracked（git diff）与 untracked（ls-files --others）一视同仁。
 */
export function filterDeliverableFiles(files) {
  // 转调统一交付过滤单源（worktree-evidence.js，D-008@v1）：排除 .sillyspec/changes//.runtime//quicklog/、
  // meta.json、meta.json.bak-* 备份模式与 platform 档工具脚手架；保留 .sillyspec/docs/ 与未知语言文件。
  return filterDeliverableFilesUnified(files);
}

/**
 * dirty 拦截触发时生成「逐文件 rescue 指令」——旁路 git apply 的安全逃生通道（design §接口定义 generateRescueCommands）。
 *
 * 逐文件四分类（按优先级判定，命中即 continue）：
 *   1. DELETE           ∈ deletedFiles      → rm "<projectRoot>/<f>"（不计 cpFileCount 也不计 excludedCount）
 *   2. EXCLUDE-DIRTY    ∈ dirtyFiles        → warning（cp 会覆盖 main 工作区未提交改动），excludedCount++
 *   3. EXCLUDE-MISMATCH ∈ hashMismatchFiles → warning（cp 会回退主干已提交推进改动），excludedCount++
 *   4. SAFE-CP          其余（main 该文件干净）→ cp "<worktreePath>/<f>" "<projectRoot>/<f>"，cpFileCount++
 *
 * 路径用 path.join 拼接后 replace 反斜杠为正斜杠（Git Bash 兼容，规则 13）。
 *
 * 纯函数：无 git/fs 调用无副作用，不读 meta/worktree 状态，不 mutate 入参；
 *        所有 dirtyFiles/hashMismatchFiles/deletedFiles 集合均由调用方（step4.5/5a/assess）算好传入。
 *
 * @param {object} args
 * @param {string[]} args.changedFiles        filterDeliverableFiles 后的实际变更路径
 * @param {Set<string>|string[]} args.dirtyFiles   main 工作区未提交文件集（统一口径：tracked-modified ∪ untracked，排 .sillyspec/+meta.json）
 * @param {string[]} args.hashMismatchFiles   主干已提交推进文件（step3.5 前移算，依赖 baseHash/HEAD blob 对比）
 * @param {string[]} [args.deletedFiles=[]]   worktree 删除文件（git diff name-status D）
 * @param {string} args.worktreePath
 * @param {string} args.projectRoot
 * @returns {{
 *   commands: string[],      // 可复制粘贴 shell 命令（cp/rm），正斜杠路径
 *   warnings: string[],      // 被排除文件（dirty/mismatch）的风险标注
 *   cpFileCount: number,     // SAFE-CP 文件数
 *   excludedCount: number    // EXCLUDE-DIRTY + EXCLUDE-MISMATCH 数
 * }}
 */

/**
 * 批量 checkout（2026-11-30-apply-batch-git FR-03）：chunkPaths 分块 + 整块失败回退逐文件。
 * `git checkout <ref> -- <多 pathspec>` 对不匹配 pathspec 整块非零退出（与逐文件的 per-file
 * try/catch 容错不同）——回退逐文件保「合法文件仍恢复、坏 pathspec 错误聚合」的既有语义。
 * 经 safeGit（旧 gitQuiet 形态永不抛错，失败静默 null——rollback 的 error 聚合实际是死代码，
 * 本 helper 顺带修正：真实失败进 errors）。
 * @param {string} cwd
 * @param {string} ref
 * @param {string[]} files
 * @returns {{ ok: string[], errors: string[] }} ok = 成功恢复的文件（保序）
 */
export function checkoutFilesBatched(cwd, ref, files) {
  const ok = []
  const errors = []
  for (const batch of chunkPaths(files)) {
    const r = safeGit(cwd, ['checkout', ref, '--', ...batch], { timeout: 30000 })
    if (r.value != null) { ok.push(...batch); continue }
    for (const f of batch) {
      const rf = safeGit(cwd, ['checkout', ref, '--', f], { timeout: 30000 })
      if (rf.value != null) ok.push(f)
      else errors.push(`checkout ${f}: ${rf.error || '未知错误'}`)
    }
  }
  return { ok, errors }
}

/**
 * 批量 dirty 归因（2026-11-30-apply-batch-git FR-04）：替代 align 循环的逐文件
 * `status --porcelain -- <f>`（每文件一次 spawn）。行解析：`XY <path>`，rename 取 new 侧，
 * 引号路径 unquoteGitPath，反斜杠归一。门禁读侧 fail-closed（2026-11-30-git-read-failclosed
 * 同款纪律）：某块读失败 → 该块文件按 dirty 处理（保守跳过 checkout，防覆盖未提交改动）+ warn。
 * @param {string} cwd
 * @param {string[]} files
 * @returns {Set<string>} dirty 路径集（含读失败块的全部文件）
 */
export function dirtyPathsBatched(cwd, files) {
  const dirty = new Set()
  for (const batch of chunkPaths(files)) {
    const r = gitRead(cwd, ['status', '--porcelain', '--', ...batch], { trim: false })
    if (!r.ok) {
      console.warn(`⚠️ dirty 面不可判定（git 读失败：${r.error || '未知错误'}）——该批 ${batch.length} 个文件按 dirty 保守处理（跳过 checkout 防覆盖）`)
      for (const f of batch) dirty.add(f.replace(/\\/g, '/'))
      continue
    }
    for (const line of r.value.split('\n')) {
      if (line.length < 4) continue
      let p = line.slice(3).trim()
      if (p.includes(' -> ')) p = p.split(' -> ').pop() // rename 取 new 侧
      if (p.startsWith('"')) p = unquoteGitPath(p)
      if (p) dirty.add(String(p).replace(/\\/g, '/'))
    }
  }
  return dirty
}

/**
 * EXCLUDE-DIRTY 重叠文件的自动三方合并（坑 apply-dirty-block-no-merge，2026-09-10 驾驭
 * 小结第六批③，用户实证 daemon.ts 需手工 patch 合并——三仓并发活跃时 cp 清单不可用）。
 *
 * 语义：对每个 dirty∩changed 重叠文件做 git merge-file 三方合并——base = apply 锚点
 * （baseHash）版本、ours = 主仓当前脏版本（并行会话在途）、theirs = worktree 版本（本变更
 * 交付）。**clean 合并才写回主仓**（两侧改动都保留），该文件视为已应用、由调用方从 patch
 * 集剔除；冲突文件不写回、维持原拦截 + rescue 出口（绝不留半合并现场）。审计：
 * mergedDirtyFiles 逐文件留痕 + 每文件一行日志。
 *
 * fail-soft：base 版本取不到（文件在锚点不存在 = 全新文件）/ merge-file 不可用 → 计入
 * conflicts 列表走原拦截路径，不阻断 apply 主流程。
 *
 * @param {{ projectRoot: string, worktreePath: string, baseHash: string }} ctx
 * @param {string[]} overlapFiles 重叠文件（仓库根相对路径）
 * @returns {{ merged: string[], conflicts: string[] }}
 */
export function mergeDirtyOverlapThreeWay({ projectRoot, worktreePath, baseHash }, overlapFiles) {
  const merged = []
  const conflicts = []
  const tmpDir = mkdtempSync(join(tmpdir(), 'sillyspec-3way-'))
  // base 版本批量读取（2026-11-30-apply-batch-git FR-01）：单次 cat-file --batch 替代逐文件
  // git show（spawn 税）；missing/整批失败 → null → 该文件 conflicts（与逐文件抛错同向）。
  const baseMap = batchCatFileContent(projectRoot, overlapFiles.map((f) => `${baseHash}:${f}`))
  try {
    for (const f of overlapFiles) {
      try {
        const baseRaw = baseMap.get(`${baseHash}:${f}`)
        if (baseRaw == null) { conflicts.push(f); continue } // 锚点无该文件 = 全新文件 → 原拦截
        const wtRaw = readFileSync(join(worktreePath, f))
        const mainRaw = readFileSync(join(projectRoot, f))
        const p = (tag) => join(tmpDir, `${tag}-${Math.random().toString(36).slice(2, 8)}`)
        const baseP = p('base'); const oursP = p('ours'); const theirsP = p('theirs')
        writeFileSync(baseP, baseRaw); writeFileSync(oursP, mainRaw); writeFileSync(theirsP, wtRaw)
        // merge-file <current=ours> <base> <other=theirs> -p：stdout=合并结果；exit 0=clean，>0=冲突数
        let outBuf, code = 0
        try {
          outBuf = git(projectRoot, ['merge-file', '-p', oursP, baseP, theirsP], { encoding: 'buffer', timeout: 15000 })
        } catch (e) {
          code = (typeof e.status === 'number') ? e.status : -1
          outBuf = (e.stdout instanceof Buffer) ? e.stdout : Buffer.alloc(0)
          if (code < 0) { conflicts.push(f); continue } // merge-file 本身不可用 → 原拦截
        }
        if (code === 0) {
          // 覆写前备份主仓在途原文（2026-09-12 审查批 D-②）：合并写回发生在 apply 整体成败
          // 判定之前——后续步骤（5a/7）失败返回时主仓已是合并版，而原文从未进任何 git 对象
          // （也未 commit），不留备份即不可恢复。备份落 <projectRoot>/.sillyspec/.runtime/
          // merge-backups/（运行时目录，doctor/hygiene 常规清理面，不污染工作区）。
          try {
            const backupDir = join(projectRoot, '.sillyspec', '.runtime', 'merge-backups')
            mkdirSync(backupDir, { recursive: true })
            writeFileSync(join(backupDir, `${Date.now()}-${f.replace(/[\\/]/g, '__')}`), mainRaw)
          } catch { /* 备份失败不阻断合并（原文仍可经 rescue 出口重取，不静默弃救 */ }
          writeFileSync(join(projectRoot, f), outBuf)
          merged.push(f)
          console.log(`🔀 EXCLUDE-DIRTY 三方合并成功（clean）: ${f}——主仓在途改动与 worktree 交付均已保留（覆写前原文已备份至 .sillyspec/.runtime/merge-backups/）`)
        } else {
          conflicts.push(f)
        }
      } catch { conflicts.push(f) }
    }
  } finally {
    try { rmSync(tmpDir, { recursive: true, force: true }) } catch {}
  }
  // 批末统一暂存（task-01 / FR-01 / D-001@v1 前半，2026-09-14-apply-conflict-hardening）：
  // 本写回点曾是全链路唯一未暂存的自动写点——未暂存文件对主仓工作区级 git 操作
  // （restore / clean / checkout）零免疫（§64 事故的实际缺口）。对全部 clean 写回文件
  // 显式 pathspec git add（safeGit 数组形式不经 shell；chunkPaths 分批防 Windows argv
  // 上限，批 D-③ 同款）。fail-open：add 失败不抛（合并成果保留），console.warn 留痕 +
  // 返回 stagedOk:false——manifest 侧对该批文件自动回退 readFile+归一 approx 口径。
  let stagedOk = true
  if (merged.length > 0) {
    for (const batch of chunkPaths(merged)) {
      const r = safeGit(projectRoot, ['add', '--', ...batch])
      if (r && r.error) {
        stagedOk = false
        console.warn(`⚠️ merge 写回批末 git add 失败（fail-open：${merged.length} 个合并文件成果保留，但未暂存对 git restore/clean 不免疫，请尽快人工 git add）：${String(r.error).split('\n')[0]}`)
        break
      }
    }
  }
  return { merged, conflicts, stagedOk }
}

/**
 * 字节级 CRLF→LF 归一（ql-20260915-001 修复①，mergeMismatchThreeWay 专用）。
 *
 * 动机：本仓 core.autocrlf=true（2026-09-15 实测），git checkout 出的 worktree 磁盘内容是
 * CRLF、blob（git show 取出）是 LF——ours(blob LF) 与 theirs(disk CRLF) 混形喂 merge-file 会
 * 逐行假冲突（每一行都呈现为两侧各改一次）。三输入统一 LF 域合并，写回后 git add 按
 * autocrlf 属性归一回 blob 域（磁盘 LF 形态 git status 亦不报幻影改动）。
 *
 * 字节级替换（latin1 语义，不经 utf8 解码）保任意非 UTF-8 文本字节不被替换字符污染；含 NUL
 * （二进制标志）返回 null——二进制不可文本合并，调用方按冲突处理。
 *
 * @param {Buffer} buf
 * @returns {Buffer|null} 归一后内容；二进制返回 null
 */
function _toLfBuffer(buf) {
  if (!buf || buf.length === 0) return buf
  if (buf.indexOf(0) !== -1) return null // 二进制
  if (buf.indexOf(Buffer.from('\r\n')) === -1) return buf
  const out = []
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x0d && i + 1 < buf.length && buf[i + 1] === 0x0a) { out.push(0x0a); i++ }
    else out.push(buf[i])
  }
  return Buffer.from(out)
}

/**
 * EXCLUDE-MISMATCH 前置自动三方合并（ql-20260915-001 修复①，坑 apply-archived-mismatch-no-merge：
 * 2026-09-14 用户实证归档后补 apply 时主仓文件已被并行会话提交推进 → rescue EXCLUDE-MISMATCH
 * 跳过不落地，被迫手工 cp + 锚点合并）。
 *
 * 与 mergeDirtyOverlapThreeWay 同实现形态，base/ours 取源不同：
 *   - base = apply 锚点（baseHash 形参，调用方传 deliverableBase=baselineCommit||baseHash）blob
 *   - **ours = 主仓 HEAD blob（已提交推进态，非脏读——mismatch 面主仓无未提交改动，
 *     调用方已按 pre-stash dirty 集排除，HEAD 即主仓当前态）**
 *   - theirs = worktree 文件内容（磁盘读，子代理未 commit 的交付）
 *
 * clean 合并才写回主仓（两侧增量都保留）+ 批末 git add（chunkPaths 分批）+ 调用方从
 * changedFiles/hashMismatchFiles 剔除（patch 不再重放，防 staged 内容与 patch 预像互踩）；
 * conflict / 异常 fail-soft 维持原路径（rescue EXCLUDE-MISMATCH 新文案 / step7 --3way 实测）。
 * 覆写前备份主仓磁盘原文至 .sillyspec/.runtime/merge-backups/（与脏读版同一惯例）。
 *
 * @param {{ projectRoot: string, worktreePath: string, baseHash: string }} ctx
 * @param {string[]} mismatchFiles mismatch ∩ changedFiles 且主仓无未提交改动的文件（仓库根相对路径）
 * @returns {{ merged: string[], conflicts: string[], stagedOk: boolean }}
 */
export function mergeMismatchThreeWay({ projectRoot, worktreePath, baseHash }, mismatchFiles) {
  const merged = []
  const conflicts = []
  const tmpDir = mkdtempSync(join(tmpdir(), 'sillyspec-3way-m-'))
  // base+HEAD 双 ref 批量读取（2026-11-30-apply-batch-git FR-01）：单次 cat-file --batch 取
  // `<baseHash>:<f>` 与 `HEAD:<f>` 全部（每文件两次 spawn → 整批两次）。
  const _refs = []
  for (const f of mismatchFiles) _refs.push(`${baseHash}:${f}`, `HEAD:${f}`)
  const contentMap = batchCatFileContent(projectRoot, _refs)
  try {
    for (const f of mismatchFiles) {
      try {
        // ours/HEAD 缺失（主干侧删除等 modify/delete 形态）→ 查表 miss → conflicts（fail-soft，
        // 删除语义 merge-file 无法表达，交既有出口 --3way/--merge 裁决）
        const baseRaw = contentMap.get(`${baseHash}:${f}`)
        const oursRaw = contentMap.get(`HEAD:${f}`)
        if (baseRaw == null || oursRaw == null) { conflicts.push(f); continue }
        const wtRaw = readFileSync(join(worktreePath, f))
        const baseN = _toLfBuffer(baseRaw)
        const oursN = _toLfBuffer(oursRaw)
        const theirsN = _toLfBuffer(wtRaw)
        if (!baseN || !oursN || !theirsN) { conflicts.push(f); continue } // 二进制 → 原路径
        const p = (tag) => join(tmpDir, `${tag}-${Math.random().toString(36).slice(2, 8)}`)
        const baseP = p('base'); const oursP = p('ours'); const theirsP = p('theirs')
        writeFileSync(baseP, baseN); writeFileSync(oursP, oursN); writeFileSync(theirsP, theirsN)
        let outBuf, code = 0
        try {
          outBuf = git(projectRoot, ['merge-file', '-p', oursP, baseP, theirsP], { encoding: 'buffer', timeout: 15000 })
        } catch (e) {
          code = (typeof e.status === 'number') ? e.status : -1
          outBuf = (e.stdout instanceof Buffer) ? e.stdout : Buffer.alloc(0)
          if (code < 0) { conflicts.push(f); continue }
        }
        if (code === 0) {
          // 覆写前备份主仓磁盘原文（merge-backups 惯例；ours=HEAD 理论可经 git show 重取，仍留备份保审计）
          try {
            const backupDir = join(projectRoot, '.sillyspec', '.runtime', 'merge-backups')
            mkdirSync(backupDir, { recursive: true })
            let pre = oursRaw
            try { pre = readFileSync(join(projectRoot, f)) } catch { /* 磁盘缺文件用 HEAD 原文 */ }
            writeFileSync(join(backupDir, `${Date.now()}-${f.replace(/[\\/]/g, '__')}`), pre)
          } catch { /* 备份失败不阻断合并 */ }
          writeFileSync(join(projectRoot, f), outBuf)
          merged.push(f)
          console.log(`🔀 EXCLUDE-MISMATCH 三方合并成功（clean）: ${f}——主仓已提交推进与 worktree 交付均已保留（覆写前原文已备份至 .sillyspec/.runtime/merge-backups/）`)
        } else {
          conflicts.push(f)
        }
      } catch { conflicts.push(f) }
    }
  } finally {
    try { rmSync(tmpDir, { recursive: true, force: true }) } catch {}
  }
  // 批末统一暂存（与 mergeDirtyOverlapThreeWay 同款：safeGit 数组形式 + chunkPaths 分批，
  // fail-open：add 失败不抛、stagedOk:false 供调用方 warning 提示人工补 add）
  let stagedOk = true
  if (merged.length > 0) {
    for (const batch of chunkPaths(merged)) {
      const r = safeGit(projectRoot, ['add', '--', ...batch])
      if (r && r.error) {
        stagedOk = false
        console.warn(`⚠️ mismatch merge 写回批末 git add 失败（fail-open：${merged.length} 个合并文件成果保留，但未暂存对 git restore/clean 不免疫，请尽快人工 git add）：${String(r.error).split('\n')[0]}`)
        break
      }
    }
  }
  return { merged, conflicts, stagedOk }
}

export function generateRescueCommands({ changedFiles, dirtyFiles, hashMismatchFiles, deletedFiles = [], worktreePath, projectRoot }) {
  // 集合归一：dirtyFiles 接受 Set 或数组（调用方 step4.5/5a 可能传任一形态），其余统一数组→Set
  const dirtySet = dirtyFiles instanceof Set ? dirtyFiles : new Set(dirtyFiles || []);
  const mismatchSet = new Set(hashMismatchFiles || []);
  const deletedSet = new Set(deletedFiles || []);

  const commands = [];
  const warnings = [];
  let cpFileCount = 0;
  let excludedCount = 0;

  for (const f of changedFiles) {
    // 优先级 1→2→3→4，命中即 continue（DELETE 最先判）
    if (deletedSet.has(f)) {
      commands.push(`rm "${join(projectRoot, f).replace(/\\/g, '/')}"`);
      continue;
    }
    if (dirtySet.has(f)) {
      warnings.push(`跳过 ${f}：EXCLUDE-DIRTY（main 工作区该文件有未提交改动，cp 会覆盖）`);
      excludedCount++;
      continue;
    }
    if (mismatchSet.has(f)) {
      // ql-20260915-001 修复①：文案更新——前置三方合并已尝试过（4.5b），此处剩的是合并冲突面，
      // 给出两条实际出路（手动锚点合并 / 先 commit 后 --3way），不再误导「正常 apply 走 --3way」即可解
      warnings.push(`跳过 ${f}：EXCLUDE-MISMATCH（主干已提交推进该文件，已尝试自动三方合并，冲突——手动锚点合并，或先 commit 主仓未提交改动后正常 apply 走 --3way）`);
      excludedCount++;
      continue;
    }
    commands.push(`cp "${join(worktreePath, f).replace(/\\/g, '/')}" "${join(projectRoot, f).replace(/\\/g, '/')}"`);
    cpFileCount++;
  }

  // D-003@v1（task-01，2026-09-14-apply-conflict-hardening）：rescue 是人工落地路径，落地文件
  // 不进 manifest 也不自动暂存——主仓工作区级 git 操作（restore/clean/checkout）可静默冲掉
  // 未暂存落地（§64 事故实际路径）。commands 末尾追加一行「落地后立即 git add 锁定」指引
  // （# 注释形态，整块复制粘贴仍是合法 shell；纯文案，commands/warnings 结构语义与
  // cpFileCount/excludedCount 口径不变；commands 为空 = 无可落地文件，不加指引）。
  if (commands.length > 0) {
    commands.push(`# 全部执行后立即 git add -- <上方 cp 落地的各文件路径> 锁定暂存区（staged 对 git restore / git clean 免疫，防止并行会话的工作区级操作冲掉刚落地的文件；rm 删除的文件无需 add）`);
  }

  return { commands, warnings, cpFileCount, excludedCount };
}

/**
 * 算 rescue 用的统一 dirtyFiles 口径：main 工作区所有未提交文件 = tracked-modified（git diff HEAD）
 * ∪ untracked（git ls-files others），再用 filterDeliverableFiles 过滤（排 .sillyspec/changes/.runtime/quicklog
 * + meta.json，保留 .sillyspec/docs/——对齐 changedFiles 同宇宙，闭合 design Grill 的 .sillyspec/docs/ 残留 gap）。
 * 注意：此口径与 step4.5「是否触发拦截」的判定口径（排除 .claude/docs/CLAUDE.md）不同，二者不混用（design §dirtyFiles 口径统一）。
 * @param {string} projectRoot
 * @returns {string[]} 未提交文件（filterDeliverableFiles 过滤后）
 */
export function computeRescueDirtyFiles(projectRoot) {
  const tracked = (gitQuiet(projectRoot, ['diff', '--name-only', 'HEAD']) || '').split('\n').filter(Boolean);
  const untracked = (gitQuiet(projectRoot, ['ls-files', '--others', '--exclude-standard']) || '').split('\n').filter(Boolean);
  return filterDeliverableFiles([...new Set([...tracked, ...untracked])]);
}

/**
 * 校验变更文件是否都在 design.md 清单内——容差匹配（与 plan-postcheck validateDesignFileCoverage
 * 同语义）：design 清单写 glob（双星通配）或目录前缀（如 src/ 子树）也能覆盖 git diff 出的具体路径，
 * 避免「plan 阶段放过、apply 阶段卡死」逼用户回去补字面文件名。
 *
 * @param {string[]} changedFiles  git diff 出的具体变更路径
 * @param {Set<string>} allowSet   design.md 清单项（可能含 glob / 目录前缀）
 * @returns {string[]} 不被任何清单项覆盖的文件（违规项，apply 将据此 BLOCK）
 */
export function classifyAllowListViolations(changedFiles, allowSet) {
  const allow = [...allowSet];
  return changedFiles.filter(f => !allow.some(ap => pathMatches(f, ap)));
}

/**
 * 确定进 patch 的文件：有清单取「实际变更 ∩ 清单（pathMatches 容差）」，无清单取全部变更。
 *
 * 口径须与 classifyAllowListViolations 一致——否则 design §6 用 glob（如 test_*.py）或多路径
 * 单 cell 覆盖的文件过 manifest 校验（Gate1 用 pathMatches 放行），却因字面 includes 不在
 * changedFiles → 被滤出 patchFiles → patch 不含 → 主工作区静默丢失（坑 apply-glob-manifest）。
 * 以 changedFiles 为基按容差圈定，glob/前缀覆盖的具体文件都能进 patch。
 *
 * @param {string[]} changedFiles  filterDeliverableFiles 已过滤的实际变更路径
 * @param {Set<string>} allowSet   design §6 清单 ∪ task allowed_paths（可含 glob / 目录前缀）
 * @param {boolean} hasAllowList   是否有清单
 * @returns {string[]} 进 patch 的文件
 */
export function resolvePatchFiles(changedFiles, allowSet, hasAllowList) {
  if (!hasAllowList) return changedFiles;
  return changedFiles.filter(f => [...allowSet].some(ap => pathMatches(f, ap)));
}
/**
 * 批量获取多个文件在某个 treeish 中的 blob hash（一次 git ls-tree 替代 N 次 rev-parse）。
 *
 * 语义等价于对每个文件调 `git rev-parse <treeish>:<path>`：
 *   - 文件在 tree 中 → Map<f, hash>（与 rev-parse 返回的同一 blob hash）
 *   - 文件不在 tree 中 → 不在 Map 中（调用方 map.get(f) ?? null 得 null，等同 rev-parse 失败→null）
 * ls-tree 输出 "<mode> <type> <hash>\t<path>"。path 恒为文件路径（来自 git diff/ls-files），
 * 非目录，故不带 -r 也正确——文件在 tree 时 rev-parse treeish:path 与 ls-tree 都给同一 hash，
 * 不在时都不给，等价。（沿用公共 git() 数组形式，不经 shell、不引入引号/空格破法。）
 *
 * @param {string} cwd
 * @param {string} treeish
 * @param {string[]} files
 * @returns {Map<string, string>} path → blob hash（仅含存在于 tree 中的文件）
 */
function getBlobHashMap(cwd, treeish, files) {
  const map = new Map();
  if (files.length === 0) return map; // 空 pathspec 会让 ls-tree 列出整棵树，必须拦截
  for (const batch of chunkPaths(files)) {
    const raw = gitQuiet(cwd, ['ls-tree', treeish, '--', ...batch]);
    if (!raw) continue
    for (const line of raw.split('\n')) {
      if (!line) continue;
      const tabIdx = line.indexOf('\t');
      if (tabIdx === -1) continue;
      const filePath = line.slice(tabIdx + 1);
      const hash = line.slice(0, tabIdx).split(' ')[2]; // "<mode> <type> <hash>"
      if (hash) map.set(filePath, hash);
    }
  }
  return map;
}

/**
 * 按估算 argv 长度切批（2026-09-12 审查批 D-③）：Windows CreateProcess 命令行 32767 字符
 * 上限——数百个长路径（Windows 深路径 160+ 字符 × 200 文件）全量展开时 spawn 直接失败，
 * add/reset/diff 整体炸（hash-object 同病灶在 worktree.js，本文件先行收口）。保守 8000
 * 字符/批，预留 git 参数与编码余量。返回至少一批（空输入返回单空批）。
 */
export function chunkPaths(paths, maxChars = 8000) {
  const batches = [[]]
  let len = 0
  for (const p of paths) {
    const l = String(p).length + 1
    if (batches[batches.length - 1].length > 0 && len + l > maxChars) { batches.push([]); len = 0 }
    batches[batches.length - 1].push(p)
    len += l
  }
  return batches
}

/**
 * no-op 文件检测（FR-02 / D-002@v1，坑② assess-noop-blocked）：判定候选文件中
 * 「worktree 工作区内容 = 主仓 HEAD blob」者。execute 期主仓 HEAD 前进后，worktree 内
 * 自救/重同步成主仓最新内容的文件对 baseline checkpoint diff 非空，apply 回主仓实为
 * no-op，却被 assess 误判「变更文件超出 allowed_paths」BLOCKED——由 applyWorktree
 * step 2 单点 choke point 调用（apply 与 assess checkOnly 复用同函数，自动同口径）。
 *
 * 比对：worktree 工作区 `git hash-object`（默认带 clean filter，与 tree blob 同口径）
 * 按 argv 分批（chunkPaths，worktree.js _changesAlreadyOnMain 同型），批次输出按行序
 * 拼接与候选索引对齐；主仓 HEAD blob 复用 getBlobHashMap（ls-tree）。路径对照键统一
 * quotepath 剥引号（unquoteGitPath）+ 反斜杠归一正斜杠，仅用于比对不回写（changedFiles
 * 路径字面保持现状口径，下游 pathMatches/gates/archive-delta 零改动）。
 *
 * fail-safe（D-002 故障面契约）：hash-object 某批失败 / 行数不齐 / 整段异常 → 该批
 * （或全部）保守不剔，保留 changed——退回现状误报而非误放行。每调用现算不缓存（主仓
 * HEAD 在 assess 与 apply 间可能推进，以各自当下事实为准）。
 *
 * @param {string} projectRoot 主仓根（HEAD blob 读取处）
 * @param {string} worktreePath worktree 根（工作区 hash-object 执行处）
 * @param {string[]} candidates 候选文件（调用方已保证 worktree 工作区存在——删除类天然出局）
 * @returns {string[]} 判定为 no-op 的文件子集（candidates 原字面）；判定不可得时返回 []
 */
function detectNoOpFiles(projectRoot, worktreePath, candidates) {
  try {
    if (!candidates || candidates.length === 0) return [];
    // 主仓 HEAD 树 blob map：路径不在 HEAD 树 → 不在 Map → 主仓无该路径的新文件天然非 no-op
    const mainBlobs = getBlobHashMap(projectRoot, 'HEAD', candidates);
    if (mainBlobs.size === 0) return [];
    const pathKey = (p) => {
      let s = String(p);
      if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) s = unquoteGitPath(s.slice(1, -1));
      return s.replace(/\\/g, '/');
    };
    const mainBlobByKey = new Map();
    for (const [p, h] of mainBlobs) mainBlobByKey.set(pathKey(p), h);
    const present = candidates.filter(f => mainBlobByKey.has(pathKey(f)));
    if (present.length === 0) return [];

    // worktree 工作区 blob：hash-object 按 argv 顺序逐行输出；某批失败（文件被并发删/权限等）
    // → 占位空串填充保批次间索引对齐（空串永不等于 blob hash → 该批各文件保守不剔）
    const wtHashes = [];
    for (const batch of chunkPaths(present)) {
      const out = gitQuiet(worktreePath, ['hash-object', '--', ...batch], { timeout: 30000 });
      const lines = out === null ? null : out.split('\n');
      if (!lines || lines.length !== batch.length) {
        console.warn(`⚠️  no-op 检测：hash-object 批失败/行数不齐，该批 ${batch.length} 个文件保守保留在 changedFiles`);
        for (let i = 0; i < batch.length; i++) wtHashes.push('');
        continue;
      }
      wtHashes.push(...lines);
    }
    const noopFiles = [];
    for (let i = 0; i < present.length; i++) {
      if (wtHashes[i] && wtHashes[i] === mainBlobByKey.get(pathKey(present[i]))) noopFiles.push(present[i]);
    }
    return noopFiles;
  } catch (e) {
    // 意外异常整体保守不剔（fail-safe：宁可误报 BLOCKED，不可误放行剔除）
    console.warn(`⚠️  no-op 文件检测失败（保守保留 changedFiles）：${(e.message || '').split('\n')[0]}`);
    return [];
  }
}

/**
 * apply 的文件清单 = design §6 清单 ∪ plan TaskCard allowed_paths（execute 复盘 c）。
 *
 * design §6 常只列源码、漏测试/产物文件，而 task allowed_paths（plan 阶段产出）已含——apply 若只认
 * design 清单会在测试/产物文件上误拦（assess 用 task allowed_paths 已放行、apply 用 design 清单又拦，
 * 两 gate 口径不一致）。union 后两源并集为准；plan 已过 validateDesignFileCoverage 单向校验（design ⊆
 * plan），union 不会放开 design/plan 之外的任意文件（仍拦完全越界文件）。
 *
 * **跨仓切片（task-05 / D-009 / design §6 A4）**：返回 `Map<repoKey, Set<path>>`，按 task 卡片
 * `repo:` 字段把 allowed_paths 归属到对应 repo；design §6 清单归属 'main'（清单文件相对主仓根）。
 * 单仓 change（task 卡无 repo:）→ 所有 allowed_paths 归 'main' → `{main: Set}` 退化零回归
 * （GOAL-2）。allowed_paths 基准=各 repo 自身根（跨仓 task 卡片 allowed_paths 相对跨仓仓根，design §7.2）。
 *
 * 主流程（applyWorktree A5 主仓 apply）只消费 main 仓的 Set（主仓 worktree diff 只含主仓文件，
 * 跨仓文件不在主仓 worktree 故永不进 diff）；跨仓 task 走 no-op（D-009），其 allowed_paths 仅
 * 作 Map 切片返回，供上游（assess / 跨仓 review 校验）按 repo 取用。
 *
 * **specBase 解析（2026-09-08 用户反馈：平台模式 apply allowlist 读本地空目录整批 BLOCKED）**：
 * 优先级 opts.specBase（调用方传 platformOpts.specRoot）> 平台指针（.sillyspec-platform.json
 * 静默读，不触发 resolvePlatformSpecDir 的守卫 warn）> 本地 projectRoot/.sillyspec。平台模式下
 * changes/ 实体在 specRoot，本地目录常为空——旧硬编码 CHANGES_REL 恒读空 → allow 集恒空 →
 * Gate1 整批误拦（sync.js BUG-01 同族）。
 *
 * **.sillyspec/docs/ 条件白名单 + declaredFace 快照（D-003@v2，2026-09-16-friction5-hardening
 * R3/FR-03）**：坑 apply-docs-sync-blocked（用户 2026-09-16 驾驭小结③）——filterDeliverableFiles
 * 明确保留 `.sillyspec/docs/` 为交付物，而 allow 面（design §6 ∪ allowed_paths）不含 docs 时
 * Gate1 又拦同一文件，「filter 保交付、Gate1 拦交付」两道口径矛盾，approved 文档同步照样 BLOCKED。
 * 修正：聚合完成后仅当 main 仓声明面非空（mainSet.size > 0）才 mainSet.add('.sillyspec/docs/')
 * （尾斜杠写法——pathMatches 目录前缀语义放行整目录，step3.5 getBlobHashMap 对目录条目 inert）。
 * **必须条件加白**（design-grill M5）：无条件加白会把空清单翻转成非空——design 与任务卡全缺的
 * 存量变更从「fail-open（Gate1 跳过、patch 全量）」变成「docs-only 单条目面 → 非 docs 交付全
 * BLOCKED + patch 静默收窄」，故空清单维持空（零行为变化）。加白前快照 declaredFace = 原
 * 声明面（design §6 ∪ allowed_paths，不含白名单条目），以 Map 附挂属性 repoMap.declaredFace
 * 带出（Map 方法全保留，既有调用点零破坏）——Gate1 hasAllowList 判定与 docs 越权审计报备均以
 * declaredFace 为口径（M3：allowed_paths 已声明的 docs 文件不误报越权）。白名单只进 main 仓
 * Set（`.sillyspec/docs/` 是主仓 specRoot 概念），跨仓 Map 切片不受影响。
 *
 * @param {string} projectRoot - 主仓库根
 * @param {string} changeName - 变更名
 * @param {{ specBase?: string }} [opts] specBase 显式传入（平台模式必传 specRoot）
 * @returns {Map<string, Set<string>>} repoKey → 并集清单 Set（无 design 清单且无 task 卡片时为空 Map）；
 *   附挂属性 declaredFace: Set<string>——main 仓加白前原声明面（审计口径，docs 白名单条目不在其中）
 */
export function resolveApplyAllowSet(projectRoot, changeName, opts = {}) {
  const repoMap = new Map();
  const getOrCreate = (key) => {
    if (!repoMap.has(key)) repoMap.set(key, new Set());
    return repoMap.get(key);
  };
  const specBase = opts.specBase || _silentPointerSpecRoot(projectRoot) || join(projectRoot, '.sillyspec');
  // 变更目录读侧归档回退（坑 apply-archived-evidence-recycled，2026-09-10 驾驭小结第二批①）：
  // archive 收尾对「未 apply 的 worktree」有意保留并期待归档后补 apply，但归档同时把变更目录
  // rename 到 changes/archive/<name>/ ——旧读侧只认活跃路径，归档后补 apply 时 design/tasks
  // 全部失联，allow 集恒空 → Gate1 整批误拦「不在清单」。活跃目录缺 design.md 而（且）归档
  // 目录在 → 回退读归档版（取证自愈，不改归档回收策略）。
  const changeDir = resolveActiveOrArchiveChangeDir(specBase, changeName);
  // design §6 清单归属 main（清单路径相对主仓根；跨仓 task 的 allowed_paths 由 task 卡 repo 切片）
  const mainSet = getOrCreate('main');
  parseFileChangeList(
    join(changeDir, 'design.md'),
    { keepSillyspecDocs: true }
  ).forEach(p => mainSet.add(p));
  const tasksDir = join(changeDir, 'tasks');
  if (existsSync(tasksDir)) {
    for (const tf of readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))) {
      const content = readFileSync(join(tasksDir, tf), 'utf8');
      // task 卡 repo: 字段切片（缺省='main'，design §7.2）；跨仓 task 的 allowed_paths 相对跨仓仓根。
      const repoKey = parseRepo(content) || 'main';
      const repoSet = getOrCreate(repoKey);
      for (const p of parseAllowedPaths(content)) repoSet.add(p);
    }
  }

  // D-003@v2：.sillyspec/docs/ 条件加白——仅 main 仓声明面非空才加（空清单维持 fail-open，
  // 见函数头 jsdoc）。加白前快照 declaredFace（原声明面）供 Gate1 审计口径用（Map 附挂带出）。
  const declaredFace = new Set(mainSet);
  if (mainSet.size > 0) mainSet.add('.sillyspec/docs/');
  repoMap.declaredFace = declaredFace;
  return repoMap;
}

/**
 * 变更文档目录读侧解析：活跃 changes/<name> 优先；活跃目录缺 design.md 而归档
 * changes/archive/<name>/design.md 存在 → 返回归档目录（apply 校验在「归档后补 apply」
 * 场景仍能取到 design/tasks 取证，坑 apply-archived-evidence-recycled）。两处皆缺返回
 * 活跃路径原样（调用方 existsSync 自行降级，行为与旧版一致）。行为经 resolveApplyAllowSet
 * 直测（apply-archive-docs-fallback.test.mjs）覆盖。
 * @param {string} specBase
 * @param {string} changeName
 * @returns {string} 变更目录路径（活跃或归档）
 */
function resolveActiveOrArchiveChangeDir(specBase, changeName) {
  const active = join(specBase, 'changes', changeName);
  if (existsSync(join(active, 'design.md'))) return active;
  const archived = join(specBase, 'changes', 'archive', changeName);
  if (existsSync(join(archived, 'design.md'))) return archived;
  return active;
}

// 平台指针静默读（worktree-apply 内部用）：只读 <projectRoot>/.sillyspec-platform.json 的
// specRoot 字段，不做存在性/自指/temp 守卫、不打 warn——allowlist 只需一个「读得到就用」的
// 基准目录，坏指针/缺字段落回本地（与 sync-noise.js bindSyncNoiseFromCwd 同款零副作用风格）。
function _silentPointerSpecRoot(projectRoot) {
  try {
    const p = join(projectRoot, '.sillyspec-platform.json');
    if (!existsSync(p)) return null;
    const s = JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
    return s && typeof s.specRoot === 'string' && s.specRoot ? s.specRoot : null;
  } catch { return null; }
}

/**
 * apply 成功尾声写 apply-manifest.json（task-01 / FR-02 / D-001@v1 后半，
 * 2026-09-14-apply-conflict-hardening）。
 *
 * 目的：apply 后交付文件在主仓被并行会话的工作区级 git 操作冲掉（新文件删除/修改回退）时
 * 靠指纹可检测（doctor 漂移检查项消费，Wave 3）。CLI 全权写（agent 勿手改，verify-facts
 * 同款契约）；rescue 人工落地文件不进 manifest（design 非目标边界）。
 *
 * 哈希口径（design 接口定义定案，AGENTS.md 规则 13 Windows 兼容）：**staged blob 内容**
 * （git show :<path>，autocrlf 归一后的 LF 规范态）——写侧在 git add / apply --3way（隐含
 * --index）之后取值，与 doctor 的 staged 态比对天然同基。文件未进暂存（如 merge 写回批末
 * add 失败的 fail-open 面）→ 回退 readFile 后 CRLF→LF 归一计算（latin1 往返保字节），条目
 * 加 approx:true 标记；staged 与磁盘皆无（apply 删除的文件——无内容可指纹）→ 不进 manifest。
 *
 * 落点：<changeDir>/apply-manifest.json（resolveActiveOrArchiveChangeDir 归档感知——与
 * resolveApplyAllowSet 同源，归档后补 apply 的重放写在归档目录）。已存在则覆盖（重放 apply
 * 以最新为准）。manifest 落 .sillyspec/changes/ 面 → filterDeliverableFiles 排除，不构成
 * apply 交付物、不进自身 files。
 *
 * 本函数自身不 catch 写失败（交调用方 fail-open warning）；files 为空时跳过不写（无落盘面
 * 的成功出口不产 manifest，doctor 按存在性跳过）。
 *
 * @param {{ projectRoot: string, specBase?: string, changeName: string, baseHash?: string, files: string[] }} args
 *   specBase 缺省时与 resolveApplyAllowSet 同链回退（指针 specRoot > 本地 .sillyspec）；
 *   baseHash 记 apply 锚点（deliverableBase 语义：baselineCommit || baseHash）
 * @returns {{ written: boolean, file?: string, files: Array<{path:string, sha256:string, approx?:true}>, skipped?: string }}
 */
function writeApplyManifest({ projectRoot, specBase, changeName, baseHash, files, branch = null, deletedFiles = null, deliveryRoundId = undefined, repo = null }) {
  const face = [...new Set((Array.isArray(files) ? files : []).filter(Boolean))];
  const deletedFace = [...new Set((Array.isArray(deletedFiles) ? deletedFiles : []).filter(Boolean))];
  // T2 2026-12-16-sillyspec-worktree-target-branch（D-005@v1 / 父包 D-034@v1③）：删除面 deleted[] 是证据
  // 边界的一半——纯删除交付（face 空、deletedFace 非空）也必须写 manifest，不能按 empty-files 跳过。
  if (face.length === 0 && deletedFace.length === 0) return { written: false, files: [], skipped: 'empty-files' };
  const base = specBase || _silentPointerSpecRoot(projectRoot) || join(projectRoot, '.sillyspec');
  const changeDir = resolveActiveOrArchiveChangeDir(base, changeName);
  // deliveryRoundId：调用方显式传入优先；否则读子包 master-ownership.json（非受管/缺失 → null，向后兼容）
  let roundId = deliveryRoundId === undefined ? null : deliveryRoundId;
  if (deliveryRoundId === undefined) {
    try {
      const own = JSON.parse(readFileSync(join(changeDir, 'master-ownership.json'), 'utf8'));
      roundId = own && typeof own.deliveryRoundId === 'string' && own.deliveryRoundId ? own.deliveryRoundId : null;
    } catch { /* 非受管/不可读 → null */ }
  }
  const entries = [];
  // staged 指纹批量（2026-11-30-apply-batch-git FR-02）：单次 cat-file --batch 替代逐文件
  // `git show :<f>`（git-helper 既有 batchStageBlobSha256，与 staged blob 同基）；查表 miss
  // （不在 index：删除/未 add）→ readFile CRLF 归一 approx 回退（原语义逐条不变）。
  const stagedSha = batchStageBlobSha256(projectRoot, face);
  for (const f of face) {
    let sha256 = stagedSha.get(f) ?? null;
    let approx = false;
    if (sha256 == null) {
      try {
        const raw = readFileSync(join(projectRoot, f));
        // CRLF→LF 归一（latin1 往返保字节，防 utf8 解码破坏二进制内容）
        const norm = Buffer.from(raw.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
        sha256 = createHash('sha256').update(norm).digest('hex');
        approx = true;
      } catch { continue; } // staged 与磁盘皆无（apply 删除面）→ 无内容可指纹，不进 manifest
    }
    entries.push(approx ? { path: f, sha256, approx: true } : { path: f, sha256 });
  }
  // FR-03（2026-12-04-cli-defect-fixes）：记 branch/branchTip 作「已 apply 点」持久锚——分支被
  // cleanup 删除后，二次 apply / 归档未交付面检查据此判定「已 apply」，不再回退 baseline 把主仓
  // 并行提交算进交付面（假阳性）。旧 manifest 无这两字段读取端按缺省兼容。
  const branchName = branch || `sillyspec/${changeName}`;
  const branchTip = gitQuiet(projectRoot, ['rev-parse', '--verify', '--quiet', branchName]) || null;
  const manifest = {
    schemaVersion: 1,
    change: changeName,
    appliedAt: new Date().toISOString(),
    baseHash: baseHash || null,
    branch: branchName,
    branchTip,
    files: entries,
    // T2 D-005@v1 / D-034@v1③ 长期证据字段（向后兼容：旧读侧缺字段按旧行为）
    deliveryRoundId: roundId,
    deleted: deletedFace,
    ...(repo ? { repo } : {}),
  };
  mkdirSync(changeDir, { recursive: true });
  const manifestPath = join(changeDir, 'apply-manifest.json');
  writeAtomicSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  return { written: true, file: manifestPath, files: entries, deleted: deletedFace, deliveryRoundId: roundId };
}

// T2 task-03（G7）：worktree-target-apply.js 单向 import 本 helper（applyWorktree 命中 targetBranch 时在函数内
// 动态 import 委托，无模块级环）。
export { writeApplyManifest }

/** specBase 解析链与 writeApplyManifest 同源（指针 specRoot > 本地 .sillyspec）。 */
function resolveManifestSpecBase(projectRoot, specBase) {
  return specBase || _silentPointerSpecRoot(projectRoot) || join(projectRoot, '.sillyspec');
}

/**
 * 读本变更的 apply-manifest.json（active 或归档目录）。
 * @returns {object|null} 缺失/解析失败 → null
 */
function readApplyManifest({ projectRoot, changeName, specBase }) {
  try {
    const base = resolveManifestSpecBase(projectRoot, specBase);
    const changeDir = resolveActiveOrArchiveChangeDir(base, changeName);
    const p = join(changeDir, 'apply-manifest.json');
    if (!existsSync(p)) return null;
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch { return null; }
}

/**
 * 判定 worktree 是否「已 apply」（FR-03 / 2026-12-04-cli-defect-fixes）：
 *  - apply-manifest.json 存在，且
 *  - 分支不存在（apply 成功后的 cleanup 删分支），或 manifest.branchTip == 当前分支 tip
 * 命中 → { alreadyApplied:true, reason, appliedAt, files, branchTip }；否则 null（走原路径）。
 * manifest 缺失（无 apply 历史 / 旧变更）→ null，零行为变化；据此把误判面限制在「确实 apply 过」。
 */
function detectAlreadyApplied({ projectRoot, changeName, meta, specBase }) {
  const m = readApplyManifest({ projectRoot, changeName, specBase });
  if (!m) return null;
  const branch = (meta && meta.branch) || m.branch || `sillyspec/${changeName}`;
  const tip = gitQuiet(projectRoot, ['rev-parse', '--verify', '--quiet', branch]);
  const files = (Array.isArray(m.files) ? m.files : [])
    .map(e => (e && typeof e === 'object' ? e.path : e))
    .filter(Boolean);
  const appliedAt = m.appliedAt || null;
  if (tip == null) {
    return { alreadyApplied: true, reason: 'branch-deleted', appliedAt, files, branchTip: m.branchTip || null };
  }
  if (m.branchTip && String(tip).trim() === String(m.branchTip).trim()) {
    return { alreadyApplied: true, reason: 'tip-equal', appliedAt, files, branchTip: m.branchTip };
  }
  return null;
}

// ── db/*.sql 声明门：随 verify 阶段退役（2026-11-26-verify-stage-retire / D-001 C3——
//    db 声明与 handover 门属 verify 收尾语义面，数据源 verify-result.md/verify-facts.json
//    已停写）。本函数保留为退役空实现：调用点（apply 尾声 / archive 前置）零改动，恒放行。
//    历史实现见 git 历史（2026-09-17-pass-cap-semantics task-04）。
export function checkDbScriptDeclarationGate({ projectRoot, specBase, changeName, files }) {
  // 退役空实现（随 verify 阶段删除，D-001 C3）：不再读 verify-result.md/verify-facts.json，恒放行。
  return { ok: true }
}
/**
 * 坑 mixed-baseline-drift-hint（ql-20260915-004）：apply 尾声混合基线 advisory。
 *
 * 主仓自本变更基点（baseHash）后的已提交推进若触及本变更相关文件（含 .test./.spec. 变体），
 * worktree 快照内验证过的测试断言可能基于旧内容——apply 落地的是混合基线，提示 agent 合并态
 * 复跑相关测试（非阻断，result.committedDrift 留痕）。head 缺省 HEAD：patch 路径自身交付
 * staged 未提交，baseHash..HEAD 即纯他者推进面；merge 路径传 preMergeHead（merge 提交后
 * HEAD 含自身交付，不剔会把「自己合自己」误报成他者推进）。fail-soft：异常零影响 apply。
 */
function annotateCommittedDrift(result, { projectRoot, baseHash, files, head }) {
  try {
    if (!baseHash || !files || files.length === 0) return;
    const drift = detectCommittedDrift({ projectRoot, baseHash, touchedFiles: files, head });
    if (drift && drift.drift) {
      result.committedDrift = drift;
      console.warn(formatCommittedDriftWarning(drift));
    }
  } catch { /* fail-soft：drift 检测异常不影响 apply 结果 */ }
}

/**
 * guard 相交预检（task-02 / FR-03 / D-002@v1，内部函数）。
 *
 * 活跃 quick 会话 guard.allowedFiles 与本次 apply 实际落盘集求交集——非空说明本变更文件正被
 * 并行 quick 会话声明在途改动，此刻 apply 会互冲（2026-09-14 实证事故：apply 交付文件被并行
 * 会话工作区 git 操作冲掉）。交集口径：字符串等值（guard.allowedFiles 与 changedFiles 同为
 * 仓库根相对路径）。无活跃会话/无声明/交集空 → blocked=false（零行为变化）。
 *
 * @param {{ activeGuards: Map<string, string[]>, applyFiles: string[], selfChange?: string }} p
 *   - activeGuards：collectActiveQuickGuardFiles 产物（已按 excludeChange 排除自身）
 *   - applyFiles：changedFiles∪newPatchFiles（result 实际字段口径）
 *   - selfChange：防御性再排除（sessionId == 本次 changeName 不拦自身）
 * @returns {{ overlaps: Array<{sessionId: string, file: string}>, blocked: boolean }}
 */
function checkGuardOverlap({ activeGuards, applyFiles, selfChange }) {
  const overlaps = [];
  const fileSet = new Set((applyFiles || []).filter(Boolean));
  if (!activeGuards || fileSet.size === 0) return { overlaps, blocked: false };
  for (const [sessionId, allowedFiles] of activeGuards) {
    if (selfChange && sessionId === selfChange) continue;
    for (const f of (allowedFiles || [])) {
      if (fileSet.has(f)) overlaps.push({ sessionId, file: f });
    }
  }
  return { overlaps, blocked: overlaps.length > 0 };
}

/**
 * 收集最新 execute run 各 task review.json 的 changedFiles 声明 → Map<repoKey, string[]>。
 *
 * 坑 apply-undeclared-deviation-block（2026-08-24 用户反馈四期③）：执行期有据越界文件
 * （facade 转发/名单测试）不在 design §6 也不在 allowed_paths，Gate1 拦 apply 只能回改
 * design.md。review.json changedFiles 是 reviewer 对实际改动的声明（Task Review Gate 的
 * verifyReviewGitEvidence 已交叉校验其与真实 git diff 相交）。D-003@v1 收紧（2026-09-14
 * change-ownership-guards task-03）：声明只与 allow 面相交（pathMatches 容差）才计入，
 * 不相交的外来声明剔除出放行面、进 violations 报告行——本函数仍是声明收集口（口径不变），
 * 相交过滤在主仓 3b/跨仓清单校验两消费点执行。口径与 complete-handlers 的
 * collectExecuteChangedFiles 一致：change 戳归属 run、.sillyspec//meta.json 过滤、
 * review.repo 切片（跨仓声明不进 main 集）。读不到 run/review → 空 Map（fail-closed 回退旧行为）。
 *
 * runtimeRoot 解析（2026-09-08 平台模式修复，与 resolveApplyAllowSet 的 specBase 同族）：
 * 优先级 opts.runtimeRoot（调用方传 resolveRuntimeRoot(platformOpts, specBase) 产物）>
 * 指针 specRoot/.runtime（静默读）> 本地 projectRoot/.sillyspec/.runtime。平台模式
 * execute-runs 在平台 runtime root，旧硬编码本地恒空 → 第三源恒缺失。
 *
 * @param {string} projectRoot - 主仓库根
 * @param {string} changeName - 变更名
 * @param {{ runtimeRoot?: string }} [opts]
 * @returns {Map<string, string[]>}
 */
export function collectReviewDeclaredFiles(projectRoot, changeName, opts = {}) {
  const byRepo = new Map();
  try {
    const ptrSpec = _silentPointerSpecRoot(projectRoot);
    const runtimeRoot = opts.runtimeRoot
      || (ptrSpec ? join(ptrSpec, '.runtime') : null)
      || join(projectRoot, '.sillyspec', '.runtime');
    const runId = resolveLatestExecuteRunIdWithTasks({ runtimeRoot, changeName });
    if (!runId) return byRepo;
    // 归属戳门控（2026-10-05-review-declared-unstamped-gate）：resolver 无戳命中时回退拿
    // mtime 最新的无主 run——从未跑过 execute 的变更会误挂无关历史 run 的 review 声明
    // （实证：14 个 8 月无戳 run 文件误报「review 声明了越权文件」）。review changedFiles 是
    // reviewer 对该 run 实际改动的经验证陈述，信任不跨 run 迁移——无戳即无法证明归属本变更，
    // 声明面空集（fail-closed：少一份放松面；本变更 run 真丢戳时 apply 收紧报 violations，
    // 补 design 清单/allowed_paths 即过）。resolver 本体不动——无主回退服务 task-done 等
    // marker 漂移恢复场景。
    if (readExecuteRunChangeStamp(runtimeRoot, runId) !== changeName) return byRepo;
    const runTasksDir = join(runtimeRoot, 'execute-runs', runId, 'tasks');
    if (!existsSync(runTasksDir)) return byRepo;
    for (const taskId of readdirSync(runTasksDir)) {
      const r = readReview(join(runTasksDir, taskId, 'review.json'));
      if (!r.ok || !r.review || !Array.isArray(r.review.changedFiles)) continue;
      const repoKey = normalizeRepoKey(r.review.repo);
      const list = byRepo.get(repoKey) || [];
      for (const f of r.review.changedFiles) {
        // 交付物过滤（与 collectExecuteChangedFiles 同口径）：.sillyspec/ 运行时产物/meta.json 不进 allow
        if (typeof f !== 'string' || f.trim() === '') continue;
        if (f.startsWith('.sillyspec/') || f === 'meta.json') continue;
        list.push(f);
      }
      byRepo.set(repoKey, list);
    }
  } catch { /* 读不到 run/review → 空 Map（fail-closed 回退旧行为） */ }
  return byRepo;
}

/**
 * 跨仓 task apply = no-op 校验（task-05 / D-009 / design §6 A3 G1）。
 *
 * 跨仓 task 的 commit 已由子代理直接落跨仓仓主干（NG-3），apply 阶段无 patch 可打（跨仓仓无
 * worktree/meta/分支——A5 patch 路径不可复用）。本函数对每个跨仓 repo 的 task review.head
 * 校验是否为该跨仓仓真实 commit（约束①+② 保险，R-05：子代理漏 commit / head 伪造 → 这里拦）。
 *
 * 不调 wm.cleanup（跨仓仓无主仓 worktree 可清——wm.cleanup 只作用主仓 worktree，跨仓仓主干工作区
 * 永不进主仓 worktree 生命周期，无需也无法 cleanup）。这是 D-009 no-op 的关键：跨仓 commit 已落主干，
 * apply 只校验不复用 patch、不 cleanup。
 *
 * review.json 物理在主仓 execute-runs（D-003），含 repo + head 字段（design §7.4）。本函数读主仓
 * execute-runs 取最新 runId 的 reviews，按 review.repo 切片到对应跨仓 entry 校验 head。
 *
 * 无 review.json（execute 未走完 / 单 task --done 中途）→ 记 warning 不阻断（apply 可在 review 落盘前
 * 被调用，如 worktree apply --check-only 预检；真阻断由 Task Review Gate 负责，这里不重复）。
 *
 * @param {object} ctx - MultiRepoContext（design §7.1）
 * @param {string} projectRoot - 主仓根（读 .sillyspec/.runtime/execute-runs）
 * @param {string} changeName
 * @returns {{ errors: string[], warnings: string[], validated: Array<{repo:string, task:string, head:string}> }}
 */
function validateCrossRepoNoOp(ctx, projectRoot, changeName) {
  const errors = [];
  const warnings = [];
  const validated = [];
  if (!ctx || typeof ctx.hasCrossRepo !== 'function' || !ctx.hasCrossRepo()) {
    return { errors, warnings, validated }; // 单仓退化：无跨仓，no-op 无事可做（零回归）
  }
  // review.json 物理在主仓 .runtime/execute-runs（D-003）。runtimeRoot = <projectRoot>/.sillyspec/.runtime
  const runtimeRoot = join(projectRoot, '.sillyspec', '.runtime');
  const runId = resolveLatestExecuteRunId({ runtimeRoot, changeName });
  if (!runId) {
    // 无 execute run → 无 review 可校验。不阻断（Task Review Gate 负责拦截 review 缺失），
    // 仅 warn 提示跨仓 head 校验被跳过（约束①保险在此场景未触发，但功能不崩）。
    warnings.push(`跨仓 task no-op 校验跳过：未找到 execute runId（${runtimeRoot}），无法读取跨仓 review.head。跨仓 commit 校验交由 Task Review Gate 负责。`);
    return { errors, warnings, validated };
  }
  const tasksDir = join(runtimeRoot, 'execute-runs', runId, 'tasks');
  if (!existsSync(tasksDir)) {
    warnings.push(`跨仓 task no-op 校验跳过：execute run ${runId} 无 tasks/ 目录。`);
    return { errors, warnings, validated };
  }
  // 遍历 ctx.repos，只对跨仓 entry（isMain=false）校验。每 entry 读所有 review.json 取 repo 匹配的 head。
  for (const [repoKey, entry] of ctx.repos) {
    if (entry.isMain) continue; // 主仓走 A5，不在此 no-op
    // 扫 tasks/ 下 review.json，取 repo === repoKey 的 head 校验
    let taskEntries = [];
    try { taskEntries = readdirSync(tasksDir).filter(f => /^task-\d+$/.test(f)); } catch { taskEntries = []; }
    for (const taskId of taskEntries) {
      const reviewPath = join(tasksDir, taskId, 'review.json');
      if (!existsSync(reviewPath)) continue;
      const r = readReview(reviewPath);
      // readReview 走 validateReviewSchema（task-03 扩展 repo 字段后兼容）；review 不完整则跳过（不在此拦）
      if (!r.ok || !r.review) continue;
      const reviewRepo = r.review.repo || 'main'; // schemaVersion=1 无 repo 视 main（design §9 兼容）
      if (reviewRepo !== repoKey) continue;
      const head = r.review.head;
      if (!head) continue; // schema 校验已挡缺 head，防御性跳过
      // 校验 head 是该跨仓仓真实 commit：git cat-file -e HEAD~0 / rev-parse 校验存在
      // 用 cat-file -e <head> 校验 commit 存在（rev-parse 对缩写/不存在都非零退出）
      const exists = gitQuiet(entry.gitDir, ['cat-file', '-e', head]);
      if (exists === null) {
        errors.push(
          `跨仓 task no-op 校验失败：task ${taskId}（repo: ${repoKey}）的 review.head ${head} ` +
          `不是跨仓仓 ${entry.gitDir} 的真实 commit（git cat-file -e 失败）。` +
          `跨仓 task 的 commit 必须由子代理直接落跨仓仓主干（D-009），apply 为 no-op 不复用 patch，` +
          `故 head 真实性是跨仓改动落地的唯一保险（约束①+②，R-05）。请检查子代理是否漏 commit 或 head 锡点漂移。`
        );
      } else {
        validated.push({ repo: repoKey, task: taskId, head });
      }
    }
  }
  return { errors, warnings, validated };
}

/**
 * apply worktree 变更到主工作区
 *
 * **跨仓 task no-op（task-05 / D-009 / design §6 A3/A5）**：当传 ctx 且 ctx.hasCrossRepo() 时，
 * 跨仓 task 的 commit 已由子代理直接落跨仓仓主干（NG-3 跨仓不经主仓 worktree），apply 阶段对跨仓
 * task = no-op（无 patch 可打，跨仓仓无 worktree/meta/分支——A5 patch 路径不可复用）。只校验跨仓
 * task review.head 是跨仓仓真实 commit（约束①+② 保险，R-05）+ 不调 wm.cleanup（跨仓仓无主仓 worktree
 * 可清，wm.cleanup 只作用于主仓 worktree）。主仓 task 走原 A5 完整 apply 不动（GOAL-2 单仓零回归）。
 *
 * @param {string} changeName - 变更名
 * @param {{ cwd?: string, checkOnly?: boolean, merge?: boolean, ctx?: object, force?: boolean, autoApply?: boolean }} opts
 *   - ctx：可选 MultiRepoContext（design §7.1）。缺省=单仓退化（仅主仓 apply，零行为变化，GOAL-2）。
 *     提供 ctx 且含跨仓 entry 时，触发跨仓 no-op 校验（校验 review.head 真实 + 不 cleanup 跨仓）。
 *   - force（task-02 / FR-03）：guard 相交预检命中时显式放行并留痕 result.overlapForced（仅人工 CLI --force）。
 *   - autoApply（task-02 / FR-03）：assess 自动入口置 true——相交命中软跳过（result.overlapSkipped + warning，
 *     不抛错不落盘）；自动路径永不 force。
 * @returns {{
 *   ok: boolean,
 *   changedFiles: string[],
 *   extraFiles: string[],
 *   hashMismatchFiles: string[],
 *   patchPath: string|null,
 *   errors: string[],
 *   crossRepoValidated?: Array<{ repo: string, head: string }>
 * }}
 */
/**
 * 主仓级互斥锁（坑 main-apply-no-mutex → 泛化 main-repo-no-mutex，2026-08-23 二批实证：
 * 除 apply 外，cleanup（worktree 注册表/分支删除）、archive 收尾（目录 rename + 共享 index
 * 的 git add + marker 删除）同样直接改主仓共享状态且零互斥——两会话并发操作互踩。泛化为
 * withMainRepoLock：同一把主仓锁保护所有「写主仓的破坏性短操作」（apply / cleanup / archive
 * 收尾）；verify 的长时间测试执行**不**上锁（读树为主，靠对账归属过滤与归因提示治误伤）。
 *
 * 锁粒度 = 主仓级（竞争资源是 main 工作区/.git 状态，非 change）：O_EXCL 文件锁复用
 * quicklog 的 withFileLock（stale 偷锁 + rename 防 TOCTOU），锁内容写
 * {pid, changeName, purpose, startedAt} 供超时报错展示持有者。staleMs 10min（大 diff/deps
 * 可慢）；抢锁等待 60s 仍失败 → fail-closed 报错退出：写主仓操作并发互踩不可自动恢复，
 * 宁可明确失败让人重试，不硬闯。只读路径（--check-only/status）不加锁。
 */
export async function withMainRepoLock(projectRoot, changeName, purpose, fn, opts = {}) {
  const { withFileLock } = await import('./quicklog.js');
  const lockPath = join(projectRoot, '.sillyspec', '.runtime', 'main-repo.lock');
  const holder = JSON.stringify({ pid: process.pid, changeName, purpose: purpose || 'unknown', startedAt: new Date().toISOString() });
  const { staleMs = 10 * 60 * 1000, retryMs = 200 } = opts;
  // 等待时长可被 env 覆盖（测试与紧急调参用；opts.timeoutMs 显式传入仍最高优先）
  const envTimeout = parseInt(process.env.SILLYSPEC_MAIN_REPO_LOCK_TIMEOUT_MS || '', 10);
  const defaultTimeout = Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : 60 * 1000;
  const { timeoutMs = defaultTimeout } = opts;
  // 进程退出兜底清锁：临界区内 process.exit（如 archiveChangeDirectory 的 guard exit(1)）不会走
  // withFileLock 的 finally——不挂此钩子锁会残留挡他者直到 staleMs（10min）被偷。正常路径
  // finally 先释放并注销钩子，钩子只在进程真正退出时执行，无双删竞态。
  const onExit = () => { try { unlinkSync(lockPath) } catch {} };
  process.on('exit', onExit);
  try {
    return await withFileLock(lockPath, fn, {
      content: holder,
      staleMs,
      timeoutMs,
      retryMs,
    });
  } catch (e) {
    if (/文件锁超时/.test(String(e.message))) {
      let holderInfo = '';
      try {
        const raw = readFileSync(lockPath, 'utf8');
        try {
          const h = JSON.parse(raw);
          holderInfo = `（持有者: pid=${h.pid}, change=${h.changeName}, 操作=${h.purpose}, 始于 ${h.startedAt}）`;
        } catch { holderInfo = `（持有者标识: ${raw.slice(0, 120)}）`; }
      } catch { /* 锁文件已被释放（竞态窗口）→ 无持有者信息 */ }
      throw new Error(
        `主仓互斥锁被占用${holderInfo}：另一会话正在对主仓执行写操作（apply/cleanup/归档会写主仓工作区与 git 状态，并发互踩会互相清文件）。` +
        `等它完成后重试即可；若确认持有进程已崩溃退出，删除锁文件后重试：${lockPath}`
      );
    }
    throw e;
  } finally {
    process.removeListener('exit', onExit);
  }
}

/**
 * 跨仓主副本直写检测（FR-06，D-003@v1——坑 cross-wt-toolchain-split 2026-10-10 用户实证：
 * agent 绕开 worktree 回主副本直写 master，5 个 fire commit 落主干、空 worktree 被静默清理，
 * 全程零提示）。
 *
 * 判定：主副本 base 锚（meta.baselineCommit||baseHash，与 worktree 交付 diff 同锚）之后有
 * commit 推进，且推进触及的文件与本变更该仓声明文件面（resolveApplyAllowSet 切片）以
 * pathMatches 容差相交 → 返回 { commits, files }（交集文件，声明面命中口径与清单校验一致）。
 * 纯检测不写盘：advisory，调用方（applyCrossRepoWorktrees）负责出 warning。
 *
 * fail-open（FR-07）：git 不可达 / baseHash 缺失 / allowSet 空 / 任何异常 → null（调用方静默
 * 跳过——并行会话无关推进是合法态，误报成本高于漏报面已由 D-003 故障面接受）。
 *
 * @param {string} crossRoot 跨仓主副本仓根
 * @param {string} baseHash base 锚（worktree meta 的 baselineCommit||baseHash）
 * @param {Set<string>} allowSet 该仓声明文件面（相对跨仓仓根；空 = 声明面缺失不检测）
 * @returns {{ commits: number, files: string[] }|null} null = 无推进/无交集/检测不可得
 */
export function detectCrossMainCopyBypass(crossRoot, baseHash, allowSet) {
  try {
    if (!crossRoot || !baseHash || !(allowSet instanceof Set) || allowSet.size === 0) return null;
    const countRaw = gitQuiet(crossRoot, ['rev-list', '--count', `${baseHash}..HEAD`]);
    if (countRaw === null) return null; // git 失败（非仓/锚悬空）→ fail-open
    const commits = Number(String(countRaw).trim());
    if (!Number.isFinite(commits) || commits <= 0) return null; // 无推进 → 合法态
    const raw = gitQuiet(crossRoot, ['diff', '--name-only', baseHash, 'HEAD']);
    if (raw === null) return null;
    const touched = raw.split('\n').map(s => s.trim()).filter(Boolean);
    if (touched.length === 0) return null;
    const files = touched.filter(f => [...allowSet].some(ap => pathMatches(f, ap)));
    if (files.length === 0) return null; // 推进但与声明面无交集 → 并行会话，不告警
    return { commits, files };
  } catch {
    return null;
  }
}

/**
 * 跨仓 worktree 真实 apply（坑 cross-repo-no-worktree-isolation，2026-08-27）。
 *
 * 对有 worktree meta 的跨仓仓（worktree-cross.js 创建）执行与主仓 A5 同构的 patch 回落：
 *   deliverables（diff baselineCommit||baseHash + untracked，filterDeliverableFiles 排除基础设施）
 *   → 清单校验（resolveApplyAllowSet 按 repo 切片 + review 声明相交过滤，D-003：不相交剔除）
 *   → 跨仓主工作副本 dirty 重叠拦截
 *   → patch（tracked diff + untracked add/diff --cached/reset，Buffer 防二进制损坏）
 *   → git apply --3way 回跨仓主工作副本；成功后 cleanup 该跨仓 worktree（分支保留作锚）。
 *
 * 与主仓 apply 的顺序契约：本函数在主仓 patch 动作**之前**调用——任一跨仓失败即整体报错返回，
 * 主仓工作区不动（不留半套状态）。legacy 直写模式的跨仓仓无 meta，不走本函数（原 no-op 校验）。
 *
 * @param {string} changeName
 * @param {string} projectRoot 主仓根
 * @param {object} ctx MultiRepoContext
 * @param {{ checkOnly?: boolean }} opts
 * @returns {{ repos: string[], applied: Array<{repoKey, changedFiles}>, errors: string[], warnings: string[], crossCleanups: string[] }}
 */
function applyCrossRepoWorktrees(changeName, projectRoot, ctx, { checkOnly = false } = {}) {
  const specBase = (ctx.platformOpts && ctx.platformOpts.specRoot) || join(projectRoot, '.sillyspec');
  const out = { repos: [], applied: [], errors: [], warnings: [], crossCleanups: [] };
  for (const [repoKey, entry] of ctx.repos) {
    if (entry.isMain) continue;
    const cm = getCrossWorktreeMeta(specBase, changeName, repoKey);
    if (!cm || !cm.isCross || !cm.worktreePath || !existsSync(cm.worktreePath)) continue;
    out.repos.push(repoKey);
    const crossRoot = cm.crossRepoRoot || entry.projectRoot;
    const deliverableBase = cm.baselineCommit || cm.baseHash;

    // 交付集合（与主仓 step2 同口径：--name-status 捕 rename/delete + untracked，过滤基础设施文件）
    let changedFiles = [];
    const deletedFiles = [];
    try {
      const statusRaw = git(cm.worktreePath, ['diff', '--name-status', deliverableBase]);
      const statusFiles = new Set();
      if (statusRaw) {
        for (const line of statusRaw.split('\n').filter(Boolean)) {
          const parts = line.split('\t');
          if (parts.length >= 2) statusFiles.add(parts[parts.length - 1]);
          if (parts.length >= 3) statusFiles.add(parts[parts.length - 2]);
          if (parts[0].startsWith('D')) deletedFiles.push(parts[parts.length - 1]);
        }
      }
      const untrackedRaw = gitQuiet(cm.worktreePath, ['ls-files', '--others', '--exclude-standard']) || '';
      const allFiles = [...new Set([...statusFiles, ...untrackedRaw.split('\n').filter(Boolean)])];
      changedFiles = filterDeliverableFiles(allFiles);
      // 硬排可见性（scope-audit-cross-repo-blindness 改进点 1）：被滤除的平台设施文件列
      // warning 不静默——apply 不回放它们；若某文件确为交付物（极少），人工落主仓。
      const dropped = allFiles.filter(f => !changedFiles.includes(f) && classifyToolScaffold(f) === 'platform');
      if (dropped.length > 0) {
        out.warnings.push(`跨仓 ${repoKey}：${dropped.length} 个工具/平台设施文件未纳入 apply（${dropped.slice(0, 5).join(', ')}${dropped.length > 5 ? ' 等' : ''}）——非交付物不回放，确需交付请人工处理`);
      }
    } catch (e) {
      out.errors.push(`跨仓 ${repoKey}：获取变更文件列表失败（${cm.worktreePath}）: ${e.message}`);
      continue;
    }

    // 声明面解析（提前到空清理分支前——直写检测需要 allowSet 覆盖「空 worktree 被静默清理」
    // 的 D-007 签名场景；清单校验段复用同一份，零行为差）。
    // specBase 显式传（平台模式 changes/ 在 specRoot；本地模式与旧硬编码同值零回归）。
    // review 声明收紧（D-003@v1，2026-09-14-change-ownership-guards task-03）：声明文件须与
    // allow 面（design 清单 ∪ 各 task target_files/allowed_paths ∪ linked-change 声明 =
    // resolveApplyAllowSet 现有并集）相交（pathMatches 容差）才计入；不相交的外来声明剔除出
    // 放行面、进 violations 报告行（「review 声明了越权文件」嫌疑标注），admission 增量归零。
    const allowMap = resolveApplyAllowSet(projectRoot, changeName, { specBase });
    const allowSet = allowMap.get(repoKey) || new Set();
    const reviewDeclared = collectReviewDeclaredFiles(projectRoot, changeName, { runtimeRoot: join(specBase, '.runtime') }).get(repoKey);

    // 跨仓主副本直写检测（FR-06，D-003@v1 advisory——坑 cross-wt-toolchain-split 2026-10-10
    // 实证：agent 绕开 worktree 回主副本直写 master，空 worktree 在此被静默清理零提示）：
    // 主副本 base 锚之后有提交推进且推进文件与声明面相交 = 本变更签名，warning 列证。
    // 交集空/无推进/声明面缺失不告警（并行会话无关推进合法）；检测异常 fail-open（FR-07）。
    try {
      const bypass = detectCrossMainCopyBypass(crossRoot, deliverableBase, allowSet);
      if (bypass) {
        out.warnings.push(
          `跨仓 ${repoKey}：疑似绕过 worktree 直写主干——base ${String(deliverableBase).slice(0, 8)} 之后主副本有 ${bypass.commits} 个 commit，以下文件与本变更声明面相交：\n  ${bypass.files.join('\n  ')}\n` +
          `（worktree 隔离被绕开：请核对该仓执行期决策留痕；若属误写应把提交摘到分支重走 apply。advisory 警告不阻断 apply。）`
        );
      }
    } catch { /* 直写检测 fail-open，不阻断 apply */ }

    if (changedFiles.length === 0) {
      if (!checkOnly) {
        const cr = cleanupCrossWorktrees({ cwd: crossRoot, changeName, specBase, force: true });
        for (const r of cr.results) {
          if (r.result === 'cleaned') out.crossCleanups.push(`${repoKey}（无变更，worktree 已清理）`);
          else out.warnings.push(`跨仓 ${repoKey} 无变更但清理 partial：${(r.details || []).join('; ')}`);
        }
      }
      out.applied.push({ repoKey, changedFiles: [] });
      continue;
    }

    // 清单校验（per-repo 切片 + review 声明相交过滤，与主仓 Gate1/3b 同语义）。
    const reviewForeign = [];
    if (reviewDeclared && allowSet.size > 0) {
      const face = [...allowSet];
      for (const f of reviewDeclared) {
        if (!face.some(ap => pathMatches(f, ap))) reviewForeign.push(f);
      }
    }
    if (reviewForeign.length > 0) {
      out.warnings.push(
        `跨仓 ${repoKey}：${reviewForeign.length} 个 review 声明文件不在 allow 面（design 清单/任务卡 allowed_paths/linked 声明），已剔除出放行面（review 声明了越权文件——嫌疑：review 失实或并行会话在途文件混入声明）：${reviewForeign.join(', ')}`
      );
    }
    if (allowSet.size > 0) {
      const violations = classifyAllowListViolations(changedFiles, allowSet);
      if (violations.length > 0) {
        const foreignSet = new Set(reviewForeign);
        const foreignViolations = violations.filter(f => foreignSet.has(f));
        const undeclaredViolations = violations.filter(f => !foreignSet.has(f));
        const lines = [];
        if (undeclaredViolations.length > 0) {
          lines.push(
            `跨仓 ${repoKey}：文件清单校验失败——以下变更文件不在 design.md 清单、也不在该仓 task review.json changedFiles 声明中：\n  ${undeclaredViolations.join('\n  ')}`
          );
        }
        if (foreignViolations.length > 0) {
          lines.push(
            `跨仓 ${repoKey}：review 声明了越权文件——以下变更文件已被 review.json changedFiles 声明但不在 allow 面（design 清单/任务卡 allowed_paths/linked 声明），不予放行：\n  ${foreignViolations.join('\n  ')}\n（确属本变更交付：补进 design §6 清单或任务卡 allowed_paths 后重跑）`
          );
        }
        out.errors.push(lines.join('\n'));
        if (!checkOnly) continue;
      }
    }

    if (checkOnly) {
      out.applied.push({ repoKey, changedFiles });
      continue;
    }

    // 跨仓主工作副本 dirty 重叠拦截（与主仓 step4.5 同语义：重叠 = git apply 无法安全应用）
    try {
      const dirtyFiles = [...new Set(
        ((gitQuiet(crossRoot, ['diff', '--name-only', 'HEAD']) || '').split('\n').filter(Boolean))
          .concat((gitQuiet(crossRoot, ['ls-files', '--others', '--exclude-standard']) || '').split('\n').filter(Boolean))
      )].filter(f => !f.startsWith('.sillyspec/') && f !== 'meta.json');
      const overlap = dirtyFiles.filter(f => changedFiles.includes(f));
      if (overlap.length > 0) {
        out.errors.push(
          `跨仓 ${repoKey}（${crossRoot}）主工作副本以下未提交文件与本次 apply 重叠，无法安全应用：\n  ${overlap.join('\n  ')}\n` +
          `请先在跨仓仓提交或 stash 这些改动后重试 apply。`
        );
        continue;
      }
    } catch (e) {
      out.errors.push(`跨仓 ${repoKey}：dirty 重叠检测失败（${crossRoot}）: ${e.message}`);
      continue;
    }

    // patch 生成 + apply --3way（tracked/untracked 分流与 Buffer 聚合，与主仓 step7 同款）
    const patchFiles = allowSet.size > 0
      ? resolvePatchFiles(changedFiles, allowSet, true)
      : changedFiles;
    const tmpDir = mkdtempSync(join(tmpdir(), 'sillyspec-cross-'));
    const patchPath = join(tmpDir, 'apply.patch');
    try {
      const inTree = new Set(
        (gitQuiet(cm.worktreePath, ['ls-tree', '-r', '--name-only', deliverableBase]) || '').split('\n').filter(Boolean)
      );
      const inIndexRaw = patchFiles.length > 0
        ? (gitQuiet(cm.worktreePath, ['ls-files', '--', ...patchFiles]) || '')
        : '';
      const inIndex = new Set(inIndexRaw.split('\n').filter(Boolean));
      const trackedFiles = patchFiles.filter(f => inTree.has(f) || inIndex.has(f));
      const untrackedPatchFiles = patchFiles.filter(f => !trackedFiles.includes(f));
      const patchParts = [];
      if (trackedFiles.length > 0) {
        // argv 分批（批 D-③）：数百长路径全量展开超 Windows 命令行上限；diff 输出按批拼接
        // （各批均为完整 patch 文档，concat 对 git apply 合法）
        for (const batch of chunkPaths(trackedFiles)) {
          patchParts.push(git(cm.worktreePath, ['diff', '--binary', deliverableBase, '--', ...batch], { encoding: 'buffer', timeout: 60000 }));
        }
      }
      if (untrackedPatchFiles.length > 0) {
        for (const batch of chunkPaths(untrackedPatchFiles)) {
          git(cm.worktreePath, ['add', '--', ...batch]);
        }
        try {
          for (const batch of chunkPaths(untrackedPatchFiles)) {
            patchParts.push(git(cm.worktreePath, ['diff', '--binary', '--cached', '--', ...batch], { encoding: 'buffer', timeout: 60000 }));
          }
        } finally {
          for (const batch of chunkPaths(untrackedPatchFiles)) {
            gitQuiet(cm.worktreePath, ['reset', 'HEAD', '--', ...batch]);
          }
        }
      }
      const patchContent = Buffer.concat(patchParts);
      if (patchContent.length === 0) {
        out.applied.push({ repoKey, changedFiles: [] });
        continue;
      }
      writeFileSync(patchPath, patchContent);
      try {
        git(crossRoot, ['apply', '--3way', patchPath], { timeout: 30000 });
      } catch (e) {
        // 冲突回滚：tracked 文件还原 HEAD 版，--3way 新建的部分文件删除（与主仓 rollbackApply 同语义）
        const rawStderr = e.message || '';
        for (const f of patchFiles) {
          try {
            if (gitQuiet(crossRoot, ['cat-file', '-e', `HEAD:${f}`]) !== null) {
              gitQuiet(crossRoot, ['checkout', 'HEAD', '--', f]);
            } else {
              try { rmSync(join(crossRoot, f), { force: true }) } catch { /* 新文件删除失败留残，rescue 提示 */ }
            }
          } catch { /* 回滚尽力而为 */ }
        }
        out.errors.push(
          `跨仓 ${repoKey}：apply --3way 失败（已回滚跨仓主工作副本到 apply 前状态）：${rawStderr}\n` +
          `可选：进 ${crossRoot} 手工合并 worktree 分支 ${cm.branch}（git merge ${cm.branch}），完成后手动清理跨仓 worktree。`
        );
        continue;
      }
      out.applied.push({ repoKey, changedFiles: patchFiles });
      // 成功 → 清理该跨仓 worktree（分支保留作 review 锚点）
      const cr = cleanupCrossWorktrees({ cwd: crossRoot, changeName, specBase, force: true });
      for (const r of cr.results) {
        if (r.result === 'cleaned') out.crossCleanups.push(repoKey);
        else out.warnings.push(`跨仓 ${repoKey} apply 成功但清理 partial：${(r.details || []).join('; ')}${(r.residual || []).length ? '；残留: ' + r.residual.join('; ') : ''}`);
      }
    } finally {
      try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* 临时目录清理尽力而为 */ }
    }
  }
  return out;
}

/**
 * applyWorktree——把 worktree 变更落回主仓工作区（普通路径）或经 --target-branch 落集成分支。
 *
 * 契约增量（2026-12-18-master-worktree-delivery-routing / D-001@v1 / D-003@v1）：
 *   - 普通路径入口为交付路径唯一 choke point：lane=integration_branch → `error:'managed_child_requires_target_branch'`，
 *     lane=defect → `'managed_relation_defect'`；均 ok:false 零写入，返回增量字段 `deliveryTarget`（DeliveryTargetView 投影）
 *     与 `hint`（nextCommand.argv ?? formalCommand ?? []）；无任何 flag 豁免。ordinary / bootstrap_direct 零改动。
 *   - 返回结构既有字段（ok/changedFiles/errors/warnings/conflicts/…）不变；`apply --json` 回执沿既有 ok:false+error+errors。
 *   - --target-branch 路由（applyToTargetBranch）在守卫之前，前置校验链与写路径不变（reliability r4 定稿）。
 *
 * @param {string} changeName
 * @param {{ cwd?: string, checkOnly?: boolean, merge?: boolean, base?: string, ctx?: object, skipOverlap?: boolean,
 *   stashDirty?: boolean, force?: boolean, autoApply?: boolean, targetBranch?: string|null, repoKey?: string|null,
 *   expectTip?: string|null, expectRound?: string|null }} opts
 * @returns {Promise<object>|object} targetBranch 时返回 Promise（applyToTargetBranch）；否则同步返回结果对象
 */
export function applyWorktree(changeName, { cwd, checkOnly = false, merge = false, base = 'merge-base', ctx = null, skipOverlap = false, stashDirty = false, force = false, autoApply = false, targetBranch = null, repoKey = null, expectTip = null, expectRound = null } = {}) {
  const projectRoot = cwd || process.cwd();
  // T2 2026-12-16-sillyspec-worktree-target-branch task-03（D-004@v1 / D-009@v1 / 父包 D-029@v2）：
  // --target-branch 路由——交付以 plumbing 落到集成分支 tip 之上（不切主仓 checkout、不写主仓 index/工作区），
  // 锁与归属校验由 worktree-target-apply.js 自理；函数内动态 import 单向依赖（无模块级环，G7）。
  if (targetBranch) {
    return import('./worktree-target-apply.js').then((m) => m.applyToTargetBranch(changeName, {
      cwd: projectRoot, checkOnly, merge, base, ctx, skipOverlap, stashDirty, force, autoApply, targetBranch,
      repoKey, expectTip, expectRound,
    }))
  }
  // ── 交付路径守卫（2026-12-18-master-worktree-delivery-routing task-04 / D-001@v1 方案 A）──
  // 普通 apply 路径唯一 choke point：MASTER 受管子包（lane=integration_branch，交付目标是集成分支）与归属异常
  // （lane=defect）一律 fail-closed 零写入——不受 --force/--merge/--skip-overlap/--stash-dirty/--takeover/
  // checkOnly/autoApply 任一豁免（--force 是 overlap 处置不是交付目标授权）。背景（2026-12-19 隔离仓真实 CLI
  // 复现）：assess SAFE/WARNING 自动 apply 与手动 apply 曾把受管子包直接落盘默认分支暂存区并 cleanup 删树，
  // 集成分支与 integrated[]/deliveryRoundId/expect-tip 账本被整条旁路。守卫先于 policy/meta/跨仓一切读写；
  // specBase 与 applyToTargetBranch 同口径（ctx.platformOpts.specRoot → 平台指针 → <root>/.sillyspec），
  // 判定抛错按 defect 处理（fail-closed）。ordinary / bootstrap_direct 零改动继续原路径。
  const routingSpecBase = resolveRoutingSpecBase({ cwd: projectRoot, platformSpecRoot: ctx && ctx.platformOpts ? ctx.platformOpts.specRoot : null });
  let routing = null;
  try { routing = resolveDeliveryRouting({ specBase: routingSpecBase, cwd: projectRoot, changeName }); }
  catch { routing = null; }
  if (!routing || routing.lane === DELIVERY_LANE.INTEGRATION_BRANCH || routing.lane === DELIVERY_LANE.DEFECT) {
    const isDefect = !routing || routing.lane === DELIVERY_LANE.DEFECT;
    const guard = {
      ok: false, changedFiles: [], extraFiles: [], hashMismatchFiles: [], deletedFiles: [], rescueCommands: null, patchPath: null,
      errors: [], warnings: [], merged: false, crossRepoValidated: [], skippedOverlapFiles: [],
      error: isDefect ? 'managed_relation_defect' : 'managed_child_requires_target_branch',
      deliveryTarget: routing ? deliveryTargetView(routing) : null,
      hint: routing ? (routing.nextCommand?.argv ?? routing.formalCommand ?? []) : [],
    };
    if (isDefect) {
      guard.errors.push(`managed_relation_defect：${changeName} 的受管关系/交付目标账本异常（${routing ? routing.defects.join('、') : 'identification_failed'}）——禁止普通 apply 与 cleanup；${routing ? routing.next : '请人工核实 master-ownership.json 与父包账本'}`);
    } else if (routing.alreadyIntegrated) {
      guard.errors.push(`managed_child_requires_target_branch：子包 ${routing.childId} 轮次 ${routing.deliveryRoundId} 已集成到 ${routing.targetBranch?.name}，无需 apply——后续走父包 sync-main/merge-to-main，工作树可回收`);
    } else {
      guard.errors.push(`managed_child_requires_target_branch：${changeName} 是 MASTER 受管子包（${routing.childId}，交付目标 ${routing.targetBranch?.name} repo=${routing.targetBranch?.repo}），禁止普通 apply 合回默认分支——${routing.next}`);
    }
    return guard;
  }
  // ── worktree.policy 选择记忆（R16 减负批次，2026-09-24）──
  // 显式 flag > policy > fail-closed 缺省；policy 触发的 force/skip 走同一条留痕路径
  //（overlapForced/overlapSkipped），不开新权限面——只消「同一冲突每次重拦重问」的摩擦轮。
  let policyOverlapForced = false;
  try {
    const policy = readWorktreePolicy(projectRoot);
    if (policy.applyOverlap === 'force' && !force && !autoApply) {
      force = true;
      policyOverlapForced = true;
    }
    if (policy.stashDirty && !stashDirty) {
      stashDirty = true;
      console.log(`📦 worktree.policy.stash_dirty=true：主仓在途改动将自动 stash（等效常备 --stash-dirty，local.yaml 选择记忆）`);
    }
  } catch { /* policy 读失败 → 全缺省 fail-closed，行为与无 policy 完全一致 */ }
  const wm = new WorktreeManager({ cwd: projectRoot });
  const meta = wm.getMeta(changeName);
  const result = {
    ok: false,
    changedFiles: [],
    extraFiles: [],
    hashMismatchFiles: [],
    deletedFiles: [],
    rescueCommands: null,
    patchPath: null,
    errors: [],
    merged: false,
    crossRepoValidated: [],
    skippedOverlapFiles: [],
  };

  // --- 0. 跨仓处理（task-05 / D-009 + 坑 cross-repo-no-worktree-isolation） ---
  // 0a. worktree 模式的跨仓仓：真实 apply（patch 回跨仓主工作副本 + 成功后 cleanup worktree）。
  //     在主仓任何动作之前跑——任一跨仓失败即整体返回，主仓工作区不动（不留半套状态）。
  // 0b. legacy 直写模式的跨仓仓：no-op 校验（review.head 是跨仓真实 commit + 不 cleanup）。
  // 单仓 ctx 缺省 / 无跨仓 entry → 两步都空转（零回归）。
  if (ctx) {
    const crossApplied = applyCrossRepoWorktrees(changeName, projectRoot, ctx, { checkOnly });
    if (crossApplied.repos.length > 0) {
      result.crossRepoApplied = crossApplied.applied;
      for (const w of crossApplied.warnings) result.warnings = (result.warnings || []).concat([w]);
      if (crossApplied.crossCleanups.length > 0) {
        result.warnings = (result.warnings || []).concat([
          `跨仓 worktree 已 apply 并清理：${crossApplied.crossCleanups.join(', ')}（分支保留作 review 锚点）`
        ]);
      }
      if (crossApplied.errors.length > 0) {
        result.errors.push(...crossApplied.errors);
        return result; // 跨仓未落地 = 该仓 task 实际未完成，主仓 apply 不可继续
      }
      // --- db/*.sql 声明门·跨仓面（task-04 / FR-05）：跨仓 apply 成功面 out.applied[].changedFiles
      // 统一过同一门（声明文法跨仓同源——verify-result.md 仍在主仓 changes/<name>/ 下）。跨仓
      // apply 物理动作已发生，门拦的是流程收口（ok 不置 true + 修复指引，补声明重跑幂等）。
      const crossDbFiles = crossApplied.applied.flatMap((a) => (a && Array.isArray(a.changedFiles) ? a.changedFiles : []))
      const dbGateCross = checkDbScriptDeclarationGate({
        projectRoot, changeName, files: crossDbFiles,
        specBase: (ctx.platformOpts && ctx.platformOpts.specRoot) || undefined,
      })
      if (!dbGateCross.ok) { result.errors.push(dbGateCross.error); return result }
      if (dbGateCross.warning) result.warnings = (result.warnings || []).concat([dbGateCross.warning])
    }
    const cross = validateCrossRepoNoOp(ctx, projectRoot, changeName);
    for (const e of cross.errors) result.errors.push(e);
    if (cross.warnings.length > 0) result.warnings = (result.warnings || []).concat(cross.warnings);
    result.crossRepoValidated = cross.validated;
    // 跨仓 head 校验失败 = 跨仓改动未真落地，apply 不可继续（即使主仓 patch 能跑，跨仓 task 实际未完成）
    if (cross.errors.length > 0) return result;
  }

  // --- 1. 校验 worktree 存在 + meta.json 有效 ---
  if (!meta) {
    result.errors.push(`worktree not found: ${changeName}。meta.json 不存在或已损坏。`);
    return result;
  }

  const { worktreePath, baseHash, baselineCommit, branch } = meta;
  // 改动点 5：交付集合锚点（判定 changedFiles，保「只合子代理改动」语义）
  const baseDeliverable = baselineCommit || baseHash;

  // FR-03（2026-12-04-cli-defect-fixes）：已 apply（分支已删或 tip 未前进）→ 无待 apply 面。
  // 早退避免回退 baseline 锚点，把主仓并行新提交的反向 diff 误算成「未 apply 交付面」。
  const appliedManifest = readApplyManifest({ projectRoot, changeName });
  const already = detectAlreadyApplied({ projectRoot, changeName, meta });
  if (already) {
    result.ok = true;
    result.alreadyApplied = true;
    result.alreadyAppliedReason = already.reason;
    result.appliedAt = already.appliedAt;
    result.alreadyAppliedFiles = already.files;
    result.changedFiles = [];
    return result;
  }

  // FR-03：manifest.branchTip（且为分支祖先）作「已 apply 点」——交付集合基线与 patch 锚点都
  // 优先取它，只算 apply 后增量；显式 --base baseline 仍尊重旧语义。既避免重复计入 apply 前
  // 历史交付，也避免 merge-base 失败回退 baseline 把主仓并行提交算进面。
  const branchName = branch || `sillyspec/${changeName}`;
  const appliedTip = (appliedManifest && appliedManifest.branchTip
    && gitQuiet(projectRoot, ['merge-base', '--is-ancestor', appliedManifest.branchTip, branchName]) !== null)
    ? appliedManifest.branchTip
    : null;
  const deliverableBase = (base === 'baseline' ? baseDeliverable : (appliedTip || baseDeliverable));

  // 改动点 6：patch 锚点（生成 patch preimage，默认 merge-base 消除占位文件假冲突）
  let patchBase;
  if (base === 'baseline') {
    // 显式回退旧行为
    patchBase = deliverableBase;
  } else if (appliedTip) {
    patchBase = appliedTip;
  } else {
    // 默认 merge-base：在 projectRoot 计算 merge-base <baseBranch> <branchTip>
    const baseBranch = meta.baseBranch || 'master'; // meta.baseBranch 优先，否则默认 master
    try {
      patchBase = gitQuiet(projectRoot, ['merge-base', baseBranch, branchName]);
      if (!patchBase) {
        console.warn(`⚠️  merge-base 计算失败（分支可能已删除），回退到 baseline 锚点`);
        patchBase = deliverableBase;
      }
    } catch (e) {
      console.warn(`⚠️  merge-base 计算异常（${e.message}），回退到 baseline 锚点`);
      patchBase = deliverableBase;
    }
  }

  if (!existsSync(worktreePath)) {
    result.errors.push(`worktree 目录不存在: ${worktreePath}`);
    return result;
  }

  // --- 2. 获取变更文件列表 ---
  // worktree 内修改可能没有 commit，用 git diff <baseHash>（比较 baseHash 到工作区内容）
  // 同时检测 untracked 新文件（git diff 不包含 untracked）
  let changedFiles;
  const deletedFiles = [];
  // merge 后应「不存在于 main HEAD」的文件（D 删除 + R/C rename/copy 源路径）：
  // applyByMerge 落地校验按此分流——原实现一律要求 cat-file 存在，含删除文件的变更
  // merge 成功也恒报「未落地」失败、worktree 永不清理（坑 apply-merge-deleted-misjudged）
  const absentAfterMerge = [];
  try {
    // 用 --name-status 捕获 rename/delete（--name-only 会丢失 rename 源文件）
    // 交付集合判定：用 deliverableBase（baselineCommit||baseHash），保「只合子代理改动」语义
    const statusRaw = git(worktreePath, ['diff', '--name-status', deliverableBase]);
    const statusFiles = new Set();
    if (statusRaw) {
      for (const line of statusRaw.split('\n').filter(Boolean)) {
        const parts = line.split('\t');
        // R100 old.txt new.txt → 提取两个文件
        if (parts.length >= 2) statusFiles.add(parts[parts.length - 1]);
        if (parts.length >= 3) statusFiles.add(parts[parts.length - 2]);
        // 删除文件（status D / D100）→ 收集到 deletedFiles（rescue DELETE 分类用，design §逐文件分类）
        if (parts[0].startsWith('D')) deletedFiles.push(parts[parts.length - 1]);
        // rename/copy 源路径（R100/C99 old new 三段式）→ 同删除语义：merge 后 HEAD 中不应存在
        if (parts.length >= 3 && !parts[0].startsWith('D')) absentAfterMerge.push(parts[parts.length - 2]);
      }
    }
    for (const f of deletedFiles) absentAfterMerge.push(f);

    // untracked 新文件（deliverableBase 中不存在的文件）
    const untrackedRaw = gitQuiet(worktreePath, ['ls-files', '--others', '--exclude-standard']);
    const untrackedFiles = untrackedRaw ? untrackedRaw.split('\n').filter(Boolean) : [];

    // 排除 worktree 基础设施文件（meta.json / .sillyspec/，见 filterDeliverableFiles）。
    // 对 modified-tracked（statusFiles）与 untracked 一视同仁——否则 modified 的 meta.json
    // 会被误算入 changedFiles，触发 design.md 清单校验失败（assess 恒 BLOCKED）。
    const allChangedRaw = [...new Set([...statusFiles, ...untrackedFiles])];
    changedFiles = filterDeliverableFiles(allChangedRaw);

    // no-op 文件剔除（FR-02 / D-002@v1）：主仓 HEAD 在 execute 期间前进后，worktree 内
    // 「内容=主仓 HEAD」的自救/重同步文件对 deliverableBase diff 非空，apply 回主仓实为
    // no-op，却被 assess 误判「变更文件超出 allowed_paths」BLOCKED。候选收窄：allChangedRaw
    // 中 worktree 工作区存在者（existsSync，删除类天然出局）∩ 主仓 HEAD 树存在者（helper
    // 内反查）；判定失败保守不剔。diff-size/Gate 判定消费的 changedFiles 自然跟随收窄，
    // patch 面（resolvePatchFiles ⊆ changedFiles）同步不再回放该类文件。
    const noopCandidates = allChangedRaw.filter(f => existsSync(join(worktreePath, f)));
    const noopFiles = noopCandidates.length > 0 ? detectNoOpFiles(projectRoot, worktreePath, noopCandidates) : [];
    // 只报实际从三集剔出的文件（候选含 filterDeliverableFiles 已硬排的平台设施时，
    // 那部分本就不在 changedFiles，不计入告警面）
    const changedSetForNoop = new Set([...changedFiles, ...deletedFiles, ...absentAfterMerge]);
    const removedNoopFiles = noopFiles.filter(f => changedSetForNoop.has(f));
    if (removedNoopFiles.length > 0) {
      const noopSet = new Set(removedNoopFiles);
      changedFiles = changedFiles.filter(f => !noopSet.has(f));
      // 防御性剔除（候选已限工作区存在，正常不命中后两集；过滤保三集不变式）
      for (let i = deletedFiles.length - 1; i >= 0; i--) if (noopSet.has(deletedFiles[i])) deletedFiles.splice(i, 1);
      for (let i = absentAfterMerge.length - 1; i >= 0; i--) if (noopSet.has(absentAfterMerge[i])) absentAfterMerge.splice(i, 1);
      result.warnings = result.warnings || [];
      result.warnings.push(
        `${removedNoopFiles.length} 个文件内容与主仓 HEAD 一致（apply 为 no-op，不计入 changedFiles）：${removedNoopFiles.slice(0, 5).join(', ')}${removedNoopFiles.length > 5 ? ' 等' : ''}`
      );
    }

    // 硬排可见性（scope-audit-cross-repo-blindness 改进点 1）：平台设施被滤出不静默——
    // apply 不回放它们（.worktrees//.sillyspec-platform*/knowledge/local.yaml）；确为交付物
    // 的极少数场景（如刻意改 knowledge 模板）人工落主仓。
    const droppedScaffold = allChangedRaw.filter(f => !changedFiles.includes(f) && classifyToolScaffold(f) === 'platform');
    if (droppedScaffold.length > 0) {
      result.warnings = result.warnings || [];
      result.warnings.push(`${droppedScaffold.length} 个工具/平台设施文件未纳入 apply（${droppedScaffold.slice(0, 5).join(', ')}${droppedScaffold.length > 5 ? ' 等' : ''}）——非交付物不回放，确需交付请人工处理`);
    }
  } catch (e) {
    result.errors.push(`获取变更文件列表失败: ${e.message}`);
    return result;
  }

  result.changedFiles = changedFiles;
  result.deletedFiles = deletedFiles;
  result.absentAfterMerge = absentAfterMerge;

  if (changedFiles.length === 0) {
    // 没有变更
    if (!checkOnly) {
      consumeCleanupResult(wm.cleanup(changeName, { force: true }), result);
    }
    result.ok = true;
    return result;
  }

  // --- 3. 解析 apply 文件清单（design §6 清单 ∪ plan TaskCard allowed_paths，execute 复盘 c） ---
  // allowlist 基准目录（2026-09-08 平台模式修复）：ctx.platformOpts.specRoot 优先（execute
  // ctx 透传），否则 resolveApplyAllowSet 内部静默读平台指针兜底，最后本地——旧硬编码在
  // 平台模式读本地空 changes/ → allow 集恒空 → Gate1 整批误拦。
  const allowSpecBase = (ctx && ctx.platformOpts && ctx.platformOpts.specRoot) || undefined;
  const allowRuntimeRoot = (ctx && ctx.platformOpts && ctx.platformOpts.runtimeRoot)
    || (allowSpecBase ? join(allowSpecBase, '.runtime') : undefined);
  // resolveApplyAllowSet 返回 Map<repo, Set>（task-05 跨仓切片）；主仓 apply 只消费 main 仓 Set
  // （主仓 worktree diff 只含主仓文件，跨仓文件在跨仓仓不进主仓 worktree diff）。跨仓 allowed_paths
  // 仅作 Map 切片返回供上游用，主流程不消费（跨仓 apply=no-op，D-009）。
  const allowMap = resolveApplyAllowSet(projectRoot, changeName, { specBase: allowSpecBase });
  // --- 3b. review.json 声明偏差文件相交过滤（坑 apply-undeclared-deviation-block → D-003@v1 收紧，
  // 2026-09-14-change-ownership-guards task-03 / FR-02）---
  // 旧语义：reviewer 声明的 changedFiles 整体并入 allow set（声明即放行）——troubleshooting §65
  // 事件②实证该通道无 allowed_paths 相交校验，11 个并行会话在途文件经 review 声明真实放行。
  // 新语义（D-003 翻转）：review 声明只承认与 allow 面（design 清单 ∪ 各 task
  // target_files/allowed_paths ∪ linked-change 声明 = resolveApplyAllowSet 现有并集）相交的文件
  // （pathMatches 容差）；不相交的外来声明剔除出放行面、进 violations 报告行（「review 声明了
  // 越权文件」嫌疑标注）——admission 增量归零，通道保留作审计报告位（外来声明显式列出）。
  const reviewDeclaredByRepo = collectReviewDeclaredFiles(projectRoot, changeName, { runtimeRoot: allowRuntimeRoot });
  const reviewForeignMain = [];
  for (const [repoKey, files] of reviewDeclaredByRepo) {
    const repoSet = allowMap.get(repoKey);
    if (!repoSet || repoSet.size === 0) continue; // 该 repo 无 design/任务卡清单（无清单=不校验），无相交可判
    const face = [...repoSet];
    for (const f of files) {
      if (!face.some(ap => pathMatches(f, ap))) {
        if (repoKey === 'main') reviewForeignMain.push(f);
      }
    }
  }
  if (reviewForeignMain.length > 0) {
    result.reviewOverdeclaredFiles = reviewForeignMain;
    result.warnings = (result.warnings || []).concat([
      `${reviewForeignMain.length} 个 review 声明文件不在 allow 面（design 清单/任务卡 allowed_paths/linked 声明），已剔除出放行面（review 声明了越权文件——嫌疑：review 失实或并行会话在途文件混入声明）：${reviewForeignMain.join(', ')}；确属本变更交付请补进 design §6 清单或任务卡 allowed_paths`
    ]);
  }
  const allowSet = allowMap.get('main') || new Set();
  // D-003@v2（R3/FR-03）：hasAllowList 与 docs 审计报备以 declaredFace（design §6 ∪
  // allowed_paths 原面，resolveApplyAllowSet 加白前快照、Map 附挂带出）为口径——Gate1 违规
  // 判定仍消费 allowSet（已含 .sillyspec/docs/ 白名单条目 = 放行 docs）。旧调用路径拿不到
  // declaredFace 时回退 mainSet 判定保持兼容（条件加白下两者空性等价，纯口径统一）。
  const declaredFace = (allowMap && allowMap.declaredFace instanceof Set) ? allowMap.declaredFace : allowSet;
  const hasAllowList = declaredFace.size > 0;

  // --- 3c. docs 白名单审计报备（D-003@v2，风险 R-01 应对）---
  // 白名单放行是有意的语义放宽（approved 文档同步不再拦），审计面由此报备行保住：实际
  // changedFiles 中以 .sillyspec/docs/ 开头且不被 declaredFace 任一条目 pathMatches 覆盖的
  // 文件 = 纯靠白名单放行（design §6 / 任务卡 allowed_paths 均未声明）——逐名列出供追认/
  // 审计，docs-check 独立校验内容质量。declaredFace 命中（已声明）不报备（M3 口径）。
  // 无清单（fail-open）时白名单未生效，不报备（与旧版零行为差异）。
  {
    const docsAdmitted = hasAllowList
      ? changedFiles.filter(f => f.startsWith('.sillyspec/docs/') && ![...declaredFace].some(ap => pathMatches(f, ap)))
      : [];
    if (docsAdmitted.length > 0) {
      result.warnings = (result.warnings || []).concat([
        `${docsAdmitted.length} 个 .sillyspec/docs/ 文件经模块文档白名单放行（未在 design §6/任务卡 allowed_paths 声明，docs-check 独立校验内容）：${docsAdmitted.join('、')}`
      ]);
    }
  }

  // --- 3.5 主干已提交推进检测：hashMismatch 前移（Grill P0 修复，design §step 顺序修正）---
  // 原在 step5b，但 step4.5/5a dirty 拦截短路在 step5b 之前，致 rescue 拿不到 hashMismatchFiles
  // → EXCLUDE-MISMATCH 失效 → cp 覆盖主干已提交推进。前移到 step4.5 之前（仅依赖 baseHash/HEAD blob
  // 对比，无 dirty 依赖；allowSet/changedFiles/baseHash 均在本步之前可得，前移安全）。
  // 仅记录不拦截（交 step7 --3way 实测，真重叠回滚提示 --merge）。
  const targetFiles = hasAllowList ? [...allowSet] : changedFiles;
  const wtHashMap = getBlobHashMap(worktreePath, baseHash, targetFiles);
  const mainHashMap = getBlobHashMap(projectRoot, 'HEAD', targetFiles);
  for (const f of targetFiles) {
    const wtBlob = wtHashMap.get(f) ?? null;
    const mainBlob = mainHashMap.get(f) ?? null;
    if (wtBlob === null && mainBlob === null) continue;
    if (wtBlob === mainBlob) continue;
    result.hashMismatchFiles.push(f);
  }
  // 派生产物基线漂移 advisory（坑 derived-artifact-stale-baseline，2026-08-23 实证：多 agent
  // 并发仓中 worktree 旧基线生成的 api-types 被 apply 落地，把并行变更已合入主仓的新枚举刷掉，
  // 一次 build 红）。hashMismatchFiles 此前只在 rescue 分类 / merge 冲突时冒头——语义级覆盖
  // （旧内容文本可合 → --3way 静默成功）零提示。纯 warning 不阻断（生成器类变更的产物是合法
  // 交付，是否重跑生成命令由 agent 判断）。
  {
    const derivedRisk = result.hashMismatchFiles.filter(f => changedFiles.includes(f));
    if (derivedRisk.length > 0) {
      result.warnings = (result.warnings || []).concat([
        `${derivedRisk.length} 个变更文件在 worktree 基线后主仓已有新提交（并行变更可能已合入）：${derivedRisk.slice(0, 5).join(', ')}${derivedRisk.length > 5 ? ' 等' : ''}` +
        `——若其中含生成产物（类型生成/代码生成产物等），本次 apply 可能以旧基线内容覆盖已合入的新内容；apply 后在新基线重跑生成命令再验证`
      ]);
    }
  }

  // --- 4. 校验：变更文件 ⊆ 清单（无清单则跳过）---
  if (hasAllowList) {
    const violations = classifyAllowListViolations(changedFiles, allowSet);
    if (violations.length > 0) {
      // D-003：violation 分流——已被 review 声明但不在 allow 面（越权声明）与完全未声明分报，
      // 前者带「review 声明了越权文件」嫌疑标注（外来声明剔除后的落地拦截报告行）。
      const foreignSet = new Set(result.reviewOverdeclaredFiles || []);
      const foreignViolations = violations.filter(f => foreignSet.has(f));
      const undeclaredViolations = violations.filter(f => !foreignSet.has(f));
      result.extraFiles.push(...violations);
      const errLines = [];
      if (undeclaredViolations.length > 0) {
        errLines.push(
          `文件清单校验失败：以下变更文件不在 design.md 清单、也不在 task review.json changedFiles 声明中：\n  ${undeclaredViolations.join('\n  ')}\n（若属执行期合理偏差：在 design.md §6 清单或任务卡 allowed_paths 补行——review.json 的 changedFiles 声明已不再放行清单外文件，仅作审计对照）`
        );
      }
      if (foreignViolations.length > 0) {
        errLines.push(
          `review 声明了越权文件：以下变更文件已被 task review.json changedFiles 声明，但不在 allow 面（design 清单/任务卡 allowed_paths/linked 声明）——嫌疑：review 失实或并行会话在途文件混入声明，不予放行：\n  ${foreignViolations.join('\n  ')}\n（确属本变更交付：补进 design.md §6 清单或任务卡 allowed_paths 后重跑）`
        );
      }
      result.errors.push(errLines.join('\n'));
      // checkOnly（assess）模式不短路：继续跑 Gate3，收集所有道供一次报全（坑 worktree-execute-apply-friction 坑4）。
      // 真实 apply（checkOnly=false）仍短路，保安全。
      if (!checkOnly) return result;
    }
  }

  // --- 4.3 guard 相交预检（task-02 / FR-03 / D-002@v1）：活跃 quick 会话 guard.allowedFiles ∩ 本次落盘集 ---
  // 内嵌 applyWorktree 主流程：CLI apply（index.js apply 分支）与 assess 自动 apply（index.js assess
  // 分支）全经此覆盖；真实 apply 由调用方 withMainRepoLock 包裹——判定与落盘同在锁内，无 TOCTOU。
  // 位置在一切主仓写动作之前（4.4 stash / 4.5 合并写回 / 4.6 --merge / step7 patch / ENOBUFS 降级）。
  // applyFiles=changedFiles∪newPatchFiles：newPatchFiles⊆patchFiles⊆changedFiles（resolvePatchFiles
  // 是 changedFiles 的过滤），并集即 changedFiles∪patchFiles，此处显式两集合并忠于 result 实际字段口径。
  // specBase/sessionsDir 复用上方 allowlist 同一解析链（allowSpecBase > 平台指针 > 本地），勿新造配置读取。
  // checkOnly 只读零写盘 → 跳过（零行为变化）。无活跃会话/无声明/交集空 → 全段空转零路径变化。
  if (!checkOnly) {
    const guardSpecBase = allowSpecBase || _silentPointerSpecRoot(projectRoot) || join(projectRoot, '.sillyspec');
    const guardSessionsDir = allowRuntimeRoot ? join(allowRuntimeRoot, 'quick-sessions') : undefined;
    const activeGuards = collectActiveQuickGuardFiles(guardSpecBase, { excludeChange: changeName, sessionsDir: guardSessionsDir });
    const guardApplyFiles = [...new Set([...changedFiles, ...resolvePatchFiles(changedFiles, allowSet, hasAllowList)])];
    const guardCheck = checkGuardOverlap({ activeGuards, applyFiles: guardApplyFiles, selfChange: changeName });
    if (guardCheck.blocked) {
      const sessions = [...new Set(guardCheck.overlaps.map(o => o.sessionId))];
      const files = [...new Set(guardCheck.overlaps.map(o => o.file))];
      const pairLines = guardCheck.overlaps.map(o => `  [${o.sessionId}] ${o.file}`);
      if (force) {
        // 显式解锁：放行并留痕（审计可见——自动路径永不带 force，overlapForced 只可能来自人工 --force
        // 或 worktree.policy.apply_overlap=force 的选择记忆[R16 减负批次]，两种来源均留痕）
        result.overlapForced = { sessions, files, ...(policyOverlapForced ? { via: 'worktree.policy.apply_overlap=force' } : {}) };
        result.warnings = (result.warnings || []).concat([
          `${policyOverlapForced ? 'worktree.policy.apply_overlap=force 选择记忆放行（local.yaml）' : '--force 越过 guard 相交预检'}：${guardCheck.overlaps.length} 个会话×文件对与活跃 quick 会话声明重叠——` +
          pairLines.join('；') + `（对方会话在途改动可能被覆盖，overlapForced 留痕）`
        ]);
      } else if (autoApply) {
        // 软跳过：无人值守不越权（不落地互冲）也不阻断审计流——不抛错，指引人工评估
        result.overlapSkipped = true;
        result.warnings = (result.warnings || []).concat([
          `自动 apply 软跳过（未落盘）：${files.length} 个文件与活跃 quick 会话在途声明重叠——` +
          pairLines.join('；') + `——请人工评估后显式 sillyspec worktree apply ${changeName}（确认无冲突），或等对方会话 --done 后重试`
        ]);
        return result; // 安全返回：result.ok 保持 false，主仓零写动作（本预检位于一切写动作之前）
      } else {
        // 人工 CLI 入口（fail-closed）：结构化错误含会话×文件对清单 + 串行化指引 + --force 提示
        result.errors.push(
          `guard 相交拦截：本次 apply 文件与 ${sessions.length} 个活跃 quick 会话的在途声明重叠（会话×文件对）：\n` +
          pairLines.join('\n') +
          `\n串行化指引：等对方会话 sillyspec run quick --done 完成（guard 目录随之清理）后重试；` +
          `或确认无实际冲突后显式解锁：sillyspec worktree apply ${changeName} --force（overlapForced 留痕）`
        );
        return result; // index.js apply 分支对 result.errors 走 exit 1 展示
      }
    }
  }

  // ── ql-20260915-001 修复①：mismatch 前置合并的 dirty 排除集（4.4 stash 前取样）──
  // 4.5b 的 EXCLUDE-MISMATCH 前置合并只碰「主仓无未提交改动」的 mismatch 文件——dirty∩mismatch
  // 交 4.5 脏读合并处理（其 ours=主仓磁盘脏内容，已含已提交推进，语义更全）。排除集必须在
  // 4.4 --stash-dirty 之前取样：stash 会把脏文件收走，事后取 diff 恒空，会把在途文件误判成
  // 干净 mismatch 用 ours=HEAD 合并写回（stash 恢复时与合并写回互踩）。checkOnly 只读不合并，
  // 无 mismatch 时零开销，均不取样。untracked 不可能是 mismatch（不在 HEAD，mainBlob=null
  // 天然被合并函数的 ours=git show HEAD:f 失败挡住），此处只取 tracked-modified 口径即可。
  let preStashDirtySet = null
  if (!checkOnly && (result.hashMismatchFiles || []).length > 0) {
    preStashDirtySet = new Set(
      (gitQuiet(projectRoot, ['diff', '--name-only', 'HEAD']) || '').split('\n').filter(Boolean)
    )
  }

  // --- 4.4 --stash-dirty：主仓在途改动自动 stash（坑 apply-main-dirty-no-first-class， ---
  // 2026-08-24 用户反馈四期①：主仓并行在途改动下默认 / --skip-overlap（全重叠「无可应用子集」）/
  // --merge（git 拒在脏树启动合并）三路死锁，手工 stash→3way→pop 流程未内置。flag 显式 opt-in
  // （自动触碰用户未提交工作区必须可审计）：stash SHA 显著打印；恢复用 apply --index 保暂存区
  // 状态（普通 pop 会把 staged 降级为 unstaged）；恢复失败保留条目绝不自动 drop（SHA 兜底）。
  // checkOnly（assess）只读，绝不 stash。放在 Gate1 之后：清单违规先拦，不动用户树。
  let stashInfo = null;
  if (stashDirty && !checkOnly) {
    try {
      const dirtyProbe = computeRescueDirtyFiles(projectRoot);
      if (dirtyProbe.length > 0) {
        const marker = `sillyspec apply ${changeName} --stash-dirty ${new Date().toISOString()}`;
        const before = (gitQuiet(projectRoot, ['stash', 'list']) || '').split('\n').filter(Boolean).length;
        // pathspec 限定 stash 范围与探针/4.5 同口径（排除 .sillyspec/ 运行时与他者 spec 产物、
        // .claude/docs/CLAUDE.md/AGENTS.md）——裸 push -u 会把排除项的未跟踪文件一并卷走，恢复时与
        // apply 期间重建的 spec 文件 already exists 互踩（实证 dbg）。
        git(projectRoot, ['stash', 'push', '--include-untracked', '-m', marker,
          '--', '.', ':(exclude).sillyspec/', ':(exclude).claude/', ':(exclude)docs/', ':(exclude)CLAUDE.md', ':(exclude)AGENTS.md'], { timeout: 60000 });
        const headEntry = ((gitQuiet(projectRoot, ['stash', 'list']) || '').split('\n')[0] || '');
        const after = (gitQuiet(projectRoot, ['stash', 'list']) || '').split('\n').filter(Boolean).length;
        const sha = gitQuiet(projectRoot, ['rev-parse', '--verify', 'stash@{0}']);
        if (after !== before + 1 || !sha || !headEntry.includes(marker.split(' ').slice(0, 4).join(' '))) {
          // 栈顶非本次条目（并行外部操作插队）——不盲动栈，fail-closed
          throw new Error(`stash push 后栈顶校验失败（before=${before} after=${after} head=${headEntry.slice(0, 60)}）`);
        }
        stashInfo = { sha: sha.trim(), marker };
        console.log(`📦 主仓在途改动已 stash（--stash-dirty，${dirtyProbe.length} 个文件）：stash@{0} = ${stashInfo.sha}`);
        console.log(`   apply 结束后自动恢复（git stash apply --index，保留暂存区状态）；若恢复冲突，stash 条目保留不丢弃，用上述 SHA 兜底`);
      }
    } catch (e) {
      result.errors.push(`--stash-dirty：主仓 stash 失败（apply 未开始，主仓未改动）: ${e.message}——若栈中已有新条目请 git stash list 核对后再处置，勿盲 pop`);
      return result;
    }
  }

  try {
    // --- 4.6 显式 --merge：用户显式选择 git merge 兜底（主干已提交推进重叠时的三方合并） ---
    // 触发点从「4.5 baseline 漂移自动降级」改为「用户显式 --merge flag」（D-001 保留，触发方式变化）。
    // 用 --merge 时跳过未提交 dirty 拦截——merge 同样要求工作区相对干净，此处仅提示风险，真正失败由 applyByMerge 报告。
    // keepConflicts:true——显式 --merge 冲突时保留现场供手工解决（不再直接 abort 丢上下文）。
    if (merge && !checkOnly) {
      return applyByMerge(result, changeName, projectRoot, wm, { keepConflicts: true, specBase: allowSpecBase });
    }

    // --- 4.5b EXCLUDE-MISMATCH 前置三方合并（ql-20260915-001 修复①，坑 apply-archived-mismatch-no-merge，
    // 2026-09-14 用户实证：归档后补 apply，主仓已被并行会话提交推进 → rescue EXCLUDE-MISMATCH 跳过
    // 不落地，被迫手工 cp+锚点合并）---
    // 对 hashMismatch ∩ changedFiles 且主仓无未提交改动（pre-stash dirty 集排除，dirty 面交 4.5
    // 脏读合并）的文件逐个 merge-file：base=checkpoint（deliverableBase）blob、ours=主仓 HEAD blob、
    // theirs=worktree 文件。clean → 写回主仓 + 批末 add + mergedMismatchFiles 留痕 + 从
    // changedFiles/hashMismatchFiles/deletedFiles 剔除（后续 patch 不再重放——staged 合并内容若再进
    // patch，apply --3way 对 staged≠HEAD 的文件报 does not match index）；conflict/异常 → 留原集走
    // 既有出口（rescue EXCLUDE-MISMATCH 新文案 / step7 --3way 实测 / --merge 兜底）。
    // checkOnly（assess 只读）零写盘不试合并；--merge 已在 4.6 早退不达此；位于 4.3 guard 预检
    // （一切主仓写动作之前）与 Gate1 清单校验之后，越权文件不会被合并落地。
    if (!checkOnly && (result.hashMismatchFiles || []).length > 0 && worktreePath && worktreePath !== projectRoot) {
      const mismatchCandidates = result.hashMismatchFiles.filter(f =>
        changedFiles.includes(f) && !(preStashDirtySet && preStashDirtySet.has(f)))
      if (mismatchCandidates.length > 0) {
        try {
          const m3m = mergeMismatchThreeWay({ projectRoot, worktreePath, baseHash: deliverableBase }, mismatchCandidates)
          if (m3m.merged.length > 0) {
            result.mergedMismatchFiles = (result.mergedMismatchFiles || []).concat(m3m.merged)
            if (m3m.stagedOk === false) {
              result.warnings = (result.warnings || []).concat([
                `EXCLUDE-MISMATCH 三方合并 ${m3m.merged.length} 个文件已写回主仓，但批末 git add 暂存失败（未暂存对 git restore / git clean 不免疫）——请尽快人工 git add -- <该批文件> 锁定`
              ])
            }
            result.warnings = (result.warnings || []).concat([
              `EXCLUDE-MISMATCH 前置三方合并：${m3m.merged.length} 个主干已推进文件 clean 合并已写回并暂存（主仓已提交推进与 worktree 交付均保留，覆写前原文备份于 .sillyspec/.runtime/merge-backups/）`
            ])
            const mergedMisSet = new Set(m3m.merged)
            changedFiles = changedFiles.filter(f => !mergedMisSet.has(f))
            result.changedFiles = changedFiles
            result.deletedFiles = deletedFiles.filter(f => !mergedMisSet.has(f))
            result.hashMismatchFiles = result.hashMismatchFiles.filter(f => !mergedMisSet.has(f))
          }
          // m3m.conflicts 面留在 result.hashMismatchFiles 原样（rescue 分类 / step7 --3way 既有路径）
        } catch { /* 合并链路异常 → mismatch 集原样，走既有出口（fail-soft 不阻断 apply） */ }
      }
    }

    // --- 4.5 校验：主工作区「未提交」脏文件是否与本次变更重叠（overlap-only 拦截）---
    // 分工：4.5（排除规则下 dirty∩changedFiles）+ 5a（更宽口径的同一交集）挡「未提交」dirty 重叠；
    // 5b 管「已提交」HEAD 分叉（已放宽）。
    // 2026-08-20 放宽（原全量拦截 → 只拦重叠）：原「排除规则下任何未提交文件即整体拒绝」会把与本次
    // 变更无关的脏文件也硬挡，用户被迫走 rescue cp 手动路径。重叠（dirtyFiles ∩ changedFiles，
    // changedFiles 已含删除文件与 worktree 新增同名文件）才是 git apply 无法安全应用的实际危险区。
    // 残余风险与兜底（Windows/autocrlf）：实测 autocrlf on 时 git apply --3way 对 dirty 工作区可报
    // `does not match index`（哪怕脏文件与 patch 不重叠；autocrlf off 时能干净应用，非 git 本质限制）。
    // 交集空前提下该失败是安全的：step7 catch → rollbackApply 只 checkout/删除 patch 涉及文件
    // （这些文件 apply 前无未提交修改，还原 = apply 前状态），无关脏文件不在 patch/rollback 范围
    // 不受影响 → fail-safe，报错后 stash 重试即可。放行时 warning 提示此路径。
    // 排除非交付物的元数据/文档 churn（execute 自身改的 + 多操作者常改的 agent 指引/文档），
    // 否则别人改 CLAUDE.md/AGENTS.md/docs/.claude → 判定 dirty → apply 误阻断（多操作者仓库高频踩坑）。
    // 注意：排除规则必须和 computeBaselineHash (worktree.js) 一致（虽已不比对 hash，仍用同一口径判当前 dirty）。
    if (meta.baselineHash) {
      // 门禁读侧 fail-closed（2026-11-30-git-read-failclosed FR-01）：三读经 gitRead（30s 读档
      // 超时），任一失败 → 「脏面不可判定」拒绝 apply——旧 `gitQuiet(...) || ''` 把超时/失败折成
      // 空清单按「无脏放行」，git apply --3way + rollback 可能误覆盖未提交工作。
      const dirtyGate = readApplyDirtyGate(projectRoot);
      if (!dirtyGate.ok) {
        result.errors.push(
          `主工作区脏面不可判定（git 读失败：${dirtyGate.error || '未知错误'}）——apply 前置脏检查无法确认未提交改动面，` +
          `拒绝执行以防误覆盖：排查 git 可用性/超时（大仓冷缓存可重试）后重新 apply，` +
          `或 git status 自查确认无未提交改动后用 --stash-dirty 通道`
        );
        if (!checkOnly) return result; // checkOnly 收集不短路（一次报全，与既有拦截出口同款）
      }
      const hasUncommittedDirty = dirtyGate.ok ? dirtyGate.hasUncommittedDirty : false;
      if (dirtyGate.ok && hasUncommittedDirty) {
        // ql-20260915-001 修复①：4.5b 已合并写回并暂存的 mismatch 文件不出现在此脏清单——它们
        // 是本次 apply 自己的产物（非他者无关脏文件），列进「无关未提交文件」警告会误导。
        // 对 overlapDirty 无影响（合并文件已从 changedFiles 剔除，交集恒空）；集合空时为恒等过滤。
        const mergedMisSet45 = new Set(result.mergedMismatchFiles || [])
        const dirtyFiles = [...new Set(
          ((gitQuiet(projectRoot, ['diff', '--name-only', 'HEAD']) || '').split('\n').filter(Boolean))
            .concat((gitQuiet(projectRoot, ['ls-files', '--others', '--exclude-standard']) || '').split('\n').filter(Boolean))
        )].filter(f => !f.startsWith('.sillyspec/') && f !== 'meta.json' && !mergedMisSet45.has(f));
        const overlapDirty = dirtyFiles.filter(f => changedFiles.includes(f));
        if (overlapDirty.length > 0) {
          // 自动三方合并（坑 apply-dirty-block-no-merge，2026-09-10 驾驭小结第六批③）：先对
          // 重叠文件尝试 merge-file（base=锚点版 ours=主仓脏版 theirs=worktree 版），clean 合并
          // 写回主仓、该文件视为已应用（从 patch 集剔除）；仅剩冲突文件才走原拦截+rescue 出口。
          // checkOnly（assess 只读）不试合并——探查路径零写盘。
          let conflictDirty = overlapDirty;
          if (!checkOnly && deliverableBase && worktreePath && worktreePath !== projectRoot) {
            try {
              const m3 = mergeDirtyOverlapThreeWay({ projectRoot, worktreePath, baseHash: deliverableBase }, overlapDirty);
              if (m3.merged.length > 0) {
                result.mergedDirtyFiles = (result.mergedDirtyFiles || []).concat(m3.merged);
                if (m3.stagedOk === false) {
                  // 批末 git add fail-open 留痕（task-01 / FR-01）：写回成功但未暂存——result 面
                  // 可见（console.warn 已在 mergeDirtyOverlapThreeWay 内打），提示人工补 add。
                  result.warnings = (result.warnings || []).concat([
                    `EXCLUDE-DIRTY 三方合并 ${m3.merged.length} 个文件已写回主仓，但批末 git add 暂存失败（未暂存对 git restore / git clean 不免疫）——请尽快人工 git add -- <该批文件> 锁定`
                  ]);
                }
                const mergedSet = new Set(m3.merged);
                changedFiles = changedFiles.filter(f => !mergedSet.has(f));
                result.changedFiles = changedFiles;
                result.deletedFiles = deletedFiles.filter(f => !mergedSet.has(f));
                result.hashMismatchFiles = (result.hashMismatchFiles || []).filter(f => !mergedSet.has(f));
                conflictDirty = m3.conflicts;
              } else {
                conflictDirty = m3.conflicts.length > 0 ? m3.conflicts : overlapDirty;
              }
            } catch { conflictDirty = overlapDirty; /* 合并链路异常 → 原拦截 */ }
          }
          if (conflictDirty.length === 0) {
            result.warnings = (result.warnings || []).concat([
              `EXCLUDE-DIRTY 全部经三方合并消解（${overlapDirty.length} 个文件 clean 合并已写回，主仓在途改动与 worktree 交付均保留）——继续正常 apply 剩余文件`
            ]);
          } else if (skipOverlap && !checkOnly) {
            // --skip-overlap（坑 apply-overlap-all-or-nothing，2026-08-23 实证）：剔除仍冲突的
            // 重叠文件（三方合并已消解的不在此列）、应用干净子集。重叠文件留在 worktree——
            // step8 非 force cleanup 被 hasUnappliedChanges 护栏拦住，待主仓干净后重新 apply 或人工裁决。
            const skipSet = new Set(conflictDirty);
            result.skippedOverlapFiles = conflictDirty.slice();
            changedFiles = changedFiles.filter(f => !skipSet.has(f));
            result.changedFiles = changedFiles;
            result.deletedFiles = deletedFiles.filter(f => !skipSet.has(f));
            result.hashMismatchFiles = (result.hashMismatchFiles || []).filter(f => !skipSet.has(f));
            if (changedFiles.length === 0) {
              result.errors.push(
                `--skip-overlap：本次 ${conflictDirty.length} 个变更文件与主仓未提交改动重叠且无法自动三方合并，无可应用子集：\n  ${conflictDirty.join('\n  ')}\n` +
                `请先提交/stash 主仓改动后重试（不带 --skip-overlap），或 sillyspec worktree apply ${changeName} --stash-dirty（工具内置 stash→apply→恢复，保暂存区状态，SHA 兜底可审计）。`
              );
              return result;
            }
            result.warnings = (result.warnings || []).concat([
              `--skip-overlap：跳过 ${conflictDirty.length} 个与主仓未提交改动重叠的文件（留在 worktree，未应用）：${conflictDirty.join(', ')}——待主仓提交/stash 后重新 apply 只应用剩余文件，或确认放弃后 cleanup --force`
            ]);
          } else {
          // 重叠拦截：只有与本次变更同文件的未提交改动才无法安全 apply（列重叠文件，非全部脏文件）
          const rescueDirty = computeRescueDirtyFiles(projectRoot);
          result.rescueCommands = generateRescueCommands({
            changedFiles,
            dirtyFiles: rescueDirty,
            hashMismatchFiles: result.hashMismatchFiles,
            deletedFiles: result.deletedFiles,
            worktreePath,
            projectRoot,
          });
          result.errors.push(
            `主工作区以下未提交文件与本次 apply 的变更重叠，自动三方合并后仍冲突，无法安全应用：\n  ${conflictDirty.join('\n  ')}\n` +
            `请先提交或暂存这些改动，再重新 apply：\n  git add -A && git commit -m "..."   或   git stash\n` +
            `或 sillyspec worktree apply ${changeName} --stash-dirty（工具内置 stash→apply→恢复，保暂存区状态，SHA 兜底可审计）\n` +
            `或应用非重叠部分（重叠文件留在 worktree，主仓干净后重新 apply 只补剩余）：\n  sillyspec worktree apply ${changeName} --skip-overlap\n` +
            (result.rescueCommands.commands.length > 0 || result.rescueCommands.warnings.length > 0
              ? `或手动 rescue（旁路 git apply，逐文件 cp 安全子集；cp 后需手动 sillyspec worktree cleanup ${changeName}）：\n` +
                result.rescueCommands.commands.map(c => `  ${c}`).join('\n') +
                (result.rescueCommands.warnings.length > 0 ? '\n' + result.rescueCommands.warnings.map(w => `  ${w}`).join('\n') : '') +
                `\n  （共 ${result.rescueCommands.cpFileCount} 个可安全 cp，${result.rescueCommands.excludedCount} 个被排除）\n`
              : '')
          );
          if (!checkOnly) return result; // checkOnly 收集不短路（一次报全）；真实 apply 短路
          }
        } else {
          // 无关脏文件放行（只校验重叠文件）：--3way 若因 autocrlf 报 does not match index 会被
          // step7 catch 回滚（交集空前提下无损，见上注释），stash 后重试即可——不再硬挡 rescue 手动路径
          // （ql-20260915-001 修复①：dirtyFiles 已剔除本次合并写回面，剔除后为空 = 探针命中的
          // 全是本 apply 自身 staged 产物——不打「0 个无关文件」的空警告）
          if (dirtyFiles.length > 0) {
            result.warnings = (result.warnings || []).concat([
              `主工作区有 ${dirtyFiles.length} 个与本次 apply 无关的未提交文件，已放行（只校验重叠文件）：` +
              `${dirtyFiles.slice(0, 5).join(', ')}${dirtyFiles.length > 5 ? ' 等' : ''}` +
              `——若 apply --3way 因 CRLF/autocrlf 报 does not match index，可 git stash 后重试`
            ])
          }
        }
      }
    }

    // --- 5. 校验：主工作区文件 base hash 一致 ---
    // 5a. 检查主工作区是否有未 commit 的脏文件（会影响 apply）
    const mainDirtyRaw = gitQuiet(projectRoot, ['diff', '--name-only', 'HEAD']);
    const mainDirtyFiles = mainDirtyRaw ? mainDirtyRaw.split('\n').filter(Boolean) : [];
    if (mainDirtyFiles.length > 0) {
      // 如果脏文件和本次 apply 的文件有交集 → 报错
      const conflictDirty = mainDirtyFiles.filter(f => changedFiles.includes(f));
      if (conflictDirty.length > 0) {
        // --skip-overlap 同款剔除（4.5 过滤后此处残余多为 staged 口径差集，防御性同处理）
        if (skipOverlap && !checkOnly) {
          const skipSet5a = new Set(conflictDirty);
          for (const f of conflictDirty) {
            if (!result.skippedOverlapFiles.includes(f)) result.skippedOverlapFiles.push(f);
          }
          changedFiles = changedFiles.filter(f => !skipSet5a.has(f));
          result.changedFiles = changedFiles;
          result.deletedFiles = deletedFiles.filter(f => !skipSet5a.has(f));
          result.hashMismatchFiles = (result.hashMismatchFiles || []).filter(f => !skipSet5a.has(f));
          if (changedFiles.length === 0) {
            result.errors.push(
              `--skip-overlap：变更文件全部与主仓未提交改动重叠，无可应用子集：\n  ${conflictDirty.join('\n  ')}\n` +
              `请先提交/stash 主仓改动后重试，或 sillyspec worktree apply ${changeName} --stash-dirty（工具内置 stash→apply→恢复，保暂存区状态，SHA 兜底可审计）。`
            );
            return result;
          }
          result.warnings = (result.warnings || []).concat([
            `--skip-overlap（5a 口径）：再剔除 ${conflictDirty.length} 个重叠文件：${conflictDirty.join(', ')}`
          ]);
        } else {
        const rescueDirty5a = computeRescueDirtyFiles(projectRoot);
        result.rescueCommands = generateRescueCommands({
          changedFiles, dirtyFiles: rescueDirty5a, hashMismatchFiles: result.hashMismatchFiles,
          deletedFiles: result.deletedFiles, worktreePath, projectRoot,
        });
        result.errors.push(
          `主工作区有以下未 commit 的变更，会影响 apply：\n  ${conflictDirty.join('\n  ')}\n请先 commit 或 stash 这些变更。` +
          `或应用非重叠部分：sillyspec worktree apply ${changeName} --skip-overlap` +
          (result.rescueCommands.commands.length > 0 || result.rescueCommands.warnings.length > 0
            ? `或手动 rescue（旁路 git apply，逐文件 cp 安全子集；cp 后需手动 sillyspec worktree cleanup ${changeName}）：\n` +
              result.rescueCommands.commands.map(c => `  ${c}`).join('\n') +
              (result.rescueCommands.warnings.length > 0 ? '\n' + result.rescueCommands.warnings.map(w => `  ${w}`).join('\n') : '') +
              `\n  （共 ${result.rescueCommands.cpFileCount} 个可安全 cp，${result.rescueCommands.excludedCount} 个被排除）\n`
            : '')
        );
        if (!checkOnly) return result; // checkOnly 收集不短路（一次报全）；真实 apply 短路
        }
      }
    }

    // 5b hashMismatch 计算已前移到 step3.5（Grill P0），见上

    // ── 合并感知包含清理（ql-20260921-010 修复，ql-20260921-009② 的晚置重接线）──
    // 4.5/4.5b 合并管线跑完之后、patch 生成/checkOnly 返回之前：对 changedFiles 残余面逐文件
    // 只读三方包含测试（merge(base, ours=主仓现状, theirs=worktree) clean 且===主仓现状 ⟺
    // 交付 delta 已全在主仓——差异纯属并行增量）。命中者剔出 changedFiles（面清：归档/清理门
    // 的「未 apply」判定不再误拦三方合并落地件），审计入 result.mergeContainedFiles。
    // 早于合并步做（009② 原形态）会抢占 EXCLUDE-DIRTY/MISMATCH 管线——mergedDirtyFiles 审计
    // 与合并写回被短路（apply-dirty-threeway 主仓红实证），故必须晚置。
    try {
      if (changedFiles.length > 0) {
        const containedFiles = detectDeliverableContained(
          { projectRoot, worktreePath, baseRef: deliverableBase }, changedFiles);
        if (containedFiles.length > 0) {
          const containedSet = new Set(containedFiles);
          changedFiles = changedFiles.filter(f => !containedSet.has(f));
          result.mergeContainedFiles = containedFiles;
          result.warnings = result.warnings || [];
          result.warnings.push(
            containedFiles.length + ' 个文件交付已包含于主仓当前内容（差异为并行会话增量，合并感知判定不计入未 apply 面）：' +
            containedFiles.slice(0, 5).join(', ') + (containedFiles.length > 5 ? ' 等' : ''));
        }
      }
    } catch { /* 包含判定异常 → 保守保留（宁误拦不误放） */ }

    // --- 6. checkOnly 模式：到此返回 ---
    if (checkOnly) {
      result.ok = true;
      return result;
    }

    // --- 7. 生成 patch 并 apply ---
    // 确定要包含在 patch 中的文件：有清单用「实际变更 ∩ 清单（pathMatches 容差）」，无清单用全部变更。
    // 口径与 classifyAllowListViolations 一致（坑 apply-glob-manifest-passes-check-but-not-patch）。
    const patchFiles = resolvePatchFiles(changedFiles, allowSet, hasAllowList);

    // 创建临时文件
    const tmpDir = mkdtempSync(join(tmpdir(), 'sillyspec-patch-'));
    const patchPath = join(tmpDir, 'apply.patch');
    result.patchPath = patchPath;

    try {
      // patch 以 Buffer 聚合：git diff --binary 对二进制/非 UTF-8 文件输出任意字节序列，
      // 按 utf8 string 拼接会破坏 NUL 字节成 U+FFFD → corrupt patch（git-helper.js git() 注释
      // 同款坑；worktree.js 的 diff 采集已是 encoding:'buffer' 正确写法）。
      const patchParts = [];

      // 分 tracked 变更和 untracked 新文件生成 patch
      // 批量化：一次 ls-tree（deliverableBase tree 中存在的文件）+ 一次 ls-files（index 中存在的文件）
      // 建集合，替代 per-file cat-file -e / ls-files --error-unmatch（原至多 2N spawn → 固定 2）。
      // 语义等价：cat-file -e deliverableBase:f 成功 ⟺ f 在 ls-tree deliverableBase 输出（getBlobHashMap key）；
      // ls-files --error-unmatch f 成功 ⟺ f 在 ls-files -- 输出。
      // tracked 判定用 deliverableBase（集合判定侧）
      const inTree = getBlobHashMap(worktreePath, deliverableBase, patchFiles);
      const inIndexList = patchFiles.length > 0
        ? (gitQuiet(worktreePath, ['ls-files', '--', ...patchFiles]) || '').split('\n').filter(Boolean)
        : [];
      const inIndex = new Set(inIndexList);
      const trackedFiles = patchFiles.filter(f => inTree.has(f) || inIndex.has(f));
      const trackedSet = new Set(trackedFiles);
      const untrackedPatchFiles = patchFiles.filter(f => !trackedSet.has(f));

      // tracked 文件：git diff patchBase（patch 生成锚点，默认 merge-base）
      // 数组形式，文件名逐个展开为独立 argv，不经 shell；
      // encoding:'buffer' 保留二进制补丁原样，timeout 放大到 60s 防大 diff 超时——原裸 execSync 无 timeout
      if (trackedFiles.length > 0) {
        patchParts.push(git(
          worktreePath,
          ['diff', '--binary', patchBase, '--', ...trackedFiles],
          { encoding: 'buffer', timeout: 60000 }
        ));
      }

      // untracked 新文件：git add 到 index，git diff --cached，然后 reset（均数组形式，文件名逐个展开）
      if (untrackedPatchFiles.length > 0) {
        git(worktreePath, ['add', '--', ...untrackedPatchFiles]);
        try {
          // encoding:'buffer' 保留二进制补丁原样，timeout 放大到 60s 防大 diff 超时
          patchParts.push(git(
            worktreePath,
            ['diff', '--binary', '--cached', '--', ...untrackedPatchFiles],
            { encoding: 'buffer', timeout: 60000 }
          ));
        } finally {
          // 重置 index（不保留 staged 状态）
          gitQuiet(worktreePath, ['reset', 'HEAD', '--', ...untrackedPatchFiles]);
        }
      }

      const patchContent = Buffer.concat(patchParts);
      if (patchContent.length === 0) {
        // patch 为空（清单中部分文件可能没实际变更）
        // --- db/*.sql 声明门·出口①（task-04 / FR-05）：空 patch 出口的 merge 写回面过门 ---
        //（写回批末 add 已先行，本出口唯一落盘面 = mergedDirtyFiles ∪ mergedMismatchFiles，
        //与下方 manifest files 同口径；门失败 → result.ok 不置 true，走既有 error 通道）
        const dbGateEmpty = checkDbScriptDeclarationGate({
          projectRoot, specBase: allowSpecBase, changeName,
          files: [...(result.mergedDirtyFiles || []), ...(result.mergedMismatchFiles || [])],
        })
        if (!dbGateEmpty.ok) { result.errors.push(dbGateEmpty.error); return result }
        if (dbGateEmpty.warning) result.warnings = (result.warnings || []).concat([dbGateEmpty.warning])
        result.ok = true;
        // apply-manifest（task-01 出口③变体）：4.5 三方合并全部消解重叠时，merge 写回面是
        // 本出口唯一落盘面——manifest 仍须覆盖（写回批末 add 已先行，指纹取 staged 态）。
        // ql-20260915-001 修复①：4.5b mismatch 前置合并同样可能消解全部 changedFiles（本出口
        // 另一来源），合并面并入 manifest files。
        const emptyPatchManifestFace = [...(result.mergedDirtyFiles || []), ...(result.mergedMismatchFiles || [])]
        if (emptyPatchManifestFace.length > 0) {
          try {
            const mf = writeApplyManifest({
              projectRoot, specBase: allowSpecBase, changeName,
              baseHash: deliverableBase, files: emptyPatchManifestFace, branch,
              deletedFiles: result.deletedFiles || [],
            });
            if (mf && mf.written) result.applyManifest = mf.file;
          } catch (e) {
            result.warnings = (result.warnings || []).concat([
              `apply-manifest.json 写入失败（不影响 apply 结果；doctor 漂移检测将按无 manifest 跳过）: ${(e.message || '').split('\n')[0]}`
            ]);
          }
        }
        // 坑 mixed-baseline-drift-hint（ql-20260915-004）：三方合并消解型成功出口的混合基线提示
        annotateCommittedDrift(result, { projectRoot, baseHash: deliverableBase, files: emptyPatchManifestFace });
        rmSync(tmpDir, { recursive: true, force: true });
        return result;
      }

      writeFileSync(patchPath, patchContent);

      // apply --check 预检失败不再拦截（--check 只测 clean apply，--3way 能处理 clean apply 失败的
      // 三路合并场景——主干已提交推进时 --check 恒失败但 --3way 可合）。故跳过 --check，直接试 --3way。

      // 回滚准备：记录 patch 涉及的 tracked 文件（--3way 冲突后需恢复 HEAD 版，不留半成品冲突标记）。
      // tracked 文件冲突 → git checkout -- <f> 还原；untracked 新建文件（--3way 不会对其冲突）不在回滚范围，
      // 但若 --3way 部分成功后冲突，已创建的新文件需删，故记录 untracked 集合。
      // 批 D-③：per-file cat-file N+1 spawn 改单次 ls-tree blob 哈希表（同 :1188 既有口径复用）
      const headBlobMap = getBlobHashMap(projectRoot, 'HEAD', patchFiles)
      const trackedPatchFiles = patchFiles.filter(f => headBlobMap.has(f));
      const newPatchFiles = patchFiles.filter(f => !trackedPatchFiles.includes(f));

      // apply --3way 正式应用（主干已提交推进时自动三路合并）
      try {
        git(projectRoot, ['apply', '--3way', patchPath], { timeout: 30000 });
      } catch (e) {
        // --3way 冲突（exit 1，工作区已留冲突标记）：回滚到 apply 前干净状态，不留半成品
        // FR-06：解析 git 原始 stderr 提取冲突文件列表（不静默吞掉）
        const rawStderr = e.message || '';
        const rollback = rollbackApply(projectRoot, trackedPatchFiles, newPatchFiles, rawStderr);
        // autocrlf 副作用单独点名：主仓无关未提交 dirty + CRLF 转换可触发 does not match index
        // （非文件内容冲突，交集空时 step4.5 已放行到这里）——回滚无损，stash 后重试即可
        if (/does not match index/i.test(rawStderr)) {
          result.errors.push(
            `apply --3way 失败（does not match index）：多为主仓未提交文件 + Windows autocrlf 的 CRLF 副作用触发，非文件内容冲突。\n` +
            `已回滚工作区到 apply 前状态（无损，无关未提交文件未受影响）。\n` +
            `处理：git stash 后重试 sillyspec worktree apply ${changeName}（手工 stash 记下 git stash list 的 SHA——pop 失败时兜底），或 --merge 兜底，或 --stash-dirty 由工具自动 stash→apply→恢复。`
          );
          if (rollback.error) result.warnings = (result.warnings || []).concat([`回滚警告: ${rollback.error}`]);
          return result;
        }
        const _leftoverNote = Array.isArray(rollback.leftovers) && rollback.leftovers.length > 0
          ? `\n⚠️ 回滚完整性自证：${rollback.leftovers.length} 个文件二次还原后仍有残留（${rollback.leftovers.join(', ')}）——工作区并非完全回滚前状态，后续操作请先核对 git status。`
          : '';
        result.errors.push(
          `apply --3way 冲突：以下文件与主干「已提交」推进重叠，无法自动合并：\n` +
          `  ${rollback.conflicts.length > 0 ? rollback.conflicts.join('\n  ') : '(未能获取冲突文件列表)'}\n` +
          `已回滚工作区到 apply 前状态（无半成品冲突标记）。${_leftoverNote}\n` +
          `可选：用 --merge 自动三方合并兜底（git merge sillyspec/${changeName}，会引入合并提交）：\n` +
          `  sillyspec worktree apply ${changeName} --merge\n` +
          `或手动解决后重试。`
        );
        if (rollback.error) result.warnings = (result.warnings || []).concat([`回滚警告: ${rollback.error}`]);
        return result;
      }

      // --- 7.1 db/*.sql 声明门·出口②（已随 verify 阶段退役——2026-11-26-verify-stage-retire
      // D-001 C3：db 声明/handover 门属 verify 收尾语义面，数据源 verify-result.md/
      // verify-facts.json 已停写；checkDbScriptDeclarationGate 现为退役空实现恒放行）。
      // 调用点保留以维持 apply 流程结构，行为恒 ok。
      const dbGateMain = checkDbScriptDeclarationGate({
        projectRoot, specBase: allowSpecBase, changeName,
        files: [...patchFiles, ...(result.mergedDirtyFiles || []), ...(result.mergedMismatchFiles || [])],
      })
      if (!dbGateMain.ok) { result.errors.push(dbGateMain.error); return result }
      if (dbGateMain.warning) result.warnings = (result.warnings || []).concat([dbGateMain.warning])

      result.ok = true;

      // --- 7.2 apply 成功尾声写 apply-manifest.json（task-01 / FR-02 / D-001@v1 后半）---
      // 三条成功出口之一（patch 主路径；含 4.5 三方合并写回后主流程继续至此的出口③）。指纹
      // 口径 = staged blob（git show :<path> 的 LF 规范态——apply --3way 隐含 --index 已暂存，
      // merge 写回批末 add 亦已先行）→ 与 doctor 漂移检测的 staged 态比对天然同基。files 面 =
      // patch 实际落盘集 ∪ 4.5 三方合并写回集（mergeDirtyFiles 已从 changedFiles 剔除，须并回）；
      // apply 删除的文件 staged/磁盘皆无，函数内自然跳过。fail-open：写失败不阻断 apply
      // （warning 留痕）。已存在则覆盖（重放 apply 以最新为准）。锁内（调用方 withMainRepoLock）。
      // manifestFace 提升到 try 外（坑 mixed-baseline-drift-hint ql-20260915-004：drift 提示
      // 在 manifest 写点后消费同面，try 内 const 出块即失域）
      const manifestFace = [...new Set([...patchFiles, ...(result.mergedDirtyFiles || []), ...(result.mergedMismatchFiles || [])])];
      try {
        // ql-20260915-001 修复①：mergedMismatchFiles（4.5b 前置合并写回面）与 mergedDirtyFiles
        // 同为 staged 落盘集，一并进 manifest 指纹面与提交复用 pathspec（缺列 = doctor 漂移检测
        // 盲区 + agent 按 pathspec 提交漏文件）
        const mf = writeApplyManifest({
          projectRoot, specBase: allowSpecBase, changeName,
          baseHash: deliverableBase, files: manifestFace, branch,
          deletedFiles: result.deletedFiles || [],
        });
        if (mf && mf.written) result.applyManifest = mf.file;
      } catch (e) {
        result.warnings = (result.warnings || []).concat([
          `apply-manifest.json 写入失败（不影响 apply 结果；doctor 漂移检测将按无 manifest 跳过）: ${(e.message || '').split('\n')[0]}`
        ]);
      }

      // 坑 mixed-baseline-drift-hint（ql-20260915-004）：patch 主路径成功出口的混合基线提示
      //（自身交付 staged 未提交 → baseHash..HEAD 即纯他者推进面，精确/变体命中均为真信号）
      annotateCommittedDrift(result, { projectRoot, baseHash: deliverableBase, files: manifestFace });

      // --- 7.5 提交复用 pathspec（坑 apply-commit-pathspec-sweep，2026-08-21 实证）---
      // apply 后主仓常混有无关未提交文件（他者会话/并行 quick），agent 习惯 `git add <目录>/`
      // 会把无关文件扫进暂存需手工剔除。落盘本变更精确 pathspec 供提交直接复用：
      // 文件 + result 字段（CLI 输出可照抄 git add -- … / 长清单用 --pathspec-from-file）。
      try {
        // ql-20260915-001 修复①：提交复用 pathspec 补并两个三方合并写回面（均为 staged 落盘、
        // 属本变更交付——缺列时 agent 按此 pathspec 提交会漏掉合并成果）
        const commitFiles = [...new Set([...patchFiles, ...(result.mergedDirtyFiles || []), ...(result.mergedMismatchFiles || [])])].sort().filter(Boolean);
        result.commitPathspec = commitFiles;
        const runtimeRoot = join(projectRoot, '.sillyspec', '.runtime');
        mkdirSync(runtimeRoot, { recursive: true });
        const pathspecFile = runtimeStatePath(runtimeRoot, `apply-pathspec-${changeName}.txt`);
        writeFileSync(pathspecFile, commitFiles.join('\n') + '\n');
        result.pathspecFile = pathspecFile;
      } catch { /* pathspec 落盘失败不影响 apply 结果 */ }

      // --- 8. 成功后自动 cleanup（失败不影响整体结果） ---
      // --skip-overlap 时先查 hasUnappliedChanges：跳过文件未落主仓 → 保留 worktree（不触发
      // cleanup 的拦截横幅吓人，主动判断 + 温和提示）；全部已落地（无跳过残留）才照常清理。
      // cleanup 返回值必须消费（坑 ghost-dir-junction-pierce，2026-08-23 实证：apply 后 partial
      // 残留被静默丢弃，用户以为已干净、人工 rm -rf 时穿透 junction 删主仓 node_modules）。
      // cleanup 返回值必须消费（坑 ghost-dir-junction-pierce）——实现提升为模块级 consumeCleanupResult，
      // 与无变更早退 / applyByMerge 成功路径三处共用
      const consumeCleanup = (cr) => consumeCleanupResult(cr, result)
      try {
        if (skipOverlap) {
          const unapplied = wm.hasUnappliedChanges(changeName);
          if (unapplied.hasChanges) {
            const pend = unapplied.changedFiles || [];
            result.warnings.push(
              `worktree 已保留（--skip-overlap 有未应用文件）：${pend.length} 个文件仍在 worktree` +
              `（${pend.slice(0, 5).join(', ')}${pend.length > 5 ? ' 等' : ''}）——主仓提交/stash 后重新 sillyspec worktree apply ${changeName} 只应用剩余文件，或确认放弃后 sillyspec worktree cleanup ${changeName} --force`
            );
          } else {
            consumeCleanup(wm.cleanup(changeName, { force: true }));
          }
        } else {
          consumeCleanup(wm.cleanup(changeName, { force: true }));
        }
      } catch (cleanupErr) {
        result.warnings = result.warnings || [];
        result.warnings.push(`cleanup 失败（不影响应用结果；Windows 手动清理先解 junction 再删，勿 rm -rf）: ${cleanupErr.message}`);
      }

      // --- 8.5 归档锚点回写（2026-10-12-close-trace-freeze-integrity FR-03）：worktree 内收口的
      // change-patch.json 记的是 worktree 本地 SHA，apply 重放/清理后主仓侧锚点改写——best-effort
      // 回写为可解析主仓锚（幂等；merge 路径提交已落主仓即刻生效，patch 路径 agent 提交前的
      // no-op 留给 doctor/patch-reanchor 补位；失败仅警告不阻断）。
      try {
        const reanchorBase = allowSpecBase || join(projectRoot, '.sillyspec');
        for (const cand of [join(reanchorBase, 'changes', changeName), join(reanchorBase, 'changes', 'archive', changeName)]) {
          if (!existsSync(join(cand, 'change-patch.json'))) continue
          const r = reAnchorChangePatch({ projectRoot, changeDir: cand, changeName });
          if (r.ok && r.noop) break
          if (r.ok && !r.noop) {
            console.log(`📦 归档锚点已回写主仓：${changeName} baseline/head → ${String(r.baseline).slice(0, 10)}/${String(r.head).slice(0, 10)}（change.patch 重冻结+sha256 重锚）`);
            break
          }
          result.warnings.push(`归档锚点回写未完成（${cand}）：${r.reason}——收口提交后可跑 sillyspec patch-reanchor --change ${changeName} 补位`);
          break
        }
      } catch (reErr) {
        result.warnings.push(`归档锚点回写异常（不影响应用结果）: ${reErr.message}`);
      }

    } catch (e) {
      // ENOBUFS 自动降级（坑 apply-spawnsync-enobufs，2026-08-22 实证：大 diff 的 binary patch
      // 超 maxBuffer 抛 ENOBUFS，此前只能 agent 手动 git merge 绕行）——git apply 路径走不通时
      // 自动落 applyByMerge（既有 --merge 兜底，语义同为三方合并）
      if (/ENOBUFS/i.test(String(e.message || e.code || ''))) {
        result.warnings = (result.warnings || []).concat(
          [`patch 生成超出进程缓冲区（ENOBUFS，超大 diff）——自动降级 git merge 路径应用`]
        );
        try {
          // keepConflicts:false——自动降级路径无人善后冲突状态，维持 abort 回滚干净态
          return applyByMerge(result, changeName, projectRoot, wm, { keepConflicts: false, specBase: allowSpecBase });
        } catch (mergeErr) {
          result.errors.push(`ENOBUFS 降级 merge 也失败: ${mergeErr.message}`);
          return result;
        }
      }
      result.errors.push(`patch 生成/应用异常: ${e.message}`);
      return result;
    } finally {
      // 清理临时目录
      try { rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }

    return result;
  } finally {
    // stash 恢复（含 --merge 早退 / 各拦截 return / 异常路径——finally 全覆盖，绝不遗漏）
    if (stashInfo) {
      const restored = restoreMainStash(projectRoot, stashInfo);
      // 恢复步冲突标记检出（FR-02 / dsh z2 实证：apply 输出声称 clean，主仓 tsc 才暴露 stash 冲突
      // 标记）——机械扫描命中即 fail-closed：错误入 result.errors（apply exit 非零），文件清单与
      // 处置指引已在恢复处打印。finally 内改写 result 对仍在返回中的同一对象生效。
      if (restored.conflictFiles && restored.conflictFiles.length > 0) {
        result.conflictMarkerFiles = restored.conflictFiles;
        result.errors.push(
          `--stash-dirty 恢复后检出 git 冲突标记（${restored.conflictFiles.length} 个文件，stash 条目已保留未丢弃）：\n  ${restored.conflictFiles.join('\n  ')}\n` +
          `逐文件解决冲突标记（<<<<<<< / ======= / >>>>>>>）后 git add，再手动 git stash drop；处置明细见上方恢复输出。`
        );
      }
    }
  }
}

// T2 task-03：声明 --target-branch 路由能力（index.js 接线门：未落地前拒绝静默走主仓 apply 路径）
applyWorktree.supportsTargetBranch = true;

/** git 冲突标记行首三形态（FR-02 / dsh z2 实证：stash 恢复留 `<<<<<<< Updated upstream` 类标记静默落地，主仓 tsc 才暴露）。
 *  行首锚定 + `<{7} `/`>{7} ` 带标签（git 冲突标签恒随标记出现）、`={7}` 独占行——文档正文中的
 *  示例标记（缩进/行中）不触发；CRLF 先归一再匹配。 */
const CONFLICT_MARKER_RE = /^<{7} .*$|^={7}$|^>{7} .*$/m;

/**
 * 机械扫描文件集的 git 冲突标记（FR-02）。
 * 只读；文件缺失/不可读跳过（stash 面里的已删文件不在扫描面）。限定调用方传入的文件集
 * （stash 面口径），不扫全仓——防把规范文档里描述冲突标记的示例文本误报。
 * @param {string} projectRoot
 * @param {string[]} files
 * @returns {string[]} 命中文件（相对 projectRoot 路径，原序）
 */
export function scanConflictMarkers(projectRoot, files) {
  const hits = [];
  for (const f of (Array.isArray(files) ? files : [])) {
    if (!f) continue;
    try {
      const text = readFileSync(join(projectRoot, f), 'utf8');
      if (CONFLICT_MARKER_RE.test(text.replace(/\r\n/g, '\n'))) hits.push(f);
    } catch { /* 已删/不可读——不在扫描面 */ }
  }
  return hits;
}

/**
 * --stash-dirty 的收尾恢复（applyWorktree finally 调用）。
 *
 * 语义（坑 apply-main-dirty-no-first-class / stash-pop-silent-noop，2026-08-24 用户反馈四期①②）：
 *   - 恢复用 `git stash apply --index`（保暂存区状态——普通 pop 会把 staged 降级为 unstaged）；
 *   - apply 成功后才 drop 本次条目，drop 后核验栈顶已非本 SHA（用户实证 stash pop 有静默不落地
 *     形态，退出码不可尽信）；
 *   - apply --index 冲突/异常 → stash 条目保留（git apply 失败不 drop），大字打印 SHA 兜底，
 *     绝不自动丢弃、绝不盲 pop 栈顶（并行外部操作可能插队，先按 SHA 校验栈顶归属）。
 *   - 恢复动作后机械扫描 stash 面冲突标记（FR-02 / dsh z2 实证：两级恢复的 --index 尝试可先落
 *     标记再失败、普通恢复可带着标记以 0 退出——git 退出码不可尽信）：命中 → 不 drop、打印文件
 *     清单与处置指引、返回 conflictFiles（调用方 fail-closed 进 errors 使 apply exit 非零）。
 * @param {string} projectRoot
 * @param {{ sha: string, marker: string }} stashInfo
 * @returns {{ conflictFiles: string[] }}
 */
export function restoreMainStash(projectRoot, { sha, marker }) {
  // 栈顶归属校验按 SHA（git stash list 行不含 SHA，须 rev-parse 对比）——防并行外部操作插队后误恢复他者条目
  const headSha = (gitQuiet(projectRoot, ['rev-parse', '--verify', 'stash@{0}']) || '').trim();
  if (headSha !== sha) {
    console.error(`⚠️ stash 恢复跳过：栈顶 stash@{0} 已非本次条目（本次 ${sha}，栈顶 ${headSha || '空'}）——可能被并行操作消费/弹出。若本次条目仍在栈中：git stash list 找 ${sha.slice(0, 8)} 后 git stash apply --index <该ref>`);
    return { conflictFiles: [] };
  }
  // stash 面文件清单（冲突标记扫描口径）：恢复动作前取（条目此刻必在栈顶）。
  // stash show 只列 tracked 面（--include-untracked 的第三 parent 不在内）——未跟踪文件
  // 恢复冲突走 already exists 报错路径（非标记形态），不在扫描面。
  let stashFace = [];
  try {
    stashFace = (gitQuiet(projectRoot, ['stash', 'show', '--name-only', 'stash@{0}']) || '')
      .split('\n').map((s) => s.trim()).filter(Boolean);
  } catch { /* 面取失败 → 空面，恢复报错路径兜底 */ }
  // 两级恢复：① apply --index（保暂存区状态）——但 apply 本身会把变更留在工作区未提交，stash 树是
  // 全量快照，--index 的合并对「stash 树内但未被 stash 改动的脏文件」（正是刚 apply 落地的文件）
  // 会报 local changes would be overwritten；② 退普通 apply（内容保真恢复，staged 扁平化为
  // unstaged——诚实降级并提示重 add）。两级都失败 → 保留条目 + SHA 兜底，绝不自动丢弃。
  let restored = null // 'index' | 'plain'
  try {
    git(projectRoot, ['stash', 'apply', '--index', 'stash@{0}'], { timeout: 60000 });
    restored = 'index';
  } catch (eIndex) {
    try {
      git(projectRoot, ['stash', 'apply', 'stash@{0}'], { timeout: 60000 });
      restored = 'plain';
      console.warn(`⚠️ 暂存区状态未能完整还原（apply --index 与本次 apply 落地的未提交变更互斥），已退普通恢复——内容保真，staged 文件被扁平化为 unstaged，如需请重新 git add。原因：${String(eIndex.message || eIndex).split('\n').slice(-2)[0] || eIndex}`);
    } catch (e) {
      // 恢复失败的现场也可能残留标记（--index 尝试先行落标记后抛错）——扫描补报，处置信息更完整
      const failConflicts = scanConflictMarkers(projectRoot, stashFace);
      console.error(`⚠️ stash 恢复失败（apply 冲突或异常）——stash 条目已保留（未丢弃），SHA 兜底：${sha}`);
      console.error(`   处理：git stash list 定位条目（marker 含 "${String(marker || '').slice(0, 50)}"）；解决工作区冲突后 git stash apply stash@{N} 重试或人工合并；确认无需后再 git stash drop。未跟踪文件若报 already exists，比对内容后手动处理。`);
      if (failConflicts.length > 0) {
        console.error(`   恢复失败但工作区已残留冲突标记（${failConflicts.length} 个文件）：${failConflicts.join('、')}——逐文件解决标记后 git add，再 git stash apply stash@{0} 重试`);
      }
      console.error(`   git 输出: ${String(e.message || e).split('\n').slice(0, 3).join('\n            ')}`);
      return { conflictFiles: failConflicts };
    }
  }
  // 恢复后机械扫描（FR-02）：命中 → 不 drop、fail-closed（git 退出码 0 ≠ 无标记，dsh z2 实证）
  const conflictFiles = scanConflictMarkers(projectRoot, stashFace);
  if (conflictFiles.length > 0) {
    console.error(`🚫 stash 恢复后检出 git 冲突标记（${conflictFiles.length} 个文件）——stash 条目保留未丢弃（SHA 兜底：${sha}），本次 apply 记为失败：`);
    for (const f of conflictFiles) console.error(`   - ${f}`);
    console.error(`   处置：逐文件解决冲突标记（<<<<<<< / ======= / >>>>>>> 段落二选一或手工合并）后 git add -- <文件>；或 git checkout -- <文件> 放弃恢复态后 git stash apply stash@{0} 重试；确认完成后手动 git stash drop stash@{0}。`);
    return { conflictFiles };
  }
  try {
    git(projectRoot, ['stash', 'drop', 'stash@{0}'], { timeout: 60000 });
    // 防静默不落地（用户实证②）：drop 后栈顶不得仍是本 SHA
    const headAfter = gitQuiet(projectRoot, ['rev-parse', '--verify', 'stash@{0}']);
    if (headAfter && headAfter.trim() === sha) {
      console.error(`⚠️ stash drop 未生效（栈顶仍为 ${sha}）——改动应已恢复，确认 git status 后手动 git stash drop stash@{0}`);
    } else {
      console.log(`✅ 主仓在途改动已恢复（${restored === 'index' ? 'apply --index 保留暂存区状态' : '普通恢复，内容保真'}）并清理 stash 条目：${sha}`);
    }
  } catch (e) {
    console.error(`⚠️ stash drop 失败（改动应已恢复）——手动 git stash drop stash@{0}（${sha}）：${e.message}`);
  }
  return { conflictFiles: [] };
}

/**
 * 回滚 --3way 冲突后的工作区到 apply 前状态（不留半成品冲突标记）。
 * tracked 文件：git checkout -- <f> 还原 HEAD 版（清除冲突标记）。
 * 新文件（apply 前不存在）：删除（--3way 可能部分创建）。
 * @param {string} projectRoot
 * @param {string[]} trackedFiles 主仓库 HEAD 已存在、patch 触及的文件
 * @param {string[]} newFiles apply 前不存在、patch 可能新建的文件
 * @param {string} [rawStderr] git apply 原始错误输出（FR-06：解析冲突文件列表）
 * @returns {{ conflicts: string[], error: string|null }} conflicts=冲突文件列表
 */
/**
 * apply 前置脏门三读（2026-11-30-git-read-failclosed FR-01/FR-05）：staged/unstaged/untracked
 * 各一次 gitRead（30s 读档超时），失败返回 { ok:false, error }（error 为首个 git 错误行）——
 * 调用方必须显式处置 !ok 报「脏面不可判定」，禁止折成空清单按无脏放行。
 * 排除规则与 computeBaselineHash 同口径（非交付物元数据/文档 churn 不算脏）。
 * @param {string} projectRoot
 * @returns {{ ok: true, hasUncommittedDirty: boolean } | { ok: false, error: string|null }}
 */
export function readApplyDirtyGate(projectRoot) {
  const exclude = ['--', '.', ':(exclude).sillyspec/', ':(exclude).claude/', ':(exclude)docs/', ':(exclude)CLAUDE.md', ':(exclude)AGENTS.md'];
  const reads = [
    gitRead(projectRoot, ['diff', '--cached', ...exclude]),
    gitRead(projectRoot, ['diff', ...exclude]),
    gitRead(projectRoot, ['ls-files', '--others', '--exclude-standard', ...exclude]),
  ];
  const failed = reads.filter((r) => !r.ok);
  if (failed.length > 0) {
    return { ok: false, error: failed.map((r) => r.error).filter(Boolean).join('；') || null };
  }
  return { ok: true, hasUncommittedDirty: reads.some((r) => r.value !== '') };
}

export function rollbackApply(projectRoot, trackedFiles, newFiles, rawStderr = '') {
  let error = null;
  // 2026-11-30-worktree-apply-rollback-selfcheck：patch 面 = tracked ∪ new（去重）。旧实现下方
  // 自证引用未声明 patchFiles → ReferenceError 被状态探测的 catch 吞掉 → 自证/二次还原死代码。
  const patchFiles = [...new Set([...trackedFiles, ...newFiles])];
  // 冲突文件来源：git status 探测 + stderr 解析（FR-06）
  let conflicts = [];

  // 1. git status 探测（工作区遗留的 UU/AA 标记）
  // 门禁读侧 fail-closed（2026-11-30-git-read-failclosed FR-04）：读失败 → 显式 warn（回滚
  // 还原可能未覆盖全部冲突文件），stderr 解析兜底保留——不再 `|| ''` 静默当无冲突。
  try {
    const unmerged = gitRead(projectRoot, ['diff', '--name-only', '--diff-filter=U']);
    if (!unmerged.ok) {
      console.warn(`⚠️ 冲突面不可判定（git 读失败：${unmerged.error || '未知错误'}）——回滚还原可能未覆盖全部冲突文件，请 git status --diff-filter=U 自查`);
    } else {
      conflicts = unmerged.value.split('\n').filter(Boolean);
    }
  } catch {}

  // 2. 解析 git apply stderr（FR-06）：提取冲突文件列表
  let stderrConflicts = [];
  if (rawStderr) {
    try {
      // 匹配模式：
      // - error: patch failed: <file>:<line>
      // - error: <file>: does not exist in index
      // - CONFLICT (modify/delete): <file>
      // - error: <file>: already exists in working directory
      // - <file>: patch does not apply
      // 容错：Windows 路径正斜杠、CRLF、引号包裹
      const patterns = [
        /error:\s+patch\s+failed:\s+(.+?)(?::\d+)?$/m,
        /error:\s+(.+?):\s+does\s+not\s+exist\s+in\s+index$/m,
        /CONFLICT\s+\([^)]+\):\s+(.+?)$/m,
        /error:\s+(.+?):\s+already\s+exists/im,
        /(.+?):\s+patch\s+does\s+not\s+apply$/m
      ];

      for (const pat of patterns) {
        const match = rawStderr.match(pat);
        if (match) {
          let file = match[1].trim();
          // 去除引号（git 有时给文件名加引号）
          file = file.replace(/^['"]|['"]$/g, '');
          // 统一路径分隔符（Windows 混用 \ 和 /）
          file = file.replace(/\\/g, '/');
          if (file && !stderrConflicts.includes(file)) {
            stderrConflicts.push(file);
          }
        }
      }
    } catch (parseErr) {
      // 解析失败静默忽略，不影响原有流程（FR-06 容错要求）
    }
  }

  // 3. 合并去重
  conflicts = [...new Set([...conflicts, ...stderrConflicts])];

  // 4. 双源皆空：错误信息附原始 stderr 尾部（截 800 字符）
  if (conflicts.length === 0 && rawStderr) {
    const tail = rawStderr.length > 800 ?
      '\n  ...（前略）...\n  ' + rawStderr.slice(-800) :
      '\n  ' + rawStderr;
    error = (error ? error + '\n' : '') + `原始 git apply 错误：${tail}`;
  }
  // 回滚 tracked 文件到 HEAD（强制从 HEAD 还原——--3way 冲突标记同时污染工作区和 index，
  // `checkout -- f` 从 index 还原会拿到冲突版，必须 `checkout HEAD -- f` 才能还原干净）。
  // 批量化（2026-11-30-apply-batch-git FR-03）：chunkPaths 分块 + 坏块回退逐文件聚合 error
  // （旧逐文件 catch 实为死代码——gitQuiet 永不抛，失败静默；safeGit 形态真实聚合）。
  const rollbackRes = checkoutFilesBatched(projectRoot, 'HEAD', trackedFiles);
  if (rollbackRes.errors.length > 0) {
    error = (error ? error + '; ' : '') + rollbackRes.errors.join('; ');
  }
  // 删除 --3way 可能新建的文件（apply 前不存在）
  for (const f of newFiles) {
    try {
      const p = join(projectRoot, f);
      if (existsSync(p)) unlinkSync(p);
    } catch (e) { error = (error ? error + '; ' : '') + `delete ${f}: ${e.message}`; }
  }
  // 兜底：若 index 处于 unmerged 状态，重置 index（不影响工作区已还原的文件）
  try { gitQuiet(projectRoot, ['reset', '--quiet']); } catch {}
  // 回滚完整性自证（2026-10-15-zcode-engine-appserver apply 实证：回滚声明后仍有 3 文件残留
  // dirty——「已回滚」措辞与工作区实态不符，残段会以「未 commit 变更」形态阻断后续 apply）。
  // patch 涉及文件逐个复核 status；残留则二次还原（checkout HEAD / 删新建），仍残留如实降级措辞。
  let leftover = [];
  try {
    const st = gitQuiet(projectRoot, ['status', '--porcelain', '--', ...patchFiles]) || '';
    leftover = st.split('\n').map(l => l.trim()).filter(Boolean).map(l => l.slice(3).replace(/^"|"$/g, '').replace(/\\/g, '/'));
  } catch { /* status 失败 → 不追加验证（保持旧行为） */ }
  if (leftover.length > 0) {
    for (const f of leftover) {
      try {
        if (trackedFiles.includes(f)) gitQuiet(projectRoot, ['checkout', 'HEAD', '--', f]);
        else { const p2 = join(projectRoot, f); if (existsSync(p2)) unlinkSync(p2); }
      } catch (e2) { error = (error ? error + '; ' : '') + `二次还原 ${f}: ${e2.message}`; }
    }
    // 复核
    try {
      const st2 = gitQuiet(projectRoot, ['status', '--porcelain', '--', ...patchFiles]) || '';
      leftover = st2.split('\n').map(l => l.trim()).filter(Boolean).map(l => l.slice(3).replace(/^"|"$/g, '').replace(/\\/g, '/'));
    } catch { /* 保持 leftovers */ }
  }
  return { conflicts, error, leftovers: leftover };
}

/**
 * merge 前预对齐 baseline 并行文件到 main 版（D-002@v1 / task-02）。
 *
 * 背景：baseline checkpoint 把 execute 启动时主仓 dirty 的并行会话文件快照进了 worktree 分支
 * （worktree.js _createBaselineCheckpoint）。apply --merge 时主仓常已把这批文件推进（并行会话
 * 落了 commit），分支侧旧快照与 main 新版在 merge-base 两侧同改同一文件 → merge 冲突。预对齐在
 * merge 前把这批文件 checkout 成 main 版并提交到分支，使三方合并对该文件 ours == theirs，
 * 消除冲突主因。
 *
 * 过滤集（四条件全满足才对齐；任一不满足跳过该文件）：
 *   a. baseline checkpoint 文件集（已提交口径）：git diff --name-only <baseHash>..<baselineCommit>
 *      ——不用 result.changedFiles（工作区口径且已过滤基础设施文件）
 *   b. ∩ main 已推进集：git diff --name-only <merge-base>..<main HEAD>
 *      （merge-base = 分支与 main HEAD 的最近公共祖先）
 *   c. ∖ 分支已变更集：git diff --name-only <baselineCommit>..<branch> 含该文件（本变更交付，不动）
 *   d. ∖ worktree 工作区 dirty 集：git status --porcelain -- <file> 非空（未提交改动会被 checkout 覆盖）
 *   另排除「main HEAD 与分支 tip 内容已一致」的文件（对齐无意义，且防 nothing-to-commit 空提交）。
 *
 * 执行 cwd：checkout/commit 在 worktreePath（改的是 worktree 分支的 index+工作区）；mainHead /
 * merge-base 锚点在 projectRoot 读取。merge 本身仍在 projectRoot（applyByMerge 原逻辑不动）。
 *
 * 降级（不阻断）：不适用场景（无 baseline checkpoint / 非 worktree 模式（in-place 的 worktreePath
 * 就是主工作区，在其上 commit 等于绕过验收污染 main；native-worktree 是外部隔离环境）/ worktree
 * 目录丢失 / worktree HEAD ≠ 分支 tip（checkout+commit 会落错分支，merge 的却是 meta.branch））
 * 静默跳过；任一 git 步骤失败 → best-effort 回滚已 checkout 文件 + console.warn + result.warnings
 * → 调用方走原 merge 路径（降级不阻断，D-002@v1 约束③）。
 *
 * @param {object} p
 * @param {object} p.meta - worktree meta（baseHash / baselineCommit / worktreePath / mode）
 * @param {string} p.branch - 将被 merge 的分支名（meta.branch）
 * @param {string} p.projectRoot - 主仓库根（merge 的执行侧）
 * @param {object} p.result - applyWorktree 的 result（预对齐信息写入 result.warnings，可追溯，约束④）
 * @returns {{ aligned: string[], commit: string|null }} aligned=本次对齐的文件（空数组=未对齐）
 */
/**
 * merge 前自动 commit worktree 未提交交付物（坑 apply-merge-uncommitted-noop，2026-08-28 实证：
 * 子代理默认不 commit，分支 tip 只有 baseline checkpoint → git merge 空转「Already up to date」/
 * --no-ff 空合并，交付零落地，落地校验报错后只能手工 cherry-pick/cp 补救）。
 * 默认 patch 路径本就能吃未提交内容（git diff <base> 到工作区）；只有 --merge/降级 merge 路径
 * 只看已提交——在此补上衔接。与 preAlignBaselineToMain 同款 pathspec commit（坑
 * git-commit-sweeps-prestaged：不扫入其他 staged 改动）。
 *
 * best-effort：commit 失败只 warning，交由下方落地校验兜底报错（不劣于原行为）。
 * @returns {{ committed: string[], skipped: boolean, shortHash: string|null }}
 */
function autoCommitWorktreeWip({ meta, result, changeName }) {
  const out = { committed: [], skipped: true, shortHash: null };
  const worktreePath = meta?.worktreePath;
  if (!worktreePath || !existsSync(worktreePath)) return out;
  if (meta.mode && meta.mode !== 'worktree') return out;

  // 未提交交付物 = tracked-modified（vs HEAD）∪ untracked，过 filterDeliverableFiles（排 meta.json/.sillyspec）
  let wip = [];
  try {
    const modRaw = gitQuiet(worktreePath, ['diff', '--name-only', 'HEAD']);
    const untrackedRaw = gitQuiet(worktreePath, ['ls-files', '--others', '--exclude-standard']);
    wip = filterDeliverableFiles([
      ...new Set([...(modRaw || '').split('\n'), ...(untrackedRaw || '').split('\n')].filter(Boolean)),
    ]);
  } catch { return out; }
  if (wip.length === 0) return out;

  try {
    git(worktreePath, ['add', '-A', '--', ...wip]);
    try {
      git(worktreePath, ['commit', '--no-verify', '-m',
        `sillyspec: auto-commit worktree WIP (${wip.length} files, apply --merge)`, '--', ...wip]);
    } catch {
      // 仓级 git 身份缺失时 commit 拒绝——补 -c 身份重试一次（worktree 继承不到全局配置的形态）
      git(worktreePath, ['-c', 'user.name=sillyspec', '-c', 'user.email=sillyspec@apply.local',
        'commit', '--no-verify', '-m',
        `sillyspec: auto-commit worktree WIP (${wip.length} files, apply --merge)`, '--', ...wip]);
    }
    out.committed = wip;
    out.skipped = false;
    out.shortHash = gitQuiet(worktreePath, ['rev-parse', '--short', 'HEAD']);
    result.warnings = result.warnings || [];
    result.warnings.push(
      `worktree 有 ${wip.length} 个未提交交付文件（子代理未 commit），已在分支自动 commit` +
      `${out.shortHash ? `（${out.shortHash}）` : ''} 再 merge：${wip.slice(0, 5).join(', ')}${wip.length > 5 ? ' 等' : ''}`
    );
  } catch (e) {
    result.warnings = result.warnings || [];
    result.warnings.push(`worktree WIP 自动 commit 失败（merge 可能空转，落地校验将报未落地）：${(e.message || '').split('\n')[0]}`);
  }
  return out;
}

function preAlignBaselineToMain({ meta, branch, projectRoot, result }) {
  const pushWarning = (msg) => {
    result.warnings = result.warnings || [];
    result.warnings.push(msg);
  };

  // 不适用场景（非失败，静默跳过）
  if (!meta || !meta.baseHash || !meta.baselineCommit) return { aligned: [], commit: null };
  if (meta.mode && meta.mode !== 'worktree') return { aligned: [], commit: null };
  const worktreePath = meta.worktreePath;
  if (!worktreePath || !existsSync(worktreePath)) return { aligned: [], commit: null };
  const wtHead = gitQuiet(worktreePath, ['rev-parse', 'HEAD']);
  const branchTip = gitQuiet(projectRoot, ['rev-parse', branch]);
  if (!wtHead || !branchTip || wtHead !== branchTip) return { aligned: [], commit: null };

  const { baseHash, baselineCommit } = meta;
  const done = []; // 已 checkout 的文件（失败回滚用）
  try {
    // (a) baseline checkpoint 文件集（已提交口径；--no-renames：rename 退化为 D+A，两侧路径都进集）
    const baselineSet = new Set(
      (git(worktreePath, ['diff', '--no-renames', '--name-only', baseHash, baselineCommit]) || '')
        .split('\n').filter(Boolean)
    );
    if (baselineSet.size === 0) return { aligned: [], commit: null };

    // (b) main 已推进集（merge-base 后 main HEAD 的树差异；锚点拿不到 → 交原 merge，不算失败）
    const mainHead = git(projectRoot, ['rev-parse', 'HEAD']);
    const mergeBase = git(projectRoot, ['merge-base', branch, 'HEAD']);
    if (!mainHead || !mergeBase) return { aligned: [], commit: null };
    const mainAdvanced = new Set(
      (git(projectRoot, ['diff', '--no-renames', '--name-only', mergeBase, mainHead]) || '')
        .split('\n').filter(Boolean)
    );

    // (c) 分支已变更集（baselineCommit → 分支 tip 的已提交交付，不动）
    const branchChanged = new Set(
      (git(worktreePath, ['diff', '--no-renames', '--name-only', baselineCommit, branchTip]) || '')
        .split('\n').filter(Boolean)
    );

    // (d) worktree 工作区 dirty + 两侧 HEAD 同内容排除 → 最终对齐集。
    // 批量归因（2026-11-30-apply-batch-git FR-04）：循环前一次取 dirty 集与 main↔branch 差异集，
    // 替代循环内逐文件 status/diff（每文件两次 spawn）；判定结果与逐文件等价。
    const wtDirty = dirtyPathsBatched(worktreePath, baselineSet);
    const mainBranchDiff = new Set();
    for (const batch of chunkPaths(baselineSet)) {
      const d = gitRead(worktreePath, ['diff', '--no-renames', '--name-only', mainHead, branchTip, '--', ...batch]);
      if (!d.ok) {
        // 读失败按「有差异」保守处理？不——原语义 diff 为空=跳过对齐（不覆盖），读失败误判
        // 有差异只会多做一次内容相同的 checkout（幂等无害）；误判相同会漏对齐（merge 期冲突）。
        // 保守向取「跳过」（与判空同向），warn 留痕。
        console.warn(`⚠️ main↔branch 差异面不可判定（git 读失败：${d.error || '未知错误'}）——该批 ${batch.length} 个文件跳过对齐`);
        continue;
      }
      for (const l of d.value.split('\n')) {
        if (l) mainBranchDiff.add(l.trim().replace(/\\/g, '/'));
      }
    }
    const candidates = [];
    for (const f of baselineSet) {
      if (!mainAdvanced.has(f) || branchChanged.has(f)) continue;
      // dirty（checkout 会覆盖 worktree 未提交改动）→ 跳过该文件
      if (wtDirty.has(f)) continue;
      // main HEAD 与分支 tip 内容已一致 → 对齐无意义 + 防空提交
      if (!mainBranchDiff.has(f)) continue;
      candidates.push(f);
    }
    if (candidates.length === 0) return { aligned: [], commit: null };

    // 对齐：批量 checkout main 版（worktree 内执行，同时更新 worktree 分支的 index+工作区）。
    // 失败 → 外层 catch 降级回滚（done 只含成功文件，回滚面精确）。
    const alignRes = checkoutFilesBatched(worktreePath, mainHead, candidates);
    done.push(...alignRes.ok);
    if (alignRes.errors.length > 0) {
      throw new Error(alignRes.errors.join('; '));
    }
    // 显式 pathspec 提交：只提交对齐文件，不扫入 worktree 内其他 staged 改动（坑 git-commit-sweeps-prestaged）。
    // --no-verify：对齐 commit 与 baseline checkpoint 同性质（锚点非交付物，worktree.js _createBaselineCheckpoint
    // 同款处理）——项目 pre-commit hook（如 husky lint+全量测试）会把预对齐拖成分钟级甚至失败降级。
    git(worktreePath, [
      'commit', '--no-verify', '-m',
      `sillyspec: align baseline files to main (pre-merge, ${done.length} files)`,
      '--', ...done,
    ]);
    const shortHash = gitQuiet(worktreePath, ['rev-parse', '--short', 'HEAD']);
    pushWarning(
      `merge 前预对齐 ${done.length} 个 baseline 并行文件到 main 版` +
      `${shortHash ? `（align commit ${shortHash}）` : ''}：${done.join(', ')}`
    );
    return { aligned: done, commit: shortHash };
  } catch (e) {
    // 降级：任一步失败 → best-effort 回滚已 checkout 文件（checkout <branchTip> -- f 还原 index+工作区）
    checkoutFilesBatched(worktreePath, branchTip, done); // best-effort，回滚错误不叠加（原 gitQuiet 静默同款）
    const msg = `baseline 预对齐失败，已跳过（降级走原 merge 路径）：${(e.message || '').split('\n')[0]}` +
      (done.length > 0 ? `；已回滚 ${done.length} 个已 checkout 文件` : '');
    console.warn(`⚠️  ${msg}`);
    pushWarning(msg);
    return { aligned: [], commit: null };
  }
}

/**
 * baseline 漂移时的 merge 降级路径（D-001）。
 *
 * 当主工作区 baseline 在 execute 期间漂移、patch 无法干净应用时，用
 * `git merge sillyspec/<change>` 替代 patch apply（BRANCH_PREFIX='sillyspec/'，worktree.js:18）。
 * git merge 比 patch 鲁棒，能处理 baseline 漂移 + 潜在冲突。会引入合并提交
 * （D-002：与 worktree.md:84「patch 而非 merge 保持线性历史」架构决策的张力——
 * 仅作 --merge 显式 opt-in，不改变默认 patch 行为）。
 * merge 前先经 preAlignBaselineToMain 预对齐 baseline 并行文件到 main 版（D-002@v1 / task-02，失败降级走原 merge）。
 *
 * merge 冲突时不自动解决：git merge --abort 回滚到合并前状态 + 报冲突文件列表。
 *
 * @param {object} result - applyWorktree 的 result 对象（mutate 后返回）
 * @param {string} changeName
 * @param {string} projectRoot - 主仓库根
 * @param {object} wm - WorktreeManager 实例
 * @returns {object} result（merged=true 表示走了 merge 降级）
 */
// opts.keepConflicts（坑 merge-conflict-abort-no-chance，2026-08-23 实证：--merge 遇冲突直接
// abort 回滚，用户想手工解决只能自己重新 git merge——冲突现场与解决上下文全部丢失）：
//   true（显式 --merge 路径）→ 冲突时保留 merge-in-progress 现场 + 完整解决指引（编辑冲突 →
//     git add + git commit；或 git merge --abort 放弃）。worktree/分支/meta 本就保留。
//   false（ENOBUFS 自动降级路径，默认）→ 维持 abort——自动降级无人善后冲突状态，回滚到
//     干净态让用户显式重来更安全。
// opts.specBase（task-01，2026-09-14-apply-conflict-hardening）：applyWorktree 调用方透传的
//   spec 基准目录（平台模式 ctx.platformOpts.specRoot），成功尾声 writeApplyManifest 用；缺省
//   时函数内同链回退（指针 specRoot > 本地 .sillyspec）——外部直接调用零必填。
export function applyByMerge(result, changeName, projectRoot, wm, opts = {}) {
  const { keepConflicts = false, specBase } = opts;
  const meta = wm.getMeta(changeName);
  const changedFiles = result.changedFiles || [];
  // 用 meta.branch（native-worktree 模式分支名可能不是 sillyspec/<change>），不硬编码。
  const branch = meta.branch || `sillyspec/${changeName}`;

  // --- merge 前预对齐（D-002@v1 / task-02）：baseline 并行旧文件对齐 main 版，消除 merge 冲突主因 ---
  preAlignBaselineToMain({ meta, branch, projectRoot, result });

  // --- merge 前自动 commit 未提交交付物（坑 apply-merge-uncommitted-noop）：预对齐在前——
  // 它跳过 dirty 文件（不覆盖 WIP）且只提交对齐集；WIP commit 在后，两者不混提交 ---
  autoCommitWorktreeWip({ meta, result, changeName });

  // 坑 mixed-baseline-drift-hint（ql-20260915-004）：merge 前 HEAD = 纯他者推进面锚点——
  // merge 提交后 HEAD 含自身交付，drift 检测须以 preMergeHead 为推进面终点（防自污染误报）
  const preMergeHead = gitQuiet(projectRoot, ['rev-parse', 'HEAD']);

  try {
    git(projectRoot, ['merge', '--no-ff', branch], { timeout: 30000 });
  } catch (e) {
    // merge 失败两形态须区分（原实现混为一谈：dirty 拒绝启动也被当「冲突」报）：
    //   ① 未启动：主仓有会被合并覆盖的未提交改动，git 直接拒绝（无 MERGE_HEAD）——没有现场
    //      可保留也无需 abort，指引 commit/stash 或 --skip-overlap
    //   ② 真冲突：merge 已启动留 MERGE_HEAD + 冲突标记——keepConflicts 时保留现场供手工解决
    let conflictFiles = [];
    try {
      const cf = gitQuiet(projectRoot, ['diff', '--name-only', '--diff-filter=U']);
      conflictFiles = cf ? cf.split('\n').filter(Boolean) : [];
    } catch {}
    const mergeInProgress = gitQuiet(projectRoot, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']) !== null;
    if (!mergeInProgress) {
      result.errors.push(
        `git merge ${branch} 未执行成功——主仓有会被合并覆盖的未提交改动，git 拒绝启动合并（无冲突现场）。\n` +
        `git 输出: ${String(e.message || '').split('\n').slice(0, 3).join(' | ').slice(0, 300)}\n` +
        `请先 commit/stash 主仓改动后重试，或用 --skip-overlap 应用非重叠子集，或 sillyspec worktree apply ${changeName} --stash-dirty（自动 stash→apply→恢复，保暂存区状态，SHA 兜底）。`
      );
      return result;
    }
    if (keepConflicts) {
      // 保留冲突现场（显式 --merge）：主仓处于 merge-in-progress（MERGE_HEAD + unmerged index +
      // 冲突标记），用户可直接手工解决——解决前 git 操作受限由指引明示，sillyspec 主仓命令
      // （apply/cleanup 等）也会被 dirty/merge 状态挡住，属预期。
      result.errors.push(
        `git merge ${branch} 冲突，已在主仓保留冲突现场（未 abort）。冲突文件：\n` +
        (conflictFiles.length ? `  ${conflictFiles.join('\n  ')}\n` : `  (未能获取冲突文件列表——git diff --name-only --diff-filter=U 查看)\n`) +
        `手工解决：编辑上述冲突文件 → git add <file> → git commit 完成合并（worktree/分支已保留，解决后无需重跑 apply）。\n` +
        `放弃合并：git merge --abort 回到合并前状态后重试。注意：解决前主仓处于 merge 中状态，其他 sillyspec 主仓命令会被阻挡。`
      );
      return result;
    }
    try { gitQuiet(projectRoot, ['merge', '--abort']); } catch {}
    result.errors.push(
      `git merge ${branch} 冲突，请手动解决。冲突文件：\n` +
      (conflictFiles.length ? `  ${conflictFiles.join('\n  ')}\n` : `  (未能获取冲突文件列表)\n`) +
      `已执行 git merge --abort 回滚到合并前状态。`
    );
    return result;
  }

  // 落地校验：merge 报成功（exit 0）不代表交付物真进 main——
  // 分支可能只含 baseline checkpoint（子代理改动未 commit），merge 产生空内容合并，文件零落地。
  // 落地语义按文件类型分流：普通交付文件应存在于 main HEAD；删除/rename 源文件（absentAfterMerge）
  // 应「不存在」——原实现一律要求存在，含删除文件的变更 merge 成功也恒报失败（坑 apply-merge-deleted-misjudged）。
  // 任一未按预期落地 → 不 cleanup（fail-open：保留 worktree 唯一副本）。
  result.merged = true;
  const absentExpected = new Set(result.absentAfterMerge || []);
  const notLanded = changedFiles.filter(f => {
    const inHead = gitQuiet(projectRoot, ['cat-file', '-e', `HEAD:${f}`]) !== null;
    return absentExpected.has(f) ? inHead : !inHead;
  });
  if (notLanded.length > 0) {
    result.ok = false;
    result.errors.push(
      `git merge ${branch} 报成功，但 ${notLanded.length}/${changedFiles.length} 个交付文件未按预期落地 main HEAD` +
      `（分支可能只含 baseline checkpoint，子代理改动未 commit）。worktree 已保留（未 cleanup），` +
      `请用 git cherry-pick 或手动 cp 落地：\n  ${notLanded.join('\n  ')}`
    );
    return result;
  }

  // --- db/*.sql 声明门·出口③（task-04 / FR-05）：merge 成功出口——changedFiles（落地校验过
  // 的交付集）∪ 两个三方合并写回面（与下方 manifestFace 同口径）过同一门；门失败 →
  // result.ok 不置 true，走既有 error 通道。specBase 为 applyWorktree 透传值（可能 undefined，
  // 门函数内 projectRoot 兜底链）。---
  const dbGateMerge = checkDbScriptDeclarationGate({
    projectRoot, specBase, changeName,
    files: [...(result.changedFiles || []), ...(result.mergedDirtyFiles || []), ...(result.mergedMismatchFiles || [])],
  })
  if (!dbGateMerge.ok) { result.errors.push(dbGateMerge.error); return result }
  if (dbGateMerge.warning) result.warnings = (result.warnings || []).concat([dbGateMerge.warning])

  result.ok = true;
  // apply 成功尾声写 apply-manifest.json（task-01 出口②：applyWorktree 显式 --merge 与
  // ENOBUFS 自动降级两条提前 return 入口共用本成功出口）。merge 已 commit → staged 态 =
  // HEAD = 合并内容，指纹口径（git show :<path> LF 规范态）与 patch 路径同基；files 面 =
  // changedFiles（落地校验过的交付集）∪ mergedDirtyFiles（ENOBUFS 路径下 4.5 可能已写回）
  // ∪ mergedMismatchFiles（ql-20260915-001 修复①：4.5b 前置合并写回面，同口径并入），
  // merge 删除面 staged/磁盘皆无、函数内自然跳过。fail-open：写失败不阻断 merge（warning 留痕）。
  // manifestFace 提升到 try 外（坑 mixed-baseline-drift-hint ql-20260915-004：drift 提示在
  // manifest 写点后消费同面，try 内 const 出块即失域）
  const manifestFace = [...new Set([...(result.changedFiles || []), ...(result.mergedDirtyFiles || []), ...(result.mergedMismatchFiles || [])])];
  // 批量写入留痕（2026-09-17 用户反馈⑥②法证收口）：apply 是主仓面的批量写入（patch/merge
  // 落盘）——审计行记 时间/触发面/交付文件集/删除面（fail-open，specBase 与 manifest 同源）。
  try {
    const auditFace = manifestFace.slice(0, WRITE_AUDIT_FILE_CAP)
      .concat(manifestFace.length > WRITE_AUDIT_FILE_CAP ? [`…+${manifestFace.length - WRITE_AUDIT_FILE_CAP}`] : []);
    appendWriteAudit(specBase, { via: 'worktree-apply', change: changeName, files: auditFace, deleted: (result.deletedFiles || []).length, merge: true });
  } catch { /* 审计 fail-open */ }
  try {
    const mf = writeApplyManifest({
      projectRoot, specBase, changeName,
      baseHash: meta.baselineCommit || meta.baseHash, files: manifestFace,
      branch: meta.branch || `sillyspec/${changeName}`,
    });
    if (mf && mf.written) result.applyManifest = mf.file;
  } catch (e) {
    result.warnings = (result.warnings || []).concat([
      `apply-manifest.json 写入失败（不影响 merge 结果；doctor 漂移检测将按无 manifest 跳过）: ${(e.message || '').split('\n')[0]}`
    ]);
  }
  // 坑 mixed-baseline-drift-hint（ql-20260915-004）：merge 成功出口的混合基线提示（推进面
  // 终点 = preMergeHead，剥离本 merge 自身交付，保精确命中为真信号）
  annotateCommittedDrift(result, {
    projectRoot, baseHash: meta.baselineCommit || meta.baseHash,
    files: manifestFace, head: preMergeHead || 'HEAD',
  });
  try { result.mergeSummary = git(projectRoot, ['log', '--oneline', '-1']); } catch {}
  try {
    consumeCleanupResult(wm.cleanup(changeName, { force: true }), result);
  } catch (cleanupErr) {
    result.warnings = result.warnings || [];
    result.warnings.push(`cleanup 失败（不影响 merge 结果）: ${cleanupErr.message}`);
  }
  return result;
}

/**
 * 风险审计：评估 worktree 变更是否可以安全自动 apply
 *
 * 检查项：
 * 1. patch --check 通过
 * 2. 所有变更在 allowed_paths 内
 * 3. 主工作区 baseline 未变化
 * 4. 没有删除/重命名关键文件
 * 5. 没有改高风险文件（lockfile/migration/配置/入口）除非任务显式允许
 * 6. diff 规模没有异常膨胀
 *
 * @param {string} changeName
 * @param {{ cwd?: string }} opts
 * @returns {{
 *   decision: 'SAFE' | 'WARNING' | 'BLOCKED',
 *   changedFiles: string[],
 *   reasons: string[],
 *   warnings: string[],
 *   stats: { additions: number, deletions: number },
 *   rescueCommands?: object|null,
 *   deliveryTarget?: object|null,   // 契约增量（2026-12-18-master-worktree-delivery-routing / D-003@v1）：DeliveryTargetView 投影
 *                                   // （lane/parentId/childId/targetBranch/deliveryRoundId/roundState/readyForApply/alreadyIntegrated/
 *                                   //   defects/nextCommand/formalCommand）；integration_branch 另含 precheckRequired/precheckCommand；
 *                                   //   命令层预检后追加 precheck{ok,error,errors,conflicts,warnings,changedFiles,deletedFiles}。defect 时仍非 null。
 *   scale?: object|null             // 契约增量：classifyChangeScale 四类计数与 sources（只解释不门禁）；defect 早退为 null
 * }}
 * 签名保持同步（10 处调用点零回归）；decision 三态不变。按交付目标分流（task-05）：
 *   ordinary / bootstrap_direct → 原逻辑逐行不变（5000 行 BLOCKED / 2000 行 WARNING 保护原样）；
 *   integration_branch → 不走普通 checkOnly：规模仅 WARNING、alreadyIntegrated → SAFE、轮次未就绪 → BLOCKED、
 *   ready → 静态 WARNING + precheckRequired（目标分支预检由 index.js 命令层 async 执行后定夺）；
 *   defect → BLOCKED。rescueCommands 对 integration_branch / defect 恒 null。
 */
export function assessApplyRisk(changeName, { cwd } = {}) {
  const projectRoot = cwd || process.cwd();
  const reasons = [];
  const warnings = [];

  // ── 交付路径分流（2026-12-18-master-worktree-delivery-routing task-05 / D-003@v1）──
  // 签名保持同步（10 处调用点零回归）。lane 由 resolveDeliveryRouting 单源判定：
  //   defect → BLOCKED 禁 apply/cleanup；integration_branch → 不走普通 checkOnly（目标是集成分支，且守卫会拒），
  //   规模只作 WARNING，ready 时静态 WARNING + precheckRequired（目标分支预检在 index.js 命令层 async 执行）；
  //   ordinary / bootstrap_direct → 原逻辑零改动（5000 行保护原样），仅附加 scale 与 deliveryTarget。
  const assessRoutingSpecBase = resolveRoutingSpecBase({ cwd: projectRoot });
  let routing = null;
  try { routing = resolveDeliveryRouting({ specBase: assessRoutingSpecBase, cwd: projectRoot, changeName }); } catch { routing = null; }
  const lane = routing ? routing.lane : DELIVERY_LANE.DEFECT;
  const deliveryTarget = routing ? deliveryTargetView(routing) : null;
  if (lane === DELIVERY_LANE.DEFECT) {
    const dt = deliveryTarget ? deliveryTarget.defects.join('、') : 'identification_failed';
    reasons.push(`managed_relation_defect：${changeName} 的受管关系/交付目标账本异常（${dt}）——禁止 apply 与 cleanup；${routing ? routing.next : '请人工核实 master-ownership.json 与父包账本'}`);
    return { decision: 'BLOCKED', changedFiles: [], reasons, warnings, stats: { additions: 0, deletions: 0 }, statsSource: 'none', rescueCommands: null, deliveryTarget, scale: null };
  }
  if (lane === DELIVERY_LANE.INTEGRATION_BRANCH) {
    const wmR = new WorktreeManager({ cwd: projectRoot });
    const metaR = wmR.getMeta(changeName);
    let scaleR = null;
    try { scaleR = classifyChangeScale({ worktreePath: metaR?.worktreePath, diffBase: metaR?.baselineCommit || metaR?.baseHash || null, meta: metaR, scalePolicy: readWorktreePolicy(projectRoot).scale }); } catch { scaleR = null; }
    const dtR = { ...deliveryTarget, precheckRequired: false, precheckCommand: null, formalCommand: routing.formalCommand ?? null };
    const total = scaleR ? scaleR.additions + scaleR.deletions : 0;
    if (total > 5000) {
      const ln = (b) => (b ? b.additions + b.deletions : 0);
      warnings.push(`变更规模 ${total} 行（测试 ${ln(scaleR.test)} / 生成物 ${ln(scaleR.generated)} / 其他 ${ln(scaleR.other)} / 未分类 ${ln(scaleR.unclassified)}）——受管子包规模仅作审查依据，不阻断目标分支预检`);
    }
    if (!metaR || !metaR.worktreePath || !existsSync(metaR.worktreePath)) {
      reasons.push(`受管子包 ${routing.childId} 的 worktree 不在场（已 cleanup/误删？）——${routing.readyForApply ? '无法预检与交付；若已集成走父包 sync-main，否则联系父包重签轮次后重建' : routing.next}`);
      return { decision: 'BLOCKED', changedFiles: [], reasons, warnings, stats: { additions: total, deletions: 0 }, statsSource: 'numstat', rescueCommands: null, deliveryTarget: dtR, scale: scaleR };
    }
    if (routing.alreadyIntegrated) {
      reasons.push(`子包 ${routing.childId} 轮次 ${routing.deliveryRoundId} 已集成到 ${routing.targetBranch?.name}，无需 apply；后续走父包 sync-main/merge-to-main，工作树可回收`);
      return { decision: 'SAFE', changedFiles: [], reasons, warnings, stats: { additions: 0, deletions: 0 }, statsSource: 'numstat', rescueCommands: null, deliveryTarget: dtR, scale: scaleR };
    }
    if (!routing.readyForApply) {
      reasons.push(`轮次 roundState=${routing.roundState ?? 'none'}（deliveryRoundId=${routing.deliveryRoundId ?? '无'}）不可 apply --target-branch——禁止 apply 与 cleanup；${routing.next}`);
      return { decision: 'BLOCKED', changedFiles: [], reasons, warnings, stats: { additions: scaleR?.additions || 0, deletions: scaleR?.deletions || 0 }, statsSource: 'numstat', rescueCommands: null, deliveryTarget: dtR, scale: scaleR };
    }
    // ready：静态 WARNING，目标分支预检由命令层（async）执行后定夺
    dtR.precheckRequired = true;
    dtR.precheckCommand = routing.nextCommand?.argv ?? null;
    warnings.push(`受管子包 ${routing.childId} 待集成到 ${routing.targetBranch?.name}（repo=${routing.targetBranch?.repo} round=${routing.deliveryRoundId}）——待目标分支预检（只读，不写入）；预检通过后正式交付命令：sillyspec ${routing.formalCommand?.join(' ')}`);
    return { decision: 'WARNING', changedFiles: [], reasons, warnings, stats: { additions: scaleR?.additions || 0, deletions: scaleR?.deletions || 0 }, statsSource: 'numstat', rescueCommands: null, deliveryTarget: dtR, scale: scaleR };
  }
  const isBootstrapDirect = lane === DELIVERY_LANE.BOOTSTRAP_DIRECT;

  // 先跑 --check-only 模式的 applyWorktree 获取变更文件列表
  const checkResult = applyWorktree(changeName, { cwd: projectRoot, checkOnly: true });

  // applyWorktree(checkOnly) 已收集所有道（Gate1/3 不短路）——其 errors 纳入 reasons，
  // 继续跑 Gate2/4/6 一次报全（坑 worktree-execute-apply-friction 坑4：原此处提前 return 致逐道挤牙膏）。
  reasons.push(...checkResult.errors);
  if (checkResult.warnings?.length) warnings.push(...checkResult.warnings);

  const changedFiles = checkResult.changedFiles;

  if (changedFiles.length === 0) {
    // 无变更：若仍有 Gate 错误（如主区 dirty）则 BLOCKED，否则 SAFE
    if (isBootstrapDirect) warnings.push(`受管自举子包（bootstrapDirect）${routing.childId}：按原契约直合默认分支（assess/apply 与普通变更同款，含 5000 行保护）`);
    const _wm0 = new WorktreeManager({ cwd: projectRoot }); const _m0 = _wm0.getMeta(changeName);
    let _sc0 = null; try { _sc0 = classifyChangeScale({ worktreePath: _m0?.worktreePath, diffBase: _m0?.baselineCommit || _m0?.baseHash || null, meta: _m0, scalePolicy: readWorktreePolicy(projectRoot).scale }); } catch { _sc0 = null; }
    if (reasons.length > 0) {
      return { decision: 'BLOCKED', changedFiles: [], reasons, warnings, stats: { additions: 0, deletions: 0 }, statsSource: 'none', rescueCommands: checkResult.rescueCommands || null, deliveryTarget, scale: _sc0 };
    }
    return {
      decision: 'SAFE',
      changedFiles: [],
      reasons: ['无变更需要应用'],
      warnings,
      stats: { additions: 0, deletions: 0 },
      statsSource: 'none',
      rescueCommands: checkResult.rescueCommands || null,
      deliveryTarget,
      scale: _sc0
    };
  }

  // 解析 TaskCard allowed_paths（复用 plan-postcheck.parseAllowedPaths，消除内联重复实现漂移）
  const wm = new WorktreeManager({ cwd: projectRoot });
  const meta = wm.getMeta(changeName);
  const tasksDir = join(projectRoot, CHANGES_REL, changeName, 'tasks');
  const allowedPaths = new Set();
  if (existsSync(tasksDir)) {
    for (const tf of readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))) {
      for (const p of parseAllowedPaths(readFileSync(join(tasksDir, tf), 'utf8'))) {
        if (p) allowedPaths.add(p);
      }
    }
  }

  // design §6 标记为「顺带修复」的文件（坑 worktree-execute-apply-friction 坑1）：合规修预存债，
  // 不属任何 task 边界，assess 豁免 allowed_paths 严格校验（降级 warning），避免被迫 cherry-pick 绕过。
  // specBase 走指针/本地解析（2026-09-08 平台模式修复，与 resolveApplyAllowSet 同族）。
  // 归档回退（坑 apply-archived-evidence-recycled）：归档后补 apply 时变更目录已 rename，
  // design/tasks 从 changes/archive/<name>/ 读（与 resolveApplyAllowSet 同口径）。
  const assessSpecBase = _silentPointerSpecRoot(projectRoot) || join(projectRoot, '.sillyspec');
  const assessChangeDir = resolveActiveOrArchiveChangeDir(assessSpecBase, changeName);
  const designPath = join(assessChangeDir, 'design.md');
  const incidentalSet = new Set(
    parseFileChangeListDetailed(designPath).filter(e => e.incidental).map(e => e.path)
  );
  // review.json 声明偏差文件（坑 apply-undeclared-deviation-block）：与顺带修复同等待遇——
  // reviewer 声明（已过 git 证据校验）的执行期偏差豁免 allowed_paths 严格校验，降 warning 注明来源。
  // D-003@v1（task-03）后本豁免仅作用于 Gate2 的 allowed_paths 归属道——allow 面（design∪task
  // 清单∪linked）之外的外来声明已在 Gate1（applyWorktree 3b 相交过滤）被剔除拦截，assess 整体
  // 判定以 Gate1 收集的 errors 为准（BLOCKED）；两道口径不再重叠放行。
  const reviewDeclaredSet = new Set(collectReviewDeclaredFiles(projectRoot, changeName, { runtimeRoot: join(assessSpecBase, '.runtime') }).get('main') || []);

  // 检查 2: 变更在 allowed_paths 内（仅在 TaskCard 存在时）；顺带修复/review 声明文件豁免。
  // 匹配换 pathMatches（与 Gate1/plan-postcheck 同语义容差），消除原字面前缀弱匹配漂移。
  if (allowedPaths.size > 0) {
    const isIncidental = f => [...incidentalSet].some(ap => pathMatches(f, ap));
    const isReviewDeclared = f => [...reviewDeclaredSet].some(ap => pathMatches(f, ap));
    const outsideAll = changedFiles.filter(f => ![...allowedPaths].some(allowed => pathMatches(f, allowed)));
    const outsidePaths = outsideAll.filter(f => !isIncidental(f) && !isReviewDeclared(f));
    const exempted = outsideAll.filter(f => isIncidental(f));
    const reviewExempted = outsideAll.filter(f => !isIncidental(f) && isReviewDeclared(f));
    if (outsidePaths.length > 0) {
      reasons.push(`变更文件超出 allowed_paths：\n  ${outsidePaths.join('\n  ')}`);
    }
    if (exempted.length > 0) {
      warnings.push(`顺带修复文件（已豁免 allowed_paths，来源 design §6 标记）：${exempted.join(', ')}`);
    }
    if (reviewExempted.length > 0) {
      warnings.push(`review 声明偏差文件（已豁免 allowed_paths，来源 task review.json changedFiles，过 git 证据校验）：${reviewExempted.join(', ')}`);
    }
  }

  // 检查 4+5: 高风险文件模式
  const HIGH_RISK_PATTERNS = [
    /(^|\/)package-lock\.json$/,
    /(^|\/)pnpm-lock\.yaml$/,
    /(^|\/)yarn\.lock$/,
    /(^|\/)\.env($|\.)/,
    /(^|\/)docker-compose.*\.ya?ml$/,
    /(^|\/)Dockerfile$/,
    /migration[\w.-]*\.(sql|js|ts)$/i,
    /(^|\/).*entry.*\.(js|ts)$/i,
    /(^|\/)main\.(js|ts)$/i,
    /(^|\/)index\.(js|ts)$/i,
    /(^|\/)app\.(js|ts)$/i,
  ];
  const riskyFiles = changedFiles.filter(f => HIGH_RISK_PATTERNS.some(p => p.test(f)));
  if (riskyFiles.length > 0) {
    // 高风险文件只有在 allowedPaths 显式包含时才放行
    const trulyRisky = riskyFiles.filter(f => !
      [...allowedPaths].some(allowed => f === allowed)
    );
    if (trulyRisky.length > 0) {
      reasons.push(`高风险文件变更（未在 allowed_paths 中显式声明）：\n  ${trulyRisky.join('\n  ')}`);
    } else {
      warnings.push(`高风险文件变更（已在 allowed_paths 中声明）：${riskyFiles.join(', ')}`);
    }
  }

  // 检查 6: diff 规模异常（两档：>maxLines 行 BLOCKED；warnLines~maxLines 行 WARNING——正常规模 change
  // 常超 2000 行（如 +2368），单档硬拦把正常变更逼进 rescue cp 手动路径，见 ql-20260815-001 复盘）
  // 阈值来源（2026-12-23-execute-closeout-friction-fixes task-02）：local.yaml `worktree.scale.maxLines` /
  // `warnLines`（非负整数；缺省 5000 / 2000 与原硬编码逐字一致；0 = 显式关闭该档）——此前无 flag 无配置，
  // 5835 行合法大改（含大段测试/HTML）被一刀切 BLOCKED 只剩 --merge 提示。
  const wtPath = meta?.worktreePath;
  const diffBase = meta?.baselineCommit || meta?.baseHash;
  let additions = 0, deletions = 0;
  if (wtPath && diffBase) {
    let maxLines = 5000, warnLines = 2000;
    try {
      const scalePolicy = readWorktreePolicy(projectRoot).scale;
      if (Number.isInteger(scalePolicy?.maxLines) && scalePolicy.maxLines >= 0) maxLines = scalePolicy.maxLines;
      if (Number.isInteger(scalePolicy?.warnLines) && scalePolicy.warnLines >= 0) warnLines = scalePolicy.warnLines;
    } catch { /* 策略读取失败按缺省阈值（fail-safe：宁可误报 BLOCKED，不可误放行） */ }
    try {
      const shortstat = gitQuiet(wtPath, ['diff', '--shortstat', diffBase]);
      const insMatch = shortstat?.match(/(\d+) insertion/);
      const delMatch = shortstat?.match(/(\d+) deletion/);
      additions = insMatch ? parseInt(insMatch[1]) : 0;
      deletions = delMatch ? parseInt(delMatch[1]) : 0;
      if (maxLines > 0 && additions + deletions > maxLines) {
        reasons.push(`diff 规模异常（${additions} additions + ${deletions} deletions = ${additions + deletions} 行，超过 ${maxLines} 硬上限）`);
        if (maxLines === 5000) {
          // 缺省阈值下的合法大改指引（配置键已存在时不再重复提示缺省值）
          reasons.push(`确认属合法大改（如含大段测试 / 静态页 / 生成物）时：先跑 sillyspec worktree apply ${changeName} --check-only 只读预检（applyWorktree 本体无此门），再在 .sillyspec/local.yaml 的 worktree.scale.maxLines 调高阈值或置 0 关闭硬拦后重跑 assess`);
        } else {
          reasons.push(`阈值来自 .sillyspec/local.yaml 的 worktree.scale.maxLines=${maxLines}；可调高或置 0 关闭硬拦；先跑 sillyspec worktree apply ${changeName} --check-only 只读预检`);
        }
      } else if (warnLines > 0 && additions + deletions > warnLines) {
        const rangeLabel = warnLines === 2000 && maxLines === 5000 ? '2000~5000 区间放行为 WARNING' : `${warnLines}~${maxLines > 0 ? maxLines : '∞'} 区间放行为 WARNING`;
        warnings.push(`diff 规模偏大（${additions} additions + ${deletions} deletions = ${additions + deletions} 行，${rangeLabel}，请确认属正常变更规模）`);
      }
    } catch {}
  }

  // 判定
  let decision;
  if (reasons.length > 0) {
    decision = 'BLOCKED';
  } else if (warnings.length > 0) {
    decision = 'WARNING';
  } else {
    decision = 'SAFE';
  }

  // ordinary / bootstrap_direct 附加 scale 与 deliveryTarget（契约增量；既有字段与 decision 三态不变）
  if (isBootstrapDirect) warnings.push(`受管自举子包（bootstrapDirect）${routing.childId}：按原契约直合默认分支（assess/apply 与普通变更同款，含 5000 行保护）`);
  let scaleOut = null;
  try { scaleOut = classifyChangeScale({ worktreePath: meta?.worktreePath, diffBase: diffBase || null, meta, scalePolicy: readWorktreePolicy(projectRoot).scale }); } catch { scaleOut = null; }
  // statsSource（对抗审查返修 A gap4）：ordinary/bootstrap_direct 的 stats 来自 shortstat（原口径不变），integration_branch 来自 numstat（分类器同源，
  // 排除 .sillyspec/ 与 meta.json、二进制计 0）——消费方据此区分口径，不混比。
  return { decision, changedFiles, reasons, warnings, stats: { additions, deletions }, statsSource: 'shortstat', rescueCommands: checkResult.rescueCommands || null, deliveryTarget, scale: scaleOut };
}

/**
 * 格式化 execute run summary（人类可读）
 *
 * 只展示 CLI 真实掌握的信息，不声称知道 per-task 状态。
 * @param {object} opts
 * @param {string} opts.changeName - 变更名
 * @param {number} opts.stepsCompleted - 已完成步骤数
 * @param {number} opts.stepsTotal - 总步骤数
 * @param {string} opts.agentSummary - Agent 最终输出摘要
 * @param {string} [opts.cwd] - 项目根目录（默认 process.cwd()）
 * @returns {string} 格式化的 summary 文本
 */
export function formatExecuteSummary({ changeName, stepsCompleted, stepsTotal, agentSummary, cwd }) {
  const wm = new WorktreeManager({ cwd });
  const meta = wm.getMeta(changeName);
  const lines = [];

  const SEPARATOR = '─'.repeat(32);

  // --- Header ---
  lines.push(`Execute Summary`);
  lines.push(SEPARATOR);

  // --- Status ---
  if (!meta) {
    // worktree 不存在（可能已 cleanup 或没有用过 worktree）
    lines.push(`Status:     COMPLETED`);
    lines.push(`Steps:      ${stepsCompleted} / ${stepsTotal}`);
    lines.push(`Apply:      N/A`);
  } else {
    const hasBaseline = meta.baselineCommit != null;
    const wtExists = existsSync(meta.worktreePath);

    const applyStatus = wtExists ? 'pending' : 'applied';
    const baselineCount = meta.baselineFiles?.length || 0;
    const baselineStatus = hasBaseline
      ? `dirty (${baselineCount} baseline file${baselineCount === 1 ? '' : 's'} protected)`
      : 'clean';

    // Worktree 最终状态
    const mode = meta.mode || 'worktree';
    let worktreeStatus;
    if (mode === 'native-worktree') {
      worktreeStatus = 'kept (external worktree)';
    } else if (mode === 'in-place-fallback') {
      worktreeStatus = 'none (in-place)';
    } else if (!wtExists) {
      worktreeStatus = 'cleaned';
    } else {
      worktreeStatus = 'exists';
    }

    lines.push(`Status:     COMPLETED`);
    lines.push(`Steps:      ${stepsCompleted} / ${stepsTotal}`);
    lines.push(`Baseline:   ${baselineStatus}`);
    // Apply 行按交付目标分流（task-05）：受管子包已集成 → integrated；待集成 → pending target-branch；其余原样
    let applyLine = applyStatus;
    try {
      const r = resolveDeliveryRouting({ specBase: resolveRoutingSpecBase({ cwd }), cwd, changeName });
      if (r.lane === DELIVERY_LANE.INTEGRATION_BRANCH) {
        applyLine = r.alreadyIntegrated ? `integrated (${r.targetBranch?.name})` : `pending target-branch (${r.targetBranch?.name || 'branch missing'})`;
      } else if (r.lane === DELIVERY_LANE.DEFECT) {
        applyLine = `${applyStatus} (managed relation defect: ${r.defects.join(',')})`;
      }
    } catch { /* 判定异常回退原 Apply 行 */ }
    lines.push(`Apply:      ${applyLine}`);
    lines.push(`Worktree:   ${worktreeStatus}`);
  }

  // --- Changed files ---
  // 从主工作区 diff 获取（worktree 已 apply）或从 worktree diff 获取
  if (meta && existsSync(meta.worktreePath)) {
    // worktree 还在，用 baselineCommit 或 baseHash 做 diff
    try {
      const diffBase = meta.baselineCommit || meta.baseHash;
      // QUAL-01 收口：裸 execFileSync → git-helper git（stderr 由 helper stdio 配置吞掉，
      // 替代 `2>/dev/null`——Windows cmd.exe 无法解析该重定向，导致 Windows 上恒抛错→Changed Files 空）
      const filesRaw = git(meta.worktreePath, ['diff', '--name-only', diffBase], { timeout: 30000 });
      const files = filesRaw ? filesRaw.trim().split('\n').filter(Boolean) : [];
      if (files.length > 0) {
        lines.push(``);
        const maxShow = 10;
        const showFiles = files.slice(0, maxShow);
        const remain = files.length - maxShow;
        lines.push(`Changed Files (${files.length})`);
        showFiles.forEach(f => lines.push(`  ${f}`));
        if (remain > 0) {
          lines.push(`  ... ${remain} more`);
        }
      }
    } catch {}
  }

  // --- Agent Summary ---
  if (agentSummary) {
    lines.push(``);
    lines.push(`Agent Summary`);
    // 缩进每行，截断过长内容
    const maxLen = 200;
    const summary = agentSummary.length > maxLen
      ? agentSummary.slice(0, maxLen) + '...'
      : agentSummary;
    summary.split('\n').forEach(l => lines.push(`  ${l}`));
  }

  // --- Next ---
  lines.push(``);
  lines.push(`Next`);
  lines.push(`  → sillyspec run archive`);

  return lines.join('\n');
}
