---
updated_at: 2026-12-19T17:30:00+08:00
author: qinyi
created_at: 2026-06-01T09:05:00
---

# core-engine
> 最后更新：2026-12-18
> 最近变更：2026-12-03-closeout-guidance-polish（收口/勾选输出面：task tick 勾选随交付入库命令自动填候选交付面 `collectCandidateDeliverables`（工作区改动中非 .sillyspec/ 文件，标注「候选面——含他侧文件请删」，空/超 40 退回占位符）；checkpoint.js 全部 git 调用 30s+ETIMEDOUT 重试（读侧 gitRead/写侧 CP_W）+ skip 同因计数（`advanceCheckpointSkipState`：同变更同原因第 2 次起静默，原因变化/created/noop 重置，状态落 .runtime/state/checkpoint-skip-<change>.json））/ 2026-10-16-probe7-prefill-noise-fix（探针 7 预填四缺陷修复——七级判定链/测试名级 covered/正文命中封顶 partial/同波次提升/候选>5交人工/FR 候选池收窄；详见 verify-probes 条目）/ 2026-09-20-scope-audit-cross-repo（scope-audit 跨仓分仓真实对账——cross-repo-reconcile 抽 collectRepoActual 共享采集内核[锚点四级：A reviews-range execute task 锡点区间并集∪status > B head~1-window > C head-uncommitted-window > degraded 未注册/不可达/git 双源失败；行数采集不进内核防循环 import]；reconcileCrossRepoDeclarations 消费内核[签名增量可选 {runtimeRoot,changeName}，verify-postcheck:2918 传参贯通，返回条目带 anchor{source,base,head,label}]；scope-audit 跨仓行真实三态+行数+crossRepo 字段不再恒 untouched；--json 契约 v2 信封 repos[]（main 首位+锚点+三态计数，仅多仓非预执行输出，单仓逐字节等价）；settled 快照 repos 透传+needsStats 补采跳 crossRepo 行；--file 跨仓仓路由[A 档 base..head 区间 diff 优先]；渲染 per-repo 汇总段；test/scope-audit-cross-repo.test.mjs）/ ql-20260920-010-7a19（verify-postcheck 两面——①伪影分诊 classifyTestFailureArtifact：失败结果四类已知沙箱伪影签名纯函数分类[env 缺件/条目H pytest-xdist 族、overlay 缺模块、CRLF 字节差、判账假阳性=全失败行实为通过/汇总形态]，消费侧 run/verify-quality-scan.js 编排主树对照复跑，本模块只出分类；②test_strategy 缺省收窄：modules: 已配未显式声明 → 缺省 module 子集[未配仓零打扰、显式 full 不受影响]，0 命中/全量兜底 reason 带缺省注记；test/verify-artifact-triage.test.mjs 13/13）/ 2026-09-19-span-risk-pattern-migration（span 轴路径模式迁项目声明——新 src/span-risk-surface.js 装载层四导出[compile/match/load×2，与 blast-surface.js 同构]；change-risk-profile 的 QUICK_RISK_PATH_PATTERNS 六域硬编码表硬退役删除不留 legacy；ceremony-tier spanRiskPatterns / quick-gate-profile riskTable 参数化接声明表[默认 []=维度关闭禁回退内置表]；接线五点 run/gates·review-tier·verify-postcheck·run/shared·scope-audit）/ ql-20260918-005-435a（knowledge-stats 接入 L1 仪表盘——buildFrIndexStats：四类 fr-* 事件聚合[inject/supersede/duplicate/unreferenced 按域]+索引面扫描[条目/active/superseded/来源变更/域]+承接引用率[分子窗口内事件/分母索引全量，裁决用大窗口]；CLI --json 增 frIndex 键+人类模式「FR 索引实验」段；present 三态+未知 fr- 前缀前向兼容；test/knowledge-fr-stats.test.mjs 15 断言；L1 后续钩子 D-006 落地——观察期满直接出数裁决 L3）/ 2026-09-18-fr-index-l1（FR 稳定索引 L1——**L3 证据发生器**：src/fr-index.js 五导出[发号 FR-<域>-NNN 连字符域/幂等键=全局 id/承接翻链就地补丁保摘要/unreferenced 探针/digest active-only/bigram overlap]+decision-distill 四函数参数化复用（decisions 零回归钉死）+archive noAI 步挂载（fr-supersede/fr-unreferenced 遥测——后者显式标注「不算 L3 门禁」）+brainstorm step8 {FR_INDEX_DIGEST} 注入与软门（fr-inject/fr-duplicate-warning，advisory 永不阻断）+D14 第四检查（epoch=2026-09-18 分界：索引在场+取代完整）+verify-probes facts.handover 恒落盘死锁修复（verify 期 Reverse Sync：原「有行才写」使零移交+PASS 被 eligibility fail-closed 拦死）；知识面新增 knowledge/fr/<域>.md；**自举验证**：本变更归档即真实仓首批索引 FR-core-engine-001..004，D14 复扫绿；独立验收审查两轮[三阻断：连字符域字符集/跨域翻链不落盘/doc 锚点位移]；35+40+132 断言）/ ql-20260917-009-2ec3（D14 archive_integrity 收尾三件套——①豁免账本：.sillyspec/archive-integrity-exempt.yaml 逐份记理由压红 16 份远古归档（早于 plan.md 流程，照 docs-check skip 先例不伪造历史），账本外继续亮红/stale 提示清理/解析失败 fail-safe 红灯保持，+4 测试组；②两份近期归档测试任务簿记补勾（ir-hardening task-09 / auto-driver task-06，对应测试文件俱在且直跑绿——D14 首扫发现的真实簿记漂移，补勾留 ql 审计痕；③pre-push 挂 advisory 零阻断露出（ratchet 门待欠账稳定后另裁）；④DB 漂移核实：listChanges 排除 archive，手工重激活归档行由 D4 ghostRows 覆盖，无缺口不加；真实仓维度转绿 93 完整+16 豁免）/ ql-20260917-007-b35d（doctor 新增 D14 archive_integrity 归档完整性重扫——补「归档后无人回头看」缺口（对标 OpenSpec validate --archived）：①任务全勾（tasks.md 优先回退 plan.md，**legacy 完成源切换**：tasks 有行 0 勾而 plan ≥1 勾 → 完成证据在 plan.md，真实仓首扫 43→18 份消 0/N 全误报——2026-08-20-task-truth-unify 前完成态勾在 plan）②plan.md 在场性（自愈基准文件）③注册表存在但不可读必须报、不许当无任务放行（#205 教训）；WARNING advisory 只读无修复，无钩子挂载（门禁策略另裁）；test/doctor-archive-integrity.test.mjs 23 断言）/ 2026-09-16-guard-consistency-probe（探针9 守卫一致性——clusterMutationMethods 同实体方法组聚类 + detectGuardSignals 四类守卫信号（编码式调用形态+注解式）+ runProbe9GuardConsistency advisory + 一致性抽查 probe9 维度 WARNING 级接线）/ 2026-09-16-cross-layer-contract-probe（探针8 扩展 design 契约维度——parseDesignContracts 契约面解析 + contractOrphans/missingRequired 两 advisory 维度 + 一致性抽查 probe8 WARNING 级接线）/ 2026-09-14-change-ownership-guards（task-review 归因分流 D-004@v1：readChangeIsolationMode DB 判源 + resolveAttributionDiffFiles 四模式路由——worktree/worktree-branch/worktree-cleaned/main-window，见下方专节）/ 2026-09-14-apply-conflict-hardening（doctor 新增 apply_manifest_drift 漂移检查维——两态内容 sha256 vs manifest 指纹三分支矩阵，活跃∪归档扫描面 appliedAt 降序取前 5，advisory WARNING）/ 2026-09-14-quick-exit-tiered-gates（quick 出口分级门禁：信号层 src/quick-gate-profile.js 三导出 + change-risk-profile 补 QUICK_RISK_PATH_PATTERNS 路径模式表 + scope-audit 增 gateProfile 双出口；THRESHOLDS 定稿 2/4/4/8）/ ql-20260910-002-9beb（stage-review 降级自审 CLI 侧配套：isDegradedSelfReview + gate ⚠️ 审计行 + 报错/契约降级出口——PI agent 等宿主无 Agent tool）/ 2026-08-23-adopt-harness-practices（knowledge-match 增 decisionHits 防复潮解析 + verify-postcheck skip 真跳过/evidence-auto 推荐）/ 2026-08-16-scan-docs-reconcile（契约/评审族与基础原语补录归属 + propose 回收）/ ql-20260809-003-c88a（#5 next-action 读路径对齐变更根目录 + #6 initChange 用 VALID_STAGES 单一源 + 修正 propose 残留误述）
> R7 注记：2026-09-22-r7-protocol-surgery（新增 src/machine-draft.js 三件套原语泛化——wrapSection/verifyMarkers/reanchorText，AMEND_CMD 参数化；verify-draft.js 消费方化六导出零回归）
> 模块路径：src/db.js, src/db-engine.js + 契约/评审族与基础原语（stage-contract 三件、check-primitives、stage-review、task-review、verify-postcheck、review-tier、change-risk-profile、quick-gate-profile、classify-change、contract-matrix、endpoint-extractor、knowledge-match、doctor-diagnostics、fs-atomic、constants、scan-postcheck）；完整清单见 _module-map.yaml core-engine paths。历史正文中的 run.js / progress.js / index.js 章节已分属 runtime / progress / cli-entry 模块卡

## 职责
SillySpec 的核心运行引擎 — 负责数据库存储、进度管理、阶段调度和 CLI 入口。

## 当前设计

core-engine 是 SillySpec 的基础设施层，由三个层次组成：持久化层（DB）、进度管理层（ProgressManager）、调度层（runCommand/index）。

**DB 类**（src/db.js）经 **src/db-engine.js 引擎抽象层**（唯一换引擎点，方案 B/D-002，2026-08-11 起）封装 **node:sqlite（Node v22.13+ 内置原生 SQLite，免 flag）**，消解 better-sqlite3→node:sqlite 三缺口（pragma→exec / transaction→手写 SAVEPOINT 栈 / pluck→Object.values 取首列）。数据库文件位于 `.sillyspec/.runtime/sillyspec.db`，通过 PRAGMA 配置 journal_mode=WAL（伴随 `.db-wal`/`.db-shm` 侧车）、busy_timeout=5000、foreign_keys=ON、synchronous=NORMAL。原生引擎打开即持久化，DDL/事务提交直接落盘主库，不再有旧 WASM 内存引擎的「全库 load 到内存 → 序列化写回」模型（旧模型是 last-writer-wins lost update 根因，现 WAL 单写者串行 + 应用层 SQLITE_BUSY 有限重试根治）。DB 类提供事务支持（db-engine runTransaction：SAVEPOINT 栈嵌套自动成栈、抛错自动 ROLLBACK TO+RELEASE 原错误上抛；BUSY 退避重试在 db.js wrapper 外层），所有写操作通过事务批量提交；`close()` 时引擎自动做 WAL checkpoint 合并 `-wal`/`-shm` 回主库，无需显式 `_save`。`.bak` 损坏回退保留（主库→`.bak`→全新/报错 逐级回退）。

**ProgressManager 类**（src/progress.js）是核心状态管理器，管理项目全局数据和变更级进度。每个变更的进度由 stages 对象表示，每个 stage 包含 steps 数组。VALID_STAGES 定义了 8 个合法阶段：scan, brainstorm, plan, execute, verify, archive, quick, explore（主流程顺序见 MAIN_FLOW_ORDER：brainstorm→plan→execute→verify→archive；propose 阶段已移除——阶段合并进 brainstorm 产出四件套）。ProgressManager 通过 DB 类的 SQLite 后端存储所有状态。

**runCommand 函数**（src/run.js）是 CLI 调度核心，处理参数解析、变更名解析、阶段步骤获取/确保、步骤完成/跳过/重置、自动模式运行等。它通过 stageRegistry 和 auxiliaryStages 从 stages 模块获取阶段定义。

**契约/评审族与基础原语**（根级散文件，2026-08-16-scan-docs-reconcile 补录归属；与 ProgressManager/DB 同层共用）：

- `src/stage-contract.js` — 阶段协议单一来源（允许前置/必须产出/validators），completeStep 后必须过 validator；另导出 detectChangeRisk / checkExecuteCodeEvidence
- `src/stage-contract-spec.js` — 阶段产物字面校验规则的结构化 manifest（单一真相源：validators 消费它判定、prompt 渲染它事前预览，事前==事后同源）
- `src/stage-contract-engine.js` — 产物字面校验通用引擎（消费 spec manifest 按 kind dispatch 产出 errors/warnings；引擎不碰 fs，readFile 由调用方注入）
- `src/check-primitives.js` — 共享产物字面校验原语（纯函数：contains_sections/min_lines/no_placeholder/no_empty_files 全仓单一语义源），workflow 与 stage-contract 两引擎共用
- `src/stage-review.js` — 阶段级审查门（brainstorm/plan/execute-acceptance 的阶段级 review.json 校验：文档证据 reviewedFiles + docHash）；降级自审配套（2026-09-10 用户反馈①，PI agent 等宿主无 Agent tool）：`isDegradedSelfReview`（reviewerNotes 首行「降级：」约定检测）供 run/gates.js Stage Review Gate 放行时留 ⚠️ 审计行（独立性折损可见可追溯，不构成新阻断）；缺 review.json 报错与 gate FAILED 提示均带降级出口指引，契约（renderReviewJsonContract）同步文档化该约定。通道优先序批次（同日用户裁决「顺序归配置」）：`readReviewChannelPriority`（local.yaml `review_dispatch.channel_priority`，缺省现状序 [agent-tool, platform, host-mcp, self]、未知值忽略、self 恒隐式垫底）+ 契约头部「审查执行通道」段按配置序渲染（platform 通道 P2 review-dispatch 未落地前标注暂跳过，不引用不存在命令）+ `classifyReviewerChannel`（reviewer.channel 结构化落款 > 首行「降级：」兼容 > unspecified；gate 分支：self ⚠️ / platform ℹ️ missionId / 其余静默）
- `src/stage-review-checklist.js`——三 stage 审查清单单一来源 `REVIEW_CHECKLISTS`（2026-09-10-review-dispatch task-01/FR-05）：条目自 stages prompt 逐字迁移（下游可能字面引用），渲染前缀规则见模块 docblock；一致性由 test/stage-review-checklist.test.mjs 内嵌快照钉死；prompt 渲染与 review-dispatch worker_prompt 同源消费。stage-review.js 同批增：printStageReviewResult 平台在途区分（内联读 .runtime/review-dispatch-<change>.json 防静态环 fail-open）+ 契约 platform 描述改指 review-dispatch 命令。
- `src/task-review.js` — execute 每 task 的 review.json 校验（git 代码 diff 证据：base/head）；runId 并行碰撞根治（2026-09-10 驾驭小结①，坑 exec-run-id-same-second-collision）：`claimExecuteRunId`（非递归 mkdir 排他认领 run 目录，EEXIST=同秒碰撞 → 随机短后缀重试；认领即含 tasks/，真实 fs 障碍原样上抛由写入点分层 fail 接管）接入四处 generate 写入点（run/stage.js 主点 + run/gates.js/run/prompt.js/本文件 drafts 与 writeTaskReview 补写点）；`isValidExecuteRunId` 双形态兼容（存量 `exec-YYYY-MM-DD-HHMMSS` + 碰撞后缀 `…-<a-z0-9≤8>`，注入/穿越仍拒）——并行会话同秒启动 execute 不再共享 run 目录互相覆盖 per-task review.json。串台残余收口（同日第二批②）：`resolveLatestExecuteRunId` / `resolveLatestExecuteRunIdWithTasks` 的 mtime fallback 排除「戳属他变更」的有主 run（戳存在且不等值 = 有主，与 resolveExecuteRunForChange 同语义；全部有主 → null 宁缺毋错）——writeTaskReview 在 marker 缺失场景经它们定位 run，不再把本变更 review.json 写进他变更 run 的 tasks/。runId 结构化隔离（同日第三批①，用户建议「run 目录取 change 名哈希隔离」）：generateExecuteRunId(changeName) 附 change 名 FNV-1a 6 位 hex 段（两变更同秒必不同 runId，run 目录天然分家；同变更 regenerate 幂等；无参调用裸秒级向后兼容），isValidExecuteRunId 放宽至 0-2 段后缀（哈希段 + claim 碰撞随机段），与 claimExecuteRunId 排他认领互补——认领治「同 ID 两主」、哈希治「不同变更天生同 ID」
- `src/verify-postcheck.js` — verify 完成时 CLI 亲自执行 local.yaml 测试命令与 verify-result.md 自报告对账（自报 PASS 但实测失败 → 阻断）；reconcileTargetFiles 跨仓段自 2026-09-20-scope-audit-cross-repo 起经 reconcileCrossRepoDeclarations 消费 collectRepoActual 内核（runtimeRoot/changeName 传参贯通喂 A 档 reviews 锡点 + notes 锚点档按 anchor.label 动态文案）；buildDepsBatches 的 pytest 运行器提取自 2026-10-21-deps-batch-runner-flags 起保留模块命令尾随 flag——新导出 `extractRunnerTrailingFlags({command, runner})` 纯函数（裸 flag/含等号一体/已知吃值 flag 连值[引号未闭合消费到闭合，-k "a and b" 形态]保留；位置参数[原命令文件面]丢弃由批重定基文件面替代；白名单外吃值 flag 的值按位置参数丢弃温和退化；runner 缺席/无 flag 返回 ''），hits 命中 pyRunner 追加该串（dsh 0ff6f1c8 补充诊断取证：提取正则「截到 pytest 为止」曾静默吞掉 local.yaml 的 -q --no-cov -n auto——deps(auto-py) 批 124 文件单核串行 1183s vs 同仓全量带 -n auto 357s，六轮累计空耗约 1h）；无尾随 flag 命令逐字不变、缺省不注入并行 flag（尊重显式配置）；jsxRunner（vitest/jest）提取路径同变更显式不动；test/deps-batch-runner-flags.test.mjs 直测矩阵 + deps-cwd-prefix.test.mjs ② 契约更新；
- `src/verify-probes.js` — verify 机械探针（TODO 标记/测试覆盖/API 对账/删除对账）+ verify-result.md 骨架与 verify-facts.json 底稿（写入细节见下方 verify-facts v2 节）；探针 3 双根并集扫描（坑 probe3-worktree-test-false-negative，2026-09-10 驾驭小结第五批②：模块目录主仓在而新测试 untracked 在 worktree 时旧「主仓缺失才回退」不触发 → 假阴「未找到测试文件」；改主仓 ∪ worktree 无条件并集，与探针 5 三根并集同族）。平台模式回显注记（2026-09-10 驾驭小结②）：`formatPlatformPathNote`（pointer 存在时产物回显行尾补「物理写盘在 hub 镜像根 / 主仓同步位置 .sillyspec/changes/<change>/<file>」，本地模式返回空串零变化）+ `writeVerifyFacts` 增 opts.platformNote（纯回显层不进落盘），消「回显镜像路径 / 核对主仓路径」的显示混乱。探针 7 坏 YAML 区分（2026-09-20-taskcard-yaml-hardgate）：parseTaskAcceptance 三态契约 {status: no-frontmatter | invalid-yaml | ok, acceptance, error}（解析归一 src/taskcard-frontmatter.js 单一源），坏卡条目挂 fmError、renderProbe7Lines 优先渲染「frontmatter 非法 YAML（file:行:列 message）」行与真无 acceptance 防御行区分——假防御文案缺陷收口。探针 7 预填判定链重写（2026-10-16-probe7-prefill-noise-fix，消费仓 backend-mem-polling verify 收口四缺陷实证转写——工具缺陷记录见 multi-agent-platform docs/sillyspec/verify-probe7-matrix-prefill-four-defects.md）：七级优先链（①测试名级命中→covered，锚点=测试函数名行[def test_*/class Test*/it(/test(/describe( 行]并引用测试名；②部署/文档类词条目直判 non-testable[条目级，归属在场与否不影响]；③无归属→uncovered；④候选>PROBE7_CANDIDATE_CAP(5) 且无①收窄→uncovered 交人工；⑤正文级命中→partial 封顶[关键词首现行号锚点废除——docstring 里的 config 字样冒充 docker 配额验收证据的空心锚根除]；⑥同波次新增/修改归属测试[review changedFiles wide 口径，嵌套 tests/ 覆盖]零字面命中→covered+待人工复核[真 covered 误标 partial 修复]；⑦零命中→partial）；归属源收窄：全条目命中 NONTESTABLE 正则的卡跳过 FR 关联回归候选池注入（compose/Dockerfile 卡经回退池整池 join 单格 130+ 文件清单根除）；命中提示列 5 帽+归属列折叠文案改交人工；readReviewChangedTestFiles 增 wide 选项（缺省 test/ 前缀零变化）；新测试 test/probe7-prefill-noise.test.mjs（6 用例）
- `src/verify-facts-schema.js` — verify-facts.json v2 schema 单点（2026-09-08-ir-verify-facts，D-005@v2）：FACTS_SCHEMA_VERSION/EVIDENCE_STATUS/EXEMPTION_RE/classifyVerifiedFile（code|artifact 证据核验口径分流）/parseEvidenceSlots（证据账+集成验证回执槽段解析，行首锚定占位 fail-closed）/validateFactsV2；builder/对账/集成证据/渲染四方 import 同源2026-08-23 起 test_strategy 新值接线（D-005@v2）：`resolveTestStrategy` 统一入口（`src/verify-postcheck.js:21`）解析配置策略 + evidence-auto 按 module-impact.md 影响面推荐检查组合（行为→module 聚焦测试、文档/prompt→docs-check、门禁契约→gate；缺失/不可解析降级 module 并注记）；
  skip=真跳过（`src/verify-postcheck.js:1010` mode 'strategy-skip'）——不回退全量、verify 输出显式标注留审计痕迹（R-07），`--done` 对账按 skip 分支放行
- `src/cross-repo-reconcile.js` — 跨仓 per-repo 对账 + 共享采集内核（坑 cross-repo-reconcile-blindness 2026-09-15 分期兑现；2026-09-20-scope-audit-cross-repo 抽内核）：`collectRepoActual`（`src/cross-repo-reconcile.js:200`，D-001@v1）per-repo actual 采集单一真相源（scope-audit 与 verify 侧 reconcile 双侧消费防口径漂移）——仓注册解析（local.yaml repos 段）→仓根→**锚点四级**：A reviews-range（execute task review base..head 区间并集∪status 未提交尾巴；锚点=多区间最早 base/最晚 head，rev-list 判序+merge-base 兜底；diffPaths 有则收窄）> B head~1-window（HEAD~1..HEAD∪status，现行 reconcile 口径）> C head-uncommitted-window（仅 status）> degraded（未注册/路径不可达/git 双源失败合并判定——G4 不拆「非 git 仓」，diff/status 形态不可区分）；**行数采集不进内核**（评审 G3 防循环 import：内核绝不 import scope-audit），stats 由调用方对返回 files 跑 collectNumstatByPath；返回 `{repo, repoPath, anchor{source,base,head,label}, files, degradedReason}`——files 为原始集不做 filterDeliverableFiles 过滤（过滤归调用方），纯读 fail-soft 任何异常 → degraded 形态（`内核采集异常: <msg首行>`）绝不 throw。`reconcileCrossRepoDeclarations`（`src/cross-repo-reconcile.js:365`）消费内核出主仓同款三类差集（matched/missing/undeclared+脚手架软桶，声明差集逻辑不动）——签名增量可选 `{runtimeRoot, changeName}`（任一缺省跳 A 档走 B 档向后兼容；verify 侧 `src/verify-postcheck.js:4744` 调用点传参贯通，锚点升级为 A 档锡点区间收窄②类假信号面），返回条目增量带 `anchor{source,base,head,label}`（内核透传；verify notes 与 run/gates 渲染锚点档动态文案，旧形态无 anchor 防御性回退原文案）
- `src/review-tier.js` — 审查分级（self/independent）：plan_level 确定性映射（none/light→self、full→independent），无 plan_level 阶段退文件数启发式；run/gates.js 与 run/prompt.js 消费
- `src/change-risk-profile.js` — 变更风险分级检测（P0 阻塞确认 / P1 记录 / P2 通过，产出 risk-profile.json）；`QUICK_RISK_PATH_PATTERNS`（2026-09-14-quick-exit-tiered-gates 引入的 auth/permission/billing/migration/lock/scheduling 六域硬编码路径模式表）已随 2026-09-19-span-risk-pattern-migration 退役删除（D-003 硬退役不留 legacy 别名）——span 轴路径模式唯一输入源迁项目声明 `_module-map.yaml` 顶层 `span_risk` 段（装载 src/span-risk-surface.js），其余导出零改动
- `src/span-risk-surface.js` — span 轴路径模式声明面装载层（2026-09-19-span-risk-pattern-migration，与 blast-surface.js 同栈同容错立场）：四导出 `compileSpanRiskPatterns`（token 纯字面量编译为边界锚定正则 `(?:^|[/_-])<token>(?=[/._-]|$)` /i，非字符串/空白/重复逐条跳过去重——零新文法防 YAML 写正则）/ `matchSpanRiskPatterns`（files×patterns → `[{pattern, file}]` 扁平命中数组，反斜杠归一 POSIX，两消费面共享的单一命中语义）/ `loadSpanRiskPatterns`（project 域读 `docs/<project>/modules/_module-map.yaml` 顶层 `span_risk` 段）/ `loadSpanRiskPatternsAllProjects`（多项目并集，事实面用）；口径真相源 knowledge/conventions.md「判级/定价/门禁输入必须项目声明」——未配置/坏声明项目 → 空表禁回退内置表（与 blast 未配置禁回退同款取舍）
- `src/quick-gate-profile.js` — quick 出口分级门禁画像信号层（2026-09-14-quick-exit-tiered-gates task-01 / FR-02，纯函数零 IO 零子进程，D-007）：`computeGateProfile`（CLI 审计链 git 事实 changedFiles × _module-map.yaml paths/core_files 前缀聚类 → L0/L1/L2 画像 + 检查项）+ `resolveGateThresholds`（local.yaml quick-gate 段覆写合并，D-009）+ `THRESHOLDS` 阈值单点；风险表自 2026-09-19-span-risk-pattern-migration 起为声明面口径——`opts.riskTable` 参数形态不变、默认改空表（=风险维度关闭），项目声明表（span_risk 段，loadSpanRiskPatterns 产物）由调用方注入；与 change-risk-profile/span-risk-surface/scope-audit 同卡，三导出明细见下方对外接口小节，全部 advisory 不阻断（D-003）
- `src/classify-change.js` — 变更规模分类器（quick/auto/full，供 auto 模式决定内部流程深度）
- `src/contract-matrix.js` / `src/endpoint-extractor.js` — API 契约矩阵生成与注入（provider/consumer 端点提取与 parity check）
- `src/knowledge-match.js` — knowledge 关键词匹配引擎（INDEX.md 条目解析 + 任务上下文匹配生成 hit report）；2026-08-23 起 INDEX `## Decisions` 段路由行进决策匹配（`src/knowledge-match.js:191`）：新增 `parseDecisionEntries` 解析 decisions/<域>.md 条目 + `matchKnowledge` 返回值新增 decisionHits——任务上下文命中的 Decisions 路由行所指向文件内全部 D-xxx@vN 条目，rejected 优先排序（防复潮信息最先可见）；matched/entries/report/json 旧四键结构与语义不变，无 decisions 库/路由行未命中 → decisionHits: []，供 brainstorm Step2 防复潮注入（runtime run/prompt.js 消费）
- `src/doctor-diagnostics.js` — 结构化项目自检（平台模式状态分裂检测 D1-D5 + safe_actions 只描述建议动作绝不自动执行，`sillyspec doctor --json`）
- `src/fs-atomic.js` — 原子文件写 + Windows 友好 rename 重试（writeAtomicSync，用于 .runtime/*.json/pointer 等跨进程读文件；sillyspec.db 不走此路）
- `src/constants.js` — 平台状态枚举（manifest/pointer/postcheck/workflow-runs 共享，SillyHub 侧直接用常量值）
- `src/scan-postcheck.js` — CLI 层 scan 完成后强制校验（不依赖 agent 自检报告；平台模式须全过才 success 否则降级）

## 对外接口（表格）

### src/scope-audit.js — 变更范围对账纯函数（2026-09-10-change-scope-audit 新增 / 2026-09-20-scope-audit-cross-repo 跨仓分仓对账）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `computeChangeScopeAudit(opts)` | 变更范围对账单一数据源：quick-<8hex> 会话走归属表（复用 auditQuickCompletion 窗口），否则 full-flow 三态（计划侧 change-list.js 解析 × 实际侧 resolveReconcileActualFiles + numstat 真实行数）；全 advisory fail-soft；quick 模式增量携带 `gateProfile`（2026-09-14-quick-exit-tiered-gates task-03 / FR-04 / D-008——实时态透传 auditQuickCompletion 挂的 review.gateProfile 不重复计算，冻结态旧记录无该字段时按 rows 冻结文件清单现算 `computeGateProfile` 重放，module-map/阈值与 --done 时点同链路、字段同构；消费方按存在性读取，full-flow 恒无此字段）；**跨仓分仓真实对账**（2026-09-20-scope-audit-cross-repo task-02）：full-flow 非预执行形态下计划侧跨仓条目（.repo 标注）按 repoKey 分组调 collectRepoActual 共享内核在该仓取 actual——跨仓行真实三态+行数+crossRepo 字段（不再恒 untouched；degraded 仓/预执行/旧快照回放退 v1 ⊘ 形态 fail-soft 不炸主仓表）；信封增量 `repos[]`（--json 契约 v2，仅计划侧含跨仓条目时输出，单仓/预执行零新增字段逐字节等价）：main 条目首位（anchor.source=`main-<form>`、label=`<form> 主仓锚`、totals 只计主仓行）+ 各仓条目 `{key, repoPath, anchor{source,base,head,label}, totals{files,additions,deletions,planned,unplanned,untouched}, degraded, degradedReason}`；settled 快照 repos 原样透传回放（旧快照无键不输出 + 「冻结于跨仓对账上线前」注记指人工渠道）、needsStats 行数补采跳 crossRepo 行（主仓根补采会对跨仓行产伪数据）；顶层 totals 含跨仓行 | `{cwd, specBase, changeName, platformOpts}` |
| `renderScopeAuditTable(result, opts?)` | 人类可读表渲染（三态/归属标记、BIN/— 占位、合计、⚠️ 出口指引、maxRows 截断）；result.gateProfile 存在时（quick 模式）追加 [gate] 画像段（与 run/quick-audit.js [gate] 打印块同数据源同 tier 语义，full-flow/画像 null 零输出）；跨仓行 label 按 repos[] 信封判真实三态带仓标（`✓ 计划内 [key]` 形态——degraded 仓与无 repos 键旧形态保留 ⊘ 标记不假装对账过）、表尾 per-repo 汇总段（逐仓一行锚点档 label+三态计数+行数，degraded 仓逐仓降级原因）、跨仓行不占主仓 ⚠️ 笼统三态计数（2026-09-20-scope-audit-cross-repo task-03） | `ScopeAuditResult, {maxRows}` |
| `getFileDiff(opts)` | 单文件 diff 内容查看（scope-audit 命令 --file 出口，quick-63776328 起）：按对账同源锚点跑 git diff；跨仓行（rows.crossRepo 命中）**先于主仓冻结 patch 捷径**路由该仓——A 档 reviews base..head 封闭区间 diff 优先（跨仓版冻结档）、B 档实时窗口兜底（note 注明含后续演进）、C 档仅 status 面注记看文件本体、旧快照无 repos 键提示人工渠道（2026-09-20-scope-audit-cross-repo task-03） | `{cwd, specBase, changeName, platformOpts, filePath}` |
| `collectNumstatByPath(cwd, paths, opts)` | 行数三档采集（tracked=numstat / untracked=wc-l / binary=BIN），quick 与 full-flow 共用；跨仓行数由 scope-audit 集成层对 collectRepoActual 产物按该仓根 + anchor.base 跑本函数（内核不采行数防环，评审 G3；B/C 档 anchor.base=null → 行数 null 降级档 degradedStat 该仓根兜底，不出伪数据） | `cwd, paths, {baseRef}` |

消费方（scope-audit 命令 / execute--done / verify--done / archive--confirm / quick--done 四注入）只 import 本三导出（computeChangeScopeAudit/renderScopeAuditTable/collectNumstatByPath），禁止自研采集（D-003）；getFileDiff 为 scope-audit 命令 --file 出口专用（index.js 动态 import）。跨仓 actual 采集唯一源 = collectRepoActual 共享内核（`src/cross-repo-reconcile.js:200`，见上方契约/评审族条目）。
冻结重放/双 map 仓消歧走 scope-audit 模块内 `pickModuleMapProject`（`src/scope-audit.js:603`，内部 helper 非导出）：按样本文件对候选 _module-map.yaml 归属得分唯一最高选项目，零归属样本平分 → degraded（与 computeGateProfile.unmappedFiles 同款归属口径）。

### src/delivery-boundary.js / src/delivery-canonical.js / src/delivery-lock.js / src/change-name-guard.js — 交付边界共享底座（2026-12-14-delivery-boundary-review 新增；归档期补登 module-impact pending 行）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `src/delivery-boundary.js` | 交付边界权威账本：`assess/diff/approve`、`parseDeliveryDecision` 唯一导出（严格授权整段精确匹配——否定/疑问/条件/引用 token/跨类型不授权，D-015@v1）、`loadMasterContract` 严格动态装配、CAS 对账自愈；D-011@v1/D-012@v1：expectedRevision=C activeRevision、回执缺失合法恢复、禁拼接 approvalRef、跨锁身份核验与版本不回退、单槽 handoff、superseded 证据；账本状态一致性断言与 `pending_c_apply` 并发草案四形态旧批准恢复（D-016@v1） | `{specBase, changeName, ...}` |
| `src/delivery-canonical.js` | B/C 同源 7 字段白名单规范化 + SHA-256 摘要 + 跨平台 project 身份；纯同步无锁 `readBoundaryFreezeState`（损坏抛 `boundary_file_corrupted`）；`DEPENDENCY_PHASES = brainstorm\|plan\|execute\|archive` 冻结枚举与 `resolveDependencyPhase/dependencyAppliesToStage/dependencyPhaseIssue`（依赖阶段协议唯一权威解释来源，2026-12-14-master-lifecycle D-016@v1）；`validateDeliveryStructure` 仅硬校验可证伪结构（空壳子包/无 split-child 指向/phase 缺失非法），不枚举行业/语言/框架 | 见左 |
| `src/delivery-lock.js` | 独立严格 `O_EXCL` 同步/异步短锁、`acquireDirClaim`、持有者 JSON、锁序校验（取锁后复核）；D-011@v1：`reclaim_guard_stuck`/`lock_recover_conflict` 保守停止、空锁瞬态等待 | `{lockKey, ...}` |
| `src/change-name-guard.js` | 变更名校验零依赖纯叶子：`assertSafeChangeName`/`assertDatedChangeName`/`DATED_CHANGE_NAME_RE`（定义自 `run/shared.js` 迁入，shared 侧 re-export 零破坏） | `name` |

### src/master-lifecycle-ops.js / src/master-status.js / src/master-branch-ops.js — MASTER 生命周期可靠性扩展（2026-12-18-master-integration-reliability）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `src/master-lifecycle-ops.js` 导出 `cancelChild` / `revertChild` / `reinstateChild` / `revertMerge` | 生命周期命令层（仅编排取消/回退/重新启用/revert-merge，不承载快照/准入/体检）：复用既有账本与锁（main-repo→master 嵌套 30s；cancel 写者自取 master 锁）；revert-child 链式反向合并（`priorRounds` 新到旧、empty 跳过、replayEmpty 整链拒、`--expect-tip/--expect-round` 锁内重验并回执 expected/actual/mismatches、append-only `revertedChild` tombstone、锁外 `child-reverted` history）；reinstate-child 写 `reinstatedAt`/`reinstateReason`（cancelled 拒，锁外 `child-reinstated`）；revert-merge 幂等决策序（status=reverted 对照 `lastMerge.reverted`，非 merged 判 `revert_merge_not_merged`，merged 对照 `lastMerge.commit`）、反向提交保留后续并经 `advanceDefaultBranch` 推进（失败零账本写，锁外 `merge-reverted`）；错误码与回执见 `p3-interface-contract.md` | `{cwd?, specBase, parentId, ...}` |
| `cancelChildDeliveryRound({childDir, specBase, project, parentId, childId, reason, expectRound?})`（src/master-status.js） | ownership 写者（持 strict master 锁并读父 integrated[] 拦截已集成）：`roundState` 白名单含 `cancelled`（三副本同步），写 `cancelledAt/cancelReason` 保留 `deliveryRoundId`；`issue/invalidate` 对 cancelled 抛 `child_cancelled_terminal`；`childFlowLaneAdmission`/`checkAdmission`/`acceptJoint`/`evaluateCodeAvailability`/lifecycle 投影对 cancelled fail-closed；导出 `ROUND_ID_RE` 签发侧权威；`validateJointRecord` 增 `joint_round_stale/not_delivered` 轮次复核 | 见左 |
| `src/master-branch-ops.js` 新导出 `verifyPreconditions` / `advanceDefaultBranch`；`syncMain/mergeToMain/dropBranch` 改 `repoKeys: string[]` | `verifyPreconditions` 返回 `mismatches[{which,expected,actual}]`；`advanceDefaultBranch` 写前 `symbolic-ref` 实际检出分支身份与真实 def ref、写后真实 ref/工作树/暂存区 `status -z` 与其他分支 refs 复核（同 SHA 其他分支/detached 拒 `default_branch_head_mismatch` 零写；写后失败 `refAdvanced:true` 不回滚；可选测试钩子 `afterResolve/afterWrite`）；`repoKeys` 空数组拒 `repo_scope_required`；`syncMain` 重映射覆盖 `priorRounds` 与空映射 `replayEmpty`；`mergeToMain` 写前失败保留 `lastMerge=failed` 例外、写后 `refAdvanced` 不覆写；`dropBranch` 对 merged/reverted 标 `cleanupOnly`；`plumbingApplyToRef` 空树返回 `noop:true` | 见左 |
| `src/master-manifest.js` / `src/master-cli.js` | history 事件白名单新增 `child-cancelled`/`child-reverted`/`merge-reverted`/`child-reinstated` 且允许可选 `deliveryRoundId`；`master status --json` 增量 `children[].required/reverted/revertedAt`、`integrationBranches[].revertedChild[]`，lifecycle `cancelled`，joint `stale_round` | 见左 |
| `src/worktree-target-apply.js` | `applyToTargetBranch` 支持 `repoKey/expectTip/expectRound`、二元组歧义 `repo_ambiguous_for_branch`、锁嵌套与零交付四分类、同轮次幂等早退、tombstone 拒、崩溃恢复双锚+Git blob OID（autocrlf/.gitattributes/二进制/删除/重命名/篡改，禁原始字节 sha256）、账本优先写序、`priorRounds` 累积 | 见左 |
| r3 返修增量（2026-12-18 外部核查；D-018@v1 / D-019@v1 / D-020@v1） | **apply 多轮单一基线**：锁内同一 `computeApplyDelivery` 产出 `patchBase`/候选路径/`changedFiles`/`deletedFiles`/`patchFiles`/交付集合；`patchBase` 取最新非空非 replayEmpty 的真实 integrated/priorRounds commit（sync-base 后 `deliverableBase` 已含该 commit 时用 `deliverableBase`），候选路径限当前相对 deliverableBase 改动 ∪ 历史 owned 路径 ∪ 未跟踪，禁止全树无界 diff；覆盖撤销新增/恢复删除/恢复修改/纯撤销/兄弟同文件/sync-base/崩溃恢复/priorRounds 回退。**轮次错位**：`revertChild` 默认当前 ownership 轮 ≠ integrated 实际轮 → `revert_child_round_mismatch` 零写；新增 `--integrated-round` 显式旧轮授权（回执 `deliveryRoundId/currentRound/integratedRound/approvalRound/suppressedRound`），错位追加 `suppressionOnly:true` 当前轮抑制 tombstone；history `deliveryRoundId`=实际回退轮、reason 含 actual/current/approval，可选 `currentRoundId/approvalRoundId`；`cancelChildDeliveryRound` 旧轮 integrated → `cancel_child_integrated_round_mismatch` 零写；`--expect-round` 仍对照 ownership 当前轮。**默认分支**：`advanceDefaultBranch` `afterResolve` 后重解析并比对候选签名（两交错拓扑变化零写）、`hooks.beforeWrite` 测试注入、写后失败带 `refAdvanced/mode/defBranch/defHead/newCommit/worktreePath/recovery` 不自动回滚/重置；`mergeToMain`/`revertMerge` 透传同组字段，`refAdvanced:true` 时 mergeToMain 不覆写 `lastMerge=failed`、revertMerge 零账本写；不宣称绝对原子性 | 见左 |
| r4 返修增量（2026-12-18 P3 联调；D-021@v1 / D-023@v1） | **零交付证据**：`inspectZeroDeliveryEvidence` 改用 `change-list.js` 权威解析器（`readFileListSection` 节边界单一源 + `parseFileChangeListDetailed(keepSillyspecDocs:true)` + `audit.unparsed`）与 apply 同款 `filterDeliverableFiles`；design 缺失/不可读、节缺失、节空白、无法解析（解析器丢弃但含路径样 token：无表头表格/编号列表/散文行）、声明交付、证据缺 → 全部 `zero_diff_no_evidence` 零写（解析失败 ≠ 合法空交付）；仅显式/占位「无」或仅非交付设施路径且证据在场允许 `empty_delivery`；`--check-only` 同口径。**change-list**：新增导出 `readFileListSection`；`_parseFileListDetailed` 新增可选 `audit` 收集器、`*` 项目符号列表项识别、列表项 `NEW:/MOD:/DEL:/REN:` 前缀与表格同口径保留。**writeState**：`advanceDefaultBranch` 所有失败回执附 `writeState`（`none` 写前零写 / `default_branch` refAdvanced / `other_ref` 其他分支被意外推进），`mergeToMain errors[]` 与 `revertMerge` 顶层透传，P3 以决策表消费（替代 refAdvanced 组合推断）。**apply --json**：`applyToTargetBranch` 每个失败路径显式 `result.error`（`not_managed_child`/`target_branch_not_in_ledger`/`repo_unavailable`/`worktree_missing`/`base_anchor_missing`/`allow_list_violation`/`delivery_compute_failed` 等） | 见左 |
| r5 返修增量（2026-12-19 外部复现 sync-main 伪冲突；D-024@v1 / D-025@v1） | **`linearReplayOnto` 重放范围**：`git rev-list --reverse --first-parent ^<onto> <tip>`（默认分支全图可达排除——已进默认分支历史的公共提交不重复重放，含经 merge commit 第二父链进入者；criss-cross 多共同祖先同样正确；禁止以账本 `base..tip` 或 `merge-base` 单值为下界）；返回 `skipped:[{commit, reason:'already_in_default_branch'\|'squash_merged'}]`（自 base 第一父链逐条留痕，不静默截断）；可选 `mergedThrough` 合入锚（≤ 锚提交跳过，锚不在重放集则忽略）。**base 双门**：非 onto 祖先既有 `sync_main_base_orphaned`；非 tip 祖先（分支重建/改写）新 `sync_main_branch_rewritten`，均零写；base 不再参与范围计算。**`syncMain`**：`lastMerge=merged` 且 commit 为 defHead 祖先 → 经模块内 helper `squashMergeAnchor`（第一父链自 tip 向下：`tree(c)==tree(S)` 或 `merge-tree S^ c` 树 == tree(S) 且无冲突——覆盖三方合并树形态）定位——tip 命中则 noop `alreadyMerged:true`（不 fast-forward、不改 ref），否则首个命中为锚传 `mergedThrough`，均不命中且冲突 → warning `branch_already_squash_merged:<repo>`（reverted 态不设锚）；**`mergeToMain` 的 `already_merged` 自 r5 起按同一 helper 判定 tip 内容完整合入**（squash 后新轮次交付不再被静默跳过——旧 joint 拒 `merge_four_tuple_mismatch`，重验后真实合入并覆盖 lastMerge）；`linearReplayOnto` 被锚切光时 noop 不 fast-forward、失败回执亦带 skipped；`remapEntry` 对已是 defHead 祖先或列入 skipped 的 integrated/priorRounds 锚静默（不改写、不打 `replayEmpty`、不警告），其余 `rebasedFrom` 累计/empty→replayEmpty 不变；回执 `branches[].skipped/alreadyMerged`。**CLI**：sync-main 文本输出 `skipped=N`/`alreadyMerged`；merge-to-main 成功文本追加后续引导（drop 可选 + 归档前确认各仓 lastMerge=merged——归档准入与终写守卫不检查该状态，归档后账本随目录迁入 archive/ 不可再 sync/merge；不新增硬门）。 | `{repoRoot, branch, base, onto, mergedThrough?}` / `{cwd, specBase, parentId, repoKeys, expectTip?}` |
| r6 返修增量（2026-12-19 P0：dropBranch 误删未合入新轮次；D-027@v1 / D-028@v1 / D-029@v1） | **交付处置唯一权威判定源** `assessBranchDelivery({repoRoot, rec, specBase})`：以集成分支第一父链（`^defHead tip`）为坐标，复用 squashMergeAnchor 定位合入锚，对 integrated[] 及 priorRounds[] 逐轮次给 disposition（merged=默认分支祖先或锚位置及更早或任一有效历史合入 targetTip 的祖先 / pending=锚之后或无锚非祖先 / empty / unknown=对象不可读·脱链·分支缺失有记录·HEAD 不可解析），unmanaged=锚之后不属于任何轮次与 revertedChild 处置动作的提交；单仓 state ∈ none/fully_merged/pending/waived/unknown（unknown fail-closed）；waiver（deliveryWaiver：审批文件在场 ∧ sha256 一致 ∧ pendingKey 与当前 pending 一致）→ waived。**历史合入事实**：`mergeHistory[]`（成功合入 append-only）+ `lastSuccessfulMerge`；`lastMerge` 仍为「最近一次尝试结果」（失败覆盖 failed）且不再被任何消费者当「已合入」判据；`lastMerge.status=reverted` → 该条历史排除；默认分支历史改写 → 该条无效。`assessParentDeliveries`（逐仓聚合 blockers；master-branch.json 缺失 → skipped 零约束）、`verifyDeliveriesDisposed`（归档硬门本体 → reasons `delivery_pending:<repo>:<rounds>` / `delivery_unknown` / `delivery_waiver_invalid`）、`summarizeDelivery`、`pendingKeyOf`。**消费者同源**：`dropBranch`（pending 普通 refused / --force 打 tag 放行带 delivery / unknown 两形态拒 / fully_merged cleanupOnly / waived 放行）；`mergeToMain`（already_merged 仅 fully_merged；成功写 lastMerge+lastSuccessfulMerge+mergeHistory 并自验；回执 `evidence{mergeCommit, defaultBranch, mainHeadBefore, targetTip, integrationBranch, rounds, assessed}`）；`syncMain`（alreadyMerged noop 仅 fully_merged ∧ 有效历史；早退/重放/noop 带 delivery）；`revertChild`（`revert_child_requires_revert_merge` 仅当前轮次 merged；已合入 priorRounds 不反向，advisory mergedRoundsInMain）；`master status --json` `integrationBranches[].delivery`。**归档硬门**：`verifyJointBeforeArchive` / `checkAdmission`(archive 阻断，parent-close 仅提示) / `verifyJointArchiveEvidence`（含自愈）同源；`collectJointOnExecuteDone` 仅 advisory（deliveryAdvisory）；`change-delete` dry-run 面板 + `--confirm` 拒 `delivery_undisposed`。**新命令** `branch waive-delivery --approval <父包目录内 approvals/*.json> --reason [--expect-tip] [--revoke]`（审批 decision/project/parentId/repo/approver/pending 集合校验；写 `deliveryWaiver{approvalRef, approvalSha256, pendingKey}`；失败回执顶层 code）。已知边界（契约 §12.5）：revert-child 后同文件再 apply 的 patchBase 回退 deliverableBase（D-018 范畴）；轻量道子包归档后 merge-to-main 四元组不可用（T2 既有）；revert-merge 仍读 lastMerge.status。 | `{repoRoot, rec, specBase?}` / `{specBase, parentId?, parentDir?, repoRoots?, cwd?}` / `{cwd, specBase, parentId, repoKey, approvalRef?, reason?, expectTip?, revoke?}` |
| r7 返修增量（2026-12-19 P0：已归档子包阻断父包合入 + 残缺联验真实推进 main；D-030@v1 / D-031@v1） | **合入前联合验收统一判定源** `verifyJointForMerge({specBase, parentId, cwd?})`（src/master-status.js 导出，同步纯读、与仓无关、mergeToMain 锁内一次）：复用 `inspectMaster`（账本健康/活动归档父目录/relationConflicts）+ `joint.current.revision/digest==active` + `validateJointRecord`（结构/verdict=accepted/计数/子包身份轮次）+ `verifyParentQaCurrent`/`checkJointReportRefs`/`verifyEvidenceRef`（qaAltForChild 归档留档回退）/`childEvidenceCoverage`；新增**聚合证据精确对应**（`current.evidenceRefs == QA ∪ 报告 ∪ designBasis ∪ childDeliveries[].evidenceRefs` 按 path 双向全等）与**必需子包集合精确对应**（`childDeliveryRounds ↔ requiredChildren` 按 childId：空/缺/重复/多余一律拒）；逐必需子包 `identityOk ∧ delivered ∧ roundState=delivered ∧ 轮次一致`——**已归档子包按归档目录计入**（活动与归档并存 `child_identity_conflict` 拒）。失败 → `merge_joint_invalid` + `reasons[]` + 写前复核快照 `{jointSha256, ownershipSha256}`。**`fourTupleCheck` 瘦身**：仅 git 四元组（mainHeadAtJoint/integrationTipAtJoint）+ 字段缺失检测；子包轮次改 `findChildOwnershipForParent` 同源解析活动/归档归属（并存 `dir_duplicated` 拒），`evidenceRefs` sha 校验移交判定源。**`mergeToMain` 接线**：临界区 `withMainRepoLock ⊃ withStrictLock(master, 60s)`（与 apply 同序、锁键 project 与 acceptJoint 同源 readMaster；同进程重入 `lock_order_violation`）；判定序 = 判定源一次 → 逐仓 `verifyPreconditions` → `already_merged`（历史事实语义，先于联验有效性、不推进 main）→ `fourTupleCheck` → merge-tree/commit-tree → **写前复核**（joint/必需子包 ownership 原字节 sha 对比快照，变化 → `merge_joint_changed_during_merge` 零推进）；联验无效/复核失配均**不覆写 `lastMerge=failed`**（前置事实不抹历史合入事实）。**语义区分**：合入前重验含 git 四元组，归档重验 `verifyJointBeforeArchive` 不含（合入推进 main 后归档不得永久失效）；`already_merged` ≠ 联验当前有效。master-cli merge-to-main 文本输出逐行透传 `reasons[]` + 恢复引导。 | `{specBase, parentId, cwd?}` → `{ok, code, reasons[], summary, snapshot:{jointSha256, ownershipSha256}}`；mergeToMain 新错误码 `merge_joint_invalid`（`errors[].reasons[]`）/ `merge_joint_changed_during_merge`（`changed:<文件>`） |

消费方：B 侧 `run/complete.js`/`stages/brainstorm.js`/`flow.js`/`stage-contract.js`，C 侧 `master-manifest.js`/`master-apply.js`/`master-status.js`（唯一复用 B 共享底座，禁反向导入 CLI 入口）。锁序与唯一写者边界见 `docs/sillyspec/file-lifecycle.md`「MASTER 父子治理运行时产物与锁」节。

### src/review-material-pack.js — 评审材料包组装（2026-09-19-review-material-pack 新增 / 2026-09-19-review-material-cli-wiring 接线）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `buildReviewMaterialPack(stage, inputs)` | 四形态纯渲染（grill-first/plan-review/execute-qa/re-review），基准面语义头＋PACK_MAX_CHARS=12000 封顶；re-review 形态仅供 {PRIOR_REVIEW_FACTS} 渲染体拼装（两槽互斥铁律） | `stage, inputs` |
| `extractDesignHotZone(designContent, sections?)` | design 节抽取（## 起 ## 止），缺省取非目标/兼容策略 | `designContent, sections` |
| `extractDiffSummary({cwd,changeName,specBase,...})` | diff 名单+stat：名单委托 resolveVerifyChangedFiles（base 解序单点，禁独立解 base）；stat 走 safeGit（返回 {value,error} 取 .value——[object Object] 坑 2026-09-19 修复） | 见左 |
| `extractSnippets(repoRoot, anchors)` | 点名文件×行窗片段（每片段 SNIPPET_MAX_CHARS 截断） | `repoRoot, anchors` |
| `assembleStageReviewMaterials({stage,cwd,changeName,specBase})` | **CLI 半边装配入口（cli-wiring Gap 1 收口）**：prompt.js tier 注入链组包调用——grill-first（章节行号索引+背景/设计目标+文件清单表路径列剥 NEW:/MOD:）/plan-review（全局硬约束节行 cap10，缺节 decisions.md accepted P0/P1 兜底）/execute-qa（diffSummary+designContent+REVIEW_CHECKLISTS.execute）；crossPoints/planDelta 恒不预填（主代理点名半边留位，D-002）；best-effort 全层兜底→''（与占位符缺失同态） | `async, 上述四参` |
| `assembleExecuteTaskMaterials({changeDir,tasks})` | **execute 任务材料包装配（2026-09-21-r5-efficiency-batch1 B-④）**：两段式——稳定段（design 通摘/接口契约）先行、任务专属段（task 卡要点）在后，超限按 24KB 上限专属段截尾保锚点；只摘不译（原文逐字），无映射任务零输出；buildWavePrompt 消费渲染材料包引用行（编号随硬约束恒 9 顺延） | `async, 上述两参` |

### src/quick-gate-profile.js — quick 出口分级门禁画像（2026-09-14-quick-exit-tiered-gates 新增）
定位：quick --done 分级门禁的信号单一来源——纯函数零 IO（moduleIndex/风险表/阈值全由参数或默认值，D-007 / R-04），接线消费见 runtime 卡（run/shared.js 挂 review.gateProfile）。

| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `computeGateProfile(changedFiles, moduleIndex, opts)` | 画像计算：非文档文件 × paths/core_files 前缀聚类模块归属 + riskTable（注入的项目声明 span_risk 表，默认空表=风险维度关闭，2026-09-19-span-risk-pattern-migration）风险命中 → level（正常态 L2=跨 ≥L2_SPAN 模块或风险命中、L1=跨 ≥L1_SPAN 或 ≥L1_FILES 文件；module-map 缺失降级档 span 退出判级、L2=≥L2_FILES_DEGRADED 文件）+ checks{perFileNotes（--file-notes 覆盖率）, testDelta（na/missing/ok 机械规则）, docClaim（claimed/missing/exempt-no-docs，模块卡认领空真防假 advisory）, runtimeEvidence（风险命中→required）}；文档文件不计数不参与归属与风险命中（docSyncHint isDoc 同源口径） | `changedFiles, moduleIndex, {riskTable?, thresholds?, fileNotes?, noDocs?}` |
| `resolveGateThresholds(config)` | local.yaml quick-gate 段覆写与代码默认值合并（无段全默认；键非法回退默认并 warn；D-009） | `config` |
| `THRESHOLDS` | 阈值单点（缺省行为单一事实源）：L1_SPAN=2 / L1_FILES=4 / L2_SPAN=4 / L2_FILES_DEGRADED=8——task-05 真实图谱校准维持定稿，依据见 changes/2026-09-14-quick-exit-tiered-gates/design.md「阈值校准记录」节。⚠️ 升 blocking 另立变更时须重审判级基：现判级用 fileCount（含文档，裁决依据=与旧「≤3 文件」规则边界连续+advisory 噪音可容忍，见 quick-gate-profile.js 计数口径注释）；blocking 期「2 代码+2 文档抬进 L1」误伤与文档同步者系统性跨阈的激励成本需重估，届时改用 codeFileCount 为文件维判级基是候选（用户裁决条件 2026-09-14，ql-20260914-009-4623） | — |

### src/db.js — DB 类
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `DB` (class) | SQLite 数据库封装 | `constructor(dbPath)` |
| `DB.init()` | 同步初始化（node:sqlite DatabaseSync 同步打开/创建库、经 db-engine applyPragmas 设 PRAGMA、按 schema 版本戳建表；主库→.bak→全新 逐级回退） | — |
| `DB.close()` | 关闭连接（引擎 close 自动 WAL checkpoint 合并 -wal/-shm 回主库，无需显式 _save） | — |
| `DB.transaction(fn)` | 原生事务（自动 BEGIN/COMMIT/ROLLBACK，fn 抛错自动回滚不吞错）+ SQLITE_BUSY 应用层有限重试（3 次退避） | `fn(sqlDb)` |
| `DB.getDb()` | 返回底层 node:sqlite DatabaseSync 实例（供 progress.js 直接 prepare/run） | — |

### src/progress.js — ProgressManager 类
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `ProgressManager` (class) | 进度状态管理器 | `constructor()` |
| `ProgressManager.init(cwd)` | 初始化项目级数据库和目录结构 | `cwd` |
| `ProgressManager.initChange(cwd, changeName)` | 初始化变更级数据 | `cwd, changeName` |
| `ProgressManager.read(cwd, changeName?)` | 读取变更进度 | `cwd, changeName?` |
| `ProgressManager._write(cwd, data, changeName?)` | 写入变更进度 | `cwd, data, changeName?` |
| `ProgressManager.readGlobal(cwd)` | 读取全局数据 | `cwd` |
| `ProgressManager.listChanges(cwd)` | 列出所有活跃变更 | `cwd` |
| `ProgressManager.registerChange(cwd, changeName)` | 注册新变更 | `cwd, changeName` |
| `ProgressManager.unregisterChange(cwd, changeName)` | 注销变更 | `cwd, changeName` |
| `ProgressManager.setStage(cwd, stage, changeName?)` | 切换当前阶段 | `cwd, stage, changeName?` |
| `ProgressManager.addStep(cwd, stage, stepName, changeName?)` | 添加步骤 | `cwd, stage, stepName, changeName?` |
| `ProgressManager.updateStep(cwd, stage, stepName, options, changeName?)` | 更新步骤状态 | `cwd, stage, stepName, {status, output, input?}, changeName?` |
| `ProgressManager.completeStage(cwd, stage, changeName?)` | 标记阶段完成（含历史快照） | `cwd, stage, changeName?` |
| `ProgressManager.show(cwd, changeName?)` | 显示变更进度详情 | `cwd, changeName?` |
| `ProgressManager.status(cwd, changeName?)` | 获取进度状态摘要 | `cwd, changeName?` |
| `ProgressManager.validate(cwd, changeName?)` | 校验进度数据完整性 | `cwd, changeName?` |
| `ProgressManager.reset(cwd, stage, changeName?)` | 重置指定阶段 | `cwd, stage, changeName?` |
| `ProgressManager.updateBatchProgress(cwd, batchData, changeName?)` | 批量更新进度 | `cwd, batchData, changeName?` |
| `ProgressManager.readBatchProgress(cwd, changeName?)` | 读取批量进度 | `cwd, changeName?` |

### src/run.js
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `runCommand(args, cwd)` | CLI 主入口 — 参数解析、调度阶段运行 | `args: string[], cwd: string` |

### src/index.js
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `main()` | CLI 顶层入口 — 解析命令行参数、分发子命令 | — |

### src/worktree-delivery-routing.js — 交付路径判定单源（2026-12-18-master-worktree-delivery-routing）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `resolveDeliveryRouting({ specBase, cwd, changeName })` | MASTER 受管子包交付目标的唯一判定源（纯读同步 fail-closed）：复用 `identifyManagedRelation`（三源三态）→ 父 `master-repos.json`（bootstrapDirect / childRepos）→ 父 `master-branch.json` `(name, repo)` 匹配 → 轮次与 `integrated[]` → 父 `master.json active.children` 身份核验（归属不自证，与 `childFlowLaneAdmission` 同口径）；产出 lane 四态 `ordinary | integration_branch | bootstrap_direct | defect`（D-001@v1/v2）。消费方：worktree-apply 守卫与 assess、complete-handlers 归档门/收口、gates.js 就绪度、worktree.js cleanup/doctor、complete.js/push.js 文案——**全链路单源，禁止各自内联读账本**（D-core-engine-102 四入口同源原则延伸到 apply/assess 面）。完整签名与 defect 码全集见 `modules/worktree.md` | `{ specBase, cwd, changeName }` → `{ lane, managed, targetBranch, deliveryRoundId, roundState, readyForApply, alreadyIntegrated, defects[], nextCommand, formalCommand, next, … }` |
| `readMasterReposFile(parentDir)`（src/master-branch-ops.js 导出） | 自 src/master-cli.js 迁出（byte-equal）供判定单源复用——判定模块 MUST NOT 引 master-cli.js（其静态 import worktree-apply.js 成环）；master-cli 三处调用点改 import 零变化 | `parentDir` → `{ valid, data, path, issue }` |
## 关键数据流

1. **CLI 入口流**: main() (index.js) → runCommand(args, cwd) (run.js) → ProgressManager → DB → SQLite 文件
2. **阶段运行流**: runCommand → resolveChangeName → ensureStageSteps → runStage → outputStep(输出 prompt) → completeStep → ProgressManager.updateStep
3. **自动模式流**: runAutoMode → 按 MAIN_FLOW_ORDER（brainstorm→plan→execute→verify→archive）自动推进阶段，每个阶段内按步骤顺序执行；brainstorm→plan 衔接由变更根目录 next-action.json 的 has_blocking_questions 门控（true 则 wait 用户回答阻塞问题）
4. **进度持久化**: ProgressManager 的所有写操作通过 DB.transaction 批量提交到 SQLite，数据库文件在 `.sillyspec/.runtime/sillyspec.db`

## 设计决策（表格）

| 决策 | 原因 | 替代方案 |
|------|------|----------|
| 使用 node:sqlite（Node ≥22.13 内置原生 SQLite，经 db-engine.js 抽象层消解三缺口）而非 npm 原生模块/旧 WASM 内存引擎 | 内置原生绑定直连 SQLite：零外部 sqlite 依赖（连 npm 原生模块都不装，跨三平台免编译约束最终形态）；WAL 真生效（WASM 纯内存库 WAL 无意义）；事务提交即持久化，消除全库 export/load 的 last-writer-wins lost update 根因 | WASM 内存库（零原生依赖但纯内存，需全库 export 落盘）/ better-sqlite3（原生但需 npm 原生编译，2026-08-11 已迁内置） |
| 同步 API（非 async）用于数据库操作 | node:sqlite DatabaseSync 是同步原生内置绑定；PM 核心读写方法已同步化，read 每次查最新不缓存快照 | 异步 ORM |
| VALID_STAGES 硬编码为常量 | 阶段固定且与 stageRegistry 一一对应 | 配置文件驱动 |
| 进度快照写入 history 目录 | 便于回溯和调试 | 仅保留当前状态 |
| 双层目录结构 (.runtime + changes) | 运行时数据与变更数据隔离 | 扁平结构 |
| doctor D8 lifecycle_doc_staleness 用 git 提交时间比较（%ct），与 docs-debt 模块卡 behind 同哲学 | 只读事实计算 + WARNING 提示不阻断，把 CLAUDE.md 文档同步检查清单变自动卡点（P2-2-②，2026-09-02）；文档缺失/非 git/时间戳不可解析降级跳过不误报 | 校验文档内容与源码逐条对账（重、易误报） |

## 依赖关系
- 内部依赖：src/stages/index.js（stageRegistry, auxiliaryStages）、src/stages/execute.js（buildExecuteSteps）、src/stages/plan.js（buildPlanSteps）、src/init.js（cmdInit, getVersion）
- 外部依赖：node:sqlite（Node 内置模块，零外部 sqlite 依赖）、fs、path

## 注意事项
- DB 类使用同步 API；better-sqlite3 事务提交即落盘主库（WAL），close() 负责 WAL checkpoint 合并 -wal/-shm 回主库并释放连接（不再需要旧 WASM 引擎时代的显式 _save）
- ProgressManager 的方法大多接受 `changeName = null`，null 表示使用 currentChange
- VALID_STAGES 必须与 stageRegistry 的 key 保持一致
- runCommand 中的 resolveChangeName 有多级回退：显式指定 > progress.currentChange > 自动检测
- 自动模式 (runAutoMode) 按 MAIN_FLOW_ORDER（brainstorm→plan→execute→verify→archive）顺序推进，跳过已完成的阶段
- quick 守卫（`auditQuickCompletion`）：step 1 记录 baselineFiles（预存脏文件），`--done` 审计时排除它们；quick 自身写入的 `.sillyspec/` 元数据（quicklog/.runtime/modules/_module-map）由 `isQuickMetadata` 精确豁免。`--force-baseline`（覆盖受保护/危险文件如 src/run.js）/`--allow-new`（允许新增）在 step 1 持久化进 guard.json，也可在 `--done` 时传入（与持久化值取或）
- quick 出口分级门禁（2026-09-14-quick-exit-tiered-gates）：quick --done 审计链挂 `review.gateProfile`（L0/L1/L2 画像，信号层 src/quick-gate-profile.js——判级/检查项/三导出见上方对外接口小节），全部 advisory 不改 status 三态与 exit code（D-003）。THRESHOLDS 定稿值 L1_SPAN=2 / L1_FILES=4 / L2_SPAN=4 / L2_FILES_DEGRADED=8（task-05 按 sillyhub 919 条 quicklog × 5 份真实 _module-map.yaml 校准维持，证据见 changes/2026-09-14-quick-exit-tiered-gates/design.md「阈值校准记录」节）。local.yaml quick-gate 段四 optional 键（l1_span/l1_files/l2_span/l2_files_degraded）可覆写代码默认值（D-009，readers=resolveGateThresholds，键非法回退默认并 warn；.sillyspec/local.yaml.example 有注释示例）。风险路径模式表已退役为项目声明（2026-09-19-span-risk-pattern-migration）：quick 画像 riskHits / runtimeEvidence 的输入=注入的 `_module-map.yaml` 顶层 `span_risk` 段声明表（装载接线见 runtime 卡 run/shared.js 条目），无声明项目 → 空表=风险维度关闭不回退内置表；仓内消费点已全量切净。测试 test/quick-gate-profile.test.mjs + test/span-risk-surface.test.mjs

## 变更索引

见 [core-engine.changelog.md](core-engine.changelog.md)（split-changelog 迁出）。

## verify-facts v2（2026-09-08-ir-verify-facts）

verify-facts.json 升 schemaVersion 2：buildVerifyFacts 五段（probes 机器段原样 + conclusion/tests/requiredEvidence/runtimeEvidence/factsConsistency slot-backfill 段）；writeVerifyFacts 分段合并（re-init 保留固化段，P1-5）；--init 骨架增「证据账/集成验证回执」槽段（占位不含枚举词）+ 段落级补齐幂等（R-02）；backfillFactsFromMdAndTests 只固化既有底稿（创建唯一入口 --init——无中生有会误升存量判别）。runVerifyRequiredEvidenceCheck v2 槽优先分类核验（code=存在×mtime×diff 交集 / artifact 豁免 diff；verifyStartAt=execute completed_at，R-05 fallback design created_at；无槽 legacy 子串降级）+ status 扩 blocked；checkIntegrationEvidence v2 回执槽优先（绿判据 log 存在×mtime 窗口×签名扫描噪声剔除×exit 0，literals 降 legacy）；checkProbeConsistency 增 facts 基线对比维度（probe1/6=ERROR、probe3/5=WARNING，probe6 HEAD-advance 豁免防重复报）。消费方：run/gates.js 收尾接线（backfill 先行 → runValidators（context.verifyStartAt）→ test 实测 tests 二次回填 → cannot_verify 硬门 rollback）。

## doctor 三探测器与渲染（2026-09-09-doctor-noai）
detectWorktreeHealth（复用 WorktreeManager.doctor 薄适配 + sillyspec/* 残留分支对账，锚定主仓根）/detectBuildEnv（engines 前缀比较 + 包管理器推断）/detectMcpEndpoints（项目级 MCP 配置在场，零网络）——全部只读 fail-soft、skipped 带内降级、并入 runDoctorDiagnostics 十一维；renderDoctorSummary（全新契约：逐维 ✅/⚠️/❌+label+findings 截三+safe_actions 提示）供顶层非 --json 命令与 _cliAction 步共用。

## doctor apply-manifest 漂移检查（2026-09-14-apply-conflict-hardening，FR-04/D-005）
`detectApplyManifestDrift(cwd, specDir)`（src/doctor-diagnostics.js，内部函数，经 runDoctorDiagnostics 并入第十二维 `apply_manifest_drift`，advisory WARNING 不改 doctor 退出码语义）——消费 applyWorktree 成功尾声落的 apply-manifest.json 指纹（文件→sha256）做 apply 后丢失/篡改检测。**扫描面**（R-03）：权威 specDir 下活跃 `changes/<名>/` ∪ 归档 `changes/archive/<名>/` 两桶 glob 统一收集，按 appliedAt 降序取前 5；无 manifest 零输出零告警（skipped），单 manifest 坏 fail-open 跳过。**哈希口径**：两态均自算内容 sha256（git blob hash 是 sha1 与指纹 sha256 异构不可直比）——staged 态=`git show :<path>` buffer 直接算（与写侧 staged blob 指纹天然同基）；worktree 态=readFile 后 CRLF→LF 归一（latin1 往返保字节，防 autocrlf=true 误报）；`approx:true` 条目跳过 staged 比对（指纹基不是 staged，比了必误报）。**三分支判定**：①worktree≠manifest → 落盘面漂移（丢失/被改）；②staged≠manifest → 暂存面漂移（index 被动过）；③盘上与暂存区皆无 → 丢失。告警行含变更名×文件×期望/实际短 hash + safe_actions 指引（对照 worktree 判定直拷/手并，落地后立即 git add 锁定）。doctor 只读不写。测试 test/apply-conflict-hardening.test.mjs 块②（干净零告警/篡改触发/无 manifest skipped）。

## task-review 归因分流（2026-09-14-change-ownership-guards，D-004@v1 / FR-03）

`src/task-review.js` 草稿（`generateTaskReviewDrafts`）/代算（`writeTaskReview`）的 changedFiles 取数源路由——troubleshooting §65 事件②根因（review/草稿 changedFiles 按主仓共享工作区脏窗口归因，并行会话在途文件混入）：

- **判定源 `readChangeIsolationMode`（模块内函数）**：读 `changes.isolation_mode` 列（DB 直连 db.js——task-review 是叶子模块，静态 import progress.js 会成环 progress→consistency-doctor→task-review；meta 缺失也可判）。DB 路径候选序 platformOpts.specRoot > specDriftAnchor > specBase > cwd/.sillyspec（首个存在 sillyspec.db 的根）；进程内按 dbPath+change 缓存（CLI 短进程生命周期内 isolation_mode 不变）。
- **路由单一入口 `resolveAttributionDiffFiles`（模块内函数，两消费点共用）**，四模式：
  - `worktree` — DB 判 worktree 且 meta/目录活 → 原口径（`resolveVerifyChangedFiles` meta 路径 + porcelain 并入）零回归；
  - `worktree-branch` — meta 失联/in-place meta/目录已删但分支 ref 活 → merge-base(主仓 HEAD, 分支 tip)..tip 的 commit diff + 约定路径 worktree 目录在则 porcelain 并入（与 verify reconcile 同口径），**不落主仓共享脏窗口**；meta 与 DB 同属 worktree 族但值不一致时以 DB 为准（注记）；
  - `worktree-cleaned` — 分支 ref 也已删（cleanup 后态）→ **fail-closed 空集 +「不可归因（worktree 已清理）」注记，绝不回退主仓窗口**（复审残留①）；草稿层 reason 显式区分终态空源与普通「无 diff」；
  - `main-window` — 其余（DB in-place / NULL 存量）→ 主仓窗口原行为零回归；NULL 且 meta 缺失加存量路由注记（D-04 残留②：不追求完美只保安全）。DB in-place 但 meta 判 worktree 且目录活 → 仍取 worktree（fail-safe：归因源只会更隔离不会更共享）。
- 测试 test/change-ownership-guards.test.mjs ⑥ 组（meta 活/分支活两形态主仓脏文件零吸入 + 分支已删空集注记）。

## 判级/定价行为契约变更（2026-09-19-ceremony-pricing-five-cuts）
- blast 轴输入源切换：词表散文判级（detectChangeRisk 及 INTEGRATION_*/否定抑制/枚举继承机器）整体退役删除；唯一入口 resolveChangeRisk（src/change-risk-profile.js）——变更文件 × `_module-map.yaml` 顶层 blast 段声明危险面（src/blast-surface.js 装载/解析）；未命中 S1、未配置项目禁回退词表。
- evidence 位独立（D-009）：证据门只认 blast 段 `evidence: true` 显式标记，不从仪式档推断；frontmatter risk_level 只压仪式档、不豁免证据要求（豁免=改 map，git 可见）。
- 完成门声明追赶重定价（D-003）：applyDeclarationCatchUp 三分支——无摩擦迁移随声明面可升可降、摩擦地板（transitions 最高 to）不退；重定价记 reasons 不记 transitions。
- 双跑高报 warn（D-005）：reconcileDualRun 事实档低于声明档 → severity 'warn' 只记账不阻断不记摩擦；低报 error 不变。事实面零内容扫描（文件名 × 声明面）。
- span 声明文件面解析：run/gates.js readDesignOwnFiles 委托 change-list.js parseFileChangeListDetailed（单一真相源，双形态标题）。

## span 轴路径模式声明面迁移（2026-09-19-span-risk-pattern-migration）
- 装载层 src/span-risk-surface.js 四导出（compile/match/load×2，见上方契约/评审族清单条目）——span 轴路径模式唯一输入源=`_module-map.yaml` 顶层 `span_risk` 段；QUICK_RISK_PATH_PATTERNS 六域硬编码表退役删除（change-risk-profile.js，硬退役不留 legacy 别名）。
- `src/ceremony-tier.js`：`computeCeremonyTier` span 模式维参数化——`opts.spanRiskPatterns`（默认 `[]`=维度关闭，项目声明表由调用方装载注入）内部命中循环改共享 matcher `matchSpanRiskPatterns`，匹配口径逐字继承（段边界锚定正则，等价性有回归钉）、reasons 文案形态不变（token 即审计标签）；`reconcileDualRun` 增 `factSpanRiskPatterns` 穿透内部 computeCeremonyTier（双跑事实面同口径）。接线装载点：run/gates.js（project 域）+ review-tier.js / verify-postcheck.js / scope-audit.js 冻结重放（AllProjects 并集）；run/shared.js quick 审计点接线见 runtime 卡。
- 行为面变化：无 span_risk 段的项目 span 模式维度关闭（ceremony span 轴只剩文件数/跨模块两维；quick 画像 riskHits 恒空、runtimeEvidence 恒 'na'）——不回退内置表，与 blast「未配置禁回退」同款取舍，known-issues 已登记（见 docs-consistency 卡 knowledge 登记条目）。

- 2026-09-23-watcher-preview-progress：DB v7——stages/steps 加 `authority`（DEFAULT 'cli'）与 `preview_evidence` 列+复合索引 (change_id, stage, authority)，幂等迁移；project.schema_version DEFAULT 同步 v7 四处一致。测试锚 test/preview-migration.test.mjs。

## 探针族注记（2026-09-27-gate-docs-cleanup）

- verify 探针族增员至 12：「探针 12 UI 视觉证据（分级门）」——UI 触达变更验 visual-evidence.md 在场性与降级裁决留痕；缺证据默认警告（ui_visual_gate=error 升阻断）、视觉降级无「用户裁决」留痕恒 error。实现 src/ui-visual.js（runUiVisualProbe/renderUiVisualProbeLines），runVerifyProbes fail-soft 计算、renderVerifyProbesReport 段渲染（旧 result 无键兜底零回归）。

## 枢纽符号收敛（2026-11-11-deps-hub-symbol-narrow）

- import 依赖回归面收敛：`src/deps-symbol-narrow.js` 三导出（`extractTouchedExports` diff 精确改动行×export span、`namedImportEvidence` 命名导入三态 hit/miss/unknown、`collectTouchedExportSymbols` flow-state baseline 直锚收集器）；`discoverModuleDependentTests` 增可选 `touchedExportSymbols`/`hubMinDependents`（缺省 8=常量 DEPS_SYMBOL_NARROW_HUB_MIN）——枢纽文件（模块路径命中>阈值）的依赖测试经命名导入裁决：全命名导入均不含触达符号（miss）出面，hit/unknown 保留（fail-open 多跑侧）。
- 无符号参数路径与 2026-09-26 现状逐字一致（零回归）；三个调用点（收口动态子集/runModuleSubset/task-start 前移）fail-soft 接线，收集失败回落模块级。Python 无符号收敛（回落模块级，语言中立）。

## 探针 1 方括号字面路径与未扫描面结论（2026-11-23-probe1-bracket-path-blind）

- 字面路径优先：探针 1 主循环改为先剥 `NEW:` 前缀、再按字面路径解析（主仓存在→扫描；主仓缺失且 worktree 存在→扫描并计 `worktreeHits`），两处都不存在时才判通配符入 `globEntries`——修复 `/[*?[\]]/` 把 Next.js `[id]`、Vue `[...slug]` 类**字面**路径整文件跳过的盲区（2026-11-22-workspace-redesign 的 useWorkspaceActivity 占位漏检事故根因）。
- 报告结论收紧：`renderVerifyProbesReport` 在零命中时不再无条件打全清 ✅——仅 `globEntries` 与 `skippedFiles` 全空才输出「无标记命中」，否则输出「⚠️ 已扫描文件无未实现标记，但 N 项未扫描——结论不完整」；该 ⚠️ 行刻意不用反引号路径:行号格式，不撞 `PROBE1_HIT_LINE_RE`（探针一致性对账锚点零改动）。
- 测试锚 test/verify-probes.test.mjs（方括号字面路径命中 / 真 glob 不误扫 / 报告两态断言）。

## 提交归属按变更目录与作者身份收窄（2026-11-24-token-commit-change-dir-attribution）

- 单一判定 `isOwnCommitForChange`（src/foreign-declared.js），提交级（漂移检测、交付面锚定）与文件级（归属切分、冻结面过滤、hunk 归属）共用。先走目录规则层 `isOwnByFacts`（三值）：标题提及本变更名 → own；提及他变更名 → 非 own（旧漂移条件「提本变更名 或 含 task token」缺「标题未提任何变更名」前提，带 task token 的他变更名提交曾被误判——test/thin-done-dirty-gate「全角括号交付提交判 drifted」自 2026-11-13 起在主干即红）；无名 task 提交触及本变更目录 → own、只触及他变更目录 → 非 own（task tick 的提交指引把该变更的 tasks.md 与侧车随交付同一提交入库，触及哪个变更目录是提交事实）；什么都不触及 → 分不清。
- 分不清时按作者身份补判：`collectOwnAuthors` 取窗口内本变更自身提交的作者集（姓名加邮箱，现算不落盘），作者不在集内且集合非空 → 非 own；集合为空、作者未知、未提供作者集一律保守 own（2026-11-13-flow-done-patch-refreeze-skip-on-rework 的返工形态不回归）。披露的取舍：同一变更换了 git 身份、又不带变更名、又不触及变更目录的提交会被判他侧，由收口提示点名兜底。
- 文件级：`buildCommitAttribution` 的 entry 增 `tokenDirs` / `tokenAmbiguous` / `tokenAmbiguousForeign`，`isForeignByCommit` 据此判定；`commitAttributionForChange` 传变更根前缀（`changesDirPrefixFor(cwd, specBase)`，不写死 `.sillyspec`）与当前变更名。无新字段的旧 entry 行为不变。
- 日志解析统一：`COMMIT_LOG_ARGS`（sha、作者名、邮箱、标题、文件面）+ `parseCommitLog`（兼容仅标题的旧格式，此时作者未知）。
- 提示：`listAmbiguousTokenCommits` / `formatAmbiguousTokenCommits`——收口时点名「分不清」的无名 task 提交，被作者补判排除的另起一行注明已按他侧处理；纯提示，不改判定。
- `task tick` 回显的提交命令模板由 `(<task-NN>)` 改为 `(<变更名> <task-NN>)`，照抄即得具名提交。
- 测试锚 test/commit-attribution-split.test.mjs（④—⑧）、test/flowdone-disposition-drift.test.mjs（⑧—⑫）、test/task-tick.test.mjs ⑧。

## 勾选入库命令候选交付面与影子存档超时面（2026-12-03-closeout-guidance-polish）

- **候选交付面**（`src/task-tick.js` 导出纯函数 `collectCandidateDeliverables({statusPorcelain, limit=40})`）：`<交付文件…>` 占位符要 agent 自拼易错——task tick 读 `git status --porcelain -uall`（`trim:false` 保首行前导状态码空格）解析工作区改动中非 `.sillyspec/` 的文件（rename 取 ` -> ` 后格、剥首尾引号、反斜杠归一，与 watcher.parsePorcelainCodePaths / deriveFlowDeliverableFace 同过滤口径；已提交面无需再 add 故只取 status）作候选自动填进 add/commit 两行 pathspec，含空白路径双引号包裹。**多会话共享仓第一约束：候选只是「省拼」不是「免核对」**——命令上方标注「候选面——含他侧文件请删」，核对责任仍在 agent（AGENTS.md 规则 11）；候选为空或超 40 个（大概率混他侧/产物）退回占位符形态（超限另加「改动面过大（N）」提示）。
- **影子存档超时面**（`src/checkpoint.js`）：此前读写两侧都走 git-helper 的 5s 写侧缺省，2.5 万文件仓机器忙（实测门并行）时 ETIMEDOUT → `skipped:git-error` 每次 tick 刷一行。现读侧 `rq` helper（`gitRead` 缺省 30s + `retryOnTimeout`，失败归 null 沿旧静默读语义）、写侧每个 `git()` 调用展开 `CP_W = { timeout: 30_000, retryOnTimeout: true }`（源码守卫：不允许无 opts 的裸 `git(repoRoot, [...])`，不允许 `gitQuiet(`）。重试安全性：read-tree/add/reset/update-ref 幂等；commit-tree 重试产生的孤儿对象内容寻址去重、不进任何 ref。
- **skip 同因计数静默**：task tick 对影子存档 skipped 按「同变更同原因」计数——第 1 次照常一行「🗂️ 影子存档跳过：<reason>」，第 2 次起不输出；原因变化重新提示一次；created/noop 删状态文件重置。状态落 `.runtime/state/checkpoint-skip-<change>.json`（机本位，与 watcher-events 同族）；读写 fail-open（失败当无前态=照常提示，宁多提示不少提示）。纯函数 `advanceCheckpointSkipState(prev, reason, now)` → `{state, muted}` 与文件读写（`readCheckpointSkipState` / `writeCheckpointSkipState` / `resetCheckpointSkipState` / `checkpointSkipStatePath`）分离便于单测。两会同 change 并行 tick 时读-改-写非原子——最坏计数偏差一格，无损正确性。
- 测试锚 test/task-tick.test.mjs ⑧b—⑧e（候选填充/空退回/超限退回/纯函数解析）、test/shadow-checkpoint.test.mjs「同因连续 skip 静默」块（纯函数矩阵 + tick 集成四段 + 源码守卫）。

## 冻结面读提交正文与 review 基线回退（2026-11-25-freeze-face-body-attribution-and-review-base-fallback）

- 归属解析读标题 ∪ 正文：`COMMIT_LOG_ARGS` 追加 `%b`（正文）并以 `%x1e` 分隔文件列表，`parseCommitLog` 返回 `body`；`isOwnByFacts` / `buildCommitAttribution` / `isOwnCommitForChange` 在「标题 + 正文」文本上解析变更名与 task token。变更名只写在正文 footer（`(<变更名> task-NN)`）的提交不再被判 pure-bare foreign，`filterCommittedFace` 保留其已提交交付文件——2026-11-25-autocommit-stale-index-isolation 的 3 个 sillyhub-daemon 文件曾被误剔出冻结面（change.patch 缺件 + scopeAudit 误判 untouched）。
- `writeTaskReview` 的 base 解析链补一级回退：无 worktree meta 时读变更目录（活跃/归档）`flow-state.yaml` 的 `baseline_commit`，head 取 HEAD；归因面为空时按 `base..HEAD` 提交面 + 主仓未提交面推导 changedFiles（再按 task 卡 allowed_paths 切片）。仅给 `--changed-files` 时 base/head 回退 HEAD 并 warning，不再以「无法确定 base/head」拒绝。
- 兼容：旧格式 commit log（无 `%x1e`/正文）行为不变；review 写入签名与 schema 不变。
- 测试锚：test/commit-attribution-split.test.mjs「正文 footer 的变更名/task token 参与归属」「正文 footer 归属贯通 filterCommittedFace」；test/review-write.test.mjs 用例 6/7；test/flowdone-disposition-drift.test.mjs 夹具剥离 `GIT_AUTHOR_*` 环境。

