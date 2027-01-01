# 决策知识 — runtime

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-docs-consistency-002@v1 方案A：复用现有管道（用户批准）
状态：implemented
原编号：D-001@v1
锚点：src/docs-debt.js:1
最近确认：8aab190
理由：锚点触碰走 docs-debt facts 注入形态（纯函数+同一注入点）；漂移检测走 doctor 既有检查项形态（同"决策待复核检查"先例）；不新增占位符体系/新步骤结构/新命令
来源：2026-08-24-decision-touch-cli-drift

## D-runtime-001@v1 决策触碰注入必须覆盖 Wave 步 prompt
状态：implemented
原编号：D-003@v1
锚点：src/run/prompt.js:502
最近确认：8aab190
理由：双渲染点：既有第 4 步注入（重入/reset 场景）+ Wave 步 prompt 追加渲染（buildWavePrompt 复用同一 facts 计算，changedFiles=porcelain ∪ baseline..HEAD），无新占位符
来源：2026-08-24-decision-touch-cli-drift
supersedes：无（修订 design 初稿注入时机）

## D-core-engine-003@v1 : 方案A 双gate分治——plan 声明核验 + verify 对账，change 级 worktree diff 权威
状态：implemented
变更：2026-09-06-ir-stage-p3a
原编号：D-002@v1
锚点：未记录
最近确认：11aa319
理由：用户选方案A（2026-09-06 对话轮）：plan 侧 task 卡 target_files 声明 + plan-postcheck 新增声明核验检查；verify 侧新增对账检查，Σ(target_files) vs resolveVerifyChangedFiles（change 级 worktree diff，机器权威）算三类差集。拒绝方案B（per-task 对账押在 agent 手写 changedFiles 上，违背「CLI 算事实不信任 agent 自报告」约定，其归因价值降级为对账报告附注）与方案C（advisory 无门禁力，违背种子稿「对账 gate」意图）。

## D-core-engine-004@v1 : 方案A——facts.json 审计底稿 + gate 重跑对比正文预填段（防篡改不依赖底稿）
状态：implemented
变更：2026-09-07-ir-stage-p3b
原编号：D-002@v1
锚点：未记录
最近确认：6d72aca
理由：用户预授权自主抉择方案A（2026-09-07「做完 p3a 就继续 p3b」轮）：①verify-facts.json=CLI 全权写的审计底稿（探针命令行+首跑关键指标+时间戳，供事后复跑，agent 勿手改）；②gate 一致性检查=重跑 runVerifyProbes 对比 verify-result.md 正文预填段——对比基准是正文而非 facts.json（删底稿绕不过防篡改）；③分级：探针1命中数/探针6删除清单不符或预填段缺失=ERROR（确定性高），探针3/5 指标不符=WARNING（测试文件列表/端点 parity 环境敏感）。拒绝B（全 ERROR 环境变化假红）与C（无门禁力，违背「防声称测过」意图）。

## D-docs-consistency-003@v1 : 载体=decisions.md 模块域字段增强，不新建 design.facts 文件
状态：implemented
变更：2026-09-07-ir-stage-p3c
原编号：D-001@v1
锚点：未记录
最近确认：6c3509b
理由：种子稿原案 design.facts.yaml 不建——decisions.md 条目已含 type/question/answer/模块域/evidence（九字段+可选四字段），语义即「设计决定+影响模块+理由」；设计事实层=decisions.md 模块域字段从可选提升为推荐并加机器核验。判断层 design.md 散文不动。分析修正采纳：md 列表而非 YAML（agent 不易写坏，直进 docs-check 核验链）。

## D-docs-consistency-004@v1 : 核验 gate=validateDecisionModuleRefs，ERROR 仅对不存在的模块 id
状态：implemented
变更：2026-09-07-ir-stage-p3c
原编号：D-002@v1
锚点：未记录
最近确认：6c3509b
理由：用户预授权自主抉择：brainstorm「生成规范文件」步 --done gate 新增检查——decisions.md 各当前版本 D 条目模块域逐 id 核验：存在于 _module-map.yaml modules 键 或显式 NEW:<名> 前缀（规划中的新模块）→ 通过；不存在且无前缀=ERROR（模块幻觉）。design.md 文件清单×module-map paths 推导的实际模块集 vs 声明域并集差异=WARNING（声明面 vs 实改面提示）；模块域全缺失=WARNING 汇总（存量兼容不阻断）。

## D-cli-entry-002@v1 : 方案A 三件套——核验 gate + design-init 骨架 + _facts 注入
状态：implemented
变更：2026-09-07-ir-stage-p3c
原编号：D-003@v1
锚点：未记录
最近确认：6c3509b
理由：方案A：①validateDecisionModuleRefs（纯函数+brainstorm 末步 gate 接线，D-002 语义）②design-init CLI 命令（design.md 十三章节骨架：决策追踪表从 decisions.md 当前版本 D 条目预填、文件变更清单表骨架；Step 6 prompt 卸责为填骨架、不强制——存量手写路径保留）③brainstorm Step2 注入 docs/<project>/scan/_facts.md（存在时全文注入，红线同 scan：禁止重新 grep 底稿覆盖的机械事实）。拒绝方案B（新 YAML 载体：agent 手写前科、与 decisions.md 双写漂移）。

## D-cli-entry-003@v1 : P3d 缩范围=delta 聚合器 + advisory 联动，端点 before 基线明确不做
状态：implemented
变更：2026-09-07-ir-stage-p3d
原编号：D-001@v1
锚点：未记录
最近确认：f4db7c9
理由：核心缩为两件：①delta 聚合器——sillyspec delta --change <名> CLI 从前三期已就位的机器产物（P3a reconcile-result.json 的 touched/matched 三类差集、module-map 归属、P3b verify-facts.json 探针摘要、decisions.md 提炼清单）聚合生成 delta.md 落变更目录（archify Delta 的 Before/Delta/After 对应物，md 非 yaml 与全系列一致）；②advisory 联动——delta.md 尾部生成「下次 scan facts 建议刷新模块」段（受影响模块清单）。端点 before/after 基线明确不做（contract-matrix 只有事后快照，before 机制独立立项）；增量 scan 引擎不做（scan facts 全量幂等，增量属 scan 域）；knowledge 自动沉淀已有 decision-distill（不重复）。

## D-cli-entry-001@v1 : 基线=execute 启动时幂等快照（首次落盘不覆盖），增删=归档时 delta 第五源
状态：implemented
变更：2026-09-07-endpoint-baseline
原编号：D-001@v1
锚点：未记录
最近确认：99d255c
理由：用户指令立项（P3d 多次提示）。采集：sillyspec endpoints baseline --change <名>（幂等——已存在不覆盖，首次跑=变更前状态基线）落 .runtime/endpoint-baselines/<change>.json（endpoints[] method/path/source + baseCommit + generatedAt）；execute Step 3（worktree 确认步）prompt 指引 agent 跑一次（对齐 verify-probes --init 先例）。消费：归档时 archive-delta 增第五源——endpoint-extractor 现算当前端点集 × 基线 → diffEndpointSets 纯函数（added/removed）→ delta.md「端点增删」节（替代 P3d 的「独立立项提示」条件行）。provider 产物 endpoints.json 不动（contract-matrix 零改动）。

## D-runtime-005@v1 : 计划侧不做行数（含估算值），只做文件级三态
状态：implemented
变更：2026-09-10-change-scope-audit
原编号：D-001@v1
锚点：未记录
最近确认：3f22d6b
理由：用户初始提议「计划侧行数没有的话给个大概也行」；讨论后收敛不做——design.md 清单是文件级声明无行数语义，LLM 估行数无法追责（估 50 实 300 分不清是计划错还是估算错），与本仓「每条数据要么机械真实要么明确是人的判断」门禁哲学冲突。规模感如需后续用 T-shirt 尺寸（明确是判断的粗粒度），不在本变更。

## D-runtime-006@v1 : 实际侧行数一律 git 真值（numstat 优先）
状态：implemented
变更：2026-09-10-change-scope-audit
原编号：D-002@v1
锚点：未记录
最近确认：3f22d6b
理由：用户明确「实际改动的文件（+ - 行数，这个要真实的）」。tracked 改动用 `git diff --numstat`（与文件清单同基点，天然自洽）；untracked 新文件 numstat 不可得 → wc -l 记全 + 行；binary（numstat 为 `-`）显 BIN。

## D-cli-entry-005@v1 : 架构 = 纯函数单一真相 + 独立命令随时查 + 阶段点薄注入
状态：implemented
变更：2026-09-10-change-scope-audit
原编号：D-003@v1
锚点：未记录
最近确认：3f22d6b
理由：用户提议「独立一个参数或者命令去展示，可以随时查看」。三层：computeChangeScopeAudit 纯函数（单一真相）；sillyspec scope-audit 命令（人类可读 + --json）；execute --done / verify --done / archive --confirm 三处薄注入调同一函数。对齐 verify-probes / module-impact 已验证的「纯函数 + 命令 + 阶段集成」三层模式。

## D-change-management-001@v1 : quick 流程纳入——复用 auditQuickCompletion 窗口归属，归属状态表而非三态
状态：implemented
变更：2026-09-10-change-scope-audit
原编号：D-004@v1
锚点：未记录
最近确认：3f22d6b
理由：用户问「quick 的范围是否也能统计到呢」，评估后纳入。quick 无事前计划（--files 是事后声明），不做三态做归属状态表：已声明（--files）/ 软归属（同模块测试）/ ⚠️ 未声明 / 他者声明（排除面）。窗口归属复用 auditQuickCompletion（baseline 快照/他者退栈/软归属已存在）；随时查看依赖 guard.json 持久化 + locateQuickSessionGuard。quick 提交后窗口已 commit，降级读 QUICKLOG 条目文件行（记录态非实时）。

## D-runtime-007@v1 : ⚠️ 计划外/计划未动/未声明均为 advisory，不阻断
状态：implemented
变更：2026-09-10-change-scope-audit
原编号：D-006@v1
锚点：未记录
最近确认：3f22d6b
理由：不阻断。多 agent 并行是本仓常态（AGENTS.md 核心前提），计划外文件可能是他者演进或 plan 后 design 漏更新（常态），硬拦会把正常流逼进 rescue 手动路径（diff 规模两档制先例同教训）。⚠️ 项给出明确出口：execute 时点补 design.md 声明或 --output 注明原因。

## D-runtime-008@v1 摩擦触发经验沉淀的触发器形态：CLI 结构化计数
状态：implemented
变更：2026-09-11-friction-signal-hint
原编号：D-001@v1
锚点：未记录
最近确认：2a46c07
理由：**CLI 状态机埋点计数 + 收尾 advisory 提示**（方案 B）。埋点选摩擦事件流经 CLI 自身状态机的三个高信噪比位置：gate 失败回滚（rollbackCompletionAndReturn）、verify test/lint 实测失败、审查 verdict=fail；计数非零时在 quick/verify --done 收尾输出一行提示，建议按 现象/根因/护栏/证据 补 postmortem（与 verify.js/doctor.js 已有 advisory 同一落点链路，不新建命令）。

## D-runtime-009@v1 摩擦计数文件落点：.runtime 本机运行时区，禁止 changes/ 目录
状态：implemented
变更：2026-09-11-friction-signal-hint
原编号：D-002@v1
锚点：未记录
最近确认：2a46c07
理由：**落 .sillyspec/.runtime/friction-tally-<changeName>.json**；quick 会话落 .runtime/quick-sessions/<sessionId>/friction-tally.json；平台模式跟随 specBase 解析与 lint tally 同落点。**禁止落 changes/<change>/**。

## D-runtime-002@v1 提示克制语义：全零静默、每收尾最多一行、提示后清零、可关默认开
状态：implemented
变更：2026-09-11-friction-signal-hint
原编号：D-003@v1
锚点：未记录
最近确认：2a46c07
理由：照抄 teamai 的克制约束并适配：① 任何类型计数全零 → 收尾零输出（顺利会话零打扰）；② 每次收尾最多输出一行；③ 提示输出后计数清零（「每会话最多提示一次」的等价实现——同一段摩擦只提示一次）；④ 措辞保持「若其中有值得沉淀的坑」条件式（防 agent 为消除提示而制造记录）；⑤ local.yaml 新键 friction_hint.enabled，默认 true，可一键关。

## D-runtime-010@v1 隐私红线：只落结构化信号，不落内容
状态：implemented
变更：2026-09-11-friction-signal-hint
原编号：D-005@v1
锚点：未记录
最近确认：2a46c07
理由：**只允许计数/类型/时间戳（+gate 来源标签、failure reason 摘要等结构化短字段）**；禁止落地提示词、对话原文、任务语义摘要。sillyspec 的信号从头到尾不接触对话内容，比 teamai（需对任务摘要脱敏）更干净。

## D-runtime-011@v1 Design Grill 修正包（independent 审查 3×P1 + 4×P2）
状态：implemented
变更：2026-09-11-friction-signal-hint
原编号：D-006@v1
锚点：未记录
最近确认：2a46c07
理由：全部采纳修入 design.md——① CC-03（P1）verify 收尾 consume 补第二落点 complete.js continueStep ~1475（wait 解除完成路径，G-2 注释已记录该双路径陷阱）；② CC-04（P1）friction-tally.js 内部推导 specBase（platformOpts.specRoot || specDriftAnchor || cwd/.sillyspec，与 complete.js:125 同序），gates.js 尾参只带 type/detail；③ CC-05（P1）file-lifecycle.md 真实路径为仓根 docs/sillyspec/（.sillyspec/docs/ 下只有 modules/+scan/）；④ CC-02 调用点核正 16→13；⑤ CC-10 verify_run_failed 计入 advisory lint 失败（记录条件与 throw 条件解耦）；⑥ CC-11 标签图补 verify-lint@697；⑦ CC-12 归档时 pruneArchivedChangeRuntime 清 friction-tally，放弃变更残留接受（R-06）。

## D-core-engine-005@v1 跨变更语义护栏的强制级别：advisory 注入系，不做硬阻断
状态：implemented
变更：2026-09-11-cross-change-decision-guard
原编号：D-001@v1
锚点：未记录
文件：src/semantic-guard.js, src/run/prompt.js, src/run/quick-audit.js
最近确认：358af35
理由：**方案 A——三层 advisory**：①决策条目增机械可解析「文件：」字段（存量条目用锚点路径提取兼容，零迁移）②quick 进场按候选文件（--files+脏文件）反查知识库 implemented/rejected 决策 + git log 近 7 天他者变更交付归因，命中注入 advisory、零命中静默 ③quick --done 对「他者交付的测试文件断言行被改」输出 WARNING 级点名（具体断言+交付变更+决策指针），建议理由写进 quicklog --solution。全部非阻断，单开关 semantic_guard.enabled 默认开。

## D-core-engine-009@v1 quick 出口分级门禁（L0/L1/L2 机械画像），不新增第三条车道
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-002@v1
锚点：未记录
最近确认：e84bc89
理由：不新增 mid 车道（自选车道会被激励扭曲绕过：95% 超限 quick 本就是 agent 自选、独立完成绕过 full 仪式；新车道=新状态机+新 prompt 面，违背纯减法原则）。改为 quick --done 出口按 CLI 侧机械信号自动升级：L0=现状 test/lint 实测门；L1（跨≥2 模块 或 ≥4 文件）=+每文件注记非空+测试增量检查；L2（跨≥4 模块 或 风险特征命中）=+模块文档认领或显式 --no-docs 豁免留痕+运行时证据要求。判定输入用 CLI 自算 changedFiles×module-map，不用 --files 自声明（37.1% 超限条目存在未声明脏文件）。

## D-runtime-012@v1 未声明脏文件触发归属确认，不挂文档对账
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-005@v1
锚点：未记录
最近确认：e84bc89
理由：未声明脏文件是归属问题（可能是并行会话改动或漏申报，审计行自述两种可能），不是文档同步问题——挂文档对账会罚错人。触发归属确认（要求声明/剔除归属），与 L2 文档认领门分离。

## D-runtime-003@v1 归档收口——worktree 有未 apply 交付物时归档硬拦
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-002@v1
锚点：未记录
最近确认：ee966ed
理由：§65 护栏②：archive step3（确认归档）前检查 worktree 未 apply 交付面（复用 applyWorktree checkOnly）——非空即阻断归档并给两条出路：先跑 worktree apply 或 --skip-apply 显式跳过留痕（明确知道自己要手动处理）。归档与 apply 不自动串联（自动 apply 在有脏重叠时行为复杂，人确认更稳）。

## D-runtime-004@v1 归因源切换——worktree 模式 changedFiles 取 worktree 分支 diff
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-004@v1
锚点：未记录
最近确认：ee966ed
理由：§65 护栏④：worktree 隔离模式的变更，其 review 草稿/changedFiles 归因一律取 worktree 分支 diff（git diff base..HEAD + worktree porcelain，现 verify 对账已用同口径）为唯一事实源；主仓脏窗口仅用于 in-place-fallback 模式。存量草稿归属逻辑（autoDraftAttribution）按模式分流。

## D-core-engine-015@v1 勾选守卫 diff 集对齐 D-004@v1（库内）worktree 分支 diff+porcelain 口径，抽公共 helper
状态：implemented
变更：2026-09-15-worktree-dual-truth-gates
原编号：D-004@v1
锚点：src/run/complete.js:prefetchDiffFileSet
最近确认：42cef77
理由：不降级。根因是 `prefetchDiffFileSet` 的 diffFileSet 只算 `git diff base..head`（worktree 已提交），而草稿归属（generateTaskReviewDrafts）并入了 porcelain 未提交 + merge-base committed 补齐——子代理默认不 commit 时 diffFileSet 恒空/缺文件，勾选守卫全部跳过。修法：把「worktree 改动文件集（porcelain ∪ committed merge-base 补齐）」抽成公共 helper，complete.js 勾选守卫与 task-review.js 草稿归因共用（两处既有「口径须同步改」注记正好收口）。同文件多 task 归属：`attributeSuspectTasks` 首中即止改全量多归属（map 值 string[]），③类报告渲染完整作者列表。
故障面：helper 对 meta 缺失/in-place 返回 [] → 守卫退回 base..head 现状（fail-open 不放大勾选面）；多归属渲染膨胀 → 截断展示
退役判据：review/勾选改为 per-task 锡点锚定（base/head 写进 task 卡）全量落地时

## D-core-engine-017@v1 完成门「声明追赶重定价」——无摩擦可降、摩擦地板不退（「只升不降」契约修订）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-003@v1
锚点：未记录
最近确认：7438d34
理由：escalateCeremonyTierAtGate 在档位文件在场时先用当前 design/plan 重跑 computeInitialCeremonyTierDoc，再跑摩擦升档。**transitions 为空且 ledger 摩擦未超阈：开跑价整档换成重算结果，可升可降**，reasons 留「声明追赶重定价」；**已有摩擦迁移：地板不退**，重算只更新 blast/span 分量，最终档=max(重算档, 摩擦地板)。懒 agent 靠删关键词把真 S3 写成 S0 仍由收口双跑按实际 diff 硬拦（verify-postcheck 事实面 detectChangeRisk 无声明通道）。
故障面：重定价抖动（design 反复改声明 → 档位反复横跳）——每次迁移留 transitions 审计痕，评审可见；摩擦地板保证已付仪式价不白付。
退役判据：若声明通道前移到定价时刻强制存在（如 brainstorm 门要求 frontmatter 先行），追赶重定价需求自然消失。

## D-runtime-013@v1 readDesignOwnFiles 认「## 文件变更清单」标题（解析器/模板漂移修复）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-004@v1
锚点：未记录
最近确认：7438d34
理由：同时认 `## 6.` 数字标题与 `## 文件变更清单`（含带括注形态「## 文件变更清单（…）」）；阈值 SPAN_FILES_THRESHOLD=8 不动；旧数字标题行为不变。
故障面：标题形态再演进（如双语/别名）会再漂——接受双形态白名单，不做模糊匹配（宁窄勿宽，误解析面小于漏解析面）。
退役判据：design 迁结构化产物（yaml/json 清单）后文本标题解析整体退役。

## D-core-engine-016@v2 重定范围——四件事编队（supersedes D-001@v1 五刀编队）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-001@v2
锚点：未记录
最近确认：7438d34
理由：范围收成四件事（用户裁定原文「范围收成四件事：路径声明的 blast、追赶重定价、span 标题、高报记账」）：①blast 轴项目化（D-008）②追赶重定价（D-003 保留）③span 标题（D-004 保留）④高报记账（D-005 保留）。刀 1/5 作废（D-002/D-006 superseded）；变更名保留不改（内容重定，目录 churn 无收益）。
故障面：范围仍跨三模块+scan 文档——rebuild 保留手工字段（D-008）与九消费点切换是两大执行风险，分别以回归测试与逐点处置表对冲。
退役判据：若路径声明面实证维护成本过高（声明漂移没人管），重审是否引入 scan 自动推导建议（仍需人工确认落 map）。

## D-core-engine-021@v1 范围与硬约束——六模式表迁项目声明，价目表/blast 段零改动
状态：implemented
变更：2026-09-19-span-risk-pattern-migration
原编号：D-001@v1
锚点：未记录
最近确认：c796534
理由：迁移=六模式表自硬编码改项目声明（形态在方案步定），两消费面（①ceremony-tier.js:218 span 轴命中→至少 S2；②quick-gate-profile.js:148 computeGateProfile 默认 riskTable 命中→L2+runtimeEvidence advisory）按方案期决策切换。硬约束（用户原话逐条）：**价目表不动**（三轴 max 公式、阈值 8/2、force_tier 只升不降）；**blast 声明面（blast 段）不动**——只迁 span 的路径模式；quick 画像消费面与定价消费面口径**可以分开迁也可以一起**（design 定）；risk_level 先行纪律（design frontmatter 首次定价前声明）。
故障面：迁移中匹配语义漂移（口径变化伪装成迁移）——以「同 token 集 ⇒ 逐字节同命中」等价性钉对冲（方案步定）。
退役判据：若 span 轴整体改结构化输入（非路径模式），本机制随轴退役。

## D-core-engine-022@v1 方案 A——map 顶层 span_risk 段（token 扁平列表）+ 空缺省 + 双消费面同刀 + 硬退役
状态：implemented
变更：2026-09-19-span-risk-pattern-migration
原编号：D-003@v1
锚点：未记录
最近确认：c796534
理由：选 A（用户简报显式委托方案期定夺——原话「形态 brainstorm 定」「缺省行为、本仓自举表、两消费面切换、向后兼容（无声明项目）都在方案期落决策」；本条 agent 按委托选定，可 --reopen 否决）。理由：①与 blast 管道同构（D-008 先例：map 主声明进 git 可评审、modules rebuild --force 未知顶层段通用回插已覆盖 span_risk、装载容错立场「坏段跳过不拦截」现成）；②B 被等价问题显式否决过——local.yaml gitignore 每机一份当共享价目表（D-008 evidence 原文「local.yaml 当共享价目表」被否）；③C 与 blast「未配置禁止回退」（D-008）正面冲突且让全宇宙表活在缺省路径，违反知识库 conventions「判级/定价/门禁输入必须项目声明，禁全宇宙词表」口径真相源条目。覆盖决策：符合 D-001（价目表公式零改动）、不违 D-002（不触碰 blast 段）。
故障面：①无声明项目静默失去六域网（auth/billing 路径不再触发 span S2 / quick L2）——以 known-issues/文档登记 + 本仓自举表示范对冲，blast 迁移同款取舍；②token 写错（拼错/过宽）静默失配——token 为纯字面量可评审，装载数量进 reasons 审计。
退役判据：若 span 轴改结构化输入或 pattern 声明并入 blast 段 schema 升版，本段形态随之退役。

## D-runtime-014@v1 burst 缺省 OFF，本仓 local.yaml 自举开启
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-001@v1
锚点：未记录
最近确认：9f9450d0
理由：不翻。缺省 OFF（未配置即单步模式，既有行为零变化）；本仓 `.sillyspec/local.yaml` 手动加 `stage: burst: true` 自举 dogfood；env `SILLYSPEC_STAGE_BURST=1` 强制开 / `=0` 强制关（逃生阀）。全量默认翻转（测试面迁移）验收后另立变更。
故障面：用户误配 `burst: false` 之外的非法值按 false 处理（宽容缺省，不报错）。
退役判据：全量翻转变更落地后本配置读取保留（env 阀仍有效），local.yaml 自举行可删。

## D-runtime-015@v1 --step 意图断言仅 burst 首轮生效
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-005@v1
锚点：未记录
最近确认：9f9450d0
理由：断言只在第一轮透传（防读旧进度的并发错位，首轮 mismatch 照常 exit）；第二轮起从 options 剥离 stepAssert。burst 本身就是「一次收口全部剩余步」的显式声明，后续轮次无需重复断言。
故障面：无新增（首轮语义与单步完全一致）。
退役判据：无。

## D-runtime-016@v1 burst 作用域 = brainstorm/plan/execute 三主阶段
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-006@v1
锚点：未记录
最近确认：9f9450d0
理由：否。渲染与完成两侧的 burst 分支均以 `stageName ∈ {brainstorm, plan, execute}` 为门。排除理由：① verify/archive 任务书明确不动（--init --draft 与就绪度已压到 1-2 次调用）；② quick 末步四字段硬契约（validateQuickResult）与 P0-2 事实合成不兼容（src/run/complete.js:222-224 已把 quick 列为合成豁免），burst 每轮传 null 会在 quick 末步炸校验；③ scan/doctor/explore 辅助阶段不在本轮验收面。
故障面：无（白名单门控，未列阶段走原路径）。
退役判据：后续若要把 burst 推广到 verify/archive，改白名单即可（quick 永远除外）。

## D-runtime-017@v1 readStageBurst 走 readLocalYamlRaw + js-yaml 读 stage.burst
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-007@v1
锚点：未记录
最近确认：9f9450d0
理由：放 src/run/shared.js export `readStageBurst(cwd)`：复用既有 `readLocalYamlRaw(cwd)`（src/run/shared.js:2128）+ js-yaml 动态 import 读 `doc?.stage?.burst === true`——与 resolveLivingDocs 读 `docs-check.living-docs` 同款范式（src/run/shared.js:1647），绕开 parseSimpleYaml 缩进坑（known-issues 实证）。env 覆写：`SILLYSPEC_STAGE_BURST=0` → false / `=1` → true，优先于配置；坏 YAML/读失败 → false。锚定 cwd 而非 specBase：burst 是仓库本地开发偏好（与 resolveLivingDocs 同锚定），不随平台/worktree specRoot 漂移。
故障面：js-yaml 动态 import 失败 → false（fail-safe 回缺省）。
退役判据：无。

## D-runtime-018@v1 burst 渲染侧 noAI 自动完成抽取 stage.js 分发为共用助手
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-008@v1
锚点：未记录
最近确认：9f9450d0
理由：不可接受，改为抽取。把 src/run/stage.js:592-629 的 _cliAction if-链抽为 stage.js 内局部助手 `executeNoAiCliAction({ cliAction, stageName, stepName, cwd, specBase, changeName, platformOpts, progress, pm, scanProfile })`，常规单步路径（stage.js noAI 分支）与 burst 渲染循环共同调用——单一事实源防三分叉。complete.js:437-472 的平行副本**不动**（"不改 completeStep 本体"承诺；该副本本就以"与 stage.js 对齐"注释维持平行维护，本轮不扩面）。
故障面：新增 _cliAction 只登记 stage.js 助手会在 complete.js 副本报"未知 _cliAction"——既有平行维护约束，非本轮新增。
退役判据：无。

## D-runtime-019@v1 agent 整体 --output 横幅打印，不落步记录
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-009@v1
锚点：未记录
最近确认：9f9450d0
理由：completeStepBurst 开打一行横幅（`📦 burst 收口摘要：<outputText>` 或省略时跳过），循环每轮 outputText 传 null 由 P0-2 事实合成（src/run/complete.js:224-227）逐步生成。不把整体摘要挂到末步 output——语义错归属（末步会记录与自身无关的整体叙述，污染步骤审计面）。
故障面：无持久化的整体语义摘要——语义说明进 decisions.md/proposal.md（本就有），步骤 output 面保持纯事实。
退役判据：无。

## D-cli-entry-009@v1 方案选择 = A（burst 交互折叠）
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-011@v1
锚点：未记录
最近确认：9f9450d0
理由：用户选 A（任务书冻结版）：渲染侧剩余步逐个调既有 outputStep + completeStepBurst 循环调 completeStep(printNext:false)，completeStep 本体零 diff；缺省 OFF 本仓自举。用户同时授权全程免询问（后续 requiresWait 决策点按任务书冻结口径自决并如实记录）。
故障面：无（方案选择记录）。
退役判据：无。

## D-runtime-020@v2 burst 渲染输出一致判据改「首访渲染形」
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-002@v2
锚点：未记录
最近确认：9f9450d0
理由：不可达（Grill P2 附注）：requiresWait 步被 --answer 恢复后，单步模式重渲染时 collectStageWaitHistory 已带 waitAnswer 记录而 burst 首渲染时为空——文本面结构性不同。判据改为「首访渲染形一致」：前置 waitAnswer 状态相同的前提下，burst 逐个 outputStep 的输出与单步模式调用该步时一致。核心架构面（复用 outputStep、渲染器零改动）v1 不变。
supersedes：D-002@v1
故障面：无（判据口径修正）。
退役判据：无。

## D-runtime-021@v2 completeStepBurst 补尾随 stale 拉回 + auto 路径跳过预合成
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-003@v2
锚点：src/run/complete.js:165
最近确认：9f9450d0
理由：Grill P1-1：runStage 只拉回 currentIdx（首个非 completed/skipped）的 stale/blocked（src/run/stage.js:264-269），completeStep 谓词不含 stale（src/run/complete.js:165）——尾随 stale 步会被 burst 渲染打印说明书但 done 循环永不完成，退化为单步阶梯，破等价性目标。修正：completeStepBurst 每轮调 completeStep 前对首个非 completed/skipped 步做同语义 stale→pending 拉回（burst 新代码内，不触 completeStep 本体）。附带：auto 路径 burst 分支跳过 command.js:2064-2070 的 --output 预合成（防横幅重复）。v1 核心面（循环+printNext:false+completeStep 零 diff+50 轮上限+幂等断点）不变。
supersedes：D-003@v1
故障面：拉回写库失败 → 该轮 completeStep 落到其后的 pending 步（不卡死，重跑续）；与单步模式同故障语义。
退役判据：无。

## D-runtime-022@v2 --answer 消费检测改轮前后 waitAnswer 快照比对
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-004@v2
锚点：未记录
最近确认：9f9450d0
理由：会（Grill P2 附注）：--done --answer 落在已 waiting 步时 resolveWaitingStepWithAnswer 重定向 currentIdx（src/run/complete.js:190-193），实际完成的步 ≠ 轮前首个 pending 索引，固定索引检测漏判 → answer 未剥离 → 错配风险回归。修正：轮前快照全部步 waitAnswer、轮后比对，任一步 waitAnswer 新变为 === doneAnswer 即视为已消费并剥离。v1 核心面（单次消费语义、防双 requiresWait 错配）不变。
supersedes：D-004@v1
故障面：同 v1（文本巧合提前剥离，fail-safe 方向）。
退役判据：无。

## D-runtime-023@v1 STAGE_BURST_STAGES 白名单常量单一事实源落 shared.js（执行期裁决）
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-012@v1
锚点：src/run/shared.js
最近确认：9f9450d0
理由：放 src/run/shared.js export（readStageBurst 旁）：渲染门（stage.js renderStageBurst）与完成门（command.js 两处 --done 分发）共用同一常量，防两处字面量漂移。执行期越界披露：该裁决使 task-03 提交含 stage.js import 行切换与 shared.js 常量 export（两文件原属 task-01/02 的 allowed_paths）——非破坏性、可逆、不推翻任何 D，属主代理直写模式歧义裁决条款范围。
故障面：无（常量单一源）。
退役判据：无。

## D-unmapped-293@v1 方案架构——单变更四 Wave（brainstorm step4 裁决存档）
状态：implemented
变更：2026-10-09-verify-reuse-friction
原编号：D-001@v1
锚点：未记录
最近确认：84407be4
理由：单变更 2026-10-09-verify-reuse-friction 分四 Wave（W1 快照口径死循环+可见性 / W2 指纹树键化+观测 / W3 便宜门前移 / W4 跨仓 per-repo）。evidence：multi-agent-platform 2026-10-09 tombstone 取证（.runtime 质量扫描记录 usedSnapshot=false + 13 份 test-result + sqlite 会话命令时间线交叉归因，四机制实证独立可并行修）。放弃方案：A 五变更拆分（流程开销×5，gates.js/verify-quality-scan.js 共触文件串行依赖强）；C 只修两大头（与用户拍板的全清单不符）。

## D-unmapped-294@v1 复用指纹的代码面分量=代码树内容键（git ls-tree 过滤哈希），非 HEAD、非最近触码提交
状态：implemented
变更：2026-10-09-verify-reuse-friction
原编号：D-002@v1
锚点：未记录
最近确认：84407be4
理由：HEAD 换 `git ls-tree -r HEAD` 按既有非代码路径口径过滤后的内容哈希；整树 oid 相同走快路径沿用上次键。纯文档提交不击穿、代码提交必击穿；git 原生对象哈希天然内容寻址，无语言/框架枚举（红线合规）。evidence：本案 13:35-14:10 五笔提交（多为纯文档）每笔击穿两类缓存实证；13:31-13:33 纯文档未提交态秒过对照。放弃方案：最近触码提交（git log 对 revert/merge/cherry-pick 语义不可靠）；mtime（非 git 事实、跨平台不可靠）；整树 oid 直接作键（文档提交也变树 oid，治不了本病——只能当快路径缓存用）。

## D-unmapped-295@v1 快照口径复用闸比对「实际口径」——先建快照后判复用
状态：implemented
变更：2026-10-09-verify-reuse-friction
原编号：D-003@v1
锚点：未记录
最近确认：84407be4
理由：executeVerifyQualityScan 把 shouldReuseLastPassedScan 移到快照创建之后，plannedSnapshot 参数改 actualScope=Boolean(snap)。连续失败（false==false）收敛命中；口径真实切换仍失配。evidence：本案记录 usedSnapshot=false × planned=true 恒失配 → 4 轮 × 3.5min 纯浪费实证。放弃方案：快照可行性探测预判（探测与真建两套口径会再分叉）；删掉口径守卫（主仓/快照口径混用会吞真实代码差异——防作弊语义不能丢）。

## D-unmapped-296@v1 门序前移的安全边界——只移纯事实门，实测依赖门不动
状态：implemented
变更：2026-10-09-verify-reuse-friction
原编号：D-004@v1
锚点：未记录
最近确认：84407be4
理由：仅 required-evidence 与 target_files 对账两门（纯 git/文档事实）前移到实测门前并入 R16 聚合；PASS 封顶/parity/超时降档等消费实测结果的门不动。evidence：本案 13:33 与 14:00-14:10 每轮先付 3.5 分钟实测再被对账门拦实证；两门调用链已核对无实测数据依赖。风险护栏：执行期调用链复核，发现隐藏依赖即回退该门原位记录在案。

## D-runtime-024@v1 2026-11-09-terminal-sync-background——复用既有 detached 后台通道（bg-sync）承载终态推送，前台只落 marker 不等待。
状态：implemented
变更：2026-11-09-terminal-sync-background
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-09-terminal-sync-background/design.md
文件：src/doctor-diagnostics.js, src/final-sync.js, src/flow.js, src/run/bg-sync.js, src/run/complete-handlers.js, src/run/shared.js, test/archive-landing-epilogue.test.mjs, test/final-sync-marker.test.mjs, test/terminal-sync-strict.test.mjs
最近确认：b25433622f64beed7d0cd99ffa7e485beab6375b
理由：复用既有 detached 后台通道（bg-sync）承载终态推送，前台只落 marker 不等待。三件套： 1. **新模块 `src/final-sync.js`**：终态 marker 的读写与两段消费逻辑。marker 落 `runtimeTempPath(runtimeRoot, 'final-sync/<change>.json')`（temp 分层，可随时删），内容 `{change, status:'pending'|'ok'|'failed', ts, detail}`。导出 `writeFinalSyncMarker` / `readFinalSyncMarkers` / `finalizePendingFinalSyncMarkers`（bg 子进程侧：对 pending 逐个调 `sync()` 按 `treeOk` 写 ok/failed）/ `consumeFinalSyncMarkers`（命令侧：ok 静默删；failed 打 🚨+自救命令后删；pending 超 `FINAL_SYNC_PENDING_TTL_MS=10min` 做一次验证性 sync，成功删、失败报后删——解析失败/IO 异常一律跳过不阻断主命令）。 2. **`src/run/shared.js` 终态强校验分支改造**：`triggerSyncTerminalStrictImpl` 终态路径先判 `SILLYSPEC_SYNC_BG==='0'` 或后台不可用 → 走原内联路径（原代码原样保留，含 raceWithAbort/🚨/exitCode=1）；否则写 pending marker → 显式调 `bg.spawnBackgroundSync`（经 `opts.bgImpl` 注入缝，对齐 syncImpl 惯例）→ `spawned`/`coalesced` 返回 `{confirmed:false, delegated:'background'}`（不设 exitCode），其余结果/抛异常 → 降级内联旧路径。 3. **`src/run/bg-sync.js` 子进程收敛**：`runBgSyncFromEnv` 主轮结束后（终态补推段旁）调 `finalizePendingFinalSyncMarkers`——主轮 triggerSync 已把树推完，此处对 pending marker 的补推通常为增量 no-op、仅取 `treeOk` 结果收敛 marker。 不卡前台的关键：内联等待（45s 预算 race）只保留在逃生阀与降级路径；主路径前台只做本地文件写 + spawn，毫秒级。大 patch（MB 级，多会话并行仓常规态）传输在后台子进程完成（总预算 150s，2026-11-09 实证 5.8MB@1Mbps≈45-80s 可容纳）；超预算残留由 pending marker 的下条命令验证/重试闭环兜住。

## D-runtime-025@v1 2026-11-15-auxiliary-scan-no-stick——run <stage> 入口（src/run/command.js:1454）在无 --change 时经 `resolveChangeName` 兜底吸附仓内
状态：implemented
变更：2026-11-15-auxiliary-scan-no-stick
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-15-auxiliary-scan-no-stick/design.md
文件：src/run/command.js, test/auxiliary-scan-no-stick.test.mjs
最近确认：66a47c0e9a42f5accb891df92479e8ae5556cd61
理由：run <stage> 入口（src/run/command.js:1454）在无 --change 时经 `resolveChangeName` 兜底吸附仓内活跃变更，随后 :1456 混跑回退块把「在轻量跑道变更上跑 run <stage>」当升厚意图拦进 --upgrade-thick 同意门——scan（辅助阶段，definition.auxiliary: true，无变更归属）也被一并吸附：仓里任一活跃轻量变更在场即整仓跑不了 scan（2026-11-14 端到端实测在 multi-agent-platform 被拦+libuv 崩溃；且行为状态敏感——currentChange 指向谁取决于并行会话推进，不可预测）。 修复：command.js 在 effectiveChange 解析前判定 stage ∈ 无变更归属辅助子集（本变更界定为 scan 与 explore——quick/archive 虽在 AUXILIARY_STAGES 但有变更归属语义（quick 会话/archive 收口锚定变更），不豁免；status/doctor 已有 READONLY 分流不受影响），命中则 effectiveChange=null——不吸附、不注册变更、不触发混跑回退门，辅助阶段直接执行。

## D-runtime-026@v1 2026-11-23-worktree-fallback-consent——改 `worktree.js create()` 的 worktree add 失败分支（:882-893）：删「可能是沙箱权限限制」的静默降级，改 fail-
状态：implemented
变更：2026-11-23-worktree-fallback-consent
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-23-worktree-fallback-consent/design.md
文件：src/config-schema.js, src/hooks/worktree-guard.js, src/run/command.js, src/run/stage.js, src/worktree-policy.js, src/worktree.js, test/config-schema.test.mjs, test/worktree-fallback-consent.test.mjs, test/worktree-guard-execute-guard.test.mjs, test/worktree-policy.test.mjs
最近确认：a259eacec98420dede9f8509e59e167c6fa8bfd2
理由：改 `worktree.js create()` 的 worktree add 失败分支（:882-893）：删「可能是沙箱权限限制」的静默降级，改 fail-closed 抛错（原始 stderr + 三条处置指引）；显式同意（`opts.allowInPlace` 或 local.yaml `worktree.fallback: allow`）时才降级，且降级动作重排为「先 checkout 专用分支、成功后落 meta」。选择同意制而非彻底删除 in-place 通道：全历史唯一实锤事故（2026-07-15，长路径，已由 core.longpaths 缓解）证明通道危险，但部分受限环境（沙箱 CI）可能确需直写——同意制把「要不要冒这个险」交还用户，与跨仓 fail-closed（worktree-cross.js:122）+ 主仓分支冲突三选一菜单的既有治理风格一致。 三处配套：① worktree-guard `isInsideRegisteredWorktree` 对无 `explicit` 标记的遗留 in-place meta 停止整树授权（排雷存量：这类 meta 让主仓写入与 git commit 全放行，是事故的放大器）；② `readWorktreePolicy` 加读 `worktree.fallback` 键（flag > policy > fail-closed 缺省，同 adopt_branch 优先级铁律）；③ config-schema 文档化新键。测试策略：`git worktree add` 的确定性失败用「分支名以 .lock 结尾」制造（git 拒绝 .lock 后缀分支，validateChangeName 放行）——跨平台无沙箱技巧；checkout 幸福路径抽 `switchMainToWorktreeBranch` 导出直测（同 inferChangeFromWorktreeCwd 导出先例）。

## D-runtime-027@v1 2026-11-28-spec-sync-push-adaptive-timeout——生产实证（multi-agent-platform 2026-11-27，连续 13 轮文件树推送失败）：`src/spec-sync.js` 的 `PUSH_
状态：implemented
变更：2026-11-28-spec-sync-push-adaptive-timeout
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-spec-sync-push-adaptive-timeout/design.md
文件：src/run/bg-sync.js, src/spec-sync.js, test/sync-push-adaptive-timeout.test.mjs
最近确认：a45d7b267c4001356bbe7cec02ee549fb1c8be83
理由：生产实证（multi-agent-platform 2026-11-27，连续 13 轮文件树推送失败）：`src/spec-sync.js` 的 `PUSH_TIMEOUT_DEFAULT_MS = 30_000` 与 `CHUNK_BYTES_DEFAULT = 2MB` 互不关联——上行 512Kbps 时传完一块需 32s，结构性必超；每轮只能推进到第一个超时块，断点续传速度输给新写入速度，永不收敛。同日另一并行变更同症，属系统性缺陷。 改法（全部集中在 `src/spec-sync.js`，零新增文件）： 1. **超时按块算**：`resolvePushTimeoutMs(chunkBytes)` = env 优先，否则 `max(30s, 基线 15s + 块字节 / 32KBps)`。2MB 块 → 15s + 64s = 79s，覆盖劣化宽带。 2. **失败二分降级**：新增 `pushChunkWithFallback`——块推送捕获 TimeoutError / 网络类异常时，若块内 op 数 > 1 且降级深度 < 4，二分后递归重试；HTTP 非 2xx 不进降级（维持既有「失败即停」语义，防放大服务端错误）。任何链路慢到极致时，最坏退化为「单 op 小块逐个推」，总能完成。 3. **缺省块 2MB → 1MB**：单块失败成本减半，与降级互补。 4. **失败计数分键**：`bumpFailStreak` 调用键改为 `${label}:${类别}`（timeout/http/net），新增按前缀清除——避免超时把服务端业务错误淹在同一个 streak 里（13 次告警可能混了多种原因）。 5. **后台轮预算同步上调（D-001，执行期实证补入）**：块级自适应落地后真实推送仍在 45s 单轮预算处熔断（前 1/8 块落地即停），故 `src/run/bg-sync.js` 的 `BG_ROUND_FLOOR_MS` 45s→120s、`BG_TOTAL_BUDGET_MS` 150s→300s。inline 路径 8s 总熔断不动（历史决策治 `--done` 体感挂起，后台接续兜底）。 时序上不改动成功路径：小批量（单块）直发行为与现状逐字节一致；只有「块失败」这一异常路径新增了拆分重试。

## D-runtime-028@v1 2026-11-30-test-ledger-content-ttl——在 `computeCodeFingerprint` 的 `dirtyDigest` 中追加「脏内容摘要」：`git diff HEAD --binary`（覆
状态：implemented
变更：2026-11-30-test-ledger-content-ttl
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-test-ledger-content-ttl/design.md
文件：src/run/test-ledger.js, test/test-ledger-content-ttl.test.mjs
最近确认：6dde17eb30a3b167f9f1051283cae4cfc1e1df15
理由：在 `computeCodeFingerprint` 的 `dirtyDigest` 中追加「脏内容摘要」：`git diff HEAD --binary`（覆盖暂存+未暂存已跟踪变更）与 `ls-files --others --exclude-standard -z` 列出的每个未跟踪文件内容 sha256（单文件 >2MB 退化为 size+mtime 兜底；账本自污染路径继续排除）。最终 `dirtyDigest = sha256(porcelainLines + '##dirty-content##' + contentDigest)`——保留原路径归一性质，同时让同路径内容变化换键。任一 git 读取失败 → 内容摘要 null → 键不可得 → 不复用（fail-closed）。 `consultTestLedger` 增加 TTL：`LEDGER_TTL_MS`（默认 30 分钟，`SILLYSPEC_TEST_LEDGER_TTL_MS` 可覆盖）；`ranAt` 缺失/不可解析/超时 → 不复用并给出 `ledger-expired` 原因。`recordTestLedger` 无需改动（已写 `ranAt`）。

## D-runtime-029@v1 2026-11-30-prompt-substitute-literal——新增导出助手 `applyDynamicReplace(text, re, value)`：内部 `String(text).replace(re, () =>
状态：implemented
变更：2026-11-30-prompt-substitute-literal
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-prompt-substitute-literal/design.md
文件：src/run/prompt.js, test/prompt-substitute-literal.test.mjs
最近确认：460d59a3f3c3189c90586eae4d0c7bc622f38d0e
理由：新增导出助手 `applyDynamicReplace(text, re, value)`：内部 `String(text).replace(re, () => String(value))`——函数替换不解释替换模式，值按字面写入。`outputStep` 内的 `substitute` 改调该助手（保留 dynSegments 收集不变）。`applyRootPlaceholders` 的 5 处 `replaceAll(token, roots.x)` 改为 `replaceAll(token, () => String(roots.x))`（字符串替换同样解释 `$` 模式）。

## D-runtime-030@v1 2026-11-30-auto-done-stage-completed-guard——`run/command.js` 的 auto 分支在 `completeStep(Burst)` 之后新增导出判定 `shouldAutoAdvance(re
状态：implemented
变更：2026-11-30-auto-done-stage-completed-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-auto-done-stage-completed-guard/design.md
文件：src/run/command.js, test/auto-done-stage-completed-guard.test.mjs
最近确认：85d8f02b2e63d7d9e54149ce4960938640dd1677
理由：`run/command.js` 的 auto 分支在 `completeStep(Burst)` 之后新增导出判定 `shouldAutoAdvance(result)`：`Boolean(result) && result.stageCompleted !== false`。原实现只判 `!result`——`completeStep` 在 stale 阻断（`complete.js:764` 返回 `{stageCompleted:false, staleBlocked:true}`）与等待中（`hasWaiting`）等路径均返回对象而非空值，auto 随之打印“advanced”、把 `currentStage` 写成下一阶段，validators/阶段完成门整段跳过。判定抽函数便于直测三态。

## D-runtime-031@v1 2026-11-30-platform-pointer-atomic-write——`src/run/shared.js` 引入 `writeAtomicSync`（`../fs-atomic.js`），`writePlatformPointe
状态：implemented
变更：2026-11-30-platform-pointer-atomic-write
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-platform-pointer-atomic-write/design.md
文件：src/run/shared.js, test/platform-pointer-atomic-write.test.mjs
最近确认：46fce5f01bdace4d8902c026061b8b0d49d7d6c7
理由：`src/run/shared.js` 引入 `writeAtomicSync`（`../fs-atomic.js`），`writePlatformPointer` 的三处 `writeFileSync` 全部替换为 `writeAtomicSync`：读者（`checkPlatformManaged`、`resolvePlatformSpecDir`、progress 指针解析）任何时刻只会看到旧文件或完整新文件，不再读到半截 JSON 导致平台命令硬失败；失败仍走既有 try/catch 返回 false（不抛），已写文件保持完整。

## D-runtime-032@v1 2026-11-30-bgsync-lock-and-watcher-cache——bg-sync：新增导出 `acquireBgSyncLock(runtimeRoot, lockData, now)`——先 `writeFileSync(.
状态：implemented
变更：2026-11-30-bgsync-lock-and-watcher-cache
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-bgsync-lock-and-watcher-cache/design.md
文件：src/run/bg-sync.js, src/watcher.js, test/bgsync-lock-and-watcher-cache.test.mjs
最近确认：45fcc2e1e7ad13eacd58f7f4d090de734c493569
理由：bg-sync：新增导出 `acquireBgSyncLock(runtimeRoot, lockData, now)`——先 `writeFileSync(..., {flag:'wx'})` 原子抢锁；EEXIST 时读既有锁，`isBgSyncLockLive` 为活且 pid 非本进程 → `{acquired:false, existing}` 让位；死锁/过期 → `writeBgSyncLock` 接管。`isBgSyncLockLive` 改用 `heartbeatAt ?? startedAt` 作时效锚；子进程首轮前调用 acquire，每轮写锁携带 `heartbeatAt: Date.now()`。watcher：新增 `computeRefSig({cwd})`（.git 指针/HEAD/index/packed-refs/当前分支 ref 的 mtime+size 归一；读取失败→null 表示不可缓存）与 `computeRunsSig(runtimeRoot)`（verify-runs/**/test-result.json 的 mtime+size）；`buildSnapshot` 增加 `gateRunImpl` 注入面；轮询循环用指纹缓存 rev-parse/log/worktree-log 原始输出与 gateRun 解析，指纹变才重算。

## D-runtime-033@v1 2026-11-30-sync-tails-background——agent-log：新增 `enqueueAgentLogPush`（微任务发起，不 await），`recordAgentLogInvocation` 新增
状态：implemented
变更：2026-11-30-sync-tails-background
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-sync-tails-background/design.md
文件：src/agent-session-log.js, src/run/bg-sync.js, src/run/command.js, src/run/shared.js, test/sync-tails-background.test.mjs
最近确认：e6a52e5ea6065da1628c578ecb6483c46e69d84b
理由：agent-log：新增 `enqueueAgentLogPush`（微任务发起，不 await），`recordAgentLogInvocation` 新增 `background` 开关——CLI 命令入口（run/command.js）显式传 `background:true` 时本地留底落盘后改入队并返回 `pushed:null, reason:'background'`；库默认仍同步（既有测试面与其它调用方零回归）。`pushAgentLogToPlatform` 的失败 warn 改走 `syncConnectionWarn` 噪音闸。stepStart：`triggerStepStartSyncImpl` 先走 `spawnBackgroundSync({stepStart:true})`（spawned/coalesced 即返回；异常/not-connected 降级内联，保留 `opts.bgImpl/syncImpl` 注入缝）；父侧 dump `SILLYSPEC_BG_SYNC_STEP_START` env，子进程每轮 `triggerSync(..., {stepStart})`，`triggerSync` 内联分支把 stepStart 透传给 `sync()`。

## D-runtime-034@v1 2026-11-30-code-face-reverse——在 `run/code-face-key.js` 增加单源判据 `isCodeFaceFile(p) = 非 isNonCodePath(p)`；`runQui
状态：implemented
变更：2026-11-30-code-face-reverse
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-code-face-reverse/design.md
文件：src/run/code-face-key.js, src/run/quick-audit.js, src/verify-postcheck.js, test/code-face-reverse.test.mjs
最近确认：2e0ccc8e7f748a7010336382927881d7860f589b
理由：在 `run/code-face-key.js` 增加单源判据 `isCodeFaceFile(p) = 非 isNonCodePath(p)`；`runQuickTestLintGate` 的 codeFiles 过滤与 `runVerifyTestCheck` 的 changedSrc 过滤改用该判据，退役「扩展名白名单决定是否执行」的口径。CODE_PATH_SEGMENT_RE/CODE_EXTENSION_RE 常量保留——flow.js docs-auto 档另有「只认 src/test/代码扩展名」的纯文档面判定，不在本次范围。

## D-runtime-035@v1 2026-11-30-scan-codegraph-chunk——`affectedTests` 内新增 `chunkFileArgs`（按 `len+1` 字符预算 6000 切块，单文件超预算也独占一块）；逐块 `runC
状态：implemented
变更：2026-11-30-scan-codegraph-chunk
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-scan-codegraph-chunk/design.md
文件：src/scan-codegraph.js, test/scan-codegraph-chunk.test.mjs
最近确认：addcc05eb32df73f9af59e57163fa13c7fb64301
理由：`affectedTests` 内新增 `chunkFileArgs`（按 `len+1` 字符预算 6000 切块，单文件超预算也独占一块）；逐块 `runCodegraph(['affected','-p',root,'-j',...chunk])`，解析后并集去重，最终按 AFFECTED_TESTS_LIMIT 截断并置 truncated。任一块对象无效 → 整体 null，保持旧 fail-soft 语义。

## D-runtime-036@v1 2026-11-30-facade-hint-cache——新增导出 `moduleCandidates(spec)`：spec 本身 + 每个 `.`/`/` 之后的后缀集合（endsWith('.'+mod)/end
状态：implemented
变更：2026-11-30-facade-hint-cache
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-facade-hint-cache/design.md
文件：src/facade-hint.js, test/facade-hint-cache.test.mjs
最近确认：df8eb9648a91ca71a535ad924c1f6558fa7e6c65
理由：新增导出 `moduleCandidates(spec)`：spec 本身 + 每个 `.`/`/` 之后的后缀集合（endsWith('.'+mod)/endsWith('/'+mod) 的等价形式）；每文件 import 读取时一次性并入 `mods` 集合，探测循环的 direct 与 aggregate 判定改为 `mods.has(x)`，四重扫描降为 allowed×files 的集合查找。

## D-runtime-037@v1 2026-11-30-scan-postcheck-hardening——四项收尾：①本地模式 `missing_docs` 由 WARNING 升 FAILED，`handleScanStageCompleted` 非平台分支补「落
状态：implemented
变更：2026-11-30-scan-postcheck-hardening
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-scan-postcheck-hardening/design.md
文件：docs/prompt/scan.md, src/run/complete-handlers.js, src/run/scan-profile.js, src/scan-postcheck.js, src/stages/scan.js, test/scan-postcheck-local-hardening.test.mjs, test/scan-postcheck-registry.test.mjs, test/scan-postcheck.test.mjs, test/scan-profile.test.mjs
最近确认：ca4f77022a7317a6f85a0a0cd6e2d524fcea6712
理由：四项收尾：①本地模式 `missing_docs` 由 WARNING 升 FAILED，`handleScanStageCompleted` 非平台分支补「落 `failed_post_check` + 返回 `{stageCompleted:false}`」——`stage-contract.js:872` 既有门控自动生效，无需新写门控；②`runScanPostCheck` 项目列表从 `specBase/projects/*.yaml` 取（回退 `basename(cwd)`），逐项目检查 scan 目录与必需文档，header/引用核验同步遍历——修复只查单目录导致的多项目漏检；③`docs/prompt/scan.md` 的 Step 1/4/11 按 `_extracted.json` 同步 noAI 化后的空 prompt 与新 outputHint；④`maxDocs: 5→4` 与 `SCAN_REQUIRED_DOCS_QUICK`（4 份）对齐，过时「throw」注释如实化。

## D-runtime-038@v1 2026-11-30-archive-commit-untracked-selfadd——**问题**：`changes.doc_tracking: repo` 下，flow done 终态用 `computeArchiveLanding` 重算归档
状态：implemented
变更：2026-11-30-archive-commit-untracked-selfadd
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-archive-commit-untracked-selfadd/design.md
文件：src/run/complete-handlers.js, test/archive-commit-untracked-selfadd.test.mjs
最近确认：298e23a14d52b5d030db09285f66e2ad060fe08d
理由：**问题**：`changes.doc_tracking: repo` 下，flow done 终态用 `computeArchiveLanding` 重算归档回执并 `renderArchiveLandingEpilogue` 打印「一次性」提交命令。但该命令是纯 `git commit -- <pathspec>`，而 `resolveArchiveCommitPathspecs` 只在**暂存区已有归档条目**（`archiveHit`）时才把归档目录纳入 pathspec；归档目录若磁盘在场但 **untracked**（断点续跑轮归档子步 skip、窄化 add 未生效等），命令既不含归档面、`git commit -- <untracked>` 本身也被 git 直接 fatal（实证：`error: pathspec ... did not match any file(s) known to git`）。agent 只能手动 `git add` 再重跑——即平台反馈的「只打印不执行 + 归档目录 untracked 需手动 add，连续两轮手补」。 **方案**：`resolveArchiveCommitPathspecs` 增加「磁盘在场但未暂存」判定——用已注入的 `existsFn` 探归档目录，若在场且无对应暂存条目则标 `untrackedArchive=true` 并把归档目录纳入 pathspecs；未跟踪的 knowledge/docs 蒸馏文件由 `computeArchiveLanding` 经 `git status --porcelain -uall` 的 `??` 行收集（`collectUntrackedSharedPaths`）。`computeArchiveLanding` 据此在需要时把打印命令渲染为「`git add -- <untracked 归档目录/蒸馏文件> && git commit -m ... -- <pathspecs>`」——自包含一条、照抄即落库。已暂存/已落库路径逐字不变（`untrackedArchive=false` 时不加前缀）。 **为什么选它**：(a) 尊重「提交确认权在人、不自动提交」——只把命令补全为一次可执行，不替人执行；(b) 复用既有 `existsFn` 注入缝，不新增 git 子进程、不加配置键；(c) `doc_tracking: platform/never` 走 `renderDocTrackingEpilogue` 短路，不在本函数触发，零影响。

## D-runtime-039@v1 2026-11-30-scan-toolchain-fixes——三处工具摩擦各用最小切口修复：①`shared.js` 新增 `isPlaceholderProjectName` / `resolveProjectName`
状态：implemented
变更：2026-11-30-scan-toolchain-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-scan-toolchain-fixes/design.md
文件：docs/prompt/_extracted.json, docs/prompt/scan.md, src/run/complete-handlers.js, src/run/complete.js, src/run/gates.js, src/run/prompt.js, src/run/scan-profile.js, src/run/shared.js, src/run/stage.js, src/stages/scan.js, test/project-name-fallback.test.mjs, test/scan-finalize-add-scope.test.mjs
最近确认：f05103f4d58e9db124003913857c4e866180600c
理由：三处工具摩擦各用最小切口修复：①`shared.js` 新增 `isPlaceholderProjectName` / `resolveProjectName`（占位集合 `{'project'}`），prompt.js 9 处渲染点、gates.js 1 处、complete-handlers.js 3 处链式解析统一改用——脏库一次自愈、零新参数；②`scan.js` step 5 的「事实引用纪律」段追加 CLI 层2 符号规则明文（与引用同行 + 含大写/_/.$ + 窗口命中），`docs/prompt/scan.md` 机械同步；③step 2 handler 落 `stageData.scanMeta.projectNames`，`executeScanFinalize` 增可选 `projectNames` 参数，git add 从 docs/knowledge 整树收窄到「本次项目 scan 目录 + knowledge 5 个已知文件」，消除跨项目残留夹带。

## D-runtime-040@v1 2026-11-30-archive-docs-add-precise——`archiveNarrowedGitAdd` 的 docs 侧三态改为：有 module-impact「## 更新结果」表 → 逐文件精确 add（不变）；表
状态：implemented
变更：2026-11-30-archive-docs-add-precise
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-archive-docs-add-precise/design.md
文件：src/run/complete-handlers.js, test/flow-epilogue-doc-tracking.test.mjs
最近确认：deade0a345bc7722329780781c67e076b72ccf97
理由：`archiveNarrowedGitAdd` 的 docs 侧三态改为：有 module-impact「## 更新结果」表 → 逐文件精确 add（不变）；表在无 done 行 → 精确空集零 add（不变）；**无表/文件缺失/读取异常 → 不 add docs 面**（原为目录级整树 add）。根因是 flow 轻量道不产 module-impact.md，恒走回退分支，目录级 add 每次收口都夹带并行会话/旧残留 docs（2026-11-30 第五次实证：dashboard 7 份 + SillyHub 1 份 scan 文档被扫入）。放弃「用 deriveFlowDeliverableFace 的 docsIncrement 作回退清单」——它来自 baseline..HEAD + 全仓 dirty，仍含并行会话的 docs 改动，同样夹带。flow 道无 docs 声明时本变更通常无 docs 产物；确有需要时 warning 已列出清单供手动精确 add。

## D-runtime-041@v1 2026-11-30-archive-impact-table-warning——`archiveNarrowedGitAdd` 的 docs 侧判定引入「文件存在性」与「表存在性」两维：module-impact.md 不存在（flow 道
状态：implemented
变更：2026-11-30-archive-impact-table-warning
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-archive-impact-table-warning/design.md
文件：src/run/complete-handlers.js, test/flow-epilogue-doc-tracking.test.mjs
最近确认：8843e3f24f4798ea5b7db838109c4a1a78de4b79
理由：`archiveNarrowedGitAdd` 的 docs 侧判定引入「文件存在性」与「表存在性」两维：module-impact.md 不存在（flow 道常态）→ 静默零 add；存在但无「## 更新结果」段（archive 道 agent 漏填）→ warning 提示补表或手动精确 add、仍零 add；存在且有表 → 逐文件精确 add。区分两维是为了避免 flow 道每次收口刷 warning，只在 archive 道真漏填时告警。

## D-runtime-042@v1 2026-12-01-archive-epilogue-doctracking——把 `runArchiveChain` 尾部那段内联的归档提交提示（`src/run/complete-handlers.js` 约 1316–1355 行）抽
状态：implemented
变更：2026-12-01-archive-epilogue-doctracking
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-01-archive-epilogue-doctracking/design.md
文件：docs/sillyspec/file-lifecycle.md, src/run/complete-handlers.js, test/archive-commit-hint-doctracking.test.mjs
最近确认：79f2ba4b2a101b58a3be33000afb5fbc7fb479f8
理由：把 `runArchiveChain` 尾部那段内联的归档提交提示（`src/run/complete-handlers.js` 约 1316–1355 行）抽成一个纯函数 `renderArchiveCommitHint`，按 `changes.doc_tracking` 分支渲染，消除「平台态硬编码 A/R + 🚨」与「untracked 归档目录直接进 pathspec 却无前置 git add」两处缺陷。 - `platform`/`never`：不再走 `resolveArchiveCommitPathspecs` 的归档面输出，直接复用既有 `renderDocTrackingEpilogue`（📁 变更文档不入库 + 蒸馏面落库指引），不产归档 commit 命令、无 🚨。 - `repo`：复用 `resolveArchiveCommitPathspecs` + `archiveLandedInHeadTree`。落库判定失败时（`landed=false`）按实态分两种措辞：`git diff --cached` 含归档路径 → 断言「已进暂存区（A/R）」；只有 untracked 磁盘目录 → 说明「归档目录在工作区（未暂存）」并输出 `git add -- .sillyspec/changes/archive/<name>/ && git commit ...`（与 `computeArchiveLanding` 同口径的前置 add），照抄不 fatal。 - 纯函数接收 git 读数（staged 面/HEAD 树/existsFn/untracked 共享面）由调用方喂入，单测零 git 依赖；`runArchiveChain` 尾部改为调用它并逐条输出。

## D-cli-entry-043@v1 恢复刷新不改交付基线
状态：implemented
变更：2026-12-14-runtime-capability-facts
原编号：D-003@v1
锚点：src/flow.js:1110
最近确认：5d6001ff4037744c47219754a51c146174bb7738
理由：我的判断：基线描述变更开始时点，恢复使用当前配置另行只读核验。时间信息进动态片段，不写入静态指引。

## D-core-engine-089@v2 拆分确认严绑问题、版本与白名单规范化摘要，由 C 单点写入并屏蔽重复 wait 自动跳过
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-002@v2
锚点：src/run/complete.js:408
最近确认：c313d473
理由：我的判断：不能复用，且写者按 D-004@v1 严格收敛。在 D-002@v1 基础上补充三项源码级闭环：(1) B 禁止直接手写 master.json 与独立批准回执，approveDelivery 核验通过后委托 C 单点受锁写入口 submitApprovedPending 按「先 pending、再回执」顺序提交（无 C 时仅在 delivery-boundary.json 记 handoff.status='pending_c_apply'）；(2) src/run/complete.js:408-419 的 priorConfirmed 重复 wait 自动跳过在交付边界专属确认步强制关闭（priorConfirmed=false），步骤级绑定直接收口至 CLI 独占维护的 delivery-boundary.json pendingQuestion（记录 stageName 与 stepName，零 SQLite schema 变更、避免 src/progress.js:947 关系型 steps 表丢自定义属性），覆盖 completeStep、completeStepBurst 与 continueStep（src/run/complete.js:2066）三条路径；(3) canonicalizeManifest 改用 7 顶层语义字段严格白名单投影（替代黑名单剔除）及统一 project 根身份解析算法，确保 B/C 跨包 SHA-256 逐字节一致。
supersedes：D-002@v1

## D-core-engine-090@v1 提案输入与 CLI 权威账本分离、严格短锁互斥及全入口闭环
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-007@v1
锚点：src/flow.js:1632
最近确认：c313d473
理由：我的判断：拆分为「Agent 可写提案输入 + CLI 独占权威账本」并补全四处控制流闭环。(1) Agent 按需编辑非权威提案文件 `delivery-proposal.json`（单目标零落盘），CLI 在既有命令（brainstorm/plan/execute/flow）门禁与完成路径读取提案、计算规范化摘要与专属 questionId，并在规范根共享锁目录 `<specBase>/.locks/` 的严格 O_EXCL 短锁下按 expectedRevision 原子写入 `delivery-boundary.json`（禁用 src/fs-atomic.js:104 超时 fail-open 宽松锁）；(2) 轻量道 flow 抽出单处编排覆盖 adopt（844）/resume（971）/fresh（1186），adopt 拒收未确认或拆分提案，cmdFlowDone 交付边界核对前置于 substeps.artifacts==='done' 之前（不受续跑/v1/--autopilot 绕过），凡需正式拆分在轻量道一律拦截并引导 --upgrade-thick 转完整 brainstorm 走 approveDelivery；(3) 明确 B→C 跨包契约 submitApprovedPending / cancelPendingRevision 与 pending_c_apply 升级重提迁移路径、双崩溃窗口幂等自愈与无嵌套锁序；(4) 在 delivery-boundary.json 落地 reassessment（含 affectedIds/affectedChildIds/affectedContracts）并导出只读 readBoundaryFreezeState 供 C checkAdmission 执行父子局部冻结，单变更 execute 校验注册为独立 custom validator 规避 src/stage-contract.js:721 提前返回。
故障面：若 Agent 同时手改 delivery-boundary.json，CLI 读侧重算摘要与自洽核验将立即报错阻断，防止伪造状态流转。
退役判据：若未来所有入口统一通过结构化交互协议提交提案且不再需要磁盘提案文件，可合并 delivery-proposal.json 输入层。

## D-core-engine-091@v2 跨包联合审查闭环——独立严格同步/异步短锁、真原始来源直采、全消费路径防绕过与只读对账契约
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-008@v2
锚点：src/run/complete.js:271
最近确认：c313d473
理由：在 D-008@v1 基础上完成五项源码级闭环：(1) NEW:src/delivery-lock.js 不再薄封装 src/quicklog.js:69（其 parseLockHolder 不识 host 且 staleMs 会盲偷未知/异机活锁），改为独立实现唯一共享严格 O_EXCL 短锁循环并同时导出异步 withStrictLock 与同步 withStrictLockSync（Atomics.wait 退避，兼容 C 同步进度方法 updateStep/completeStage/reopenStage），每次 EEXIST 强制核验 host/pid/nonce，未知或异机锁直接 fail-closed，仅同机死 pid 用 renameSync 原子回收，禁用 staleMs 盲偷；(2) NEW:src/delivery-canonical.js 同时承载纯同步无锁只读 readBoundaryFreezeState(changeDir)（文件不存在返 present:false，损坏抛 boundary_file_corrupted），使 C 同步进度方法与 master-status.js 零 await 零环安全消费；NEW:src/change-name-guard.js 抽离命名纯叶子（src/run/shared.js re-export）彻底断绝 stages/ 环；(3) 轻量道 flow-review-pack.js 独立提供 extractFlowOriginalInput（不因 frRows=0 返回 null 丢弃），flow-review.js 的 L1 renderQuickReviewTaskbook 与 L2 renderReviewerTaskbook 均接入 flow-state.input 原文与「交付范围完整性」必查项，classifyReviewNeed 对存在 delivery-boundary.json 的变更强制最低进 L1，同时如实声明零文件单目标 L0 抽查与 --turbo 豁免边界（不虚假承诺）；(4) 完整道 review-material-pack.js 严格仅抽取 user-inputs.md 的「- 输入：」行（剔除 Agent「- 输出：」防自述污染）及真实持久字段 step.waitAnswers/waitAnswer（非内存 waitHistory），三源全空经正常返回路径显式标无法核验禁假装通过；(5) src/run/complete.js 统一覆盖 resolveWaitingStepWithAnswer、L405 priorConfirmed=false、continueStep、completeStepBurst 四条消费路径，确定性解析裁决避免普通回答或含条件修改误授权；stage-contract.js 校验器严格纯同步只读；B/C 冻结 C 侧只读对账接口 inspectMasterRevision（覆及 pending 与 active 两态并返回 maxSeenRevision），approveDelivery 返回扁平 handoffStatus 与 maxSeenRevision，消除 B 裸读 C 私有文件与双份 maxSeenRevision 失步；B 调 A 固定传 readFacts(cwd, ...) 且结合 summarizeRegisteredRepos 与 Fact.pathState==='visible' 区分可用与受阻注册仓；历史无头 MASTER.md 与新 delivery-proposal.json 并存直接报 legacy_master_conflict 阻断。
supersedes：D-008@v1
故障面：异机残留锁因禁用 staleMs 盲偷需人工核实后清理，避免跨机活锁被误偷破坏数据。
退役判据：若未来平台提供统一分布式协调锁与不可变原始用户输入流，可替换本地 O_EXCL 短锁与多源输入采集。

## D-stages-015@v1 原始需求采集完整性——多行输入块、来源四分与盲测样本扩展
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-010@v1
锚点：src/run/complete.js:838
最近确认：c313d473
理由：用户本轮指令（第五部分 7 项）：本项目的原始目标是让 AI 正确判断并触发 MASTER，不能只追求结构校验通过。实施约束如下，作为 task-03（完整道直采）、task-05（轻量道直采）与 task-06（盲测矩阵）的硬性验收口径：
故障面：采集器若把多行块的后续行当作新条目丢弃，会重现「截断首行」缺陷——task-03/05 须以多行块 fixture 单测锁定边界；来源四分若标注文案含混，审查员仍可能把 (b) 类误当 (a) 类——标注措辞须在材料包中逐段显式。
退役判据：若未来平台通过不可变会话事件流直接提供结构化「用户原话 vs Agent 转写」标记，可替换四分标注的启发式采集。

## D-core-engine-092@v1 B 先行交付粒度与 C 内核并行启动边界
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-009@v1
锚点：src/run/gates.js:1183
最近确认：c313d473
理由：我的判断：按依赖解除条件分级启动而非一刀切等待。C 的 W1～W2 内核（master-manifest/master-apply/master-status，只 import B 已提交的三个共享底座与固定契约样本）在 B task-01 与 task-02 提交入库后即可启动；C 触及共享运行期文件（gates/complete/stage/brainstorm/stage-contract/flow/command/next/progress/*）与文档再生的任务，严格在 B 对应 task-03/04/05/06 提交后增量合入。B plan 与 C design §5 的表述差异以此为准统一。

## D-core-engine-093@v1 锁回收互斥——回收守卫下重新确认身份，禁止移动未经确认的活锁
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-011@v1
锚点：src/delivery-lock.js
最近确认：c313d473
理由：不能。外部核查与确定性复现（preload 屏障控时：A 观察死锁→B 先回收并进入临界区→A 的 rename 移走 B 的活锁→C 取得空位进入→A 才报 lock_recover_conflict）证实：读取观察与 rename 之间没有互斥，rename 移走的是「当时在位的任意锁」而非「观察到的那把死锁」，事后内容比对只能发现无法阻止。修订为回收守卫方案：每把锁配 <lock>.reap-guard（O_EXCL 独占、不参与类间锁序、不自动抢占——守卫持有者已退出则 reclaim_guard_stuck 保守停止并给恢复指引）。回收必须：①取守卫；②守卫内重新读取并重新分类，确认仍为同机死 pid 锁；③才 rename 到唯一 claim，并与守卫内读到的文本比对后删除。正确性：移除 lockPath 仅经守卫持有者，新建 lockPath 仅经 O_EXCL 且需原位为空，故守卫内「读→rename」区间 lockPath 不可能被他人改变，被移动的必是已确认的死锁。同步/异步/claim 三路径同修；比对失配仍 lock_recover_conflict 并保留 claim 副本；空内容锁视为短暂 wait 而非立即 unknown_lock_holder。

## D-core-engine-094@v1 B→C 契约修订——expectedRevision=C activeRevision、回执缺失走合法恢复、跨锁 CAS 身份核验
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-012@v1
锚点：src/delivery-boundary.js
最近确认：c313d473
理由：(1) expectedRevision 语义＝C 当前 activeRevision（无 active 为 0）；maxSeenRevision 仅防 ABA、pendingRevision 仅标识待应用版——禁止把 maxSeenRevision 当 expectedRevision。inspectMasterRevision 返回契约新增 activeRevision/pendingRevision 两字段；approveDelivery 与 tryMigratePendingHandoff 均先 inspect 取 activeRevision 再 submit。(2) pending_match 且 approvalRef 缺失：B 仅在持有原始有效批准证据（handoff.pendingApproval 与 revision/digest 吻合）时重提交 submitApprovedPending 由 C 补写回执并返回真实 approvalRef；无证据停止 approval_evidence_missing；active_match 缺回执按损坏 approval_receipt_missing；approve/migrate/reconcile 三路径一律禁止字符串拼接伪造 approvalRef。(3) 跨锁调用前记录交接身份（project/changeId/currentRevision/maxSeenRevision/handoff.status·revision·digest），重取 B 锁后逐项核验且 CAS 相等才写；变化即拒绝旧结果覆盖、返回 revision_conflict（含 detail）；写入时 currentRevision/maxSeenRevision 取 max 不回退；并发草案/待确认问题/决策记录经展开保留，仅清除与被批准问题身份相同者。

## D-runtime-043@v1 CLI 缺陷登记：execute 自动勾选不核验提交归属——他变更提交按 task-NN×allowed_paths 交叠误勾本变更任务
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-013@v1
锚点：src/run/complete.js
最近确认：c313d473
理由：根因在 src/run/complete.js:autoTickTasksFromCommitSubjects（2026-12-15 行号约 1562-1629）：扫描最近 20 笔提交（有 execute run-id 时 HEAD~20..HEAD，否则 -20）的 subject task-NN token，仅与**当前变更**任务卡的 allowed_paths 做交叠核验，不校验提交 subject 括号内所属变更名是否等于 changeName，也不要求提交在当前 execute run 之后。隔离复现（临时 specBase 放 B 真实任务卡副本，cwd 指向主仓只读 git log）：全未勾起点一次运行误勾 task-02、task-03；已完成 task-01/02 起点再次误勾 task-03；来源为 A 包提交 72e75804（runtime-capability-facts task-02，触及 _module-map.yaml 与 B task-02 卡交叠）与 5d6001ff（task-03，触及 prompt.js/stage.js/brainstorm.js 与 B task-03 卡交叠）。归属判定：工具通用执行进度归属缺陷，非外部 Agent 行为。处置边界：按用户裁定优先独立变更治理（建议变更名 2026-12-15-auto-tick-cross-change-attribution），不得混入 B 业务提交；修复前每次 Wave 收口前后核对 tasks.md，禁止依据无当前变更提交证据的自动勾选跳过任务。修复方向候选：(a) subject 括号内变更名必须等于 changeName 才计入证据；(b) 仅计入当前 execute run-id 落盘之后的提交；(c) 两条件同时满足。
复潮条件：独立变更修复 autoTickTasksFromCommitSubjects 跨变更归属核验并合入后复核本条

## D-core-engine-095@v1 外部核查第二轮：项目身份独立解析、迁移失配禁旧回执放行、承诺级影响集合补齐
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-014@v1
锚点：src/run/gates.js
最近确认：c313d473
理由：(1) **项目身份独立解析**：生产路径（`runBoundaryStageGate`、`ensureDeliveryPendingQuestion`/`interceptDeliveryConfirmation`）必须以 `resolveCanonicalProjectIdentity({ cwd, specBase })` 独立解析当前项目身份，禁止把 `ledger.project` 当作当前环境证明；核对当前项目、账本 `project`、`handoff.pendingManifest.project`、批准证据（`handoff.pendingApproval` 或 `decisions[approved].approval`）的 `project/revision/digest` 一致，任一失配 fail-closed `project_identity_mismatch`（C 在场与缺席两态同口径）；合法主仓/worktree 身份一致与同项目恢复能力保留。(2) **迁移/对账分类**：并发 CAS 冲突（迁移返回 `revision_conflict`）或并发草案形态（`activeDraft.revision > handoff.revision` 且提案与草案摘要吻合）允许进入 reconcile 幂等对账；`digest_or_project_mismatch`、提案缺失、批准载荷失配、C 明确拒绝、锁层保守停止一律禁止经旧回执 reconcile 放行；`reconcileHandoffWithMaster` 自身必须要求提案在场、实时重算摘要与目标 digest 吻合（并发草案形态以草案摘要核对）、`computeManifestDigest(pendingManifest) === handoff.digest`、账本/pendingManifest/批准证据身份一致；迁移或对账成功后阶段门重读最新账本再进入 C 建包预留位，避免消费旧快照。(3) **承诺级差异识别补齐**：交付项转移影响集合覆盖新旧子包；依赖边/phase 变化按新旧端点及其交付归属（item→targetChildId 或 child id）计算影响集合；契约新增、删除、provider/consumer/version 变化均属承诺级变动并覆盖新旧相关子包；`items[]` 的 `sourceRef/deferTargetOrReviewCondition/cancelEvidence/milestone` 与 `children[]` 的 `id/dir/required/acceptanceRefs/responsibility`、`contracts[]` 的 `summary` 语义字段逐项核验（任一变化触发复评，`children.id` 变化覆盖新旧子包），批准摘要变化必须触发复评；普通实现文件增减仍零触发，禁止简单冻结全部子包。同步校验（`validateDeliveryBoundarySync`）、运行时复评（`ensureDeliveryPendingQuestion`）、`pendingQuestion` 与冻结读取（`readBoundaryFreezeState`）共用同一 `diffDelivery` 判定源。
故障面：历史账本被复制到其他项目目录即可借旧回执/旧批准推进；迁移失配后若仍 reconcile 会把提案缺失/目录改名当作可恢复并发冲突；影响集合漏判会漏冻结受影响子包或误冻全部子包。
退役判据：若未来账本携带不可伪造的运行环境绑定（如签名项目身份）并由 CLI 在所有入口强制验证，可替换显式身份核验分支。

## D-core-engine-096@v1 外部核查第三轮：严格授权协议、裁决类型限制与状态一致性、pending_c_apply+新草案四形态恢复
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-015@v1
锚点：src/delivery-boundary.js
最近确认：c313d473
理由：(1) **严格授权协议（不靠否定词黑名单）**：`parseDeliveryDecision` 仅两种批准来源——受控 token `approve:<questionId>:<revision>:<digest8>` **整段精确等于** trim 后回答（禁止 `includes` 子串授权）或与问题类型匹配的完整确认短语整段精确相等（delivery-split：`确认拆分`/`确认按此清单拆分`；delivery-reassessment：`确认修订`）；否定、疑问、条件、引用 token、矛盾/含混回答一律不匹配归 revise；任何非批准回答不得写 approved 证据、不得调 C submit、不得产生新批准回执。拒拆仅 delivery-split 合法（整段精确：不拆/拒绝拆分/不要拆/保持单变更/拒绝拆分，保留单变更）；拒修仅 delivery-reassessment 合法（拒绝修订/保持旧版/不改范围/拒绝变更）；跨类型回答归 revise（reason=decision_kind_mismatch）。受控选项按问题类型渲染（split=[token,不拆]；reassessment=[token,拒绝修订]），未知类型/字段不全 fail-closed。
故障面：自然语言含确认词+子串 token 即可授权并可向 C 提交；跨类型裁决可把复评切为拒拆并产生孤儿 pending_review；旧 handoff pending 与新修订并发时同步 validator 误报载荷失配且无恢复入口导致双阻断死锁。
退役判据：若未来用户确认改由平台结构化 UI/事件流直接携带问题 ID、revision、digest 与确认类型（非自由文本），可收缩自然语言完整短语通道保留 token 协议。

## D-core-engine-097@v1 两条完成路径复用相同准入判断
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-002@v1
锚点：src/run/gates.js:1183
最近确认：e4564e5d
理由：我的判断：不能。普通完成、恢复完成和直接进入阶段均需核对当前关系。按总体独立交付约定，完整子包以正式 execute 完成且证据有效为最早交付时点，轻量须 flow done 全部收尾且证据有效。直接补盖和强制完成不能代替交付。查询只读，子包骨架和正式关系只在获准收口和修订生效时写入。

## D-core-engine-099@v2 跨包联合审查与 S3 审查闭环——同步/异步统一短锁、完整数据模型、真实写入入口与对账契约
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-007@v2
锚点：src/run/complete-handlers.js:1143
最近确认：e4564e5d
理由：在 D-007@v1 基础上完成六项源码级闭环：(1) 唯一复用 B 交付的三个共享底座——src/change-name-guard.js、src/delivery-canonical.js（含纯同步无锁只读 readBoundaryFreezeState，损坏抛 boundary_file_corrupted，彻底解决 step-store.js:117 / stage-machine.js:79,690 同步方法无法 await 异步加载的冲突）、src/delivery-lock.js（独立实现严格 O_EXCL 短锁，同时导出 withStrictLock 异步与 withStrictLockSync 同步版，禁止盲偷未知/异机锁）；(2) 抽离独立无副作用骨架模块 NEW:src/change-scaffold.js 供 src/index.js 与 src/master-apply.js 共用，禁止 master-apply.js 反向导入 CLI 入口 src/index.js；(3) 在 src/master-manifest.js 冻结三项 B→C 契约并逐字对齐全部错误码与 maxSeenRevision 返回：submitApprovedPending（首版 expectedRevision=0、支持 already_submitted 与 already_applied、10 项错误码）、cancelPendingRevision（支持 already_applied / pending_digest_conflict、保 maxSeenRevision 防 ABA）、inspectMasterRevision（供 B reconcileHandoffWithMaster 跨锁无冲突对账，覆及 pending 与 active 两态）；明确独立批准回执唯一路径 approvals/r<N>.json，区分 pending（含 submittedAt 无 publishedAt）与 active（含 publishedAt）；(4) 闭合子包归属记录唯一路径 master-ownership.json（schemaVersion:1、project、parentId、childId、publishedRevision、单调 roundSeq、deliveryRoundId='r<roundSeq>-<8hex>'、roundState:'pending'|'delivered'|'invalidated'），明确全生命周期三处 C 域写点（建包初始化 / execute --done 与 flow done 达标签发新轮 / reopenStage 同步持 withStrictLockSync 置 invalidated，轻量子包归档后只读）；(5) 闭合 joint-acceptance.json 增补 acceptanceReportRefs:[{path,sha256}] 绑定父包联验报告；父包 execute --done 的 completeStageGates 若当次刚增量应用了新修订 active，必须判定旧联验失效并阻断当次 collectAndAcceptJoint 要求重验（防把 r1 QA 误签为 r2）；(6) 校准归档终写重验真实锚点：runArchiveChain 定义于 src/run/complete-handlers.js:1143，src/flow.js 归档子步调用之并透传轻量子包核验上下文；当前历史父包只读不接管、禁伪造批准或测试手造最终状态 JSON 假闭环。
supersedes：D-007@v1
故障面：父包 execute --done 若同次恰好应用新修订将被阻断并要求按新版重新联验，防止版本错签。
退役判据：若未来 ProgressManager 全面异步化，可合并同步/异步两套短锁接口为单一 async 形态。

## D-core-engine-100@v1 B→C 契约口径同步——expectedRevision=activeRevision、inspect 三版本字段、回执补写核验与回收守卫（对齐 B D-011@v1/D-012@v1）
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-008@v1
锚点：src/master-manifest.js
最近确认：e4564e5d
理由：与 B 修订逐字对齐：(1) submitApprovedPending 调用方口径：expectedRevision＝inspectMasterRevision().activeRevision（无 active 为 0），禁以 maxSeenRevision 或 B 侧 baseline.revision 代替；幂等分支先于守卫判定且幂等路径同样校验 expectedRevision；already_applied 须核验回执真实在场否则 master_corrupted；窗口 1 补写须核对入参 approval 与 pending 四字段吻合（不吻合 invalid_payload；吻合校验仅防错发不防伪证，真实性归 B 账本证据链）并记 history receipt_backfilled；masterRevision＝本次落定修订号。(2) inspectMasterRevision 返回恒含 activeRevision/pendingRevision（无则 null），approvalRef 仅回执存在且吻合时非空；active_match 缺回执由 C 返 approvalRef:null、B 判损坏。(3) 锁回收守卫口径复用 B delivery-lock.js 不重写第二套；保守停止码 reclaim_guard_stuck/lock_recover_conflict 并入持锁契约错误码集合（10 扩 12），禁折叠进 lock_timeout。(4) applyApproved 的 expectedRevision 与 submit 同口径，禁以 maxSeenRevision 代传。

## D-core-engine-101@v1 受管关系识别单一来源——三源证据、三态区分、归档子包归属与指纹缓存
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-009@v1
锚点：src/master-manifest.js
最近确认：e4564e5d
理由：新增 src/master-manifest.js:identifyManagedRelation 作为唯一识别源，底层 src/master-relations.js 提供活动 changes/*/ 与 changes/archive/*/ 子包归属扫描及目录名指纹缓存（.runtime/state）：三源证据各自三态——master.json（missing/corrupted/unreadable/present）、approvals/r<N>.json 独立回执（missing/present/unreadable）、子包归属 ownership（missing/corrupted/unreadable）；分类：回执在场而清单缺失 → approval_without_master；清单与回执双灭失而任一子包归属指向本父包 → parent_relation_lost；三者皆缺失 → not_managed；读取异常与损坏分别留 reason 并一律 fail-closed。各入口（classifyDefect/inspectMaster/runMasterAdmission/runMasterApplyOnCompletion/collectJointOnExecuteDone/validateMasterSync/崩溃补盖/归档三入口含自愈#1/#2 与 runArchiveChain 快路径判定）只消费该函数，不再自判；识别只阻断不写盘，禁止从目录反向重建批准关系；指纹不变不重扫，普通变更不全量扫描历史归档。

## D-core-engine-105@v1 当前有效父 QA 登记同源核验——登记三件自洽、当前登记优先、证据集合派生匹配
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-013@v1
锚点：src/master-status.js
最近确认：e4564e5d
理由：src/master-status.js 新增唯一来源 resolveCurrentExecuteQa(specBase, changeName)：当前登记 = marker `current-stage-review-run-id-execute-<change>` ↔ run 目录 ↔ review.json 三者自洽。marker 在场即权威——内容须 review- 前缀、run 目录与 review.json 须在场且可解析、reviewType 须 acceptance、reviewedFiles[0] 须为 changes/<change>/design.md（审查身份归属本变更）；指向错误 / 目录丢失 / 不可解析分别 parent_qa_registration_invalid / parent_qa_registration_lost / parent_qa_corrupted 一律 fail-closed 且不回退目录扫描；marker 缺席才按目录扫描取最新且归属本变更的评审（与 Stage Review Gate 读侧同源），全无 → parent_qa_review_missing。verifyParentQaCurrent 以当前登记为准核对 joint.current（全部命中项一并列出）：当前 QA 非 pass → parent_qa_not_pass；当前登记路径 ≠ joint.parentQaRef → parent_qa_superseded（存在更新登记，旧联合结论失效须重验——即使新登记亦 pass）；同路径 SHA ≠ joint.parentQaSha256 → parent_qa_evidence_replaced。四入口同源消费：collectAndAcceptJoint（采集，改以 resolveCurrentExecuteQa 取当前登记）、verifyJointBeforeArchive（归档预检，含 archive 阶段入口准入）、verifyJointArchiveEvidence（终写锁内重验，含自愈#1/#2 恢复补注销）、acceptJoint（锁内重验）；inspectMaster 汇总下发 parentQa 与 jointQaReasons 供 checkAdmission 父级动作同判。子包证据集合派生匹配：acceptJoint 锁内 / verifyJointBeforeArchive / verifyJointArchiveEvidence 以 buildChildDeliveryEvidence 按子包真实交付身份 / 轮次 / 路径重新派生应有证据集合（轻量：归档目录 flow-state / close-receipt / change-patch / requirements / design；完整：四件套 + execute QA 评审引用或留档副本），joint 记录 childDeliveries[].evidenceRefs 逐条解析（含归档重映射与留档副本回退）后须与派生集合路径与 SHA 一一对应——缺 → child_evidence_incomplete、多出或替换 → child_evidence_unexpected；parentQaRef 须等于当前登记路径。失效与重验语义：联验后追加任何新登记（pass 或 fail）→ 旧联合结论一律失效并阻断归档，须经父包 run execute --reopen --from-step 完成确认 → --done 以当前登记重新采集落盘（history 保留旧结论）。合法归档后的子包 QA 留档副本与归档重映射按既有留档契约核验（不影响历史归档）；父 QA 当前登记核验作用于父包归档前（含手工搬目录的自愈#2——runtime 未回收，登记须在场）。不针对本地管理员任意篡改全部可信数据建立额外安全系统（marker 与评审目录可同时手造者超出威胁模型）。

## D-core-engine-107@v1 依赖阶段协议唯一来源——工具生命周期枚举、提案校验严格、消费侧保守生效不静默失效
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-016@v1
锚点：src/delivery-canonical.js
最近确认：e4564e5d
理由：外部核查平台仓真实已批准 MASTER（active r1）：dependencies 四条均为 `phase: "build"`，T1/P1/P2/P3 均未交付时 `runMasterAdmission` 对 P2 child-deliver@execute 放行（P3 同理）。根因（C 实现 + B/C 契约 + 提案生成规范三处共同缺陷）：① 提案提示词只写 `dependencies[]`（`from`/`to`/`phase`）不约束取值，Agent 按自然语言写 `build`；② B 结构校验 `validateDeliveryStructure` 对 phase 缺失仅 warning、任意值不校验（合法 JSON 即通过并进入摘要与批准）；③ C 消费 `phaseMatches` 用 `ctx.phase === phase || action.includes(phase)` 字符串匹配——`build` 永不匹配即静默失效，`step`/`child`/`archive` 等值经 includes 前后缀碰撞造成误拦/漏拦（`step` 拦探索却放行交付、`child` 拦全部）；调用方漏传 phase 时同样静默放行；`next.js` 把全部依赖目标一律标「受阻」且不核验上游真实交付、并把受阻子包推荐为下一步。

## D-runtime-044@v1 next 目标归属/阶段推荐同源与受管骨架子包阶段准入（总体联验 F-1/F-1b 返修）
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-017@v1
锚点：src/run/next.js
最近确认：e4564e5d
理由：父包总体联合验收（master-acceptance.md §5）发现 F-1（P1）next 顶层下一步取字典序最前活跃变更的通用文件推断——MASTER 子包目录名排在父包之前时骨架子包被推荐 `run plan`（与同次输出父包明细行矛盾），`next --change` 被忽略；F-1b（P1）受管骨架子包 `run plan --change` 经出生未入门态 `fromBirthUntouched` 放行并写 `currentStage=plan`，随后 `run brainstorm` 被阶段转换拒绝；`next --apply` 直接正则切分含中文解释的展示串；骨架子包未经 brainstorm 仍可经 execute/archive/auto/progress/burst/恢复旁路推进。

## D-runtime-045@v1 父包自身阶段优先于子包推荐（外部复核追加 Wave 10 返修）
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-018@v1
锚点：src/run/next.js
最近确认：e4564e5d
理由：父包自身阶段优先——plan 非 completed → 推荐 `run plan --change <父包>`（不自动转入子包）；execute completed / archive in-progress → 推荐 `run archive`（不重复联验）；plan completed → Wave 9 既有子包推荐（可启动者优先必需）；「全部必需子包已交付」以 `required !== false` 子集判定（与 checkAdmission parent-execute 的 required_child_not_delivered 契约同源），可选未交付明细标注不阻塞；无进度行（历史父包/手工建包）保持既有行为；显式 `next --change <子包>` 不受父包阶段约束（保留提前探索能力，不新增全局串行）；`next` 与 `--apply` 继续仅经结构化 nextCommand.argv 同源。

## D-worktree-018@v1 assess 契约增量字段 + apply --json 新错误码（三态 decision 不变）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-003@v1
锚点：src/worktree-apply.js:assessApplyRisk
最近确认：81c1ea7c
理由：我的判断（用户 2026-12-19 接受）：`assessApplyRisk` 返回值新增只读字段 `deliveryTarget{ lane, targetBranch, repo, tip, round, roundState, readyForApply, alreadyIntegrated, defects[] }` 与 `scale{ files, additions, deletions, test{files,additions,deletions}, generated{…}, other{…}, unclassified{…}, sources[] }`；`decision` 三态 `SAFE|WARNING|BLOCKED` 不变（受管子包轮次未签发 → BLOCKED，reasons 明确「禁止 apply 与 cleanup，先完成 execute 由父包签发轮次」）。`apply --json` 失败回执新增 error 码 `managed_child_requires_target_branch` / `managed_relation_defect`，沿用既有 `ok:false + error + errors[]` 结构（r4 D-021 契约增量兼容）。
故障面：无（纯增量）。
退役判据：沿用 D-001@v1。

## D-dispatch-004@v1 影子审查派发同样携带会话展示锚点（推翻 2026-11-13-review-dispatch-origin-session FR-06）
状态：implemented
变更：2026-12-20-shadow-review-origin-anchor
原编号：D-001@v1
锚点：src/review-dispatch.js dispatchShadowReview; src/run/gates.js runStageCompletionGates; 主仓 frontend/src/components/daemon/review-tool-anchor.ts DISPATCH_MISSION_RE; backend/app/modules/daemon/router/session_review.py _origin_session_filter
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242
理由：否。dispatchShadowReview create 复用 originAnchorFromEnv('review')：env SILLYHUB_SESSION_ID 非空即向 createMission 传 originSessionId/originKind='review'，objective 加「[影子审查] 」前缀；两处披露行（gates.js 影子行 / 薄道 inline 行）改成主仓 review-tool-anchor.ts 锚定正则可匹配的「已派发：mission <uuid>」形态。平台仓零改动（kind 复用 review）。用户 2026-12-20 裁决。
supersedes：2026-11-13-review-dispatch-origin-session FR-06
复潮条件：若影子审查对照期结束（local.yaml ceremony.shadow 关闭为默认）或平台新增 shadow-review kind 需要打标签区分，重审本决策的 objective 前缀方案。

## D-runtime-046@v1 2026-12-21-shadow-dispatch-disclosure-banner——只改 `src/run/gates.js` `runStageCompletionGates` 影子披露一处：首行 `ℹ️` → `📣` 并原样保留「影子审查
状态：implemented
变更：2026-12-21-shadow-dispatch-disclosure-banner
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-21-shadow-dispatch-disclosure-banner/design.md
文件：src/run/gates.js, test/shadow-dispatch-form.test.mjs
最近确认：281bd93d454e891df6538caebd8405c3711af1bb
理由：只改 `src/run/gates.js` `runStageCompletionGates` 影子披露一处：首行 `ℹ️` → `📣` 并原样保留「影子审查已派发：mission ${…} / worker ${…}」子串（跨仓锚定契约——主仓前端按 tool result 文本内嵌卡片，第 4 节三条源码断言不动），追加第二行对 agent 的转述指令（「必须原样转述给用户」+ 完成时会有「系统通知·外派任务」注入 + 不必主动轮询）。另在 `test/shadow-dispatch-form.test.mjs` 第 4 节加三条源码断言。 选这个方案而不是把指令尾接到「下一步 prompt」：下一步渲染在 complete.js（阶段切换/瘦会话横幅等多分支），侵入面大；`📣 变更身份（必须原样转述给用户…）` 是本 CLI 既有惯例，主会话 AI 对该措辞遵从度高，同等强度放在同一输出尾部成本最低。转述指令里预告完成通知（平台仓 2026-12-21-external-mission-done-notify 已实现），让 AI 知道「会有推送、不必轮询」，与 shadow 派发「fire-and-forget」形态自洽。

## D-runtime-047@v1 延期提案确认卡 MASTER 备选——信息展示型（受控选项不变、零 B/C 契约变更）
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-002@v1
锚点：src/run/complete.js:144
最近确认：edf12512
理由：用户选 A（信息展示型）。`masterAlternative.viable=true` 时，CLI 在挂起输出与 `{DELIVERY_BOUNDARY}` 渲染中强制追加「MASTER 备选说明」块（拆分收益 + 保持单变更的具体问题），受控选项不变（approve token ｜ 不拆）；用户想走 MASTER → Agent 改提案为 split-proposal（改即换摘要自动失效重确认，走既有 split 批准路径）。账本 pendingQuestion 记 `masterAlternativeShown: true` 留痕——批准延期不等于默否决未展示的 MASTER。落选 B（新增裁决型 `master:` token——改 parseDeliveryDecision / deliveryStateIssues / decisions 枚举，B/C 契约变更扩大回归面）；落选 C（强制二次确认——给延期提案多加一轮交互，与「不新增额外审批」原则冲突）。
故障面：Agent 把 viable 写成 false 规避展示——审查清单加「masterAlternative 判定对照原始来源复核」+ 盲测统计 viable 误判率
退役判据：无

## D-runtime-048@v1 存量在途延期变更兼容——只对新挂起生效
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-004@v1
锚点：src/run/complete.js:169
最近确认：edf12512
理由：用户选 A（只对新挂起生效）。块缺失时：无批准 baseline 的首次挂起 → 结构错误必须补；已有批准 baseline → 零触发（旧批准仍有效，与既有「无承诺级变动零触发」同口径），只在下次承诺级变动触发复评（delivery-reassessment）时才要求补齐。落选 B（在途一律补——打断已批准变更正常推进）；落选 C（schemaVersion 分代——bump 版本并维护两套校验路径，成本高且无必要）。
故障面：存量变更长期无承诺级变动则永不补证据——接受：旧批准有效是既有契约（历史账本不伪造原则）
退役判据：无

## D-core-engine-129@v1 实现方案选 B——延期四分类结构化（底座 D + deferrals[]）
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-006@v1
锚点：NEW:src/delivery-architecture.js
最近确认：edf12512
理由：用户选 B。底座 D：证据块 4 字段（D-001）+ `ensureDeliveryPendingQuestion` 挂起分支校验（D-004）+ `renderDeliveryBoundaryBlock` 与挂起输出追加 MASTER 备选块（D-002）+ `brainstorm.js:51-57` 重写为五步分离 + 审查清单三处（brainstorm checklist / flow SCOPE_ITEM_L1/L2）新增第三方向「延期绕过」+ `master-acceptance.md` adr 节（D-005）。在此之上 `architectureAssessment.deferrals[]`：每个 deferred item 一条 `{ itemId, kind ∈ committed-followup | excluded | optional-vision | data-dependent, trigger }`；deferrals[] 不进 manifest/digest。
故障面：Agent 误填 kind 规避 committed 义务（把承诺写成 optional-vision）——审查新方向对照原始来源核查 kind 判定 + 盲测统计误判率
退役判据：盲测连续两轮 kind 零误判且审查从不依赖 deferrals → 可降为 advisory

## D-runtime-049@v1 证据块校验三处共用——首次挂起 / 摘要刷新 / 批准前实时复核
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-009@v1
锚点：src/run/complete.js:257
最近确认：edf12512
理由：用户独立复现（.sillyspec/.runtime/logs/codex-1221-routing-refresh.log）：正常提案挂起 → 改成单变更+两延期无证据块 → CLI 检测摘要变化刷新 pendingQuestion（无校验）→ 新受控选项批准成功、两延期项进入基线。用户裁决：首次挂起、摘要变化刷新、批准前实时复核三处共用同一 `validateArchitectureAssessment`，刷新路径同步刷新 MASTER 备选留痕，不改摘要算法。
故障面：校验与批准之间的 TOCTOU（校验通过后提案再被改）——批准前第三次校验兜底；三次共用同一纯函数零 I/O 零成本
退役判据：无

## D-runtime-051@v1 archive 首步门指纹纳入 checks 段体；archive 侧适配器包装抽出的内联实测序列（含分诊与回退）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-026@v1
锚点：src/run/archive-quality-scan.js:73
最近确认：3ab6876d
理由：我的判断（grill 修正）：① 指纹计算仅在 `checks:` 段在场时把其段体并入 configText（段缺席时哈希输入逐字相同——未配 checks 的仓指纹值不变、既有复用记录不失效）→ 新增 / 修改 checks 即失配重跑，named 不被跳过；② archive 侧适配器包装 `runArchiveCloseGate` 内既有内联实测序列——先抽为同文件局部函数（行为保持、src/verify-postcheck.js 不改），适配器调该函数，不裸包 runVerifyTestCheck / runVerifyLintCheck。
故障面：指纹漏 checks → 显式验证项被幂等复用静默跳过（违反「显式项 MUST NOT 静默降级」）；裸包实测函数丢分诊 / 回退语义。
退役判据：若 archive 门整体迁移至 verify-plan 执行器统一路径（不再有独立 passed 幂等闸），本指纹修补随之退役。

## D-cli-entry-079@v1 Git 路径解析统一采用 NUL 分隔机器输出（中文/空格/特殊字符/重命名/删除；P0-1 r3）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-042@v1
锚点：src/git-helper.js:378
最近确认：3ab6876d
理由：统一改读 NUL 分隔机器输出，不再解析默认 porcelain 的行内引号/八进制转义。src/git-helper.js 新增 `parseGitStatusZ(text)`（处理 `status --porcelain=v1 -z --untracked-files=all` 的 `XY path\0[orig\0]`，rename/copy 取新路径并保留旧路径，原样保留空格/引号/中文/换行，不 trim）、`readGitStatusZ(cwd)` 与 `readGitNameOnlyZ(cwd,args)`（`diff --name-only -z` 等）；computeCodeDirtyFace、flow changedFilesSinceBaseline / filterPreChangeUntracked / flow diff / freeze dirty split、flow-parity collectFreezeFiles / collectDeletedFace、verify-postcheck resolveVerifyChangedFiles / diff / status 面、archive-quality-scan 指纹与脏内容键、foreign-declared getMainDirtySet 统一迁移。反例：解析器单元（中文/空格/引号/rename/delete）、computeCodeDirtyFace 重命名/删除/内容漂移、中文文件真实 CLI --freeze-dirty 收口与补丁重放、断点二次修改重验重建补丁。
故障面：中文路径在默认 core.quotepath 下变成八进制转义→stat 失败标 deleted→dirtyFaceHash 恒值；--freeze-dirty 补丁或二次修改重验与验证工作区不一致。
退役判据：若后续统一以 Git 对象库/内容寻址直接采集变更面且不解析 porcelain 文本，本条收编为统一采集层契约。

## D-runtime-052@v2 误判率口径修正——升档触发原因以重放 evaluateMicroEscalation 还原（flow-state risk_recheck 不写 reasons）
状态：implemented
变更：2026-12-21-micro-sample-eval
原编号：D-002@v2
锚点：src/flow-micro.js:280
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a
理由：不写。实机探针（`src/flow-micro.js:280` escalateToV3）确认升档仅写 `risk_recheck: { status: 'escalated', mode: 'micro', at }`（不含 reasons / checkedSignals；reasons 只在 CLI console.warn 输出）；因此升档样本以 flow-state `escalated_from_micro` 非空识别，触发原因改为按冻结 patch + 冻结文件清单（change-patch.json `files`）+ `micro_anchor.scope` 重放 `evaluateMicroEscalation` 还原六类信号。
supersedes：D-002@v1
故障面：重放与升档当时口径若因代码演进不一致 → 触发原因分类漂移；缓解=报告记录重放所用版本/commit。
退役判据：若未来升档时持久化 reasons（flow-state 增字段），回到直接读取。

## D-runtime-053@v1 额外流程耗时口径——substep_timings 子步耗时之和，排除开发/构建/外部等待
状态：implemented
变更：2026-12-21-micro-sample-eval
原编号：D-003@v1
锚点：src/flow.js:2488
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a
理由：我的判断：流程开销 = flow start→flow done 的 CLI 子步耗时之和（flow-state.yaml `substep_timings` 各键；close-receipt.md「子步计时」为同源展示），排除开发 / 构建 / 外部等待，与父包「≤10 秒为实测目标非门槛」同口径；另以 timeline.md / task-ticks.jsonl / watcher-events 时间戳交叉复核端到端墙钟时长。报告分 p50 / p90 / 总耗时；缺 substep_timings 的样本标注缺失并排除出分位统计。与 v3 基线对照仅报口径一致的可比项。
故障面：把端到端墙钟（含人工等待/开发）当流程开销 → 指标失真；缓解=两套数分开报。
退役判据：若 substep_timings 字段形态变更（改名/改结构），本条口径随之重定。

## D-runtime-054@v1 Token 消耗口径与数据源——会话日志 usage 可观测口径，未知不伪造
状态：implemented
变更：2026-12-21-micro-sample-eval
原编号：D-004@v1
锚点：src/agent-session-log.js:507
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a
理由：我的判断：从 agent 会话日志（harness transcript，如 Claude Code jsonl 的 usage 字段）逐会话汇总单变更 input+output tokens；取不到真实 usage 的样本 MUST 记 unknown 并排除出均值 / 分位，绝不估算不伪造（沿用平台 FR-03 口径）；报告 MUST 报 token 可观测覆盖率 = 有效样本 / 全部样本。基线对照取 v3 样本同法同口径。
故障面：不同 harness 的 usage 字段形态不一 → 汇总口径漂移；缓解=报告附数据来源与 harness 清单。
退役判据：平台侧提供统一 token 统计后，切到平台 API 口径并删本条自解析路径。

## D-runtime-055@v1 FR 漂移率回收（父包 R-10）——抽检口径与分子分母
状态：implemented
变更：2026-12-21-micro-sample-eval
原编号：D-005@v1
锚点：src/flow-micro.js:178
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a
理由：我的判断：对 micro 收口样本按冻结 diff 触及的既有行为面抽样，判定是否命中既有 FR / 模块文档描述的行为——命中且未同步记一次 FR 漂移；FR 漂移率 = 漂移样本数 / 抽检样本数。抽样口径与抽检清单随报告给出；抽检样本不足门槛时只报抽检清单不下结论。
故障面：抽检主观 → 漂移率不可复现；缓解=抽检清单与判定记录随报告留档。
退役判据：micro 若引入 FR 轻量绑定，本条随之退役。

## D-runtime-056@v1 默认选道决策门槛与复评触发条件
状态：implemented
变更：2026-12-21-micro-sample-eval
原编号：D-006@v1
锚点：eval/eval.config.json:4
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a
理由：我的判断：初始拟定门槛（复评时可按真实分布校准）：① 样本量 ≥ 20 个已收口真实 micro 变更（与 eval/eval.config.json defaultSample 20 对齐），其中升档样本 ≥ 5（否则误判率不判）；② 误升档率 ≤ 20%、漏升档率 = 0；③ 额外流程耗时 p50 ≤ 10s（目标非门槛，仅记录）；④ Token 消耗较 v3 基线降幅 ≥ 30%（可观测样本口径）；⑤ FR 漂移率 ≤ 10%；⑥ 无 P0 事故（高风险改动被误放行）。全部满足 → 报告建议将 micro 设为轻量变更默认档，由用户裁决并另立变更改选道文档；任一不满足 → 维持现状（micro 需用户显式授权）。复评触发：micro 随 npm 发版上线后，满足样本量门槛或发版满 4 周（先到者为准）→ 另立评估变更执行复评。
故障面：门槛数值是初始估计、未必符合真实分布 → 复评时校准并升级本决策版本；缓解=门槛写进报告正文可被质疑。
退役判据：首次复评落最终选道决策后，本条降为历史门槛记录。

## D-docs-consistency-027@v1 评估产物落盘方案——单文件一体（方案 A）
状态：implemented
变更：2026-12-21-micro-sample-eval
原编号：D-007@v1
锚点：docs/sillyspec/cost-baseline-2026-09-18.md
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a
理由：我的判断（平台提问超时 30min 回退推荐项）：选方案 A——NEW docs/sillyspec/micro-sample-eval.md 单文件一体承载口径 + 数据源映射 + 报告模板 + 当前条件性报告；默认选道决策记录落变更 decisions.md（归档蒸馏入知识库）。理由：改动面最小（1 新文档无源码）、同 docs/sillyspec/cost-baseline-2026-09-18.md 单一基线报告先例、当前 n=0 报告内容薄无需拆分。
故障面：单一文件混写方案与报告 → 复评易覆盖历史；缓解=报告分节标注轮次与日期，复评另立新变更追加节或另立新报告文件。
退役判据：复评轮次增多导致单文件过长 → 拆分为方案 + 多轮报告文件。

## D-cli-entry-084@v1 文档面零手写——取消三件且归档禁止补生成，tasks.md 自动生成并自动勾选
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-004@v1
锚点：NEW:src/flow-micro.js
最近确认：8ca89649
理由：用户定稿：取消三件，归档时禁止补生成；tasks.md 由 CLI 自动生成（标题/范围/做法/风险/验收/任务行）作为唯一进度源，验证通过后自动勾选；复用 close-receipt.md 承载原始需求、实际变更、验证结果、风险复核与交付记录。
故障面：下游消费者（FR 索引/蒸馏/平台卡片）读缺失三件报错——第一期逐消费者加 mode 分支（D-009）；第二期前平台显示过渡形态（风险登记）
退役判据：无

## D-runtime-057@v1 蒸馏口径——默认只追加模块 changelog + 变更索引，有 decisions 才蒸馏决策/知识
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-008@v1
锚点：src/run/complete-handlers.js:1378
最近确认：8ca89649
理由：用户原则：模块 changelog 自动追加，模块正文/FR/决策/经验知识按实际影响增量更新。我的判断（口径）：micro 收口默认只追加模块 changelog + 变更索引；`decisions.md` 在场（或用户 `decisions add`）才蒸馏决策/知识；无 requirements.md 故不产 FR。
故障面：有价值的坑未沉淀——用户可 `decisions add` 手动触发
退役判据：无

## D-cli-entry-089@v1 交付架构选方案 C——MASTER 一二期 required + 第三期 required:false 子包
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-013@v1
锚点：src/delivery-boundary.js:107
最近确认：8ca89649
理由：用户选方案 C。独立复核结论：MASTER 三条件对完整需求全部成立——① 三期各为独立可验收交付物；② 三条独立发布回滚线；③ 单变更无法合理满足（第三期等样本数周阻塞归档；第二期跨仓独立发布）。此前 r1 把「是否需要 MASTER」建立在已缩小的第一期范围上判断（先裁剪再判拆分），确认卡未提供 MASTER 选项——本版纠正。deferred 在源码中仅留痕无跟踪（结构校验 src/run/complete.js:195、advisory src/flow.js:1095、门禁文案 src/run/prompt.js:735；归档链/收据/蒸馏/handoff 零消费），用户会被迫充当跨会话项目经理；MASTER 子包进 active 清单由 checkAdmission 全链跟踪。第三期 required:false 不阻塞父包关闭/归档（src/master-status.js:665, 697），「子包后归档场景」显式支持（src/master-status.js:472），D-014 终态保护只冻结已纳入联合验收的轮次（src/master-status.js:1344）。统一验证计划有独立价值但为 C1 硬依赖、同仓同发版——作 C1 内部 Wave，不机械拆包。
故障面：MASTER 仪式成本（子包独立流程、集成分支、accept-joint/sync-main/merge-to-main）与跨仓注册——plan 期排期；C2 双账治理
退役判据：若 C2/C3 均无需独立发布与跟踪（样本评估取消、平台适配并入 C1），可收回单变更

## D-runtime-058@v1 2026-12-24-deps-gate-hash-unlink——两处修复： 1. **lockfileHash 行尾归一**（`src/worktree-deps.js`）：`lockfileHash()` 现对清单文件原始
状态：implemented
变更：2026-12-24-deps-gate-hash-unlink
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-deps-gate-hash-unlink/design.md
文件：docs/sillyspec/file-lifecycle/worktree-and-guard.md, src/run/gates.js, src/run/stage.js, src/worktree-deps.js, test/enforce-deps-gate-diagnostic.test.mjs, test/worktree-deps-provision.test.mjs
最近确认：1bdb4ca7c942b5aae5c88737a0d74216a3b6b051
理由：两处修复： 1. **lockfileHash 行尾归一**（`src/worktree-deps.js`）：`lockfileHash()` 现对清单文件原始字节做 sha256。Windows 主仓 `package-lock.json` 常是 CRLF，而 `git worktree` 检出的是 LF——同一锁文件两侧 hash 永远不同（实测 `7d77183270751ad1` vs `df22dfc542746852`）→ `checkDepsFreshness` 判 main-drift、junction 快路径不命中，被迫走 `npm ci` 慢路。修法：哈希前把换行归一（`\r\n` / `\r` → `\n`），用 latin1 逐字节 1:1 映射（不改动非换行字节、不破坏多字节 UTF-8 内容），CRLF 与 LF 形态得同一 hash，内容变化仍得不同 hash。 2. **重供给前解 worktree node_modules 链接**（`src/run/gates.js` enforceDepsGate + `src/run/stage.js` ensureDepsFreshness）：两条重供给路径在调 `provisionDeps` 前未解 worktree 的 `node_modules` junction/symlink（doctor 的 `_doctorReprovision` 已解）。`provisionDeps` 走 install 兜底（`npm ci`）时 npm 会先清 `node_modules` 目录——若它是 junction 指向主仓 `node_modules`，清理会穿透洗残主仓依赖（2026-12-24 实测：主仓 `.bin` 全空、`roadhog` 等半删）。修法：两处调用 `provisionDeps` 前复用 `worktree.js` 既有导出 `unlinkNodeModulesLinks(wtPath, meta)`（lstat 仅链接才删、win `cmd /c rmdir` / POSIX `unlinkSync` 不跟随目标，覆盖根 + `meta.depsModules` 子模块）；`in-place-fallback` 模式跳过（worktreePath 即主仓，无共享链接语义）；解链抛错 fail-loud（gates 走既有 catch 维持阻断、不调 provisionDeps；stage 记 `depsStatus=failed`），与 D-002@v1 口径一致。

## D-runtime-059@v1 2026-12-24-deps-gate-hardening——在 `2026-12-24-deps-gate-hash-unlink`（hash 行尾归一 + 两处重供给前解链）基础上补齐依赖门控剩余四处缺口： 1. **
状态：implemented
变更：2026-12-24-deps-gate-hardening
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-deps-gate-hardening/design.md
文件：src/run/gates.js, src/run/stage.js, src/worktree-deps.js, src/worktree.js, test/enforce-deps-gate-diagnostic.test.mjs, test/worktree-deps-provision.test.mjs
最近确认：966371679b8d598360ea8f8a4d00ddbfa951e90b
理由：在 `2026-12-24-deps-gate-hash-unlink`（hash 行尾归一 + 两处重供给前解链）基础上补齐依赖门控剩余四处缺口： 1. **depsError 保真 + 全文落盘**（`src/worktree-deps.js`）：`tryInstall` 的 catch 现在把 `e.stderr` 原样塞进 `depsError`——npm 的 `npm warn` 噪声有 10KB，真正错误（`npm ERR!`/`npm error`/`ETARGET`）被淹没或被截掉；且未区分超时/信号退出（`e.killed`/`e.signal` 时 `e.stderr` 全是 warn 而原因丢失）。改法：新增纯函数 `extractInstallErrorLines(raw)` 从 stdout+stderr 提炼错误行（`npm ERR!`/`npm error` 行、ETARGET/ENOTFOUND/ECONNREFUSED/EACCES/EPERM/ENOENT/notarget 等语义行，最多 5 行；无命中回退末 3 非空行）；失败时把完整输出写到 `<mainCwd>/.sillyspec/.runtime/logs/deps-install-<ts>.log`，`depsError` 改为 `命令 failed (cwd ..., 原因: exit code N | timeout after Xms | signal) : <摘要行>（完整日志: <path>）`。不再把 10KB npm warn 整段塞 meta。 2. **install 前链接自保**（`src/worktree-deps.js` `provisionDeps`）：走到 install 兜底分支时，若 `worktree/node_modules` 本身是 symlink/junction（`lstatSync().isSymbolicLink()`），fail-loud 直接返回 `depsStatus: 'failed'` + 说明（拒绝在链接上跑 install，npm 先清 node_modules 会穿透洗主仓）。纵深防御——不依赖调用方先解链（gates/stage 已在 2026-12-24-deps-gate-hash-unlink 解链，doctor 亦解链；本检查兜住未来新调用点/手工调用）。 3. **非法 depsStatus 显式报错**（`src/run/gates.js` `enforceDepsGate`）：合法值集合 `['linked','installed','n/a','failed','missing','stale']`；若 `meta.depsStatus` 非空且不在集合内（如 2026-12-24 事故中手改的 `ready`），打印 `depsStatus=<值> 非法（合法值：…）——meta.json 由 CLI 自管，勿手改；用 sillyspec worktree doctor --fix 校正` 并**跳过重供给**，走既有阻断路径 exit 1。同时把非法值带入 `blockReason`。跨仓 deps 校验的提示同样带合法值。 4. **重供给失败退避 + 上次失败原因回显**（`src/worktree-deps.js` 新增 `depsRetryCooldown(meta, nowMs?)`；`src/run/gates.js`、`src/run/stage.js`、`src/worktree.js` `_doctorReprovision` 接入）：重供给结果非 ok 时在 meta 记 `depsFailedAt`（ISO）；下次门控/入口自检读 `depsRetryCooldown`：失败后 10 分钟窗口内（`DEPS_RETRY_COOLDOWN_MS`）跳过重复 `provisionDeps`，并打印 `上次失败原因：<meta.depsError 摘要>`；窗口过或 doctor --fix 成功后恢复可重试；任何成功供给（gates/stage/doctor）清掉 `depsFailedAt` 与 `depsError`。这样一次失败不会随每轮 `--done` 连环触发 npm ci（2026-12-24 实测 02:47/02:53/03:02/03:04 四轮）。

## D-cli-entry-112@v1 人类可读阻断形态——显式点渲染固定七段结构，兜底点追加「下一步」尾块
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-005@v1
锚点：src/cli-result.js:renderBlockedHuman
最近确认：17dae4cb
理由：我的判断：显式接线点由 `renderBlockedHuman(result)` 渲染固定七段结构，原散文语义保留为「阻断原因」文本（不改门禁判定）；未迁移点由主入口兜底在原 console.error 输出后追加统一「下一步」尾块（resume_command + help 指引），不重写原文案。
故障面：既有测试断言阻断文案原句（如 flow.test 对「spec 断点未批准」的匹配）可能因渲染形态变化而红——迁移时保留关键短语或同步改断言为结构字段。

## D-runtime-060@v2 复用接线细化：depsHash 写入 meta 并入对账、身份复用 flow-state 投影、与 precomputedCommands 划界
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-005@v2
锚点：src/flow-state.js:27-41（固定字段比较，追加 depsHash 安全）;src/flow-state.js:48-63（projectVerifyPlanItem）;src/verify-plan.js:273-294（precomputedCommands）;src/run/test-ledger.js:279-301（v3 账本复用现状）
最近确认：80fe94ec
理由：我的判断（Grill A B-006/B-007/G-007、Grill B B-001/B-004 修订，用户可否决）：① depsHash 由 bindVerifyEvidenceMeta 写入 verify_plan.meta，并作为 compareVerifyEvidenceMeta 新分量——stored 缺席视为漂移（fail-closed；在途旧记录一次性失效重跑后即带 depsHash，进度库不要求历史兼容）；② itemIdentity 复用 src/flow-state.js projectVerifyPlanItem 投影（导出复用，不另写第二套字段）；③ runVerifyPlan 顺序：跨轮 reusableEvidence → 同轮 precomputedCommands → 真执行；④ codeSame 保守纳入 head（并行会话推进 HEAD 视为漂移重跑）；⑤ v3 轻量道 P2 测试账本（src/run/test-ledger.js 三键+TTL）已有复用机制，不在本变更替换其判定（范围外登记）；复潮 C4 D-002@v1（否决改实测/缓存逻辑）——复潮条件=用户 P0-3 明令+ABAC 真实反例。
supersedes：D-005@v1

## D-runtime-061@v2 问询授权态细化：三处真实渲染点在 flow.js（status/done/横幅），approval.channel 封闭集核对
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-007@v2
锚点：src/flow.js:1806（approval.channel=user-instruction）;src/flow.js:5740（approval.channel=confirm）;src/flow.js:6017-6030;src/flow.js:6266-6271;src/flow.js:6409
最近确认：80fe94ec
理由：我的判断（Grill A P1-3/B-009 修订，用户可否决）：① 三处真实渲染点均在 src/flow.js：renderArchiveBreakpointLine（flow done 尾）、横幅断点③行、flow status 输出（next_actions[].requires_user 与 requires_user=needsApproval 及人类可读「是否需要用户决策」行）——src/run/next.js 无归档 requires_user 路径，不改动；② 谓词 archiveEndAuthorized(st)=st.autopilot===true ∨ approval.channel==='user-instruction'（封闭集实测 user-instruction/confirm；confirm 为 spec 批准通道非归档授权）；③ 断点①/brainstorm 澄清/验收门/--accept-risk-gap 不动；复潮 C5 D-002@v1（否决改 wait/AskUserQuestion 判定逻辑）——复潮条件=用户 P1-2 明令。
supersedes：D-007@v1

## D-runtime-062@v1 2026-12-25-thin-managed-skip-apply——给 `flow done` 补 `--skip-apply` 旗标，打通轻量受管子包「内容已他路进集成分支」的收口死路（实证 2026-12-21-micro-
状态：implemented
变更：2026-12-25-thin-managed-skip-apply
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-thin-managed-skip-apply/design.md
文件：docs/sillyspec/file-lifecycle.md, src/run/complete-handlers.js, test/master-delivery-archive-gate.test.mjs
最近确认：d0c0720dac919272e5f08ef03a226b162a7eaa0b
理由：给 `flow done` 补 `--skip-apply` 旗标，打通轻量受管子包「内容已他路进集成分支」的收口死路（实证 2026-12-21-micro-sample-eval r1-79dad83d：apply 复用判定零前轮 fail-closed、run archive 被轻量跑道门拒、flow done 无旗标、归档被拦——四路全堵，且已签发未交付轮次毒化父包 merge 门）。 选型（两案取舍）：**不**改 apply 复用判定（r8/r9 hardened 面，放宽有伪造交付记录风险，且 P3 一致性检查要求 reusedFrom 载体链——零前轮形态需同时改写者与三门核验，爆炸半径大）；**选** flow done 侧接线——归档链 `runArchiveChain(skipApply)` 的 INTEGRATION_BRANCH 留痕路径已存在（skip-apply.record.json 随归档包），缺的只是轻量跑道的旗标入口与轮次处置。 实现三点： 1. `src/flow.js` 归档子步：解析 `--skip-apply`（已知旗标表 + cmdFlowDone 透传）；受管子包带旗标时 `runArchiveChain({ skipApply: true })` 走既有留痕，**归档链完成后**对归档目录 `cancelChildDeliveryRound`（master-status.js 既有锁内实现——expectRound 绑当轮，写 roundState='cancelled'+cancelReason）。时序不可颠倒：归档终写守卫 `verifyAndExecuteProtectedArchive` 要求 roundState='delivered'（先 cancel 会被 child_round_not_delivered 拦）。未带旗标零行为变化（仍阻断）。 2. `src/run/complete-handlers.js` 未集成阻断提示修正：现处方 `run archive --skip-apply` 对轻量跑道是被跑道门拒的死建议——改为双通道提示（轻量跑道: `flow done --skip-apply`；完整流程: `run archive --done --confirm --skip-apply`）。 3. 轮次 cancel 语义：skip-apply 归档＝「子包关闭但本轮未经正式交付」，cancelled 是唯一被联验轮检查（master-branch-ops.js:564「pending/invalidated/cancelled 跳过」）与 merge 门一致跳过的终态——与手工 cancel-child 解 C3 的处置完全同构，不发明新状态。

## D-runtime-67i8uu89@v1 2026-12-30-verify-failure-diagnosis——**问题实证**（案例 `2026-12-30-rewrite-agents-instruction-template` 二次 `flow done`，10:3
状态：implemented
变更：2026-12-30-verify-failure-diagnosis
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-verify-failure-diagnosis/design.md
文件：docs/sillyspec/file-lifecycle.md, src/run/next.js, src/run/quick-audit.js, src/verify-diagnosis.js, src/verify-plan.js, test/verify-failure-diagnosis-e2e.test.mjs, test/verify-failure-diagnosis.test.mjs
最近确认：8b73d38258bc8db75fa3f88d2c60871e638b586d
理由：**问题实证**（案例 `2026-12-30-rewrite-agents-instruction-template` 二次 `flow done`，10:36:06）：CLI 只输出 `❌ micro 验证失败（统一验证计划非全绿——任一验证项失败即阻断收口）：test（failed exit 1）`，根因实际已在 `test-result.json` 的 `output_tail`／全量输出里（`test/lint-parallel.test.mjs:22:1`、`AssertionError: lint exit 0（实际 1）`、`src/flow-draft.js: export repairDesignStructure 在其余文件中零引用`）。Agent 随后 11 次工具调用、跨约 3.5 分钟（含 1 次 120s 卡死的 `find`、1 次 TaskStop）才翻到该文件。丢失点在四处：① `verify-postcheck.js` 的判账只从全量 output 里捞 `not ok` 行（`failure_remaining`），失败块的 `location`／`error`／`expected`／`actual` 诊断全丢；② `output_tail` 只留末 4000 字符，首错落在盲区；③ `verify-plan.js` 的 evidence 只留 `logPath`/`exitCode`，把 gate 的 `failureRemaining`／失败文件等细节全丢；④ `flow.js` micro 两个失败出口只打印 `<name>（failed exit N）`，不打印失败行、证据路径、复现命令。 方案：**在采集点把 runner 已掌握的结构化失败信息抽出、归一、落盘，在首次失败输出直接呈现，并让 next/status/json 只读同源消费**——不新增命令、不改门禁强度、成功路径零改动。 1. **诊断纯函数模块**（FR-02/FR-04）：新增 `src/verify-diagnosis.js`（零 IO、零副作用，只依赖字符串与简单工具函数）： - `extractFailureEntries(output, { runnerHint })`：**扫全量输出**（非 tail），按 runner 家族解析——① Node TAP（`not ok N - name` 块 + 行内 `location:`/`error:`/`expected:`/`actual:`/`stack:`，以及 spec-style `✖ …` + `AssertionError [ERR_ASSERTION]: …` + `expected/actual` + 堆栈首帧行号）；② pytest（`FAILED path::name - msg` 汇总 + `E   …` 详解 + 断言源码行）；③ vitest/jest（`FAIL file > suite > name` / `× name` + `AssertionError: expected … to …` + `expected/received`）；④ lint（ESLint 默认格式化 `file:line:col  error  msg  rule`、tsc `file(line,col): error TSxxxx: …`、本仓 check-syntax 的 `❌ …` 汇总 + 缩进明细行）；⑤ shell 通用兜底（首条含 `Error`/`✖`/`FAILED`/`失败` 的行）。每模块产出 `{ test_name, location, error_type, message, expected, actual, root_cause, raw_excerpt }`（逐字段可缺，缺为 `null` 并登记进 `unknowns`）；`root_cause` 只取「明确同源」的证据——同失败块内 `location` 指向的断言详情、或嵌套 lint/错误输出中紧邻的明细行（如 `未引用导出 …`），不臆测。`failures_total` 计全量失败条数，条目列表截断（≤5/项），`passed_count` 取 TAP `ok N` 计数／pytest passed 汇总等。`extraction` 标注 `structured` / `heuristic` / `raw-only` 以表明可信度。 - `classifyFailureKind({ exitCode, signal, timedOut, output, error })`：`timeout` / `killed` / `no-output` / `command-not-found` / `spawn-error` / `exit-nonzero` / `unknown`。 - `redactDiagnosticText(text)`：对 token/secret/api_key/password/Bearer/URL 内凭据打码 `[REDACTED]`（只作用于新诊断字段，不改既有 `output_tail` 原文）。所有诊断字符串都过脱敏与长度截断（message/root_cause ≤200 字符，raw_excerpt ≤400 字符，紧凑换行）。 - `buildVerifyFailureDiagnosis({ change, runId, ranAt, resultPath, items, attributionHints })`：归一 `diagnosis` 结构（schema 1）：`{ schema, change, run_id, ran_at, summary, items:[{ name, kind, command, cwd, exit_code, signal, timed_out, failure_kind, extraction, failures:[…], failures_total, passed_count, log_path, result_path, reproduce_command, unknowns }], passed_items:[{ name, command, log_path }], attribution:{ verdict:'unknown', confidence:'unknown', evidence:[] } }`。**缺证据字段显式 `null` + 入 `unknowns`，不编造**；`attribution` 先固定 `unknown`（消费面按 P0-4 未来契约预留对象形态，无证据不发判断）。 - `formatVerifyFailureLines(diagnosis, { change, resumeCommand, maxFailures })`：输出人类可读的行（≤ ~12 行，先阻断项→失败用例/位置→预期/实际/根因→已通过项→证据路径+run_id→复现命令→恢复命令→归属 unknown）。**复现命令** = 失败项原始 `command`（只读直跑）；**恢复命令** = `sillyspec flow done --change <名>`（修好后的正式入口），两者分列。 - `summarizeVerifyFailure(diagnosis)`：给 flow-state 的紧凑摘要（一行 ≤400 字符 + run_id/result_path/failed_items/at），不含全量失败列表。 2. **采集点落盘**（FR-02）：`src/verify-postcheck.js` — `runOneModule` 已有全量 `output`（`outputFull` 内存态）；`runVerifyTestCheck` 的 `result.modules` 组装处失败时调用诊断抽取，`result.diagnosis` 与 `writeRunResult` 落盘的 `diagnosis` 字段写入 `test-result.json`（additive）；`runVerifyLintCheck`/`runVerifyMetricsCheck`/`runVerifyMetricsRoutesCheck` 失败 result 同法附 `diagnosis`（`persistLintResult` 并入 test-result.json 时随对象落盘）。`writeRunResult`/`persistLintResult` 落盘目录冲突时加 `-<n>` 后缀（并发会话同秒写各自结果不互覆盖；目录名仍是 `<ts>` 前缀，消费方按目录遍历不受影响）。`src/verify-plan.js` — `runShellItem` 失败时用同一 `buildVerifyFailureDiagnosis` 构造本项诊断（exitCode/signal/timedOut/error/logPath/command/cwd）；`runVerifyPlan` adapter 分支把 runner 返回的 `diagnosis` 挂到 evidence 项（仅失败项）；`src/run/quick-audit.js` 的 `verifyPlanRunnerAdapter` 把 `rec.diagnosis`/`rec.reason`/`rec.resultPath` 随返回值透传。**成功路径零变化**：成功 evidence 不增字段，`projectVerifyPlanItem` 身份投影不动（对账/meta 算法零变化），解析只在失败时执行。 3. **首次失败输出**（FR-01）：`src/flow.js` 三处失败出口统一调用渲染——micro `_failedRequired`（显式验证项失败）、micro `_failedAny`/gate fail（统一验证计划非全绿）、普通 v3 `gate.action==='fail'`（测试门 FAIL）：保留既有 `❌ …` 首行（既有测试断言的前缀不动）后追加 `formatVerifyFailureLines` 的行；同时 `writeFlowState` 写 `verify_failure` 摘要（`run_id/at/summary/failed_items/result_path`，单行紧凑）供只读消费；成功收口（micro auto tick 前 / 普通 ledger 成功）时写 `verify_failure: null` 清空。归属行统一 `归属：unknown（无归属证据）`，不做无证据判断。 4. **只读同源消费**（FR-03）：`src/run/next.js` 的 `inferChange` 在 `st.verify_failure` 存在时：`state` 缀 `（上次验证失败：<summary>）`、`next` 指向 `sillyspec flow done --change <名>`（修复后重跑；`nextCommand` 同步），既有相位判定逻辑不变；`flow status` 人类输出加「🧪 最近验证失败」段（summary/证据路径/恢复指引），`--json` 增 `verify_failure` 字段（与人类同源同一次读 flow-state，只读零写盘零重跑）；`flow done` 的验证失败出口改走 `emitFlowBlock` 带 `reasonCode`（`verify_test_failed`/`test_failed`/`verify_lint_failed`）+ `extra.verify_failure`（`--json` 时 `sillyspec_result` 与人类同源），并在 `emitFlowBlock` 上支持 `extra` 透传与 `json` 参数。查看诊断只用已有命令（`flow status` / `next` / 读 `test-result.json`），不新增子命令。 5. **文档同步**：`docs/sillyspec/file-lifecycle.md` 登记 `test-result.json` 的 `diagnosis` 字段与 `flow-state.yaml` 的 `verify_failure` 字段；命令卡/skill 若描述失败排障面，补一行指向 `flow status`/`next` 的只读摘要。 **保留不动**：所有门禁强度（required 非零、统一计划全绿、lint 归属鉴定、timeout_policy、known_failures、autopilot/审批语义）不动；`test-result.json` 既有字段语义不动（只 additive）；成功路径的 stdout 与耗时不变；`docs/prompt/` 不改（未改 `src/stages/*` 的 prompt 正文）。

## D-runtime-2ycgwq54@v1 2026-12-30-verify-input-isolation-attribution——以「基线 commit 树 + 本变更 own 交付」构造验证输入，并把「隔离执行结果 × 基线-only 对照」作为失败归属的唯一客观证据；同一归属快照贯穿选
状态：implemented
变更：2026-12-30-verify-input-isolation-attribution
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-verify-input-isolation-attribution/design.md
文件：docs/sillyspec/file-lifecycle.md, eval/replay/verify-input-replay.mjs, src/flow-state.js, src/run/gate-snapshot.js, src/run/quick-audit.js, src/run/verify-attribution.js, src/run/verify-input.js, src/verify-plan.js, src/verify-reuse.js, test/verify-attribution-e2e.test.mjs, test/verify-attribution.test.mjs, test/verify-input-isolation.test.mjs
最近确认：1e19fbd58e6fea9ec2aeda93b9c05667f81b4a39
理由：以「基线 commit 树 + 本变更 own 交付」构造验证输入，并把「隔离执行结果 × 基线-only 对照」作为失败归属的唯一客观证据；同一归属快照贯穿选测 → 验证 → 冻结 → 归档。 1. **验证输入隔离（FR-01）**：新增 `src/run/verify-input.js`。`createVerificationInput({ cwd, specBase, change, baselineCommit, files, ownership, runtimeRoot })` 用 `git worktree add --detach <tmp> <可信基线>` 取**变更可信基线树**（而非现 HEAD，HEAD 已混入并行会话提交）：默认 flow 立项 baseline；若本变更 own 提交（提交消息含 `(<变更名>`）建立在并行会话已提交代码之上，则以**最早 own 提交的父提交**为可信基线（其父链上的并行已提交代码是 own 提交的前置依赖，视为可信基线的一部分），按提交序 apply own 提交补丁到该基线，再叠加未提交 own 面（staged/unstaged own hunk 按归属快照 patchHash 过滤后 apply；未跟踪 own 文件按 own 归属拷贝；他侧未提交 hunk 丢弃）；无 own 提交时退回 flow baseline + 工作区 own hunk overlay（整文件 own 直拷；混合文件对 `baseline→工作区` 做 `-U0` 切 hunk、只保留 own 锚点的 hunk 并 `apply --unidiff-zero`；own/他侧混合 hunk 或对不上快照 → 保留基线版并记 `unseparableFiles`，相关失败判 F）。删除文件按 own 删除处理。依赖供给改 `detectDependencyLayout(cwd)` 探测**真实布局**（逐环境目录 lstat 顶层条目是否为 reparse/symlink 存储），不再以 `pnpm-lock.yaml` 存在即拒建：flat 布局直接 junction；symlink-store（pnpm）用 link-farm——快照内建真实 `node_modules` 目录，顶层包链接按 realpath 建 junction、`.pnpm`/`.bin` 整体 junction，workspace 子包 node_modules 同规则（复用 `discoverEnvDirs`）；随后在快照内做依赖解析冒烟（Node 解析 package.json 直接依赖）验证；失败记 D。`local.yaml`、变更文档、`gate_snapshot.copy/commands`、账本/清理沿用 `src/run/gate-snapshot.js` 既有机制（该模块补 `baselineCommit` 选项复用同一清理与账本契约）。 2. **客观归属（FR-02）**：新增 `src/run/verify-attribution.js`。`extractFailureSignatures({ kind, output, exitCode })` 抽取结构化失败签名（lint 归一失败行/文件，测试抽 TAP `not ok` 与 spec 失败用例名）；`compareFailureSets(baseline, subject)` 求新增/消失/相同集合；`classifyVerifyFailure({ isolated, baseline, main, drift, env })` 按固定规则出 `{ verdict, allowed, reason, evidence }`：输入漂移 → E；环境依赖异常 → D；隔离输入通过 → passed；隔离失败而基线-only 对照失败且失败签名集合覆盖、无本变更新增签名 → B（放行留痕）；隔离失败而基线通过或出现基线没有的新签名 → A（阻断）；隔离不可用回退主仓时失败 → 跑基线-only 对照，仅凭对照结果相等判 B，否则他侧文件相关失败 C 或证据不足 F，路径交集不再作为放行依据；主仓/隔离失败且对照不可执行或输出不可解析 → F。`formatAttributionLines` 渲染中文结论与恢复命令；`persistAttribution` 写 `verify-runs/<ts>/attribution.json` 并把摘要并入 `test-result.json`。 3. **漂移校验（FR-03）**：`computeVerificationFingerprint` 记录 `{ baselineCommit, ownContentSha, patchSha, selectionSha }`；隔离模式下只以**实际进入验证输入的 own 面**为指纹（并行会话提交/脏文件变化不影响），本变更文件内容变化即 E；回退主仓模式同时记录 HEAD/status，任一变化即 E；`runQuickTestLintGate` 在验证前后比对，漂移时证据作废并按 E 阻断。 4. **归属快照贯穿（FR-04）**：`flow.js` 一次 `flow done` 顶部的 `ownershipSnap` + `verifyInput` 清单摘要复用给 `attributedChangedFiles`、`resolveVerifyInferredEntries` 选测、gate 快照构造、`bindVerifyEvidenceMeta`（新增可选 `inputManifestSha` 绑定）、冻结与归档交付清单；证据 meta 绑定清单摘要，清单变化使 `planVerifyReuse` 判不可复用。 5. **接线与兼容（FR-02/06）**：`runQuickTestLintGate` 与 `verifyPlanRunnerAdapter` 新增可选 `verifyInput`；未传时保留现有 HEAD 快照/主仓回退行为（旧调用方零回归），但新流程 `flow done` 传入基线验证输入。失败路径才跑基线-only 对照（绿灯路径不增加运行次数）；结果经 `gate.attribution` 回流 `flow.js` 渲染与落盘，`flow status` 读取最近 `attribution.json` 摘要展示。`extractLintFailureFiles` 修正行尾冒号导致的文件提取遗漏（原案例 `src/flow-validity.js:` 提取为空）。独立 pre-push/CI 全量门保持原样。 **候选方案比较**：① 复用会话专属 worktree——只覆盖 execute 工作流、共享主仓 in-place 会话无 worktree，且不解决基线后并行提交混入；② `pnpm install` 重建隔离依赖——成本高、离线易失败、平台靠 store 大；③ 仅靠路径交集归属——当前实现，已被原案例证明会误放/误拦且约束不了 agent 改白名单；④ 采用方案（基线+own 补丁快照 + 真实布局依赖供给 + 基线对照归属），优点是正确性有客观对照、绿路零额外成本、复用现有快照账本/清理/本地轻量机制，代价是失败路径多一次对照运行（仅失败时）。 **8c9c9829 专项复核与处置**：`src/flow-validity.js` 导出 `DECLARATION_HEADING` / `protocolOf` 属 P0-2 变更 `2026-12-30-closure-no-rework-on-declaration-drift` 的交付（该变更 design 第 12 行声明 flow-validity.js；两导出当前仅同文件使用并在 default export 暴露，无跨文件引用）；`test/check-syntax.mjs` 两条白名单是 `rewrite-agents-instruction-template` 为解阻全仓死码门的越界修改，并非该变更交付。三个 module-map 路径（`flow-validity.js` / `flow-reconcile.js` 属 P0-2，`flow-start-preflight.js` 属 P1-3 `2026-12-30-init-and-spec-experience-p1-3` design 声明）内容正确但归错了账号。处置建议：不整体回滚 8c9c9829（会破坏当前 lint 且可能覆盖后续修改）；白名单两条由 P0-2 处置（接线引用或去 export）后删除，不得保留为长恢；module-map 三行保留内容，在 P0-2/P1-3 执行记录中补归属说明；本变更以验证隔离与客观归属根除同类「为解阻改他侧白名单」的需求。

## D-runtime-1th4wp44@v1 2026-12-30-verify-input-ts-js-specifier——在 `src/run/verify-input.js` 的 `resolveLocalDependencyCandidates` 中补 TS NodeNext
状态：implemented
变更：2026-12-30-verify-input-ts-js-specifier
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-verify-input-ts-js-specifier/design.md
文件：src/run/verify-input.js, test/verify-input-isolation.test.mjs
最近确认：42fecefb1883b2164307490e730423c2474aaf04
理由：在 `src/run/verify-input.js` 的 `resolveLocalDependencyCandidates` 中补 TS NodeNext 扩展名映射：取 normalized base 的扩展名，若为 `.js`/`.jsx`/`.mjs`/`.cjs`，先按映射表（`.js`→`.ts/.tsx/.mts/.cts/.d.ts`、`.jsx`→`.tsx`、`.mjs`→`.mts`、`.cjs`→`.cts`）生成去掉原扩展名后的 TS 候选并排在前面，再追加既有 `LOCAL_DEP_SUFFIXES` 字面候选（含原 `.js` 路径）；`LOCAL_DEP_SUFFIXES` 补 `/index.ts`、`/index.tsx`。候选经 `normalizeRelPath` 归一、去重保序；`closeOwnLocalDependencies` 的 snapshot→head→worktree 查找、递归传递依赖与 fail-closed（全部候选不存在才 unresolved→D）逻辑不变。新增两个隔离闭包回归用例覆盖 TS 映射与 `.js` 字面回退。

## D-runtime-1uqsjpnm@v1 七项外部核查独立复现结论与归因
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-001@v1
锚点：src/run/next.js:386
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「我的判断（2026-12-30 正常权限环境只读复现，样本=平台仓 2026-12-28-multimachine-reliability-managed r2）：①next 摘要『8 个未启动』但明细有 T4 轻量进行中——复现，真实实现缺陷（src/run/next.js:386 `total=requiredUndelivered.length` 文案写『未启动』，未交付≠未启动）；②master status 将 brainstorm in-progress 的 P2/T1/T2/T3 标 skeleton——复现，真实实现缺陷（src/master-status.js:605 isChildBrainstormIncomplete 把 brainstorm 非 completed 一律判骨架，lifecycle 判定复用准入门判据）；③P1/T0 已归档——复现，行为正确（lifecycle=archived delivered=true）；④P3/T5 未启动——复现，行为正确但 T5 附加 identity_conflict:dir_missing 噪声（未启动子包无目录是常态非冲突，src/master-status.js:294）；⑤ready 含已启动 T4——复现，语义表达缺陷（ready 真实语义=child-start 准入允许，src/master-cli.js:542，被误读为『应新开会话』）；⑥readyForExecute=[] 与设计并行不冲突——复现，行为正确（execute 准入+codeAvailable 合取，设计阶段自然不满足）；⑦EPERM/进度库访问失败——正常权限环境全部命令成功，归因外部执行环境限制，但工具对读取失败 catch→null→skeleton（src/master-status.js:69 readProgressFacts 四种 null 不分）会把环境限制放大成错误『骨架』结论，缺 unknown 态是真实实现缺陷。跨仓读取（r14 归集）工作正常，progress 字段正确来自归属仓。」
故障面：复现样本为活的 MASTER（用户 12-30 冻结设计续跑），若用户后续推进子包，行号与状态可能漂移——设计以机制定性为准，不以样本瞬时值为准。

## D-runtime-5oyaiq2b@v1 复用 next.js 单源与四类结构化字段，不另造命令体系
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-003@v1
锚点：src/run/next.js:125
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「用户硬约束：优先兼容现有 JSON 契约，能够通过现有字段和少量扩展解决的，不另造新的命令体系。既有机制已确立 next.js 为受管目标状态评估单源（changeKind/allowedActions/preconditions/masterCoordinationRequired 四类结构化字段），且 src/handoff.js:169 对受管变更已复用 detectNextStep——handoff 与 next 天然同源。统一状态语义落在既有 master status --json 增量字段 + next.js 单源评估上。」

## D-core-engine-1uyg5h16@v1 方案选定：判定下沉单源 + phase 正交字段（方案 A）
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-004@v1
锚点：src/master-status.js:605
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「用户选定方案 A：在 src/master-status.js 新增互斥 10 态 phase 判定（skeleton_pending/brainstorming/planning/plan_completed/executing/flow_in_progress/delivered/archived/cancelled/unknown），输入=既有 inspectChild 事实，readProgressFacts 拆分读取失败原因；lifecycle 既有 7 态枚举与值不变（平台消费契约零破坏），phase 为 additive 新字段；门禁判据（isChildBrainstormIncomplete 准入消费）原样不动，仅展示语义拆分；next 摘要计数按 phase 分桶、明细文案按 phase 出、handoff 自动同源。」
故障面：phase 与 lifecycle 双枚举并存，消费方需理解两轴关系（lifecycle=交付/生命周期轴，phase=流程阶段轴）——接口文档必须写明映射表。
退役判据：若未来平台消费面全部切换到 phase 且 lifecycle 无消费者，可评估合并单字段（需单独变更证明）。

## D-runtime-601kfs6p@v1 2026-12-30-verify-snapshot-semantics-v2——（v2 修订版：按评审意见推翻 v1 的「先验排除他侧新增文件 + 按失败位置 foreignFace 判 C」两条，改为「全量 HEAD 主干 + rever
状态：implemented
变更：2026-12-30-verify-snapshot-semantics-v2
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-verify-snapshot-semantics-v2/design.md
文件：docs/sillyspec/file-lifecycle.md, src/run/quick-audit.js, src/run/verify-attribution.js, src/run/verify-input.js, test/verify-attribution-e2e.test.mjs, test/verify-attribution.test.mjs, test/verify-input-head-main.test.mjs, test/verify-input-isolation.test.mjs, test/verify-input-time-closure.test.mjs
最近确认：0e503f3c2e0eb81f4193fb2e9cb24258bc65f67d
理由：（v2 修订版：按评审意见推翻 v1 的「先验排除他侧新增文件 + 按失败位置 foreignFace 判 C」两条，改为「全量 HEAD 主干 + revert-own 因果对照 + ownership 不可判定 fail-closed」。） 1. **快照主干 = HEAD 最终态**（`files` 非空）：`git worktree add --detach <tmp> <headSha>`，`headSha` 在入口一次 `rev-parse HEAD` 固化后全程使用（后续 diff/show/worktree 一律用该 sha，不受构建期间主仓变化影响）。own 已提交交付、他侧对既有文件的修改、他侧新增文件、重命名/删除结果一律按 HEAD 最终态进入快照——**不做先验排除**（复核结论见「复核 2」）；P1-2「own 注释刷新最终态」需求消失。删除 `overlayOwnFileWithBaseline` 与 own 提交逐文件物化循环（HEAD 已含）。 2. **未提交 own 改动以 HEAD 为基叠加 + ownership 不可判定 fail-closed**（复核 4）： - 有 ownership 且该文件有 hunks → 既有 `overlayUncommittedOwnChanges`（`git diff HEAD -- file` 与 ownership staged/unstaged patchHash 基准一致；own hunk 生效、他侧 hunk 剔除、混合/失配记 `unseparableFiles` 保持 HEAD 版）。 - 无 hunks 但文件级 `attribution === 'own'`（如 degraded 大文件）→ 允许工作区整文件拷贝（有归属证据）。 - 文件级 `attribution === 'foreign'` → 不叠加（保持 HEAD，他侧未提交改动不进快照）。 - **ownership 缺失 / 文件无条目 / `attribution === 'ambiguous'`，且已跟踪文件工作区与 HEAD 有差异 → fail-closed 返回 D**（禁止整文件拷贝静默带入无法归属的工作区改动，也避免假绿：own 未提交改动未被验证）；HEAD 不存在的 untracked 新文件，仅在属于 `files` 声明面且无 foreign 证据时拷贝（新增归属明确）。 - own 提交已触及且无 ownership 证据的文件 → 保持 HEAD 版（不读工作区）。 3. **他侧半成品污染改由 revert-own 因果对照解决（替代先验排除 + 位置归因）**（复核 1/2）： - `createVerificationInput({ ..., revertOwn: true })` 构造「revert-own 隔离对照」：同 HEAD 锚点（他侧内容全保留），把 own 提交触及的文件还原为 `base` 版本（`git show base:<f>`；base 无该文件则删除），**不**应用任何未提交 own overlay；依赖供给/测试种子/依赖闭包同 subject 口径。返回 `snapshotMode: 'revert-own'`。 - quick-audit 仅在隔离失败且基线对照存在新增签名（原判 A 候选）时构建并执行该对照（重跑与 subject 相同的失败命令，仅失败路径）。 - `classifyVerifyFailure` 隔离分支：baseline 通过（或 baseline 失败且 `added>0`）→ 若 `revertOwn` 为 `failed`、可解析、**subject 全部失败签名均为可定位签名**（带 `文件 :: 消息` 的 lint 类签名；`test:` 仅用例名签名不算——同一用例名可因缺符号/断言差异等不同原因失败，不足以作因果证据）且 `compareFailureSets(revertOwn, subjSigs).added.length === 0`（对照覆盖 subject 全部失败签名）→ **C**（allowed=true 留痕）；revertOwn passed、不覆盖（含新增）、含 test 签名、不可解析或不可用 → 保持 **A** 阻断。**废弃 foreignFace 位置规则**（失败位置 ≠ 失败原因）。 4. **基线-only 对照**（`files: []`）：保持既有 base 树 worktree + 时间/测试闭包 + 依赖闭包；不套 HEAD 主干与 revert 规则。 5. **验证输入指纹/manifest 完整化**（复核 3）：`createVerificationInput` 返回 `inputManifest` 对象与 `manifestSha` = sha256(规范化 JSON)，覆盖 `{ v:2, snapshotMode, base, headSha, headTreeSha, baseTreeSha?, mutated: [{path, sha256|'<deleted>'}](own 面 overlay 结果 + 依赖闭包写入), selection: { changeName, unseparableFiles } }`。`headTreeSha = git rev-parse <headSha>^{tree}`（O(1) 给出实际参与验证的 HEAD 全部文件内容摘要）；任何输入分量变化 → `manifestSha` 变化（失效契约）。**不动** `flow.js` 的 `computeInputManifestSha` 与 `computeVerificationFingerprint`/`verify-reuse`/`verify-plan` 的既有契约（与 P0-10 协作面加法兼容）。quick-audit 的 `fpBefore/fpAfter` 隔离模式在 `selection` 中带 `snapshotMode/headTreeSha/closureDigests`，并保留既有 liveOwnFiles 漂移检测。 6. `createVerificationInput` 返回纯加法新增：`snapshotMode: 'head-main'|'baseline-only'|'revert-own'`、`inputManifest`、`manifestSha`（**改口径**：含上述完整分量，仍为 hex），原字段 `ok/snapshotRoot/cleanup/baselineCommit/files/unseparableFiles/layout/changeName/dependencyClosure` 不变。`classifyVerifyFailure` 输入结构**不变**（复用既有 `revertOwn` 入参字段，把逻辑扩到隔离分支）。

## D-runtime-2dx2gjtp@v1 2026-12-30-verify-snapshot-face-sync——背景（P2 收口 `2026-12-30-clean-expired-pending-whitelist` 实测）：`flow done` 的文件面 `chan
状态：implemented
变更：2026-12-30-verify-snapshot-face-sync
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-verify-snapshot-face-sync/design.md
文件：docs/sillyspec/file-lifecycle.md, src/run/quick-audit.js, src/run/verify-input.js, test/verify-attribution-e2e.test.mjs, test/verify-input-head-main.test.mjs
最近确认：be42568c7db8af2199c7cc147559e6d1001ca436
理由：背景（P2 收口 `2026-12-30-clean-expired-pending-whitelist` 实测）：`flow done` 的文件面 `changedFiles` 来自 `changedFilesSinceBaseline`（基线..HEAD diff ∪ 全工作区 git status），会把并行会话的未提交/untracked 文件（如 `test/master-status-consistency.test.mjs`、`src/master-status.js`）一并带入本变更文件面： - 隔离快照（HEAD 主干）的未提交 own 面拷贝把「他侧 untracked 测试」拷入快照； - `runVerifyTestCheck` 以 `files` 为 `faceOverride/restrictFiles` 做动态选测 → 把他侧 untracked 测试/他侧未提交 src 命中进 `deps(auto-js)` 子集； - 该测试导入他侧未提交的 src 新导出（快照内只有 HEAD 版 src，缺该导出）→ 快照内测试 SyntaxError → 误判 A（本变更引入）。 修法（两处同源 + 一处过滤）： 1. `src/run/verify-input.js` 的 `createVerificationInput`（HEAD 主干）以 **ownership 证据**界定 own 文件面： - `ownEvidence(fe) = fe.declared === true || fe.attribution === 'own' || hunks.some(h => h.attribution === 'own' || h.anchorOwnership 含 'own')`； - 当 `ownership` 提供且 `files` 条目在 ownership 中 `declared === false` 且无 own 证据 → 判「非 own 脏扫文件」：从 own 面（`ownFiles`）剔除、不 overlay、不触发 D、记入新增返回字段 `skippedForeignFiles`；返回的 `files` 只含过滤后的 own 面； - untracked（HEAD 无该路径）拷贝条件收紧：仅「own 证据」或 `ownership == null`（旧/测试调用）时拷入；`declared === false` 且无 own 证据禁止拷入（记 skippedForeignFiles）。 - `declared` 字段缺失（手工夹具/旧快照）或 `ownership` 缺失 → 保持既有判定（fail-closed D / hunk 过滤 / untracked 拷贝均不回归）。 2. `src/run/quick-audit.js` 的 `runQuickTestLintGate`：隔离快照（`vi.ok`）后记 `gateFaceFiles = Array.isArray(vi.files) && vi.files.length > 0 ? vi.files : files`；`runVerifyTestCheck` 的各调用点（subject 两条含主仓复跑、基线-only 对照、revert-own 对照）的 `faceOverride`/`restrictFiles` 改用 `gateFaceFiles` —— 动态测试子集/测试文件面与实际快照输入同源。`isolation` 对象增 `skippedForeignFiles`（加法）。

## D-runtime-1m3sp0u1@v1 2026-12-30-verify-freeze-dirty-hunk-own——背景：P0-9 fail-closed 后（`21f0ca34`/`f8634872`），`flow done --freeze-dirty` 的合法收口被阻断
状态：implemented
变更：2026-12-30-verify-freeze-dirty-hunk-own
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-verify-freeze-dirty-hunk-own/design.md
文件：docs/sillyspec/file-lifecycle.md, src/flow.js, src/run/quick-audit.js, src/run/verify-input.js, test/verify-input-head-main.test.mjs
最近确认：d979f0d0a8470bfc3d0908f1ecc5105ecc080acd
理由：背景：P0-9 fail-closed 后（`21f0ca34`/`f8634872`），`flow done --freeze-dirty` 的合法收口被阻断——`resolveChangeOwnership` 在 flow done 入口早于 `freeze_dirty` 记录（patch 步才写 flow-state）解析，故显式声明的脏工作区 hunk 归属为 `ambiguous`（无 own 锚/claim，`matchFreezeDirty` 尚未命中）→ `createVerificationInput` 的 ambiguous hunk 分支返回 D。`test/micro-independent-repro.test.mjs`「P0-2 反例：--freeze-dirty 冻结补丁必须包含被验证的脏工作区内容，重放可复现」因此变红（被注册进 local.yaml known_failures）。 修法（小范围、纯加法）：把「`--freeze-dirty` 显式声明」作为 own 证据传入隔离快照构建—— 1. `src/run/verify-input.js`：`createVerificationInput` 增可选入参 `freezeDirty = false`；`overlayUncommittedOwnChanges` 增 `treatAmbiguousAsOwn` 开关，hunk 分类中归属 `ambiguous`（`!hasOwn && attribution !== 'foreign'`）在开关为真时并入 `ownHashes`（与 own hunk 按同一 patchHash 匹配/apply 路径叠加）；明确 `foreign` hunk 仍入 `dropHashes`。未传 `freezeDirty` 时保持 `ambiguousHashes → 返回 { ambiguous: true } → 调用方 D`（P0-9 语义不变）。 2. `src/run/quick-audit.js`：隔离主体 `createVerificationInput` 调用透传 `freezeDirty: verifyInput.freezeDirty === true`（基线-only / revert-own 对照不传）。 3. `src/flow.js`：micro 与 v3 两处 `verifyInput: { baselineCommit, ownership }` 增 `freezeDirty: freezeDirty === true`（cmdFlowDone 的 freezeDirty 形参；`--freeze-dirty` 经既有参数解析传入）。

## D-runtime-4pyoy0wc@v1 2026-12-30-closeout-verify-cost——调查修正（2026-12-30 实测）：协调侧推断的「快照构建 ~224s」不成立——本仓 `createVerificationInput` 完整构建实测 8
状态：implemented
变更：2026-12-30-closeout-verify-cost
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-closeout-verify-cost/design.md
文件：docs/sillyspec/file-lifecycle.md, src/close-trace.js, src/run/baseline-control-cache.js, src/run/link-farm-cache.js, src/run/quick-audit.js, src/run/verify-attribution.js, src/run/verify-input.js, test/closeout-verify-cost.test.mjs, test/verify-attribution-e2e.test.mjs
最近确认：1ef61ab096886e088e6d45ee5654e8aa10a486b3
理由：调查修正（2026-12-30 实测）：协调侧推断的「快照构建 ~224s」不成立——本仓 `createVerificationInput` 完整构建实测 8.5s（link-farm 顶层 46 条目全实体目录，junction 创建非瓶颈）；491s 轮（verify-runs/20261230132257 + trace）的真实构成是 subject test 204s + **基线 test 对照整轮重跑 ~200s**（基线本身测试红 6 签名）+ lint 15s + 三次快照构建。三板斧照做但收益归因如实：lint 先行省「必死轮的 test + 基线 test 对照」（~400s），基线对照缓存省「基线不变的多轮重跑」（~200s/轮），link-farm 缓存省每轮 3 次构建的重复成本（并发竞争下更大），分段计时让下次归因不再靠反推。 1. **link-farm 缓存**（新模块 `src/run/link-farm-cache.js` + `src/run/verify-input.js` 接线）：`materializeEnvironmentDirs` 的 symlink-store 分支改为「先查缓存」。缓存 key = sha256(仓根 realpath + 环境目录 rel + lockfile 内容 sha + package.json 依赖段 sha + 顶层条目名列表 sha + 布局种类)；缓存根 `<runtimeRoot>/cache/link-farm/`（runtimeRoot 不可用回退 `tmpdir()/sillyspec-linkfarm-cache/`），条目 `<key16>/` 目录 + 旁证 `<key16>.json` 元数据（条目清单、构建时间）。命中且校验通过（条目数一致 + 抽样 ≤8 条 lstat 存在性）→ 对缓存目录整体 `symlinkSync(cacheDir, dst, 'junction')` 一次复用——link-farm 内部 junction 均指向主仓 realpath（绝对路径），跨快照根有效，与现行每轮新建的运行时行为一致。miss/校验失败 → 废弃旧条目，在 `<key16>.tmp-<pid>-<rand>` 按现行逐条逻辑构建，成功后 rename 原子落位；rename 失败（并发同 key 已落位）→ 校验落位者复用，校验不过则回退现行「直接在快照内建」路径。顺带清理超 7 天且 key ≠ 当前 key 的旧条目（best-effort）。flat/venv 整体 junction、依赖解析冒烟、D 类 fail-closed 全部不变；`SILLYSPEC_LINKFARM_CACHE=off` 显式关闭回退逐字原行为。 2. **lint 先行 fail-fast**（`src/run/quick-audit.js` + `src/run/verify-attribution.js` 新增 `mergeKindAttributions`）：仅 `verifyInput` 归属路径且非 precomputedRoles 时调整顺序——快照构建后先跑 lint（含快照超时回退主仓）；lint 通过/skipped → 按原样跑 test（test 失败走 test-only 归属）；lint 失败 → 先做 lint-only 归属（基线-only lint 对照 + revert-own lint 对照，条件与现行相同），verdict A/D/E/F → **短路**：不执行 test、不执行基线 test 对照，failed=['lint']，attribution 照常落盘打印（完整失败输出保留），metrics 侧门同样跳过并留痕；verdict B/C → lint 记 attributionAllowed 后 test 照常执行，test 失败再做 test-only 归属。两 kind 归属经 `mergeKindAttributions` 合并成单一 attribution（任一不允许 → 整体不允许取该 verdict；全部允许 → 取非 passed 者）；因失败签名天然带 kind 前缀（lint `file :: msg`、test `test:name`），分 kind 集合差分的合并判定与原合并集合差分等价（B↔各 kind added=0；A↔任一 kind 有新增；C 的可定位性要求按 kind 独立判定——原版 test: 签名只阻止 revert-own 作因果证据，分 kind 后 test kind 仍保持 A 阻断，整体结论不变）。`classifyVerifyFailure` 纯函数零改动。 3. **基线对照缓存**（新模块 `src/run/baseline-control-cache.js` + quick-audit 接线）：归属段的基线-only 对照执行前先查缓存。key = sha256(base tree sha + 对照 kind 集合 + 各 kind 实际命令 + gateFaceFiles 摘要 + local.yaml 全文 sha + lockfile sha)；存 `<runtimeRoot>/cache/baseline-control/<key16>.json`（值 = `{status, signatures, parseable, reason, ranAt, durationMs, parts}`）。命中 → 直接作为 baselineInfo（不建快照不跑命令），evidence 记 `baselineCache: hit`；miss → 真跑后写入（仅 passed 或 failed 且 parseable；unavailable/F 不缓存），写入 fail-open。revert-own 不缓存。TTL 7 天清理（best-effort）。关闭开关 `SILLYSPEC_BASELINE_CONTROL_CACHE=off`。 4. **分段计时**（`src/close-trace.js` + quick-audit）：gate 内部计时 `snapshotBuildMs`（含 link-farm 缓存 hit/miss）、`testMs`、`lintMs`、`baselineControlMs`、`revertOwnMs`、`metricsMs`，挂 gate 返回对象 `timing` 字段并打一行 CLI 摘要；`close-trace.js` 增模块级上报通道 `noteVerifyTiming(name, durMs, meta)` / `noteVerifyCache(name, status, reason)`（pending 队列，上限 200 条裁剪），`startCloseTrace` 的 flush 把队列收进 `waits`/`caches` 后清空——quick-audit 直接上报，**src/flow.js 零改动**（该文件有并行变更在途 hunk）。

## D-runtime-2my1gd6u@v1 2026-12-31-accept-dirty-gap-verify-isolation——根因：`--accept-dirty-gap` 的签收写盘在 patch 子步（`src/flow.js` 冻结门 ~5110 行），而 ledger 子步先于
状态：implemented
变更：2026-12-31-accept-dirty-gap-verify-isolation
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-31-accept-dirty-gap-verify-isolation/design.md
文件：docs/sillyspec/file-lifecycle.md, src/run/explicit-attribution.js, src/run/quick-audit.js, src/run/verify-input.js, test/verify-input-head-main.test.mjs
最近确认：8ba73461b049f1e34aa4b209dd9c296a228542df
理由：根因：`--accept-dirty-gap` 的签收写盘在 patch 子步（`src/flow.js` 冻结门 ~5110 行），而 ledger 子步先于 patch 执行——其「验证输入隔离」快照构建（`createVerificationInput`）对 own 面内的工作区 dirty 文件按 ownership 快照归类 hunk：无 own 锚/claim 的 dirty hunk 归属 `ambiguous` → `overlayUncommittedOwnChanges` 返回 `{ ambiguous: true }` → 直接 fail-closed 返回 D（「无法判定工作区改动的归属（ownership hunks ambiguous）」），`flow done` 断在 ledger、签收流程走不到。`--freeze-dirty` 已有 `treatAmbiguousAsOwn` 通路（2026-12-30-verify-freeze-dirty-hunk-own），但两者语义相反：freeze-dirty 把未提交内容**纳入**交付与验证；accept-dirty-gap 把 dirty 缺口**排除**出交付与验证（验证对象须与最终冻结交付内容一致）。 修法（与 freeze-dirty 对称的最小加法——「排除面」）： 1. `src/run/verify-input.js`：`createVerificationInput` 增可选入参 `acceptedGapFiles = []`（路径集合，经 `normalizeRelPath` 归一化）；在 `useHeadMain` 的 ownFaceSet 循环**最前**（untracked 拷贝 / hunk overlay / ambiguous 判定之前）对命中文件 `continue`——保持 HEAD（已提交）内容进快照，不叠加未提交改动、不拷贝 untracked、不触发 ambiguous D。缺省空集时行为与现状逐字一致（未签收 ambiguous 仍 D）。`useRevertOwn` 分支不涉及。 2. `src/run/quick-audit.js`：隔离主体与 revert-own 对照的 `createVerificationInput` 调用透传 `acceptedGapFiles`（基线-only 对照 `files: []` 本不触发 ambiguous，不传）。 3. `src/run/explicit-attribution.js`：`attributeExplicitVerifyFailure` 增可选 `acceptedGapFiles` 并透传入 `createInput`（显式 shell 项失败归属的 subject' 快照同口径）。 4. `src/flow.js`：函数级 `_preflightDirtyWarned`（micro 分支内预检与既有预检块两处从 `pre.face.dirtyWarned` 记录——与 patch 门 `collectFreezeFiles` 同源）；`_acceptedGapFilesForVerify = st.accept_dirty_gap.files ∪ (acceptDirtyGap ? _preflightDirtyWarned : [])`（已持久化签收面 ∪ 本轮将签收面）；micro/v3 两处 `verifyInput` 与 `attributeExplicitVerifyFailure` 调用点附带该路径集。 5. 签收时效不在 verify-input 判：E8-A「已签收文件在验证执行期再改」由 patch 子步既有签名漂移重解析（content 分量）+ `acceptedGapCovers` 三元锚点覆盖门权威阻断；verify-input 只负责「这些路径的未提交内容不进快照」。`.sillyspec/local.yaml`（本机 gitignore，不入库）同步移除 5 条 known_failures 临时豁免与注释。

## D-runtime-29n43qbo@v1 2026-12-31-verify-own-test-attribution-guard——根因（两个独立临时仓复现，HEAD 26908358）：基线-only 对照以 `createVerificationInput({ files: [], ow
状态：implemented
变更：2026-12-31-verify-own-test-attribution-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-31-verify-own-test-attribution-guard/design.md
文件：src/run/baseline-control-cache.js, src/run/explicit-attribution.js, src/run/quick-audit.js, src/run/verify-attribution.js, src/run/verify-input.js, test/_master-e2e-harness.mjs, test/master-lifecycle-e2e.test.mjs, test/verify-attribution.test.mjs, test/verify-own-test-attribution-guard.test.mjs
最近确认：f3800b4b78bf15012d1a696bfe34182de68f8f6f
理由：根因（两个独立临时仓复现，HEAD 26908358）：基线-only 对照以 `createVerificationInput({ files: [], ownership: null })` 构建，`overlayHeadForeignClosure` 的 ownTouched/ownFilesSet 均为空集，于是把 `base..HEAD` 中**本变更 own 提交触及的测试文件当作他侧测试拷入基线快照**，`closeOwnLocalDependencies` 再以它为种子补入 own src；本变更新增的验收测试在基线对照同名失败 → `compareFailureSets` added=0 → `classifyVerifyFailure` 判 B 放行 → 错实现拿 PASS 归档回执。叠加两处签名缺陷：`✖ (.+)` 正则把 `✖ failing tests:` 汇总行抽成 `test:failing tests:` 噪声签名；`test:<用例名>` 无文件维度。 方案三层叠加（根因修 + 归属守卫 + 编排透传）： 1. **根因修 `src/run/verify-input.js`**：`createVerificationInput` 新增可选入参 `excludeOwnFiles`；baseline-only 模式下 own 排除集 = `excludeOwnFiles` ∪ `collectOwnCommits(changeName)` 推导的 own 提交触及集（内聚兜底：调用方未传时按提交消息 `(changeName` 识别）。`overlayHeadForeignClosure` 排除该集合——own 新增测试不拷入、own 修改的既有测试保持 base 版本；**他侧测试仍按 HEAD 补入**（不弱化 P0-7 时间闭包、不制造他侧测试缺失的假 A）。依赖闭包不 block own 路径（他侧测试 import own 新增模块时仍须补入，否则 unresolved 假 D），但把实际写入快照的 own 面文件记入返回值 `ownContamination` 供守卫兜底。 2. **归属守卫 `src/run/verify-attribution.js`**：`extractFailureSignatures(kind=test)` 过滤 reporter 汇总噪声行（`✖ failing tests:` / `passing tests:` / `tests N` / `pass N` / `fail N` / `duration_ms` 等），并追踪输出的文件上下文（TAP `# Subtest: <file>`、node≥22 spec `test at <file>:l:c` 与 `<file>:` 裸文件行、`▶ <file>`、jest `FAIL <file>`、pytest `FAILED <file>::<case>`）→ 新增返回字段 `located: [{signature, file}]`；**签名本体 `test:<用例名>` 格式不变**（既有 attribution.json / known_failures / 缓存兼容）。`classifyVerifyFailure` 新增可选入参 `ownTestFiles` / `baselineOwnFiles`：subject 失败签名可定位到 own 面测试文件 → 无论基线是否同名失败、无论 revert-own 结果，不得判 B/C，改判 A（本变更交付面测试未通过——交付未达成）；基线对照快照混入 own 测试文件且 subject 签名不可定位 → F 阻断（禁伪绿）。D/E 优先级、passed、无 located/无 ownTestFiles 的旧调用零行为变化。 3. **编排透传 `src/run/quick-audit.js` / `src/run/explicit-attribution.js`**：基线-only 对照调用传 `excludeOwnFiles: files`；`classifyVerifyFailure` 传 `ownTestFiles`（own 面中 test-like 路径）与 `baselineOwnFiles`（来自 `ownContamination`）；`testFailureSignatures` / `infoOf` 透传 `located`。`src/run/baseline-control-cache.js` CACHE_VERSION 1→2：key 虽含 own 面摘要，但修前写入的同 key 条目是「含 own 测试污染」的基线结果，升版令其自然 miss。 为什么不只改签名或只停拷入：签名带文件维度单独无法阻止 added=0（own 测试两侧同名同文件仍「相同」）；只停拷入覆盖不了 own 提交消息缺变更名 token 的情形；守卫层独立于对照构建，任一层失效另一层仍阻断。

## D-sync-0hzoetfi@v1 Design Grill 修正——护栏/runtime-paths/take-platform 来源/冲突映射/下载断言口径
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-013@v1
锚点：src/spec-sync.js:376
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：① computeClientOps 复制两道 fail-closed 护栏（空树/`changes/` 整删，src/spec-sync.js:376-398）；② 新状态文件登记入 runtime-paths.js 的 RUNTIME_STATE_SINGLETONS，损坏备份入 TEMP_PATTERNS；③ take-platform 的确认条目 hash 取落盘内容哈希、version 优先取冲突记录 server_versions[path] 缺失记 null 由 manifest 比较补全；④ 冲突记录沿用既有 server_versions，追加 common_baseline/local_hashes/server_hashes 映射，单条 buildConflictEntry 按 path 聚合；⑤ 「下载」验收=remote-only follower/both-same 收敛/take-platform 基线前移，不新增 spec-sync 写盘下载路径。
