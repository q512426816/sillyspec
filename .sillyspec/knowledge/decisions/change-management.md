---
author: qinyi
created_at: 2026-08-23T22:40:00+08:00
---

# 决策知识 — change-management

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-change-management-005@v1 quicklog 标签切段先严格边界扫描再宽松兜底
来源：seed-2026-08-23（历史坑手工回填）
状态：implemented
原编号：D-905@v1
锚点：src/quicklog.js:493
最近确认：71a7fe6
理由：quicklog 单行四字段（需求：/根因：/方案：/结果：）切段必须两层——真实标签 = 上一标签之后首次出现且前导是串首/空白/句末标点（。；！？）的字样，正文引用标签字样（前导是「/（ 等弱字符）不构成新边界；严格扫描失败才退回宽松顺序扫描，缺标签返回 null 落单行兜底由 --done 契约校验拦截——残余边界（正文引用且前导恰为空白/句末标点）仍可能错位，改写标签语义时勿简化该两层逻辑。

## D-change-management-001@v1 : quick 流程纳入——复用 auditQuickCompletion 窗口归属，归属状态表而非三态
状态：implemented
变更：2026-09-10-change-scope-audit
原编号：D-004@v1
锚点：未记录
最近确认：3f22d6b
理由：用户问「quick 的范围是否也能统计到呢」，评估后纳入。quick 无事前计划（--files 是事后声明），不做三态做归属状态表：已声明（--files）/ 软归属（同模块测试）/ ⚠️ 未声明 / 他者声明（排除面）。窗口归属复用 auditQuickCompletion（baseline 快照/他者退栈/软归属已存在）；随时查看依赖 guard.json 持久化 + locateQuickSessionGuard。quick 提交后窗口已 commit，降级读 QUICKLOG 条目文件行（记录态非实时）。

## D-change-management-002@v1 apply 前活跃 quick 会话 guard.json 文件集相交 fail-closed 检测
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-002@v1
锚点：未记录
最近确认：23dc755
理由：§64 护栏②：apply（含 archive 内置 apply）前读各活跃 quick 会话 guard.json 的 allowedFiles 声明，与本次 apply 文件集相交——非空交集即拒绝 apply（fail-closed）提示串行化，--force 解锁。判定勿用 changes.last_active 当心跳（只在 CLI 写操作刷新非周期心跳，直接用会误判活跃性）；活跃性判定=guard 存在且会话非完成态（复用 collectRecentForeignDelivery/collectGuardReservedQuicklogIds 既有活跃扫描口径）。

## D-change-management-003@v1 归类闭环选型——agent 归类 + 人抽审（非全自动、非拆分）
状态：implemented
变更：2026-09-14-knowledge-loop-close
原编号：D-001@v1
锚点：未记录
最近确认：d8fd9ce
理由：选 agent 归类+人抽审：quick --done 收尾时 CLI 拿刚落盘条目根因字段跑 matchKnowledge 渲染归类提议；新子命令 knowledge classify 一次确认后落位（追加目标知识文件 + 更新 INDEX + 从 uncategorized 删除，均可逆）；人闸从逐条确认后置为 archive/doctor 抽审位；配 knowledge-baseline 棘轮（仿 docs-check-baseline 范式：uncategorized 条数 ≤ 基线放行、降则自动收紧）软警告起步。方案 B（全自动）被否——归类错误无审计面、违背"不信口头"主轴；方案 C（拆分延后）被否——归类与注入共享 matchKnowledge 基础设施，拆开则学习闭环两端各自不完整。

## D-change-management-004@v1 消费端从「建议读」升级为「机械注入 + 遥测」，不做消费硬门禁
状态：implemented
变更：2026-09-14-knowledge-loop-close
原编号：D-002@v1
锚点：未记录
最近确认：d8fd9ce
理由：CLI 在 prompt 组装时用任务描述跑 matchKnowledge，命中文件内容直接注入 prompt（top-3 限额，仿「📦 模块上下文」注入先例）+ 每次命中落 .runtime/knowledge-hits.jsonl（仿既有 decision-hits.json 遥测先例）+ 新子命令 knowledge stats 输出命中矩阵（从未命中的文件列死重清单）。明确不做「必须消费」硬门禁——先遥测后优化，数据说话再决定是否升级门禁。

## D-change-management-006@v1 2026-11-28-design-file-list-h1-heading——答：`src/change-list.js` 的 `FILE_LIST_SECTION_RE` 只认 2～3 级标题，design.md 写成一级 `# 文件变
状态：implemented
变更：2026-11-28-design-file-list-h1-heading
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-design-file-list-h1-heading/design.md
文件：src/change-list.js, src/flow-draft.js, test/change-list-heading-level.test.mjs
最近确认：661d2194f31bbcdc7f9b0b4fdd1dc7591af0a1f6
理由：答：`src/change-list.js` 的 `FILE_LIST_SECTION_RE` 只认 2～3 级标题，design.md 写成一级 `# 文件变更清单` 时整节解析为空，`hunk-attribution` 的未归因判定与 stage-contract 的风险判级一起失明（multi-agent-platform 2026-11-28 实证）。改法：正则放宽到捕获 1～6 级标题的级别，节截取改为「遇到同级或更高级标题才断」（原硬编码 `^##`）；同时导出 `detectFileListSectionIssue`，供 `src/flow-draft.js` 的 `verifyThinDocsV2` 在「清单节在场但解析为空」时提前给出格式 violation，把问题从 done 阶段前移到 verify-drafts。不改表格解析规则、不改既有 2～3 级行为。

## D-change-management-007@v1 2026-12-02-land-two-pitfall-fixes——这是倒推收尾：两处坑档的修复由前置会话完成并实证（本会话复跑确认），但滞留工作区未提交，导致相关坑档被提前关闭又撤回。
状态：implemented
变更：2026-12-02-land-two-pitfall-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-02-land-two-pitfall-fixes/design.md
文件：src/change-list.js, src/contract-reconcile.js, test/autocheck-review-change-stamp.test.mjs, test/contract-reconcile.test.mjs, test/design-coverage.test.mjs
最近确认：e18122d2e178fd2bfb9d50450cceb8698b236258
理由：这是倒推收尾：两处坑档的修复由前置会话完成并实证（本会话复跑确认），但滞留工作区未提交，导致相关坑档被提前关闭又撤回。本变更把已完成的改动原样落库，不改任何逻辑。落库内容：① src/change-list.js detectFileListSectionIssue 改传 `keepSillyspecDocs: true` + test/design-coverage.test.mjs 两臂用例（坑 2026-11-29-design-file-list-excludes-sillyspec-docs：纯模块文档变更的清单自查不再恒空集）；② src/contract-reconcile.js extractSymbols 正则排除全角标点 + test/contract-reconcile.test.mjs 截断/逐字/负例用例（坑 2026-11-30-flow-done-contract-path-misjudge：`@path（中文注记）` 截断于全角字符，不再吞整段误报文件不存在）；③ 补入库 test/autocheck-review-change-stamp.test.mjs（坑 execute-runs-orphan-review-false-check 的守卫已在 main，测试文件自 11-24 漏跟踪）。

## D-cli-entry-062@v1 消费者分派组织——父包定形（逐处 mode 分支 + flow-micro 导出共享谓词），缺省路径零 diff
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-024@v1
锚点：NEW:src/flow-micro.js（共享谓词 isMicroAutoTicked / hasGateRun 导出位）
最近确认：3ab6876d
理由：用户选方案 A（2026-12-22 AskUserQuestion「方案选择」）。消费者各加 mode 分支（缺省路径代码行零变动、逐字不变在 diff 层机械可证），非平凡合取（auto_ticked 豁免三元组、gate run 在场）由 src/flow-micro.js 导出共享谓词供消费者复用，不在各处手写；执行器 NEW src/verify-plan.js、协议 NEW src/flow-micro.js、flow.js 仅入口与子步分派接 micro 分支（ledger 固定序重排）、archive 首步门经 runner 适配器接入（D-023@v1）。方案完全对齐父包 design Phase 0-3。
故障面：分支散落 8 处——某消费者漏分支时 micro 变更被 v3 校验以「四件缺失」拒收（父包 R-01）；由消费者测试矩阵逐消费者显式清单项拦。
退役判据：消费者数量增长到分支维护成本反超（≥15 处或出现 ≥2 次分派遗漏事故）→ 重议中轴解析器（见 D-025@v1 复潮条件）。

## D-cli-entry-063@v1 不采用中轴 doc-shape 解析器统一消费者调用面
状态：rejected
变更：2026-12-21-micro-spec-core
原编号：D-025@v1
锚点：NEW:src/flow-micro.js（落选方案的 resolveDocShape 拟落位）
最近确认：3ab6876d
理由：落选。
否决理由：每消费者改动从「加一字分支」变「改调用面」——缺省路径逐字不变不能靠 diff 机械证明、只能靠回归快照间接证明；解析器误判会同时命中全部消费者（单点失效面更大）；与父包 design Phase 2 原文有偏离需额外登记；而其集中收益在本规模（8 消费者、1 种新形态）下可由共享谓词覆盖。
复潮条件：消费者形态判定点 ≥15 处，或出现 ≥2 次消费者分派遗漏事故，或引入第 3 种文档形态（如 thick-micro）使逐处分支数膨胀。

## D-change-management-008@v1 合并后返修走后续变更，不动历史交付记录
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-001@v1
锚点：用户 2026-12-25 合并后独立复核返修派单原文
最近确认：80fe94ec
理由：用户原话：根据已归档、已合并的现实状态，走正式返修或后续变更，不得破坏历史交付记录。→ 新建后续变更 2026-12-25-agent-efficiency-review-fix 承接 P0-1/P0-2/P0-3/P1-1/P1-2；不 reopen MASTER/子包、不改 archive/ 下任何交付包。

## D-change-management-009@v1 验收口径以父包原始 FR 与最高验收原则为准
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-002@v1
锚点：.sillyspec/changes/archive/2026-12-24-agent-workflow-efficiency/requirements.md FR-04/FR-06/FR-07/FR-11
最近确认：80fe94ec
理由：用户原话：本次以父包原始 FR 和最高验收原则为准，不得仅依据子包缩减后的验收口径判定完成。父包 FR-04（按阶段精简输出 MUST 只给该阶段该给的信息）/FR-06（CLI MUST 复用证据直接通过、漂移只重跑受影响项）/FR-07（CLI MUST 无需询问即可自动继续）/FR-11（评估工具 MUST 自动生成报告、判定不了的标待人工复核）为对照基准。

## D-change-management-010@v1 本轮不推送；第三层盲测返修后另行安排；未完成第三层禁止宣称最终验收通过
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-008@v1
锚点：用户 2026-12-25 派单原文末段
最近确认：80fe94ec
理由：用户原话：本轮先完成返修与复核，不推送。返修完成后再安排第三层真实自然语言派单盲测。未完成第三层前，禁止宣称专项最终验收通过。→ 本变更收口后不执行 sillyspec push；父包 acceptance-report/ROADMAP 的「最终验收通过」措辞保持「待第三层」状态，不改写历史归档包。
