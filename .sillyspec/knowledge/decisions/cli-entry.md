# 决策知识 — cli-entry

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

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

## D-cli-entry-004@v1 : 方案A——独立 CLI + archive 步骤自动生成双入口
状态：implemented
变更：2026-09-07-ir-stage-p3d
原编号：D-002@v1
锚点：未记录
最近确认：f4db7c9
理由：预授权抉择：sillyspec delta --change <名> 独立命令（幂等可复跑）+ archive「确认归档」步自动调用（产物随归档目录保存）。四源聚合：reconcile-result.json（最新 verify-runs 取）+ verify-facts.json + module-map 归属推导 + decisions.md 条目（distill 口径当前版本）。md 输出（Before=变更前模块状态摘要/Delta=文件×模块×差集/After=建议动作）。

## D-cli-entry-001@v1 : 基线=execute 启动时幂等快照（首次落盘不覆盖），增删=归档时 delta 第五源
状态：implemented
变更：2026-09-07-endpoint-baseline
原编号：D-001@v1
锚点：未记录
最近确认：99d255c
理由：用户指令立项（P3d 多次提示）。采集：sillyspec endpoints baseline --change <名>（幂等——已存在不覆盖，首次跑=变更前状态基线）落 .runtime/endpoint-baselines/<change>.json（endpoints[] method/path/source + baseCommit + generatedAt）；execute Step 3（worktree 确认步）prompt 指引 agent 跑一次（对齐 verify-probes --init 先例）。消费：归档时 archive-delta 增第五源——endpoint-extractor 现算当前端点集 × 基线 → diffEndpointSets 纯函数（added/removed）→ delta.md「端点增删」节（替代 P3d 的「独立立项提示」条件行）。provider 产物 endpoints.json 不动（contract-matrix 零改动）。

## D-cli-entry-005@v1 : 架构 = 纯函数单一真相 + 独立命令随时查 + 阶段点薄注入
状态：implemented
变更：2026-09-10-change-scope-audit
原编号：D-003@v1
锚点：未记录
最近确认：3f22d6b
理由：用户提议「独立一个参数或者命令去展示，可以随时查看」。三层：computeChangeScopeAudit 纯函数（单一真相）；sillyspec scope-audit 命令（人类可读 + --json）；execute --done / verify --done / archive --confirm 三处薄注入调同一函数。对齐 verify-probes / module-impact 已验证的「纯函数 + 命令 + 阶段集成」三层模式。

## D-cli-entry-007@v1 scope-audit 命令增强为门禁画像独立出口（表格 + --json，可重放）
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-008@v1
锚点：未记录
最近确认：e84bc89
理由：用户 2026-09-14 指定（设计确认轮顺带需求）：现有 `sillyspec scope-audit --change <变更名或quick会话id>` 增强为画像出口——表格与 `--json` 两条出口均含 gate 画像（文件数/模块跨度/模块清单/风险命中/门禁级别）与 L1/L2 advisory 发现；利用该命令既有的 quick 会话（quick-<8hex>）与归档变更重放能力，历史会话可回溯审计。与 D-006 校准任务打通：`--json` 批量重放 sillyhub 历史会话即真实图谱交叉表。维持命令 advisory 只读定位，不设门禁。

## D-cli-entry-008@v1 入口形态=`sillyspec scan refresh` 子命令（CLI 算差异+门控+出工单，agent 手术编辑，--done 盖章）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-002@v1
锚点：未记录
最近确认：318e80c
理由：独立子命令 `sillyspec scan refresh`（与 `scan diff` 同族旁路，不动 scan 主流程 11 步注册表）。两拍交互：①refresh（只读）= 算受影响文档集 + 门控 + 渲染手术工单（每文档：过时引用清单 + 相关 diff hunks + commit messages + 编辑纪律）；agent 按工单定点编辑文档正文。②`scan refresh --done` = stamp bump 盖章（只推进本次核对过的文档的 source_commit/updated_at，generator 标 scan-refresh）+ 跑 postcheck + 记录刷新审计。依据：D-7 落地记录明确刷新形态为「agent 按清单定点补」；仓库哲学 CLI 预咀嚼事实、agent 从发现降级为解读；scan diff 已是该模式的只读半边。用户在 2026-09-14 对话轮对「落地形态」建议回复「干」= 预授权。

## D-change-management-002@v1 apply 前活跃 quick 会话 guard.json 文件集相交 fail-closed 检测
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-002@v1
锚点：未记录
最近确认：23dc755
理由：§64 护栏②：apply（含 archive 内置 apply）前读各活跃 quick 会话 guard.json 的 allowedFiles 声明，与本次 apply 文件集相交——非空交集即拒绝 apply（fail-closed）提示串行化，--force 解锁。判定勿用 changes.last_active 当心跳（只在 CLI 写操作刷新非周期心跳，直接用会误判活跃性）；活跃性判定=guard 存在且会话非完成态（复用 collectRecentForeignDelivery/collectGuardReservedQuicklogIds 既有活跃扫描口径）。

## D-cli-entry-006@v1 change 所有权+心跳——owner_session 列 + 活跃会话拒绝 + --takeover
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-001@v1
锚点：未记录
最近确认：ee966ed
理由：§65 护栏①：changes 表加 owner_session 列（v6 迁移，四处版本号同步 bump——db.js DDL/DB_SCHEMA_VERSION/shared.js CURRENT_VERSION/progress._version）；run/<stage> 与 quick 启动时写 owner（会话标识=sessionId 或 pid@host，首次创建者获得，已有值不覆盖）；每次 CLI 写操作已刷新 last_active（现成心跳）；apply/cleanup/archive/归档内置 apply 前查所有权——owner 非本会话且 last_active 在活跃窗（15 分钟，可配）内 → 拒绝并列出 owner/最后活跃，--takeover 显式接管（重写 owner+留痕）；owner 停活跃（窗口外）→ 放行并提示接管完成。

## D-cli-entry-009@v1 方案选择 = A（burst 交互折叠）
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-011@v1
锚点：未记录
最近确认：9f9450d0
理由：用户选 A（任务书冻结版）：渲染侧剩余步逐个调既有 outputStep + completeStepBurst 循环调 completeStep(printNext:false)，completeStep 本体零 diff；缺省 OFF 本仓自举。用户同时授权全程免询问（后续 requiresWait 决策点按任务书冻结口径自决并如实记录）。
故障面：无（方案选择记录）。
退役判据：无。

## D-cli-entry-011@v2 flow 翻转测试面完整枚举 + config-schema 文案
状态：implemented
变更：2026-09-22-stage-burst-fold
原编号：D-010@v2
锚点：未记录
最近确认：9f9450d0
理由：不完整（Grill P1-2）：调用 flow start/done 且依赖缺省 thin 的测试共三个文件——test/flow-protocol.test.mjs（makeRepo 缺省造法，受影响 ①②③⑤⑥ 五测，任务书原估 ①②③⑥ 漏 ⑤）、test/flow-route.test.mjs（:68 断言 flow start exit 0）、test/flow-draft.test.mjs（⑥ 真 CLI harness）。test/fr-index.test.mjs 核实不受影响（纯单测直调 indexRequirements，不经 flow start/done——本会话亲自核实）。另补 src/config-schema.js:170 flow.mode desc「thin（缺省）」→「legacy（缺省）」文案同步与 src/flow.js:18/:62/:124 三处文案。v1 核心面（缺省翻 legacy、断言本体不动）不变。
supersedes：D-010@v1
故障面：同 v1（未配置用户走厚档=intentional）。
退役判据：薄道转正时再翻回。

## D-cli-entry-010@v1 收口范围=方案B（读面闭环+遍历召回接线）
状态：implemented
变更：2026-10-08-knowledge-graph
原编号：D-001@v1
锚点：未记录
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69
理由：用户选方案B：读面闭环（本体表 + knowledge-graph.js 派生图 + knowledge graph 子命令 + doctor 图完整性检查）+ matchKnowledgeHybrid 新增 scope 遍历召回层与防复潮保底；平台侧 graph-search 端点与 stats 图维度指标不在本变更范围

## D-unmapped-150@v1 枚举开放世界是错误方向（任务面归还 agent）
状态：implemented
变更：2026-09-26-thin-agent-tasks
原编号：D-001@v1
锚点：未记录
文件：src/flow-draft.js, src/flow.js, test/flow-tick-prototype.test.mjs, test/thin-workunits.test.mjs, .sillyspec/changes/2026-09-26-thin-agent-tasks/design.md, .sillyspec/changes/2026-09-26-thin-agent-tasks/flow-state.yaml, .sillyspec/changes/2026-09-26-thin-agent-tasks/proposal.md, .sillyspec/changes/2026-09-26-thin-agent-tasks/requirements.md, .sillyspec/changes/2026-09-26-thin-agent-tasks/tasks.md
最近确认：replay2
理由：决策记录（本会话第三次同款错误，升格为显式教训防再犯）：用枚举/关键词表穷举开放世界是错误方向——①R17 评审否决「完整标点收尾自检」（标点形态枚举不全）；②复合拆分劈碎「；」分隔的枚举词表（狗粮实证）；③本变更回退 WORK_UNIT_BUCKETS 域分类表（用户指出：任务单元形态不可穷举）。正确模式：开放世界的分类/计划归 agent（人有上下文），机器只锚定可枚举的封闭面（验收标准文本、字段格式契约）。风险=假勾退化（自写自勾可写巨型任务骗进度）——接受：哨兵证据重心本在提交面+测试门（任务面降级为进度信号）；追溯锚在 requirements FR 区不依赖任务面。死路：枚举更多桶/更多关键词——穷举错误不因规模变小而变对，弃。

## D-unmapped-187@v1 知识注入只锚变更入口，设计时点新关键词零检索面——工具引导缺位
状态：implemented
变更：2026-09-28-unclear-req-to-brainstorm
原编号：D-004@v1
锚点：未记录
最近确认：cb6fc0a0
理由：用户归因（采纳）：不是 agent 个人失误，是工具引导不到位——不然知识库没意义了。结构性缺口三处：① 自动注入只锚「变更入口」——轻量道按 input/FR/changed-files 关键词路由（src/flow.js:137），否决决策注入同源；brainstorm Step2 按 INDEX 路由行＋decisionHits（src/knowledge-match.js:6）；② 设计时点（方案步/设计步/decisions.md 落盘）新产生的机制词（枚举/词表——入口时刻不存在）没有任何强制检索面，knowledge search 在引导协议里零接线；③ AGENTS.md 速查行「命中知识 CLI 会自动注入 prompt，勿自行重复检索」反向劝退主动检索
故障面：--done 门自动检索的误命中（决策条目措辞与库内条目关键词偶然重叠）→ 回显噪音让 agent 习惯性无视所有命中（狼来了效应）——v1 只 warn 不阻断即为此留退路；检索查询串拼装质量差（标题短词）会放大命中噪音
退役判据：若归档遥测显示命中回显绝大多数未被 evidence 回应且未引发实际复潮拦截（信号无行为后果），说明该面无效——退化为纯指引面（去掉机器检索）或直接删除

## D-unmapped-188@v1 执行期裁决——testFailures 数据源从「flow-state substeps」改读 verify-runs 记录面
状态：implemented
变更：2026-09-28-unclear-req-to-brainstorm
原编号：D-006@v1
锚点：未记录
最近确认：cb6fc0a0
理由：改读 .runtime/verify-runs/<ts>/test-result.json 既有记录面：按目录内 JSON 的 change 字段归属本变更（与归档回收 pruneArchivedChangeRuntime 同源口径），status='failed' 枚举计数——每次失败收口尝试各落一条（writeRunResult 既有落点）。同为既有记录面、同为封闭面计数（D-003 禁区不破），且天然支持多次失败累计；decisions 条目无时间戳，D-007 同理降级

## D-unmapped-189@v1 执行期裁决——--done 门检索查询串含 decisions.md 全部当前条目（非「自上次 --done 新增」）
状态：implemented
变更：2026-09-28-unclear-req-to-brainstorm
原编号：D-007@v1
锚点：未记录
最近确认：cb6fc0a0
理由：v1 查询串=--output 全文＋decisions.md 当前全部条目的「D-xxx 标题+question」拼串。命中面是超集（旧条目命中也会回显），由三层降噪兜底：① v1 恒 warn 不阻断（D-004 故障面自留退路）② rejected 条目优先展示（防复潮信号最相关）③ commands.knowledge-gate: off 可整体关。若归档遥测显示噪音占主导，按 D-004 退役判据收窄

## D-unmapped-190@v1 方案选择——Ⅱ 事后闭环主（前门弱盘问＋事后强信号）
状态：implemented
变更：2026-09-28-unclear-req-to-brainstorm
原编号：D-005@v1
锚点：未记录
最近确认：cb6fc0a0
理由：用户选 Ⅱ。要点：需求清晰度是谱值且只能事后证伪——事前任何硬判定都是布尔处置（用户两次推进否决词表与声明硬门）；前门只做盘问重述（自检问题从「需求清晰吗」换成「还有没有必须问用户才能动手的问题」，不阻断不设新节），强信号放事后：归档时封闭面指标（design 重写比/tasks 改写率/盲维命中/返工次数——diff 比例与计数，非词表）判「疑似该走预段未走」落库，下次 flow start 渲染点名提示，形成每仓自我校准回路。FR-03（设计时点知识检索面，D-004）随行收进本变更
故障面：事后指标误标（用户中途合法改需求被记为「疑似该走预段未走」）→ 下次 start 提示成为噪音，agent 学会无视——「疑似」措辞与可无视设计是减压阀但也是衰减路径；指标快照时机错误（如 design 首快照取在收口后）会让重写比恒 0
退役判据：若遥测显示被标记变更的下一变更仍高频复现同形态（提示未改变选道行为），说明闭环无效——考虑退回纯指引或升为硬门（届时重新过方案轮）

## D-unmapped-316@v1 跨仓对账集成段收敛单一导出函数，轻量道接入真实三态
状态：implemented
变更：2026-10-10-cross-repo-patch-freeze
原编号：D-002@v1
锚点：src/flow-parity.js:buildThinSnapshotRows
最近确认：becd7a9c24abb735c295a05c467176ddea5241de
理由：内联段抽导出 `reconcileCrossRepoPlan`（scope-audit.js），heavy 改调用行为等价、thin（flow.js done 路径）同源接入；复用 collectRepoActual 共享内核（2026-09-20「单一真相源」哲学延续），跨仓行升级真实三态，降级仓诚实 ⊘+degradedReason。
故障面：轻量道新增跨仓 git 调用拉长 flow done 时延（R-03，仅有跨仓声明触发 + GIT_TIMEOUT 兜底 + fail-soft 不阻断）
退役判据：跨仓对账内核升级（如 A 档锡点全量覆盖轻量道）时随内核自然演进，本函数仅组装层

## D-unmapped-353@v1 极速模式触发权=仅用户显式触发
状态：implemented
变更：2026-10-14-thin-turbo-mode
原编号：D-001@v1
锚点：未记录
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714
理由：不能。仅用户显式表达极速意图（「极速/别验证/只要 spec 和代码」类原话）时 agent 才触发；agent 不得自行启用。

## D-unmapped-354@v1 极速跳过面=实测面+重仪式门，spec 面与 distill 必留
状态：implemented
变更：2026-10-14-thin-turbo-mode
原编号：D-002@v1
锚点：未记录
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714
理由：跳过=test+lint 实测（runQuickTestLintGate）、hunk 归属门、dirty 收口阻断门（降 advisory 留痕）、ui 视觉探针门、评审子步（凭用户声明豁免留痕）。必留=spec 文档结构校验（verifyThinDocsV2）、tasks 全勾门、ledger 门、distill（决策+FR 索引+模块回写）、archive。distill 判为核心：纯机械文件操作毫秒级、非验证而是知识复利进料口（knowledge search 自动注入未来 prompt + FR 索引支撑动态测试面推断）。

## D-unmapped-355@v1 双层承载——提示词面触发语义，CLI 侧 flag 硬承载
状态：implemented
变更：2026-10-14-thin-turbo-mode
原编号：D-003@v1
锚点：未记录
文件：AGENTS.md
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714
理由：提示词与 CLI 分层：提示词面（AGENTS.md 选道表/flow 命令卡）负责让 agent 理解何时、如何请求极速并转达用户意图；CLI 侧 `flow start --turbo` flag 落 flow-state 留痕（声明即过），`flow done` 读态生效跳过面。纯提示词无法跳过 CLI 硬门，纯 CLI flag 无触发语义——两层缺一不可。
故障面：用户口头说极速但 agent 忘带 --turbo → 门照拦（fail-closed 可接受，提示语指路 flag）
退役判据：若实测极速模式使用率趋零或频繁误触发（遥测面），收回 flag 改纯提示词约定

## D-unmapped-356@v1 作用域=薄道+头脑风暴预段，厚道零改动
状态：implemented
变更：2026-10-14-thin-turbo-mode
原编号：D-004@v1
锚点：未记录
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714
理由：仅薄道（flow start/done）与头脑风暴预段（brainstorm 轻量跑通道+单轮合并问询+一次收口）；完整五阶段厚道明确不做极速版。

## D-unmapped-357@v1 方案取舍——选 A（--turbo flag + flow-state 留痕）
状态：implemented
变更：2026-10-14-thin-turbo-mode
原编号：D-005@v1
锚点：未记录
文件：AGENTS.md
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714
理由：方案 A。flow start --turbo 落 flow-state 留痕（声明即过）+ flow done 读态按 D-002 跳过面早退逐项 skipped 留痕 + 提示词面（AGENTS.md 选道行/命令卡）同步教触发判据（禁 agent 自启）。理由：唯一同时满足提示词触发语义、跳过验证仪式、仅薄道、预段也极速四条原始需求且留痕可审计的形态。
故障面：用户口头说极速但 agent 忘带 --turbo → 门照拦（fail-closed 可接受，提示语指路 flag）
退役判据：实测极速使用率趋零或频繁误触发（遥测面），收回 flag 改纯提示词约定

## D-unmapped-358@v1 审计冻结件（change.patch/change-patch.json）极速模式保留
状态：implemented
变更：2026-10-14-thin-turbo-mode
原编号：D-006@v1
锚点：未记录
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714
理由：保留。生成是纯 git 机械操作（毫秒-秒级，无 agent 往返）；它们是 distill 模块对账回写（change-patch.json files[] 喂模块卡回写/extraDocs 推导）的单一时点数据源 + 归档审计件。极速跳的是「验证」不是「证据」。

## D-unmapped-359@v1 turbo 跳过面以 tier!=='thick' 为前提（升厚即失效）
状态：implemented
变更：2026-10-14-thin-turbo-mode
原编号：D-007@v1
锚点：未记录
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714
理由：不生效。turbo 读态判定为 `turbo === true && st.tier !== 'thick'`——升厚即恢复全量仪式，turbo 残留不短路厚档；`--turbo --thick` 同给同理（留痕但不生效）。

## D-unmapped-432@v1 执行期用户决策落盘走提示级三触点纪律
状态：implemented
变更：2026-10-20-thin-user-decision-record
原编号：D-001@v1
锚点：未记录
最近确认：93533f6d70f1c0af1315ddfb5b6e6fe7527ac07f
理由：提示级三触点：start 横幅纪律行＋断点②对账半句＋tick 条件提示（decisions.md 存在性 gating）。CLI 看不见会话，漏记是纯沉默面；漏记代价是防复潮资产价值漏损非正确性事故，按本仓分工原则（能验证据才上机器门，弱信号纯提示）提示级即正确档位

## D-unmapped-433@v1 收口机器门拦 decisions.md 缺席
状态：rejected
变更：2026-10-20-thin-user-decision-record
原编号：D-002@v1
锚点：未记录
最近确认：93533f6d70f1c0af1315ddfb5b6e6fe7527ac07f
理由：是否在 flow done 加 decisions.md 缺席拦截门？
否决理由：漏记本身不可检测——门只能看见文件缺席、看不见漏记；缺席合法是轻量道懒创建刻意设计（槽4收割/decisions add 按内容触发），硬门误伤合法缺席且制造假安全感
复潮条件：机器获得会话侧信道或可验证的用户决策事件源（如平台审批事件回流）使漏记可检测时

## D-cli-entry-012@v1 2026-11-04-sync-fail-silent-fix——三处小修：① index.js platform sync 全树分支补 `r.ok === false` 判定——失败行+exit 1（既有 warn 已含原因
状态：implemented
变更：2026-11-04-sync-fail-silent-fix
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-04-sync-fail-silent-fix/design.md
文件：src/index.js, src/spec-sync.js, test/sync-fail-silent.test.mjs
最近确认：cccdeb844f9bef0c44ac63b81acb1c926433bfdf
理由：三处小修：① index.js platform sync 全树分支补 `r.ok === false` 判定——失败行+exit 1（既有 warn 已含原因链，此处只补结果语义与退出码）；② spec-sync.js 清单 GET 超时按形态分档——全量（无 since）取 120s、增量维持 10s（对齐 bundle 端点大小超时先例：大响应体独立档，非拍脑袋放大）；③ POST !res.ok 的 detail 提取扩一层——响应体 detail 字段含 op 级文本（path=…）时透传进 warn 行。三处共同根治「失败被成功横幅掩盖」：生产实证缓存漂移+慢链路+422 连坐三因叠加时，用户只见「0 个文件差异」，漏推不可见（2026-11-04 知识索引漏推确诊回执）。

## D-cli-entry-013@v1 2026-11-06-knowledge-propose-body-file——在 `cmdPropose`（src/stages/knowledge.js:431）的参数解析段新增 `--body-file <路径>`：与既有 `
状态：implemented
变更：2026-11-06-knowledge-propose-body-file
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-06-knowledge-propose-body-file/design.md
文件：src/index.js, src/stages/knowledge.js, test/knowledge-propose-body-file.test.mjs
最近确认：f1acc9d4f35f45560109db808cbebb5ae5a603e8
理由：在 `cmdPropose`（src/stages/knowledge.js:534-590）的参数解析段新增 `--body-file <路径>`：与既有 `--title/--category/--body/--from` 同款 indexOf 取值，读文件（readFileSync utf8）作 body，后续 slug 生成/frontmatter 拼接/writeAtomicSync 落盘全部复用既有 --body 路径零改写。校验序前置：`--body` 与 `--body-file` 同给 → `body_source_conflict`；文件不存在 → `body_file_missing`；读抛错 → `body_file_read_failed`——三类错误全部在 `mkdirSync(proposedDir)` 之前返回，错误路径零目录创建零落盘。选该方案是因为它是平台会话工具反馈原话建议的形态（「支持 --body-file 从文件读正文，彻底绕开命令行传参」），且是唯一同时规避「命令行长度上限」与「策略层对命令行文本的误判」两个问题的通道——正文不经过 argv。

## D-cli-entry-014@v1 2026-11-11-push-shell-token-tolerance——两处代码修复，均在 `src/push.js`，加少量 `src/index.js` 渲染： 1. **参数容忍**：在 `parsePushArgs` 的现有
状态：implemented
变更：2026-11-11-push-shell-token-tolerance
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-11-push-shell-token-tolerance/design.md
文件：src/git-helper.js, src/index.js, src/push.js, test/push-cli.test.mjs, test/push-plan.test.mjs
最近确认：8cb0c352b4d4a88311d0aad6a77dc04283bf9644
理由：两处代码修复，均在 `src/push.js`，加少量 `src/index.js` 渲染： 1. **参数容忍**：在 `parsePushArgs` 的现有循环内、flag 解析之后增加两级判定——遇到 `|`/`||`/`&&`/`;`/`&` 立即 `break`（shell 语义下当前命令参数到此结束，丢弃其后 token）；遇到 shell 重定向 token（`2>&1`、`1>&2`、`2>/dev/null`、`>nul`、裸 `>`/`>>`/`1>`/`2>` 及其目标文件等）则 `continue`（裸重定向符额外跳过后一个目标文件 token）。每次忽略/截断向 `warnings` 推一条可读告警。判定放在 flag 解析之后，保证 `--change <值>` 这类合法值不会被误剥离。返回结构增加 `warnings` 字段，由 `index.js` 在 human 模式打印。 2. **错误详情**：`pushBranch` 不再用 `stdio: inherit`（该模式让 `execFileSync` 拿不到 stderr，错误只剩 `Command failed` 首行）。改为默认 pipe 捕获，结束后把捕获的 stdout/stderr 转发到进程 stderr（human 模式）；失败时把 detail 合入错误信息，`--json` 模式保持 stdout 纯 JSON、不转发。 选择「循环内判定」而非「解析前整串预剥离」：预剥离会误吞 `--change 2>&1` 这类合法值（值位置还未被 flag 消费），内联判定天然尊重 flag 值消费顺序。

## D-cli-entry-015@v1 2026-11-15-change-key-visibility——用户痛点：头脑风暴与轻量变更创建变更后 agent 直接干活，用户不知道创建的变更 key 与名称。
状态：implemented
变更：2026-11-15-change-key-visibility
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-15-change-key-visibility/design.md
文件：src/change-identity.js, src/flow.js, src/run/command.js, test/change-identity-line.test.mjs
最近确认：9650a6a09e4afde9712e9a48b883c55049c54141
理由：用户痛点：头脑风暴与轻量变更创建变更后 agent 直接干活，用户不知道创建的变更 key 与名称。CLI 输出里 key/标题虽已存在（flow start 横幅 `🏃`/`🏷️` 行、prompt 渲染头 `change:` 行），但零「必须转述给用户」指令——agent 无转述义务感。 方案：新增单一来源纯函数 `renderChangeIdentityLine(change, title)`（`src/change-identity.js`），把「完整 key + 名称 + 必须原样转述指令」渲染为一行可照抄的指令文案；在四个变更创建/收编时点接线输出：① `src/flow.js` flow start 新建路径横幅（`🏃` 行后）；② `src/flow.js` adopt 收编路径（`🏷️ 变更标题` 行后，best-effort 同 try 块）；③ `src/run/command.js` `run <stage> --change` 净新建 initChange 后（brainstorm 显式入口主受益面）；④ `src/run/command.js` brainstorm 零活跃自动创建（`🔄 自动创建变更` 行后）。选 console 输出层而非改阶段 prompt：agent 对 CLI stdout 与 prompt 同样可见，console 层零「提示词文档同步」负担（改 `src/stages/*.js` 须重跑 `docs/prompt/_extract.mjs` 并同步 md 镜像），改动面最小。

## D-cli-entry-016@v1 2026-11-19-pitfall-trio-closeout——倒推 B 模式收编：三个收口链路坑的修复已在 2026-11-19 会话落盘（代码+测试全绿），因平台自动提交包装层干扰提交链断裂，本变更如实登记收口。
状态：implemented
变更：2026-11-19-pitfall-trio-closeout
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-19-pitfall-trio-closeout/design.md
文件：docs/sillyspec/platform-interface-map.md, src/design-facts.js, src/flow-parity.js, src/flow.js, src/index.js, src/run/complete-handlers.js, src/run/quick-audit.js, src/taskcard.js, src/verify-probes.js, test/archive-idempotent-selfheal.test.mjs, test/docs-check.test.mjs, test/flowdone-disposition-drift.test.mjs
最近确认：b12b67e5ba9f96bcf2793a443c34f58941f76238
理由：倒推 B 模式收编：三个收口链路坑的修复已在 2026-11-19 会话落盘（代码+测试全绿），因平台自动提交包装层干扰提交链断裂，本变更如实登记收口。三处修复： 1. **归档幂等自愈**（src/run/complete-handlers.js + src/flow.js）：runArchiveChain 在 destDir 已存在时读归档件 flow-state 的 substeps，全 done 即判定上次归档实际完成（外层超时中断形态）→ 自愈收口（unregisterChange+worktree 清理+返回），源目录残留提示手工清理；cmdFlowDone 的「源目录被误删」报错分支检测归档完备性并附「直接提交归档件」指引。 2. **漂移归因对齐**（src/flow-parity.js）：detectPatchDrift 与 deliveryFaceAnchoredAfter 的 own 判定从「提交消息含变更名」放宽为「具名或 /task-\d+/i」——与 buildCommitAttribution（2026-11-08-bare-commit-attribution-narrow）同口径，token 返工提交触发自动重冻结。 3. **模板占位形改写**（design-facts.js / index.js×2 / taskcard.js / verify-probes.js / quick-audit.js 六生成点 + docs-check.js 回滚）：教学引用示例从带数字形态（src/foo.js:123）改为占位形态（src/foo.js:<行号>）——占位符不是数字/标识符，REF_RE（要求 `:\d+`）与 SYMBOL_REF_RE（要求 `::标识符`）天然不匹配。首轮落盘的「collectDocRefs 全局豁免 foo.js」方案被收口实测门否决（foo.js 是开放世界通用夹具名——docs-check-symbol-anchor/docs-fix-capability 等既有 fixture 用 foo.js 做真实测试数据，全局豁免全打红），回滚为扫描器零豁免+模板改形，foo.js 真名引用语义完整保留。

## D-cli-entry-017@v1 2026-11-19-closeout-noise-fix——负面②：flow.js 冻结对账的 _suspects 判定新增删除面跳过——`collectDeletedFace`（flow-parity.js 新纯函数）
状态：implemented
变更：2026-11-19-closeout-noise-fix
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-19-closeout-noise-fix/design.md
文件：src/flow-parity.js, src/flow-preflight.js, src/flow.js, test/closeout-noise-fix.test.mjs
最近确认：5657348e47b108040bbf945a658cbf320c23eac9
理由：负面②：flow.js 冻结对账的 _suspects 判定新增删除面跳过——`collectDeletedFace`（flow-parity.js 新纯函数）采集本变更删除面（baseline..HEAD `--diff-filter=D` 已提交删除 ∪ `git status` XY 含 D 的工作树未提交删除），声明路径命中删除面即不落跨仓嫌疑并输出 ℹ️ 留痕行；existsSync 核验仍是第一道（在盘即非嫌疑），删除面是第二道（不在盘但被删=删除语义），余下才点名。负面③：flow.js dirty 权威门与 flow-preflight.js 预检同判定链加签收面剔除（flow-state `accept_dirty_gap.files`，--accept-dirty-gap 签收时持久化写入，对齐 --accept-empty-face 先例）——已签收面免拦、增量面照拦并报增量数；另在权威门加时点快照解释行（函数级变量 `_preflightDirtyCount` 传预检时点数，权威门数字更大即输出「实测窗口内新增、非口径漂移」）。选此方案是因为两处噪音都是「判定面缺一档语义」（删除 vs 跨仓、签收 vs 新增）而非架构问题，最小面补档即可，不动 collectFreezeFiles 的采集口径（残渣剔除 dirty_gate_ignore 既有通道不变）。

## D-cli-entry-018@v1 2026-11-22-tasks-blocked-by——把 mattpocock 链路里 to-tickets/implement-spec 的阻塞边思想做进 SillySpec 轻量道的 tasks.md，形态刻意
状态：implemented
变更：2026-11-22-tasks-blocked-by
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-22-tasks-blocked-by/design.md
文件：src/flow.js, src/task-tick.js, test/task-tick-blocked-by.test.mjs
最近确认：37981e7e874bb164d9d8912d7880b78109cee55f
理由：把 mattpocock 链路里 to-tickets/implement-spec 的阻塞边思想做进 SillySpec 轻量道的 tasks.md，形态刻意最轻：标注是任务行描述段尾的可选方括号段（`[blocked-by: task-MM/task-KK]`），collectRows 解析挂 blockedBy 数组，tickTasksMd 在返回值上多给 blockedWarning（软门）与 frontier 化 next 指针，runTaskTick 回显 warn 与注记。不引入任务状态机/不阻断任何勾选（轻量哲学：提示词纪律+机器识别，不做机器硬门）；无标注路径零变化。选纯函数增量方案因为全部行为都在 tickTasksMd 一个纯函数接缝上可测，IO 层只加回显。

## D-cli-entry-019@v1 2026-11-26-flow-help-flag-shortcircuit——cmdFlow 此前只按 args[0] 分发，`--help` 留在 rest 里无人消费：start 分支以 `getFlag('--change') ||
状态：implemented
变更：2026-11-26-flow-help-flag-shortcircuit
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-26-flow-help-flag-shortcircuit/design.md
文件：src/flow.js, src/index.js, src/run/shared.js, test/flow-help-flag.test.mjs, test/uninit-cwd-gate.test.mjs
最近确认：bbd0bd2171b3656b97a3b2074e6ee933bf7e1e4e
理由：cmdFlow 此前只按 args[0] 分发，`--help` 留在 rest 里无人消费：start 分支以 `getFlag('--change') || <日期>-flow-<随机>` 生成临时名并一路走到需求清晰度门，其余子命令则报「需 --change <名>」。修法是在 cmdFlow 入口（算出 sub/rest 之后、平台 spec 根解析之前）加一道帮助短路：识别「子命令带 --help / -h」「flow --help / -h」「flow help [子命令]」三种形态，打印用法到 stdout 后正常返回。用法行由新的纯函数生成——八个子命令各一行，旗标按 cmdFlow 实际消费的集合枚举；start 的 `--input` 照抄形态与预段同意门提示抽成共享行组，兜底分支照旧打印同一份，stderr 文本与退出码 2 逐字不变。实现期发现 CLI 入口还有一道更靠前的关卡——未初始化目录门先于命令分发，会让帮助请求在未初始化目录被拦成报错；由于帮助零副作用，给该门加一个由调用方按命令声明的「帮助请求」入参（仅 flow 族声明），放行到命令层打印用法。

## D-cli-entry-020@v1 2026-11-28-dirty-gate-deliverable-scope——三刀修复「平台用户被迫提交才能归档」：A `collectFreezeFiles` 增 `declaredPaths` 参数，dirty 缺口按 design
状态：implemented
变更：2026-11-28-dirty-gate-deliverable-scope
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-dirty-gate-deliverable-scope/design.md
文件：.gitignore, src/flow-parity.js, src/flow-preflight.js, src/flow.js, test/closeout-noise-fix.test.mjs, test/dirty-gate-deliverable-scope.test.mjs, test/review-anchor-annotation-tolerance.test.mjs
最近确认：c6e66125311beae38a0cc952c9601302953298c1
理由：三刀修复「平台用户被迫提交才能归档」：A `collectFreezeFiles` 增 `declaredPaths` 参数，dirty 缺口按 design 交付面收窄——面外（与本变更无关的本地工作）归 `dirtyOutsideFace` 降 advisory 放行，面内仍硬阻断；预检与权威门同调此函数（单一源防漂移）。B 两处阻断提示的三选一把 `--accept-dirty-gap`（无损出口）提为①。C `flow start` 横幅与断点①提示的「交付纪律」按仓形态条件化：worktree 自动并入无需提交 / 共享仓三选一 / `.sillyspec` 被 gitignore 的仓勾选证据走 `task-ticks.jsonl`/`review.json` 侧车、禁止 `git add` 被忽略路径。 **证据**：会话导出 `非智能产线检验_5c6d0de2`（2026-11-25）——交付纪律单一路径文案（`src/flow.js:1257`/`:824`）是「必须提交」的直接来源；其仓 `.sillyspec` gitignore 下 `git add` 撞 `paths are ignored` 2 次，tasks.md 提交指引不可执行。

## D-cli-entry-021@v1 2026-11-29-flow-robustness——两处均改 `src/flow.js` 入口层。
状态：implemented
变更：2026-11-29-flow-robustness
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-29-flow-robustness/design.md
文件：src/flow.js, test/flow-robustness.test.mjs
最近确认：4ca335f012b47f59c0deb6af2ddbb3b87c4da850
理由：两处均改 `src/flow.js` 入口层。① `cmdFlowStart` 的 brainstorm 收编分支（`if (hasBsArtifacts)` 内、收编动作之前）加归档同名拦截：`existsSync(join(changesDir,'archive',change))` 为真则 `console.error + process.exit(2)`，不写 flow-state、不改标题/baseline——堵住「归档残留目录被当预段重入收编、静默覆盖锚点」（2026-11-29 本会话实证）。② `cmdFlow`（getFlag/hasFlag 定义后、sub 分发前）加未知 flag 检测：对 rest 中 `--xxx` 剥离 `=value` 后不在已知 flag 并集内者打 warning（advisory 不阻断），堵住「拼错 flag 静默忽略」。

## D-cli-entry-022@v1 验收门默认 self 闸门——首次 done 渲染清单并阻断，用户照表自验后记录续跑
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-001@v1
锚点：src/flow-preflight.js:33
最近确认：31e79185
理由：用户选「self 闸门」：验收门是预检层便宜阻断（与 dirty-gap 门同构，不付实测费）——首次 done 渲染清单 + 阻断；agent 用 AskUserQuestion 呈给用户三选一；self＝用户照清单自验、记录后续跑。agent 冒烟只在用户显式选 agent 时发生。turbo 形态下降为 advisory（与 hunk/dirty 门同款处理）。
故障面：用户习惯性选 skip → 门退化为形式；agent 代选 self 冒充用户自验（需 flow-state 记录 by 身份区分）
退役判据：平台仓连续两周修复类变更占比 < 15%（返工率显著下降）时可评估降为 advisory

## D-cli-entry-023@v1 实现路径选方案 A——文档内管道表 + git grep 对账 + 门挂 done 子步
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-004@v1
锚点：src/flow.js:1368
最近确认：31e79185
理由：用户选方案 A：入口表=design.md 第五节内 markdown 管道表（`draftDesignRecordV2` 预填表头，新解析器 `src/entry-table.js` 读表）；契约对账走 `git grep`（新模块 `src/contract-reconcile.js`）；验收门与对账作为 flow done 子步，预检层加 acceptance 预判。理由：与 v2「文档即人类可读正文、零机器态 Markup」哲学一致；门复用 agent 已熟悉的 violations / mark 子步 / 预检阻断机制，零新命令；grep 误报只标「需人判」不阻断。
故障面：管道表写歪（CRLF / 转义竖线 / 列数不齐）→ 解析为空行被误拒收——拒收文案须带可照抄示例行；grep 符号名碰撞 → 「需人判」噪音
退役判据：连续一个月入口表「不适用」行占比 > 80%（机制空转）或对账零命中时评估收缩

## D-cli-entry-024@v1 「确定性=低」行的裁决方式 = 表行引用 decisions.md 当前版本 D-xxx，或改「高」并填依据
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-007@v1
锚点：src/flow.js:3234
最近确认：31e79185
理由：我的判断：两种合法闭合——①表行「依据」列填 `D-xxx`（裸号词边界匹配 decisions.md 当前版本条目，与 brainstorm 完成契约 decision-coverage 同款判法）；②确定性改为「高」且依据列非空。两者皆无 → approve 拒批并列出该行。不要求 D-xxx 必须由 AskUserQuestion 产生（无法验证来源），但 flow start 横幅提示用 AskUserQuestion 呈低行。
故障面：agent 虚写一个 D-xxx 编号引用不存在的条目——校验查 decisions.md 实际存在性，不存在即拒

## D-cli-entry-025@v1 入口表机器校验只拦结构缺陷——列数不足无效、确定性枚举外拒收、依据列空拒收；依据「是否存疑」需人判
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-008@v1
锚点：src/flow-draft.js:333
最近确认：31e79185
理由：我的判断：机器只拦可确定判定的结构面——①数据行列数 ≠ 5 → 无效行（不计入有效行，文案带可照抄示例）；②「确定性」列 ∉ {高, 低} → 拒收；③「确定性=高」且「依据」列空 → 拒收（防全填高逃逸）；④「对端约束」列不校验（跨端判定不可靠，留空合法）。依据本身「是否存疑」（如引用单组裁决到多组场景）机器不判——那是验收清单与评审的事。
故障面：表格对齐写歪被整行判无效 → 拒收文案附示例行与常见坑（CRLF / 转义竖线 / 列数）

## D-cli-entry-026@v2 契约动词前缀格式不变——排除面措辞以 D-009@v2 为准，grep 命令形态修订为单 `--` + `-e`
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-002@v2
锚点：src/flow-draft.js:46
最近确认：31e79185
理由：用户选定的动词前缀四类格式不变。修订两处：① D-002@v1 answer 中「排除 design/docs/测试自身」措辞作废，排除面与残留口径以 D-009@v2 为准（测试引用算残留；.md 归需人判）；② git grep 命令统一为 `git grep --untracked -n -F -e <sym> -- <pathspec>`——单 `--` 结束选项、`-e` 显式 pattern（双 `--` 使第二个落 pathspec 位成空匹配，删除判定恒 0 命中恒「做了」）；`--untracked` 覆盖未提交交付（flow 协议允许，src/flow.js:1247）。
supersedes：D-002@v1

## D-cli-entry-027@v2 第五节必填 + 不适用豁免不变——entries 节绕交通用「实质作答」判定，改走 parseEntryTable 有效行判定
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-006@v2
锚点：src/flow-draft.js:424
最近确认：31e79185
理由：「全部必填 + 不适用单行豁免」不变。修订判定接线：verifyThinDocsV2 对 `key === 'entries'` 的节跳过通用作答循环，改走 parseEntryTable——节缺失 / 有效数据行 0 且无「不适用：」行 / invalid 非空 → violation。D-006@v1 evidence 所引通用判定仅作「实质作答」概念参照，不作为第五节的判定实现。
supersedes：D-006@v1
故障面：agent 一律写「不适用」逃逸——done 验收清单输出「入口表全豁免，验收面=成功标准」留痕（同 v1）

## D-cli-entry-028@v2 契约「删除」残留判定——单 `--` + `-e` 命令、排除面不排 .md、.md 命中归需人判、测试引用算残留
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-009@v2
锚点：src/flow-draft.js:46
最近确认：31e79185
理由：用户裁决（B-08）：`.md` 命中归需人判。命令修订：`git grep --untracked -n -F -e <sym> -- ':!.sillyspec' ':!node_modules' ':!dist'`（单 `--` + `-e`；排除面**不含 `*.md` / docs**——文档提已删符号多为漂移信号，skills / 现行文档引用须修，changelog 历史记录由人判排除）。分拣：`.md` 命中 → 需人判；非 `.md` 命中 0 → 做了，1～20 → 偏离（列命中位置），>20 → 需人判（短词降级）。**测试文件中的引用算残留**（不变）。
supersedes：D-009@v1
故障面：changelog / 归档记录提已删符号带来人判噪音——清单文案提示可忽略（R-09）

## D-cli-entry-029@v1 首次 flow done 允许直接带 --acceptance，flow status 渲染验收清单作预呈现面
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-010@v1
锚点：src/flow.js:1368
最近确认：31e79185
理由：用户选「允许，flow status 预渲染」：省一轮 RTT。agent 干完活 → `flow status` 看验收清单 → AskUserQuestion 三选一 → 带 flag 首轮 done。首轮带 flag 且 flow-state `acceptance_rendered_at` 缺失（清单未经预检拦截渲染）→ advisory 留痕不阻断。（增量复审修正措辞）`flow status` 为只读命令不写 rendered_at，故审计**只能**看到预检拦截留痕，status 预呈现靠 agent 自证——advisory 文案只陈述事实「清单未经预检拦截渲染（若已经 flow status 预呈现可忽略）」，不声称可区分「先呈现」与「绕过」。
故障面：agent 不跑 status 直接带 flag 绕过清单呈现——R-10 advisory 留痕；用户接受该代价换 RTT
退役判据：同 D-001@v1

## D-cli-entry-030@v1 新代别判定单一 helper isEntryTableGeneration(anchor)——无 anchor 恒 false，不回退当前常量
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-011@v1
锚点：src/flow-draft.js:349
最近确认：31e79185
理由：我的判断（经独立审查确认 gap）：`isEntryTableGeneration(anchor)` = anchor 非空且 `anchor.designQuestions.sections` 含 `key === 'entries'`；**无 anchor → false**，不走 src/flow-draft.js:375 的 `|| DESIGN_QUESTIONS.sections` 回退（否则跨机 / 存量无 ledger 变更被误判新代别而被新门拦）。verifyThinDocsV2 第五节校验、approve 低行门、preflight 预判、acceptance 权威子步四处同用；contract 对账用对偶 `isContractFormatGeneration(anchor)`（contract 节 lines 含「动词前缀」）。
故障面：老代别变更 agent 手动加「## 入口与边界」节——anchor 无 entries 故不校验，节被忽略；与四处一致不误拦，文档里出现未校验的表属可接受（无门即无承诺）

## D-cli-entry-031@v1 acceptance 子步升为权威门——与预检同源谓词，预检 fail-safe 放行时验收不消失
状态：implemented
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-012@v1
锚点：src/flow-preflight.js:33
最近确认：31e79185
理由：我的判断：不够。单一谓词 `acceptanceRequired({ st, anchor, turbo })` = `isEntryTableGeneration(anchor) && st.adopted_from !== 'brainstorm' && !st.acceptance && !turbo`，由 src/flow-preflight.js 导出；预检层与 acceptance 子步同源复用——预检拦（先于实测门、不付实测费），子步再判（漏报兜底）。turbo 下子步不拦但写 `acceptance = { mode: 'skip', by: 'turbo', at }` 留痕。`--acceptance agent` 先校验 evidence 非空再写盘（空 → exit 2 不写）。adopted brainstorm 变更与 skipDesign 豁免同向不拦。
故障面：预检与子步谓词若各自内联会判定漂移——单一函数导出强制同源；turbo 自动留痕的 by='turbo' 与真实用户 skip 可区分

## D-cli-entry-032@v1 2026-11-30-flow-autobind-runtime-root——把 `cmdFlowDone` ledger 子步里的自动补全块抽为导出函数 `autoFillRequirementBindings({ runtimeRoo
状态：implemented
变更：2026-11-30-flow-autobind-runtime-root
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-flow-autobind-runtime-root/design.md
文件：src/flow.js, test/flow-autobind-runtime-root.test.mjs
最近确认：7633be02e0cf74a68f4eac00b50d90e46e30a331
理由：把 `cmdFlowDone` ledger 子步里的自动补全块抽为导出函数 `autoFillRequirementBindings({ runtimeRoot, changeDir })`：读取 `<runtimeRoot>/verify-runs/*/test-result.json`（最近 3 个 run）的 command，正则提取测试文件；补 v1 槽（`<!--AGENT:测试绑定` 后的空行）与 v2 待填行（`FR-NN: （待填…）`），原子写回 requirements.md 并返回补全数（0 = 无可补）。调用侧改为传入命令已解析的 `runtimeRoot`（原为未声明 `platformOpts`，ReferenceError 被 fail-soft 吞掉导致整块永不执行）。

## D-cli-entry-033@v1 2026-11-30-index-arg-sanitize——在三个 CLI 入口补与同族一致的消毒：`task` 分支在 `--change` 判空后调用 `assertSafeChangeName(tChange, '
状态：implemented
变更：2026-11-30-index-arg-sanitize
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-index-arg-sanitize/design.md
文件：src/index.js, src/machine-interface.js, test/index-arg-sanitize.test.mjs
最近确认：4d83d91096045a219779f286b64ca3b7bb11943f
理由：在三个 CLI 入口补与同族一致的消毒：`task` 分支在 `--change` 判空后调用 `assertSafeChangeName(tChange, '--change 变更名')`；`fourpiece-init` 在用法检查后同样调用；`gate` 分支在已有 `--change` 消毒之外增加 stage 白名单——动态 `import('./progress/shared.js')` 取 `VALID_STAGES`，允许 `VALID_STAGES ∪ {'last'}`，未知阶段打印允许清单并 exit 2（在下游拼 marker/结果文件名之前拦截）。`machine-interface.js` 的 `writeGateResultArtifact` 对 stage 增加字符集守卫（`/^[a-z-]+$/`，不匹配返回 null），作为 MCP 直调路径的纵深防御。

## D-cli-entry-034@v1 2026-11-30-freeze-declared-governance-face——在 `src/flow-parity.js` 的 `filterCommittedFace` 增加可选 `opts.declaredPaths`：先归一化 de
状态：implemented
变更：2026-11-30-freeze-declared-governance-face
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-freeze-declared-governance-face/design.md
文件：src/flow-parity.js, src/flow-preflight.js, src/flow.js, test/freeze-declared-governance-face.test.mjs
最近确认：c850005a5aa07f85793accc4d16c1cbfc1d05851
理由：在 `src/flow-parity.js` 的 `filterCommittedFace` 增加可选 `opts.declaredPaths`：先归一化 design 文件变更清单（正斜杠、剥 `NEW:`），工具治理路径（`.claude/**` 等）只在被声明命中时保留，未声明仍按原逻辑剔除；同时把 `.sillyspec/docs/**` 从「无条件保留」改为按 `isForeignByCommit` 归属过滤——纯他侧提交剔除，本变更提交/令牌提交/归属不明保留。调用面三处传入声明面：`src/flow.js` 的 flow done patch 子步（把原本稍后才解析的 `_declaredFace` 前移复用）、`src/flow.js` 的 `flow diff` 活跃态视图、`src/flow-preflight.js` 的预检镜像。选择声明优先而非按仓豁免（dogfood 识别）：声明是显式意图、作用域最小，且不会改变未声明脚手架噪音的既有剔除语义。

## D-cli-entry-035@v1 2026-11-30-runtime-root-passthrough——flow CLI 层：`cmdFlowStart` 调用对象补 `runtimeRootOpt`；status 的 `rrStatus`、amend-draft
状态：implemented
变更：2026-11-30-runtime-root-passthrough
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-runtime-root-passthrough/design.md
文件：src/flow.js, src/run/complete.js, test/runtime-root-passthrough.test.mjs
最近确认：dcb17d9a55667ab97245653fe84d1ad26915f5b1
理由：flow CLI 层：`cmdFlowStart` 调用对象补 `runtimeRootOpt`；status 的 `rrStatus`、amend-draft 的 `runtimeRoot` 改 `resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)`；`cmdFlowApprove` 增加 `runtimeRootOpt` 参数并透传给 `computeSpecFaceChecks`（其已支持 runtimeRootOpt）。complete.js：`_completeStepInner` 与 `continueStep` 内定义 `runtimeRoot = resolveRuntimeRoot(platformOpts || {}, specBase)`，user-inputs.md、stage/wave 会话账本与其目录创建改落 runtimeRoot。

## D-cli-entry-036@v1 2026-11-30-cli-rejection-matrix——`assertSafeChangeName` 的三个拒绝分支改抛带 `usage: true` 标记的 Error（文案不变）；`index.js` 的 `ma
状态：implemented
变更：2026-11-30-cli-rejection-matrix
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-cli-rejection-matrix/design.md
文件：src/index.js, src/run/shared.js, test/cli-rejection-matrix.test.mjs
最近确认：2ae0eba20e7410fd49121fc1e04bca9b29b8a219
理由：`assertSafeChangeName` 的三个拒绝分支改抛带 `usage: true` 标记的 Error（文案不变）；`index.js` 的 `main().catch` 按 `err.usage` 输出 exit 2（其余仍 1；PointerUnreachableError 仍 1）。命令内显式 `try/catch` 且自行 `exit(2)` 的站点（taskcard 等）行为不变。新增 CLI 级拒绝矩阵覆盖八条代表命令（含位置参数 taskcard 与 stage 穿越 gate），锁定「exit 2 + 不越界写盘」。 全量「命令注册表统一参数解析」属架构级重构，本变更只收「用法错退出码 + 消毒回归矩阵」这一可验证核心；注册表化留待专项（已在报告批 6 中单列）。

## D-cli-entry-037@v1 2026-11-30-command-registry——新建 `src/command-registry.js`：声明式 `COMMAND_CHANGE_ARGS`（flag / positional；只登记参数确为
状态：implemented
变更：2026-11-30-command-registry
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-command-registry/design.md
文件：src/command-registry.js, src/index.js, test/command-registry.test.mjs
最近确认：2795b4c07b70215d1375e6f0adae2cd2d92f4cee
理由：新建 `src/command-registry.js`：声明式 `COMMAND_CHANGE_ARGS`（flag / positional；只登记参数确为变更名的命令），`extractRegistryChanges` 支持 `--change v`、`--change=v` 与位置参数；`validateRegistryCommand` 逐个走 `assertSafeChangeName`（usage 错误 → main catch exit 2）。`src/index.js` 在 `filteredArgs[0]` 解析后、分发前调用中央校验；命令内既有断言保留（幂等双保险，防未来分支绕开）。新文件补录 `_module-map.yaml` cli-entry paths。

## D-cli-entry-038@v1 2026-11-30-lint-undef-gate——根因治理：本日审计 4 处 no-undef 长期存活的土壤是 lint 门（`node test/check-syntax.mjs` → `node --ch
状态：implemented
变更：2026-11-30-lint-undef-gate
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-lint-undef-gate/design.md
文件：eslint.config.mjs, src/flow.js, test/_static-lint.mjs, test/check-syntax.mjs, test/lint-gate-undef.test.mjs
最近确认：d13cda517292d2b2a5b827dc33e3c092634c95a1
理由：根因治理：本日审计 4 处 no-undef 长期存活的土壤是 lint 门（`node test/check-syntax.mjs` → `node --check`）结构上只做语法解析、不做作用域解析。方案：①仓内落 `eslint.config.mjs`（ESLint 9 flat config：error 级零误报小集——no-undef/no-const-assign/no-dupe-keys/no-unreachable/no-func-assign/no-dupe-args/no-self-assign/no-import-assign/no-class-assign/no-unsafe-finally + node globals 白名单；不引 eslint 依赖，npx 运行时拉取锁 9.39.5）；②check-syntax.mjs 在既有并行语法检查后加第二阶段 spawn `npx --yes eslint@9.39.5`——eslint exit 1（真违规）聚合为 lint 失败，exit ≥2 或 spawn error（工具不可用）warn 留痕跳过（与 local.yaml unavailable 键同语义的 fail-soft，网络/离线不误伤）；③`.sillyspec/local.yaml` `commands.lint` 从未配置（收口 lint 门一直空转留痕跳过）→ 写入 `node test/check-syntax.mjs`，收口实测门真正跑起来。顺手清零唯一存量命中（flow.js writeFlowState 冗余 `substeps: {}` 重复键，最后深合并键恒产出对象、删除行为等价）。

## D-cli-entry-039@v1 2026-12-01-flow-done-archive-landing-semantics——- 根因（本变更负责的那半边）：`src/flow.js` 收口时无条件打印「✅ flow done 完成……change 已归档注销」，即便归档件尚未落库（r
状态：implemented
变更：2026-12-01-flow-done-archive-landing-semantics
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-01-flow-done-archive-landing-semantics/design.md
文件：src/flow.js, src/run/flow-done-terminal.js, test/flow-done-terminal.test.mjs
最近确认：e18122d2e178fd2bfb9d50450cceb8698b236258
理由：- 根因（本变更负责的那半边）：`src/flow.js` 收口时无条件打印「✅ flow done 完成……change 已归档注销」，即便归档件尚未落库（repo 模式）；尾部 epilogue 的 🚨 补救发生在 ✅ 之后，tail 消费（agent/人）得到假成功。修法：终态行改由纯函数 `renderFlowDoneTerminalLine` 渲染——repo 且未落库输出「📦 已归档（半态）」并指向尾部 🚨；repo 已落库与 platform/never 保持「✅ flow done 完成」。 - 分工（用户拍板）：`runArchiveChain` 13xx 段的 doc_tracking 分支（platform 抑制 🚨/命令、repo 命令前置 add）由并行变更 `2026-12-01-archive-epilogue-doctracking` 承担，本变更**不触碰 `src/run/complete-handlers.js`**，纯函数放独立新模块 `src/run/flow-done-terminal.js` 以零冲突。 - `flow.js` 提前读一次 `docTracking` 与 `computeArchiveLanding`（repo 才重算），终态行与尾部 epilogue 复用同一快照，避免重复 git 子进程。

## D-cli-entry-040@v1 2026-11-24-token-commit-change-dir-attribution——现行规则（2026-11-08-bare-commit-attribution-narrow、2026-11-13-flow-done-patch-refree
状态：implemented
变更：2026-11-24-token-commit-change-dir-attribution
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-24-token-commit-change-dir-attribution/design.md
文件：src/flow-parity.js, src/flow.js, src/foreign-declared.js, src/task-tick.js, test/commit-attribution-split.test.mjs, test/flowdone-disposition-drift.test.mjs, test/task-tick.test.mjs
最近确认：560518b6462aa023303c617b9e03133c793fdc03
理由：现行规则（2026-11-08-bare-commit-attribution-narrow、2026-11-13-flow-done-patch-refreeze-skip-on-rework）把「标题含 task-NN token、未提变更名」的提交一律算作当前变更的提交——`src/flow-parity.js` 的 `detectPatchDrift` / `deliveryFaceAnchoredAfter` 用 `/task-\d+/` 分支，`src/foreign-declared.js` 的 `buildCommitAttribution` 打 `tokened` 标记、`isForeignByCommit` 对 `tokened` 恒判 own。决策 D-core-engine-049 当时的理由是「token 无变更名限定，区分不了是谁的 task」，取舍为保守 own。该前提在共享仓多会话并行下失效：每个会话都按 task token 约定提交，于是别人的提交全被算到当前变更头上——multi-agent-platform 仓 2026-11-24 实证：冻结补丁由 7 文件膨胀到 34 文件（仅 3 个属于该变更），已通过的评审被隔离作废，每次重跑再触发。 本变更在「分不清」里分出一类分得清的：实证中 5 笔被误判的提交全部触及了各自变更的目录（`.sillyspec/changes/<其变更名>/…`）。这不是巧合——task tick 给出的提交指引把该变更的 tasks.md 与 task-ticks.jsonl 侧车随交付同一提交入库，所以一笔任务提交触及哪个变更的目录，就是它属于哪个变更的提交事实。新规则：无名 task 提交按其触及的变更目录归属——触及了他变更目录且不含本变更，则不是本变更的；什么变更目录都没触及，仍然分不清，维持保守 own（2026-11-13 坑的返工提交形态由其回归 test ⑦ 守护，不得回归）。判定收敛为单一纯函数，提交级（漂移检测）与文件级（归属切分、冻结面过滤、hunk 归属）共用，防两处口径再漂。 调研中还发现同一处的第二个侧面：漂移检测的条件是「提本变更名 或 含 task token」，没有「标题未提任何变更名」这个前提——一笔标题明确写着别的变更名、又带 task token 的提交，也会被算到当前变更头上。文件级的 `buildCommitAttribution` 没有这个问题（只对无名提交看 token）。其表现是既有用例 test/thin-done-dirty-gate.test.mjs「FR-01 detectPatchDrift：全角括号交付提交判 drifted」自 2026-11-13 起在主干上即红（本变更动码前核对：四个相关测试文件 19 例，18 过 1 败）。新判定函数先看标题提没提变更名（提了按名字定），没提才看 token，该侧面随之一并修正。 「分不清」这一类的实测规模比预想大（见风险节）：平台仓另一个变更收口时，窗口内 17 笔无名 task 提交既不写变更名也不触及变更目录，冻结补丁 45 文件中只有 12 个属于该变更。用户据此选定追加作者身份补判（FR-07）：这些提交的作者全部不是该变更自身提交的作者。做法是在「分不清」这一格内再看一层提交事实——先从窗口内「标题提及本变更名」或「触及本变更目录的 task 提交」算出本变更作者集，无名 task 提交的作者不在集合内（且集合非空）即判他侧。它只作用于已经分不清的提交，不触碰具名提交与触及变更目录的提交；本变更没有任何自身提交时无从比较，维持保守。被排除的提交在收口提示里点名，漏判可见。

## D-cli-entry-041@v1 2026-12-01-flow-reject-platform-sync——缺口实证（上轮 4 个废弃变更处置中发现）：`cmdFlowReject`（src/flow.js ~3565）只写本地 flow-state.yaml 留痕、
状态：implemented
变更：2026-12-01-flow-reject-platform-sync
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-01-flow-reject-platform-sync/design.md
文件：src/flow.js, test/flow-protocol.test.mjs
最近确认：155b67dd01ecc4f33ae6cd22962830f096a9d85a
理由：缺口实证（上轮 4 个废弃变更处置中发现）：`cmdFlowReject`（src/flow.js ~3565）只写本地 flow-state.yaml 留痕、不触发平台同步；而 bg 轮终态补推扫描 `collectTerminalSyncPending` 只枚举 `status=archived/deleted` 目录态——rejected 变更目录仍留在 `changes/` 下，永远不会被自动补推，平台镜像滞留在最后一次同步的旧阶段（本次实际发生：4 个 reject 后均需手动 `platform sync --change` 补推）。修法=在 cmdFlowReject 尾部（writeFlowState + 控制台输出之后）加 `try { await triggerSync(cwd, change) } catch { /* 同步绝不阻断协议面 */ }`，与 flow start 尾部先例（flow.js:1329「对齐 run 族语义：尾部 best-effort 后台推」）完全同款。不选「把 rejected 纳入终态补推枚举」：rejected 非终态（可被 `flow approve --user-confirmed` 翻越复活），不该走墓碑通道。

## D-cli-entry-042@v1 2026-12-04-review-pipeline-tiers——把轻量道评审从「完整评审 / 不评」二值改为 L0/L1/L2 三档，并补两道后处理。
状态：implemented
变更：2026-12-04-review-pipeline-tiers
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-04-review-pipeline-tiers/design.md
文件：src/flow-review.js, src/flow.js, test/flow-done-preflight.test.mjs, test/flow-review.test.mjs
最近确认：1c8a4bf09964b37527a355b336144fd72e2f98f4
理由：把轻量道评审从「完整评审 / 不评」二值改为 L0/L1/L2 三档，并补两道后处理。L0 = 零 LLM 机械筛：`filterReviewableFiles` 解析 `change.patch` 的 `+++ b/` 路径，排除 docs/测试/生成物，`codeFiles` 为空即豁免；同时现有五路信号与不可逆面规则都归到同一纯函数 `classifyReviewNeed`，返回值新增 `lane`。L1 = 分组快评：`renderQuickReviewTaskbook` 只查 3 条 P1（FR 兑现/盲维真实性/声明边界），按目录挂内置规则集（`src/stages/`→prompt 契约、`src/hooks/`→路径安全、`docs/prompt/`→镜像一致），并要求每条 finding 带 `location`+`evidence`。L2 = 现有完整任务书，只给不可逆面（迁移/DDL/权限/删除/加密/跨仓冻结 repos>1）。后处理 `factCheckFindings` 解析 hunk 行号区间，把行号漂移与无证据的 P2/P3 降级为 warnings（不改 verdict、不删 findings）。预算经 `readFlowConfig` 三键注入任务书，未配置时零差异。选择「先不改 verdict、只 warning」是因为机械 fact-check 有误报可能，直接删 finding 会把真问题误杀；收敛靠任务书纪律（无证据不得列入）+ 输出提示，不靠 CLI 静默改写评审结论。

## D-stages-013@v1 空结果不能证明没有能力
状态：implemented
变更：2026-12-14-runtime-capability-facts
原编号：D-002@v1
锚点：src/stages/plan-postcheck.js:268
最近确认：5d6001ff4037744c47219754a51c146174bb7738
理由：我的判断：分开保留文件可读性、解析结果和路径核验。只有确认配置有效且没有条目时才报告无关联注册，其他情况说明未知或部分核验。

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

## D-stages-014@v1 轻量入口复用现有校验与批准门，单目标免额外问卷且不新增必调命令
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-003@v1
锚点：src/flow.js:3400
最近确认：c313d473
理由：我的判断：复用既有门禁通道并按需激活。src/stages/brainstorm.js:58 的早期规模筛查前先展示事实并核对原始完整范围，防止未见全貌即早退缩减；轻量入口沿用 src/flow.js:990 清晰度门与 src/flow.js:3400 的 computeSpecFaceChecks（flow verify-drafts 与 flow approve 同源校验），单目标仅复用 proposal.md 成功标准与一句边界结论、零额外文件与长表，多目标或存在延期/取消/待定/拒拆映射时核对结构化清单。需改走完整流程时仅提示并等待用户显式 --upgrade-thick 同意门，不新增必调命令也不自动升厚。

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

## D-runtime-043@v1 CLI 缺陷登记：execute 自动勾选不核验提交归属——他变更提交按 task-NN×allowed_paths 交叠误勾本变更任务
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-013@v1
锚点：src/run/complete.js
最近确认：c313d473
理由：根因在 src/run/complete.js:autoTickTasksFromCommitSubjects（2026-12-15 行号约 1562-1629）：扫描最近 20 笔提交（有 execute run-id 时 HEAD~20..HEAD，否则 -20）的 subject task-NN token，仅与**当前变更**任务卡的 allowed_paths 做交叠核验，不校验提交 subject 括号内所属变更名是否等于 changeName，也不要求提交在当前 execute run 之后。隔离复现（临时 specBase 放 B 真实任务卡副本，cwd 指向主仓只读 git log）：全未勾起点一次运行误勾 task-02、task-03；已完成 task-01/02 起点再次误勾 task-03；来源为 A 包提交 72e75804（runtime-capability-facts task-02，触及 _module-map.yaml 与 B task-02 卡交叠）与 5d6001ff（task-03，触及 prompt.js/stage.js/brainstorm.js 与 B task-03 卡交叠）。归属判定：工具通用执行进度归属缺陷，非外部 Agent 行为。处置边界：按用户裁定优先独立变更治理（建议变更名 2026-12-15-auto-tick-cross-change-attribution），不得混入 B 业务提交；修复前每次 Wave 收口前后核对 tasks.md，禁止依据无当前变更提交证据的自动勾选跳过任务。修复方向候选：(a) subject 括号内变更名必须等于 changeName 才计入证据；(b) 仅计入当前 execute run-id 落盘之后的提交；(c) 两条件同时满足。
复潮条件：独立变更修复 autoTickTasksFromCommitSubjects 跨变更归属核验并合入后复核本条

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

## D-core-engine-106@v1 父包归档后子包交付终态保护——已纳入正式联合结论的子包冻结重开/重签发，后续需求另立变更
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-014@v1
锚点：src/master-status.js
最近确认：e4564e5d
理由：新增唯一来源 childDeliveryTerminalGuard(specBase, changeName)（src/master-status.js）：父包仅在 changes/archive/<parent>/ 在场（resolveParentDir archived）且其 joint-acceptance.json current.childDeliveries 收录本子包（按 childDir / childId 身份，与当前 ownership 轮次状态无关——轮次已被改写恰是要拦的事实）→ 冻结 child_delivery_frozen_parent_archived；归档父包 joint 损坏 / 不可读 → 同样 fail-closed（parent_joint_unreadable）；父包活动在场或未收录（如可选子包未纳入结论）→ 不冻结。冻结子包的以下入口同源阻断并给恢复指引「保留历史交付（轮次已纳入父包归档联合结论）；后续需求另立新变更或经父包修订版新建子包」：reopenStage（经 invalidateReopenedRound，含级联 stale 到 execute 的任意阶段重开）、invalidateChildDeliveryRound、issueChildDeliveryRound 新轮次签发、progress update-step / complete-stage（含 --force）对 brainstorm/plan/execute 阶段、flow start/approve/reject 收编写入；子包 archive 阶段推进与 run archive 照常兼容（父归档后子包继续正常归档）。与既有决策的差异：§7.7 残余 (c) 由「登记不阻断」改为「阻断」；父包活动时的重开语义不变（子包重开失效旧轮次、父包须重验）。

## D-cli-entry-044@v1 已交付子包流程归属保护——flow 收编写状态前核对受管关系、真实流程身份与交付终态
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-015@v1
锚点：src/flow.js
最近确认：e4564e5d
理由：新增 childFlowLaneAdmission(specBase, changeName, { cwd })（src/master-status.js，唯一来源）：identifyManagedRelation not_managed → 非受管放行（普通变更行为不变）；mixed_role / 归属损坏不可读 / 父清单不可用 / 未列入父 active → fail-closed；kind child 且 ownership roundState=delivered（含有效 deliveryRoundId）→ child_delivered_lane_frozen；进度库 execute 阶段 completed（完整流程已正式完成）→ child_run_path_completed；未交付骨架 / 在途（pending、invalidated 且 execute 未完成）→ 放行（合法未交付骨架仍可独立选择轻量或完整流程）。消费：flow start 的 adopt / 新建分支在写 flow-state 前按全部条件核验；resume 分支（flow-state 已在场）只核受管关系与身份（已交付轻量子包的重入恢复简报为既定恢复面，照常放行，其字段写入不改变交付身份）；flow approve / flow reject 在无 flow-state 时写入前同核。阻断文案给指引「已正式交付的子包不得收编改写流程归属；后续需求另立变更」。flow start 既有内联归属守卫改由该函数替代（单一来源）。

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

## D-cli-entry-045@v1 2026-12-17-contract-rename-bare-type-manual——`src/contract-reconcile.js` 的「改签名」对账对符号名做全仓 `git grep` 旧形态残留检查。
状态：implemented
变更：2026-12-17-contract-rename-bare-type-manual
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-17-contract-rename-bare-type-manual/design.md
文件：src/contract-reconcile.js, test/contract-reconcile.test.mjs
最近确认：50d179c9ff22d564e7b66a2d2e34739b7a43a581
理由：`src/contract-reconcile.js` 的「改签名」对账对符号名做全仓 `git grep` 旧形态残留检查。 当 design 契约行写裸类型名（如 `- 改签名 \`SubagentTaskSnapshotInfo\` @...`，语义实为同名类型 扩可选字段）时，旧名与新名相同、定义与引用本身必然命中，恒判 drift 阻断收口（坑 2026-12-15-contract-check-rename-type-false-positive）。本修复在「改签名」分支识别 无参数签名的裸符号名（不含 `(` / `)`），不再做旧形态 grep，直接归 manual 并附 「裸类型名」说明交人判；带参数签名的改签名仍走原旧形态 grep 判定。

## D-worktree-018@v1 assess 契约增量字段 + apply --json 新错误码（三态 decision 不变）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-003@v1
锚点：src/worktree-apply.js:assessApplyRisk
最近确认：81c1ea7c
理由：我的判断（用户 2026-12-19 接受）：`assessApplyRisk` 返回值新增只读字段 `deliveryTarget{ lane, targetBranch, repo, tip, round, roundState, readyForApply, alreadyIntegrated, defects[] }` 与 `scale{ files, additions, deletions, test{files,additions,deletions}, generated{…}, other{…}, unclassified{…}, sources[] }`；`decision` 三态 `SAFE|WARNING|BLOCKED` 不变（受管子包轮次未签发 → BLOCKED，reasons 明确「禁止 apply 与 cleanup，先完成 execute 由父包签发轮次」）。`apply --json` 失败回执新增 error 码 `managed_child_requires_target_branch` / `managed_relation_defect`，沿用既有 `ok:false + error + errors[]` 结构（r4 D-021 契约增量兼容）。
故障面：无（纯增量）。
退役判据：沿用 D-001@v1。

## D-cli-entry-046@v1 轻量道文档协议采用代别 v3 增量演进（方案 A）
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-001@v1
锚点：src/flow-draft.js:56
最近确认：151bd597
理由：采用方案 A：在现有 Markdown 文档协议上新增代别 v3（draft-ledger schemaVersion 3）；design 改为做法概述 + 风险自判表 + 按需展开；动码后 flow done 增加 diff 复核与遗漏补救；FR 成功标准原文直接作为行为规定；旧 v1/v2 路径原样保留。用户 2026-12-18 选方案 A。

## D-cli-entry-047@v1 不采用结构化单源增量 + CLI 渲染视图方案（方案 B）
状态：rejected
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-002@v1
锚点：src/flow-draft.js:56
最近确认：151bd597
理由：方案 B：Agent 只填一份结构化增量，CLI 渲染全部 Markdown 视图。
否决理由：需新建结构化 schema、确定性渲染管线并为全部文档消费者重做格式兼容，改动面与双写漂移风险显著高于代别 v3 增量演进。
复潮条件：若 v3 增量演进仍无法将 Agent 撰写面压到目标，且结构化渲染管线的消费者兼容成本已通过原型验证。

## D-cli-entry-048@v1 独立评审修订：补答状态机分离、审批基线与非评审兜底
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-003@v1
锚点：src/flow-draft.js:56
最近确认：151bd597
理由：按 2026-12-18 用户独立评审与二次评审结论修订设计：原始风险自判与补答生效状态分离（effectiveRelevant = 原始相关 ∪ supplemented；effectiveExpanded 另含已存在实质作答节）；flow approve/首次 artifacts 记录逐块 sha256 spec_baseline（仅 v3、CRLF→LF 归一），补答仅可追加 missed 维度节；唯一有序状态机（--accept-risk-gap 优先判定；blocked 同摘要复述；unregisteredNewSections 必须 ⊆ signalsMissed 并登记 supplemented；pending-reverify 写盘 pending + 立即 exit1；所有写盘保留 supplemented；归档前硬守卫）；复核绑定 design_sha256 与 LF 归一 patch_sha256，重冻结即重跑；patch 与 degraded 外仓缺失 fail-closed patchUnavailable；补齐已有文件内接口/权限/入口信号与单外仓/混合冻结聚合，不被 --no-review/L0/--turbo 跳过；--accept-risk-gap 必带理由，仅豁免 risk-recheck 的 missed/patchUnavailable；三组同口径对照 21/13/7（4 行表 10、案例最小应答 12）；FR 复用需显式声明且含糊标准必须补充含强度词行为句；draftAll 默认保持 v2、flow start 显式传 v3，同步 templates/agents-instruction.md 与初始化回归；支持全部不相关简写；task-tick/flow-review 接口扩展显式入清单。

## D-cli-entry-049@v1 计划前复核六项 P0 修正
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-004@v1
锚点：src/flow.js:2324
最近确认：151bd597
理由：acceptance 子步从 ledger 未完成分支移出为独立顶层子步（补答重置 acceptance 后仍重验，ledger/patch 保持 done 不重跑实测）；--accept-risk-gap 判定后置于审批有效性/基线完整性/补答范围/低确定性裁决前置校验、仅优先于 blocked 复述与正常 done；assertV3ArchiveGuard 前置于 archive 分支入口，先于 close-receipt、runArchiveChain、child round 签发与 change-patch 回填等一切副作用；patch 不可得不再用 'unavailable' 哨兵，改为规范冻结指纹 patch_fingerprint（含 patch 正文与 savedAt/head/baseline/patchStatus/patchSha256/外仓元数据）与 patch_identity_reusable，元数据变化即失效且不可跨轮复用裸哨兵；risk-triage/risk-signals 为零仓内 import 叶模块，risk-recheck 与 flow-review 只依赖叶模块互不 import，flow-draft 只依赖 risk-triage；既有 CLI v2 夹具显式 --doc-protocol v2 保留原断言，新增默认 v3 全链路 E2E；补答→失效→重验→归档全链路与六项反例纳入 test/flow-v3-e2e.test.mjs。

## D-cli-entry-050@v1 执行前复核五项修订：首次补答候选、可达重批、两条E2E、最新落盘状态、受影响测试
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-005@v1
锚点：src/flow.js:2324
最近确认：151bd597
理由：1) verifyThinDocsV3 基线层仅校验既有正文块不变与新增块为维度节，首次补答候选维度不得因 effectiveRelevant 白名单提前拒绝，交由 risk-recheck 校验 unregisteredNewSections ⊆ signalsMissed 后登记 supplemented 并失效重验；2) flow approve 重批对当前正文做结构校验与低确定性门（不被旧基线漂移阻断），通过后建立新 spec_baseline，旧基线追加 spec_baseline_history 审计并重置旧补答/豁免；3) test/flow-v3-e2e.test.mjs 增加首次合法补答收敛、正文漂移→撤销批准→重批建新基线→恢复收口两条完整 E2E；4) risk-recheck 与 assertV3ArchiveGuard 每次判定前从磁盘重读最新 flow-state.yaml，不依赖 mark() 前内存快照；5) 既有测试仅按实际受影响范围加 --doc-protocol v2，保留原行为断言并运行所有实际改动的测试。design/requirements/plan/task-01/04/08 已同步。

## D-cli-entry-051@v1 独立实现复核返修：重批失效、基线完整性、冻结可用性、实测对照与 acceptance 统一
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-006@v1
锚点：src/flow.js:2497
最近确认：151bd597
理由：1) v3 重新批准时重置 artifacts/contract/acceptance/risk-recheck/review 子步、清空 acceptance/accept_contract_drift 签收并隔离旧 review.json，新基线使旧结果失效；2) splitDesignBlocks 报告重复标题；validateSpecBaselineIntegrity 逐块校验完整有序基线（既有块前缀+顺序+哈希，新增块仅允许追加维度节且归档守卫要求已登记 supplemented），verifyThinDocsV3/risk-recheck（先于 accept-risk-gap）/归档守卫三路共用且不跳过；3) risk-recheck 按 flow.js 包装形态解析 meta，纯外仓完整冻结可用，主仓元数据缺失、外仓缺正文或缺摘要均 patchUnavailable 且不可跨轮复用；4) parity 测试用真实归档输入+结构化 fixture 由 draftAll 生成并填写实际文档后计算单元与行数，明确 ≤82 只适用全不相关最小填写（实测81），空骨架77/两维展开88独立记录，不降低标准；5) 删除 ledger 分支内重复 acceptance 实现，统一到独立顶层子步并重算契约需人判行。

## D-cli-entry-052@v1 二次复核返修：审批有效性前置、补答摘要失效与评审绑定
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-007@v1
锚点：src/flow.js:1846
最近确认：151bd597
理由：1) flow done 入口在所有子步缓存跳过之前执行 v3 审批/缓存有效性前置门：先检查 spec_approved（reject 后立即阻断），再校验基线完整性与补答内容摘要；reject 统一失效 artifacts/contract/acceptance/risk-recheck/review、清空 acceptance/accept_contract_drift/review_binding 并隔离旧 review.json；归档守卫再次核对最新批准状态、补答摘要与 review_binding。2) 新增 computeSupplementDigest：对基线外维度节按顺序逐块哈希，登记/重验时写 risk_recheck.supplemented_digest；摘要变化即统一失效依赖子步并隔离旧 review.json，contract 等重验。3) 新增 review_binding：评审完成时绑定 design_sha256 与冻结 patch_fingerprint；后续复用前校验，失配即隔离 review.json 并重评；归档守卫校验 review_binding 与当前 design/冻结指纹。4) 新增两条真实 CLI 回归（reject 后补 PASS review 不得归档；补答契约改动后 contract 必须 reconverge 且旧 review 隔离）。

## D-cli-entry-053@v1 三次复核返修：拒绝优先于 autopilot 与评审派发一致性
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-008@v1
锚点：src/flow.js:121
最近确认：151bd597
理由：1) 抽取 specApprovalValid 统一审批有效性：未被 flow approve 显式翻越（spec_rejected_superseded_at）的拒绝优先于历史 autopilot；flow done 入口、artifacts v2/v3、risk-recheck 前置与归档守卫全部改用同一判定；reject 继续统一失效依赖结果。2) 建立评审派发/结果回收/缓存复用/归档四环节一致性：渲染评审任务书时写 review_dispatch {id, design_sha256, patch_fingerprint, head}，任务书要求 review.json 回写 reviewDispatchId；回收时校验派发 ID、design 摘要与冻结指纹，过期/跨冻结面结果隔离并 exit 1；review_binding 记录 dispatch_id，缓存复用前置门与归档守卫同时核对 dispatch/binding 与当前上下文。3) 新增三条真实 CLI 回归：autopilot+reject 不得归档、旧派发迟到结果不得绑定新冻结/归档、正常评审派发-回收-绑定-归档全链路。

## D-cli-entry-054@v1 四次复核返修：实际评审内容摘要与豁免分型
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-009@v1
锚点：src/flow.js:193
最近确认：151bd597
理由：1) review_binding 增加 review_kind（real/exempt/turbo）、review_sha256（实际 review.json 内容摘要）与 review_verdict，明确区分真实评审与合法豁免；豁免/turbo 不得携带 review.json。2) 抽取 validateReviewResultState 统一评审有效性判定，结果登记、缓存复用、归档守卫共同使用：核对派发身份、design 摘要、冻结补丁指纹、实际评审内容摘要与结论；缺失/损坏/被替换/FAIL/开放 P1 一律禁止复用旧 done，禁止 close-receipt 与归档。3) 新增真实 CLI 回归：评审 PASS 后 UI 视觉门阻断，再分别覆盖同派发 FAIL 覆盖、旧派发迟到覆盖、review.json 缺失、正常补证据续跑对照组，以及 v2 兼容路径。4) 合法免评审/turbo/v2 路径保持，正常用户操作次数不增加。

## D-cli-entry-055@v1 五次复核返修：派发三 ID 一致与评审策略前置
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-010@v1
锚点：src/flow.js:246
最近确认：151bd597
理由：1) 真实评审（real）必须存在有效 review_dispatch，派发 ID、review_binding.dispatch_id、实际 review.json.reviewDispatchId 三者非空且一致；缺任一即隔离结果并阻断，不得归档。2) 统一判定先计算当前评审策略（classifyReviewNeed + turbo 生效判定），再验证 real/exempt/turbo 缓存是否仍合法；策略要求真实评审时豁免/turbo 缓存立即失效，策略允许豁免时真实评审仍需通过内容校验。3) 新增真实 CLI 回归：无派发预置 PASS、旧豁免切换强制评审、turbo 正常豁免；保留合法免评审、v2、真实评审正常续跑对照。4) 正常路径不增加用户操作次数。

## D-cli-entry-056@v1 六次复核返修：同次读取与评审证据一致性
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-011@v1
锚点：src/flow.js:246
最近确认：151bd597
理由：1) 新增 validateReviewJsonText(raw)，validateReviewJson(path) 退化为读文件后调用文本校验；登记与 validateReviewResultState 均只读取一次 raw，同一次读取完成 JSON 解析、schema 校验、派发 ID 提取、结论判定与 SHA256。2) 抽取 validateRealReviewEvidence 供登记、缓存复用、归档守卫共享：直接核对实际 review.reviewDispatchId、binding.dispatch_id、dispatch.id 三者非空且一致；旧派发 A 或无 ID 的 PASS 覆盖均判无效并隔离。3) 新增确定性并发回归：旧 A PASS 覆盖 B、无 ID PASS 覆盖 B、相同内容重复写入正常对照；保留 v2、合法豁免、turbo 与真实评审正常续跑。4) 正常路径不增加用户操作次数。

## D-cli-entry-057@v1 七次复核返修：评审投递与已确认证据分离及归档终裁
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-012@v1
锚点：src/run/complete-handlers.js:1401
最近确认：151bd597
理由：1) 分离评审结果投递与已确认评审证据：review.json 为评审者投递面，review-evidence.json 为已确认证据（CLI 唯一写入者）——登记校验通过时以同一次读取的 raw 固化快照；重批/基线漂移/补答变化/豁免切换/turbo/缓存失效均同步删除快照（与 review_binding 同生命周期）；升级前登记的存量评审无快照时按活动文件校验通过后由 CLI 自愈补写。2) close-receipt.md 落盘即评审证据冻结点：冻结前（守卫与缓存复用前置门）快照优先校验 + 要求活动投递文件与快照一致，分叉即阻断（不自动采信任何一方）；冻结后对投递面的覆盖一律隔离不采信。3) 收据、review_binding、最终归档 review.json 必须同源于确认快照：守卫确认的快照 raw 以内存传递给 runArchiveChain（不依赖搬迁期间可能被篡改的快照文件），目录搬迁后（目录归本链独占）enforceArchiveReviewEvidence 终裁——归档 review.json 与快照 digest 一致不动，不一致/缺失则隔离为 review.json.late-<ts> 留痕后 writeAtomicSync 重放（atomic rename 替换 inode，持旧 fd 迟到写入落不到新证据路径），review-evidence.json 本体被篡改同源重放；自愈/受管/快路径三路同受终裁。收据评审行附证据快照 sha256。4) 否决「仅在目录搬迁前再增加一次读取校验」方案：仍存在校验后至搬迁的并发窗口，且不解决证据所有权。5) 新增真实 CLI 并发回归：独立写入线程等 close-receipt 出现后覆盖活动目录评审文件，旧派发 PASS/无 ID PASS/FAIL+开放 P1/相同内容四场景断言归档证据一致（经 SILLYSPEC_TEST_ARCHIVE_HOLD_FILE 测试钩子确定性化，生产零行为）+ 终裁单元回归 + 冻结前冲突阻断回归；v2/turbo/合法豁免零行为变化，正常用户操作次数不增加。

## D-cli-entry-058@v1 八次复核返修：终裁失败阻断、待终裁可恢复态与冻结点可靠落盘
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-013@v1
锚点：src/run/complete-handlers.js:1634
最近确认：151bd597
理由：1) 终裁失败必须阻断成功状态：runArchiveChain 共同路径与自愈路径的 enforceArchiveReviewEvidence 失败一律 exit 1——不注销、不标记 archive done、不宣告归档完成，输出重入恢复指引。2) 「已搬迁但终裁未完成」为显式可恢复态：identifyPendingFinalize 校验归档目录 flow-state（v3 + binding real + 除 archive/events 外子步全 done）与随目录搬迁的快照 digest 匹配 binding 摘要，flow done 入口（活动目录不在、归档目录在场）识别后经 runArchiveChain resumeFinalize 模式跳过搬迁动作、从可信快照继续终裁并走完归档收尾（注销/暂存幂等），补标 archive/events done，不要求人工搬回；早退分支「归档已完成」判定同步精确化为 archive/events 两键显式 done（旧正则把键不在场当 done 会误吞待终裁态）。3) 收据冻结点可靠落盘：v3 真实评审收据写失败阻断归档（搬迁前零副作用；豁免/turbo/v2 维持既有 fail-open）；收据落盘即写 review_evidence_frozen {at, sha256, dispatch_id} 冻结标记（冻结语义持久化，不依赖进程内存）；已冻结且收据在案重入不重写收据（保冻结原件含 generatedAt）。4) 冻结语义重入一致：validateReviewResultState 增加 frozen 维度——冻结后投递面与快照分叉属预期内迟到覆盖，不再按冻结前冲突阻断/删快照/重派发（入口门与守卫同判），留给终裁隔离；冻结后快照缺失按人为破坏阻断重评、不得静默走存量自愈重建。5) 评审证据整体失效统一入口 invalidateReviewEvidence：快照、冻结标记与已冻结收据同生命周期——凡使 review 结论失效的路径（缓存不可复用/重批/基线漂移/补答变化/豁免切换/turbo）同步隔离旧收据，杜绝「新评审 + 旧冻结收据」混搭。6) 故障注入回归（SILLYSPEC_TEST_FAULT_INJECT 仅测试钩子，生产零行为）：收据写失败阻断+重入、搬迁失败重入保持冻结（收据不重写/快照不删/冻结后覆盖不误判）、终裁隔离失败阻断+自动恢复、终裁重放失败阻断+恢复补齐。正常用户操作次数不增加。

## D-cli-entry-059@v1 九次复核返修：新轮次整体失效、受管终裁先于注销与恢复暂存一致
状态：implemented
变更：2026-12-18-thin-flow-doc-protocol
原编号：D-014@v1
锚点：src/run/complete-handlers.js:1256
最近确认：151bd597
理由：1) 新轮次整体失效旧冻结态：冻结面漂移重评、评审重新派发、新轮次重新登记三条产生新轮次的路径统一接入 invalidateReviewEvidence（旧快照/冻结标记/已冻结收据同生命周期）；登记前防御性清理残留冻结态。2) 冻结收据重用前验证轮次身份：冻结标记增加 patch_sha256，重用条件升级为评审摘要/dispatch_id/补丁摘要三要素与当前确认快照、当前冻结面一致；不一致隔离旧收据后重新合成冻结（不变轮次恢复仍不重写，e2e28 语义保留）。3) 受管锁内终写顺序（P1-1）：verifyAndExecuteProtectedArchive 增加 finalizeEvidence，全部注销点（not_managed 快路径/自愈、child 锁内、parent 锁内）一律先终裁后注销——终裁失败抛 archive_finalize_failed 保持 change active 不发布终态；外层自愈分支冗余终裁移除（锁内已做）；恢复轮 resume 后在共同路径终裁成功再注销。4) 恢复暂存一致（P1-2）：早退分支恢复补标 archive/events done 后按 changes.doc_tracking 同口径重暂存归档目录（archiveNarrowedGitAdd 幂等短路），最终暂存内容与完成状态一致；platform/never 语义保留。5) 新增回归：新轮次重新冻结（旧收据隔离/新收据引用新补丁与新评审摘要/冻结标记三要素指向新轮次）、repo 模式恢复暂存逐字一致、platform 模式恢复不暂存 changes 面、受管子包终裁失败不注销/恢复后注销（master-evidence 真实守卫夹具）。正常用户操作次数不增加。

## D-cli-entry-060@v1 2026-12-19-test-selection-review-fixes——用户评审（2026-12-19）对三变更交付的返修，四项缺口本仓占三项：① 收口选测漏跑——splitDepsByHub 按「归因里含枢纽 src 即归间接回归
状态：implemented
变更：2026-12-19-test-selection-review-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-19-test-selection-review-fixes/design.md
文件：AGENTS.md, src/flow.js, src/verify-postcheck.js, templates/prompts/taskcard-rules.md, test/deps-hub-direct-tests.test.mjs, test/execute-testcase-design-include.test.mjs, test/run-tests.mjs, test/runner-modes.mjs, test/runner-modes.test.mjs
最近确认：1da051272a9518c667d56297329a6820dac0475a
理由：用户评审（2026-12-19）对三变更交付的返修，四项缺口本仓占三项：① 收口选测漏跑——splitDepsByHub 按「归因里含枢纽 src 即归间接回归」裁剪，不知道测试文件的变更身份；直接修改的测试只要 import 了 被大量测试引用的枢纽源文件（如 quick-audit.js），就被裁出必跑集合（实测收口必跑 0 个）。修法： discoverModuleDependentTests 归因出参新增 directTests 字段（changedTests 中存在于磁盘者）， splitDepsByHub 新增 opt-in 参数 directTests（缺省空集合——既有调用零回归），成员无条件进 blocking； 两个调用点传入。② 冒烟档边界两处——清单非空但项全部失踪时当前走全量空面早退 exit 0（冒烟 语义下是静默空跑）；修法：--smoke 下 face 为空 → exit 2 fail-closed（与清单缺席同语义）。冒烟与 全量共用 test-last-failures.txt，一次冒烟全绿清掉全量失败记录；修法：smoke 模式失败清单独立路径 （test-smoke-last-failures.txt，env 可覆写）。③ 引导残留三处——flow.js 轻量道「③ 才干活——写测试、 改代码」句无最小充分验证要点（提炼一句注入，不重复全文模板）；taskcard-rules.md 残留「留 task 收口 与 verify --done」（verify 已退役）；AGENTS.md 执行顺序句未补复用优先口径。顺带：注入测试汇总 计数写死 19 与实际断言数不符——改动态计数。

## D-core-engine-125@v1 执行期裁决——sillyspec-knowledge 单 driver 两 kind 经 %P 路径分派；setup 非交互形态也安装 driver
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-020@v1
锚点：src/merge-driver-install.js:1
最近确认：384b36bb
理由：执行期裁决（非破坏性、不改 design 方案 B 边界）：①配置三条 driver——sillyspec-knowledge（kind=knowledge）、sillyspec-index（kind=index）、sillyspec-changelog（kind=changelog）；CLI `sillyspec merge-driver knowledge %O %A %B %P` 在 index.js 入口按 %P 路径分派（含 /fr/ → fr，含 /decisions/ → decision；路径不可用回退读 %A 首段节头 `## FR-` / `## D-`）；不改 merge-driver.js 核心逻辑（task-05 约束）。②installMergeDriver 幂等：.gitattributes 已存在规则行跳过不改既有行、git config 值相同不重写（重复运行 `.gitattributes` 与 `.git/config` 字节零 diff）；非 git 仓返回 skipped=not_git_repo fail-soft。③cmdSetup 在 --list 之外、TTY 判定之前调用 installMergeDriver（非交互 --json 输出含 mergeDriver 状态）；doInstall 在 skills 复制前调用（noSkills/platformMode 也执行，错误不阻断 init）。
故障面：%P 路径分派依赖 git 传路径（含 fr/ 或 decisions/ 目录名）；若未来 knowledge 文件名脱离该目录结构，回退读 %A 首段节头仍可判定（FR-/D-）；非交互 setup 输出 JSON 新增 mergeDriver 字段（向后兼容追加）
退役判据：若 gitattributes 改为分别为 decision 与 fr 配独立 driver 名（需 design 修订），本分派裁决随之退役

## D-core-engine-129@v1 实现方案选 B——延期四分类结构化（底座 D + deferrals[]）
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-006@v1
锚点：NEW:src/delivery-architecture.js
最近确认：edf12512
理由：用户选 B。底座 D：证据块 4 字段（D-001）+ `ensureDeliveryPendingQuestion` 挂起分支校验（D-004）+ `renderDeliveryBoundaryBlock` 与挂起输出追加 MASTER 备选块（D-002）+ `brainstorm.js:51-57` 重写为五步分离 + 审查清单三处（brainstorm checklist / flow SCOPE_ITEM_L1/L2）新增第三方向「延期绕过」+ `master-acceptance.md` adr 节（D-005）。在此之上 `architectureAssessment.deferrals[]`：每个 deferred item 一条 `{ itemId, kind ∈ committed-followup | excluded | optional-vision | data-dependent, trigger }`；deferrals[] 不进 manifest/digest。
故障面：Agent 误填 kind 规避 committed 义务（把承诺写成 optional-vision）——审查新方向对照原始来源核查 kind 判定 + 盲测统计误判率
退役判据：盲测连续两轮 kind 零误判且审查从不依赖 deferrals → 可降为 advisory

## D-cli-entry-061@v1 轻量道经 flowBoundaryStructureCheck 统一前门接入证据块校验
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-010@v1
锚点：src/flow.js:1102
最近确认：edf12512
理由：用户实测（.sillyspec/.runtime/logs/codex-1221-routing-flow.log）：flow start → 含 deferred 提案 → flow approve → `thin_approved`，零校验。我的判断：`flowBoundaryStructureCheck`（src/flow.js:1102）是轻量道全部入口（start / verify-drafts / approve / autopilot / 收口——:1170 与 :1191 两调用点）的统一前门且已调用 `validateDeliveryStructure`，在其 violations 聚合处追加 `validateArchitectureAssessment(proposal)` 一处即覆盖全部路径；无延期提案零触及。
故障面：轻量道前门拦截后 Agent 不知如何补证据块——文案指向字段口径（brainstorm Step 2 落盘段）
退役判据：无

## D-runtime-050@v1 完整流程 archive 首步门的「三源」= inferred ∪ named(checks)；ad-hoc 仅经 flow done --verify 进入
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-023@v1
锚点：src/run/archive-quality-scan.js:659
最近确认：10c2c07b
理由：我的判断：不新增入口。完整流程 archive 首步门的三源 = inferred（既有 test/lint 实测经适配器）∪ named（local.yaml checks）；ad-hoc 只经 flow done --verify 进入——依据父包 design「接口定义」仅列 flow 参数、「非目标」不新开顶层命令、「兼容策略」--verify 对 v3 为可选扩展不带即无行为变化。named 项在 archive 门不可解析 / 不可执行 → 阻断（父包 D-018@v2：所有模式显式项不静默降级）；充分性硬门不在 archive 门启用（父包 D-018@v2 仅 micro）。
故障面：完整流程用户想临时加一次性验证项时无入口，只能写进 local.yaml checks（持久化）或改走 flow——可接受：完整流程文档面更重、临时项需求低，C3 评估回收。
退役判据：出现真实「完整流程需要一次性临时验证项」案例 ≥2 → 给 run archive 加 --verify 透传并升本条 v2。

## D-cli-entry-062@v1 消费者分派组织——父包定形（逐处 mode 分支 + flow-micro 导出共享谓词），缺省路径零 diff
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-024@v1
锚点：NEW:src/flow-micro.js（共享谓词 isMicroAutoTicked / hasGateRun 导出位）
最近确认：10c2c07b
理由：用户选方案 A（2026-12-22 AskUserQuestion「方案选择」）。消费者各加 mode 分支（缺省路径代码行零变动、逐字不变在 diff 层机械可证），非平凡合取（auto_ticked 豁免三元组、gate run 在场）由 src/flow-micro.js 导出共享谓词供消费者复用，不在各处手写；执行器 NEW src/verify-plan.js、协议 NEW src/flow-micro.js、flow.js 仅入口与子步分派接 micro 分支（ledger 固定序重排）、archive 首步门经 runner 适配器接入（D-023@v1）。方案完全对齐父包 design Phase 0-3。
故障面：分支散落 8 处——某消费者漏分支时 micro 变更被 v3 校验以「四件缺失」拒收（父包 R-01）；由消费者测试矩阵逐消费者显式清单项拦。
退役判据：消费者数量增长到分支维护成本反超（≥15 处或出现 ≥2 次分派遗漏事故）→ 重议中轴解析器（见 D-025@v1 复潮条件）。

## D-cli-entry-063@v1 不采用中轴 doc-shape 解析器统一消费者调用面
状态：rejected
变更：2026-12-21-micro-spec-core
原编号：D-025@v1
锚点：NEW:src/flow-micro.js（落选方案的 resolveDocShape 拟落位）
最近确认：10c2c07b
理由：落选。
否决理由：每消费者改动从「加一字分支」变「改调用面」——缺省路径逐字不变不能靠 diff 机械证明、只能靠回归快照间接证明；解析器误判会同时命中全部消费者（单点失效面更大）；与父包 design Phase 2 原文有偏离需额外登记；而其集中收益在本规模（8 消费者、1 种新形态）下可由共享谓词覆盖。
复潮条件：消费者形态判定点 ≥15 处，或出现 ≥2 次消费者分派遗漏事故，或引入第 3 种文档形态（如 thick-micro）使逐处分支数膨胀。

## D-cli-entry-064@v1 cmdFlowApprove 增 micro 分支；spec_approved_channel 封闭集不扩值
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-027@v1
锚点：src/flow.js:4836
最近确认：10c2c07b
理由：我的判断（grill 修正）：cmdFlowApprove 增 micro 分支（按 st.mode === 'micro' 分派）：以 tasks.md + micro_anchor 调 buildMicroSpecBaseline 写对象基线，记 `approval: { channel: 'confirm', by, at }`；封闭集 `spec_approved_channel` 不扩值，两路径（--authorized 与 confirm）均写 `user-confirmed`（批准者恒为用户，agent 转述），路径区分只在 micro 专属 `approval.channel`。v3 路径 :4927-4948 不动。
故障面：micro confirm 路径 ENOENT 使 user-instruction 不满足时的唯一批准通道失效。
退役判据：若批准通道统一收编为单一口径（approval.channel 取代 spec_approved_channel），删除双字段映射。

## D-cli-entry-065@v1 micro 收口 11 子步键全覆盖——contract / acceptance 自动 done；risk_recheck.status 落盘
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-028@v1
锚点：src/flow.js:2888
最近确认：10c2c07b
理由：我的判断（grill 修正）：① acceptance：`acceptanceRequired`（src/flow-preflight.js:50）以 anchor.designQuestions.sections 含 entries 为门——micro_anchor 无该字段 → 恒 false → `mark('acceptance')` 自动 done（零用户动作；E2E 断言两次调用内 acceptance=done）；② contract：`reconcileContract({ designText: '' })` 返回 applicable:false → `mark('contract')` 留痕 reason=no-design-contract；③ risk-recheck：micro 复核未升档时写 `risk_recheck: { status: 'done', mode: 'micro', checkedSignals, escalate: false, at }` + `mark('risk-recheck')`；④ R-01 测试矩阵扩为 11 子步键（artifacts / contract / acceptance / ledger / patch / risk-recheck / review / probes / distill / archive / events）。
故障面：若不自动 done，micro 首次收口被验收三选一拦成第三次调用或永久卡门。
退役判据：若 flow done 子步键集再次重排，本条的 11 键矩阵随 R-01 同步更新。

## D-cli-entry-066@v1 autoTickAfterGate 逐行写精确事件 + 侧车时戳 + autopilot_ticked=N
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-029@v1
锚点：NEW:src/flow-micro.js（autoTickAfterGate）
最近确认：10c2c07b
理由：我的判断（grill 修正）：autoTickAfterGate 翻格时逐行写与 cmdTaskTick 同形的精确事件 `{ kind: 'task-done', source: 'task-tick', stage: 'tasks', detail: 'checked N→M' }`（task-tick.js:266 同款）+ `task-ticks.jsonl` 侧车逐行时戳 + 持久化 `autopilot_ticked = N`（与既有 governance-autopilot 代勾计数同字段，节奏门自动认）；micro 分支不跑 governance-autopilot 提交 token 代勾（无 token 可配对）；E2E 断言 ≥2 任务 micro 漂移重跑后收口成功。
故障面：无精确事件 + 无 autopilot_ticked → 重跑即被节奏门判单拍跳拒收（自锁）。
退役判据：若节奏门改为读 verify_plan 证据直判（不再依赖事件流），事件与计数留痕可简化。

## D-cli-entry-067@v1 ledger 代别 4 的 import 拓扑（单向）+ redraft 代别 4 no-op + 升档先迁移再补件
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-030@v1
锚点：src/flow-draft.js:1559
最近确认：10c2c07b
理由：我的判断（grill 修正）：verifyFlowDrafts / redraftMissingArtifacts 保持同步签名；src/flow-draft.js 对 src/flow-micro.js 静态 import verifyMicro（纯函数，无反向依赖），flow-micro.js 仅在 escalateToV3 函数体内 `await import('./flow-draft.js')`（单向破环）；redraftMissingArtifacts 对 schemaVersion===4 直接返回 no-op 留痕（不补三件）；cmdFlowStart micro 分支不调通用 redraft；升档序固定「先迁移 ledger 4→3 并删 mode，再调 redraftMissingArtifacts」（此时按 v3 轨补 v3 骨架，E2E 断言非 v1 指纹稿）。
故障面：代别 4 落 v1 指纹轨 → 三件被合成覆盖 micro 文件；或改 async 破坏四处调用点。
退役判据：若 flow-draft 与 flow-micro 合并为同一模块，单向 import 约定自然消失。

## D-cli-entry-068@v1 共享谓词落位 src/flow-state.js（Layer 安全）+ isMicroAutoTicked 精确式 + change 级豁免粒度
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-031@v1
锚点：src/flow-state.js:1
最近确认：10c2c07b
理由：我的判断（grill 修正）：谓词落 src/flow-state.js（仅依赖 node:fs / node:path / js-yaml，Layer 安全，sentinel-assertions.js 同步静态 import 可行）；精确式 `isMicroAutoTicked(st) = (st.mode === 'micro' || Boolean(st.escalated_from_micro)) && st.auto_ticked === true && hasGateRun(st)`；`hasGateRun(st) = Array.isArray(st.verify_plan?.items) && st.verify_plan.items.length > 0 && Boolean(st.verify_plan?.meta?.planHash)`；豁免粒度 = change 级（父包 R-07 口径接受：升档后新增任务若未补证借继承 gate run 放行，仍受 v3 全勾门与每格证据的 evidenceComplete 要求兜底）。
故障面：谓词放 flow-micro.js → sentinel 拉入较重依赖或形成循环；字面「升档后加」不可满足 → 升档哨兵豁免失效。
退役判据：若 flow-state 获得更多运行时依赖（不再是 Layer 0 叶子），谓词迁出。

## D-cli-entry-069@v1 flow.js 的 micro 收口走前置早分支（不抽公共函数）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-032@v1
锚点：src/flow.js:2032
最近确认：10c2c07b
理由：我的判断（grill 修正）：flow.js 内 micro 收口以「前置早分支」形态实现：命中 st.mode === 'micro' 走 flow-micro 编排函数后 continue 子步循环，既有 v3 内联块字节不变——不抽公共函数、不复制 v3 块；D-024@v1 的「diff 机械可证」对 flow.js 以此形态成立。
故障面：抽函数改动共享局部变量作用域 → 波及 v3 收口路径。
退役判据：若 flow.js 拆分为多模块且子步块不再共享局部变量，可改公共函数编排。

## D-cli-entry-070@v1 micro spec_baseline 为对象形态（无 blocks）；基线漂移复算在收口序 row 0
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-033@v1
锚点：src/flow.js:192
最近确认：10c2c07b
理由：我的判断（grill 修正）：spec_baseline 为对象 `{ kind: 'micro', tasks_head_sha256, anchor_sha256, recorded_at, recorded_by, source }`（无 blocks）；v3 的 validateSpecBaselineIntegrity 门以 baseline?.blocks 为门对 micro 自然不触发；micro 的漂移判定由收口序 row 0 复算两 sha 对比承担（不一致 → spec_approved=false + spec_baseline_drift=true + 失效 spec 依赖子步并拒收）；specApprovalValid 只看 spec_approved 布尔，形态无关。
故障面：字符串基线 → 入口 v3 门 / history 逻辑类型不匹配；无复算 → 基线漂移不失效。
退役判据：若 micro 基线合并入 v3 对象基线 schema（含 blocks 槽），本条升级为同一形态。

## D-cli-entry-071@v1 micro 收口全绿硬门——任一验证项失败（含非 required inferred test/lint）或 gate.action==='fail' 即阻断（B-01 修复）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-034@v1
锚点：src/flow.js:2700
最近确认：10c2c07b
理由：我的判断：阻断。原实现只筛 required===true 的非 executed 项，assessVerifySufficiency 只要求 executed∧exit 0 计数 >0——一红一绿（inferred test 失败 + lint 通过）会被判 sufficient 并 autoTickAfterGate 翻格，归档守卫/复验（shouldAutoTickFromEvidence 只查 required 项）全部放行，违反 design 收口序「验证全绿 → auto-ticked；任一失败 → 阻断」与 FR-04「统一验证计划全绿且 sufficiency: sufficient」。修法：① flow.js micro ledger 分支在 required 阻断后加 `_failedAny`（任一 status==='failed' 的证据项）或 `_gate.action==='fail'`（metrics 等未入计划失败面）即 exit 1 阻断，不写 verify_plan、不翻格；② assessVerifySufficiency 任一 failed → sufficient:false（reason 列失败项名）；③ shouldAutoTickFromEvidence 对非 required failed 项追加 item_failed:<name> 拒绝幂等补勾。v3 路径行为不变（不启充分性硬门，仅 gate FAIL 既有阻断）。新增 e2e：inferred test 失败（lint 通过）/ lint 失败（test 通过）/ 双红三形态阻断不翻格 + 修复后重跑通过；单测覆盖 mixed 一红一绿与 item_failed。
故障面：inferred test/lint 一红一绿时 sufficiency 误判 sufficient → 红测试被自动翻格并归档为已通过（验证不跳门被绕过）。
退役判据：v3 亦启用充分性硬门且统一验证计划统一判定全绿时，本条收编为通用门语义（不再仅 micro）。
