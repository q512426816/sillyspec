---
author: qinyi
created_at: 2026-08-23T22:40:00+08:00
---

# 决策知识 — worktree

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-worktree-001@v1 worktree 清理先解链 node_modules junction 再删目录
来源：seed-2026-08-23（历史坑手工回填）
状态：implemented
原编号：D-901@v1
锚点：src/worktree.js:81
最近确认：71a7fe6
理由：删除/重建 worktree 目录必须先经 unlinkNodeModulesLinks/safeRemoveWorktreeDir 解链根目录与 meta.depsModules 各子模块的 node_modules junction 再 rmSync——裸 rmSync 或 Git Bash rm -rf 会跟随 junction 穿透删掉主仓 node_modules（user-inputs 两次事故实录），幽灵目录清理同理走统一出口。

## D-core-engine-007@v1 mergeDirtyOverlapThreeWay 写回后补显式 pathspec git add + apply-manifest.json 指纹
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-001@v1
锚点：未记录
最近确认：23dc755
理由：§64 护栏①：mergeDirtyOverlapThreeWay clean 写回（worktree-apply.js:143）后立即 `git add -- <该批文件显式 pathspec>`（对齐 archive git add 下沉先例）；apply 成功尾声落 apply-manifest.json（文件→sha256 指纹，全量 applied 面=patch 面∪merge 面），供 verify/doctor 做 apply 后漂移检测（staged/worktree 与指纹比对，不一致显式警告）。

## D-change-management-002@v1 apply 前活跃 quick 会话 guard.json 文件集相交 fail-closed 检测
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-002@v1
锚点：未记录
最近确认：23dc755
理由：§64 护栏②：apply（含 archive 内置 apply）前读各活跃 quick 会话 guard.json 的 allowedFiles 声明，与本次 apply 文件集相交——非空交集即拒绝 apply（fail-closed）提示串行化，--force 解锁。判定勿用 changes.last_active 当心跳（只在 CLI 写操作刷新非周期心跳，直接用会误判活跃性）；活跃性判定=guard 存在且会话非完成态（复用 collectRecentForeignDelivery/collectGuardReservedQuicklogIds 既有活跃扫描口径）。

## D-worktree-002@v1 rescue 提示补「落地后立即 git add 锁定」指引
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-003@v1
锚点：未记录
最近确认：23dc755
理由：§64 护栏①尾项：generateRescueCommands 输出末尾追加一行指引——rescue 指令人工执行后立即 `git add -- <files>` 锁定（staged 对 restore/clean 免疫）。纯文案改动。

## D-worktree-003@v1 文件所有权登记表暂不做，记入 ROADMAP
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-004@v1
锚点：未记录
最近确认：23dc755
理由：不做。裸 git 拦不住（git 无 hook 可拦截 restore/checkout 工作区写入），单独做收益不抵复杂度；D-001+D-002 把 sillyspec 面最大杀伤面（apply）管住+窗口秒级化后，裸 git 破坏面只剩理论值。复潮条件：D-001/D-002 落地后仍复现 apply 冲掉或裸 git 冲掉造成实际损失 ≥2 次。

## D-core-engine-008@v1 方案 A——manifest 落变更目录（verify-facts 先例）+ doctor 既有检查项
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-005@v1
锚点：未记录
最近确认：23dc755
理由：用户选 A（2026-09-14 对话轮，确认 manifest 体量后拍板）：apply-manifest.json 落变更目录（verify-facts.json「CLI 全权写审计底稿」同款先例，随归档留存可审计）；漂移检测走 doctor 既有检查项形态（decision-touch-cli-drift D-001/D-002 先例：不加新命令/新步骤/新占位符）。体量依据：每文件≈150B（路径+sha256+JSON 结构），典型 apply 10-40 文件=3-6KB，极端 50 文件<8KB。拒绝 B（.runtime 随清理丢历史，检测时点优势不抵）；拒绝 C（丢 §64 护栏①后半「apply 后丢失/篡改可检测」价值）。

## D-cli-entry-006@v1 change 所有权+心跳——owner_session 列 + 活跃会话拒绝 + --takeover
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-001@v1
锚点：未记录
最近确认：ee966ed
理由：§65 护栏①：changes 表加 owner_session 列（v6 迁移，四处版本号同步 bump——db.js DDL/DB_SCHEMA_VERSION/shared.js CURRENT_VERSION/progress._version）；run/<stage> 与 quick 启动时写 owner（会话标识=sessionId 或 pid@host，首次创建者获得，已有值不覆盖）；每次 CLI 写操作已刷新 last_active（现成心跳）；apply/cleanup/archive/归档内置 apply 前查所有权——owner 非本会话且 last_active 在活跃窗（15 分钟，可配）内 → 拒绝并列出 owner/最后活跃，--takeover 显式接管（重写 owner+留痕）；owner 停活跃（窗口外）→ 放行并提示接管完成。

## D-runtime-003@v1 归档收口——worktree 有未 apply 交付物时归档硬拦
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-002@v1
锚点：未记录
最近确认：ee966ed
理由：§65 护栏②：archive step3（确认归档）前检查 worktree 未 apply 交付面（复用 applyWorktree checkOnly）——非空即阻断归档并给两条出路：先跑 worktree apply 或 --skip-apply 显式跳过留痕（明确知道自己要手动处理）。归档与 apply 不自动串联（自动 apply 在有脏重叠时行为复杂，人确认更稳）。

## D-worktree-004@v1 review 放行通道收紧——allowed_paths 相交校验
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-003@v1
锚点：未记录
最近确认：ee966ed
理由：§65 护栏③：apply 校验的「review 声明放行」路径（reviewAdmittedFiles）加相交过滤——review changedFiles 只放行与该 task allowed_paths ∪ design 清单 ∪ 本变更 linked-change 声明面相交的文件；不相交的外来文件从 admitted 剔除、归入违规清单并显式报告（review 声明了越权文件的嫌疑留审计）。

## D-runtime-004@v1 归因源切换——worktree 模式 changedFiles 取 worktree 分支 diff
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-004@v1
锚点：未记录
最近确认：ee966ed
理由：§65 护栏④：worktree 隔离模式的变更，其 review 草稿/changedFiles 归因一律取 worktree 分支 diff（git diff base..HEAD + worktree porcelain，现 verify 对账已用同口径）为唯一事实源；主仓脏窗口仅用于 in-place-fallback 模式。存量草稿归属逻辑（autoDraftAttribution）按模式分流。

## D-progress-001@v1 方案 A——DB 所有权（owner_session 列 v6 迁移 + last_active 心跳 + 锁内校验）
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-005@v1
锚点：未记录
最近确认：ee966ed
理由：用户选 A（2026-09-14 对话轮单字确认）：changes 表加 owner_session 列（schema v6 迁移，四处版本号同步——db.js DDL/DB_SCHEMA_VERSION/shared.js CURRENT_VERSION/progress._version，附迁移测试）；last_active 既有刷新点即心跳（run 命令每次写操作更新，活跃窗 15 分钟可配 local.yaml change-ownership.heartbeat_minutes）；所有权校验内嵌 withMainRepoLock 锁内。拒绝 B（DB/文件双真相源+平台模式 specRoot 分裂锁易丢+与 last_active 重复）；拒绝 C（§65 实证 warn 挡不住代劳——对方会话不读 warn）。

## D-worktree-005@v1 overlay 隔离消费既有 own/foreign oracle，不做语法校验
状态：implemented
变更：2026-09-15-worktree-dual-truth-gates
原编号：D-001@v1
锚点：src/worktree.js:_overlayBaseline
最近确认：42cef77
理由：消费既有归属 oracle（`src/foreign-declared.js` 的 `splitOwnVsForeignDiffFiles`，声明源=其他 quick 会话 guard.json allowedFiles + 其他变更 design §6 清单，own 优先）。foreign 声明文件在 staged/unstaged patch 道与 untracked 复制道全排除（worktree 取基线 HEAD 版本）。语法/esbuild 探测不做——语言特定、误报率高、CLI 不该带语言工具链依赖。
故障面：oracle 误判（他者声明覆盖本变更文件）→ own 优先判据兜底（loadOwnDeclaredSet 声明过即归 own）；隔离后 worktree 缺并行会话已修 bug 的场景 → 主仓 HEAD 版本本就是干净基线
退役判据：出现比显式声明面更完整的归属事实源（如文件级 mtime 会话锁）时

## D-worktree-006@v1 no-op 过滤放 applyWorktree changedFiles choke point，apply/assess 同口径
状态：implemented
变更：2026-09-15-worktree-dual-truth-gates
原编号：D-002@v1
锚点：src/worktree-apply.js:applyWorktree
最近确认：42cef77
理由：`applyWorktree` step 2 的 changedFiles 计算处（filterDeliverableFiles 之后）一处过滤——apply 与 assess（assess 复用 applyWorktree checkOnly）自动同口径。比对方式：worktree 内 `git hash-object --stdin-paths`（分批，沿用 ql-20260912-010 分批先例）对照主仓 `git ls-tree -r HEAD` 一次取的 blob map；相等即 no-op，剔出 changedFiles/deletedFiles/absentAfterMerge，warnings 列清单。每调用现算不缓存（主仓 HEAD 在 assess 与 apply 间推进时安全）。
故障面：hash-object/ls-tree 失败 → 该批文件保守不剔（保留 changed，退回现状误报而非误放行）
退役判据：apply/assess 改为内容寻址交付（blob 级）时

## D-setup-001@v1 生成物供给走 local.yaml `worktree.supplyFiles`，不做 gitignore 自动探测
状态：implemented
变更：2026-09-15-worktree-dual-truth-gates
原编号：D-003@v1
锚点：src/config-schema.js
最近确认：42cef77
理由：local.yaml 新增 `worktree.supplyFiles`（string[]，精确路径 + glob `*`/`**`，默认空=零行为变化）。worktree create step 5.8（deps 供给）后新增供给步：glob 展开→主仓存在则复制（mkdir -p 父目录），缺失 console.warn；meta.supplyFiles 记录实供清单。gitignore 物天然不进 assess/apply 面（`ls-files --others --exclude-standard` 遵循 .gitignore）。自动探测 gitignore 生成物不做——无法判定哪些是构建必需，误供给噪声大。
故障面：glob 误配展开风暴 → 展开上限帽截断 + 单文件失败不阻断 create；供给物过期（主仓重新生成前）→ 构建期自然报错，与主仓缺生成物同症状
退役判据：项目自带构建输入 manifest 可机读时（自动探测复潮条件同）

## D-unmapped-311@v1 跨仓 worktree 落位按仓可配置（worktree.crossPlacement + 落位注册表）
状态：implemented
变更：2026-10-10-cross-worktree-toolchain
原编号：D-001@v1
锚点：src/worktree-cross.js:crossWorktreePath
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd
理由：local.yaml 新增 `worktree.crossPlacement.<repoKey>: <目录>`，落位该目录下 `<change>--<repoKey>`；注册表 cross-placements.json 保 list/cleanup 可发现性；WSL 分裂（repoRoot 在 /mnt/<盘>/ 而 worktree 不在）时 advisory 警告并给配置指引。
故障面：注册表并发整文件覆盖丢键（读-合并-写缓解，丢失后果=降级旧扫描行为）；placement 目录被外部清理后注册表残留条目（读取方按 meta 不可读不入列降级，重跑 cleanup 删键回收——评审吸收②）
退役判据：git 原生支持 per-worktree 可达性检测或跨仓 worktree 落位改为仓内默认时，注册表与配置键可简化删除

## D-unmapped-312@v1 maven/gradle 默认供给命令改 null（根供给 n/a）
状态：implemented
变更：2026-10-10-cross-worktree-toolchain
原编号：D-002@v1
锚点：src/worktree-deps.js:ECOSYSTEMS
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd
理由：两表项 install 改 null；JVM 系依赖在用户级仓库（~/.m2 / ~/.gradle），worktree 内无本地产物可供给，根供给诚实落 n/a（门控放行集含 n/a）；freshness 的 stale/main-drift 仍以 pom.xml/build.gradle hash 为基准（marker=null 语义不变）。
故障面：冷 ~/.m2 环境下依赖缺失不再于供给期暴露，推迟到构建期（task 级编译验证兜底）
退役判据：maven/gradle 出现标准化的项目内依赖物（如 mvnd 本地仓库配额）时重估

## D-unmapped-313@v1 跨仓主副本直写检测走 apply 时点对账（advisory），hook 实时拦截记非目标
状态：implemented
变更：2026-10-10-cross-worktree-toolchain
原编号：D-003@v1
锚点：src/worktree-apply.js:applyCrossRepoWorktrees
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd
理由：applyCrossRepoWorktrees 对每个有 meta 的跨仓：主副本 baseHash..HEAD 有推进且推进文件集与该仓声明文件面（resolveApplyAllowSet 切片）交集非空 → warning 列证（commit 数/交集文件/核对决策留痕指引），不阻断；跨仓 .git marker + worktree-guard hook 实时拦截记非目标（SillyHub 实证环境无 sillyspec hook，拦截无效且侵入异仓）。
故障面：声明面不全的变更交集恒空漏报（与 apply 既有清单校验治理面重合，接受）；worktree 目录被外部删除（meta 随目录消失无 baseHash 可锚）与 changedFiles 收集抛错分支不适用检测（评审吸收③）
退役判据：跨仓 hook 安装面成为现实约束（平台普遍装载 sillyspec hook）时升级为实时拦截

## D-worktree-007@v1 2026-11-12-baseline-own-declared-skip——两处改动，同一根因（baseline overlay 把「本变更前置产物」与「并行会话脏文件」混进同一个 checkpoint）： ① `src/worktre
状态：implemented
变更：2026-11-12-baseline-own-declared-skip
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-12-baseline-own-declared-skip/design.md
文件：src/worktree.js, test/baseline-own-declared-skip.test.mjs
最近确认：e4b93656e7446e58fd88c9379c1ed6600a399059
理由：两处改动，同一根因（baseline overlay 把「本变更前置产物」与「并行会话脏文件」混进同一个 checkpoint）： ① `src/worktree.js`：`_overlayBaseline` 用既有 `loadOwnDeclaredSet` 计算 `ownDeclaredFiles`（本变更 task 卡声明集 ∩ overlay 文件），文件仍复制进 worktree（保持在场），但 `_createBaselineCheckpoint` 用 pathspec `:(exclude)` 把它们排除出 commit——以未提交态等本变更 Wave 提交收编，`diff baselineCommit..HEAD` 对账即可见。 ② 归档交付面口径：**撤销**。原诊断假设「baseline 带入的并行会话未提交脏文件会被算成本变更交付面」，实测不成立——原 `git diff baselineCommit`（工作区）口径本已排除 checkpoint 内容；改成「只算提交面」反而漏检未提交交付（change-ownership-guards ⑦a/⑦a2 实测变红）。保留原口径，归档残留文件的根因另行诊断（apply 的 docs 通道），本轮不修。

## D-worktree-008@v1 2026-11-16-cross-exclude-dogfood-guard——改 `src/worktree-cross.js` 的 `ensureCrossWorktrees`：`ensureRepoLocalExclude(repoR
状态：implemented
变更：2026-11-16-cross-exclude-dogfood-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-16-cross-exclude-dogfood-guard/design.md
文件：src/worktree-cross.js, test/cross-worktree-placement.test.mjs
最近确认：03e871bfb30c51a26d809d290c8b83b81e886e1c
理由：改 `src/worktree-cross.js` 的 `ensureCrossWorktrees`：`ensureRepoLocalExclude(repoRoot, '.sillyspec/')` 调用前加 dogfood 豁免判定——目标仓 `git ls-files .sillyspec` 非空（自身跟踪 .sillyspec 内容，sillyspec 自托管/dogfood 形态）则跳过追加。选最小切口而非改 `ensureRepoLocalExclude` 本体：函数本体是通用幂等追加器（签名只管"写条目"），"要不要写"是跨仓语义，归调用点判；宿主仓路径零触碰。 背景（2026-11-16 生产实证）：sillyspec 主仓被写入该条目后，显式 pathspec 的 `git add/commit -- .sillyspec/...` 对已跟踪文件报「paths are ignored」exit 1（发布期两笔提交被拦出假失败——报错却部分生效），且 .sillyspec 下新文件从 status 未跟踪提示中消失。本机存量条目已手工清除，本变更为代码面根治。

## D-hooks-005@v1 hook 对已批准 thin 变更放行主仓 git add/commit/mv/rm，且 thin 判定只在非 execute/quick 分支生效
状态：implemented
变更：2026-11-29-hook-thin-flow-passthrough
原编号：D-001@v1
锚点：src/hooks/worktree-guard.js,src/task-tick.js
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262
理由：放 git add/commit/mv/rm，拦 push/checkout/restore/reset/clean/branch 破坏性 flag/worktree remove/stash drop/rm；thin 判定只在 readCurrentStage 返回非 execute/quick 时生效。依据：task tick 回显（task-tick.js）与 CLAUDE.md 交付纪律都要求 agent 在主仓显式 pathspec 提交，拦 git commit 即与协议自相矛盾；只在原分支内判定则 execute/quick 路径零回归，代价是 execute 与已批准 thin 并存时 thin 在主仓写仍被拦（在 worktree 内不受影响）。
复潮条件：若未来 hook 需要区分 agent 正在为哪个变更写文件（变更级归属而非仓级阶段），或引入 sillyspec 主仓 pathspec 提交命令，可重议 Bash 放行面

## D-worktree-009@v1 2026-11-30-worktree-cleanup-main-guard——在 `WorktreeManager.cleanup` 的 mode 推导前做「主仓根归一比较」（复用方法内已有的 `toPosixNorm` 口径：斜杠归一+
状态：implemented
变更：2026-11-30-worktree-cleanup-main-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-worktree-cleanup-main-guard/design.md
文件：src/worktree.js, test/worktree-cleanup-main-guard.test.mjs
最近确认：9e5fceeb96453e4eb22f98de7ea403bb4d0b45fe
理由：在 `WorktreeManager.cleanup` 的 mode 推导前做「主仓根归一比较」（复用方法内已有的 `toPosixNorm` 口径：斜杠归一+小写）：`worktreePath` 解析后等于 `_resolveMainRepoRoot()` 时，把 mode 覆盖为 `in-place-fallback` 并在 details 留痕——后续既有 `isInPlace` 分支自然跳过 salvage、junction 解链、`git worktree remove` 与 fallback `rmSync`。同时给 fallback `rmSync` 加范围守卫：目标只允许位于 `worktreeBase` 子树（`path.relative` 判定）或 `git worktree list --porcelain` 注册的非主 worktree（新增私有助手 `_registeredWorktreePaths`）；其余路径跳过删除并留痕。分支删除步骤对主仓根命中改写为「branch kept」留痕，不再谎报已删。 守卫放在 cleanup 内而非只改探测：探测结果同样可能来自 `runtimeRoot` 口径目录探针与 meta 漂移，清理范围的权威判据应在删除动作之前统一收口。

## D-worktree-010@v1 2026-11-30-worktree-cross-cleanup-fail-closed——在 `cleanupCrossWorktrees` 的非 force 段：把 `gitQuiet(...) || ''` 改为显式判 `null`——`git
状态：implemented
变更：2026-11-30-worktree-cross-cleanup-fail-closed
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-worktree-cross-cleanup-fail-closed/design.md
文件：src/worktree-cross.js, test/cross-worktree-ghost-registration.test.mjs
最近确认：3254995f159106e76b5f4e327faf15c54b5c9eda
理由：在 `cleanupCrossWorktrees` 的非 force 段：把 `gitQuiet(...) || ''` 改为显式判 `null`——`git diff` 或 `ls-files --others` 任一返回 null（git 不可达/仓库损坏）→ `partial` + residual + `continue`，不再落空 diff；catch 分支由「按 force 处理」改为同样 blocked。junction 解链失败时不再只记 details 继续删，而是 `partial` + residual 并 `continue`，阻断后续 `git worktree remove`/目录删除。与同文件 `probeCrossWorktreeEntry`「查询失败按已注册处理」的 fail-safe 口径一致。

## D-worktree-011@v1 2026-11-30-git-helper-error-surface——`git-helper.js` 的 `safeGit` 失败返回改为经 `extractGitErrorLine(errorObj)`：优先用 `errorOb
状态：implemented
变更：2026-11-30-git-helper-error-surface
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-git-helper-error-surface/design.md
文件：src/git-helper.js, test/git-helper-error-surface.test.mjs
最近确认：c4b940a6d9260815fc337562df230d1f853096cd
理由：`git-helper.js` 的 `safeGit` 失败返回改为经 `extractGitErrorLine(errorObj)`：优先用 `errorObj.stderr` 文本，按行 trim 后取首个 `/^(fatal|error):/i` 行；stderr 缺失时退回 `errorObj.message`（`Command failed: …\n<stderr>`）做同样提取；都取不到时取首个非空行。这样锁冲突（`fatal: Unable to create '…/index.lock': File exists.`）与权限/路径错误（`fatal: pathspec … did not match`）等真实原因直接成为 `error` 文本：`wt-commit.js`/`quicklog.js` 的 `/index\.lock|HEAD\.lock|cannot lock ref/i` 退避重试恢复生效，用户错误信息也一次给全。`retryOnTimeout` 判定继续走 `errorObj.code === 'ETIMEDOUT'`，与本改动无关。

## D-worktree-012@v1 2026-11-30-worktree-apply-rollback-selfcheck——`rollbackApply` 函数体开头新增 `const patchFiles = [...new Set([...trackedFiles, ...new
状态：implemented
变更：2026-11-30-worktree-apply-rollback-selfcheck
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-worktree-apply-rollback-selfcheck/design.md
文件：src/worktree-apply.js, test/worktree-apply-rollback-selfcheck.test.mjs
最近确认：64b8556436a81d76ee5c58cd93d9a11a14ff30e8
理由：`rollbackApply` 函数体开头新增 `const patchFiles = [...new Set([...trackedFiles, ...newFiles])]`——回滚完整性自证的两处 `git status --porcelain -- ...patchFiles` 恢复真实依据（原引用未声明变量，ReferenceError 被状态探测的 try/catch 吞掉，自证与二次还原整段死代码）。函数改为导出以便直测。

## D-worktree-013@v1 2026-11-30-git-read-failclosed——审计遗留：`gitQuiet(...) || ''` 把 git 失败（git() 默认 5s 超时、非零退出）折成空结果，门禁读侧 fail-open——ap
状态：implemented
变更：2026-11-30-git-read-failclosed
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-git-read-failclosed/design.md
文件：src/flow.js, src/git-helper.js, src/worktree-apply.js, test/git-read-failclosed.test.mjs
最近确认：75617e378efcdc1529c9920e058021fa9993f9ca
理由：审计遗留：`gitQuiet(...) || ''` 把 git 失败（git() 默认 5s 超时、非零退出）折成空结果，门禁读侧 fail-open——apply 前脏检查空清单=放行（可能误覆盖未提交工作）、hunk 门已提交面空=假绿。方案：git-helper 新增读侧包装 `gitRead`（经既有 safeGit，默认 30s 读档超时，失败返回结构化 `{ok:false,error}`）；5 个调用点按各自语义显式处置失败——worktree-apply 脏门/回滚冲突面/flow diff 显示面各一档，hunk 门按 error/warn 档分档。不改 git()/gitQuiet 既有签名与 5s 写侧默认（70+ 既有调用点零波及），只在新门禁读侧用新包装。范围校正（相对派单原文）：run/command.js 经 grep 无门禁读侧脏检查（剔除）；flow.js:620/633/646 外围是 cmdFlowDiff 只读显示面（降级 warn 非阻断，非门禁）。

## D-worktree-014@v1 2026-11-30-apply-batch-git——审计遗留性能项：worktree-apply.js 六处逐文件 git（Windows 单 spawn 100-150ms 税）。
状态：implemented
变更：2026-11-30-apply-batch-git
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-apply-batch-git/design.md
文件：src/git-helper.js, src/worktree-apply.js, test/batch-git-paths.test.mjs
最近确认：beda31805c89bb3e17d01da7295f54e137509781
理由：审计遗留性能项：worktree-apply.js 六处逐文件 git（Windows 单 spawn 100-150ms 税）。方案：①三方合并的 base/HEAD 版本读取 → git-helper 新增 `batchCatFileContent`（`cat-file --batch`，stdin 喂 `<ref>:<path>` 列表，按序配对，二进制 Buffer 安全；解析骨架与既有 batchStageBlobSha256 同构）；②manifest 指纹 → 直接换用既有 `batchStageBlobSha256`；③rollback/align 的 checkout → chunkPaths 分块批量 + 整块失败回退逐文件（保 per-file 容错与 error 聚合）；④align (d) 循环的逐文件 status/diff → 循环前批量取 dirty set / diff set，循环内改集合查询。派单列四组；实勘补两处同族（:2586 逐文件 diff 与 :2584 同循环、:682 有现成批量先例）。产出等价是硬约束——每处批量形态都与逐文件版做等价性论证并落测试。

## D-worktree-015@v1 2026-12-04-cli-defect-fixes——四个缺陷各自局部修复，不改架构、不新增运行时状态机。
状态：implemented
变更：2026-12-04-cli-defect-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-04-cli-defect-fixes/design.md
文件：src/cli-error.js, src/commit-hint.js, src/index.js, src/stage-review.js, src/worktree-apply.js, src/wt-commit.js, test/cli-error-format.test.mjs, test/commit-hint.test.mjs, test/stage-review.test.mjs, test/worktree-apply-already-applied.test.mjs, test/wt-commit.test.mjs
最近确认：86df231755d2487f8eb32ef3e50ae6ca9f63078c
理由：四个缺陷各自局部修复，不改架构、不新增运行时状态机。①**错误呈现**：把主入口 `main().catch` 的错误格式化抽为可测纯函数 `describeFatalError`（新模块 `src/cli-error.js`），按 `SyntaxError`/模块解析类 `code` 归类为「模块加载失败」并附入口 realpath 与模块包根诊断，业务错误原样输出；`--step` 断言本身不动。②**提交指引**：把「大文件数 → `--pathspec-from-file`」改为逐文件级命令（分块 `git add --` + 同清单 pathspec 级 `git commit`），渲染逻辑抽为 `src/commit-hint.js` 可测。③**归档假阳性**：`apply-manifest.json` 增记 `branch`/`branchTip`；`applyWorktree` 在 meta 有效后先查 manifest——分支已删或 tip 与 manifest 相等即 `alreadyApplied=true, changedFiles=[]` 早退，分支 tip 前进时 patchBase 取 manifest.branchTip（其为祖先时）。④**提交判定**：wt-commit 的 `git commit` 改用 `gitCapture`，成功判定 = exit 0（stderr 纯 warning 不影响），失败取 stderr 的 fatal/error 行。附：⑤`register-stage-review --refresh-hash` 报错文案补 `--from <review.json>` 解法。 **缺陷①根因判定（如实）**：npm shim `/c/nvm4w/nodejs/sillyspec` 是 shell 脚本，`exec node "$basedir_win/node_modules/sillyspec/bin/sillyspec.js"`；`readlink -f` 确认该目录为指向本源码仓的链接，Node 版本两路一致（v24.15.0）。当前同一不匹配命令经两入口实测输出一致（同被 ownership 门拦截），`node --check` 确认 execute/brainstorm 等文件语法正常。因此差异不来自 shim 通道或参数编码，而是两次运行时**被加载的模块内容不同**——高概率是多 agent 并发的写入/编辑竞态（或加载了非当前源码的旧副本），动态 `import` 解析到半写/坏版本抛 `SyntaxError`，而该错误被 `main().catch` 用 `❌ SillySpec 发生错误：` + 原始 ESM loader 栈原样打印，使 agent 误以为 `--step` 业务错误被「伪造」。本轮修的是呈现与诊断面（业务错误不再可能被加载错误冒名、加载错误给出可操作诊断），不改变断言逻辑本身；同一份完好代码下两入口一致性由既有实现保证并加测试锁死。

## D-worktree-016@v2 parent_active（本目录是 MASTER 父包）判 ordinary 带父包标注——修正 v1 故障面措辞（supersedes: D-001@v1 故障面）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-001@v2
锚点：src/worktree-delivery-routing.js:resolveDeliveryRouting
最近确认：81c1ea7c
理由：**用户裁决（2026-12-19 plan 执行前确认门 AskUserQuestion「D-001@v2 裁决边界」：接受 parent_active→ordinary）**——判 ordinary，next 注明「MASTER 父包自身变更，走普通交付契约」。理由（主代理提出、用户过目确认）：① 父包不是被集成编排的对象——集成分支 `sillyspec/master/<parentId>` 是子包交付目标，父包自身若有代码交付，默认分支是其唯一合法目标；② 判 defect 会使 `apply --target-branch`（not_managed_child 拒）与普通 apply（defect 拒）双拒成死路，父包代码交付无任何通道；③ 既有先例 childFlowLaneAdmission 对 `kind !== 'child'` 放行（src/master-status.js:1469）。**其余非子包受管形态**（mixed_role / child_ownership_corrupted / child_ownership_unreadable / approval_without_master / parent_relation_lost / joint_without_master / master_corrupted / master_unreadable / approvals_unreadable）仍一律 defect——v1 故障面该部分不变；v1 故障面中「parent_active 一律 defect」措辞作废。
故障面：若子包目录被误植入 master.json 洗白为父包——identifyManagedRelation 判 mixed_role（目录同时持 ownership，src/master-manifest.js:190）→ defect 兜住；父包目录被删 master.json 后残留 approvals → approval_without_master → defect。
退役判据：沿用 D-001@v1。

## D-worktree-017@v2 unclassified 口径——零分类依据时非二进制全归「无法可靠分类」，有依据未命中才归「其他」（supersedes: D-002@v1 answer 措辞）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-002@v2
锚点：src/worktree-delivery-routing.js:classifyChangeScale
最近确认：81c1ea7c
理由：遵从用户已接受的 D-002@v1 口径（2026-12-19 AskUserQuestion「无依据文件归无法可靠分类」）；**「有依据未命中→other」半边经用户显式确认（2026-12-19 plan 执行前确认门 AskUserQuestion「D-002@v2 另半边」：接受）**：**仓中零分类依据**（.gitattributes 无 sillyspec-test/sillyspec-generated/linguist-generated、local.yaml 无 worktree.scale.*Patterns、meta.supplyFiles 空）时，所有非二进制文件归 `unclassified`（诚实：工具未做任何分类）；**仓中存在至少一个分类依据**时，未被命中的文本文件归 `other`（分类器已工作，剩余即「其他」）；二进制（numstat `-\t-`）与未跟踪文件（无行数）恒归 `unclassified`。回执 `scale.sources` 列出命中的依据类型，供用户理解为何全是 unclassified 并提示配置。
故障面：沿用 D-002@v1。
退役判据：沿用 D-002@v1。

## D-worktree-018@v1 assess 契约增量字段 + apply --json 新错误码（三态 decision 不变）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-003@v1
锚点：src/worktree-apply.js:assessApplyRisk
最近确认：81c1ea7c
理由：我的判断（用户 2026-12-19 接受）：`assessApplyRisk` 返回值新增只读字段 `deliveryTarget{ lane, targetBranch, repo, tip, round, roundState, readyForApply, alreadyIntegrated, defects[] }` 与 `scale{ files, additions, deletions, test{files,additions,deletions}, generated{…}, other{…}, unclassified{…}, sources[] }`；`decision` 三态 `SAFE|WARNING|BLOCKED` 不变（受管子包轮次未签发 → BLOCKED，reasons 明确「禁止 apply 与 cleanup，先完成 execute 由父包签发轮次」）。`apply --json` 失败回执新增 error 码 `managed_child_requires_target_branch` / `managed_relation_defect`，沿用既有 `ok:false + error + errors[]` 结构（r4 D-021 契约增量兼容）。
故障面：无（纯增量）。
退役判据：沿用 D-001@v1。

## D-worktree-019@v1 受管子包 cleanup 非 --force 拒绝并指路，--force 保留为显式人工授权
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-004@v1
锚点：src/worktree.js:WorktreeManager.cleanup
最近确认：81c1ea7c
理由：我的判断（用户 2026-12-19 接受）：现状 `wm.cleanup()` 已由 `hasUnappliedChanges` fail-closed 拦（受管子包未 integrated → hasChanges:true → 非 --force 拒绝），本变更只在拒绝文案与 execute/doctor 收口指引上按 lane 分流（integration_branch → 「受管子包 P3 尚未集成到 sillyspec/master/<父包>，禁止清理；先 apply --target-branch」；defect → 「归属异常，人工核实账本」）；`--force` 不新增拦截（显式人工授权边界不削弱，但留 warning 留痕「受管子包未集成」）。
故障面：无新增拦截，零回归。
退役判据：沿用 D-001@v1。

## D-worktree-020@v1 执行期裁决——task-02 allowed_paths 扩入既有 test/worktree-policy.test.mjs（契约增量直接连带）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-007@v1
锚点：test/worktree-policy.test.mjs:DEFAULTS
最近确认：81c1ea7c
理由：主代理执行期裁决（非破坏性歧义：可逆、局部、不推翻 D-xxx——design §3 与 symbol-impact task-02 行已声明返回结构增量）：**扩入 task-02 allowed_paths 并同步更新既有 DEFAULTS 加 scale 键**。理由：① 该测试红是契约增量的直接连带而非逻辑缺陷，不更新等于让既有面与新契约永久脱节；② 改动仅限 DEFAULTS 字面量加一键，不改断言语义；③ 不扩入则 task-02 无法交付「既有面零回归」的全局验收 1。
退役判据：沿用 D-002@v1。

## D-worktree-021@v1 执行期裁决——applyToTargetBranch checkOnly 3way 探针改临时 detached worktree（主仓零触碰），扩 task-05 allowed_paths
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-008@v1
锚点：src/worktree-target-apply.js:applyToTargetBranch
最近确认：81c1ea7c
理由：主代理执行期裁决（派单「发现真实旁路时必须在执行层修复，不能仅修改提示词」直接适用；不新增授权机制、不改 r4 定稿的前置校验链与正式写路径——只改 checkOnly 探针的执行位置）：**扩入 task-05 allowed_paths 并修复**——3way 探针改在临时 detached worktree（`worktree add --detach` 于集成分支 tip）内执行，冲突 stages 落临时工作区，主仓 index/工作区零触碰，用后 `worktree remove --force` + prune 兜底；`--cached --check` 快速路径不变。
故障面：临时 worktree 创建失败（磁盘/权限）→ 预检 fail-closed（命令层 precheck_exception → BLOCKED）；Windows 下 worktree remove 失败 → rmSync + prune 兜底，残留目录在 os.tmpdir() 不影响主仓。
退役判据：沿用 D-001@v1。

## D-worktree-022@v1 执行期发现——apply --target-branch 正式路径不校验 master-repos.json 登记（r4 契约范围），本变更不改、记剩余风险
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-009@v1
锚点：src/worktree-target-apply.js:applyToTargetBranch
最近确认：81c1ea7c
理由：**不在本变更改**（剩余风险如实登记）：① design 非目标明确不改 `applyToTargetBranch` 前置校验链与写路径（reliability r4 定稿）；② 派单 T07 核心口径「归属缺失/损坏/目标歧义禁止静默降级至 main」已满足——该形态下主仓工作区/暂存区零变化（target-branch 是 plumbing 写集成分支，不碰 main）；③ 判定单源已把它判 defect 并在 assess/普通 apply/cleanup/归档门全链阻断，agent 按 CLI 指引不会走到正式 target-branch；手工显式带全部参数才会触达。建议：下一变更在 applyToTargetBranch 前置链加「父 master-repos.json childRepos 须登记该子包」校验（与 computeCandidateBindings 同序），或由 P3 编排层在正式 apply 前消费 assess --json 的 deliveryTarget.lane===defect 拒绝。
故障面：账本半缺（ownership + branch 在场、repos 缺失）时手工显式 target-branch apply 可成功——不污染 main，但绕过仓映射登记；归档门仍会因 assess/就绪度 defect 阻断后续流程（lane 判定与 apply 路径口径差可见）。
退役判据：applyToTargetBranch 前置链补 repos 登记校验时本条转 implemented 并归档。

## D-cli-entry-113@v2 reason_code 码表治理（修订：族清单以 design 为准；复用含 verify_lint_failed / unknown_facet；applyBlockedReason 映射）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-008@v2
锚点：src/cli-result.js:REASON_CODES
最近确认：17dae4cb
理由：我的判断（采纳 Grill A 一致性层与 B P1-2）：族清单以 design 接口定义为准（approval_ 族含 baseline_drift，新增 interaction_ 族）；复用 DIAGNOSTIC 同名码时含 verify_lint_failed（不用自造 lint_failed）与 unknown_facet，DIAGNOSTIC_CODES 表本身不动；next.js applyBlockedReason 词表（archived / target_missing / ownership_missing 等）映射到 change_archived / change_not_found / ownership_invalid，原字段保留；parity 增第三条「每个 blocked|needs_user 码在命令骨架 Map 有条目」。
supersedes：D-008@v1
故障面：两表并存期映射遗漏——接线点发射表外码；parity 测试与 docs-check 兜底。

## D-worktree-023@v2 start-child 复用检查取消长耗时主仓锁，改为失败重查与目录级指令资产归因（supersedes D-004@v1）
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-004@v2
锚点：src/master-cli.js:1239
最近确认：acc211bc
理由：我的判断：不包长耗时主仓锁（会被 stale 抢占且阻塞其它操作）；wm.create 失败后重查 meta 并短轮询（≤3s），占位 meta（provisioning:true）判 worktree_state_incomplete；git worktree add 自身保证不出现第二棵树。差异归因按根级 meta.json（仅路径===meta.json）与指令资产目录级判据（skill/card 目录的 SKILL.md/卡在当前或 HEAD 含尾锚，覆盖 references/** 漂移），其余一律 userChanges；git status 使用 --untracked-files=all。
supersedes：D-004@v1

## D-worktree-024@v1 不忽略全部工作树差异或自动清理重建既有树
状态：rejected
变更：2026-12-28-master-lifecycle-recovery
原编号：D-010@v1
锚点：未记录
最近确认：acc211bc
理由：否决：会把业务修改误当工具文件丢失，或制造第二棵执行树/破坏事故现场证据。
否决理由：无法区分业务修改与工具生成文件，违反不覆盖用户修改与保留事故现场要求。
复潮条件：若后续引入可验证的工作树快照/基线哈希并获用户批准，可重新评估自动恢复策略。
