# core-engine 变更索引
| 2026-07-13 | ql-20260713-002-7628 | quick 守卫两修复：(1) baseline 录入去掉 `.sillyspec/` 粗过滤，预存 untracked `.sillyspec/changes/` 不再被误判危险/新增；(2) `--done` 的 `--force-baseline`/`--allow-new` 并入 guard（原只传 `{isConfirm}` 致 flag 静默无效），并修正审计复审误导文案 |
| 2026-08-09 | 2026-08-08-progress-db-concurrency | DB 引擎换 better-sqlite3 原生 WAL 绑定（删全库 export/load 到内存模型，PM 核心读写同步化、read 取最新不缓存）；废阶段状态缓存文件双源，hook 改 queryDbFirstCell 直读 DB readonly 子进程 fail-closed |
| 2026-08-09 | ql-20260809-003-c88a | #5 command.js:1115 next-action.json 读路径 brainstorm/→变更根目录（self-audit#3 漏改的读端，还回 has_blocking_questions 门控）；#6 progress.js:563 initChange allStages 改用 VALID_STAGES 单一源；顺带修正 core-engine.md propose 阶段残留误述（VALID_STAGES 实为 8 个、auto 流程无 propose） |
| 2026-08-10 | 2026-08-10-platform-progress-sync | run/shared.js 新增 `triggerPull`/`triggerPullActiveChange`（8s 熔断 SYNC_TOTAL_TIMEOUT_MS、Best Effort console.warn 不抛、未连接/平台模式跳过；activeChange 单活跃自动推导，多/无跳过），CLI 启动（stage case block runCommand 前）+ platform approve 前注入下行拉最新；配套 db.js schema v4（changes 加 last_synced_platform_ts=base_ts 乐观锁 + last_local_modified_ts=本地脏度）+ progress.js `serializeForSync`（六表完整序列化，含 approvals，changes 排除 isolation_*）+ `import`（逆运算事务原子 + 独立 sillyspec.db.pre-import-<ts>.bak，import 后脏度重置 pushed_at D-013）+ 全写入路径 `_touchLocalModified` 脏度（读路径 `run().changes>0` guard 不标脏）。 |
| 2026-08-19 | ql-20260819-014-0082 | 审计 medium 批修（core-engine 侧）：db.js close() 容错（close 抛错仍置 null + warn，防后续操作已损坏句柄）；fs-atomic.js writeAtomicSync tmp 名加随机段（pid 单因子撞 Windows PID 重用）；progress.js revision=0 不再被 falsy 吞（`!= null` 判定） |
| 2026-08-28 | ql-20260828-001-b050 | verify 测试对账通过行误判修复（坑 verify-known-failures-pass-line-false-positive）：partitionFailures 分类前按行首通过标记（✓/√/✔/PASS，剥 ANSI 色码后判定）剔除通过行——PER_TEST_FAIL_RE 的 FAILED/error:/exception 子串会命中用例名恰含这些字样的 vitest 通过行（2710 用例套件 382 个"失败行"中 378 假阳性，known_failures 实质失效）；PER_TEST_FAIL_RE 补 vitest ×(U+00D7) 失败标记；SUMMARY_LINE_RE 补 vitest 无冒号汇总行（Test Files/Tests + 数字）；test/verify-postcheck-known-failures.test.mjs 补 4 组回归 |
| 2026-08-28 | ql-20260828-002-b3fa | 同坑追加（真实全量输出实测）：vitest 控制台捕获噪声另三类剔除——CONSOLE_CAPTURE_RE（stdout/stderr 捕获横幅行，横幅带用例名含 failed 字样）、ENV_NOISE_RE（jsdom `Not implemented:` 警告，i 标志修大写 N 失配）、SUMMARY_LINE_RE 增 Failed Tests 分节头与 ELIFECYCLE 退出横幅；端到端：multi-agent-platform frontend 全量（2710 用例 4 真实失败）失败行 382→15，7 条语义化豁免 remaining=0 |
| 2026-09-07 | 2026-09-06-ir-stage-p3a | IR P3a：taskcard 骨架加 target_files 占位（frontmatter 字段=对账用精确文件级意图声明，NEW: 前缀表新建、禁 glob/目录前缀，与 allowed_paths 白名单语义分离）；verify-postcheck 新增 reconcileTargetFiles 纯函数——meta.json 判形态（A=resolveVerifyChangedFiles ctx:null+includeWorkingTree / B=merge-base 分支 diff ∪ status porcelain untracked（splitOwnVsForeignDiffFiles 剔并行 WIP）∪ apply-pathspec 兜底）× filterDeliverableFiles，三类差集（②missing_declared ERROR 候选/③undeclared WARNING+review.json 尽力归因），skipped/degraded 不产差集（存量零红）；test/plan-target-files.test.mjs 94→107 断言 |
- 2026-09-07-endpoint-baseline | 新 src/endpoint-baseline.js：captureEndpointBaseline（幂等首拍快照，复用 scanBackendEndpoints 组装；baseCommit fail-soft）+ diffEndpointSets（METHOD+normalizePath 归一集合运算，changed 独立行）；test/endpoint-baseline.test.mjs 85 断言。
| 2026-09-07 | 2026-09-07-ir-stage-p3b | IR P3b verify 侧：verify-probes 新增 buildVerifyFacts/writeVerifyFacts（--init 落 verify-facts.json 机器底稿：四探针 command+metrics，最近快照覆盖，fail-soft）+ 骨架十章节层标注后缀（人工判断/可复跑探针/确定性检查，不新增行）；verify-postcheck 新增 checkProbeConsistency（#### 子节定界+五锚点正则导出+分级判定：probe1/6 不符 ERROR、3/5 WARNING、判别子全缺+facts 在场=ERROR、HEAD 前进子案降 WARNING fail-closed）；test/verify-probes-facts.test.mjs 149 断言 |
| 2026-09-07 | ql-20260907-002-b9d4 | doctor-diagnostics D4 ghostRows 排除 quick 会话行（QUICK_SID_RE，与 stage-machine 同源）：quick-<8hex> 按设计无 changes/ 目录，进行中 quick 不再误报 ghost；cleanupGhostChanges 有意保留 quick 行归档能力（「QUICKLOG 已完成但 DB 行仍 active」收尾中断的兜底出口，代码现场注释钉住不对称设计） |
- 2026-09-08-ir-verify-facts | facts v2 五段+分段合并+槽段/回填（verify-facts-schema 单点新模块）；evidence 分类核验 v2（blocked 语义）；集成回执绿判据；facts 基线对比；卡补 verify-facts-schema 行
- 2026-09-09-doctor-noai | 三 detector（worktree 薄适配/构建环境/MCP 项目级）+ renderDoctorSummary 全新契约
| 2026-09-11 | 2026-09-11-cross-change-decision-guard | knowledge-match 文件键反查：DECISION_FIELD_RE 增「文件|files」标签 + 独立 DECISION_ANCHOR_RE 锚点读入（不进 reason 回填链，X-002）；anchorFilePaths 锚点路径 token 提取兜底（D-905 实形态验证，扩展名降序排列防 jsx 截断）；新导出 matchDecisionsByFiles（file→entries 映射，查询侧与库侧双侧 POSIX 归一，空场景 {}）——供 quick 语义护栏按候选文件反查关联决策。 |
- ql-20260911-029-2892 | 紧急包小修：detectModuleDocHealth 分块正则 \w 双重转义修正（needs_review 整文件当一块只查首模块→逐模块归因），并导出供测试
- ql-20260912-008-8eff | isPointerStale NaN 判 STALE；config-cat home 守卫大小写归一（win32）；git-helper ENOBUFS 文案由 GIT_MAX_BUFFER 推导
- ql-20260912-009-06b4 | doctor lifecycle 单次多 pathspec git log（原 6 串行子进程，落后归因才退回逐路径）
| 2026-09-14 | 2026-09-14-apply-conflict-hardening | doctor-diagnostics 新增 apply_manifest_drift 检查维（第十二维，advisory WARNING 不改退出码）：活跃∪归档 apply-manifest.json 扫描面按 appliedAt 降序取前 5；两态内容 sha256 vs 指纹三分支（落盘面漂移/暂存面漂移/丢失），worktree 态 CRLF→LF 归一防 autocrlf 误报，approx 条目跳过 staged 比对；无 manifest skipped 零告警。消费 worktree-apply writeApplyManifest 指纹（FR-04/D-005）。新增 test/apply-conflict-hardening.test.mjs 块② |
| 2026-09-15 | 2026-09-15-worktree-dual-truth-gates | execute 双真相门禁口径收敛（review 链面）：① 新导出 `collectWorktreeChangedFiles(cwd, changeName, meta, opts)`（task-review.js）——porcelain ∪ merge-base committed 补齐单一真相口径（in-place 退化取 cwd 保并入），generateTaskReviewDrafts 并入段与 run/complete.js prefetchDiffFileSet 双双改消费（勾选守卫 diffFileSet 并入后再剔 meta.baselineFiles 防「声明未做恰被夹带」误勾——R-07）；② attributeSuspectTasks（verify-postcheck.js）返回 Map<string,string[]> 全命中多归属（原首中即止吞同文件多 task），reconcileTargetFiles 组装 suspectTask 边界 join('、')，gates.js/archive-delta.js 下游零改动；③ runRequiredEvidenceCheckV2 逐文件核验双根化（roots=[cwd, worktree]，倒序命中根取 mtime，明细可选 root 字段；meta 缺失/in-place/损坏退单根 fail-open）——apply 前新文件不再误报「文件不存在」。resolveVerifyChangedFiles 补齐段本次未统一（R-09 已知残留，注记指向 helper 口径）。新增 test/worktree-dual-truth-gates.test.mjs 组4-5 |
| 2026-09-16 | 2026-09-16-friction5-hardening | 门禁摩擦五连修（core-engine 面）：① verify-facts-schema 回执双形态解析（FR-01/D-001@v1）——RECEIPT_LINE_RE 单行管道形态逐字节保留，新增多行 YAML 条目聚合（`- claim:` 起头+缩进续行 RECEIPT_CONT_LINE_RE，字段序无关，claim/command/log 非空+exit 纯数字四字段齐才 push fail-closed），根除列错位/字段序调换/多行书写导致的回执槽 0 条误报（坑 receipt-fullwidth-parse 形态自由度收口）；② probe7-anchor-check（FR-05/D-005@v1）covered 证据锚点口径扩 `.test.` 文件名（ANCHOR_RE file:line 本体不动，对齐 stage-contract 硬门形态；裸反引号刻意不收保 advisory 增量）。新增 test/receipt-multiline-parse.test.mjs（7）+ test/probe7-anchor-testfile.test.mjs（4） |
| 2026-09-18 | 2026-09-18-fr-index-l1 | FR 稳定索引 L1（L3 证据发生器）：fr-index 五导出+distill 参数化+archive 挂载+step8 注入软门+D14 四检+handover 死锁修复；自举 FR-core-engine-001..004；证伪条款/指标可算性/探针三护栏入档 |
- ql-20260919-007-4e23 | verify 0 模块命中测试兜底（2026-09-19 实测踩：test-only 变更 0 模块命中时 quick --done 的 test 门禁裸 skip 沦为「据自报告判定」虚设）：runVerifyTestCheck 零命中分支先经 discoverModuleDependentTests 探测 diff 内测试文件，有则 runModuleSubset(hits:[]) 按 deps(auto) 同款直接实测（范围仍限本次变更不回退全量），无则维持裸 skip（docs-only 等无测试面变更零变化）；0 命中诊断输出保留；module-match-portrace 9→16 断言（①-c 兜底四断言+①-b 维持 skip 反向钉）
- 2026-09-20-redline-machine-check | verify-probes 探针 11 红线一致性（advisory）：runRedlineConsistencyProbe（读 <specBase>/redlines.yaml 消费者仓自持清单，缺=不适用零打扰）+ renderProbe11Lines（❌error命中/⚠️warning命中与require缺失/✅计数，statement+origin 随行）+ 顶层静态 import redlines.js（fs/js-yaml 已在模块图零增量）；fail-soft 同 8/9/10；不进 PASS 封顶（D-003 攒误报率后另案升硬门）；19/19 直测
- ql-20260920-010-7a19 | verify-postcheck 伪影分诊 classifyTestFailureArtifact（四类沙箱伪影签名纯函数分类，消费侧 run/verify-quality-scan 编排主树对照）+ test_strategy 缺省收窄（modules 已配未显式 → 缺省 module，未配仓零打扰）；test/verify-artifact-triage.test.mjs 13/13
- 2026-09-21-r5-efficiency-batch1 | 新增 assembleExecuteTaskMaterials（execute 任务材料包两段式装配：稳定段先行/24KB 截尾保锚/只摘不译/无映射零输出）——B-④，review-material-pack.js 纯增量导出，test/execute-materials.test.mjs 锁定
| 2026-10-07 | 2026-10-07-scope-audit-thin-patch-replay | scope-audit settled 分支 thin 冻结记录回放（缺陷 multi-agent-platform docs/sillyspec/thin-flow-done-no-scope-audit-snapshot.md 读侧清偿）：execute 快照缺失时回读 change-patch.json + change.patch 出真实三态——文件集 meta.files 过 filterDeliverableFiles、行数自冻结 patch 按段统计（parseFrozenPatchStats，new/deleted/binary 三档对齐 numstat 口径）、基点 meta.baseline；--file 经 frozenPatchPath 自动走冻结切片 + A-F01 sha256 篡改校验；回退链 execute 快照 > change-patch 回放 > 实时开放区间不变。归档 thin 变更不再恒「计划未动 +0/−0」失真（multi-agent-platform 旧归档 2026-10-07-taskboard-tasks-md 实测三计划内文件全 ✓ +218/−34）；test/scope-audit-thin-patch-replay.test.mjs 4 夹具，scope-audit 既有 58 断言零改动。 |
| 2026-10-07 | 2026-10-07-unify-close-trace | 快照回放 note 通道标注：settled 分支读侧按 snap.closedBy（flow done / execute --done，2026-10-07-unify-close-trace 起收尾写侧随快照落盘）插值标注收尾通道，旧快照无键缺省 'execute --done' 兼容——thin 通道快照（flow done 双轨统一落盘）回放不再误标 execute --done；读取链与回放语义零变化。 |
| 2026-10-09 | 2026-10-09-close-trace-single-set | scope-audit 读链切单套新形态（写侧见 cli-entry 条目）：readScopeSnapshot 读序 change-patch.json.scopeAudit（顶级 patchSha256/patchStatus/savedAt 原位注入）→ 旧 scope-audit.json → .runtime 快照；getFileDiff 冻结切片 change.patch 优先、scope-audit.patch 兜存量 heavy 归档，sha 伴生件 change-patch.json 优先；execute 证据信号（C-F02 hasSnapshotFile）改判 scopeAudit 子对象在场（旧 thin 冻结件无子对象不误判预执行）；死代码 readFrozenPatch 零调用删除。三类存量形态（四件套/thin 双件/heavy 双件）回放各命中正确层级——test/scope-audit-thin-patch-replay 优先级三层用例。 |
- 2026-10-09-verify-reuse-friction | ①trace 行 repo 归属（D-005@v1）——test-bindings normalizeRow additive repo 字段（缺省不落键=主仓）；verify-probes 探针 7 卡收集携 parseRepo；verify-postcheck 悬空判定/残差执行按行 repo 经 repos 注册表换根（traceRepoRoots；未注册回退主仓且 dangling 带 repo: 前缀可见；残差 runTraceResidual 按 groups 分仓根跑）。②跨仓对账锚点 B' 档（FR-07）——cross-repo-reconcile collectRepoActual 增 worktree-baseline-window（meta.baseHash..工作树 全量窗口，多笔提交+未提交全覆盖；原 HEAD~1..HEAD 对 worktree 多笔交付假信号）；resolveVerifyChangedFiles 跨仓 diff 同款窗口。③runModuleSubset 穿 observability（复用观测）。新测试：test-bindings-crossrepo-row-resolution / cross-repo-reconcile-baseline-anchor。
| 2026-10-12 | 2026-10-12-close-trace-freeze-integrity | 平台仓 2026-10-12-ws-ref-ws-name 归档暴露收口留痕三缺陷（实证核查）：①轻量道 change. |
| 2026-10-12 | 2026-10-12-thick-taskbook-cli | dogfood 实证驱动（fire-equipment 复盘·子代理C取证）：厚档阶段评审（brainstorm/pla |
| 2026-10-12 | 2026-10-12-tick-evidence-multi-anchor | dogfood 实证驱动（fire-equipment 会话复盘）：限流 429 截断会话时 task-02 的构建证据 |
| 2026-10-12 | 2026-10-12-verify-handover-hint | fire-equipment dogfood 复盘的 verify 枚举评估结论落地（低成本替代枚举扩展）：矩阵门已有合 |
| 2026-10-13 | 2026-10-13-cli-pit-fix-batch | 四例 CLI 摩擦坑修复（前会话已实证写好，倒推收尾）：①FR 域路由降级告警接专用命令 tests --redomai |
| 2026-10-13 | 2026-10-13-cross-repo-baseline-anchor | 动机：thin 手工交付的跨仓对账无基线锚——collectRepoActual 四级档位里 thin 落 B 档（HE |
| 2026-10-14 | 2026-10-14-decision-global-id-epoch | 决策号 epoch 全局化（读面）：knowledge-match 标题双形态+原编号字段读入；knowledge-graph supersedes 经原编号解析同变更全局段；doctor 计数双形态（顺带修正旧正则 @\d+ 漏 @v 恒零潜伏 bug）；knowledge-vector anchor 契约注记（等值语义不变、平台重建索引窗口降级边界） |
| 2026-10-14 | 2026-10-14-decision-id-p2-hardening | knowledge-match：parseDecisionFile 增「来源：」legacy 兜底读入（变更优先兜缺）；parseDecisionEntries 路由行按文件单解析 + 同号 legacy 条目不再互折叠（真实库对账 700 节段=700 可见，2 条 implemented 隐身条目复现） |
| 2026-10-14 | 2026-10-14-gate-verify-apiface-preflight | gate verify 预检的接口锚点核对消费 facts.apiFace，但其唯一生产者是 run verify -- |
| 2026-10-14 | 2026-10-14-redomain-domain-arg-normalize | flow done 收口提示的 FR 域迁移命令照抄必败：提示语给 --from fr/auto-backend 形态（ |
| 2026-10-14 | 2026-10-14-supersedes-mislink-and-change-display | 决策 supersedes 边同变更限定（跨变更同号不再建边，旧「退同文件首个」回退已除）+ 边改节点建齐后补挂（清偿目标晚于引用者定义时静默丢边的既有顺序依赖）；knowledge-match 新增 decisionChangeQualifier（四处决策展示行变更名限定单一实现）。实测：真实知识库老代码 27 条决策 supersedes 边全为跨变更误连 → 修复后 0 |
| 2026-10-14 | 2026-10-14-tdd-scope-guidance | 指引声明 TDD 但未限定适用范围——规则 3 执行顺序与 execute/dispatch 提示词都无差别要求先写测试 |
| 2026-10-14 | 2026-10-14-timeline-ticktime-anchor-scope | runTaskTick 翻格成功追加 task-ticks.jsonl 侧车留痕（{ts,task,source:'task-tick'}；幂等 already 零追加；写失败仅告警不阻断翻格）——勾选时刻事实源落 change 目录随归档进 git 跨机可读，观测盲窗（watcher 后拉起）内的 CLI tick 不再丢时刻。测试锚 test/task-tick.test.mjs |
| 2026-10-14 | 2026-10-14-turbo-guide-tier-copy | 评审 P3 清偿：--turbo --thick 同给时 start 极速指引行只查 flag 不查 tier（flow |
| 2026-10-15 | 2026-10-15-classify-surface | 效果评估实证：knowledge classify 工具在位（uncategorized 条目归类迁移四步动作+审计遥测 |
| 2026-10-15 | 2026-10-15-decision-redomain | 用户指令：平台仓存量决策迁真域。背景：模块路径 glob 匹配失效（2026-10-15-modul… |
| 2026-10-15 | 2026-10-15-fr-chain-l3-adjudication | 按 2026-09-18-fr-index-l1 design 实验裁决条款（护栏①·证伪出口）执行正式裁决。观察期：e |
| 2026-10-15 | 2026-10-15-graph-dangling-crossrepo-split | 效果评估实证：knowledge graph dangling 主计数 2537 条中 2472 为跨仓强边注记（bac |
| 2026-10-15 | 2026-10-15-graph-registry-domain-split | 效果评估实证：图簇 _unmapped 大簇 2183 个文件节点是伪信号——本 spec 树管理多仓（projects |
| 2026-10-15 | 2026-10-15-jsx-batch-cmd-chunk | verify 动态子集 js/jsx 批按命令长度分块——修 Windows「命令行太长」恒败死锁（… |
| 2026-10-15 | 2026-10-15-module-path-glob-match | 用户实测发现（平台仓）：FR 沉淀持续落 auto-* 伪域（7 个域 92 条全是近两天新变更）、… |
| 2026-10-15 | 2026-10-15-pitfall-batch-clearance | 消费仓 multi-agent-platform 变更 2026-10-14-admin-server-status 全 |
| 2026-10-15 | 2026-10-15-rot-coverage-git-source | 效果评估实证：fr-rot-suspect 遥测的 unknown 面长期卡死 6 个归档变更（2026-09-22-t |
| 2026-10-15 | 2026-10-15-supersedes-ghost-nodes | 效果评估实证：全图 703 决策节点 supersedes 边仅 1 条（边体系实质闲置）。根因：同号版本取代是蒸馏就地 |
| 2026-10-15 | 2026-10-15-ui-proto-form-config | 四例原型形态偏档（fire-equipment/deploy-release-notes/knowl… |
| 2026-10-15 | 2026-10-15-vector-capability-autodetect | 用户设计裁决：向量开关放每仓 local.yaml 不是终态——端点部署本身就是开关，客户端应自动探… |
| 2026-10-15 | 2026-10-15-vector-gate-tighten | 效果评估实证：CLI 向量召回层 2026-09-29 发布时缺省 auto（有平台配置即试），但平台端 /api/sp |
| 2026-10-15 | 2026-10-15-vector-switch-discoverability | 效果评估清偿批 B1 收尾缺口（用户问出）：向量开关 knowledge.vector_search… |
| 2026-10-16 | 2026-10-16-ci-linux-residual-fix | CI test job linux 余项清偿：backlog-batch-a mock consta… |
| 2026-10-16 | 2026-10-16-fix-downstream-tool-defects | 修复 2026-10-16 下游跑流程实证的三条工具缺陷（spec 树删除被拉取复活、verify … |
| 2026-10-16 | 2026-10-16-probe7-prefill-noise-fix | 探针 7 矩阵预填四缺陷修复（消费仓 backend-mem-polling verify 收口实证转写）：①部署/文档类条目直判 non-testable + 全条目命中卡跳过 FR 候选池注入（单格 130+ 不相干文件灌水根除）；②covered 仅测试名级命中（def test_*/it(/test(/describe( 名行），正文关键词命中封顶 partial——docstring 里 config 字样冒充验收证据的空心锚点废除；③同波次新增/修改归属测试（review changedFiles wide 口径）零字面命中→covered+待人工复核（真 covered 误标 partial 修复）；④候选>5 交人工（uncovered），归属列/提示列 5 帽折叠禁长清单。新测试 test/probe7-prefill-noise.test.mjs 6 用例；acceptance-matrix-probe/testpath-anchor 断言按新契约改写 |
| 2026-10-15 | 2026-10-16-step-guide-dyn-completeness | 复入附录漏收面根治——凡裸 split/join 注入点收编进 dynSegments，评审六值缺失… |
| 2026-10-16 | 2026-10-17-tick-timing-source | 勾选时点判定换源tick时戳流 |
| 2026-10-18 | 2026-10-18-runtime-relayout | runtime 目录分层重排与归档回收 |
| 2026-10-19 | 2026-10-19-approve-gate-tick-nudge | 批准门实校验与任务勾选现场提醒 |
| 2026-10-19 | 2026-10-19-cross-repo-face-tool-filter | 跨仓冻结面剔模板与脱敏 |
| 2026-10-20 | 2026-10-20-cli-worktree-cwd-anchor | CLI worktree 内跑自动锚定主仓根 |
| 2026-10-20 | 2026-10-20-thin-user-decision-record | 轻量道执行期用户决策当场落盘提示 |
| 2026-10-21 | 2026-10-21-brainstorm-proto-worktree | 头脑风暴原型期早进工作树协议 |
| 2026-10-21 | 2026-10-21-deps-batch-runner-flags | deps 批保留运行器尾随 flag（并行恢复） |
| 2026-10-23 | 2026-10-21-knowledge-tier-denoise | 知识库分级治理：注入去噪、缓存止血与存量清偿 |
| 2026-10-21 | 2026-10-21-known-failures-unescape | known_failures 三读侧 YAML 反转义对称 |
| 2026-10-21 | 2026-10-21-p0-p1-hardening | P0/P1 硬化：评审回收链与门禁接缝修复 |
| 2026-10-21 | 2026-10-21-protocol-tax | 砍协议税：心跳往返合并＋输出增量＋计时观测 |
| 2026-10-23 | 2026-10-23-fr-regress-cap | FR 回归面帽配置键 |
| 2026-10-23 | 2026-10-23-fr-regress-default-off | FR 回归层缺省关闭 |
| 2026-10-23 | 2026-10-23-knowledge-scope-inject | 知识注入作用域（全部/仓库/模块/关键词） |
| 2026-10-23 | 2026-10-23-py-runner-flags | py 推断运行器尾随 flag 键 |
| 2026-10-23 | 2026-10-23-runner-flags-generic | runner_flags 通用化与依赖面档位 |
| 2026-10-28 | 2026-10-26-target-files-main-docs-rescue | target-files 主仓治理文档救赎（假红根治）；动机：倒推收编 2026-10-27 中断会… |
| 2026-10-28 | 2026-10-28-cp-review-debt | checkpoint 评审三债清偿：口径统一与链校验解耦 |
| 2026-10-27 | 2026-10-28-knowledge-hits-cli-push | CLI 直报主通道收尾（用户拍板：本地必写+有平台配置即增量直报）：appendKnowledgeH… |
| 2026-10-28 | 2026-10-28-overlap-route | target-file 重叠事前路由：检测与分流提示 |
| 2026-10-28 | 2026-10-28-shadow-checkpoint | 任务勾选即影子存档，随时读档回滚 |
| 2026-10-28 | 2026-10-29-metrics-routes | 指标门路由形态：路径集合多语言路由 |
| 2026-10-28 | 2026-10-29-open-metrics-gate | 收口开放指标门与假测试评审判据 |
| 2026-11-02 | 2026-11-02-knowledge-engine-tail | 检索引擎遗留收尾：向量融合与图卫生 |
| 2026-11-02 | 2026-11-02-knowledge-eval | 知识检索评测面：分面基线与缺陷探针 |
| 2026-11-02 | 2026-11-02-knowledge-fusion | 检索融合与消费面 scope 键统一 |
| 2026-11-02 | 2026-11-02-knowledge-rank-denoise | 知识检索排序与降噪：四类缺陷转绿 |
| 2026-11-02 | 2026-11-02-knowledge-redomain-map | 定向迁移与裁剪：unmapped 收敛 |
| 2026-11-02 | 2026-11-02-knowledge-scope-recall | scope 召回两跳与手工条目可达 |
| 2026-11-02 | 2026-11-02-quicklog-inject-retire | quicklog 检索注入面下线 |
| 2026-11-02 | 2026-11-02-series-final-cleanup | 全系列终审修复：底稿资格门+存量红+决策补录 |
| 2026-11-02 | 2026-11-02-slot4-harvest-retire | 槽4 底稿收割源头下线 |
| 2026-11-04 | 2026-11-04-archive-baseline-entry | 归档叙事基线条目机制与存量回放 |
| 2026-11-04 | 2026-11-04-doctor-injection-budget | doctor 常驻注入面体积预算告警 |
| 2026-11-04 | 2026-11-04-fence-aware-task-rows | 任务行解析围栏感知守卫防幻影任务 |
| 2026-11-05 | 2026-11-05-knowledge-search-observability | 知识检索观测补盲与向量质量收口 |
| 2026-11-06 | 2026-11-06-knowledge-body-recall | 2026-11-06-knowledge-body-recall |
| 2026-11-06 | 2026-11-07-knowledge-accept-channel | 待审知识收口通道——proposed 可合并生效 |
| 2026-11-06 | 2026-11-07-knowledge-k-shape-minimal | K 形态最小落地——accept 质量信号与目标集扩展 |
| 2026-11-08 | 2026-11-08-bare-commit-attribution-narrow | 裸提交归属判定细分收窄冻结面 |
| 2026-11-09 | 2026-11-09-archive-landing-visibility | 归档落库终态可见性与 doctor 残留检查 |
- 2026-11-09-legacy-red-fixes | 全量 8 预存失败归因清偿三件:①2026-11-08-project-map(2b1fd2fb)误回退 knowledge SKILL.md(撤 accept/refresh 退役/--body-file/K 形态四段模板)——git 恢复 2b1fd2fb^ 版本,knowledge 三测试 5 断言复绿;②test/.sillyspec 运行残渣(backlog-batch-e ③ MCP gate 调用 cwd=test/ 触发 mkdir-p)污染向上查找(home-guard Test5+relayout 单跑绿全量红)——③段 chdir 隔离 tmp 根治+home-guard 前置清理防护;③文案/行号锚演进同步:platform-interface-map 12 处行号锚按当前源码更新、prompt-golden 官方通道再生(quick 阶段 +821B,与 a556e117 AskUserQuestion 文案演进吻合)、thin-record 断点②断言对齐现行句。src/ 零改动
| 2026-11-09 | 2026-11-09-terminal-sync-background | 终态同步后台化三态marker补报免卡前台 |
| 2026-11-11 | 2026-11-11-deps-hub-symbol-narrow | 枢纽模块回归面按触达导出符号收敛 |
| 2026-11-12 | 2026-11-12-freeze-decision-recall | 2026-11-12-freeze-decision-recall |
| 2026-11-11 | 2026-11-12-verify-probes-md-facts-refresh | verify-probes 落盘时刷新 md 派生段 |
| 2026-11-12 | 2026-11-13-probe7-existing-tests-cap | 探针7既有用例候选行加展示帽并去重 |
| 2026-11-19 | 2026-11-19-pitfall-trio-closeout | flow done 三坑修复倒推收编：归档自愈与冻结披露 |
| 2026-11-21 | 2026-11-21-prompt-microdesign-pack | 阶段提示词吸收微设计技巧包 |
| 2026-11-21 | 2026-11-21-verify-gate-scope-speed | 2026-11-21-verify-gate-scope-speed |
| 2026-11-22 | 2026-11-22-tasks-blocked-by | 轻量任务清单阻塞依赖行支持 |
| 2026-11-23 | 2026-11-23-probe1-bracket-path-blind | 探针1方括号路径失明修复 |
| 2026-11-24 | 2026-11-24-token-commit-change-dir-attribution | 提交归属单一判定（目录规则层 + 作者身份补判）与含作者的日志解析；task tick 提交命令模板带变更名 |
| 2026-11-25 | 2026-11-25-freeze-face-body-attribution-and-review-base-fallback | 冻结面读提交正文并补 review 基线回退 |
| 2026-11-26 | 2026-11-26-fr-anchor-underscore-domain-align | FR 锚与提炼域词表对齐支持下划线域名 |
| 2026-11-26 | 2026-11-26-verify-skip-switch | 验证阶段加跳过开关先止血 |
| 2026-11-27 | 2026-11-27-changes-dir-platform-default | 2026-11-27-changes-dir-platform-default |
| 2026-11-29 | 2026-11-29-verify-deadcode-cleanup | 清理 verify 退役死码：删死函数与死模板 |
| 2026-11-29 | 2026-11-29-verify-retire-residual-sweep | verify 退役残留清扫：逻辑与说明同步四阶段 |
| 2026-11-30 | 2026-11-30-bindings-from-text | 绑定读取改从已读文本切段 |
| 2026-11-30 | 2026-11-30-checkpoint-tick-scope | 影子存档临时索引与快照范围治理 |
| 2026-11-30 | 2026-11-30-code-face-reverse | 代码面判定改反向口径 |
| 2026-11-30 | 2026-11-30-deps-batches-runner-flags-wire | 依赖批组卷接通 runner flags |
| 2026-11-30 | 2026-11-30-deps-symbol-batch-diff | 依赖符号收集改批量 diff |
| 2026-11-30 | 2026-11-30-doctor-safe-actions | doctor 建议动作对象化 |
| 2026-11-30 | 2026-11-30-endpoint-scan-fixes | 端点扫描机制三处修复与提速 |
| 2026-11-30 | 2026-11-30-failsoft-undef-fixes | 修复审计实测确认的6处代码缺陷；全仓 ESLint 机械扫描+主控逐条读码核验发现：run auto… |
| 2026-11-30 | 2026-11-30-fr-index-history-batch | FR 覆盖面改批量历史索引 |
| 2026-11-30 | 2026-11-30-knowledge-write-atomic | 知识库写入原子化加锁与条目级幂等 |
| 2026-11-30 | 2026-11-30-misc-loose-ends-sweep | 零散项巡检留痕与文档重锚 |
| 2026-11-30 | 2026-11-30-redomain-history-index | redomain 对账复用历史索引 |
| 2026-11-30 | 2026-11-30-review-open-finding | 评审清单补开放发现项，抓更简单方案与既有覆盖 |
| 2026-11-30 | 2026-11-30-scan-p2-cleanup | 清理 scan 阶段剩余死检查与口径漂移 |
| 2026-11-30 | 2026-11-30-scan-postcheck-hardening | 收紧 scan postcheck 并同步文档 |
| 2026-12-02 | 2026-12-02-knowledge-graph-cache-no-ttl | 知识图谱缓存去 TTL 并归档后预构建；动机与背景：knowledge-graph.js 的 GRA… |
| 2026-12-03 | 2026-12-03-closeout-guidance-polish | 收口与勾选输出面四处指引防错收敛；动机：dogfood 实证四处磨手——蒸馏面落库指引 pathsp… |
| 2026-12-03 | 2026-12-03-knowledge-layering | 知识库三层分层CLI支持与本地检索叠加 |
| 2026-12-04 | 2026-12-04-cli-defect-fixes | 修复 CLI 四缺陷：错误呈现、提交与归档 |
| 2026-12-04 | 2026-12-04-knowledge-layer-root-shared | 知识分层 CLI 读取根对齐 shared 子树 |
| 2026-12-04 | 2026-12-04-review-speed-transparency | S2 审查提速与增量覆盖面显性化 |
| 2026-12-04 | 2026-12-04-s3-dual-lens-review | S3 评审改双视角并联与分歧复核 |
| 2026-12-10 | 2026-12-10-archived-residual-overlap-false-positive | 已归档残留目录退出重叠与竞争误报判定（两处枚举跳过 archive 正本在场的变更） |
| 2026-12-11 | 2026-12-11-checkpoint-tracked-ignored | 影子存档兼容被忽略目录下已跟踪文件。 |
| 2026-12-11 | 2026-12-11-cross-repo-probe-attribution | 跨仓探测只点名可归属本变更的仓。 |
| 2026-12-15 | 2026-12-15-autotick-change-attribution | 修复自动勾选跨变更提交归属误勾缺陷；动机：execute --done 的 autoTickTask… |
| 2026-12-15 | 2026-12-15-autotick-task-identity-hardening | 加固自动勾选的任务身份识别与行定位；动机：独立复验实证上轮修复仍有两处同根因身份漏洞——token … |
| 2026-12-15 | 2026-12-15-autotick-token-right-boundary | 任务 token 右边界与左边界对称加固；动机：独立复验实证 token 右边界 (?!\d) 只排… |
| 2026-12-17 | 2026-12-17-worktree-pitfall-closeout | 工具仓四组未提交修复归属核对并分组落库 |
| 2026-12-19 | 2026-12-19-test-selection-review-fixes | 收口选测漏跑与引导残留返修；动机：用户评审 2026-12-19 三变更发现两处实际漏测——本仓收口… |
| 2026-12-20 | 2026-12-20-bootstrap-binding-base-field | 自举绑定补 base 字段修复合入门断层 |
| 2026-12-21 | 2026-12-21-master-joint-gate-zero-children | MASTER 联验门支持零子包父包收口 |
| 2026-12-23 | 2026-12-23-execute-closeout-friction-fixes | 修复 execute 收口三处工具摩擦；2026-12-23-desktop-tray-experi… |
| 2026-12-24 | 2026-12-24-agent-instructions-refresh | Agent 指引节级合并刷新与版本落后发现点；动机：2026-12-23-micro-card-ve… |
| 2026-12-23 | 2026-12-24-change-ownership-batch-git | 归属分析批量化消除逐文件子进程调用；动机：2026-12-23-micro-unarchived-d… |
| 2026-12-24 | 2026-12-24-micro-escalation-governance | micro 升档治理之断言放行信号收窄与骨架回填；动机：两次真实需求 Micro 收口率 0/2。①… |
| 2026-12-25 | 2026-12-25-cli-windows-hide | CLI子进程补隐藏窗口防黑框闪现；动机：daemon 无控制台时调用 sillyspec CLI 的… |
| 2026-12-28 | 2026-12-28-master-sync-main-idempotent-replay | sync-main 同变更不同 SHA 等价重放：linearReplayOnto 四层等价判定（空 diff / patch-id / 冲突块包含 / 同变更归属兜底）+ skippedEquivalent/replayReport 与真冲突诊断（suggestion/diagnosis/matchedChange）+ CLI 文本；旧字段不变 |
| 2027-01-01 | 2026-12-28-mm-t1-contract-data-format | 2026-12-28-mm-t1-contract-data-format |
- 2026-12-28-mm-t2-progress-cas | db.js changes 表加 revision INTEGER NOT NULL DEFAULT 0 列 + DB_SCHEMA_VERSION 9→10 + _migrateAddColumn 幂等迁移（存量行回填 0 = 无版本按 0 参与 CAS；加列四处：DDL/迁移/read SELECT/_writeImpl 映射）；写入口/读侧 API 见 progress 卡。
- 2026-12-28-mm-t3-worktree-evidence | (见该变更 quicklog/归档)
| 2027-01-02 | 2026-12-28-mm-t5-knowledge-gap | merge driver 行类（index / changelog）同键分歧报冲突阻断（冲突块 + conflicts + exit 1）；contract-sample 扩 3 kinds + knowledge-dual-read 样本组 |
| 2026-12-28 | 2026-12-28-ownership-snapshot-slim | ownership 快照瘦身与收口签名提速；动机与背景：pzdj 仓 micro 单文件 READM… |
| 2026-12-29 | 2026-12-29-default-mint-scheme-hash | 知识库发号缺省从 numeric 翻为 hash 防多机撞号；背景：c1-c3 已交付哈希发号与 m… |
| 2026-12-29 | 2026-12-29-master-cross-repo-child-status-aggregation | 跨仓子包 specBase 状态归集：inspectChild 对跨仓子包（childRepos 非 main 仓）读子仓真实 specBase（父 specBase 保留 ownership/identity），inspectChildren/inspectMaster 默认自加载 repoRoots/childRepos；跨仓 delivered 判据（父 ownership 非终态+子仓证据齐备）+ cross_repo_specbase_unavailable 诊断 + master-cli lifecycle 跨仓 delivered 分支；依赖 phase 门禁不变 |
| 2026-12-29 | 2026-12-29-master-sync-main-tree-equivalence-shortcut | sync-main 树等价短路：linearReplayOnto 循环内每提交前比对 parent 树与分支 tip 树（缓存），相同则剩余提交整体 tree_equivalent 空映射跳过并终止循环——覆盖「同变更多次迭代被 push 压扁成一笔、逐提交重放必撞初版迭代伪冲突而两树早已相同」形态（2026-12-29 07:30 平台 patrol sync_main:sillyspec 真实现场）；优先于 r12 四信号、ref/锚/CAS 沿既有尾部三态、树不等价零行为变化；CLI 文本补 tree_equivalent 说明 |
| 2026-12-29 | 2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut | sync-main 树等价广义化：linearReplayOnto 冲突路径 r12 四信号判不出时，若 tip 树 === onto 可达历史某提交的树（main 前进后曾达同树）且此前无 applied 提交 → 剩余整体 tree_equivalent 跳过（evidence.matchedCommit）并 CAS 推进到 onto；git log 失败不短路；r12 分类不抢占 |
- 2026-12-29-minimum-sufficient-routing | 最小充分流程选道 CLI 核心：flow-state.routing 全模式留痕（decided_by/selected/basis/authorization/recorded_at，首写者胜）+ --route-basis/--route-by 全流程化；D-017 Micro 免规格审批（flow-validity microExempt）；D-018@v2 越界并集与升档相位；D-024@v2 裁决回答证据门（新增 src/confirm-evidence.js）；D-026 --replace-verify 纠错；main 合并适配（公开面分类器/只读有效性门并存）
| 2026-12-30 | 2026-12-30-cli-tick-hint-and-review-prompt-slim | 收口提示瘦身与评审契约补全：跟踪感知提示、任务书裁剪、状态机契约；动机与背景：P1-2 要求 CLI… |
| 2026-12-30 | 2026-12-30-flow-snapshot-dedup | 收口流程 Git 读快照共享与重复调用去重；flow done 主路径上归属解析、预检与补丁冻结对同… |
| 2026-12-30 | 2026-12-30-fr-rot-summary-and-close-timing | FR 腐烂提醒读摘要与收口分段计时；2026-12-30 收口耗时实测：flow done 86s … |
| 2026-12-30 | 2026-12-30-init-and-spec-experience-p1-3 | 立项与规格文档体验优化 |
| 2026-12-30 | 2026-12-30-master-status-consistency | MASTER 状态一致性与主会话协调支持：classifyChildPhase 10 态 phase 判定单源（readProgressFacts 四态化/unknown/身份双码豁免）+ master status 六增量字段 + next/handoff 三面同源 + handoff 评审恢复三形态 + 宿主能力四支分流（D-004/D-009@v2/D-012） |
| 2026-12-30 | 2026-12-30-review-on-demand-simplification | 独立评审按需化：默认不强制，仅显式要求才评审；动机：平台开关已默认关闭但 SillySpec 自身仍… |
| 2026-12-30 | 2026-12-30-task-tick-fast-path | task tick 勾选快路径性能治理；P1-5：新勾一格 task tick 同步做全量归属解析（… |
| 2026-12-30 | 2026-12-30-verify-plan-dedup-and-reuse | 收口验证同轮去重与跨轮证据复用治理；flow done 收口期存在可证明等价的重复验证：显式 --v… |
| 2026-12-31 | 2026-12-31-flow-done-perf | flow done 收口性能：归属快照复用与验证快照短路 |
| 2026-12-31 | 2026-12-31-flow-start-knowledge-perf | flow start 知识注入冷路径性能治理 |
| 2026-12-31 | 2026-12-31-test-policy-consistency-fixes | 测试策略渲染一致性与共享验证追踪修复 |
| 2026-12-31 | 2026-12-31-test-strategy-slimming | 2026-12-31-test-strategy-slimming |
| 2027-01-01 | 2027-01-01-archive-taskreview-legacy | 清理已退役 Task Review 层遗留回路：execute 批量完成（`detectExecuteBatchFinish`）不再自动补 `cannot_verify` 草稿与读 review.json 阻断；`summarizeTaskCompletion` 完成度改确定性证据口径（tasks.md 勾选 × task tick 侧车 / 提交 task token / 显式 review.json / micro verify 闸门；cannot_verify 自动草稿仅信息注记不要求补复核不阻断）；archive 与 task-review 文案改写 |
| 2027-01-01 | 2027-01-01-closeout-evidence-receipt-gaps | 补齐收口证据通道与回执验收信息；动机与背景：验证型任务无文件交付被哨兵以零证据拒收；task tic… |
| 2027-01-01 | 2027-01-01-master-child-delivered-gaps | MASTER 子包交付判定缺口修复：修 archive-manifest 锚比对误判与跨仓子包归档 … |
| 2027-01-02 | 2027-01-02-crossrepo-merge-integrated-gate | merge_to_main 对跨仓直达交付子包放行：verifyCurrentRoundIntegrated 首个非 main 归属仓缺 integrated 当前条目时改核子仓 specBase 交付证据（assessCrossRepoChildDelivery，与 inspectChild 跨仓 delivered 同源）；新 reason round_delivery_crossrepo_evidence_missing:<basis>；共享函数迁 master-delivery-evidence.js + checkArchiveManifest 抽出 |

> 由 sillyspec modules split-changelog 自模块卡迁出（手工批次：节标题带后缀/MANUAL_NOTES 区，工具正则不认）；新条目继续追加到本文件，勿写回模块卡。

## 变更索引（表格，初始为空）
| 日期 | 变更名 | 摘要 |
|------|--------|------|
| 2026-09-10 | ql-20260910-002-9beb（quick） | stage-review 降级自审 CLI 侧配套（PI agent 等宿主无 Agent tool，prompt 降级条款的另一面）：isDegradedSelfReview（reviewerNotes 首行「降级：」检测）→ run/gates.js Stage Review Gate 放行留 ⚠️ 审计行；缺 review.json 报错与 gate FAILED 提示带降级出口；renderReviewJsonContract 契约文档化。新增 test/stage-review-degraded-selfreview.test.mjs（13 断言）。 |
| 2026-09-10 | ql-20260910-003-2709（quick） | ① resolveVerifyChangedFiles/generateTaskReviewDrafts worktree 并入补已提交口径（merge-base(主仓HEAD,worktreeHEAD)..wtHEAD commit diff，消「先提交则 diff 空」）；② trackVerifyResultRegression 高水位指纹（hash+mtime）检出 verify-result.md 被平台回写旧版（内容变+mtime 倒流指纹，gates verify 收尾 ⚠️ 告警 advisory）。test/verify-window-regression.test.mjs ②a/③。 |
| 2026-09-10 | ql-20260910-004-b807（quick） | 独立审查通道优先序 P1：readReviewChannelPriority（local.yaml review_dispatch.channel_priority，缺省现状序/未知忽略/self 恒垫底）+ 契约头部「审查执行通道」段按配置序渲染（platform 标注 P2 未落地暂跳过）+ reviewer.channel 审计字段（契约/示例/骨架）+ classifyReviewerChannel（gate 分支 self ⚠️ / platform ℹ️）。prompt.js 显式传 cwd 配置序。新增 test/review-channel-priority.test.mjs。 |
| 2026-09-10 | 2026-09-10-review-dispatch（P2） | src/stage-review-checklist.js 归属本模块（REVIEW_CHECKLISTS 单源+快照钉死）；stage-review.js 增平台在途区分（内联读 .runtime 记录）+ 契约 platform 描述指向 review-dispatch 命令。 |
| 2026-09-16 | ql-20260916-021-64c5（quick） | 同阶段复审 findings 回灌（Superpowers scoped re-review 采纳①）：stage-review.js 新增 collectSameStagePriorReview（本变更最近一轮有效 review 采集——跨变更过滤/骨架轮跳过/坏 JSON 容错，checklist fail/gap→openFindings、pass→passItems、verdict=fail 无明细时 notes 合成）+ renderPriorRoundFindingsMd（未决项逐项核验修复 + pass 面勿重复报告的双向语义，各 15 条封顶）；run/prompt.js tier=independent 档注入同阶段上一轮复审基线块（拼进 {PRIOR_REVIEW_FACTS}，self 不注入——当前 agent 自带上一轮上下文）；stages/brainstorm.js Design Grill 补 {PRIOR_REVIEW_FACTS} 占位符（原仅 plan/execute 有，brainstorm 升 independent 时同享回灌）。docs/prompt 三 md 镜像逐字同步 + 占位符文档行。新增 test/stage-review-prior-round.test.mjs（31 断言）。 |
| 2026-09-17 | ql-20260917-003-d9c7（quick） | plan.global-constraints 存在性 warning（ql-20260917-002 留账收口）：stage-contract-spec.js 清单新增 warning 条目（literal-any「全局硬约束」锚 plan.md，condition{ctxField:'planLevel', eq:'full'}）+ stage-contract.js validatePlanOutputs 读 plan.md frontmatter plan_level 传入引擎 ctx（读不到→eq 不成立→跳过，存量/旧格式/light 零误报 fail-safe；「无」占位段即可消警，段体非空不校验——execute 注入端容忍+审查目检）。新增 test/plan-global-constraints-warning.test.mjs（12 断言：清单形态/引擎四态/validator 接线）。 |
| 2026-09-17 | ql-20260917-007-b35d（quick） | doctor 新增 D14 archive_integrity 归档完整性重扫（OpenSpec validate --archived 对标）：遍历 changes/archive 逐目录核验任务全勾+plan.md 在场+注册表不可读不静默；完成源判定含 legacy 切换（tasks 0勾+plan≥1勾→以 plan 为完成源，消 task-truth-unify 前 0/N 误报，真实仓 43→18）；WARNING advisory 只读；首扫真欠账：16 份老归档缺 plan.md + 2 份近期归档测试任务勾选簿记漏翻（ir-hardening task-09 / auto-driver task-06，测试文件俱在）；test/doctor-archive-integrity.test.mjs 23 断言 |
| 2026-09-17 | ql-20260917-009-2ec3（quick） | D14 收尾：豁免账本 archive-integrity-exempt.yaml（16 份远古归档历史形态，账本外亮红/stale 提示/fail-safe）+ ir-hardening task-09 与 auto-driver task-06 簿记补勾（测试俱在直跑绿，留审计痕）+ pre-push advisory 露出（零阻断）+ DB 漂移核实结论（D4 ghostRows 已覆盖无缺口）；真实仓维度转绿 93 完整+16 豁免；测试 23→33 断言 |
| 2026-09-18 | ql-20260918-005-435a（quick） | knowledge-stats 接入 FR 索引实验聚合（L3 裁决仪表盘）：四事件计数+按域 unreferenced+索引面统计+承接引用率；真实仓活视图 4 条/1 来源/率 0%（第零天） |
| 2026-09-19 | ql-20260919-003-d678（quick） | 决策链矩阵 linker 引号失配修复：buildDecisionChainMatrix 对 task 卡 frontmatter decision_ids/requirement_ids token 归一化剥首尾成对引号（单/双都收，只放宽不收紧）——引号流式数组（合法 YAML，agent Edit 填值主流形态）此前与 decisions.md 裸 id 永不相等，矩阵静默全量 ⚠️ 未闭环/未映射（2026-09-18 回放实验五条 D 全误报实证）；引号策略裁决入档：plan-postcheck target_files 对引号显式拒绝（严格口径报错）与本 linker 剥引号宽松收有意并存——矩阵侧禁静默错优先；test/verify-quality-scan.test.mjs 引号三形态+混合+反向钉（无回指 D 仍 ⚠️）；回放归档夹具复跑五行全闭环 |
- ql-20260920-004 | ceremony 项目化定价（每个项目体系不一样，S0~S3 判定阈值可配）：computeCeremonyTier 加 config 参（纯函数零 IO 保持——default_tier/span 两阈值/friction 起爆线/risk_tier_map 部分覆写五键，normalizeTierConfig 非法逐项回退内置默认且 reasons 留痕；「只升不降」纪律无配置出口防裸奔）+src/ceremony-config.js readCeremonyPricingConfig（local.yaml ceremony: 段 pricing 五键，best-effort，force_tier/shadow 归 prompt 面 readCeremonyLocalConfig 语义不混载）+review-tier/verify-postcheck 双跑两侧同源注入（配置不一致会造假 mismatch）+config-schema 五键登记；test/ceremony-pricing-config.test.mjs 18/18（五键生效/非法回退/纪律不受配置影响/读取器四态/零配置零回归）；既有 ceremony-tier 111/111 零回归
| 2027-01-02 | 2027-01-02-micro-escalation-false-positives | micro 升档误报根治与收口提示补强；动机：用户实测「修复+回归用例」形态被三重误报不可逆抬进 v… |
