---
author: qinyi
created_at: 2026-06-01T09:05:00
updated_at: 2027-01-01T14:46:00+08:00
---

# worktree
> 最后更新：2027-01-01
> 最近变更：2026-12-28-mm-t3-worktree-evidence（新模块 src/worktree-evidence.js 证据视图单源：resolveWorktreeBase/EVIDENCE_CONSUMERS + 统一交付过滤 classifyDeliverablePath/filterDeliverableFiles/isPlatformScaffold；meta 新字段 evidenceBase/evidenceBaseAudit/baseSetAudit；setBase 写前校验链 + 备份外移 `.runtime/worktree-backups/<change>/` + 审计；新增 setEvidenceBase 与 CLI --reason/--operator/--set-evidence-base）/ 2026-12-03-closeout-guidance-polish（git-helper.js 抛错版 `git()` 补 `opts.retryOnTimeout`——ETIMEDOUT 用 2× timeout 重试一次，默认 false 向后兼容，与 safeGit 既有选项同语义；消费方 checkpoint.js 写侧 CP_W）/ 2026-10-12-close-trace-freeze-integrity（FR-03 归档锚点回写：新模块 src/patch-reanchor.js `reAnchorChangePatch`——worktree 内收口的 change-patch.json 记 worktree 本地 SHA，apply 重放回主仓后悬空；按「提交主题含变更名」归属推导主仓锚点区间回写 baseline/head/scopeAudit.baseAnchor + change.patch 重冻结 + patchSha256 重锚，原锚降级 worktreeBaseline/worktreeHead 溯源；apply 成功尾声（8.5 步）best-effort 自动回写，doctor 归档完整性与顶层命令 `sillyspec patch-reanchor --change <名>` 补位；fail-closed：无归属提交/拓扑不一致/零重叠不改写）/ 2026-09-14-change-ownership-guards（放行相交过滤 D-003@v1：review 声明只承认与 allow 面相交文件，外来声明剔除进 violations + `result.reviewOverdeclaredFiles`；applyWorktree checkOnly 被归档收口门复用探测未 apply 交付面——接线见 runtime 卡）/ 2026-09-14-apply-conflict-hardening（merge 写回批末 git add + 三出口统一 writeApplyManifest + rescue # 指引行 + guard 相交预检三分支/--force/autoApply）/ ql-20260908-008（meta.json BOM 容错 + apply allowlist 平台模式读 specRoot——resolveApplyAllowSet/collectReviewDeclaredFiles 加 specBase/runtimeRoot 参 + 指针静默回退） / 2026-08-19-reopen-and-execute-batch-guard（W3 apply 锚点默认 merge-base + --base 回退 + 冲突列表 stderr 解析）/ 2026-08-16-state-split-fixes（#2 applyByMerge merge 前预对齐 baseline 并行文件：preAlignBase
> 模块路径：src/worktree.js, src/worktree-apply.js, src/worktree-evidence.js, src/worktree-delivery-routing.js, src/worktree-target-apply.js, src/worktree-deps.js, src/git-helper.js

## 职责
Git worktree 的创建、管理、变更应用与依赖供给 — 为 SillySpec 提供隔离且立即可构建的开发环境。

## 当前设计

worktree 模块提供基于 git worktree 的分支隔离机制，让每个变更在独立的工作树中开发，避免主工作区被污染。由三个文件组成：

**worktree.js** 核心是 `WorktreeManager` 类，管理 worktree 的完整生命周期。worktree 存放在 `.sillyspec/.runtime/worktrees/<change-name>/` 目录下，每个 worktree 对应一个 `sillyspec/<name>` 格式的分支。WorktreeManager 提供创建（create）、列出（list）、清理（cleanup）、查询元数据（getMeta）、健康检查（doctor）等操作。每个 worktree 附带一个 meta.json 文件记录分支名、基础提交、创建时间、依赖供给状态等元信息。

**worktree-apply.js** 提供 `applyWorktree()` 函数，负责将 worktree 中的变更安全地应用回主工作区。它执行冲突检测（检查主工作区和 worktree 是否修改了相同文件），支持仅检查模式（checkOnly）和实际应用模式。应用时使用 `git diff` 生成补丁并通过 `git apply` 应用。

**worktree-deps.js** 提供 `provisionDeps()` 依赖供给引擎。在 `create()` 的 baseline overlay 之后调用，让 worktree 立即可构建/测试：lockfile 一致时 junction/symlink 主 checkout 的 node_modules（瞬时零网络），否则按 `local.yaml` 的 `project.type` + lockfile 推断并执行 install。供给结果（depsStatus 等）写入 meta.json，供 execute 阶段的验证硬门读取。供给可失败，但失败状态可观测、可由 doctor 重试（doctor --fix 走 `_doctorReprovision`：先解 node_modules junction（**解链失败 fail-loud 阻断，不调 provisionDeps，D-002@v1**）再 `provisionDeps(force=true)` 强制重供，绕过 tryLink 幂等短路，修 deps-main-drift 等主仓 lockfile 漂移场景）。另导出 H1 `checkDepsFreshness(meta, wtPath, mainCwd)`，统一 doctor 与 execute 入口的 deps 新鲜度判定（status 含新增 `main-drift`）。`lockfileHash` 哈希前换行归一（CRLF/CR→LF）：Windows 主仓 CRLF 与 worktree 检出 LF 同内容同 hash，不误判 main-drift。重供给调用方（`gates.js enforceDepsGate` 的 --done 重供给、`stage.js ensureDepsFreshness` 的 execute 入口自检）在调 `provisionDeps` 前先 `unlinkNodeModulesLinks` 解 worktree node_modules 链接（in-place-fallback 跳过；解链失败 fail-loud 不供给），防 npm ci 经 junction 穿透洗残主仓 node_modules（2026-12-24-deps-gate-hash-unlink）。2026-12-24-deps-gate-hardening 续修：`depsError` 改为真实错误摘要（`extractInstallErrorLines` 提炼 npm error/ETARGET 行，不再塞 10KB npm warn）+ 完整输出落 `<mainCwd>/.sillyspec/.runtime/logs/deps-install-<ts>.log`；`provisionDeps` install 兜底前自检 `worktree/node_modules` 为链接即 fail-loud 拒绝（纵深防御）；`enforceDepsGate` 对非法 `depsStatus` 显式报错列合法值、不静默重供给；重供给失败写 `depsFailedAt`，`depsRetryCooldown` 10 分钟冷却窗口内 gates/stage 跳过重复供给并回显上次失败原因（成功清 `depsError`/`depsFailedAt`）。

**git-helper.js** 是统一公共 git 调用入口（safeGit + git + gitQuiet：execFileSync 数组形式不经 shell，统一带 `-c safe.directory=<cwd>` 与 `-C cwd` 前缀、默认 timeout 5s 可覆盖、默认 trim；读侧另有 `gitRead`（缺省 30s，返回 {ok,value}）与 `GIT_READ_TIMEOUT_MS`；`safeGit` 与 `git()` 均支持 `retryOnTimeout:true`——ETIMEDOUT 用 2× timeout 重试一次，非超时错误不重试，2026-12-03 起 git() 补齐与 safeGit 对称），worktree 链（worktree.js/worktree-apply.js 全部 git 调用）与 run 层（run/shared.js re-export）共用，消除两套实现口径分裂。2026-08-16 补录进 _module-map v2 paths，卡上原「待升 v2 补录 git-helper.js」needs_review 项闭环。

**worktree-evidence.js**（2026-12-28-mm-t3-worktree-evidence 新增）是「证据视图」单源：① 证据起点解析 `resolveWorktreeBase(meta, { consumer, authorized })`——默认返回原锚点链 `baselineCommit > actualBaseHash > baseHash`（`{ base, source }`），仅当 `consumer ∈ EVIDENCE_CONSUMERS`（当前白名单 `['verify-postcheck']`）且 `authorized === true` 且 `meta.evidenceBase` 为合法 40 位 sha 时返回 `evidenceBase`（非白名单 fail-closed）；apply/cleanup/交付基线路径绝不读 `evidenceBase`（结构隔离）。② 统一交付过滤单源 `classifyDeliverablePath` / `filterDeliverableFiles` / `isPlatformScaffold`——排除 `.sillyspec/changes/`、`.sillyspec/.runtime/`、`.sillyspec/quicklog/`、`meta.json`、`meta.json.bak-*` 备份模式与 platform 档工具脚手架；保留 `.sillyspec/docs/`、合法项目文档与未知语言文件；`worktree-apply.js` 的 `filterDeliverableFiles` / `classifyToolScaffold`（platform 档）与 `worktree.js` 的 `hasUnappliedChanges`/cleanup/doctor 交付面统一转调本模块。模块不 import worktree.js / worktree-apply.js（防环）。

## 对外接口（表格）

### src/worktree.js
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `isGitWorktreeSupported(cwd?)` | 检测当前环境是否支持 git worktree | `cwd?`（默认 process.cwd） |
| `WorktreeManager` (class) | worktree 生命周期管理器 | `constructor({ cwd, worktreeDir? })` |
| `WorktreeManager.getWorktreePath(changeName)` | 获取指定变更的 worktree 路径 | `changeName` |
| `WorktreeManager.getMeta(changeName)` | 读取 worktree 元数据（meta.json） | `changeName` |
| `WorktreeManager.create(changeName, { base? })` | 创建 worktree — 建分支、checkout、fetch+merge、baseline overlay、**依赖供给**、写 meta.json | `changeName, { base? }` |
| `WorktreeManager.list()` | 列出所有 worktree 及其状态 | — |
| `WorktreeManager.cleanup(changeName, { force? })` | 清理 worktree — 删除分支和工作目录；**fail-closed 保护（D-001@v1）：有未落主仓交付变更时返回 `result:'blocked'` 拒；**MASTER 受管子包未集成到集成分支时同拒并指路 `apply --target-branch`（`_managedChildCleanupHint`，2026-12-18-master-worktree-delivery-routing task-08 / D-004@v1；`--force` 显式授权保留并 warning 留痕；doctor --fix blocked 同 helper）**绝清理，需显式 `force:true` 绕过**（apply 后自动 cleanup 与 execute reset 内部自动传 force；用户显式清理遇 blocked 按提示先 apply 或 `--force`） | `changeName, { force? }` |
| `WorktreeManager.doctor({ fix?, staleHours?, changeName? })` | 健康检查（含 deps-missing/stale/failed/**deps-main-drift** + stale 活跃度判定、全 negatives 才 `stale` 可清理）+ 可选修复；`changeName` 非空时仅扫该变更（对齐 `enforceDepsGate` 的 `--change` 提示）；CLI `sillyspec worktree doctor --json` 输出 `{issues,fixed,unfixable}`（退出码走进程码，文档不含 exitCode）。**r4 D-022@v1 活跃态全量**（`_classifyStaleWorktree`，issues 报告与 `--fix` 清理前复核共用）：native-worktree → 进度库缺失/不可读 `stale-unknown-active` → 变更活跃且任一阶段状态 ∉ {completed}（in-progress/revising/waiting/pending/blocked/failed/stale）`stale-active` → 他人活跃所有权 `stale-owned-by-other` → delivered 未集成 `stale-delivered-unapplied` → 未提交交付改动/状态不可读 `stale-dirty` → 已提交未落仓 `stale-unapplied-commits` → 普通 `stale`（fixable:true）；`--fix` 清理前重新读 meta/目录/进度库/所有权/交付面，变化即 `unfixable` 记 `cleanup skipped (stale recheck)`；禁止仅凭创建时间清理 | `{ fix?, staleHours?, changeName? }` |
| `WorktreeManager.syncBase(changeName, { from, specBase?, repoKey?, expectTip? })` | 树内 merge 集成分支并刷新基线/syncedFrom；`(name, repo)` 二元组查找（同名多仓无 `--repo` → `repo_ambiguous_for_branch`）；`expectTip` 锁内前置不符抛 `precondition_tip_mismatch`（带 expected/actual）；CLI `worktree sync-base --repo/--expect-tip` 在主仓锁内调用 | `changeName, { from, specBase?, repoKey?, expectTip? }` |
| `apply --target-branch` 零交付证据与 `--json` 回执（src/worktree-target-apply.js；2026-12-18 r4 D-021@v1 / D-023@v1） | 零交付经 change-list 权威解析器核对 design 清单（`readFileListSection` 节边界 + `parseFileChangeListDetailed(keepSillyspecDocs:true, audit)` + apply 同款过滤）：design 缺失/不可读、节缺失、节空白、无法解析（`audit.unparsed`：无表头表格/编号列表/散文行）、声明交付、证据缺 → `zero_diff_no_evidence` 零写（解析失败 ≠ 合法空交付）；仅显式/占位「无」或仅非交付设施路径且证据在场允许 `noop:empty_delivery`；`--check-only` 同口径。CLI `worktree apply --json` 全路径单一 JSON（成功/结果面失败 `ok:false+error 机器码+errors[]≥1+expected/actual/mismatches+conflicts/命令级 `invalid_argument`/`change_ownership_denied`/`apply_lock_failed`/`multi_repo_context_failed`/`apply_exception`），stdout 不混文本（内部 console.log 改道 stderr），退出码失败 1 | 见 core-engine 卡 |
| `apply --target-branch` 多轮次交付（src/worktree-target-apply.js；2026-12-18 r3 D-018@v1） | 与 `applyToTargetBranch` 同源：锁内 `computeApplyDelivery` 统一 `patchBase`/候选路径/`changedFiles`/`deletedFiles`/`patchFiles`/交付集合；`patchBase` 取最新真实 integrated/priorRounds commit（sync-base 后 deliverableBase 已含旧轮次时用 deliverableBase）；候选路径仅当前改动 ∪ 历史 owned 路径 ∪ 未跟踪（禁止全树无界 diff）；覆盖撤销新增/恢复删除/恢复修改/纯撤销/兄弟同文件/sync-base/崩溃恢复/priorRounds 回退；交付集合 plumbing 前保存并与崩溃恢复 A/D/M 集合按 Git blob OID 核验 | 见 core-engine 卡 |
| `WorktreeManager.hasUnappliedChanges(changeName)` | 交付是否尚未落主仓；受管子包 `roundState=delivered` 且父账本 `integrated[]` 有同轮次记录 → 短路 `{hasChanges:false, reason:'integrated to <branch>'}`（已 apply 树可回收）；未 apply delivered 树仍保守保留 | `changeName` |
| `findMissingDeliverables({ worktreePath, branch, changedFiles })` | execute 阶段级核验（防空跑谎报，D-002@v1）：逐个核验交付文件存在于 worktree 分支 tree（`rev-parse --verify --quiet <branch>:<file>`）或 worktree 工作区，两处皆无 → `missing`；worktree 目录/分支不存在 → `checked:false`（调用方保守提示人工确认）；宽松非阻断，只返回结果由调用方决策 | `{ worktreePath, branch, changedFiles }` |

| `WorktreeManager.setBase(changeName, rev, { reason, operator?, session? })`（async） | 改写交付基线锚点（`baseHash`/`actualBaseHash` 同步 + `baseSetAudit` 追加）；写前校验链：`reason` 必填 → 目标树/meta → 变更归属（他会话活跃拒绝，ProgressManager.assertChangeOwnership）→ 实际 HEAD 与 meta 记录一致（actualBaseHash/分支 tip，漂移拒改）→ rev 可解析且是分支 HEAD 祖先（分支缺失/非祖先/探测失败 fail-closed）；备份外移 `<main>/.sillyspec/.runtime/worktree-backups/<change>/meta.json.bak-set-base-<ts>` + 同目录 `.audit.json`（追加式数组）。**CLI `sillyspec worktree meta <change> --set-base <rev> --reason <理由> [--operator <操作者>]`：`--reason` 必填** | `changeName, rev, { reason, operator?, session? }` |
| `WorktreeManager.setEvidenceBase(changeName, rev, { reason, operator?, session? })`（async） | 设置证据起点——复用同套写前校验链，只写 `meta.evidenceBase` / `evidenceBaseAudit`（不动 baseHash/actualBaseHash/baselineCommit）；CLI `sillyspec worktree meta <change> --set-evidence-base <rev> --reason <理由>`（与 `--set-base` 互斥） | 同上 |

### src/worktree-evidence.js（2026-12-28-mm-t3-worktree-evidence，证据视图单源）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `EVIDENCE_CONSUMERS` | 证据消费者白名单（Object.freeze，当前 `['verify-postcheck']`）——仅白名单 consumer + `authorized:true` 可读 evidenceBase | — |
| `resolveWorktreeBase(meta, { consumer?, authorized? })` | 锚点解析单源 → `{ base, source }`；默认锚点链 `baselineCommit > actualBaseHash > baseHash`；白名单授权且 `meta.evidenceBase` 为合法 40 位 sha → `evidenceBase`（非白名单 fail-closed）；空 meta → `{ base: null, source: null }` 不抛错 | `meta, { consumer, authorized }` |
| `isPlatformScaffold(f)` | platform 档工具脚手架识别单源（`.worktrees/`、`.sillyspec-platform` 系根标记、`.sillyspec/knowledge/`、`.sillyspec/local.yaml`）；worktree-apply.js `classifyToolScaffold` 复用 | `f` |
| `classifyDeliverablePath(path)` | 交付路径分类单源 → `'deliverable' \| 'excluded'`（排除 `.sillyspec/changes//.runtime//quicklog/`、`meta.json`、`meta.json.bak-*` 备份模式与 platform 档；保留 `.sillyspec/docs/` 与未知语言文件） | `path` |
| `filterDeliverableFiles(files)` | 交付过滤单源（worktree-apply.js 同名导出转调本函数，导出签名兼容；worktree.js `hasUnappliedChanges`/cleanup/doctor 交付面同源） | `files` |

**锚点解析消费方**（统一改调 resolveWorktreeBase，2026-12-28-mm-t3-worktree-evidence task-04）：`src/verify-postcheck.js`（证据校验面，consumer='verify-postcheck' + `authorized:true` 可读 evidenceBase）、`src/scope-audit.js` / `src/task-review.js` / `src/run/complete.js`（不授权，走默认链；task-review 与 complete 锚点链由 `baselineCommit>baseHash` 统一为 `baselineCommit>actualBaseHash>baseHash` 口径对齐）。apply/cleanup/交付基线路径不读 evidenceBase。

### src/worktree-apply.js
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `applyWorktree(changeName, { cwd, checkOnly?, merge?, base?, force?, autoApply?, targetBranch?, repoKey?, expectTip?, expectRound? })` | **交付路径守卫（2026-12-18-master-worktree-delivery-routing task-04 / D-001@v1）**：targetBranch 路由后、任何读写前经 `resolveDeliveryRouting` 单源判定——lane=integration_branch → `error:'managed_child_requires_target_branch'`、lane=defect → `'managed_relation_defect'`，均 `ok:false` 零写入并回显正确命令（`deliveryTarget` 投影 + `hint` = nextCommand.argv ?? formalCommand ?? []）；`--force/--merge/--skip-overlap/--stash-dirty/--takeover/checkOnly/autoApply` 无一豁免；ordinary / bootstrap_direct 零改动。将 worktree 变更应用到主工作区；允许集 = `resolveApplyAllowSet`（design §6 ∪ plan task allowed_paths）；主干**已提交**推进交 `--3way` 自动三路合并；`merge=true` 时先 `preAlignBaselineToMain`（2026-08-16-state-split-fixes #2，D-002@v1：baseline 含 main 已推进并行文件 → merge 前 checkout main 版 + 对齐 commit，消除 baseline vs main 冲突主因；四条件过滤保交付文件/dirty 不受伤，失败降级原 merge），未提交 dirty 拦截引导 commit/stash（判**排除规则下当前是否有未提交 dirty**，非比对启动时 baselineHash——主仓 dirty→clean 后不再死锁）；`merge=true` 显式走 git merge 兜底（D-001）；`base='baseline'` 回退旧锚点（默认 `merge-base`）；apply 文件经 `filterDeliverableFiles` 精细化过滤；dirty 拦截 fail-loud 保留，附加逐文件 cp rescue 指令（返回值新增 additive `rescueCommands`/`deletedFiles`；step3.5 前移 hashMismatch 计算，保 step4.5 拦截时 EXCLUDE-MISMATCH 可用）**+ --3way 冲突列表双源（stderr 解析 ∪ status 探测）**。**guard 相交预检（2026-09-14-apply-conflict-hardening，FR-03/D-002）**：一切主仓写动作之前，`collectActiveQuickGuardFiles`（src/quicklog.js）活跃 quick 会话 guard.allowedFiles ∩ 本次落盘集（changedFiles∪resolvePatchFiles）非空时三分支——`force:true`（CLI `--force`）放行 + `result.overlapForced` 留痕（审计可见）；`autoApply:true`（index.js assess 自动入口）软跳过（`result.overlapSkipped` + warning 指引，不抛错、零落盘）；其余 fail-closed 抛结构化错误（会话×文件对清单 + 串行化/--force 指引，index.js 走 exit 1）；空集/无声明零行为变化。成功尾声统一 `writeApplyManifest` 三出口落盘 apply-manifest.json（见下行），`result.applyManifest` 透出落点；`targetBranch` 路径透传 `repoKey/expectTip/expectRound` 至 `applyToTargetBranch`（锁内前置校验与崩溃恢复见 core-engine 卡） | `changeName, { cwd, checkOnly?, merge?, base?, force?, autoApply?, targetBranch?, repoKey?, expectTip?, expectRound? }` |
| `generateRescueCommands({ changedFiles, dirtyFiles, hashMismatchFiles, deletedFiles?, worktreePath, projectRoot })` | dirty 拦截 fail-loud 时逐文件四分类（SAFE-CP / EXCLUDE-DIRTY / EXCLUDE-MISMATCH / DELETE，优先级 DELETE>DIRTY>MISMATCH>CP）生成旁路 git apply 的 cp 指令，返回 {commands,warnings,cpFileCount,excludedCount}；纯函数无 git/fs 副作用 | `{ changedFiles, dirtyFiles:Set\|Array, hashMismatchFiles, deletedFiles?, worktreePath, projectRoot }` |
| `reAnchorChangePatch({ projectRoot, changeDir, changeName })`（src/patch-reanchor.js，2026-10-12-close-trace-freeze-integrity FR-03） | 归档收口留痕锚点回写：change-patch.json 的 baseline/head 在主仓不可解析时按提交主题含变更名归属（`git log --all --grep`）推导区间（head=末笔、baseline=首笔^），回写三锚 + `buildFrozenPatch` 同款区间 diff 重冻 change.patch + sha256 重锚（LF 归一）；原 worktree 锚留 `worktreeBaseline`/`worktreeHead` 溯源字段；幂等（锚点可解析 → noop）；fail-closed（无归属提交/首笔非末笔祖先/区间与留档 files[] 零重叠 → ok:false 不改写）。依赖边界：被 worktree-apply 静态引入而 scope-audit 已引 worktree-apply（评审 G3 内核禁环）——本模块禁 import scope-audit/worktree-apply，diff 采集自实现 pathspec 分块 | `{ projectRoot, changeDir, changeName }` |
| `computeRescueDirtyFiles(projectRoot)` | 统一 rescue dirtyFiles 口径（git diff HEAD tracked-modified ∪ ls-files untracked 经 filterDeliverableFiles 过滤，保留 .sillyspec/docs/，DRY 复用）；与 step4.5 触发口径不混用（触发用内联排除 .claude/docs/CLAUDE.md，rescue 用 filterDeliverableFiles 保留 docs/） | `projectRoot` |
| `resolveApplyAllowSet(projectRoot, changeName)` | 解析 apply 允许文件集 = design.md §6 文件变更清单（`keepSillyspecDocs=true`，模块文档 `.sillyspec/docs/` 也进清单——默认 change-list 跳过全部 `.sillyspec/` 会导致模块文档 apply 永远缺清单）∪ 所有 task-*.md 的 allowed_paths（测试/产物文件设计常漏列但 task 已含，union 后不误拦；越界文件仍拦）。跨仓双护（2026-09-12 驾驭第十三批，troubleshooting §59）：①safeRemoveWorktreeDir 加 isCrossWorktreeDir 守卫（isCross meta ∨ <change>--<repoKey> 命名）——主仓清理面（cleanup/doctor/幽灵）一律拒删跨仓目录，cleanupCrossWorktrees 显式路径 allowCross 放行；②ensureCrossWorktrees 跳过 dirty baseline overlay/checkpoint（跨仓模型=子代理直接 commit 分支，主副本 WIP 含并行外来文件不进分支；锚点恒=跨仓仓 HEAD）。EXCLUDE-DIRTY 自动三方合并（坑 apply-dirty-block-no-merge，2026-09-10 驾驭小结第六批③）：mergeDirtyOverlapThreeWay——base=deliverableBase 锚点版 ours=主仓脏版 theirs=worktree 版，git merge-file clean 才写回（两侧并集，mergedDirtyFiles 审计），冲突维持原拦截+rescue（不留半合并现场），checkOnly 只读不试；4.5/5a 拦截口径同步引用合并残余集。变更目录读侧归档回退（坑 apply-archived-evidence-recycled，2026-09-10 驾驭小结第二批①）：活跃 `changes/<name>/` 缺 design.md 而 `changes/archive/<name>/` 在（归档后补 apply 场景——archive 有意保留未 apply worktree 却把变更目录 rename 走）→ design/tasks 从归档目录读（`resolveActiveOrArchiveChangeDir` 内部函数，assess 段 incidental/review 声明豁免集合同口径），allow 集不再恒空误拦整批 | `projectRoot, changeName` |
| `filterDeliverableFiles(files)` | apply 交付物过滤：排除 `.sillyspec/changes/` + `.sillyspec/.runtime/` + `.sillyspec/quicklog/` + `meta.json`，**保留 `.sillyspec/docs/`（dogfood 模块规范文档视为交付物，随变更 apply 回主仓）**。原一刀切排除整个 `.sillyspec/` 导致模块文档滞留 worktree（坑3，exec-g defer 项落地） | `files: string[]` |
| `resolvePatchFiles(changedFiles, allowSet, hasAllowList)` | 确定进 patch 的文件：有清单取「实际变更 ∩ 清单（pathMatches 容差）」，无清单取全部变更——与 classifyAllowListViolations 同口径（glob/多路径 cell 覆盖的具体文件也能进 patch）。原字面 includes 导致 glob 清单覆盖的文件过 manifest 校验却静默丢失（坑 apply-glob-manifest-passes-check-but-not-patch） | `changedFiles, allowSet, hasAllowList` |
| `copyUntrackedEntry(src, dst)` | baseline overlay 复制单个 untracked 条目：目录返回 `skipped-dir` 跳过（不 readFileSync 撞目录 EISDIR），文件复制到 dst（mkdirSync recursive），不存在返回 `missing`（坑 execute-worktree-overlay-untracked-dir-eisdir） | `src, dst` |
| `rollbackApply(projectRoot, trackedFiles, newFiles)` | `--3way` 冲突后回滚工作区到 apply 前状态（checkout HEAD 还原 tracked + 删新建），不留半成品冲突标记 | `projectRoot, trackedFiles, newFiles` |
| `mergeDirtyOverlapThreeWay({ projectRoot, worktreePath, baseHash }, overlapFiles)` | EXCLUDE-DIRTY 脏重叠自动三方合并（base=deliverableBase 锚点版，ours=主仓脏版，theirs=worktree 版，git merge-file clean 才写回两侧并集）；**2026-09-14-apply-conflict-hardening（FR-01）批末统一 `git add -- <显式 pathspec>`**（chunkPaths 分批）——本写回点曾是全链路唯一未暂存的自动写点（未暂存对工作区级 git restore/clean 零免疫，§64 事故实际缺口）；fail-open：add 失败不抛（合并成果保留）+ warn + 返回 `stagedOk:false`（manifest 侧对该批回退 readFile+CRLF 归一 approx 指纹口径）；返回 `{merged, conflicts, stagedOk}` | `{ projectRoot, worktreePath, baseHash }, overlapFiles` |
| `writeApplyManifest({ projectRoot, specBase?, changeName, baseHash?, files })`（内部） | apply 成功尾声写 `<changeDir>/apply-manifest.json`（resolveActiveOrArchiveChangeDir 归档感知；已存在覆盖——重放 apply 以最新为准；files 为空跳过不写）。**三出口统一**（2026-09-14-apply-conflict-hardening，FR-02/D-001）：①patch 主路径成功尾声（patch∪merge 写回面并集）②patch 为空但 merge 写回面非空的变体出口 ③applyByMerge 成功点（显式 `--merge` 与 ENOBUFS 自动降级两条提前 return）。schema `{schemaVersion:1, change, appliedAt, baseHash, files:[{path,sha256,approx?}]}`；sha256 一律取 **staged blob 内容**（`git show :<path>`，LF 规范态）与 doctor 漂移检测同基，staged 不可用回退磁盘 CRLF→LF 归一并标 `approx:true`，双无（删除面）不进 manifest；CLI 全权写，agent 勿手改 | `{ projectRoot, specBase?, changeName, baseHash?, files }` |
| `generateRescueCommands` 指引行（D-003） | rescue 人工落地路径不进 manifest 也不自动暂存——2026-09-14-apply-conflict-hardening 起 commands 末尾追加一行 `# 落地后立即 git add -- …` 锁定指引（注释形态整块复制仍是合法 shell；commands 为空不加；cpFileCount/excludedCount 口径不变） | 同上行 |
| `result.reviewOverdeclaredFiles`（applyWorktree 返回字段） | **review 声明相交过滤（D-003@v1，2026-09-14-change-ownership-guards task-03 / FR-02）**：step 3b——review.json changedFiles 声明只承认与 allow 面（`resolveApplyAllowSet` 并集：design §6 清单 ∪ 各 task target_files/allowed_paths ∪ linked-change 声明）相交的文件（`pathMatches` 容差）；不相交的外来声明剔除出放行面，主仓切片进本字段 + violations 报告行（Gate1 拦截时分流「review 声明了越权文件」嫌疑标注 vs 完全未声明两族）+ 审计 warning（troubleshooting §65 事件②：并行会话在途文件混入声明不再经该通道放行——admission 增量归零，通道保留作审计报告位）。跨仓声明不进 main 切片（repo 键分流）；该 repo 无 design/任务卡清单时无相交可判不校验。主仓与跨仓（worktree-apply.js 内 reviewAdmittedFiles 两路径）同口径 | applyWorktree 返回值（字符串数组，无外来声明时 undefined） |

| `assessApplyRisk(changeName, { cwd? })` | 风险审计（**同步签名不变**，2026-12-18-master-worktree-delivery-routing task-05 / D-003@v1 按交付目标分流）：先 `resolveDeliveryRouting`——lane=ordinary/bootstrap_direct 走原逻辑（5000 行 BLOCKED / 2000 行 WARNING 原样，bootstrap_direct 加自举 warning）；lane=integration_branch 不走普通 checkOnly：规模 >5000 仅 WARNING、alreadyIntegrated → SAFE、轮次未就绪 → BLOCKED 禁 apply/cleanup（无 rescue）、ready → 静态 WARNING + `deliveryTarget.precheckRequired=true`（目标分支预检由 index.js 命令层 async 执行 `applyToTargetBranch(checkOnly)` 后定夺：errors/conflicts → BLOCKED、warnings → WARNING、抛异常 → `precheck_exception`）；lane=defect → BLOCKED。返回增量 `deliveryTarget` 与 `scale`，以及 `statsSource`（`shortstat`=ordinary 原口径 / `numstat`=integration_branch 分类器同源 / `none`=无面——消费方据此区分不混比，task-12 返修 A gap4）；`decision` 三态不变 | `changeName, { cwd? }` → `{ decision, changedFiles, reasons, warnings, stats, rescueCommands, deliveryTarget?, scale? }` |
| `formatExecuteSummary(...)` `Apply:` 行 | 按交付目标三态：alreadyIntegrated → `integrated (<branch>)`；integration_branch 未就绪 → `pending target-branch (<branch>)`；其余 `pending/applied` 原样（task-05） | — |

### src/worktree-delivery-routing.js（2026-12-18-master-worktree-delivery-routing，交付路径判定单源）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `resolveDeliveryRouting({ specBase, cwd, changeName })` | **唯一交付路径判定源**（纯读、同步、fail-closed，不落盘）：`identifyManagedRelation`（not_managed→ordinary；parent_active→ordinary 带父包标注 D-001@v2；其余受管码→defect）→ 父 `master-repos.json`（缺失/invalid→defect；childRepos 未登记→defect；bootstrapDirect 含 childId→bootstrap_direct）→ 父 `master-branch.json` 按 `(name=sillyspec/master/<parentId>, repo∈childRepos)` 逐仓匹配（0→target_branch_not_in_ledger；同仓多条→repo_ambiguous_for_branch；多仓各一条合法）→ 实际 tip 只读 rev-parse（**任一登记仓** null→integration_branch_missing，多仓全覆盖，task-12 返修）→ 轮次：delivered∧合法 roundId→readyForApply，integrated[] 同轮配对∧delivered→alreadyIntegrated（与 hasUnappliedChanges 短路同口径），pending/invalidated/cancelled→不 ready，roundId 非法→defect delivery_round_invalid → 父 master.json active.children 身份核验。禁止按项目名/变更名/关键词/目录名猜目标。`nextCommand.argv` 只在 ready 且 tip 非 null 时产只读预检 `worktree apply … --check-only --json`；正式命令只放 `formalCommand`/next 文本不进 nextCommand（D-006@v1 防代跑）。静态 import 仅 master-manifest / master-branch-ops / master-status / git-helper / change-list（MUST NOT 引 master-cli.js / worktree-target-apply.js——静态回指成环） | `{ specBase, cwd, changeName }` → `{ lane, managed, code, changeName, ownership, parentId, childId, repos, bootstrapDirect, targetBranch{repo,name,tip,ledgerTip}, targetBranches[], deliveryRoundId, roundState, readyForApply, alreadyIntegrated, defects[], nextCommand{argv}\|null, formalCommand[]\|null, next }` |
| `resolveRoutingSpecBase({ cwd, platformSpecRoot })` | 交付路径判定的 specBase **唯一口径**（ctx.platformOpts.specRoot → 平台指针 `.sillyspec-platform.json`.specRoot → `<root>/.sillyspec`）——守卫、assessApplyRisk、归档门（调用方 specBase 参数优先）、execute 收口、continueStep、push、gates.js 就绪度、cleanup/doctor 文案全部经本函数。task-12 对抗审查返修（A/B 共同 P2）：此前指引入口硬写 `join(cwd,'.sillyspec')`，平台指针 specRoot 在仓外时归档门把受管子包判 ordinary → checkOnly 被守卫拒 changedFiles 恒空 → 假清洁放行归档（隔离仓实证）；修复后平台模式归档门正确阻断（test/archive-gate-routing.test.mjs） | `{ cwd, platformSpecRoot? }` → string |
| `isAutoApplyLane(routing)` | lane ∈ {ordinary, bootstrap_direct} 才允许 assess 自动 apply——命令层分流 MUST 按本函数而非 decision 枚举（受管子包预检通过 decision=SAFE 仍不写入） | `routing` → boolean |
| `deliveryTargetView(routing)` | 可序列化公共投影（apply --json 与 assess --json 共同 schema，去 next 长文本）：lane/code/parentId/childId/repos/bootstrapDirect/targetBranch/targetBranches/deliveryRoundId/roundState/readyForApply/alreadyIntegrated/defects/nextCommand/formalCommand | `routing` → object\|null |
| `classifyChangeScale({ worktreePath, diffBase, meta?, scalePolicy? })` | 变更规模四类分类（只解释不门禁；D-002@v1/v2）：行数唯一来源 `git diff --numstat --no-renames`（所有 git 调用 cwd=worktreePath，排除 `.sillyspec/` 与根 meta.json，与 hasUnappliedChanges isDeliverable 同口径）；未跟踪文件计 files 不计行数恒 unclassified；优先级：numstat `-\t-`→unclassified（二进制）、`.gitattributes` 属性（`git check-attr -z` 8000 字符/批与 chunkPaths 同口径、丢批记 sources `checkattr_batch_failed:N` 不静默（task-12 返修 A gap6）：sillyspec-test/sillyspec-generated/linguist-generated）→test/generated、scalePolicy glob（`local.yaml worktree.scale.testPatterns/generatedPatterns`，`pathMatches` 容差）→test/generated、`meta.supplyFiles`→generated；其余文本：仓中有任一依据→other，零依据→unclassified。MUST NOT 内置语言/框架/目录清单 | `{ worktreePath, diffBase, meta?, scalePolicy? }` → `{ files, additions, deletions, test, generated, other, unclassified（各 {files,additions,deletions}）, sources[] }`（sources ∈ attributes/config/supplyFiles/none/numstat_unavailable） |
| `DELIVERY_LANE` | 四态常量 `ordinary \| integration_branch \| bootstrap_direct \| defect`（Object.freeze） | — |

**消费方（同源单消费，禁止各自内联读账本）**：applyWorktree 守卫 / assessApplyRisk / index.js assess 命令层预检与自动 apply 分流 / complete-handlers 归档前置门与 execute 收口（主仓+跨仓）/ gates.js `buildArchiveReadinessReport`（`pendingTargetBranch{repo,name,round,roundState,readyForApply}` / `routingDefect` 投影替代守卫后恒空的 checkOnly face）/ formatExecuteSummary / complete.js continueStep / WorktreeManager.cleanup 与 doctor --fix（`_managedChildCleanupHint`）/ push.js worktree cwd 拒绝文案。`run/next.js` 零 worktree 分支不消费。

**契约增量（D-003@v1）**：`apply --json` 失败回执新增 error 码 `managed_child_requires_target_branch` / `managed_relation_defect`（既有 `ok:false+error+errors` 结构不变）+ `deliveryTarget`/`hint`；`assess --json`（新增只读模式，不自动 apply）输出 `decision/changedFiles/stats/reasons/warnings/rescueCommands/deliveryTarget/scale/autoApplied:false`，BLOCKED exit 1。defect 码全集：mixed_role 等受管码 / master_repos_unavailable / child_repos_unregistered / target_branch_not_in_ledger / repo_ambiguous_for_branch / repo_unavailable / integration_branch_missing / master_branch_corrupted / parent_master_unavailable / child_not_in_active / delivery_round_invalid / identification_failed。归档门对 defect + `--skip-apply` 同款留痕（warn + skip-apply.record.json 含 routingDefect，task-12 返修 A gap2）；index.js assess 对 deliveryTarget=null（判定抛错）按 reasons 前缀回退 defect 文案分支（不出 cleanup 建议，A gap3）。

**applyToTargetBranch checkOnly 探针修复（D-008@v1，task-05）**：原 `--cached --3way` 在冲突场景把文件写进主仓工作区（隔离仓实测）；改为临时 detached worktree 内 3way 探针，主仓 index/工作区零触碰，`--cached --check` 快速路径不变；前置校验链与正式写路径零变化。

### src/worktree-deps.js
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `provisionDeps(worktreePath, mainCwd, opts?)` | 依赖供给：junction/symlink 快路径 + install 兜底，返回 deps 状态对象；`force:true` 绕过 lockfile 一致快路径（及 tryLink 幂等短路）强制走 install 分支重装，供 doctor --fix 修主仓 lockfile 漂移。install 兜底前自检 `worktree/node_modules` 为链接 → fail-loud 返回 failed 不执行 install；install 失败 depsError = 错误摘要 + 完整日志路径（日志落 `<mainCwd>/.sillyspec/.runtime/logs/deps-install-<ts>.log`） | `worktreePath, mainCwd, { specBase?, timeout?, force? }` |
| `checkDepsFreshness(meta, wtPath, mainCwd)` | H1 统一 deps 判定（doctor 与 execute 入口自检共用）。返回 `{ status, detail, wtHash?, mainHash?, metaLockHash? }`，status ∈ `fresh` / `missing` / `stale` / `main-drift` / `failed`；`main-drift` = worktree 与主仓 lockfile 不一致（主仓更新过、worktree 未跟） | `meta, wtPath, mainCwd` |
| `lockfileHash(dir)` | 取首个命中 lockfile 的 sha256 前 16 位（无则 hash package.json）；哈希前换行归一（CRLF/CR→LF，Windows 主仓与 worktree 检出同 hash） | `dir` |
| `extractInstallErrorLines(raw)` | 从 install 输出提炼真实错误摘要行（npm error/ERR!/ETARGET… ≤5 行、跳过 npm warn；无命中回退末 3 行） | `raw` |
| `depsRetryCooldown(meta, nowMs?)` | 重供给失败冷却判定：`{ coolingDown, remainingMs, failedAt }`（`depsFailedAt` + `DEPS_RETRY_COOLDOWN_MS` 窗口） | `meta, nowMs?` |
| `DEPS_RETRY_COOLDOWN_MS` | 重供给失败冷却窗口常量 10 分钟 | — |

## meta.json 依赖字段（provisionDeps 写入）

| 字段 | 取值 | 说明 |
|---|---|---|
| `depsStatus` | linked \| installed \| n/a \| failed \| missing \| stale | 依赖就绪状态 |
| `depsMethod` | junction \| symlink \| install \| null | 供给机制 |
| `depsSource` | main-checkout \| install \| null | 依赖来源 |
| `depsLockHash` | sha16 \| null | 供给时的 lockfile/package.json hash |
| `depsCheckedAt` | ISO8601 | 上次供给时间 |
| `depsError` | string? | 仅 failed 时填（`2026-12-24-deps-gate-hardening` 起为错误摘要 + 完整日志路径） |
| `depsFailedAt` | ISO8601? | 上次重供给失败时刻；冷却窗口内 gates/stage 跳过重复供给，成功供给（含 doctor --fix）清除 |

execute 验证硬门（`run.js completeStep` execute 分支）读 `depsStatus`：非 `{linked, installed, n/a}` 且非 wave 级 `no_deps_verify` opt-out 时拒绝 `--done`（step 置 `blocked` + exit 1）。

### enforceDepsGate 诊断分支（`run.js`）

门控拒绝（depsStatus 不达标）时区分两种成因，**门核心放行标准 `['linked','installed','n/a']` 不变**（fail-closed），只改提示文案 + fail-loud：

- **worktree 已 cleanup（终态）**：判定基于物理目录 `!existsSync(WorktreeManager.getWorktreePath(changeName))`（非 `!meta`——`getMeta` 对「目录不存在」和「meta 损坏」都返回 null，用 `!meta` 会把后者误判为终态，R3）。终态提示指向 `sillyspec doctor --align-execute-progress --change <name>`（按 plan.md 对齐 execute 派生戳）或 `sillyspec worktree create <change>`（重建 worktree 继续跑）。
- **worktree 存在但 depsStatus 不达标**（`meta` 非空、目录在）：维持原提示 `sillyspec worktree doctor --fix` 重供给。
- **非法 depsStatus**（如 `ready`，`2026-12-24-deps-gate-hardening`）：显式 stderr 报错并列出合法值 `linked|installed|n/a|failed|missing|stale`，跳过重供给直接阻断 exit 1（不静默触发 provisionDeps）。
- **重供给冷却退避**：上次供给失败 `depsFailedAt` 起 10 分钟内 gates/stage 跳过重供给并回显上次失败原因；`doctor --fix` 不受冷却限制，成功供给清 `depsError`/`depsFailedAt`。
- **fail-loud 块**：拒绝时 stderr 输出显眼阻断块 `❌ ── deps 门控阻断（本次 --done 未完成，进度未推进）──`，明确标注进度未推进，避免被上一次 `completeStep` 的 stdout 残留掩盖。仅改拒绝侧 stderr，不动成功侧 stdout（D-005@v1）。

## meta.json 证据与审计字段（2026-12-28-mm-t3-worktree-evidence 新增，旧 meta 缺省向后兼容）

| 字段 | 取值 | 说明 |
|---|---|---|
| `evidenceBase` | sha40 \| null | 证据起点（与交付基线分离）；仅白名单证据消费者（resolveWorktreeBase + authorized:true）可读，apply/cleanup 绝不读 |
| `evidenceBaseAudit` | Array<{previous,next,operator,reason,at}> | setEvidenceBase 追加式审计数组 |
| `baseSetAudit` | Array<{previous,next,operator,reason,at}> | setBase 追加式审计数组 |
| `baseHashRewrittenAt` | ISO8601 | 最近一次 setBase 改写时刻 |

基线改写备份/审计落盘在工作树外：`<mainRepo>/.sillyspec/.runtime/worktree-backups/<change>/`（`meta.json.bak-set-base-<ts>` / `meta.json.bak-set-evidence-base-<ts>` + `.audit.json` 追加式数组 `{kind, previous, next, operator, reason, at}`）——旧实现在 worktree 内写 `meta.json.bak-set-base-*` 已废弃（旧遗留文件被交付过滤当非交付排除，不回删）。

## 关键数据流

1. **创建流**: WorktreeManager.create → 验证 changeName → 创建分支 → git worktree add → fetch origin → merge default branch → **baseline overlay** → **provisionDeps（依赖供给）** → 写 meta.json
2. **重入自检流**: execute 入口 → 读 meta → depsStatus 缺失/node_modules 丢失/lockfile 变化 → 先解 worktree node_modules 链接（`unlinkNodeModulesLinks`，in-place 跳过）→ 触发 provisionDeps 重供给 → 更新 meta
3. **应用流**: applyWorktree → 检查 worktree 存在 → git diff 生成文件列表 → **guard 相交预检（活跃 quick 会话 allowedFiles ∩ 落盘集，三分支：--force 放行留 overlapForced / autoApply 软跳过 / 否则 fail-closed）** → 冲突检测 → 生成补丁 → git apply（--3way；merge 写回批末 git add 进暂存）→ 处理未跟踪文件 → **成功尾声 writeApplyManifest 落 apply-manifest.json 指纹（三出口统一）** → **8.5 归档锚点回写（2026-10-12-close-trace-freeze-integrity FR-03）：reAnchorChangePatch best-effort 回写该变更（活跃/归档侧）change-patch.json 悬空锚为主仓可解析锚——merge 路径即刻生效，patch 路径 agent 提交前 no-op 留给 doctor/patch-reanchor 补位；失败仅 warnings 不阻断**
4. **清理流**: WorktreeManager.cleanup → **fail-closed 保护检查（D-001@v1：有未落主仓交付变更 → 返回 `result:'blocked'` 拒绝清理，需显式 `force:true` 绕过；apply 后自动 cleanup 与 execute reset 内部自动传 force 跳过）** → git worktree remove --force → git branch -D → rmSync 工作目录
5. **健康检查流**: WorktreeManager.doctor → 扫描 meta + 文件系统 → 检出 deps-missing/stale/failed/**deps-main-drift**（+ 孤儿/过期；deps-main-drift 探主仓 lockfile 与 worktree 不一致，靠 H1 `checkDepsFreshness` 统一判定；`--change <名>` 仅扫指定变更）→ --fix 时 `_doctorReprovision` 解链（**失败 fail-loud 阻断，不调 provisionDeps，D-002@v1**）+ `provisionDeps(force=true)` 重供给

## 设计决策（表格）

| 决策 | 原因 | 替代方案 |
|------|------|----------|
| git worktree 而非 git stash/cherry-pick | 物理隔离，支持同时多变更并行 | git stash |
| meta.json 存储元数据（含 depsStatus） | 独立于 git，便于快速查询 | git config |
| sillyspec/ 前缀的分支命名 | 避免与功能分支冲突 | 无前缀 |
| 补丁方式应用（`git apply --3way`）而非 merge（默认） | 保持线性历史，避免合并提交。主干**已提交**推进由 `--3way` 自动三路合并；未提交 dirty 拦截引导 commit/stash（git 危险区）；`--3way` 同区域重叠冲突时回滚干净 + 提示 `apply --merge` 显式兜底（D-002，引合并提交，opt-in） | git merge |
| cleanup 支持 force 参数（`force:true` 绕过 fail-closed 未落主仓保护，D-001@v1） | worktree 可能处于异常状态；有未落主仓交付变更时默认拒绝清理（防清理静默蒸发实现代码），force 显式确认 | 仅允许正常清理 |
| 依赖供给：junction 快路径 + install 兜底 | lockfile 一致时瞬时复用主 checkout 依赖，否则安装 | 每次全量 install / 只 warn |
| 验证硬门（blocked + exit 1） | 依赖未就绪不得声称 verified，靠代码级门保证 | prompt 软约束（已证失效） |

## 依赖关系
- 内部依赖：src/worktree.js（worktree-apply.js 导入 WorktreeManager；create/doctor 导入 worktree-deps.js 的 provisionDeps）、src/change-list.js（worktree-apply.js 导入 parseFileChangeList）、src/git-helper.js（git/gitQuiet 公共入口，worktree.js/worktree-apply.js 全部 git 调用收口于此）
- 外部依赖：child_process（execFileSync，经 src/git-helper.js 公共入口数组形式不经 shell）、fs、path、os（tmpdir）、crypto（createHash）

## 注意事项
- isGitWorktreeSupported 通过 `git worktree list` 检测支持性，需要在 git 仓库中调用
- create 方法会自动 fetch origin 并尝试 ff-only merge 默认分支，然后 baseline overlay + 依赖供给
- applyWorktree 在冲突时会报告冲突文件列表但不自动解决
- worktree 目录位于 `.sillyspec/.runtime/worktrees/`，需在 .gitignore 中配置
- cleanup 会强制删除 worktree 和对应分支，操作不可逆
- **cleanup fail-closed 与 force 调用点契约（D-001/D-006@v1）**：清理（junction 解链 + `git worktree remove --force`）前经 `hasUnappliedChanges` 检查未落主仓交付变更（判定 main HEAD byte-identical；`git apply --3way` 不 commit → apply 后仍判 true），命中即返回 `result:'blocked'` 拒绝清理并打印未落地文件清单与指引。**force 调用点契约**：apply 后自动 cleanup（worktree-apply.js 三处）与 execute reset（run/command.js resetStage）显式传 `force:true` 绕过（apply 已把代码落主仓、reset 语义即放弃 worktree）；用户显式 `sillyspec worktree cleanup <name>` 与 doctor --fix 清理过期 worktree 遇 blocked 时打印指引（先 `sillyspec worktree apply <name>` 或 commit 到分支，或显式 `--force`）。in-place / native-worktree 由 hasUnappliedChanges 内部返回 hasChanges:false 自然跳过保护，零回归
- **cleanup 不威胁 execute-runs / stage-reviews**（坑 execute-runs-isolation，方案 A）：drift 场景（agent cd worktree 跑 plan/execute/verify/archive）下，`.runtime` 根经 `resolveRuntimeRoot` + `platformOpts.specDriftAnchor` 锚定主仓，execute-runs / stage-reviews 从落盘起即在主仓 `.sillyspec/.runtime/`；cleanup（`rmSync(worktreePath, {recursive:true, force:true})` 整目录删 worktree 物理目录）物理上碰不到 → archive step1 完成度 gate 真相源（磁盘主仓 review.json）不再丢。`src/worktree.js` 的 9 处 cleanup 调用点 + `rmSync` 全无需改（方案 A 堵源头 runtimeRoot 解析，非下游 salvage）
- 依赖供给失败不阻断 create（只记 meta.depsStatus=failed），但 execute 验证硬门会阻断 --done
- **git 调用收口 src/git-helper.js**（2026-08-09-worktree-git-injection）：worktree.js（原 51 处本地 git()/gitQuiet() helper，`execSync(\`git ${args}\`)` 字符串拼接经 shell）+ worktree-apply.js（原 26 处）的 git 调用全部删本地实现、import 公共入口 src/git-helper.js（safeGit+git+gitQuiet，execFileSync 数组形式不经 shell）；调用点字符串拼接改数组（文件列表 `files.join(' ')` → `...files` 展开为独立 argv 元素），消除命令注入（文件名含 `;`/`$()` 经 shell 在用户机 RCE）+ 空格拆词（文件名含空格被 shell 切词致 apply 漏文件，Windows 用户目录常见）；二进制 diff/commit 保留 Buffer/env 语义用裸 execFileSync 数组形式（合理例外，注入面已消除）
- **归档收口门复用 checkOnly 探测（2026-09-14-change-ownership-guards，D-002@v1 关联）**：run/complete-handlers.js archiveChangeDirectory 归档移动前调 `applyWorktree(name, { checkOnly: true })` 探测未 apply 交付面（只读零写盘），非空即阻断归档（`--skip-apply` 显式跳过留痕）——堵「归档完成但交付物未进主仓」悬空态（troubleshooting §65 事件①放大器）。门与所有权接线归 runtime 卡；本卡只登记 applyWorktree checkOnly 的这一新消费方

## 变更索引

见 `worktree.changelog.md`——历史条目已迁出；新条目直接追加 sidecar，勿写回本卡。
