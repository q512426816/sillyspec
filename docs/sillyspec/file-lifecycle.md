---
author: qinyi
created_at: 2026-05-31 11:00:00
updated_at: 2026-12-15（2026-12-15 批次：2026-12-15-autotick-change-attribution——`stages` 表新增 `reopen_head` 列（reopen 轮次锚；execute 自动代勾窗口 reopen_head..HEAD，已 reopen 锚缺失/失效停止代勾不降级；不进平台同步载荷）；自动勾选与 flow 哨兵提交证据改「提交归属 × token 配对 × 同笔交叠」口径（foreign-declared partitionCommitsByOwnership + sentinel pairTaskTokensToChange），散文段外 token 不计；前值：2026-12-01（2026-12-01 批次：2026-12-01-archive-epilogue-doctracking——归档收尾提示抽 renderArchiveCommitHint 纯函数按 changes.doc_tracking 分支（platform/never 不入库说明无 A/R/🚨，repo 按暂存实态分措辞 + untracked 归档目录前置 git add）；file-lifecycle.md 同步；前值：2026-11-30b（2026-11-30b 批次：2026-11-30-scan-perproject-expand-retire——scan 步数 10→11 修正；删除 perProject 步骤展开描述与 scan-projects.json 现行产物登记（展开机制已移除，多项目语义由 step prompt「对扫描列表中的每个项目分别执行」循环承载）；file-lifecycle/storage-and-state.md 与 stage-artifacts.md 同步）。前值：2026-11-30（2026-11-30 批次：2026-11-30-runtime-cleanup-blacklist——init.js `RUNTIME_KEEP` 白名单替换为 `RUNTIME_PRUNE` 黑名单（只删可重建缓存：artifacts/scan-runs/scan-projects.json/postcheck-result.json/step-guides/step-guide-state/logs/tmp；state/、temp/、stage-reviews/、stage-reviews-shadow/、merge-backups/、user-inputs.md 等状态/证据/备份面与未知子项保留）；新增 `hasRealLocalAssets` 单源化真实资产判定并兼认 `.runtime/sillyspec.db` 新布局；run/command.js 改用该判定）。前值：2026-11-29b（2026-11-29b 批次：2026-11-29-flow-entry-table-acceptance——轻量道五节+双门：design 第五节入口与边界表、approve 低行裁决门、done contract 对账子步与 acceptance 验收权威子步、flow status 验收清单块、flow-state 新字段 acceptance/acceptance_rendered_at/accept_contract_drift；stage-artifacts.md 新增「轻量道（flow）产物」节）。前值：2026-11-29（2026-11-29 批次：2026-11-29-verify-retire-residual-sweep——verify 退役残留清扫：burst/wall 白名单与 watcher 产物映射去 verify、四阶段 prompt/CLI 文案/文档/skills 同步；scan 下游消费表 verify 列改 archive（TESTING/CONCERNS 失去唯一读者）；gate last/module-impact 回填等 CLI 指路语改收口门口径）。前值：2026-11-28（2026-11-28 批次：2026-11-27-changes-dir-platform-default——变更文档 git 跟踪策略化：local.yaml `changes.doc_tracking` 枚举（platform 缺省|never|repo，config-schema.js 新 changes 段 + resolveDocTracking/readDocTrackingFromRepo）；收口 epilogue 两段式（flow.js 终态：非 repo 不跑 computeArchiveLanding，改 renderDocTrackingEpilogue 单行说明+回退指引，knowledge/docs 面有暂存保留落库指引）；归档链 changes/ 面暂存按枚举短路（complete-handlers.js archiveNarrowedGitAdd docTracking 参数+archiveChangeDirectory 源侧移动/untracked 兜底两处短路；knowledge/extraDocs/docs 面解耦照常；knowledge 段与主探测块 status 加 -uall 修 untracked 顶层聚合漏检）；init .gitignore 条件追加 .sillyspec/changes/（buildSillyspecIgnoreRules）；doctor 增 doc_tracking_migration 迁移指引维度；归档 run 时线 git add archive/ 同分支；前批次：2026-11-26b（2026-11-26b 批次：verify 阶段退役（2026-11-26-verify-stage-retire）——阶段机四阶段（brainstorm→plan→execute→archive）、checkTransition archive 前置改 execute、execute 后直接归档；archive 3→4 步首步「收口实测门」（runArchiveCloseGate = 原 verify-quality-scan 更名，记录前缀 archive-quality-scan-，失败阻断归档）；verify-result/verify-facts/verify-probes/预填注/探针/PASS 封顶/模块死信门/集成证据门全随阶段删除；verify.mode 开关退役（存量键读到忽略）；doctor 增 retired-verify-in-flight 维度 + --legacy-complete-verify 盖戳（legacyCompleteRetiredStage 一次写两态绕 VALID_STAGES）；薄回执更名 close-receipt.md；前批次：2026-11-26（2026-11-26 批次：verify.mode=skip 仓级关停——src/verify-mode.js 开关（local.yaml verify.mode: full|skip，缺省 full）+ run/stage.js 入口短路（不渲染七步 / 不产 verify-result.md 与 verify-facts.json / 全步与阶段 completed / 打印留痕）+ stage-contract.resolveFactsExpected skip→false（archive 不因 facts 缺失 fail-closed）+ run/next.js 改指 archive；恢复=改回 full 后 --reopen；前批次：2026-11-22（2026-11-22 批次：knowledge 词汇通道恒旁路注入登记——`knowledge/glossary.md` 在场即无条件注入「📖 词汇基准」段（execute 阶段级 / quick step1 / Wave 级，不经命中匹配、不占 top-3，`#` 维护注释行过滤后正文超 40 行截断），词汇注入落 `.runtime/knowledge-hits.jsonl` 新 type `vocab-inject`（无 matchedFiles 不进命中分母；Wave 面旁路零遥测）；前批次：2026-10-16（2026-10-13 批次：删除台账登记——src/deleted-ledger.js 与 .runtime/deleted-changes.jsonl：终态转换（deleteChange deleted / unregisterChange archived）事务提交后追加 {name,status,at}（追加-only、fail-open、latest-wins、坏行容错）；sync() 行缺失（serializeForSync null）分支查台账命中终态即合成最小六表载荷补推墓碑（quick-* 豁免）；platform sync --change 失败路径 exit 1 修假成功）；前批次：2026-10-09（2026-10-09 批次：纯墓碑冲突归因记账——spec-sync 纯墓碑形态按被删变更名落 spec-sync-conflict-〈被删变更》.json（kind='tombstone'幂等合并）+全绿同步清陈旧纯墓碑记录（conflicting_paths 空+platform_deleted 非空，kind 无关）+stage-machine _listPendingConflicts 优先读 kind 透传 type='tombstone'）；前批次：2026-09-24（2026-09-24 批次：门禁快照生命周期账本登记——`src/run/gate-snapshot-ledger.js` 与账本 `.sillyspec/.runtime/active-gate-snapshots.json`：create 登记 / cleanup 双清确认后销账，进程被杀残留由下个门禁建快照前 TTL×pid 双闸自愈回收，删除前必经 isSafeLedgerEntry 守卫，不入 git 不上平台）；前批次：2026-09-11（2026-09-11 批次：friction-signal-hint task-07 摩擦信号计数文件登记——`.runtime/friction-tally-<changeName>.json` 与 `quick-sessions/<sessionId>/friction-tally.json` 条目：三类摩擦事件时点写入、quick·verify --done 收尾 consume 清零、归档/change-delete prune、放弃变更残留接受（R-06）；不入 git 不上平台（D-002/D-005））；前批次：2026-09-08 批次：doctor `--gc-unstamped-runs` 存量无戳 execute-runs 一次性清扫（默认 dry-run，`--confirm` 才删；tasks.md / 归档目录名交叉核验，不进 archive 热路径）；归档取证回收（`pruneArchivedChangeRuntime`，delta.md 落盘后按 change 精确删 execute-runs/stage-reviews/verify-runs/apply-pathspec，fail-closed 禁 mtime/后缀匹配，接线在 worktree 无 meta 早退之前）；pre-import 快照写入侧滚动裁剪（`ProgressManager._pruneImportBaks`，import 落 bak 后即回收，默认只留最新 1 份 + `SILLYSPEC_PREIMPORT_BAK_KEEP` 可覆盖，按文件名 ISO 时间戳序、被裁份连 `.bak-wal` 成对删、存活份侧车保留、本次 keepPath 永不裁、fail-open 不阻断 import——此前只写不回收，实证单仓 292 份 / 317MB；口径详见 file-lifecycle/storage-and-state.md §pre-import 快照回收）；前批次：2026-09-07 批次：ghost 判定排除 quick 会话行（quick-<8hex> 按设计无 changes/ 实体目录，stage-machine overview/show 与 doctor-diagnostics D4 同源豁免，cleanup-ghosts 保留 quick 行归档兜底）；前批次：2026-09-04 批次：done-like 幻影变更守卫（--done/--skip/--wait/--continue/--reset/--reopen 目标未物化拒绝静默 initCommand 新建，治指针切库后幻影变更事故）/ progress check-repair 双库分裂探测（指针库与 cwd/.sillyspec 残留库并存报告，两库活跃/目标在旧库 issue 级）/ stage review docHash 失配 gate 自动机械重算放行（verdict 保留 + 审计行，主文档缺失/schema/verdict=fail 不自动刷）；前历史：+change-delete 一等删除命令（status='deleted' 与 archived 语义分离 + 移目录/清 worktree/推平台墓碑，两段式）/ progress show 滞留与疑似完成信号（tasks 全勾未收口 + 超 7 天无活跃）；批次⑥：等待回答跨会话回放（outputStep 📜 历史用户回答块 collectStageWaitHistory / progress show 历史回答摘要行）/ brainstorm 决策记录增量落盘（step3/4 随答追加 decisions.md、step6 对账整理）；批次⑤：worktree --adopt-branch 收编/同名分支菜单/doctor 分支删除收紧（无库保守+review 锚点+native-worktree force 豁免）/brainstorm-auto design 骨架化+豁免短语示例；批次④：apply --stash-dirty 主仓在途改动一等支持（两级恢复+SHA 兜底）/ review.json changedFiles 声明偏差文件放行（Gate1/Gate2 三源扩展）；批次③：端点提取多行装饰器全文化 / 探针1/3 worktree 路径回退 / FAIL 门控重验成本预告 / baseline checkpoint 夹带清单入提交信息；批次②：taskcard 占位符硬拦 / Wave 依赖方向硬拦 + plan-adopt-waves / decisions.md header 模板根治+自动补齐 / quick 新会话缺 --input 拒绝启动 + 位置参数即任务描述 / --file-notes 格式 fail-fast））））
---

# SillySpec 文件生命周期

> 本文档按当前代码重写。它描述的是仓库里已经实现或运行时会暴露的行为，不描述期望设计。

## 文档拆分

| 文件 | 说明 |
|---|---|
| [storage-and-state.md](file-lifecycle/storage-and-state.md) | `.sillyspec/.runtime/`、SQLite、artifact、history、local 配置口径 |
| [stage-artifacts.md](file-lifecycle/stage-artifacts.md) | 各阶段的运行时步骤、变更目录产物、归档和 quicklog |
| [worktree-and-guard.md](file-lifecycle/worktree-and-guard.md) | `sillyspec worktree`、`meta.json`、apply、cleanup、归档/完成时自动清理判定（`hasUnappliedChanges`）、Claude hook 门禁 |
| [platform-workflows-sync.md](file-lifecycle/platform-workflows-sync.md) | 平台模式、workflow check、manifest、SillyHub sync |
| [known-implementation-gaps.md](file-lifecycle/known-implementation-gaps.md) | 当前代码与提示文案/旧文档不一致的地方 |

## 代码依据

本组文档主要对照以下实现：

- `src/init.js`
- `src/db.js`
- `src/scan-postcheck.js`
- `src/knowledge-match.js`
- `src/progress.js`（W6 Step9 后退化为 facade；实际逻辑在 `src/progress/*.js` 子模块：consistency-doctor / change-registry / step-store / stage-machine + shared.js 共享常量。ProgressManager 保留全部公共方法签名 + 4 个被外部直调的私有方法 `_write`/`_renderBatchProgress`/`_updatePlatformLastSync`/`_updateApprovalStatus` 做 delegate，persistence-core `read`/`_write`/`init`/`_ensureDB` 等留本体；外部零感知）
- `src/run.js`（W6 后退化为 barrel；实际逻辑在 `src/run/*.js` 叶子模块：shared / prompt / quick-audit / scan-profile / gates / complete-handlers / complete / stage / command。run.js 仅 re-export 外部 import 契约，外部零感知）
- `src/stages/*.js`
- `src/worktree.js`
- `src/worktree-apply.js`
- `src/hooks/worktree-guard.js`
- `src/workflow.js`
- `src/sync.js`
- `src/machine-interface.js`
- `src/modules.js`
- `src/index.js`
- `src/review-tier.js`
- `src/stage-review.js`
- `src/run/multi-repo-context.js`（跨仓 task 支持：MultiRepoContext 运行时，进程级内存对象，execute 启动构造贯穿 apply/verify）
- `src/run/gate-snapshot-ledger.js`（门禁快照生命周期账本，2026-09-24-gate-snapshot-lifecycle：账本文件 `.sillyspec/.runtime/active-gate-snapshots.json` 随 CLI 进程生死——create 登记、cleanup 双清确认后销账，进程被杀时条目是残留唯一可追踪凭据，下个门禁建快照前按 TTL×pid 双闸自愈回收；条目删除只经 isSafeLedgerEntry 守卫的回收路径，守卫不过零删除）

运行时阶段列表以导入 `src/stages/index.js` 后得到的对象为准。当前导入结果：

| 阶段 | 当前步骤数 | 备注 |
|---|---:|---|
| scan | 11 | 辅助阶段；step 2 后会按项目动态展开 `perProject` 步骤；第 10 步「Extract Project Knowledge」由子代理从 scan 产物提取长期知识，写入 `knowledge/` 正式分类文件并更新 `INDEX.md`（人工/子代理写正式区）；**scan diff 增量命令**（2026-08-16，change 2026-08-16-scan-diff-command）：`sillyspec scan diff [--base <commit>] [--full] [--report]` 用 git diff 算 source_commit..HEAD 漂移清单（A/D/M/R 四分类，`src/scan-diff.js` 复用 `matchFilesToModules` 按 module-map v2 paths 归模块），agent 按清单定点补而非全量重扫；**scan refresh 增量刷新命令**（2026-09-14，change 2026-09-14-scan-incremental-refresh）：`sillyspec scan refresh [--project <名>] [--force] [--json]`（①拍：dirtyCheck fail-closed——in-scope 未提交改动拒绝；三硬门 no-baseline/non-ancestor/quick-depth——`--force` 不可越；软门漂移>100 文件或落后>200 commit 可 `--force` 越；per-doc 基线分组 diff + staleRefs 受影响集 + 手术工单 + guard 握手写 `.runtime/scan-guard.json`（mode=scan-refresh/refreshDocs 白名单/docHashes，worktree-guard 白名单内放行编辑））与 `scan refresh --done [--docs a.md,b.md]`（②拍：内容比对门——未编辑默认不盖章；`bumpScanDocBaselines` per-doc 推进 source_commit/updated_at/generator；postcheck；审计 `.runtime/scan-refresh-<ts>.json`；退出码 0/1/2）。检出极限如实声明：只覆盖带 file:line 引用的检出项，不声称文档与源码一致（staleness advisory 不撤）。连带行为变化：worktree-guard check-1 比对归一 7 位（修复 guard 40 位 vs frontmatter 7 位恒拦存量 bug，恢复同基线放行/异基线拦截）；scan-diff `readSourceCommit` 与 scan-staleness 基线收集统一「全文档→落后最多聚合」（堵 per-doc bump 后 readdir 顺序失真；`collectStaleRefs`/`parseNameStatus` 转导出单源）；**scan 增量模式**（2026-11-14，change 2026-11-14-scan-incremental）：`sillyspec run scan [--incremental] [--force-incremental]` 启动入口层（`src/run/stage.js` scan 启动段，quick/standard/deep 三档统一）跑 `probeCodegraph`（`src/scan-codegraph.js`：探测三态 fail-soft/Windows cmd-shim 解析/形状防御式映射/分级超时）+ `computeIncrementalPlan`（`src/scan-incremental.js`：基线锚落后最多/变化集排除常量过滤/`matchFilesToModules` 归属/篇章影响映射（结构信号→STRUCTURE+ARCHITECTURE、路由信号→INTEGRATIONS）/`_module-map` 对账/软门 100-200（behind 轴前置省大 diff，`--force-incremental` 可越）/quick 深度回退）——可行则四生成步骤按**条件前缀注入段**收窄（只重生成受影响面，`docsToSkip` 篇章零触碰；模块映射压制「已存在则跳过」增量更新；模块卡覆盖等待豁免），guard 写 mode='scan-incremental'（incrementalDocs 白名单内放行外照拦——未受影响面的执行保护，worktree-guard 新分支），收口 `executeScanFinalize` 增量分支统一 `bumpScanDocBaselines` 推进至 HEAD（generator=sillyspec-scan-incremental，staleness 转 fresh；触发条件=guard 会话态判定防残留错标）；不可行自动回退现行全量（路径判定原因一次给全，零回归）。新运行时文件：`.sillyspec/.runtime/scan-incremental-plan.json`（计划快照——启动层原子写、编排各步与收口共读、断点续扫复用、下次 scan 覆盖、不入 git 不上平台）与 `docs/<project>/scan/_module-map-audit.md`（对账报告——索引全量文件 vs 模块 paths 覆盖的未归属清单；`_` 前缀非基线载体，staleness 全 .md 收集读到它取 max 口径无实害；source_commit=本次 HEAD）；**对账口径对齐**（2026-11-15，change 2026-11-15-scan-audit-domain）：对账按注册项目 path 剥前缀比对（子项目 map 历史两种口径并存——backend=项目相对、daemon=全仓相对，覆盖判定双口径任一命中即算），域外文件（其他项目）不进分母与未归属——修复子项目跨域误报（backend 实测 3296 误报→226 真实盲区）；frontend map 中缀 glob（`**/*.tsx`）与 inScope 前缀语义不兼容为已知局限（该仓 map 形态与匹配器错配，归后续匹配器升级）|
| brainstorm | 8 | 独立包含”写设计文档并自审”（第 6 步）、”Design Grill 交叉审查”（第 7 步）、”生成规范文件”（第 8 步，原名”用户确认并生成规范文件”，已去确认门控——设计在第 5 步「分段展示设计」确认过，末步直接生成后展示摘要）；第 2 步加载上下文时含早期规模筛查（明显小变更建议走 quick），并提示按需求关键词查询 `knowledge/INDEX.md`（命中 known-issues/已知坑时方案期规避，不要等到 execute 命中报告）；2026-08-15 D-7 起该步另注入 `{SCAN_STALENESS}` 新鲜度提示（`src/scan-staleness.js` CLI 算 source_commit vs HEAD 落后数：≥50 commit 或 ≥14 天 → needs-refresh——提示核对/重扫而非判文档失效，文档引用是否失效由 docs check 判定；2026-08-16 ql-20260816-009-fb44 修正语义）；fresh/unknown/绿地各有降级文案，advisory 不阻断）；完成时按 design.md frontmatter `scale` 分叉产物（large→四件套进 plan / small→仅 design.md 进 quick）；**`validateBrainstormOutputs` 经 contract `condition(scale≠small)` 豁免 proposal/requirements/tasks 三规则**（2026-08-07 修复：末步 small 指引只写 design.md 后 validator 四件套全 error 撞墙的矛盾；fail-safe：读不到 scale → 四件套全要求，保守走重流程）；2026-08-26 起决策记录增量落盘（坑 brainstorm-decisions-lost-on-interrupt）：step3「对话式探索」每解决一个有实现影响的问题当场追加 `decisions.md`（含文件创建规则：mkdir + frontmatter + 标题；按 D-xxx@vN 判重幂等），step4 用户选定方案后当场落盘一条 architecture 决策，step6「写设计文档」改为对账整理（判重 + 补全字段 + 漏网补写）而非一次性写入——decisions.md 出现时机从 step6 提前到 step3，brainstorm 第 6 步之前会话中断时已确认决策可从文件恢复 |
| plan | 动态 | 默认 9 步（含独立"审查计划"step，按规模分级 tier=self 自审 / tier=independent 独立子代理 + stage review.json）；`plan.md` 解析到任务后插入任务蓝图协调器；全局验收标准模板含集成冒烟引导（集成敏感 task 建议加集成冒烟验收，组件单测全绿 ≠ 集成正确；2026-08-20 起该段为编号清单非 checkbox——机器侧零消费勿留执行态，验收结论统一落 verify-result.md）；postcheck 含确定性校验（结构/可行性/跨任务契约/design 文件覆盖/产物） |
| execute | 动态 | 默认 12 步；Wave 来自 `plan.md`（2026-08-20-task-truth-unify 起 Wave 段为纯 ID 引用行 `- task-XX`，任务注册表唯一真相在 `tasks.md`：`- [ ] task-XX: 名称 [model:xxx] (depends_on: …)`，ql-xxx 等 quick 挂载行正交不收），解析失败时默认 3 个 Wave；完成时 `validateExecuteOutputs` 客观核验存在真实代码变更（plan 有 task 但确证零变更则阻断），Task Review Gate 另做 review.json git 真实性交叉校验；`--done` 时若 tasks.md 全勾（agent 手动 + `complete.js autoCheckPlanFromReviews` 机器勾选双路写 tasks.md，锁 `.tasks.md.lock`）+ 代码客观核验通过则一次性补完剩余 step 直达完成（见后「execute --done 批量完成」）；Wave prompt 含中断续跑引导（429/API 配额/崩溃中断后，tasks.md 已勾选 task 跳过不重跑，`sillyspec status` + `run execute` 回当前 Wave step 续跑）；Wave 调度要求 + acceptance「运行测试」步要求子代理**既跑 lint check 也跑 formatter**（只 check 不 format 会把格式问题留到 commit 被 pre-commit hook 拦）；「确认 worktree 路径」步预告 worktree 内工具链可能缺失（先 `--version` 确认，缺则 `uv tool install`/`uv sync`）；「加载上下文」步 2026-08-16 起符号影响面报告落盘核验（`{SPEC_ROOT}/changes/<change>/symbol-impact.md`，`gates.js` `enforceSymbolImpactGate` 在该步 --done 硬校验：文件存在 + tasks.md 注册表每个 task-XX 在报告中有结论行，缺 → blocked exit 1，防前缀步被一句摘要盖章跳过）；2026-08-21 起每个 Wave prompt 末段含「知识沉淀」指引：Wave 收尾由主代理汇总 task 子代理报告中的项目特有坑，统一追加 `knowledge/uncategorized.md`（避免并行子代理改同一文件冲突），末步「知识库审阅」检查待确认条目并提示用户归类 |
| archive | 4 | 辅助阶段（2026-11-26-verify-stage-retire 起 3→4 步：首步「收口实测门」）；第 4 步必须带 `--confirm`，由 `run/complete-handlers.js`（`archiveChangeDirectory`）移动目录并注销 active change；移动前硬校验 `plan.md` 存在 + module-impact.md「更新结果」表无 pending/待办死信行（`extractPendingDocSyncRows`，2026-08-15 D-5：只查该段表格末列精确匹配 pending/待办/未同步/todo，防代码标识符误报），移动后校验 `design.md`/`module-impact.md`；step2 `extract-module-impact`（**不改名**）2026-08-13 起改为**终审**——module-impact.md 不再由 archive 生成，改由 plan review_plan 步生成首版（large）、execute 各 Wave 主代理汇总更新、archive 终审（活文档全程演化，见下「module-impact.md 多阶段」）。**首步「收口实测门」（noAI，2026-11-26-verify-stage-retire）**：verify 阶段退役后测试实测前移到归档首步——`run/archive-quality-scan.js` 的 `runArchiveCloseGate` 沿用原质量扫描 runner/动态子集三源推断/指纹缓存（记录前缀 `archive-quality-scan-<change>.json`），失败 throw 不盖 completed = 归档被阻断；本仓 `.sillyspec/local.yaml` 置 `commands.test: unavailable`——注意这是「不显式指定命令」而非跳过：执行层回退项目结构推断（package.json scripts.test / pytest）照常实测，失败仍阻断归档；真跳过只有 `test_strategy: skip`（全局、带审计痕）（语义订正 2026-11-26-unavailable-wording-fix）。**verify 阶段已删除**（阶段机四阶段 brainstorm→plan→execute→archive；`run verify` 输出退役指路 exit 2；存量在途变更走 `sillyspec doctor --legacy-complete-verify --change <名> --confirm` 一次写两态盖戳） |
| quick | 3 | 辅助阶段；直接在主工作区实现，不创建 worktree；--done 审计带文档欠账信号——docSyncHint（D-8：改源码无文档 → 一行 warn；O-1 起含 modules 模块归属，matchFilesToModules 纯函数，specBase 由调用点透传，map 缺失降级）+ docsCheckHint（D-6 后续：本次改动 .md 的 file:line 引用校验，失效计数 warn）；知识沉淀全凭 agent 判断：step3 prompt 要求只有遇到真正的项目特有坑（跨变更可复用、未来 agent 可能再次踩到）时才手写追加到 `knowledge/uncategorized.md`，宁缺毋滥；quick --done 不会自动写知识库；--done 完成后，若 guard.json `linkedChanges` 中的关联真实变更其 `tasks.md` 已全部勾选且进度库阶段停在 brainstorm 及之前（未进入完整流程），CLI 会自动调用轻量归档逻辑：将 `sillyspec.db` 中该变更 `status` 改为 `archived`，并将目录移动到 `.sillyspec/changes/archive/<date>-<change>/`，无需再手动跑完整 archive 阶段；2026-08-19 起加阶段闸（fail-closed）——`current_stage` 已走到 plan/execute/archive 的关联变更即使 tasks.md 全勾也不自动归档（execute 完成后 tasks.md 必然全勾而流程未收尾），skip 并提示走原流程；`pm.getChangeStage` 接口缺失或查询抛错同样 skip 不放行**；新会话启动门（坑 quick-no-input-placeholder-title，2026-08-24 用户反馈二期①）：不带 `--input` 且无 `--linked-changes` 可取标题 → **拒绝启动**（exit 2，零沉没成本，QUICKLOG 不落「(quick 任务)」占位条目；精确恢复 `--change quick-<hex>` 与 done-like 操作不受限），位置参数即任务描述（`run quick "需求"`，与 auto 模式建议用法一致）；`--file-notes` 格式 fail-fast（坑 quick-file-notes-format-silent，2026-08-24 用户反馈二期②）：`validateFileNotesFormat`（quicklog.js）逐 `||` 段要求 `path::括注`（`::` 必填、括注内再出 `::` 判疑似漏写 `||`），非法即拒（exit 2）不静默挤错进 QUICKLOG；brainstorm/plan 两道 gate 前 `ensureDecisionDocHeader`（stage-contract.js）幂等补 decisions.md 缺失的 author/created_at frontmatter（坑 decisions-header-late-warning：brainstorm step8 旧模板自带无 frontmatter 的 decisions 样例——模板已补根治，存量靠 gate 前自动补，与 scan-fix-headers 共用 `backfillFrontmatter`） |
| explore | 1 | 只读探索；2026-08-22 起支持用户明确要求时生成 HTML 原型（单文件内联 CSS+JS，保存 `{SPEC_ROOT}/explore/prototype-<名称>.html`，生成要求与 brainstorm 原型对齐；默认只提议不主动写，铁律放行口=「用户明确要求」，后续进 brainstorm 时可复制进变更目录复用为变更原型） |
| status | 3 | 项目级只读快照（非流程推进；查「下一步/当前阶段进度」用 `progress show`） |
| doctor | 5 | 环境和项目自检 |

> **主流程 step1 noAI 化（2026-09-07，noAI 主流程首批）**：brainstorm / execute / archive（原 verify 档）的 step1「进度确认」改为 `noAI: true + _cliAction: progressConfirm`（`src/run/progress-confirm.js`，分发点 `run/stage.js` + `run/complete.js`）——不渲染 prompt，CLI 自动执行（console 直出进度快照；brainstorm 档自动名命中打 change-rename 建议、execute 档附 tasks 勾选计数、archive 档同款提示）后自动推进渲染下一步。步骤名与步骤数不变（存量进度库兼容）。连带修复：`run/prompt.js` 的 persona / 全局护栏 / 完成契约 / 铁律 / 平台路径约束五处「仅 step0 注入」判定改为「首个 agent 可见步」（`firstRenderableIdx`）——否则 step0 noAI 后这些注入整段丢失（行为探针：spec-dir.test.mjs Test4 平台 specDir 断言）；`{PROGRESS_SNAPSHOT}` 占位符及注入分支随之退役（无消费者）。附带收益：scan 的 step1 noAI（2026-09-05 起）此前同样吃这五处 step0 注入的静默丢失——首可见步锚定后铁律/契约/平台块在 scan 首个渲染步恢复（scan 无 persona 项）。

> **`sillyspec review write`（2026-09-07 noAI 主流程批次 T2-4）**：单 task review.json 命令式写入——verdict/notes/evidence 由 agent 参数给（`--spec/--quality/--notes/--evidence`），mechanics（executeRunId marker 优先 / base-head worktree meta 优先 + `--base/--head` 显式覆盖 / changedFiles=diff×allowed_paths 归属切片 + `--changed-files` 覆盖 / diffPaths）全 CLI 代算；已存在拒覆盖（`--force` 越过）；cannot_verify 缺 evidence / 归属切片为空均 fail-fast 报可执行指引（`src/task-review.js` writeTaskReview，CLI case `review write`）。与 `backfill-reviews`（补缺失草稿）`--adopt`（修已存在 mechanics）三件套闭合 review.json 全生命周期。同批：quick test/lint 门禁倒推 B 兜底（审计清单空时回退 `--files` 声明边界判定）；`{LOCAL_COMMANDS}`/`{GIT_DIRTY}`/`{TASKS_CHECKBOX}` 三占位符注入（local.yaml commands 段 / porcelain 清单 / tasks 勾选投影，`run/prompt.js`）。

> **IR 补强批次（change: 2026-09-07-ir-hardening，FR-01~04）**：①**严格模式闸门**——`IR_STRICT_SINCE = '2026-09-07'`（`constants.js`，changes.created_at 字典序比较；`getChangeCreatedAt` 访问器 + `isStrictChange` fail-open）后创建的变更：P3b verify-result.md 探针子节全缺 → ERROR（信封 code `probe_prefill_missing_strict`，envelope 独立路由区分「篡改」与「未生成」）；P3a 主仓 task 卡全部零声明（跨仓卡不计数不豁免）→ `strictViolation`（code `target_files_all_missing_strict`）→ gates ERROR 阻断。存量（< 闸门）skip/WARNING 语义零变化（测试 harness initChange 回填 2026-01-01 锁存量路径）。②**design 清单行级核验**——`validateDesignFileList`（design-facts.js）：清单条目不存在且无 NEW: 前缀 → ERROR（`design_file_ref_invalid`）阻断 brainstorm 末步（决策模块域核验同点位）；glob/`<...>` 占位跳过、清单缺失 WARNING。③**delta 链闭合**——`delta --change` project 从 progress.project 取值（与归档自动路径同口径，null 兜底降级不变）；`buildDeltaReport({withSummary})` 结构化返回 → `writeLastDeltaSidecar` 落 `.runtime/last-delta.json`（两路径幂等）→ `executeScanResumeCheck` 14 天窗口增量核对 advisory。④**acceptsFix 最小件**——`docs check --fix` 修复回执（修复前 N → 重锚 M → 修复后 K 真实重算；`--fix --json` 进 `fixReport.receipt`）；引用类诊断 supportedFixes 全部可逐字执行；`--suggest` no-op 旗标删除（💡 候选行号改 needs-manual 默认输出）。

## docs check 命令（2026-08-15 docs-check-productize；2026-08-18 platform-map-auto-anchors 增 --fix/--dry-run）

`sillyspec docs check [--paths <glob,...>] [--fix] [--dry-run] [--json]`：文档行号引用校验（原 dogfood 私有测试 test/doc-ref-check.test.mjs 产品化）。校验链路只读、可进 CI；`--fix` 是显式写路径（`applyFixes` 为 docs-check.js 内唯一写回面），不传时行为与旧版逐字节一致。

- 实现 `src/docs-check.js`：层1 存在性（collectDocRefs 全文提取 + resolveCandidates 三段回退 + validateRefLines 行号边界）+ 层2 关键词断言（extractExpectedTokensFromLine，keywordAssert 可配缺省开）+ 失效引用修复分类（classifyFix：token 在全量候选唯一命中 → fixable 自动重锚；多命中/零命中/无 token → needs-manual 保守不修，报告候选行号供人工确认）
- 配置 local.yaml `docs-check` 段（paths 缺省 `docs/**/*.md` + `.sillyspec/docs/**/*.md`——2026-08-16 起缺省纳入 scan/modules 产物 / skip / keywordAssert），glob 手写 walker 零依赖、相对源码仓根展开（平台模式同锚）
- `--fix` 写入语义：对 fixable 失效引用按 docLine + 行内偏移定点替换行号——只改行号数字，不改引用文件名与 token；行结束符按原文（CRLF 保持）；同一行多引用按偏移从后往前替换不错位；普通 writeFileSync 整文件写回（文档非多进程竞争的运行时文件）。flag 走 BARE_FLAGS 白名单，未知 `--xxx` 显式 exit 2
- `--dry-run`：预览不写盘；单独传（不带 --fix）也生效——dryRun 置位即 fix 语义生效但零写盘，等于零写盘的修复预览
- exit code：全绿或 `--fix` 后全部 fixable 修复完且无 needs-manual 残留 → 0；仍有 needs-manual 或写回被跳过 → 1；配置错误（不支持的 glob 形态）→ 2（无 --fix/--dry-run 时维持 0 全绿 / 1 无效引用 / 2 配置错误旧口径）
- `--fix --json`：修复统计以 `result.fixReport = {applied, skipped, dryRun}` 附加，stdout 保持纯 JSON 可解析
- dogfood 自身：npm test 的 test/doc-ref-check.test.mjs 已迁移为 runDocsCheck 调用方（白名单 platform-interface-map.md，两层全开）

## 顶层目录口径

当前 `sillyspec init` 会创建或维护以下目录：

| 路径 | tracked | 创建/维护方 | 当前生命周期 |
|---|---|---|---|
| `.sillyspec/projects/` | 是 | `init.js`、scan prompt 人工确认后 | 项目注册表，`*.yaml` 描述项目名、路径、状态 |
| `.sillyspec/docs/<project>/scan/` | 是 | `init.js` 建目录；scan 阶段生成文档；增量刷新 `sillyspec scan refresh`（2026-09-14：①拍工单→agent 定点编辑→②拍 --done per-doc 推进 source_commit——只有核对过的文档吃新基线，未核对保留旧基线下轮覆盖） | 代码扫描产物，workflow `scan-docs` 会检查 |
| `.sillyspec/docs/<project>/modules/` | 是 | scan 可选步骤、archive sync、`modules` 子命令 | 模块索引和模块卡片 |
| `.sillyspec/changes/<change>/` | 是 | `ProgressManager.initChange()` 确保目录（quick session id `quick-<uuid8>` 例外：只作 SQL session key，不建实体目录，避免空残留）；阶段 prompt 写入 | 单个变更包文档和验收产物 |
| `.sillyspec/changes/archive/` | 是 | archive `确认归档 --confirm` 分支 | 已归档变更目录 |
| `.sillyspec/knowledge/` | 是 | `init.js` 建目录；scan「Extract Project Knowledge」步骤产出正式分类知识并更新 `INDEX.md`；quick --done 自动从「根因：」生成 `uncategorized.md` 候选（`src/knowledge-capture.js`）；execute 各 Wave 收尾提示主代理汇总追加 `uncategorized.md` | `INDEX.md`、`uncategorized.md`，以及 scan 提取的 `conventions.md`/`patterns.md`/`known-issues.md` |
| `.sillyspec/workflows/` | 是 | `init.js` 从模板复制 | workflow check 定义 |
| `.sillyspec/quicklog/` | 是 | `src/quicklog.js`（CLI 接管，O_EXCL 锁 + writeAtomic 原子写） | 每次 quick 任务记录（CLI 启动时写「进行中」条目 + 分配 ql-ID，完成时翻「已完成」+ 追加结构化结果块 需求/根因/方案/结果，step3 --output 缺字段则 --done 被拒；关联变更另由 CLI 在各 change tasks.md 追加/勾选。读-改-写经 writeAtomic 原子覆盖，reader 不读半截） |
| `.sillyspec/shared/` | 是 | `init.js` | 共享目录，当前无核心生命周期逻辑 |
| `.sillyspec/workspace/` | 是 | `init.js` | 工作区目录，当前无核心生命周期逻辑 |
| `.sillyspec/.runtime/` | 否 | `init.js`、`ProgressManager`、运行时命令 | DB、artifacts、history、workflow-runs、worktrees、knowledge-hit-report.json、postcheck-result.json、execute-runs（execute task review.json；2026-08-19 起 run 目录含 `change` 归属戳文件——marker 断裂后按戳归属，不再 mtime 最新错配他变更 run；**归档后有戳 run 按 change 精确回收**；**无戳存量不进 archive 热路径，走 `sillyspec doctor --gc-unstamped-runs`**）、stage-reviews（brainstorm/plan/propose/execute 独立审查 review.json；**归档后按 reviewedFiles 首段精确归属回收**）、verify-runs / apply-pathspec-<change>.txt（**归档写完 delta.md 后按 change 精确回收**，口径见 [storage-and-state.md](file-lifecycle/storage-and-state.md) §归档取证回收）、sync-conflict-<change>.json（平台同步双向冲突持久化，resolve 三选一后清理）、spec-sync-conflict-<change>.json（spec 树冲突；2026-10-09 起纯墓碑形态按被删变更归因落盘——从 platform_deleted 路径剥被删变更名（含归档区前缀，剥不出归 __unattributed__）、kind='tombstone'、幂等合并（created_at 首见保持）；全绿同步自动清纯墓碑形态记录（判定式：conflicting_paths 空 + platform_deleted 非空，kind 无关涵盖存量旧格式；混合形态永不清理））、sync-noise-mute.json / spec-sync-follow-reported.json（同步噪音闸与 follower 去重 marker，成功即清/集合变化才重写）、spec-sync-fail-streak.json（spec-sync 连续失败计数——按 label {count,lastAt,lastError}，连续 ≥3 次同步失败升级 🚨 显式告警（归档半态——本地已归档、平台仍「进行中」——此前挂数小时无人知晓，2026-10-16 生产索引损坏事故实证）、任一次成功清零；不入 git 不上平台）、artifacts / workflow-runs / doctor-dumps（**无归属审计类，写入侧滚动保留**最新 100/30/5 份，`SILLYSPEC_RUNTIME_KEEP` 可覆盖——与变更归属类证据的归档精确回收分野，口径见 [storage-and-state.md](file-lifecycle/storage-and-state.md) §无归属审计类产物的写入侧滚动回收）、sillyspec.db.pre-import-<ts>.bak（pull/resolve --take-platform 的 import 前 snapshot；**写入侧滚动裁剪**，口径见 [storage-and-state.md](file-lifecycle/storage-and-state.md) §pre-import 快照回收）、friction-tally-<changeName>.json（摩擦信号计数——gate 失败回滚（gates.js rollbackCompletionAndReturn）/ test·lint 实测失败 / 审查打回三类摩擦事件时点写入；quick/archive 收尾 consumeFrictionHint 计数非零输出一行 advisory 后（D-010 迁自 verify）即删清零；归档与 change-delete 时 pruneArchivedChangeRuntime 一并回收；放弃变更留本机无害残留，接受不强制回收（R-06）；不入 git（.runtime 在 .gitignore）、不上平台（spec-sync UPLOAD_EXCLUDE_TOP_BASE 顶层排除 .runtime，D-002），跨机聚合被结构性禁止——隐私红线 D-005：字段只含计数/类型/时间戳/结构化标签）、quick-sessions/<sessionId>/friction-tally.json（quick 会话摩擦计数同源，quick --done 成功收尾 session 目录整体删除时随之清零）、deleted-changes.jsonl（删除台账——deleteChange/unregisterChange 终态转换事务提交后追加 {name,status,at} 单行 JSON；追加-only 不旋转、写入 fail-open；DB 行被外部物理清除后 sync 台账墓碑分支据此合成最小载荷补推墓碑（2026-10-13-sync-ledger-tombstone，事故 2026-10-13-new-change-e5a27813）；不入 git 不上平台） |

### 平台模式项目根落盘物（不在 `.sillyspec/` 内，不污染源码结构）

| 路径（相对项目根） | tracked | 创建/维护方 | 当前生命周期 |
|---|---|---|---|
| `.sillyspec-platform.json` | 否 | `run/shared.js` `writePlatformPointer`（init/scan/任何 run 带平台参数时） | 恢复指针：供裸调（不带 --spec-root）找回 specDir。status 状态机 ACTIVE→SCAN_COMPLETED，24h STALE 可被 `platform pointer --cleanup` 清理 |
| `.sillyspec-platform-managed` | 否 | 同上（`writePlatformPointer` 三写之一） | **平台接管声明**：`{managed, specRoot 副本, workspaceId, declaredAt}` 四字段，**无过期**（STALE 清理不作用于它）。读侧 `checkPlatformManaged`（宽容：不存在/损坏/managed 非 true → null）。指针缺失但声明存在时 `resolvePlatformSpecDir` 抛 `PlatformManagedError`、`runCommand` 恢复链 exit 1（双入口 fail-closed，防静默建本地进度库）。**唯一删除路径 = `platform disconnect` 三清**（local.yaml platform 段 + 本指针 + 本声明） |

`init.js` 会把 `.sillyspec/.runtime/`、`.sillyspec/local.yaml`、`.sillyspec/codebase/SCAN-RAW.md` 追加到 `.gitignore`；2026-11-27 起（2026-11-27-changes-dir-platform-default）按 `.sillyspec/local.yaml` 的 `changes.doc_tracking` 条件追加——生效值≠repo（platform 缺省/never）时幂等追加 `.sillyspec/changes/`（新变更目录不入库；已跟踪存量不受 gitignore 影响）；repo 值不追加（用户显式选择入库）。注意 `.sillyspec/local.yaml.example`（脱敏配置示例，2026-08-11 起 `init.js` `doInstall` 调 `config-schema.js` `renderExample()` 落盘）**不在** gitignore——它是给人/外部 agent 看的可提交配置发现物；真实 `local.yaml`（含凭据）才 gitignored。

### 项目根指令文件（AGENTS.md 单源，2026-08-30 起）

`init.js` 在项目根写入的 agent 指引文件采用 AGENTS.md 单源方案：

- `AGENTS.md`：**唯一内容源**，`injectAgentsInstructions` 注入完整指引模板（`templates/agents-instruction.md`），版本感知幂等三态四分支；claude/codex 共用同一注入器（`--tool claude,codex` 同选不产生双段）。2026-10-10 起（全量方案）：追加态受管段内容也是完整模板全文——用户自有 AGENTS.md 只在文末追加带版本块标记的完整受管段，原文字节保留。老安装的 `## SillySpec` 旧小段（v≤3.32.3 追加态/injectInstructions 产物）在下次 init 时自动迁移为完整受管段（精确匹配优先，编辑过/CRLF 漂移回退按标题截除）。
- `CLAUDE.md`：薄指针文件，仅含 `@AGENTS.md` 导入行（Claude Code 记忆导入语法），由 `injectClaudePointer` 维护；用户自有 CLAUDE.md 只在文末追加受管指针块。2026-08-02 方案的旧完整态 CLAUDE.md 不自动覆盖，stderr 提示迁移。
- `GEMINI.md` / `INSTRUCTIONS.md`：专属注入面已于 **2026-10-19 下线**——init 不再创建或改写这两份文件，gemini/opencode 选中时指引统一落 AGENTS.md（同注入器同全文）。OpenCode 原生读 AGENTS.md（官方 Rules 文档口径，INSTRUCTIONS.md 属旧口径）；Gemini CLI 现仍默认 GEMINI.md、AGENTS.md 未全面原生，如需自动加载可在其 GEMINI.md 中自行引用 AGENTS.md。既有 GEMINI.md/INSTRUCTIONS.md 不迁移不清理，受管段停留在下线前版本不再刷新（下线语义，用户文件字节保留）。
- 两文件同属「多操作者常改、非交付物」，已加入 worktree 基线 hash / dirty 检测 / `--stash-dirty` 的排除列表（`worktree.js` `computeBaselineHash` 与 `worktree-apply.js` step 4.5，与 `.claude/`、`docs/` 同口径）。

> **平台模式残留清理边界**（`init.js` `cleanupRuntimeResidue`，由 `run/command.js`（`runCommand`）启动时首次执行一次）：
> 当 `specRoot` 指向外部、源码目录的 `.sillyspec/` 含真实资产（判定单源 `init.js` `hasRealLocalAssets`：`changes/`/`projects/` 非空，或 db 存在——兼认旧布局根 `sillyspec.db` 与新布局 `.runtime/sillyspec.db`）时，只清理运行时残留，**不整删 `.runtime/`**。清理采用**黑名单**：仅删除确定可再生的缓存子项（`artifacts/`、`scan-runs/`、`scan-projects.json`（历史遗留，展开机制已移除）、`postcheck-result.json`、`step-guides/`、`step-guide-state/`、`logs/`、`tmp/`），`codebase/` 整删；其余一律保留——含权威状态 `worktrees/`、`sillyspec.db`、`global.json`、`contract-artifacts/`、`execute-runs/`，以及状态/证据/备份面 `state/`（未裁决冲突、`deleted-changes.jsonl` 墓碑台账、`spec-sync-base.json` 基线）、`temp/`（db 损坏回退备份）、`stage-reviews/`、`stage-reviews-shadow/`、`merge-backups/`、`user-inputs.md`（用户原话）；未知子项默认保留（安全侧倾斜）。`local.yaml` 受保护保留——gitignored 凭据文件（平台 init lease 下发 / `local detect` / `platform connect` 写入，含用户手调 mcp 段），删除即永久丢失，2026-08-23 起不再随清理删除（此前曾整删，与平台模式 init 跳过清理的保护语义矛盾）。
> 该清理在 `run/command.js`（`runCommand`）启动时**仅执行一次**：首次处理后写 cwd 根的 `.sillyspec-platform-cleaned` 标记文件，后续每次 `run` 直接跳过。旧版每次启动都打印 `❌ 拒绝删除` 红叉属误导性噪声（清理既不阻塞流程也不动真实资产），已降为 `ℹ️` 一次性提示。

> **drift 场景 `.runtime` 落点（`specDriftAnchor`，坑 execute-runs-isolation）**：
> agent cd 进 worktree 隔离目录跑 plan/execute/verify/archive 时，cwd 命中 worktree 内 checkout 出来的 `.sillyspec` 副本 → `detectWorktreeSpecDrift`（`run/shared.js`）命中 → drift 守卫（`run/command.js`）把 `specBase`/`specRoot`/`specDir`/`pm` 锚回主仓，并在 `platformOpts` 追加 `specDriftAnchor = 主仓 specBase`（**不**设 `specRoot`/`runtimeRoot`——否则触发平台 sentinel，误跳 `triggerSync`/`checkApproval`、误进平台渲染分支）。下游 15 处 `.runtime` 根解析统一调 `resolveRuntimeRoot(platformOpts, localSpecBase)`（`run/shared.js`；优先级：`platformOpts.runtimeRoot` > `platformOpts.specDriftAnchor` > `localSpecBase/.runtime`）→ **execute-runs / stage-reviews / quick-sessions guard 从落盘起即在主仓 `.sillyspec/.runtime/`**，worktree cleanup（整目录删 worktree 物理目录）物理上碰不到 → archive step1 完成度 gate（真相源=磁盘主仓 `review.json`）不再因 cleanup 丢文件阻断。多 change 并行各自落 `<主仓>/.runtime/execute-runs/<各自 runId>/...`（marker 含 `changeName` + `runId` 时间戳全局唯一），无路径冲突。drift 守卫条件 `stageName ∈ [plan,execute,archive]`，不含 quick（quick drift 走 `detectQuickSessionDrift` fail-fast）。

## 主要文件流

```text
sillyspec init
  -> .sillyspec/projects/<project>.yaml
  -> .sillyspec/docs/<project>/scan/.gitkeep
  -> .sillyspec/workflows/*.yaml
  -> .sillyspec/knowledge/{INDEX.md,uncategorized.md}
  -> .sillyspec/.runtime/{sillyspec.db,user-inputs.md,artifacts,history,logs,templates}

sillyspec run scan
  -> .sillyspec/docs/<project>/scan/*.md
  -> .sillyspec/docs/<project>/modules/_module-map.yaml      (optional prompt)
  -> .sillyspec/docs/<project>/modules/<module>.md           (optional prompt)
  -> .sillyspec/knowledge/{conventions,patterns,known-issues}.md  (Extract Project Knowledge)
  -> .sillyspec/knowledge/INDEX.md                           (索引更新)
  -> .sillyspec/.runtime/postcheck-result.json              (scan-postcheck 结构化结果)

brainstorm / propose / plan / execute / archive（verify 已退役）
  -> .sillyspec/changes/<change>/...
  -> .sillyspec/.runtime/sillyspec.db                    (node:sqlite 内置模块 + WAL 模式：journal_mode=WAL + busy_timeout=5000 + foreign_keys=ON，事务提交直接持久化主库文件 + .db-wal/.db-shm 侧车；写前自动备份为 sillyspec.db.bak，读取时主库损坏/为空从 .bak 回退，两者均坏则 fail-loud；2026-08-21 起探测前先设 busy_timeout（防他者 CHECKPOINT 期健康库被误判损坏）且 .bak 回退覆盖前先留 sillyspec.db.corrupt-<ts> 救援副本（主库可能有比 .bak 更新的数据，不静默覆盖丢）；WAL 单写者串行 + SQLITE_BUSY 应用层有限重试，并发安全不丢更新；schema v4：changes 表加 last_synced_platform_ts=base_ts 乐观锁（push 带头标 X-SillySpec-Base-Ts，平台比对 current_pushed_at > base_ts 则 409）+ last_local_modified_ts=本地脏度（全写入路径 _touchLocalModified 触发，读路径 run().changes>0 guard 不标脏）；pull/resolve --take-platform 的 import 事务前另存 sillyspec.db.pre-import-<ts>.bak（独立 .bak 路径，不抢主 sillyspec.db.bak 回退链；import 后 last_local_modified_ts 重置为 pushed_at，D-013 例外；2026-09-08 ql-20260908-004-cdac 起写入侧滚动裁剪只留最新 1 份——此前只写不回收，实证单仓累积 292 份 / 317MB，口径见 file-lifecycle/storage-and-state.md §pre-import 快照回收）)
  -> .sillyspec/.runtime/user-inputs.md
  -> .sillyspec/.runtime/artifacts/*.txt                     (long step output)

execute
  -> .sillyspec/.runtime/worktrees/<change>/meta.json
  -> .sillyspec/.runtime/knowledge-hit-report.json           (启动时按 taskContext 匹配 knowledge)
  -> worktree branch sillyspec/<change>
  -> apply patch back to main workspace, then cleanup

platform sync / pull（双向冲突命中时）
  -> .sillyspec/.runtime/sync-conflict-<change>.json         (push 409 base_ts 过期 / pull 本地脏度+平台更新 命中写，payload 含 change/base_ts/local_modified_ts/platform_last_pushed_at/platform_progress/created_at；platform resolve --keep-local|--take-platform|--abort 后必清防累积，禁止字段级 auto-merge。2026-08-19 起 push 409 先做同机自竞态判定：fresh 重读 DB base_ts 已 ≥ 409 回执 ts（本机并发进程 push 后的回填）→ 刷新 base_ts 有界重试一次自愈、不落本文件；外来推送走原冲突路径。resolve --keep-local 推进 base_ts 后自动重推本地闭环——重推被拒（平台在裁决期间又有更新）时软提示不落新文件，下次常规 sync 按新 base 重新判定)

quick
  -> .sillyspec/quicklog/QUICKLOG-<git-user>.md              (CLI 写入：启动分配 ql-ID 写「进行中」，完成翻「已完成」+ 追加结构化结果块 需求/根因/方案/结果，缺字段则 step3 --done 被拒。2026-08-19 ql-20260819-009 起：启动写「进行中」骨架后立即 triggerSync（run/stage.js guard 块尾）——quick-<hex8> 会话降级走 syncSpecTreeOnly 只推 spec 树，已连接平台时「进行中」占位条目起步即可见于平台快速修复列表，不等第一次 --done；未连接静默跳过、8s 熔断不阻断启动)
  -> .sillyspec/.runtime/quick-sessions/<sessionId>/guard.json  (CLI 启动建：sessionId=quick-<uuid8>，含 baselineFiles/allowedFiles/allowedFilesHash/linkedChanges/quicklogId + specDir 锚定创建时的 specBase。run/command.js 在 quick --done/--status 时调 detectQuickSessionDrift：当前 specBase 无本 session guard、但祖先链别处 specBase 有 → 判跨 specDir 漂移，fail-fast exit 2，治 monorepo cd 子项目后的无声分裂。allowedFilesHash = step1 启动时每个 allowedFile 内容的 sha256 映射 { "<file>": "<sha256>" }，文件不存在/读失败则该 file 不录入；--done auditQuickCompletion 末尾用其检测同文件并发——allowedFile 在 baselineFiles（他者改过）且当前 sha256 ≠ 录入值（我也改了）→ commit 整文件 pathspec 会夹带他者 hunk，CLI warn 给 git add -p/patch 分离指引，advisory 不阻断；旧 guard 无此字段 → 可选链判 undefined 跳过，向后兼容)
  -> CLI appends/checks checkbox in .sillyspec/changes/<change>/tasks.md
  -> (--done 收尾, 2026-08-17) 关联变更 tasks.md 全勾选时 CLI 自动轻量归档：
     status active → archived（sillyspec.db changes 表）+ changes/<c>/ 移动到
     changes/archive/<c>/ + archiveWorktreeCleanup + git add archive/（2026-11-27 起
     changes 面按 changes.doc_tracking 分支：platform/never 短路不入暂存，repo 照旧）
     （判定基于 tasks.md 当前快照；仍有未勾选 task 或无 tasks.md → skip+warn；
     单个变更归档失败 warn 不阻断 quick 完成）
     archiveWorktreeCleanup 在 marker 之后按 change 精确回收该变更的
     execute-runs / stage-reviews / verify-runs / apply-pathspec（ql-20260908-005-7549；
     无戳 execute-run / 无 change 字段的 verify-run 不猜删）
  -> code changes are made in the main workspace
```

> **等待回答的持久化与回放（坑 stage-wait-history-not-replayed，2026-08-26 补强）**：`--continue --answer` / `--done --answer` 的用户回答多处持久化——①进度库 `steps.wait_answers`（JSON 数组：round/answer/question[=--wait 时的步骤 output]/answeredAt，权威源）②`.runtime/user-inputs.md` 追加流水（人工排查用）③`steps.wait_answer` 单值列（旧路径）。回放侧：`outputStep` 经 `collectStageWaitHistory(progress, stageName)`（src/run/prompt.js）把整阶段历史回答渲染为 `### 📜 本阶段历史用户回答` 块（run/continue/done 全部渲染路径都带）——新会话 `run <stage>` 续跑不再重问已答过的问题；`progress show` 每步骤附「历史回答（N 轮，续跑自动回放）」摘要行（每轮 120 字截断，全文在进度库）。

## local.yaml 配置口径

`.sillyspec/local.yaml` 是项目主配置；各段 producer/consumer 与写入时机相互独立（scan step6 调 `sillyspec local detect` 生成骨架 + agent 补策略字段；scan step11 自检核对 local.yaml 与 detect 产出一致——commands 键已由 detect 核验存在性，agent 不再重复核验或标 unavailable；archive/execute step 读 local.yaml 时缺文件先 `sillyspec local detect` 生成骨架再读）：

> **配置键速查（2026-08-11）**：全部已知键 + 生效状态 + 读取点的单一数据源 = `src/config-schema.js`（`LOCAL_YAML_SCHEMA`）。`sillyspec config schema` 打印人类可读树（`--json` 机读）；键分两类——【生效】配了即生效、【声明·路径A 预留·未落地】`dispatch.poll_interval_ms`/`worker_timeout_ms`（consumer `renderSillyHubInstruction` 在 `isPathASupported()=false` 时整段派发指令不注入，路径A 落地后接线，配了暂不生效），表中诚实标出。`sillyspec init` 调 `renderExample()` 落盘脱敏 `.sillyspec/local.yaml.example`（**可提交**，区别于 gitignored 的真实 `local.yaml`），给人/外部 agent 作配置发现物。

- **project.type / commands / test_strategy**（detect 生成段）：producer = `sillyspec local detect`（`src/local-detect.js` `detectLocalYaml`，纯 fs 嗅探、零 AI/零 token、不 spawn 子进程）。**核验版生成逻辑（非闭眼写三件套）**：nodejs 核验 `package.json` 的 `scripts.{build,test,lint}` 存在才写对应键，缺失不写（仅 test/lint 无 build 的项目 build 键不写；`JSON.parse` 失败 throw 中文错误）；maven 写 `mvn compile/test/checkstyle:check`；gradle 核验 `gradlew` 存在用 `./gradlew` 否则 `gradle`；make 的 test 命令从 `Makefile` `test:` 目标解析、build/lint 无则不写；全无 → `generic`（commands 为空对象）。detect 只写这三段骨架，`commands.install`/`env`/`modules`/`known_failures` 等策略字段由 scan agent 按项目实际补充（R-04 防编造：只写能从 package.json/lockfile/构建文件/CI/README 确证的事实）。
- **platform 段**（平台 HTTP API 凭据）：producer = `sillyspec platform connect <url> <token>`（`src/sync.js` `SyncManager.connect`）——ping `/api/health` 验证后写 `{ url（尾斜杠归一）, token, last_connected, user? }`（user 显式 > git user.name > env，见 `resolvePlatformUser`）；consumer = `SyncManager` push/pull（`_getPlatform` 读此段走 HTTP API 同步平台进度）。`platform disconnect` 删 platform 段。
- **mcp 段**（dispatch worker MCP 协议凭据）：
  - producer = 同 `platform connect`（**同源假设** design §7.4：`if (!config.mcp)` 守卫下复用 platform 的 url/token 写 `{ url, token }`；用户已手填 mcp 段则保留不覆盖，R-09）。不同源时 agent 手填 `mcp.url`/`mcp.token`，或设环境变量 `SILLYHUB_MCP_URL`/`SILLYHUB_MCP_TOKEN`（不入盘）。
  - consumer = `readMcpConfig`（`src/sillyhub-mcp/config.js`）：优先级 local.yaml mcp 段（`mcp.url`+`mcp.token` 两键齐全）> env fallback > null；best-effort（文件缺/js-yaml 解析失败全 try/catch 回退 env）、不抛不发网络。三处消费：`client.js` 构造（`_url`/`_token`/`_configured`/`_endpoint`）、`dispatch/probe.js`（`configFingerprint` 缓存 key + no-config 快速路径）、`execute.js` `getDispatchMode`（派发三态 hasConfig 判定）。
  - **platform 与 mcp 段并列、语义独立**：platform 段供 sync 的 HTTP API（平台进度双向同步），mcp 段供 dispatch worker 的 MCP 协议（连 sillyhub 派发任务）；同源假设下 `connect` 一并写两者，不同源则各填各的。
- **dispatch 段**（可选调参）：detect/connect 均不写。仅 `probe_ttl_ms` 生效（agent 确知调优值才填；`dispatch/probe.js` `readProbeTtlFromLocalYaml` best-effort 读）。`poll_interval_ms`/`worker_timeout_ms` 为**路径A 预留·未落地**键（consumer `renderSillyHubInstruction` 注入的轮询/超时文本提及，但 `isPathASupported()=false` 时该指令整段不注入；路径A 落地后接线，配了暂不生效，见 `src/config-schema.js` status=declared）。
- **auto_mode 段**（变更规模自动分类，2026-08-11 接线）：`sillyspec run auto` 时 `runCommand`（`src/run/command.js`）调 `readAutoModeFromLocalYaml`（`src/classify-change.js`）读本段传 `classifyChange` 的 `localConfig`——`force_full_patterns`/`force_quick_patterns`（正则数组，i 大小写无关）匹配需求描述则强制对应模式；非法正则 try/catch 跳过不崩（review-2026-08-09 #30）。detect/connect 不写本段，agent 按需手填。
- **repos 段**（workspace 多仓注册表，2026-08-12 跨仓 task 支持）：producer = agent 手填（detect 不嗅探跨仓路径——跨仓归属是设计决策，非环境探测）；consumer = `parseRepoRegistry`（`src/stages/plan-postcheck.js`，`getOrCreateMultiRepoContext` 调用）解析为 `Map<key, path>`，供 `MultiRepoContext` 构造时按 task 卡 `repo:` 字段查表取跨仓仓根。键名 = task 卡 `repo:` 字段引用的 repoKey，值 = 跨仓仓绝对路径（如 `sillyspec: C:/Users/qinyi/IdeaProjects/sillyspec`）。`main` **不用注册**（隐式 = cwd / specRoot 父目录，design §7.3）。跨仓 change 缺 `repos:` 段或 task 卡 `repo:` 引用的 key 未注册 → `MultiRepoContext` 构造 fail-closed 抛错阻断 execute（约束②：跨仓 apply 走错仓=数据所有权事故，配置错误不降级）。单仓 change（所有 task 无 `repo:`）不读本段，零回归。

doctor 自检报告的修复建议已把 `sillyspec init` 更正为 `sillyspec local detect`（detect 才是 local.yaml 的生成命令）。

## scan 产出的下游消费

> 本表对照 scan 各产物在下游阶段的实际消费（"读" = 阶段 prompt 里含读取/cat 指令；"运行时注入" = 由 CLI 程序化注入，非 agent 自行 cat）。历史上此表缺失，导致 `CODEBASE-OVERVIEW.md`、`STACK.md` 等幽灵引用（scan 不产出但下游仍 cat）长期未被发现，已于 2026-07-24 修复。

| scan 产物 | brainstorm | plan | execute | archive | quick | doctor |
|---|---|---|---|---|---|---|
| （verify 列已随 2026-11-26-verify-stage-retire 退役；archive 列按 `src/stages/archive.js` 实际读取填——TESTING.md / CONCERNS.md 原唯一读者是 verify，现无下游读者） | | | | | | |
| PROJECT.md | 读（总览入口） | 读（总览入口） | 读（总览入口） | — | — | — |
| ARCHITECTURE.md | 读 | 读（含技术栈） | 读 | — | — | 检查存在 |
| STRUCTURE.md | 读 | — | — | — | — | — |
| CONVENTIONS.md | 读 | 读 | 读 | — | 读 | — |
| INTEGRATIONS.md | — | — | — | — | — | — |
| TESTING.md | — | — | — | —（原 verify 读，现无读者） | — | — |
| CONCERNS.md | — | — | — | —（原 verify 读，现无读者） | — | — |
| _module-map.yaml | 读（需求→模块匹配） | 读 | 读（源码定位） | 读（模块卡同步） | 读 | 读 |
| modules/`<m>`.md | 读 | 读 | 读 | 读（回填更新结果表） | 读 | 健康检查 |
| knowledge/INDEX.md | — | — | 运行时注入 | — | 读 | — |
| flows/*.md | — | — | — | — | — | — |
| glossary.md | 术语碰撞时读 | — | — | — | — | — |

说明：
- `INTEGRATIONS.md`、`flows/*.md` 当前无下游消费者（scan 产但无人读），属已知死文档——待后续接消费，或明确承认其仅供 knowledge 提取与人类查阅。
- 技术栈信息统一在 `ARCHITECTURE.md`；早期 `STACK.md` 是 `codebase/` 时代的遗物（`src/migrate.js` 把 `codebase/` 迁到 `docs/<project>/scan/` 时未对应到新 7 份文档），scan 重构后下游 prompt 未同步，已于 2026-07-24 清理。
- `knowledge/` 经 `src/knowledge-match.js` 在 execute 启动时按 task 关键词命中后注入 prompt（落 `.runtime/knowledge-hit-report.json`）；另有**词汇通道恒旁路注入**（`src/knowledge-vocab.js`，2026-11-22）：`knowledge/glossary.md` 在场即在知识注入时点（execute 阶段级 / quick step1 / Wave 级）**无条件**追加「📖 词汇基准」段——不经命中匹配、不占 top-3、零命中也在场；词汇注入落 `.runtime/knowledge-hits.jsonl` 一条 `type: vocab-inject` 记录（与检索命中 `type: inject` 可区分，无 matchedFiles 不进命中分母；Wave 面旁路零遥测参与）。knowledge 注入是 scan 产出**唯一**的程序化注入管道；其余消费都是 prompt 内 cat 指令 + agent 自行解析（module-map 的 tags/aliases/entrypoints 用法即由各阶段 prompt 指导 agent 使用）。

## 机器接口（gate / derive）

`sillyspec gate <stage>` 与 `sillyspec derive <facet>` 是面向 SillyHub driver 模式的**只读查询子命令**（实现 `src/machine-interface.js`，路由 `src/index.js`）。它们复用既有的门控与事实核验引擎，把"埋在 `run <stage> --done` 人类可读输出里的结论"抽象成统一 JSON envelope + 退出码契约。

**只读语义边界（无状态副作用）**：

| 行为 | gate / derive | 说明 |
|---|---|---|
| 写 `sillyspec.db` | ❌ 不写 | 仅调 `ProgressManager.read`，调用前后 db 文件 byte-identical |
| `triggerSync` | ❌ 不触发 | 无自动同步副作用 |
| 推进 step / stage | ❌ 不推进 | 状态推进仍走 `run <stage> --done` 或平台显式调用 |

**唯一例外（取证落盘，非状态写入）**：archive 首步「收口实测门」（`runArchiveCloseGate`）会真实执行 `local.yaml` 的 `commands.test`，并把结果落盘到 `.runtime/verify-runs/<ts>/test-result.json`（目录名保留历史兼容；原 `derive verify-test` / `gate verify` 已随 verify 阶段退役返回 retired）。这是产物取证——记录测试结果事实，不进 `sillyspec.db`、不推进进度。daemon 消费 `verify-test` 的 `data.resultPath` 即可定位该取证文件。

命令面与退出码语义（0=通过 / 1=事实阻断 / 2=无法核验）、envelope schema、facet 白名单（`execute-evidence` / `verify-test` / `task-reviews` / `artifacts`）、TBD-hub-api 待对账清单，以 **[interface-contract.md](interface-contract.md)** 为两仓库对账基准。本组文档不重复这些契约细节；当 envelope schema 或副作用声明变更时，须同步修订契约文档与本节。

sillyspec doctor --json（结构化诊断，平台模式状态分裂检测）
  -> <authoritySpecDir>/.runtime/doctor-diagnosis.json
  （authoritySpecDir = pointer.specRoot 平台模式 / <cwd>/.sillyspec 本地模式；只读检测，不写 db）

sillyspec doctor --dump-db --path <db>
  -> <authoritySpecDir>/.runtime/doctor-dumps/dump-<ts>.json（只读取证：schema_version + 全量 changes + stages）

sillyspec doctor --cleanup-remnant [--confirm]
  -> 删除 0 字节空占位 db（默认 dry-run；--confirm 才真删；只删 size===0，不动有内容的 db）

sillyspec doctor --gc-unstamped-runs [--confirm]
  -> 回收已归档变更留下的无 change 戳 execute-runs（默认 dry-run；--confirm 才 rmSync）。
     归档热路径 `pruneArchivedChangeRuntime` 故意不按 mtime 猜删无戳 run；本命令用
     `reviewedFiles` 的 `changes/<name>/` 首段精确命中归档目录，或与唯一归档 `tasks.md`
     的 task-NN **集合全等**交叉核验。命中活跃变更 / 歧义 / 有戳 / 无归属一律 skip。
     不扩 stage-reviews / verify-runs。口径见 [storage-and-state.md](file-lifecycle/storage-and-state.md) §存量无戳 execute-runs。

sillyspec doctor --align-execute-progress [--confirm] [--change <name>]
  -> 按 plan.md 声明对齐 execute 阶段派生进度戳（默认 dry-run，只报告将补哪些 step；
     --confirm 才落盘：把 execute 阶段所有非 completed step 标 completed，并显式置
     execute stageData.status='completed' + completedAt）。仅当 plan.md 所有 task checkbox
     全勾时才对齐（信任声明、verify 兜底，同 archive 真相源语义）；--change 缺省时按单活跃
     变更自动兜底。典型用于 worktree 已 cleanup（终态）但 execute 派生戳未盖上的死锁场景。
     只写 stages 表 step 状态（经 ProgressManager._write），不改 schema。

sillyspec change-delete <变更名> [--confirm]
  -> 删除变更（2026-08-30 用户反馈①，实现 `src/change-delete.js`）：此前删除靠 git rm +
     借道幽灵清理，且幽灵清理把删除行写成 archived——DB 无法区分「归档」与「删除」，
     事后审计只能回溯 git。现 DB status='deleted'（终态语义与 archived 分离，行保留供审计）
     + 物理移除 changes/<名>/ + `archiveWorktreeCleanup` 清 worktree（未 apply 变更保留
     不误删代码）+ `safeGit add -A` 暂存删除（best-effort）+ `triggerSync` 推终态（sync.js
     见 status='deleted' 上行墓碑 → 平台软删收敛；墓碑终态透传——archived 链发 'archived'
     仅 deleted 链发 'deleted'，2026-09-23 archive-tombstone 修复前一律 'deleted' 致归档链
     被平台当删除软删）。两段式：默认 dry-run 列出待删项
     （DB 行/目录文件数/worktree 未 apply 数），--confirm 才执行（DB-first + 目录删除失败
     回滚 DB；审计落 audit.log action=change-delete）。archived 行拒绝（归档历史走 git 层
     处理）；幽灵行（active 无目录）与孤儿目录（无 DB 行）分别支持仅翻 status / 仅删目录。

execute --done 批量完成（2026-07-28，`run/complete.js`）
  -> 任一 execute `--done` 完成当前 step 后，若满足① plan.md 所有 task checkbox 已勾
     （人工勾，或基于各 task review.json 双 verdict 非 fail 由 `autoCheckPlanFromReviews` 自动勾）
     ② `checkExecuteCodeEvidence` 非"零变更"（防手动勾选伪造空完成），则一次性把剩余
     pending/in-progress step 标 completed，本次 --done 即进入阶段完成分支，后续收尾（Task Review
     Gate、worktree cleanup、execute summary、下一阶段提示）照常走原路径——不绕过任何 gate。
     条件不满足（plan 未全勾 / 代码零变更）时仍按单步推进。这是把"plan 全勾但 progress 戳
     未盖 → 需逐次 --done 7 次"的补救从 `doctor --align-execute-progress` 前移到常规 `--done`。
     不重算 worktree 文件内容、不识别"代码已在 main"，只在 plan 声明 + 代码客观核验双绿时对齐派生戳。

## 核心修正

这版文档相对旧版长文档做了几项关键修正：

- `quick` 不走 worktree 生命周期。hook 在 quick 阶段对写文件放行，只拦截危险 Bash 命令。
- `scan` 当前定义是 11 步（standard/deep；quick 档运行时裁剪为 3 步），不按项目展开步骤表——多项目语义由各 step prompt「对扫描列表中的每个项目分别执行」循环承载（2026-11-30-scan-perproject-expand-retire 移除旧展开机制）。
- `brainstorm` 步骤数从历史 11/13 演进到当前 8（optional 步——协作复用/原型分析/需求范围评估/需求澄清Grill/HTML原型——已内联进相邻必选步，减少 agent 往返）；`propose` 为 7。
- `.sillyspec/local.yaml` 是当前主配置口径；scan prompt 写这里，sync 读写这里，hook 优先读这里并兼容根目录 fallback。各段（project/commands/test_strategy/platform/mcp/dispatch）的 producer/consumer 与生成核验逻辑见上方「local.yaml 配置口径」段（detect 核验 scripts/gradlew 存在性、命令缺失不写键——非闭眼写三件套；mcp 段由 `platform connect` 同源写入或手填/env，readMcpConfig 消费）。
- 平台模式的 `manifest.json` 已接入 scan 完成回调；`workflow-runs` 在平台模式下落盘到 `<runtimeRoot>/scan-runs/<scanRunId>/workflow-runs/`——`run/complete-handlers.js`（`handleScanStageCompleted`）的 scan/archive post-check 已向 `saveWorkflowRun` 透传 `runtimeRoot` / `scanRunId`（本地模式仍落 `cwd/.sillyspec/.runtime/workflow-runs/`，详见 `platform-workflows-sync.md`）。
- `execute-runs`（task review）同样支持平台模式：`run/stage.js`（`runStage`）的 `runtimeRoot` 解析点（`current-execute-run-id` 写入、task review gate、done-like 校验）均已认 `platformOpts.runtimeRoot`，平台模式落 `<runtimeRoot>/execute-runs/<runId>/tasks/<taskId>/review.json`；本地模式仍落 `<specBase>/.runtime/execute-runs/`。`contract-matrix.js` 的 `extractProviderArtifact` / `buildConsumerInjection` / `verifyApiParity` 同步加了可选 `runtimeRoot` 参数，artifact 路径加 `changeName` 维度（`contract-artifacts/<changeName>/<taskName>/endpoints.json`）实现跨变更隔离（旧路径无 changeName，不同变更同名 task 互相覆盖）。`contract-artifacts/` 生命周期：execute Wave 完成时 `extractArtifactsForChange`（`contract-matrix.js`）扫 worktree 提取后端端点（`scanBackendEndpoints` 多框架：FastAPI `.py` / Express `.js,.ts` / Spring `.java`；2026-08-24 坑 endpoint-multiline-decorator-miss 起三框架装饰器为全文匹配——多行装饰器 `@router.get(
 "/path",
 response_model=…)` 路径不在装饰器行，旧逐行正则静默漏扫致 probe5 存量端点误报 missing）→ 落 artifact；原 verify 阶段 parity 对账（`runVerifyParityCheck`）已随阶段退役删除，`verifyApiParity`（`contract-matrix.js`）保留但无生产调用方；产物现存消费者为 `sillyspec validate-artifacts` 契约面校验；2026-08-24 坑 probe5-worktree-single-root-noise 起 `verifyApiParity` 后端端点比对集为**双根并集**（主仓 scanRoot ∪ meta.worktreePath ∪ git-common-dir 主仓根，按 method+path 去重；worktree meta 经 `specBase/.runtime` 优先路径读取——旧实现硬编码 `scanRoot/.sillyspec`，worktree 内运行时永远读不到 meta），前端调用改读真实 worktree 版本（apply 前新代码只在 worktree，主仓里是旧版本）；porcelain 并入统一 `--untracked-files=all`（默认整目录折叠 `dir/` 一项，文件级匹配漏新目录里的文件）；init cleanup 白名单（`RUNTIME_KEEP`）保留。注：`buildContractMatrix` 的 provider 识别 bug（只 classify consumers 不 classify providers）与 `parseTaskDependencies` 表格正则贪婪 bug（`[^|]*` 吃前导 0 → `task-1` 误解析）已修，端点级 contracts/注入方真正生效。
- `archive` 的目录移动已经由 `run/complete-handlers.js`（`archiveChangeDirectory`）在第 4 步 `--confirm` 时执行；未带 `--confirm` 会回退该步骤并提示补参。
- scan 第 10 步「Extract Project Knowledge」把长期有效的项目知识写入 `.sillyspec/knowledge/`（`conventions.md`/`patterns.md`/`known-issues.md` + 更新 `INDEX.md`）；`scan-postcheck.js` 校验产物（INDEX.md 存在、引用文件真实存在）。
- execute 启动时由 `knowledge-match.js` 按 plan.md 的 task 关键词匹配知识库，命中报告注入 prompt 并写 `.runtime/knowledge-hit-report.json`。
- 平台模式残留清理只删缓存、保留权威状态（`worktrees/`、`sillyspec.db`、`global.json`、`contract-artifacts/`、`execute-runs/`），不再整删 `.runtime/`——否则 worktree meta 被清掉会导致 `depsStatus` 恒为 unknown、`branch already exists` 死循环、`worktree doctor` orphan 误判。
- plan→execute Contract 校验（2026-08-20-task-truth-unify D-001@v1 重构为双文件）：`validatePlanForExecute(tasksContent, planContent)`——任务注册表从 tasks.md 解析（`parseTaskRegistry`：checkbox 行 + [model:xxx]/(depends_on:) 行内标注），plan.md 只解析 `## Wave N` 段下纯 ID 引用行（`- task-XX`，遇到非 Wave 标题行退出段）；交叉校验：引用悬空/注册表任务未被任何 Wave 覆盖/一任务多 Wave 重复覆盖/编号断档/旧格式（plan.md 含任务名 checkbox 行）分别拦截并给可照抄新格式示例；三类根因诊断（tasks.md 无 task-XX 行 / Wave 段无 ID 引用 / 旧格式残留）；Wave 标题格式不对（W1/Wave1/波次1）显式报错（引用行不收容、静默退化隐式全并行）。light 级 plan.md 无任务区（任务全在 tasks.md）→ 注册表合成单隐式 Wave（`implicit: true`）串行执行。唯一运行时调用方 gates.js:1549（plan 完成门禁）；gates 三道门（extractTaskIdsFromRegistry/isCurrentWaveAllNoDepsVerify/enforceReviewJsonGate）、complete.js 机器勾选器与 detectExecuteBatchFinish、task-review/progress(doctor align)/doctor-diagnostics D5/taskcard/contract-matrix/run-prompt knowledge 匹配/plan-postcheck 对账/plan.js parseTaskCount·parseTaskNames 全部以 tasks.md 为任务源（Wave 结构仍取 plan.md）。
- `executePlanPostcheck`（`run/stage.js`）的 `resolveChangeDir` 从 `run/shared.js` 导入（W6 Step1 抽出的纯函数；历史上曾误从 `./modules.js` 导入，该模块未导出此函数）。
- `executePlanPostcheck`（noAI，execute 前最后关口）顺序跑确定性校验：`validateBlueprintConsistency`（task 结构/路径冲突/拓扑无环）、`validatePlanFeasibility`（TaskCard 字段齐全/依赖存在/id 连续；2026-08-24 坑 taskcard-placeholder-slip 起**骨架占位符硬拦**——`FR-XX`/`D-XXX`/`src/example/file.ts`/`一句话说明这个 task`/`具体步骤 1`/`可验证的验收条件 1`/`边界约束 1` 未替换视同缺字段，标记清单 `src/taskcard-placeholders.js` 与骨架同源、先剥 HTML 注释再匹配防骨架自述误伤）、`validateCrossTaskContracts`（consumer `expects_from` ↔ provider `provides` 字段对账）、`validateDesignFileCoverage`（`design.md` 文件变更清单 → tasks `allowed_paths` 覆盖对账；未覆盖的源码文件阻断 execute，避免子代理被 allowed_paths 锁死而无权改 → 漏改；2026-08-15 D-2 起 `.sillyspec/docs/` 模块文档亦须认领）、`validateBlueprintConsistency` 内含任务声明 ↔ tasks/ 卡片双向对账（2026-08-15 D-2b；2026-08-20-task-truth-unify 起声明源=tasks.md 注册表，plan.md 旧 checkbox 声明回退兼容：声明任务漏生成卡片——典型尾部文档同步任务——阻断，孤儿卡亦阻断）、`validatePlanArtifacts`（plan.md/tasks/ 产物存在）；Wave 段比对（坑 wave-dep-direction-unchecked，2026-08-24）：**依赖方向硬拦**（depends_on 落同 Wave——execute 同 Wave 强制并行——或后置 Wave → throw 阻断，报错指向 `sillyspec plan-adopt-waves --change <名>` 一键重排；plan-adopt-waves.js：tasks/*.md depends_on → topoSortWaves → 重写 `## Wave N` 段块 + best-effort 同步任务总表 W 列 + 写后复跑 validateBlueprintConsistency；--dry-run 只预览；幂等），仅分组数差异（手工过度串行化）合法保留 warning。`parseFileChangeList`（`change-list.js`）兼容表格与分类列表两种清单格式、表头列顺序自适应，跳过 `.sillyspec/` 非 docs 子路径与「不修改文件」子段，CRLF 容错（2026-08-15 D-2 起 plan 覆盖对账传 `keepSillyspecDocs: true`：`.sillyspec/docs/` 模块文档 = 交付物，须被 task `allowed_paths` 认领，与 worktree apply `resolveApplyAllowSet` 口径一致）；覆盖对账用双向前缀 + glob 容差匹配，与 `quick-recommend` 共用 `change-list.js` 的 `pathMatches`。
- Revision v1：`stages` 表新增 `revision`/`reopened_from_step`/`reopened_at`/`stale_reason` 列；阶段新增 `revising`/`stale` 状态；`sillyspec run <stage> --reopen --from-step <n>` 重开已完成阶段、级联标记下游 stale；`.runtime/postcheck-result.json` 由 `scan-postcheck.js` 的 `writeStructuredResult` 落盘（本地写 `specDir/.runtime`，平台写 `runtimeRoot/scan-runs/<id>`）。
- Reopen 轮次锚（2026-12-15-autotick-change-attribution）：`stages` 表新增 `reopen_head` 列（`db.js` 幂等迁移；`progress.js` read 映射 → `stageData.reopenHead`、`_write` UPSERT 读写；`stage-machine.js reopenStage` 写 reopen 时点 `git rev-parse HEAD`，非 git 仓 null；`--reset` 整体替换 stageData 随之清空；**不进** `serializeForSync` 平台载荷——pull `import()` 重建后已 reopen 变更锚丢失，execute 自动代勾 fail-closed 停止 + 诊断、不降级）。execute --done 自动代勾窗口 = `reopen_head..HEAD`（已 reopen 即 revision>0 且锚缺失/不可解析/非 HEAD 祖先 → 停止代勾不降级）；未 reopen 走 worktree meta `baselineCommit||baseHash` > flow-state `baseline_commit` 基线锚；无锚不扫不勾。自动代勾（execute autoTick / flow governance-autopilot）与 flow 哨兵提交证据口径：提交级归属 `foreign-declared.js partitionCommitsByOwnership`（`isOwnByFacts` 三值，代勾只认 own）× 任务级配对 `sentinel-assertions.js pairTaskTokensToChange`（括号段内变更名精确等于本变更 ∧ task token；无名段须单目录触及；散文段外 token 不计）× 同笔提交文件与 allowed_paths 交叠；哨兵 review.json 两通道维持为独立证据补足。
- 平台指针 fail-closed（2026-07-03）：`resolvePlatformSpecDir`（`progress.js`）在 pointer 存在但失效（specRoot 不可达/损坏/缺字段）时抛 `PointerUnreachableError`，`index.js` 顶层 catch 打印修复引导 + exit 1，**不再静默回退本地孤儿 db**；无 pointer 的纯本地项目不受影响。`sync.js` 用 `safePlatformSpecDir` best-effort 包裹保持容错。逃生口：显式 `--spec-dir`。
- doctor 结构化诊断新增 `execute-progress-plan-mismatch` 维度（2026-07-07，`doctor-diagnostics.js` D5）：检测某 change 的 execute stage status≠completed 但其任务清单所有 task checkbox 全勾（只读 `tasks.md`（2026-08-20-task-truth-unify 起注册表优先，plan.md 回退兼容）+ 只读查 stages 表，**绝不写 db**）。命中即输出 `safe_action` 建议 `sillyspec doctor --align-execute-progress --change <name>`（advisory/WARNING，不阻断任何流程）。写操作由独立的 `ProgressManager.alignExecuteToPlan` 承担（诊断/写分离，D-001@v2）。
- Agent 门控强化（2026-07-09）：
  - **validator 失败回滚**：`completeStep()` 在 validator 之前就把 stage 写成 `completed`，历史上失败分支不回滚导致 DB 与真实产物不一致。现在阶段完成校验（`runValidators`、plan postcheck、Task Review Gate、收口实测）任一失败时，`rollbackStageCompletion()` 把 stage 回滚为 `in-progress`、最后一步重置为 `pending` 并落盘。noAI 末步（`run/stage.js`）与 `continueStep` 完成分支（`run/complete.js`）现已与 `completeStep()` 走同一套 `completeStageGates`（`run/gates.js`，三处接入的共享收尾管线：`handleScanStageCompleted` → `validateMetadata` → `validateFileLocations` → auxiliary 重置 → `runStageCompletionGates` → `handleExecuteWorktreeCleanup`），同样受上述 rollback 保护——修 multi-agent-review §2.1 S1/S2（此前 noAI 末步 / continueStep 完成分支标 completed 后绕过 gate 不回滚）；另 S3：旧 `actualCompleted===actualTotal` 守卫用 completed-only 计数，skip 任一 optional 步骤后 < total 致整条 gate 被跳过，现统一用 `completed‖skipped` 计数。
  - **noAI 步骤 --done 硬门（noai-done-bypass）**：`completeStep()`（`run/complete.js`）在标记步骤 completed 前检测 `currentStepDef.noAI`——--done 落到 noAI step（planPostcheck / scanPreflight / scanPostcheck）时同样执行对应 `_cliAction` 的 CLI 确定性校验（分支对齐 `run/stage.js` 的 noAI 自动执行），校验 throw 则步骤保持 pending 不推进。此前 noAI 校验只在 `run <stage>` 推进路径（runStage）自动执行，agent 对 noAI step 直接 `--done` 会静默标 completed 绕过校验（实证：multi-agent-platform `2026-08-13-spec-sync-visibility` tasks/ 从未生成但 plan 阶段 completed）。
  - **`progress complete-stage` / `update-step` 校验门**：两者曾是零校验后门（`progress.js completeStage/updateStep`）。现在标记 stage completed 前必跑 `runValidators`（经 `_validateStageArtifacts`），失败拒绝；`--force` 为显式逃生口，使用即向 `.runtime/audit.log` 追加审计记录。
  - **Task Review Gate fail-closed**：Gate 自身异常时不再 warning 放行，改为阻断 execute 完成并回滚。
  - **review.json git 真实性交叉校验**（`task-review.js verifyReviewGitEvidence`）：base/head 必须是仓库真实 commit（`git rev-parse --verify`）；base..head 空 diff 的非 low_risk task 报 error；`changedFiles` 与实际 diff 完全不相交报 error；git 环境不可用降级 warning 不误杀。校验目录优先 worktree（`meta.worktreePath`，排除 in-place），回退主仓库。
  - **execute stage validator**（`stage-contract.js validateExecuteOutputs` + `checkExecuteCodeEvidence`）：plan.md 声明了 task 时客观核验真实代码变更——worktree meta 的 `baseHash..HEAD` diff + 未提交改动 → 分支 `sillyspec/<change>` merge-base diff → 主工作区未提交改动，能确证零变更则阻断（"勾选 checkbox 不等于完成实现"），无法判定时降级 warning（fail-open on uncertainty）。
  - **`alignExecuteToPlan` 事实核验**：对齐前调用 `checkExecuteCodeEvidence`，plan 全勾但确证代码零变更时拒绝对齐。
  - **收口实测门**（`run/archive-quality-scan.js`，原 verify 实测对账随阶段退役迁 archive 首步）：archive 首步 CLI 执行 `local.yaml` 的 `commands.test`（10 分钟超时），结果写 `.runtime/verify-runs/<ts>/test-result.json`；实测失败 → 阻断归档并回滚。未配置 test（或 unavailable）降级 warning 不阻断。判账按**完整输出**逐行做（known_failures 豁免匹配在剥 ANSI 后的行上做，块解析逐行扫描容忍杂行），`output_tail` 只留末 4000 字符——失败/豁免行集全量另落 `failure_remaining`/`failure_exempted`（单行截 300 字符、行数截 200，判账本身不受影响；空集不落键），落在 tail 盲区的失败行归因读台账即可、无需全量复跑（坑 55）。
  - **文案修正**：validator 失败提示不再声称 `--skip-approval` 可跳过产物校验（该 flag 只作用于阶段转换/审批检查）；quick 阶段 quicklog 缺失提示同步移除。
  - **wait 步骤答案无选项校验（wait-choice-enforcement 移除，2026-08-16）**：43d4531 曾加 `--answer` 必须命中 waitOptions 的全等校验（防 AI 代答）。实证误伤人工选择（AskUserQuestion 转述标签「方案 A 读侧扩展（推荐）」≠「方案A」全等失配；人工 Other 自由填值同样被拦），而字符串匹配区分不了谁答的、防不了故意代答——经用户拍板移除 `enforceWaitChoice` 及全部调用点。现契约：requiresWait/repeatableWait 的 `--answer` 接受任意非空文本，`waitAnswer` 落原始回答（人工转述形态原样入库）；requiresWait 门本身保留（`--done` 不带 `--answer` 仍 fail-loud 拦截）。`waitOptions` 字段保留，仅用于 wait 提示展示与 CLI `--options` 注入，不再参与校验；`waitFreeAnswer` 标记随豁免语义消失而删除。
  - **status 输出区分操作目标与活跃列表（status-change-pointer-ambiguous，2026-08-14）**：`progress show`/`status` 多变更汇总不再只列「活跃变更 N 个」，新增两行明确语义——「当前操作目标」（多活跃时不带 `--change` 的 run/progress 不隐式选定任一，须显式 `--change`）与「活跃变更记录」（下列为 DB 中存在的活跃记录，非操作目标）；DB 有记录但目录缺失的空壳 change（default/quick-xxx 残留）逐项标注 `⚠️ 目录缺失（残留记录，可用 doctor 清理）`，防止把残留空壳误当操作目标跑错 change。
- **progress show 滞留/疑似完成信号（2026-08-30 用户反馈②，`progress/stage-machine.js` `_stallSignal`）**：7 个「代码全落地但流程没收口」的变更曾挂 38 天无人发现——progress 视图缺中期滞留提示。现 show（单变更详情 + 多变更汇总）对活跃变更输出两类 advisory 提示行：① likely-complete——tasks.md 全勾但 execute 阶段未完成（不限天数；判据与 doctor D5 execute-progress-plan-mismatch 同源，但 D5 藏在 doctor --json 里、日常 show 看不见），提示 `run execute --done` 收口后走 archive（或 doctor --align-execute-progress 对齐派生戳）；② stalled——流程未收口（archive 未 completed）且 last_active 超 STALL_WARN_DAYS（7 天，`progress/shared.js`，与空壳目录 7 天门槛同量级）无活跃，提示继续推进或 `change-delete` 放弃。archive 已完成的变更零提示；checkbox 统计走 `pm.readPlanCheckboxStatus`（tasks.md 唯一真相源）；last_active 解析容错 ISO 与 zh-CN 本地格式（`_parseFlexibleTs`）。
  - **reopen --done stale 回填需 --confirm（reopen-stale-confirm，2026-08-19）**：`--reopen --from-step N` 后 `--done` 无 `--confirm`：不回填 stale、阶段不完成，指引两条路（带 `--confirm` 回填 / 继续 `--done` 跳过 stale）；带 `--confirm`：回填 stale→completed + audit log（action=reopen-stale-backfill）。全 completed+stale 时 `--done --confirm` 走「首个 stale 拉回完成管线」逃生门。completeStage 存在 stale 步骤时拒绝（`--force` 逃生门，审计含 stale 步骤名）；stale 门位于产物校验门之前（`src/progress/stage-machine.js` ~78-108，`src/run/complete.js` ~303-343）。
  - **execute 批量完成 blockedTasks 复核（execute-batch-blocked-tasks，2026-08-19）**：`shouldAutoCheckTask` 加可选 ctx（自动草稿需 changedFiles 非空且实测 diff 非空才勾选）；`detectExecuteBatchFinish` 批量放行前逐 task 复核，blockedTasks（review 缺失或草稿零 diff）阻断批量完成。
- worktree execute 收尾 per-task review 草稿 + assess 顺带修复豁免（2026-07-30，坑 worktree-execute-apply-friction 1/2/4）：
  - **per-task review.json 草稿自动落盘**（坑2，`task-review.js generateTaskReviewDrafts`）：execute 每次 `--done`（`complete.js` execute 块，`detectExecuteBatchFinish` 之后）自动补写缺失的 `.runtime/execute-runs/<exec-id>/tasks/task-XX/review.json`。worktree execute「主 agent 直接实现」模式不走子代理 review 落盘 → review.json 全缺 → Task Review Gate 报「task-XX 缺少 review.json」阻断；现据 `resolveVerifyChangedFiles`（worktree-aware base..head diff）按各 task `allowed_paths`（`parseAllowedPaths` + `pathMatches`）归属，生成 `verdict=cannot_verify` + 非空 `requiredEvidence` 草稿（过 schema，archive 归档前兑现）。幂等：已存在的 review.json（人工/子代理已填 verdict）一律跳过不覆盖；空 changedFiles 的 task 不生成（verifyReviewGitEvidence 判空 diff 伪造）。exec-id 与 Task Review Gate（`gates.js`）/ `autoCheckPlanFromReviews` 同源：`current-execute-run-id-<change>` marker，缺失则 `generateExecuteRunId` + 落盘。
  - **execute run marker 写入原子化（不变量：marker 在则 `execute-runs/<runId>/tasks/` 目录在，2026-08-16 state-split-fixes #1）**：四处 marker 写入点统一改为「先 `mkdirSync(join(runtimeRoot,'execute-runs',<runId>,'tasks'),{recursive:true})` 再写 `current-execute-run-id-<change>`」——修复「目录只随 review.json 写入创建，marker 先落而目录缺失，archive 完成度扫描/漂移兜底落到上个变更的空 run」的并发坑（exec-182944/exec-211357 两度实证）。分层 fail 语义（D-001@v1）：主写入点 `run/stage.js`（execute 启动路径）mkdir 失败**直接 throw**（exit 1 + 修复指引，启动即失败优于事后 review 错配）；`run/gates.js` gate 内补写点 throw 直穿外层 `:494` catch fail-closed 阻断完成；`run/prompt.js` 渲染路径降级（catch 内 `console.error` 留痕 + ID 仍注入 prompt，渲染路径异常不能炸 prompt 输出）；`task-review.js` 草稿路径去 catch 静默（`console.error` 留痕但保 `:763` fail-open 契约，调用方 complete.js/index.js catch 降级不变）。测试 `test/execute-run-dir-fail-loud.test.mjs`（33 断言：四写入点顺序扫描 + 子进程 exit 码 + 分层语义各路径）。
  - **assess 顺带修复豁免 + 一次报全**（坑1/4，`worktree-apply.js assessApplyRisk`）：design §6 文件清单标注「顺带修复」（表格「说明」列，正则 `/顺带修复|附带修复|顺带|drive-?by|incidental/i`，`change-list.js parseFileChangeListDetailed`）的预存债文件，assess 豁免 allowed_paths 严格校验（降 warning 不 BLOCKED）——顺带修预存债是 CLAUDE.md 规则20 鼓励的合规操作，不应被 task 边界卡死。同时 `applyWorktree(checkOnly)` 的 Gate1（文件清单）/Gate3（主区 dirty）不再短路，`assessApplyRisk` 聚合各道 reasons 一次报全（治原逐道挤牙膏）；Gate2 allowed_paths 解析复用 `parseAllowedPaths` + `pathMatches`（与 plan-postcheck/Gate1 同语义容差），消除原内联字面前缀弱匹配漂移。真实 apply（checkOnly=false）仍短路保安全。**apply 文件清单 = `resolveApplyAllowSet`（design §6 清单 ∪ 全部 task allowed_paths，execute 复盘 c）**：design §6 常只列源码、漏测试/产物文件，而 task allowed_paths（plan 阶段产出）已含——apply 若只认 design 清单会在测试/产物文件上误拦（assess 用 task allowed_paths 已放行、apply 用 design 清单又拦，两 gate 口径不一致）；union 后两源并集为准，design/plan 之外完全越界的文件仍拦。
- **Stage Review Gate**（2026-07-16；2026-08-14 tier-plan-level 改造）：brainstorm/plan/propose/execute 的"审查/自检"从当前 agent 自审改为按规模分级。`classifyReviewTier`（`review-tier.js`）判定权归 agent 的 plan_level 自主判断（CLI 只做确定性映射）：plan_level=none/light → tier=self（当前 agent 自审，放行+审计打印），plan_level=full → tier=independent（强制独立审查子代理，与执行子代理一样要求独立上下文）；无 plan_level 的阶段（brainstorm 等 plan.md 未生成）退变更文件数启发式（≤`SELF_REVIEW_FILE_THRESHOLD`（3）→ self，否则 independent）。此前 light + >3 文件会被文件数强制 independent（agent 判定被 CLI 第二套标准推翻且不透明，实证 agent 判 light 自审通过、完成时被 7 文件强制 independent review.json）。tier=independent 时 done gate 要求 `.runtime/stage-reviews/<stage>-<runId>/review.json` 存在且 verdict 非 fail，由 `stage-review.js` 校验（schema + docHash 真实性重算防伪造 + cannot_verify 必须带 requiredEvidence 的反逃逸），异常 fail-closed 回滚（与 Task Review Gate 一致）。plan 的"审查计划"从生成 step 拆成独立 step（fixedPrefix 2→3 步），消除"生成+自检同一次输出"的 self-review。运行时占位符 `{REVIEW_TIER}`/`{REVIEW_TIER_REASON}`/`{STAGE_REVIEW_RUN_ID}` 由 run/prompt.js（`outputStep`）注入 stage prompt。scanProfile（决定 maxAgentCalls）只在 scan 生效、change-risk-profile 的 P0/P1/P2 只管 apply/archive 证据，都不约束这些阶段的审查方式，故新选 plan_level/文件数维度。运行时 marker（2026-07-28，gap 6）：prompt 渲染 `{REVIEW_TIER}` 时（`run/prompt.js`）把本次 reviewRunId 落盘到 `.runtime/current-stage-review-run-id-<stage>(-<change>)`（含 change 防多 change 串台，对齐 execute `current-execute-run-id-<change>`，marker 缺失才 `generateStageReviewRunId()` 生成并落盘）；Stage Review Gate（`stage-review.js` `getLatestStageReviewRunId`）优先读该 marker、fallback 扫 `stage-reviews/<stage>-review-*` 目录（向后兼容无 marker 旧数据），保证 gate 取的 ID == prompt 注入给 agent 的 ID，修复「prompt 多次渲染 / 多次 review 时 gate 取错 ID 读错 review.json」。docHash 失配自动刷新（2026-09-04，坑 stage-review-refresh-hash-manual-forget）：--done 的 gate 检测到「docHash 与主审查文档不匹配」（且仅此错误，经 validateStageReviewWithAutoRefresh）时，与 register-stage-review --refresh-hash 同语义就地机械重算放行——verdict/checklist/requiredEvidence 原样保留，reviewerNotes 追加 docHash auto-refreshed 审计行 + 控制台 🔄 留痕，忘跑手动 --refresh-hash 不再拦一轮；主文档在候选基准下均不存在（路径伪造/错位）、schema 失败、verdict=fail 一律不自动刷新照常阻断，写盘失败回落原失败结果（fail-closed 不降级）。doctor --align-execute-progress 的前置门（enforceAlignExecuteReviewGate）保持只读契约不接自动刷新。
- **scan profile 显式选择 + quick 平台快速接入**（2026-07-31）：`computeScanProfile`（`run/scan-profile.js`）新增 `--quick`/`--standard`/`--deep` 显式 flag，优先于按规模自动判定（三档互斥由 `run/command.js` `PROFILE_FLAGS` 检测，同时给≥2 个 exit 2）；`estimateSourceSize` 扩 `skipDirs`（补 `.next`/`.nuxt`/`coverage`/`.svelte-kit`/`target`/`vendor`/`.turbo` 等构建产物目录）+ `maxDepth=6` 兜底，修小项目因产物目录里的海量 `.js` 拉高 fileCount/sourceBytes 误判 deep。quick 档（显式 `--quick` 或小项目自动判定）只产 4 份核心文档（PROJECT/ARCHITECTURE/CONVENTIONS/STRUCTURE），frontmatter 标 `scan_depth: quick`；`scan-postcheck.js` 改 profile 感知（`SCAN_REQUIRED_DOCS_QUICK` 4 份 vs `SCAN_REQUIRED_DOCS` 7 份，`constants.js`），quick 平台模式不再因缺 INTEGRATIONS/TESTING/CONCERNS 判 failed，落 `completed_with_warnings` + `quick_profile_notice` informational check（归 `quality_warnings`）；`complete-handlers.js` 透传 `stageData.scanProfile` 给 postcheck、且主路径 manifest 写 `scan_profile.{mode,reason}`（平台据 `mode=quick` 区分接入态 scan）；深度扫描识别 `scan_depth: quick` 后即使 source_commit 匹配也允许覆盖升级为完整文档（`stages/scan.js` step5 覆盖保护新增规则）。
- **工具驾驭复盘 4 坑确定性修复**（2026-08-06，change `2026-08-06-sillyspec-self-tooling-fixes`）：
  - **stage review gate marker 缺失自生**（坑1，`run/gates.js:298`）：tier=independent 且 `getLatestStageReviewRunId` 返回空（execute 批量完成跳过 prompt 渲染、prompt 未落 marker 等场景）时，gate 自身调 `generateStageReviewRunId()` + `stageReviewMarkerPath()` 写盘 + `mkdirSync`，让 gate 读到确定 ID——错误路径从 `execute-null`（不可执行）变为 `execute-review-<review-前缀 id>`（可执行）。补充 gap 6（prompt 渲染时落 marker）的兜底：prompt 路径未走到时 gate 路径自生，两条落 marker 路径互不依赖。marker 文件名 / 位置不变（`current-stage-review-run-id-<stage>(-<change>)`）。
  - **worktree apply 交付物过滤精细化**（坑3，`worktree-apply.js#filterDeliverableFiles`）：apply 时排除 `.sillyspec/changes/` + `.sillyspec/.runtime/` + `.sillyspec/quicklog/` + `meta.json`，**保留 `.sillyspec/docs/`（dogfood 模块规范文档视为交付物，随变更 apply 回主仓）**。原一刀切排除整个 `.sillyspec/` 导致模块文档改动滞留 worktree 分支（exec-g defer 项落地）。`verify-postcheck.js` 改 import `filterDeliverableFiles` 去双写；`index.js` apply / assess 自动 apply 的用户面消息同步为「changes/.runtime/quicklog 不自动 apply，模块文档 docs/ 会自动 apply」。
  - **archive CLI 下沉 git add**（坑4，`run/complete-handlers.js:1050`）：`unregisterChange` 后 CLI 确定性 `safeGit add -- .sillyspec/changes/archive/ + .sillyspec/docs/`，不靠 archive step5 prompt 驱动；2026-11-27 起 changes/archive 面按 `changes.doc_tracking` 分支（platform/never 短路不入暂存——init 已写 gitignore 行，add ignored 路径会报 fatal；knowledge/docs 面与枚举解耦照常）。step5 prompt 的 git add 已精确化（`git add .sillyspec/changes/archive/` + `git add .sillyspec/docs/<project>/modules/`，勿用 changes/ 或 docs/ 整目录——会裹挟其他活跃变更；坑 index-staged-cross-change-contamination），保留作幂等兜底。safeGit 失败不阻断归档（目录已移动 + change 已注销），由 step5 prompt + agent `git status` 核对兜底。2026-12-01 起（2026-12-01-archive-epilogue-doctracking）归档收尾提示块同样按 `changes.doc_tracking` 分支，由纯函数 `renderArchiveCommitHint` 渲染：platform/never 输出「变更文档不入库」说明（不产归档 commit 命令、无 A/R 断言与 🚨；knowledge/docs 蒸馏面已暂存时保留蒸馏落库指引），repo 按暂存实态分措辞（确在暂存区才断言 A/R；归档目录 untracked 时命令前置 `git add -- .sillyspec/changes/archive/<name>/`，照抄不 fatal）。
  - **归档清理 runId marker**（2026-08-10，`run/complete-handlers.js#archiveWorktreeCleanup`）：归档时除 worktree cleanup 外，顺带清理该 change 的 execute / stage-review runId marker（`current-execute-run-id-<change>` + `current-stage-review-run-id-<stage>-<change>`，normal + 自愈分支共用）。marker 只服务 execute→archive 期间，归档后无读者；只写不删会让 `.runtime/` 随变更数无限累积（单仓库几十个）。runtimeRoot 解析同写入侧 `resolveRuntimeRoot(platformOpts, specBase)`（锚主仓，平台模式不误清理）。失败仅 warn 不阻断归档。
  - 坑5（多代理中间态 import 链污染，D-05）架构级延后入 [ROADMAP.md](../../ROADMAP.md)。
- **跨仓 task 支持**（2026-08-12，change `2026-08-11-cross-repo-task-support`）：单个 change 的 task 可分散到主仓 + 多个跨仓仓实现（dogfood 自指、monorepo 多包仓等场景）。**单仓 change 零回归**（所有 task 无 `repo:` → MultiRepoContext 退化为 `{main:{...}}` 单值 map，7 个调用点全走原路径）。跨仓机制要点：
  - **task 卡 frontmatter 扩展**：`tasks/task-NN.md` 新增可选 `repo:`（缺省='main'，不写=主仓 task）、`base_commit:` / `head_commit:`（CLI 双锡点，跨仓 task 专用）。`base_commit` 由 CLI 派发前实时 `git -C <跨仓仓根> rev-parse HEAD` 落盘锁 base（防同 Wave 多 task 改同跨仓仓时 HEAD 推进致 diff 漂移，约束①）；`head_commit` 由 agent 在跨仓 task 子代理 commit 后、写 review.json 前落盘。`parseRepo`/`parseBaseCommit`/`parseHeadCommit`（`plan-postcheck.js`）解析。跨仓 task 的 `allowed_paths` 指**相对跨仓仓根**的路径（非主仓根）。
  - **local.yaml `repos:` 段**（见上方「local.yaml 配置口径」）：跨仓仓注册表 `Map<key, path>`，`main` 隐式不注册。跨仓 change 缺注册 → fail-closed 抛错（约束②）。
  - **MultiRepoContext 运行时**（`src/run/multi-repo-context.js`，进程级内存对象，不入库不持久化，随 CLI 进程生死）：execute 启动时由 `getOrCreateMultiRepoContext`（`run/shared.js`）构造一次，贯穿 execute/apply/archive 不重建（G2）。`resolve(repoKey)` 返回 `RepoEntry`（含 `gitDir`/`worktreePath`/`projectRoot`/`isMain`/`resolveHead`/`resolveBase`）；主仓 `isMain=true` 读 meta，跨仓 `isMain=false` 实时 git 验证可达（fail-closed）。`hasCrossRepo()` 判是否含跨仓 task（execute prompt 分叉用）。
  - **pathOwners 按仓分段**（`plan-postcheck.js`）：`pathOwners` 改按 `(repo, path)` 二元组聚合（键=`${repo}|${path}`），跨仓 task 与主仓 task 同名物理路径分属不同 repo 不判冲突。`validateDesignFileCoverage` 支持 design §6 按仓分段（段头 `## <repo> 仓变更`），跨仓仓路径相对跨仓仓根对账。
  - **execute prompt per-task workdir**（`execute.js buildWavePrompt`）：签名加 `ctx`（MultiRepoContext）。有 ctx 且本 Wave 含跨仓 task 时，注入 per-task workdir 多值表（主仓 task workdir=主仓 worktreePath，跨仓 task workdir=跨仓仓根）+ 跨仓 task commit 指引（直接改跨仓仓主干+commit，不经主仓 worktree、不建分支）+ 双锡点说明；无 ctx 或单仓 Wave → 沿用旧单值 worktreePath（零回归）。同 Wave 允许主仓+跨仓 task 混合。
  - **跨仓 task review.json**：路径仍主仓 `.runtime/execute-runs/<runId>/tasks/task-XX/review.json`，但 `base`/`head` 是**跨仓仓的 commit**（取 task 卡 `base_commit`/`head_commit` 锡点，非瞬时 HEAD）。`review.repo` 字段（缺省='main'）标该 task 所属仓，`verifyReviewGitEvidence`/`validateTaskReviews` 按 `review.repo` 切 gitDir（跨仓 gitDir=跨仓仓根）。schemaVersion 读侧接受 `[1,2]`（`REVIEW_SCHEMA_VERSIONS_ACCEPTED`，向后兼容旧 v1 review）；写侧常量 `REVIEW_SCHEMA_VERSION=1`（与 stage-review 共享，跨仓 task 草稿追加 `repo` 字段而非升 v2）。
  - **跨仓 apply = no-op**（`worktree-apply.js` G1）：跨仓 task 的代码由子代理直接 commit 到跨仓仓主干（落盘即落地），主仓 apply 对跨仓 task 不打 patch、不 cleanup——只校验 `review.head` 是跨仓真实 commit。`resolveApplyAllowSet` 返回 `Map<repo, Set<path>>` 按 repo 切片。主仓 task 走原 apply 路径不变。
  - **跨仓 verify per-repo cwd**（`verify-postcheck.js` A6）：`runVerifyTestCheck` per-repo cwd，跨仓仓有 `package.json` 则在该仓根跑 `npm test`（决策④），无则跳过+warn；跨仓仓只跑 full npm test，不参与 module 子集策略（module 配置主仓强相关）。`resolveVerifyChangedFiles` per-repo 取 diff 合并。
  - **不涉及生命周期/DB schema**（design §7.5/§8）：MultiRepoContext 是运行期内存对象，不跨进程、不持久化、无状态机；进度库（sillyspec.db）仍是主仓单库；review.json 多一个可选 `repo` 字段（JSON 文件，非 DB 列）；`db.js DB_SCHEMA_VERSION` 不变。跨仓仓的 git commit 由 task 子代理负责，SillySpec 不管理跨仓仓生命周期。

> **auto driver 化批次（change: 2026-09-08-auto-driver，FR-01~05）**：①**SS-META 元数据块**——auto 模式每步 prompt 尾部单行 `<!--SS-META:{json}-->`（stage/stepIndex/stepName/requiresUser/doneCommand/waitHint）；requiresUser 四源（requiresWait/conditionalWait/requiresConfirm 三键 + WAIT_MARKER_RE 正文扫描），全缺兜底 **false**；正文「完成后执行」与 doneCommand 同源（`run auto` 形态，双命令消除）。②**三态 --change**——单活跃自动选中回显（既有）/ 多活跃报错列候选 exit 2 / 零活跃**新增** auto 建变更（复用 brainstorm 命名）。③**--wait-interactive**——TTY 下 requiresUser 步 readline 直收（rlFactory 测试缝），等价自动 `--continue --answer`；非 TTY fail-open 回三段式。④**CLI 收尾总结**——全完成时打印（自然收尾点 + 重进入/展示路径复用；tasks 勾选/产物清单/last-delta 模块）。⑤auto SKILL.md 93→47 行（三段编排指令退役改 SS-META 消费）。非 auto 路径零变化。

## doctor 阶段（2026-09-09-doctor-noai 折叠）

阶段 3 步：step1 noAI `doctorRunDiagnostics`（全量诊断十三维：八维既有 + worktree/build/mcp 三新 + 模块文档健康 + 决策漂移——renderDoctorSummary 渲染 + `.runtime/doctor-diagnosis.json` 落盘）；step2 修复决策与执行；step3 汇总。顶层 `sillyspec doctor`（非 --json）直跑诊断渲染（只读零副作用）；`--json` 走 formatDoctorDiagnosis 既有机器接口。
