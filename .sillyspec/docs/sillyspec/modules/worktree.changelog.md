# worktree 变更索引

> 由 sillyspec modules split-changelog 自模块卡迁出；新条目继续追加到本文件，勿写回模块卡。

| 日期 | 变更名 | 摘要 |
|------|--------|------|
| 2026-08-13 | 2026-08-13-worktree-execute-loss-guard | cleanup fail-closed 保护（D-001@v1）：清理前经 hasUnappliedChanges 检查未落主仓交付变更，命中返回新增 `result:'blocked'` 拒绝清理，需显式 force 绕过；新增 findMissingDeliverables 纯函数导出（execute 阶段级核验，D-002@v1）；apply 后自动 cleanup 三处 + execute reset（run/command.js resetStage）显式 `force:true`（D-006@v1）；doctor --fix 与显式 worktree cleanup 命令 blocked 提示分支 |
| 2026-06-28 | 2026-06-28-worktree-deps-provision | 依赖供给 provisionDeps + execute 验证硬门 + doctor deps 检查；修路径/分支前缀脱节 |
| 2026-08-04 | ql-20260804-005-83d8 | execute 复盘 c：apply 允许集改为 resolveApplyAllowSet（design §6 ∪ plan task allowed_paths），测试/产物文件不再误拦，越界文件仍拦 |
| 2026-08-06 | ql-20260806-002-c4dd | exec-f：worktree-deps detectProjectType/inferInstallCommand 加 python 分支（pyproject.toml/uv.lock→uv sync，纯 requirements.txt→pip install -r），治 worktree 内 ruff/pre-commit 等二进制不供给（原无 python 分支→误判 generic→n/a）；两函数导出做纯单元测 7 断言（不真跑 uv） |
| 2026-08-05 | 2026-08-05-tooling-feedback-fixes | doctor 加 `deps-main-drift` issue（探主仓 lockfile 漂移，靠 H1 `checkDepsFreshness`）+ `--change` 过滤 flag + `--fix` force 重装（`_doctorReprovision` 解链 + `provisionDeps(force=true)`）；`provisionDeps` 加 `force` 选项；抽 H1 `checkDepsFreshness` 统一 doctor 与 execute 入口 deps 判定 |
| 2026-08-06 | 2026-08-06-execute-runs-isolation | execute-runs/stage-reviews 与 worktree 生命周期解耦：drift 守卫补设 `platformOpts.specDriftAnchor` + 抽 `resolveRuntimeRoot`（`run/shared.js`）统一 `.runtime` 根解析（15 站点三级优先级 runtimeRoot > specDriftAnchor > 本地）；drift 场景落主仓 `.runtime`，cleanup 整目录删 worktree 不再吃 review.json，archive step1 完成度 gate 不阻断。9 处 cleanup 调用点 + rmSync 全不改（方案 A 堵源头） |
| 2026-08-07 | ql-20260807-010-9897 | apply gate 两 bug 修复：① baseline gate 改判「排除规则下当前未提交 dirty」——原比对 meta.baselineHash，execute 启动时主仓 dirty、期间 commit 变 clean 后 hash 必变 → 永久死锁须手改 meta；② `resolveApplyAllowSet` 传 `keepSillyspecDocs=true`，模块文档 `.sillyspec/docs/` 经 design §6 清单即可覆盖——原 change-list 跳过全部 `.sillyspec/`（蓝图基础设施），与 `filterDeliverableFiles` 保留 `.sillyspec/docs/`（交付物）语义打架致模块文档永远缺清单 |
| 2026-08-09 | 2026-08-09-worktree-git-injection | git 调用收口 src/git-helper.js：worktree.js（51 处）/worktree-apply.js（26 处）删本地 git/gitQuiet helper、import 公共入口、77 调用点 + 2 裸 execSync 注入核心全 execFileSync 数组化不经 shell，消除命令注入（`;`/`$()` RCE）+ 空格拆词（apply 漏文件）；与 run/shared.js safeGit 合一单一真相源 |
| 2026-08-10 | 2026-08-10-worktree-apply-dirty-resilient | dirty 拦截时输出逐文件 rescue cp 指令（方案A）：新增 export `generateRescueCommands`（逐文件四分类 SAFE-CP/EXCLUDE-DIRTY/EXCLUDE-MISMATCH/DELETE 纯函数）+ `computeRescueDirtyFiles`（统一 dirtyFiles 口径，DRY 复用 filterDeliverableFiles 保留 .sillyspec/docs/）+ applyWorktree 返回值 additive `rescueCommands`/`deletedFiles`；step3.5 前移 hashMismatch 计算（Grill P0，baseHash=meta.baseHash，保 step4.5 拦截时 EXCLUDE-MISMATCH 可用）；step4.5/5a fail-loud 拦截决策零改动保留；index.js apply/assess 结构化 rescue 打印段；补 test/worktree-apply-rescue.test.mjs 37 断言（含 P0 时序回归锁死前移） |
| 2026-08-13 | ql-20260813-001-e83f | git-helper safeGit 加 retryOnTimeout 选项（ETIMEDOUT 用 2× timeout 重试一次，默认 false 向后兼容）；auditQuickCompletion 的 git status 启用（timeout 15000 + retryOnTimeout），治机器忙时审计 git 超时偏紧致 blocked 误拦；quick step3 prompt 澄清 --file-notes 只随 --done 同命令传（CLI 短进程跨 step 不透传） |
- ql-20260908-008 | meta.json BOM 容错（parseJSON 剥 ﻿，带 BOM 不再被当损坏）+ apply allowlist 平台模式 specRoot 解析（resolveApplyAllowSet/collectReviewDeclaredFiles 加 specBase/runtimeRoot 参 + 指针静默回退；applyWorktree/applyCrossRepoWorktrees/assessApplyRisk/gates plan 预检接线）——治「平台模式整批 BLOCKED」「带 BOM 当损坏」 |
ql-20260911-030-bad4 | hasUnappliedChanges 无 meta 改保守 true（对齐 dir 缺失分支与 create 幽灵分支 fail-closed）——cleanup 不带 --force 不再跳过未落仓护栏误删未提交代码
- ql-20260912-008-8eff | EXCLUDE-DIRTY 合并覆写前备份在途原文至 merge-backups；chunkPaths argv 分批（diff/add/reset/getBlobHashMap）；trackedPatchFiles 判定 N+1 spawn 改单次哈希表
- ql-20260912-010-0b9e | hash-object/_lsTreeBlobs argv 分批（内联 _chunkPathsPrivate——与 worktree-apply 反向环）；_branchReviewReferences 改候选 hash 精确 merge-base 校验（缩写 hash 漏检修复）；_createBaselineCheckpoint env 展开继承+统一 git() 入口（safe.directory/timeout，git() 新增 env 选项）
| 2026-09-14 | 2026-09-14-apply-conflict-hardening | apply 冲突加固四件套：①mergeDirtyOverlapThreeWay 批末统一 git add（chunkPaths 分批，fail-open stagedOk 回退 approx 指纹）——消灭全链路唯一未暂存自动写点（FR-01）；②writeApplyManifest 三出口统一（patch 主路径/patch 空但 merge 面非空/applyByMerge 两提前 return）落 apply-manifest.json（staged blob sha256，result.applyManifest 透出，FR-02）；③applyWorktree 锁内 guard 相交预检三分支（--force 放行留 overlapForced / autoApply 软跳过 overlapSkipped / 否则 fail-closed exit 1，FR-03/D-002）；④rescue commands 末尾 # 指引行（落地后立即 git add 锁定，D-003）。新增 test/apply-conflict-hardening.test.mjs 四块 8 用例（真 git 临时仓）；test/worktree-apply-rescue.test.mjs A1/A2/A4 计数断言改过滤 # 行后计 |
| 2026-09-15 | 2026-09-15-worktree-dual-truth-gates | execute 双真相门禁口径收敛（worktree 面）：① `_overlayBaseline` 增第三参 changeName（缺省不切分零回归），staged/unstaged/untracked 三道经 splitOwnVsForeignDiffFiles oracle（own 优先）剔除并行会话显式声明文件（worktree 取基线 HEAD 版），隔离清单「文件←归属者」打印，meta.baselineFiles/checkpoint message 同源跟随；② applyWorktree step 2 增 detectNoOpFiles——worktree 工作区 blob（hash-object chunkPaths argv 分批）=主仓 HEAD blob（getBlobHashMap）者从 changedFiles/deletedFiles/absentAfterMerge 剔除（apply 为 no-op，warnings 列清单；失败保守不剔），apply/assess 同口径单点；③ local.yaml 新键 `worktree.supplyFiles`（精确路径+glob `*`/`**`，上限 200，越界拒绝，fail-open 不阻断 create），create step 5.9 `_supplyGeneratedFiles` 供给 gitignore 生成物，meta.supplyFiles 记录；未配置静默零变化。新增 test/worktree-dual-truth-gates.test.mjs 组1-3；troubleshooting §66（含已知边界：未声明在途文件仍可能带坏基线） |
| 2026-09-16 | 2026-09-16-friction5-hardening | apply docs 条件白名单（FR-03/D-003@v2，用户驾驭小结③）：resolveApplyAllowSet 聚合 design §6∪allowed_paths 后——加白前快照 declaredFace（Map 附挂属性带出，3 调用点 .get() 零破坏），仅 mainSet.size>0 才 add('.sillyspec/docs/')（尾斜杠；无条件加白会翻转空清单 fail-open→docs-only 拦截面，design-grill M5）；Gate1 hasAllowList 与审计报备以 declaredFace 为口径（3c：changedFiles 中 .sillyspec/docs/ 前缀且 ∉declaredFace → warnings 报备，已声明不误报 M3），违规判定仍消费含白名单 allowSet（与 resolvePatchFiles 同源放行，无静默丢失）。连带 test/worktree-allow-list-violations / cross-repo-apply 四条 main Set deepEqual 断言补白名单条目（有意语义变更）。新增 test/apply-docs-allowlist.test.mjs（4） |
- 2026-10-09-verify-reuse-friction | runWtCommit 提交目标「目录事实」定向（FR-08）——cwd 已在本变更 worktree 内（主仓名或 <change>--<注册repoKey>，基座发现：wm.worktreeBase 或向上找 worktrees 目录）→ 目标=该 worktree 本体；跨仓 worktree 原按名反查主仓命名域必落「worktree 不存在」；他变更目录不吞并（归属校验后仍走原路径报错）。主仓场景与原值同目录零漂移。
| 2026-10-12 | 2026-10-12-close-trace-freeze-integrity | 平台仓 2026-10-12-ws-ref-ws-name 归档暴露收口留痕三缺陷（实证核查）：①轻量道 change. |
| 2026-10-18 | 2026-10-18-runtime-relayout | runtime 目录分层重排与归档回收 |
| 2026-10-21 | 2026-10-21-brainstorm-proto-worktree | 头脑风暴原型期早进工作树协议 |
| 2026-10-21 | 2026-10-21-p0-p1-hardening | P0/P1 硬化：评审回收链与门禁接缝修复 |
| 2026-10-21 | 2026-10-21-protocol-tax | 砍协议税：心跳往返合并＋输出增量＋计时观测 |
| 2026-10-23 | 2026-10-23-push-squash | 推送前按变更压扁本地未推送提交 |
| 2026-10-23 | 2026-10-21-knowledge-tier-denoise | 知识库分级治理：注入去噪、缓存止血与存量清偿 |
| 2026-11-11 | 2026-11-11-push-shell-token-tolerance | push 命令容忍 shell 残留并透出完整错误 |
| 2026-11-12 | 2026-11-12-baseline-own-declared-skip | baseline 不收编本变更声明文件、归档只算提交面 |
| 2026-11-15 | 2026-11-16-cross-exclude-dogfood-guard | 跨仓 exclude 追加补 dogfood 仓豁免 |
| 2026-11-23 | 2026-11-23-worktree-fallback-consent | 主仓 worktree 降级改显式同意 |
| 2026-11-30 | 2026-11-30-worktree-cleanup-main-guard | worktree 清理补主仓路径硬守卫 |
| 2026-11-30 | 2026-11-30-worktree-cross-cleanup-fail-closed | 跨仓 worktree 清理检测改 fail-closed |
| 2026-11-30 | 2026-11-30-git-helper-error-surface | safeGit 错误面保留 stderr 首行 |
| 2026-11-30 | 2026-11-30-worktree-apply-rollback-selfcheck | 回滚自证接通 patch 文件面 |
| 2026-11-30 | 2026-11-30-git-read-failclosed | 门禁读侧 git 失败改不可判定不放行；审计遗留：gitQuiet() // '' 把 git 失败… |
| 2026-11-30 | 2026-11-30-apply-batch-git | apply 链逐文件 git 调用改批量；审计遗留性能项：worktree-apply.js 六处逐… |
| 2026-12-03 | 2026-12-03-closeout-guidance-polish | 收口与勾选输出面四处指引防错收敛；动机：dogfood 实证四处磨手——蒸馏面落库指引 pathsp… |
| 2026-12-04 | 2026-12-04-cli-defect-fixes | 修复 CLI 四缺陷：错误呈现、提交与归档 |
| 2026-12-17 | 2026-12-17-worktree-pitfall-closeout | 工具仓四组未提交修复归属核对并分组落库 |
| 2026-12-23 | 2026-12-23-execute-closeout-friction-fixes | 修复 execute 收口三处工具摩擦；2026-12-23-desktop-tray-experi… |
| 2026-12-24 | 2026-12-24-deps-gate-hash-unlink | 修复依赖哈希行尾差异与门控重供给洗主仓；worktree 依赖清单哈希按原始字节计算，Windows… |
| 2026-12-24 | 2026-12-24-deps-gate-hardening | worktree 依赖门控加固与失败可诊断 |
| 2026-12-25 | 2026-12-25-cli-windows-hide | CLI子进程补隐藏窗口防黑框闪现；动机：daemon 无控制台时调用 sillyspec CLI 的… |
- 2026-12-28-mm-t3-worktree-evidence | (见该变更 quicklog/归档)
