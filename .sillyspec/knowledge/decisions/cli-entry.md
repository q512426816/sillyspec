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
最近确认：3ab6876d
理由：我的判断：不新增入口。完整流程 archive 首步门的三源 = inferred（既有 test/lint 实测经适配器）∪ named（local.yaml checks）；ad-hoc 只经 flow done --verify 进入——依据父包 design「接口定义」仅列 flow 参数、「非目标」不新开顶层命令、「兼容策略」--verify 对 v3 为可选扩展不带即无行为变化。named 项在 archive 门不可解析 / 不可执行 → 阻断（父包 D-018@v2：所有模式显式项不静默降级）；充分性硬门不在 archive 门启用（父包 D-018@v2 仅 micro）。
故障面：完整流程用户想临时加一次性验证项时无入口，只能写进 local.yaml checks（持久化）或改走 flow——可接受：完整流程文档面更重、临时项需求低，C3 评估回收。
退役判据：出现真实「完整流程需要一次性临时验证项」案例 ≥2 → 给 run archive 加 --verify 透传并升本条 v2。

## D-cli-entry-064@v1 cmdFlowApprove 增 micro 分支；spec_approved_channel 封闭集不扩值
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-027@v1
锚点：src/flow.js:4836
最近确认：3ab6876d
理由：我的判断（grill 修正）：cmdFlowApprove 增 micro 分支（按 st.mode === 'micro' 分派）：以 tasks.md + micro_anchor 调 buildMicroSpecBaseline 写对象基线，记 `approval: { channel: 'confirm', by, at }`；封闭集 `spec_approved_channel` 不扩值，两路径（--authorized 与 confirm）均写 `user-confirmed`（批准者恒为用户，agent 转述），路径区分只在 micro 专属 `approval.channel`。v3 路径 :4927-4948 不动。
故障面：micro confirm 路径 ENOENT 使 user-instruction 不满足时的唯一批准通道失效。
退役判据：若批准通道统一收编为单一口径（approval.channel 取代 spec_approved_channel），删除双字段映射。

## D-cli-entry-065@v1 micro 收口 11 子步键全覆盖——contract / acceptance 自动 done；risk_recheck.status 落盘
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-028@v1
锚点：src/flow.js:2888
最近确认：3ab6876d
理由：我的判断（grill 修正）：① acceptance：`acceptanceRequired`（src/flow-preflight.js:50）以 anchor.designQuestions.sections 含 entries 为门——micro_anchor 无该字段 → 恒 false → `mark('acceptance')` 自动 done（零用户动作；E2E 断言两次调用内 acceptance=done）；② contract：`reconcileContract({ designText: '' })` 返回 applicable:false → `mark('contract')` 留痕 reason=no-design-contract；③ risk-recheck：micro 复核未升档时写 `risk_recheck: { status: 'done', mode: 'micro', checkedSignals, escalate: false, at }` + `mark('risk-recheck')`；④ R-01 测试矩阵扩为 11 子步键（artifacts / contract / acceptance / ledger / patch / risk-recheck / review / probes / distill / archive / events）。
故障面：若不自动 done，micro 首次收口被验收三选一拦成第三次调用或永久卡门。
退役判据：若 flow done 子步键集再次重排，本条的 11 键矩阵随 R-01 同步更新。

## D-cli-entry-066@v1 autoTickAfterGate 逐行写精确事件 + 侧车时戳 + autopilot_ticked=N
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-029@v1
锚点：NEW:src/flow-micro.js（autoTickAfterGate）
最近确认：3ab6876d
理由：我的判断（grill 修正）：autoTickAfterGate 翻格时逐行写与 cmdTaskTick 同形的精确事件 `{ kind: 'task-done', source: 'task-tick', stage: 'tasks', detail: 'checked N→M' }`（task-tick.js:266 同款）+ `task-ticks.jsonl` 侧车逐行时戳 + 持久化 `autopilot_ticked = N`（与既有 governance-autopilot 代勾计数同字段，节奏门自动认）；micro 分支不跑 governance-autopilot 提交 token 代勾（无 token 可配对）；E2E 断言 ≥2 任务 micro 漂移重跑后收口成功。
故障面：无精确事件 + 无 autopilot_ticked → 重跑即被节奏门判单拍跳拒收（自锁）。
退役判据：若节奏门改为读 verify_plan 证据直判（不再依赖事件流），事件与计数留痕可简化。

## D-cli-entry-067@v1 ledger 代别 4 的 import 拓扑（单向）+ redraft 代别 4 no-op + 升档先迁移再补件
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-030@v1
锚点：src/flow-draft.js:1559
最近确认：3ab6876d
理由：我的判断（grill 修正）：verifyFlowDrafts / redraftMissingArtifacts 保持同步签名；src/flow-draft.js 对 src/flow-micro.js 静态 import verifyMicro（纯函数，无反向依赖），flow-micro.js 仅在 escalateToV3 函数体内 `await import('./flow-draft.js')`（单向破环）；redraftMissingArtifacts 对 schemaVersion===4 直接返回 no-op 留痕（不补三件）；cmdFlowStart micro 分支不调通用 redraft；升档序固定「先迁移 ledger 4→3 并删 mode，再调 redraftMissingArtifacts」（此时按 v3 轨补 v3 骨架，E2E 断言非 v1 指纹稿）。
故障面：代别 4 落 v1 指纹轨 → 三件被合成覆盖 micro 文件；或改 async 破坏四处调用点。
退役判据：若 flow-draft 与 flow-micro 合并为同一模块，单向 import 约定自然消失。

## D-cli-entry-068@v1 共享谓词落位 src/flow-state.js（Layer 安全）+ isMicroAutoTicked 精确式 + change 级豁免粒度
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-031@v1
锚点：src/flow-state.js:1
最近确认：3ab6876d
理由：我的判断（grill 修正）：谓词落 src/flow-state.js（仅依赖 node:fs / node:path / js-yaml，Layer 安全，sentinel-assertions.js 同步静态 import 可行）；精确式 `isMicroAutoTicked(st) = (st.mode === 'micro' || Boolean(st.escalated_from_micro)) && st.auto_ticked === true && hasGateRun(st)`；`hasGateRun(st) = Array.isArray(st.verify_plan?.items) && st.verify_plan.items.length > 0 && Boolean(st.verify_plan?.meta?.planHash)`；豁免粒度 = change 级（父包 R-07 口径接受：升档后新增任务若未补证借继承 gate run 放行，仍受 v3 全勾门与每格证据的 evidenceComplete 要求兜底）。
故障面：谓词放 flow-micro.js → sentinel 拉入较重依赖或形成循环；字面「升档后加」不可满足 → 升档哨兵豁免失效。
退役判据：若 flow-state 获得更多运行时依赖（不再是 Layer 0 叶子），谓词迁出。

## D-cli-entry-069@v1 flow.js 的 micro 收口走前置早分支（不抽公共函数）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-032@v1
锚点：src/flow.js:2032
最近确认：3ab6876d
理由：我的判断（grill 修正）：flow.js 内 micro 收口以「前置早分支」形态实现：命中 st.mode === 'micro' 走 flow-micro 编排函数后 continue 子步循环，既有 v3 内联块字节不变——不抽公共函数、不复制 v3 块；D-024@v1 的「diff 机械可证」对 flow.js 以此形态成立。
故障面：抽函数改动共享局部变量作用域 → 波及 v3 收口路径。
退役判据：若 flow.js 拆分为多模块且子步块不再共享局部变量，可改公共函数编排。

## D-cli-entry-070@v1 micro spec_baseline 为对象形态（无 blocks）；基线漂移复算在收口序 row 0
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-033@v1
锚点：src/flow.js:192
最近确认：3ab6876d
理由：我的判断（grill 修正）：spec_baseline 为对象 `{ kind: 'micro', tasks_head_sha256, anchor_sha256, recorded_at, recorded_by, source }`（无 blocks）；v3 的 validateSpecBaselineIntegrity 门以 baseline?.blocks 为门对 micro 自然不触发；micro 的漂移判定由收口序 row 0 复算两 sha 对比承担（不一致 → spec_approved=false + spec_baseline_drift=true + 失效 spec 依赖子步并拒收）；specApprovalValid 只看 spec_approved 布尔，形态无关。
故障面：字符串基线 → 入口 v3 门 / history 逻辑类型不匹配；无复算 → 基线漂移不失效。
退役判据：若 micro 基线合并入 v3 对象基线 schema（含 blocks 槽），本条升级为同一形态。

## D-cli-entry-071@v1 micro 收口全绿硬门——任一验证项失败（含非 required inferred test/lint）或 gate.action==='fail' 即阻断（B-01 修复）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-034@v1
锚点：src/flow.js:2700
最近确认：3ab6876d
理由：我的判断：阻断。原实现只筛 required===true 的非 executed 项，assessVerifySufficiency 只要求 executed∧exit 0 计数 >0——一红一绿（inferred test 失败 + lint 通过）会被判 sufficient 并 autoTickAfterGate 翻格，归档守卫/复验（shouldAutoTickFromEvidence 只查 required 项）全部放行，违反 design 收口序「验证全绿 → auto-ticked；任一失败 → 阻断」与 FR-04「统一验证计划全绿且 sufficiency: sufficient」。修法：① flow.js micro ledger 分支在 required 阻断后加 `_failedAny`（任一 status==='failed' 的证据项）或 `_gate.action==='fail'`（metrics 等未入计划失败面）即 exit 1 阻断，不写 verify_plan、不翻格；② assessVerifySufficiency 任一 failed → sufficient:false（reason 列失败项名）；③ shouldAutoTickFromEvidence 对非 required failed 项追加 item_failed:<name> 拒绝幂等补勾。v3 路径行为不变（不启充分性硬门，仅 gate FAIL 既有阻断）。新增 e2e：inferred test 失败（lint 通过）/ lint 失败（test 通过）/ 双红三形态阻断不翻格 + 修复后重跑通过；单测覆盖 mixed 一红一绿与 item_failed。
故障面：inferred test/lint 一红一绿时 sufficiency 误判 sufficient → 红测试被自动翻格并归档为已通过（验证不跳门被绕过）。
退役判据：v3 亦启用充分性硬门且统一验证计划统一判定全绿时，本条收编为通用门语义（不再仅 micro）。

## D-cli-entry-072@v1 inferred runner 保留真实执行状态（skipped 不得映射为 executed）；零执行/全 skipped 不充分（P0-1 返修）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-035@v1
锚点：src/run/quick-audit.js:802
最近确认：3ab6876d
理由：不能。原 verifyPlanRunnerAdapter 将 rec.status='skipped'/gate.action='skip' 统一返回 exitCode 0，runVerifyPlan 又以 exitCode===0 判 executed，assessVerifySufficiency 计数 executedPassed>0 → 全 skipped 被误判充分并归档（独立复核 empty.log 实证）。修法：adapter 显式返回 status（passed→executed / skipped→skipped(exitCode null) / failed→failed）；runVerifyPlan adapter 分支优先采用 runner 返回的 status；预解析即判定跳过的项用 presetStatus:'skipped'（buildVerifyPlan 保留字段）；assessVerifySufficiency 仅计 executed∧exit 0，零执行/全 skipped 一律不充分。
故障面：零执行（无配置/全 skipped）被判 sufficient 并自动翻格归档，验证门被绕过。
退役判据：所有验证源均产结构化真实执行状态后，本条语义并入通用证据判定（D-037）。

## D-cli-entry-073@v1 验证证据绑定实际代码内容（内容指纹）；--freeze-dirty 冻结内容与验证工作区同源；漂移失效清下游并重建补丁（P0-2 返修）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-036@v1
锚点：src/verify-plan.js:374
最近确认：3ab6876d
理由：原 dirtyFaceHash 仅哈希 git status 路径列表，同路径二次修改内容不漂移；--freeze-dirty 在存在 ownership 快照/无声明面时把 ambiguous dirty 留在 dirtyWarned 导致冻结补丁只含 HEAD 不含被验证的脏内容（复核 drift/replay.log 实证：归档 patch +2 而验证运行在 a=1，重放失败）。修法：① computeCodeDirtyFace 以「path:sha256(文件内容)」聚合（.sillyspec/docs/.md 过滤口径不变），micro 与 v3 meta 共用；② --freeze-dirty 显式声明把 dirtyWarned 中 own/ambiguous 交付文件全量并入冻结面（仍排除他方声明），buildFrozenPatch 以 baseline→工作树生成含脏内容的补丁；③ 证据失效回滚（invalidateMicroEvidenceState）同时清 ledger/patch/risk-recheck/review/probes/distill/archive 与 auto_ticked，重验后重建补丁；④ 同文件二次修改 / 断点重试 / 冻结补丁重放反例 e2e 固化。
故障面：可归属路径未变但内容已改 → 旧证据/旧补丁被归档，冻结补丁重放与证据不一致（假绿归档）。
退役判据：冻结面与验证面统一由内容寻址快照管理且全场景重放一致时收编。

## D-cli-entry-074@v1 统一验证证据有效性判定（evaluateVerifyEvidence）单人裁定：首次登记/断点恢复/缓存复用/归档守卫共用；auto_ticked 不豁免真实性（P0-3 返修）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-037@v1
锚点：src/flow-state.js:56
最近确认：3ab6876d
理由：不可豁免，必须统一。原实现分叉：入口漂移只做 meta revalidate；ledger skip 的 shouldAutoTickFromEvidence 只在 !auto_ticked 时失效；hasGateRun 只查 items 非空数组与 meta.planHash；归档守卫只用 isMicroAutoTicked+revalidate——篡改 items[0]=failed 后 auto_ticked=true 直接跳过复验归档（复核 recheck.log 实证）。修法：在 Layer 安全叶模块 src/flow-state.js 定义 compareVerifyEvidenceMeta 与 evaluateVerifyEvidence({verifyPlan, metaNow})（非空结构化 items、无 failed/损坏、required 全绿、至少一项 executed∧exit 0、sufficiency==='sufficient'、meta 四元组一致）；shouldAutoTickFromEvidence/hasGateRun/isMicroAutoTicked 统一委托；micro 首次登记（ledger 后 _evFinal）、断点恢复（入口早检 + ledger skip）、缓存复用（幂等补勾/豁免）、归档守卫（_evArchive）全用同一判定；任何无效证据一律失效 ledger+下游并回滚重验，初始登记不通过直接阻断。
故障面：篡改/失败/不充分证据在 auto_ticked 豁免下被归档，哨兵/归档守卫全部失灵。
退役判据：证据判定规则若扩展新字段/状态，继续单点维护于 flow-state.evaluateVerifyEvidence。

## D-cli-entry-075@v1 checks 能力定义 / 本次选择 / 项目强制项三分（--check 不隐式执行未选项；checks.<name>.required:true 单独定义强制项）（P1-1 返修）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-038@v1
锚点：src/verify-plan.js:403
最近确认：3ab6876d
理由：三段分离。local.yaml checks 是能力定义目录；本次选择只来自 --check（micro 落 micro_anchor.checks）∪ ad-hoc --verify；项目强制项在定义上以 checks.<name>.required: true 单独标注（恒入计划）。原实现把整个 checksConfig 交给 buildVerifyPlan，--check build 仍执行未选 unused 并因 unused 失败阻断（复核 cases.log selection 实证）。修法：resolveChecksSelection({checksConfig, selectedNames}) 只返回「选中 ∪ required:true」有效 named 目录并报未知 --check / 无效强制项错误；micro computeMicroMetaNow、v3 flow done、archive 首步门共用（v3/archive 无 --check 选择 → 仅 required:true）；config-schema/config-validate 登记并校验 checks.<name>.required:boolean。
故障面：--check 选择失效、未配置选择时所有 checks 被隐式执行，显式验证语义失真/误阻断。
退役判据：若 local.yaml 引入统一任务选择清单语法，本条收编为选择清单解析规则。

## D-cli-entry-076@v1 统一验证计划执行前解析 inferred 实际命令与执行输入（按六维键跨来源合并单次执行；证据写真实命令）（P1-2 返修）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-039@v1
锚点：src/verify-postcheck.js:5221
最近确认：3ab6876d
理由：在执行前解析。原 buildVerifyPlan 只收到 inferred:{name:test,lint,command:'inferred:test/lint'} 占位 → dedupKey 与 named/ad-hoc 实命令永不相等；runQuickTestLintGate 再跑一遍 commands.test（复核 twice/double.log 实证同命令执行两次）。修法：verify-postcheck.resolveVerifyInferredEntries 在 buildVerifyPlan 前解析 test（skip→presetStatus skipped；full→commands.test / inferFullTestCommand；dynamic→deps+batches 实际命令串）与 lint（commands.lint）；实际命令+默认执行输入进计划参与六维键去重并与 named 合并为单项 shell 执行；证据 command 取解析后真实命令（adapter 不再以 inferred:* 占位/摘要覆盖）；archive 首步门用 precomputedCommands 复用既有缓存 test/lint 结果，合并项不重复执行；v3 flow done 与 micro 同源接入。
故障面：同一命令被 named 与 inferred 各跑一遍（重复耗时/输出漂移），证据列残留占位命令。
退役判据：若统一执行器直接接管 runner 命令编解码，本条收编为执行器前置解析步骤。

## D-cli-entry-077@v1 返修轮次按 MASTER 受管子包正式机制执行（revert-child → 恢复归档目录 → execute --reopen 失效旧轮次 → 新轮次交付）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-040@v1
锚点：src/master-lifecycle-ops.js:149
最近确认：3ab6876d
理由：不改 MASTER r2 / 不动三个子包边界：① 备份归档目录与父包账本；② 归档目录恢复为活跃变更；③ master branch revert-child --change 2026-12-21-micro-flow-protocol --child C1 --repo main --expect-tip bf84a464 --expect-round r1-5d9d9ffa --integrated-round r1-5d9d9ffa 在集成分支生成反向提交（9ca905a2）并写 revertedChild tombstone；④ run execute --reopen --from-step "Wave 1 执行" 置 ownership roundState=invalidated（旧 deliveryRoundId 失效）；⑤ 返修代码/测试/文档在 C1 worktree 重验后走 execute 收口（签发新轮次 r2）→ archive --confirm → worktree apply --target-branch 集成分支新轮次；不执行 merge-to-main / 联验推进。保留原始独立复核证据与反例日志。
故障面：裸改集成分支或直接重新 apply 旧轮次会绕过 revertedChild/新轮次账本，联验与追溯失真。
退役判据：若无 MASTER 受管关系（普通变更）则按普通 reopen 流程，本条不适用。

## D-cli-entry-078@v1 统一验证计划零 runner 调用时 gate 侧门仍须执行（ensureGate + precomputedRoles 防重复执行）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-041@v1
锚点：src/run/quick-audit.js:787
最近确认：3ab6876d
理由：适配器增 ensureGate({ precomputedRoles }) 兜底：flow done micro 与 v3 在 runVerifyPlan 后 gate 仍为空时调用，复用同一 pending 调用底层 runQuickTestLintGate；flow.js 按统一验证计划条目与证据构造 precomputedRoles（全 skipped→skipped；已由 shell 执行→按证据映射 passed/failed/skipped），gate 侧跳过 test/lint 重跑但仍执行 metrics / 路由 / 哨兵，保持「未配 checks 判定不变」。反例覆盖 micro / v3 全 skipped 且 --verify 通过时 metrics 失败阻断，以及 inferred 合入 named shell 时 metrics 执行且同命令仅一次。第二轮复核补混合通道：runVerifyPlan 调 runner 第二参透传 { evidence }；适配器增 precomputedRolesFor，当一角色走 adapter、另一角色合入 named/ad-hoc shell 时把已执行 shell 角色注入 gate，避免同命令再跑（micro/v3 双向反例）。
故障面：inferred 全 skipped 时仅凭 --verify 通过即归档，配置的 metrics 失败门被静默吞掉；若直接重跑 gate 又会重复执行已合入 shell 的同命令。
退役判据：若执行器直接输出 gate 侧门计划项（统一验证计划覆盖所有命令），本条可收编为执行器内建语义。

## D-cli-entry-079@v1 Git 路径解析统一采用 NUL 分隔机器输出（中文/空格/特殊字符/重命名/删除；P0-1 r3）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-042@v1
锚点：src/git-helper.js:378
最近确认：3ab6876d
理由：统一改读 NUL 分隔机器输出，不再解析默认 porcelain 的行内引号/八进制转义。src/git-helper.js 新增 `parseGitStatusZ(text)`（处理 `status --porcelain=v1 -z --untracked-files=all` 的 `XY path\0[orig\0]`，rename/copy 取新路径并保留旧路径，原样保留空格/引号/中文/换行，不 trim）、`readGitStatusZ(cwd)` 与 `readGitNameOnlyZ(cwd,args)`（`diff --name-only -z` 等）；computeCodeDirtyFace、flow changedFilesSinceBaseline / filterPreChangeUntracked / flow diff / freeze dirty split、flow-parity collectFreezeFiles / collectDeletedFace、verify-postcheck resolveVerifyChangedFiles / diff / status 面、archive-quality-scan 指纹与脏内容键、foreign-declared getMainDirtySet 统一迁移。反例：解析器单元（中文/空格/引号/rename/delete）、computeCodeDirtyFace 重命名/删除/内容漂移、中文文件真实 CLI --freeze-dirty 收口与补丁重放、断点二次修改重验重建补丁。
故障面：中文路径在默认 core.quotepath 下变成八进制转义→stat 失败标 deleted→dirtyFaceHash 恒值；--freeze-dirty 补丁或二次修改重验与验证工作区不一致。
退役判据：若后续统一以 Git 对象库/内容寻址直接采集变更面且不解析 porcelain 文本，本条收编为统一采集层契约。

## D-cli-entry-080@v1 evaluateVerifyEvidence 必须与当前预期验证计划逐项身份对账（P0-2 r3）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-043@v1
锚点：src/flow-state.js:56
最近确认：3ab6876d
理由：单点判定扩展为计划-证据对账：flow-state 导出 `projectVerifyPlanItems`（内部 `projectVerifyPlanItem`，身份字段 name/sources/required/repo/cwd/command/dedupKey/presetStatus）；`evaluateVerifyEvidence({verifyPlan, metaNow, expectedPlan})` 在结构/状态/充分性/四元组之外，将当前预期计划（显式 expectedPlan 优先，其次持久化 expected_items 快照）与持久化 items 规范化为多重集逐项比对——缺失项报 plan_item_missing、重复报 plan_item_duplicate、替换/身份不匹配报 item_identity_mismatch/plan_item_unexpected、required 变化报 required_downgrade，expectedPlan.errors/空计划/planHash 漂移均 fail-closed；无预期计划快照也拒绝（expected_plan_missing）。runVerifyPlan 证据补 dedupKey/presetStatus 身份字段；flow 首次登记写 expected_items 快照，入口早检/断点恢复/缓存复用/归档守卫全部传入当前 computeMicroMetaNow().plan 作为 expectedPlan；hasGateRun/isMicroAutoTicked/shouldAutoTickFromEvidence 共用同一判定。单元反例覆盖缺失/重复/替换/required 降级/身份不匹配/expected 错误/快照对账/无快照拒绝，E2E 覆盖删除强制项后必须失效重验。
故障面：篡改/删减持久化 verify_plan.items 后，仅凭残留项状态与 meta.planHash 仍判有效，缺失强制项被跳过直接归档。
退役判据：若验证计划与证据由单一不可变对象统一生成/校验（如签名清单），本条收编为该清单校验规则。

## D-cli-entry-081@v1 micro 作为 flow 通道内模式（mode: micro），不新开顶层命令
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-001@v1
锚点：src/flow.js:1211
最近确认：8ca89649
理由：用户定稿状态模型 `tier: thin / doc_protocol: v3 / mode: micro`，复用 flow 两调用协议与 8 子步收口管道（artifacts/ledger/patch/review/probes/distill/archive/events）。我的判断（字段层）：draft-ledger 加代别标记 `schemaVersion: 4`（可另带 `mode: 'micro'`），供 `verifyFlowDrafts` / `redraftMissingArtifacts` 按 ledger 分派——现有分派点只认 schemaVersion。
故障面：任一消费者漏加 mode 分支 → micro 变更被 v3 校验以「四件缺失」拒收；缓解=第一期逐消费者盘点（D-009）
退役判据：micro 若成为默认档且 v3 语义不再适用，可升为独立 doc_protocol 代别

## D-cli-entry-082@v1 审批口径 A——授权条件满足即零审批留痕，否则单击确认
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-002@v1
锚点：src/flow.js:2089
最近确认：8ca89649
理由：用户裁决 A：授权条件 = 用户原话含明确实施指令 ∧ `--micro` 显式 → `approval_channel: user-instruction` 零点击（留原话摘要）；条件不满足 → 回退 AskUserQuestion 单击确认 → `flow approve`。两路径都对 tasks.md 头部结构化块 + micro_anchor（flow-state，D-011 后的权威锚；draft-ledger 仅机本位缓存）取 sha256 写 `spec_baseline`，漂移即失效（沿用 v3 机制）。
故障面：agent 滥用 user-instruction 自授权——纪律面禁止 + CLI 记会话身份供审计；误用案例出现即收紧为「一律单击确认」
退役判据：平台侧提供用户授权凭据（非 agent 自述）后可改为凭据驱动

## D-cli-entry-083@v1 统一验证计划——三源共用执行器与证据模型，显式不被 skip 覆盖
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-003@v1
锚点：NEW:src/verify-plan.js
最近确认：8ca89649
理由：用户裁决：三源——动态测试推断（既有）+ `local.yaml` 开放式命名 `checks` + 零配置临时验证项（`flow done --verify "<cmd>"`）——共用执行器与证据模型，CLI 统一解析/合并去重/绑定/执行/核验并产结构化收据；显式验证不得被 skip 策略覆盖；强制验证（命令不可解析/不可执行）不得静默降级为 skipped，直接阻断；micro / v3 / 完整变更均可复用；禁止内置语言、框架及具体项目映射。
故障面：三源重复执行同一命令——按规范化命令串去重；临时项命令注入风险——执行走 shell 字符串并记录原文，责任在显式声明者
退役判据：无

## D-cli-entry-084@v1 文档面零手写——取消三件且归档禁止补生成，tasks.md 自动生成并自动勾选
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-004@v1
锚点：NEW:src/flow-micro.js
最近确认：8ca89649
理由：用户定稿：取消三件，归档时禁止补生成；tasks.md 由 CLI 自动生成（标题/范围/做法/风险/验收/任务行）作为唯一进度源，验证通过后自动勾选；复用 close-receipt.md 承载原始需求、实际变更、验证结果、风险复核与交付记录。
故障面：下游消费者（FR 索引/蒸馏/平台卡片）读缺失三件报错——第一期逐消费者加 mode 分支（D-009）；第二期前平台显示过渡形态（风险登记）
退役判据：无

## D-cli-entry-085@v2 升档判据细化——信号扫描口径、patch unavailable 升档、ledger 代别迁移、v3 门 E2E
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-005@v2
锚点：NEW:src/flow-micro.js
最近确认：8ca89649
理由：用户裁决（2026-12-21 独立复核修正）：**内容风险信号**（PERMISSION_RE / IRREVERSIBLE_DDL_RE / PRIMITIVE_RE / DECLARATION_RE / ENTRY_RE）**只扫描 +/- 增删行**（不含上下文行）；**路径风险信号**（IRREVERSIBLE_PATH_RE）检查**完整冻结文件清单**（含新增 / 删除 / 重命名）；**patch unavailable（无法冻结 diff）→ 升档**（证据不足保守升档，不走 --accept-risk-gap 静默豁免）；**升档必须迁移 draft-ledger 代别（schemaVersion 4→3 并删 mode）并验证 v3 重新审批及校验门真正生效**。我的判断（接线）：micro 复核由 flow-micro.js 的 `evaluateMicroEscalation` 承担（直接 import src/risk-signals.js，Layer 0），flow.js 在 risk-recheck 子步位置直调；src/risk-recheck.js 不改（保持「只 import Layer 0」纪律，src/risk-recheck.js:3）。「证据不足」枚举：patch unavailable / 冻结面不可判 / 验证不充分且无补充验证 → 升档；范围未声明 → advisory（显式豁免，与保守原则的一致性说明：范围闸是声明越界检测，无声明时无越界事实可判，信号闸 / 测试面闸 / 验证闸仍强制）。
supersedes：D-005@v1
故障面：代别迁移写失败 → ledger 仍为 4 → v3 校验被绕过；缓解=迁移与补三件同事务写盘 + E2E 断言读回值
退役判据：第三期样本显示某信号零有效命中可移除该信号

## D-cli-entry-086@v1 micro 的 --input 成功标准可选，验收依据 = 显式验证项 ∪ 推断面
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-006@v1
锚点：src/flow-draft.js:192
最近确认：8ca89649
理由：用户示例 `--input "修复托盘引导 JSX 引号导致前端构建失败"` 无成功标准节，验收靠 `--verify`。我的判断：首行标题仍受 10-30 字硬区间；成功标准可选——有则逐条转任务行，无则单任务行取标题；验收依据 = 显式验证项 ∪ 动态推断测试面。
故障面：零标准 + 零显式验证 → 仅推断面兜底——收据显式标注
退役判据：无

## D-cli-entry-087@v1 变更命名——推荐显式 --change，提供 --auto-name 兜底
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-007@v1
锚点：src/flow.js:1211
最近确认：8ca89649
理由：我的判断（用户 2026-12-21「同意…原独立评审意见的处置方向」整体认可后 confirmed）：提供 `--auto-name` 兜底 `<YYYY-MM-DD>-micro-<4字节hex>`（复用 run 命令兜底形态）；推荐 agent 显式起英文 kebab 名（归档可检索；AI 起名不算手写流程文档）。
故障面：hex 名不可读——仅兜底路径
退役判据：无

## D-cli-entry-088@v2 实现方案 A 的复核拓扑修订——micro 复核由 flow-micro 承担，risk-recheck.js 不改
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-011@v2
锚点：NEW:src/flow-micro.js
最近确认：8ca89649
理由：我的判断（独立复审 P2-1 对齐）：以 D-005@v2 为准——`evaluateMicroEscalation` 落 flow-micro.js（直接 import src/risk-signals.js），flow.js 在 risk-recheck 子步位置直调；src/risk-recheck.js 零改动。方案 A 其余内容（独立模块 + flow-state 锚 + 执行器、复潮说明）不变。
supersedes：D-011@v1
故障面：同 D-011@v1
退役判据：同 D-011@v1

## D-cli-entry-089@v1 交付架构选方案 C——MASTER 一二期 required + 第三期 required:false 子包
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-013@v1
锚点：src/delivery-boundary.js:107
最近确认：8ca89649
理由：用户选方案 C。独立复核结论：MASTER 三条件对完整需求全部成立——① 三期各为独立可验收交付物；② 三条独立发布回滚线；③ 单变更无法合理满足（第三期等样本数周阻塞归档；第二期跨仓独立发布）。此前 r1 把「是否需要 MASTER」建立在已缩小的第一期范围上判断（先裁剪再判拆分），确认卡未提供 MASTER 选项——本版纠正。deferred 在源码中仅留痕无跟踪（结构校验 src/run/complete.js:195、advisory src/flow.js:1095、门禁文案 src/run/prompt.js:735；归档链/收据/蒸馏/handoff 零消费），用户会被迫充当跨会话项目经理；MASTER 子包进 active 清单由 checkAdmission 全链跟踪。第三期 required:false 不阻塞父包关闭/归档（src/master-status.js:665, 697），「子包后归档场景」显式支持（src/master-status.js:472），D-014 终态保护只冻结已纳入联合验收的轮次（src/master-status.js:1344）。统一验证计划有独立价值但为 C1 硬依赖、同仓同发版——作 C1 内部 Wave，不机械拆包。
故障面：MASTER 仪式成本（子包独立流程、集成分支、accept-joint/sync-main/merge-to-main）与跨仓注册——plan 期排期；C2 双账治理
退役判据：若 C2/C3 均无需独立发布与跟踪（样本评估取消、平台适配并入 C1），可收回单变更

## D-cli-entry-090@v2 断点恢复补勾只认结构化验证证据与四元组——gate_summary 仅展示
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-017@v2
锚点：src/flow.js:2482
最近确认：8ca89649
理由：用户补充约束（2026-12-21 第 2 项）：**断点恢复自动补勾必须以结构化验证证据（`verify_plan.items`）及四元组一致性为依据，`gate_summary` 仅作展示，禁止作为验证成功的权威来源**。v1 的「按 flow-state.gate_summary 回读补勾」写法被本版取代；首次收口固定序（前置只校验结构 / 证据先持久化 / 翻格后校验完成态）不变。
supersedes：D-017@v1
故障面：verify_plan 结构损坏 / 不可读 → 补勾拒绝 → 复验重跑（fail-closed）
退役判据：同 D-017@v1

## D-cli-entry-091@v2 验证充分性硬门限定 Micro——v3 与完整流程保持原有验证策略，所有模式显式验证不得静默降级
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-018@v2
锚点：NEW:src/verify-plan.js
最近确认：8ca89649
理由：用户补充约束（2026-12-21 第 1 项）：**硬门限定 Micro**；普通 v3 与完整流程保持原有验证策略（不新增充分性门，零回归）；**所有模式的显式验证（named / ad-hoc）均不得静默降级**（不可解析 / 不可执行 → 阻断，v3 与完整流程 archive 首步门同款）。v1 未限定模式，被本版取代。
supersedes：D-018@v1
故障面：同 D-018@v1
退役判据：同 D-018@v1

## D-cli-entry-092@v2 去重键补充——合并项执行通道优先序 ad-hoc > named > inferred
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-019@v2
锚点：NEW:src/verify-plan.js
最近确认：8ca89649
理由：我的判断（独立复审 P2-2）：合并项执行通道优先序 **ad-hoc > named > inferred**——命中 named / ad-hoc 的合并项在主仓 cwd 以子进程 shell 执行（required 语义，环境与键一致）；仅 inferred 来源的项走适配器。`cwd` 维度按主仓工作目录计。
supersedes：D-019@v1
故障面：同 D-019@v1
退役判据：同 D-019@v1

## D-cli-entry-093@v2 证据绑定补充——逆向翻格回滚与提交动作触发复验
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-020@v2
锚点：NEW:src/verify-plan.js
最近确认：8ca89649
理由：我的判断（独立复审 P3-3 / P3-5）：回滚 = `untickTasksMd`（`tickTasksMd` 同族可逆纯函数，`src/task-tick.js:136`）把自动翻格的 `[x]` 还原为 `[ ]` 并删 `auto_ticked`；提交动作本身改变 head → `codeVersion` 变化 → 同样触发复验重跑（保守方向，与 patchSha256 是否变化无关）。v3 的 `anchorHash` 取 `spec_baseline` 摘要（无 micro_anchor 时）。
supersedes：D-020@v1
故障面：回滚误伤 agent 手工勾选的格子——micro 下 `task tick` 被拒绝（D-004），格子只可能来自自动翻格
退役判据：同 D-020@v1

## D-cli-entry-094@v2 统一执行器保留既有动态子集推断与 runner 语义——inferFullTestCommand 仅用于全量路径
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-021@v2
锚点：NEW:src/verify-plan.js
最近确认：8ca89649
理由：用户补充约束（2026-12-21 第 3 项）：**统一执行器必须保留既有动态测试子集推断与 runner 执行语义；`inferFullTestCommand` 仅用于原有全量路径（`test_strategy: full`），禁止统一后退化为默认全量测试**。v1「inferred 走既有 runner 适配器」保留，但删除 v1 中「命令串由 inferFullTestCommand 生成」的写法。
supersedes：D-021@v1
故障面：同 D-021@v1
退役判据：同 D-021@v1

## D-setup-010@v1 消费仓指引刷新由用户/平台会话执行，本会话仅用副本 dry-run
状态：implemented
变更：2026-12-24-agent-instructions-refresh
原编号：D-001@v1
锚点：.sillyspec/changes/2026-12-24-agent-instructions-refresh/design.md
最近确认：e1d4c577a351a885a89d3505bed8ba466f7b8866
理由：留给用户/平台会话在消费仓执行 sillyspec init --refresh-instructions --no-skills；本变更只用消费仓文件副本在临时目录做 dry-run 验证，不写消费仓。自然语言重放验收在刷新后由用户另起会话执行。

## D-cli-entry-095@v1 2026-12-24-agent-instructions-refresh——根因两层（2026-12-24 实证）：① **无发现点**——指引只在 `sillyspec init` 时写入，npm 升级后没有 update 命令、`d
状态：implemented
变更：2026-12-24-agent-instructions-refresh
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-agent-instructions-refresh/design.md
文件：src/doctor-diagnostics.js, src/flow.js, src/index.js, src/init.js, src/instruction-freshness.js, test/doctor-instruction-freshness.test.mjs, test/init-agents-injection.test.mjs, test/instruction-freshness.test.mjs
最近确认：e1d4c577a351a885a89d3505bed8ba466f7b8866
理由：根因两层（2026-12-24 实证）：① **无发现点**——指引只在 `sillyspec init` 时写入，npm 升级后没有 update 命令、`doctor` 只查 AGENTS.md 体积（src/doctor-diagnostics.js:878 detectInjectionBudget）不查版本落后、日常命令不比对，用户与 Agent 都不知道指引过期；② **init 对完整态异版本只提示不升级**（src/init.js:225-228 状态 4b："备份后删除再跑 init"）——重跑 init 也刷不了，删文件会丢仓特定节（消费仓 2026-11-29 有手改提交 `b8fe3495e`）。消费仓 AGENTS.md 停在 v3.33.1 完整态：比 4.0.1 模板少「子代理豁免」「轻量道文档协议 v3」与 micro 选道行，多一个仓特定节「完成汇报格式」。 方案（只加刷新机制与发现点，不改模板内容、不改三态既有行为）： 1. **新模块 `src/instruction-freshness.js`**（Layer 0，fs/path 外零依赖，纯函数为主）： - `parseInstructionState(text)`：`<!-- SillySpec v<X> START` → managed（追加态）；仅顶部注释 → full（完整态）；无标记 → unmarked；并识别 `@AGENTS.md` 指针。 - `checkInstructionFreshness({ projectDir, currentVersion })`：对 AGENTS.md / CLAUDE.md 逐文件产出 `state ∈ missing | current | outdated | unmarked | legacy-full`（legacy-full = CLAUDE.md 旧完整态且无 `@AGENTS.md`）。 - `splitInstructionSections(text)`：按行首 `## ` 切节，跟踪 ``` 围栏（围栏内不切，防仓特定节内代码块里的 `## ` 误切）。 - `mergeInstructionSections({ currentText, templateText, header })`：新文件 = 新头注释 + 新模板全文 + 旧文件中**标题不在新模板的 `## ` 节**（仓特定节，节内行逐字）按原顺序追加；与新模板同名的节一律取新模板。返回 `{ text, keptSections, replacedSections }`。 - `instructionFreshnessHint(projectDir)`：AGENTS.md 版本落后 → 一行提示文案；否则 null（flow start 入口用）。 2. **`src/init.js`**：`injectFullInstructions(filePath, opts)` / `injectAgentsInstructions(projectDir, opts)` 新增可选 `opts.refreshInstructions`（向后兼容）。状态 4b 在 `refreshInstructions=true` 时：同目录备份 `AGENTS.md.bak-v<旧版>-<yyyyMMdd-HHmmss>-<pid>` → `mergeInstructionSections` 产文 → temp + rename 原子写 → 输出摘要（替换 N 个模板节、保留 M 个仓特定节、备份路径）；`refreshInstructions=false` 时提示文案改为给出 `sillyspec init --refresh-instructions` 命令（不再建议删文件）。4a/状态 1-3 零变化。`cmdInit`/`doInstall` 透传。 3. **`src/index.js`**：init 专属参数解析（L358-389 段）新增 `--refresh-instructions` → `options.refreshInstructions`。 4. **`src/doctor-diagnostics.js`**：新增 `detectInstructionFreshness(cwd)` 维度（与 detectInjectionBudget 同构）：任一指引 outdated / legacy-full → WARNING + `safe_actions` 给 `sillyspec init --refresh-instructions --no-skills`（`--no-skills` 只刷指引不动 skills 目录）；全当前 → PASSED；无指引文件 → 跳过不误报。注册进 `runDoctorDiagnostics` 的 dimensions。 5. **`src/flow.js`**：`cmdFlowStart` 入口 try/catch 调 `instructionFreshnessHint(cwd)`，非空则 `console.warn` 一行；任何异常吞掉不阻断。 为什么选节级合并而不是"备份后整文件覆盖"或"仅提示"：整文件覆盖会丢仓特定节（消费仓有「完成汇报格式」节）；仅提示已被实证无效（升级三个月无人处理）。节级合并在"模板节以新为准、仓特定节保留"上确定、可解释、可单测；用户在模板同名节内的手改会被替换（如 11-29 删 verify 的对齐），但那正是模板演进的方向，且备份兜底 + 显式 flag 触发而非默认。 验收口径说明：对消费仓的实际刷新属外向动作（覆盖用户可编辑文件），机制在工具仓落地后，执行留给用户/平台会话（D-001@v1），本变更只用消费仓文件副本在临时目录 dry-run 验证；自动化断言只覆盖刷新产物含 micro 选道行，自然语言重放为人工/会话验收，数据记 tasks.md 括注。

## D-cli-entry-096@v1 micro 专用权限信号去掉裸 auth/role，只保留权限原语
状态：implemented
变更：2026-12-24-micro-escalation-governance
原编号：D-001@v1
锚点：.sillyspec/changes/2026-12-24-micro-escalation-governance/design.md
最近确认：09c12285594038c0d2a189405d793dc8329d660e
理由：MICRO_PERMISSION_RE 只保留 permission(s)/authz/authorize/acl/rbac/policy/policies/grant/revoke；裸 auth/role 不触发；路径原语 IRREVERSIBLE_PATH_RE（auth/permissions/acl/rbac/security 目录）继续兜底。原 PERMISSION_RE 常量与 risk-recheck 消费零变化。

## D-cli-entry-097@v1 2026-12-24-micro-escalation-governance——根因（2026-12-24 实证）：① `evaluateMicroEscalation`（src/flow-micro.js:205）对冻结面里任何命中测试路
状态：implemented
变更：2026-12-24-micro-escalation-governance
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-micro-escalation-governance/design.md
文件：src/change-ownership.js, src/diff-split.js, src/flow-draft.js, src/flow-micro.js, src/risk-signals.js, test/flow-micro-escalation.test.mjs
最近确认：09c12285594038c0d2a189405d793dc8329d660e
理由：根因（2026-12-24 实证）：① `evaluateMicroEscalation`（src/flow-micro.js:205）对冻结面里任何命中测试路径正则的文件一律加 `touches_test_files`，同步修改既有断言也升档——上级用真实 change.patch 复算，scope 含测试文件仍升档；② `DECLARATION_RE`（src/risk-signals.js:12）无需 export 前缀，任何 `function/class/type/interface X` 命中，`PERMISSION_RE`（:16）匹配裸英文词 `auth/role/policy`——前端组件内新增 `type VerifyTone` / `function verifyOutcome` 即 `content_signal` 升档；该词表被 `risk-recheck.js:134-149`（v3 非 micro 的补答维度判定）共享，直接收窄会波及全流程；③ `escalateToV3`（src/flow-micro.js:270）调 `redraftMissingArtifacts({ input: null })`，micro 变更无 proposal.md 可回提 criteria → proposal/requirements 空模板、design 骨架无逐字问题原文，`micro_anchor`（title/input/criteria/scope/approach/risk/checks）在场却全丢，agent 要从零重写并靠 verify-drafts 报错抄原文。 方案（三项独立、可分别验收）： 1. **测试文件策略**：新叶模块 `src/diff-split.js`——把 A 变更的 `splitUnifiedDiffByFile` 从 change-ownership.js 迁入（change-ownership.js 改 import 并 re-export，API 与 T01 等价性测试不变），flow-micro 作为叶模块可复用。`evaluateMicroEscalation` 新增 `classifyTestFileEdits({ patchText, files })`：按文件切分 patch → 对每个测试路径：① 段缺失 / `new file mode` / `deleted file mode` / `rename from` → 升档；② 修改 → 弱化判定：用例数净减少（`test(`/`it(`/`def test_` 的 + 行计数 < − 行计数）、非空断言行净减少（`expect(`/`assert(`/python `assert` 的 − 行数 > + 行数）、+ 行含 skip/only/todo/fail/xfail/skipif 标记 → 升档；③ 无弱化 → 不升档。升档时 reason 字符串保持精确 `touches_test_files`（既有断言 `reasons.includes('touches_test_files')` 零改动），细节写入 `checkedSignals`（`test_file:<kind>:<path>` 或 `test_edit_checked:<path>`）供审计。patchText 无 `diff --git` 头（不可切分）且有测试文件 → 保守升档（与现状一致）。 2. **信号收窄（隔离）**：risk-signals.js 新增 `MICRO_CONTRACT_RE`（仅导出 / 公开声明：`export (default )?(async )?(function|class|const|let|var|interface|type|enum)`、`module.exports`、`exports.x =`、`public/protected (class|interface|enum)`、python 公开 `def <非下划线>`、Go 导出 `func <大写>`）与 `MICRO_PERMISSION_RE`（权限原语 `permission(s)|authz|authorize|acl|rbac|policy|policies|grant|revoke`，去掉裸 `auth|role`）；flow-micro 的内容信号改用 MICRO_* 两项，PRIMITIVE / IRREVERSIBLE_DDL / ENTRY / IRREVERSIBLE_PATH 四项不变。原 `DECLARATION_RE` / `PERMISSION_RE` 常量与 risk-recheck 消费零变化。权限信号是否去掉裸 `auth/role` 在 spec 断点由用户裁决（见入口表）。 3. **升档骨架回填**：`escalateToV3` 读 flow-state 的 `micro_anchor` → 合成 input（`<title>；<input 原文>` + 空行 + `成功标准：` + 逐行 `- <criteria>`，与 flow start --input 格式一致）→ `redraftMissingArtifacts({ changeDir, change, input, runtimeRoot, microAnchor })`；flow-draft.js 新增纯函数 `applyMicroAnchorToDesignV3(skeletonText, anchor)`，在 v3 design 骨架上：做法概述节写入 approach；风险自判表「风险与死路」行预填「相关 | micro 风险声明升档继承」，其余三行留空待 agent 判定；文件变更清单按 scope 填 `| 修改 | <path> | micro scope 声明 |`；追加四维节骨架（标题 + `>` 逐字问题原文 + `>` 引导提示），「风险与死路」节写入 risk 文本（普通行，带升档继承注记，算实质作答）。首版骨架即回填版并记入 ledger（editRatio 不被污染）。anchor 缺失 / 损坏 → 回落现状空骨架（best-effort 不抛错）。 为什么这样拆：三项分别对应"误升档（规则）"、"误升档（信号）"、"升档后成本（骨架）"；①② 让真实需求留在 micro，③ 让确需升档的变更少写 80% 文档。不按文件数 / 行数 / 语言放宽（规约 00）；不改共享词表（risk-recheck 行为零变化）。 验收口径：消费仓刷新与自然语言重放由用户执行（D-001@v1，变更 agent-instructions-refresh）；本变更自动化断言覆盖三项规则与回填结构；`ui_prototype` 提醒为误判（动机转写含「前端组件」字样），本变更为纯 CLI 行为无 UI 原型面。

## D-cli-entry-098@v1 2026-12-24-dirty-gap-anchors-file——根因：`flow done --accept-dirty-gap` 在 src/flow.js:3741-3752 把全部范围外 dirty 文件的工作区三元锚
状态：implemented
变更：2026-12-24-dirty-gap-anchors-file
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-dirty-gap-anchors-file/design.md
文件：src/flow-parity.js, src/flow-preflight.js, src/flow.js, test/closeout-noise-fix.test.mjs, test/dirty-gap-anchors-file.test.mjs
最近确认：75772a8fafa8adf97c184248518e35aafc320f0b
理由：根因：`flow done --accept-dirty-gap` 在 src/flow.js:3741-3752 把全部范围外 dirty 文件的工作区三元锚点整体内嵌 `flow-state.yaml.accept_dirty_gap.hunks`（`{ path: anchors[] }`）——2026-12-23-micro-unarchived-diff-hint 实证 115 文件 / 5070 锚点 / 1.08MB，占状态文件 99.29%，与交付文件重叠 0；flow-state 每次子步读写都序列化整份锚点。锚点的唯一消费面是签收覆盖判定 `acceptedGapCovers`（src/flow-parity.js:526）：记录含 `hunks[path]` 且 ownership 可用 → `anchorsCoveredBy(recorded, workingHunkAnchors(own, file))` 三元覆盖（新增 hunk / 异位重现重新进缺口）；否则回退旧式 `files.includes(file)` 文件级。两处调用：权威门（flow.js:3705）与预检（flow-preflight.js:118）。 方案（只换存储位置与加载方式，判定函数零改动）： 1. **锚点外置**：`--accept-dirty-gap` 写入时把 `{ schemaVersion, change, at, by, files, hunks }` 写入变更目录独立文件 `dirty-gap-anchors.json`（temp + rename 原子写）；flow-state 的 `accept_dirty_gap` 只存摘要 `{ at, files, by, anchors_file: 'dirty-gap-anchors.json', anchors_sha256, summary: { files: N, hunks_files: M, anchors: K } }`。115 文件 × 80 字符路径清单 ≈ 10KB，摘要字段百字节级，满足 ≤30KB。文件在变更目录 → 随归档整目录搬迁留痕（与 flow-state 同生命周期，`.sillyspec/changes/*` gitignored 口径不变）。 2. **惰性加载**：flow-parity.js 新增 `withAcceptedGapHunks(accepted, changeDir)`：记录无 `hunks` 且含 `anchors_file` → 读 `changeDir/anchors_file`、校验 `anchors_sha256`（在场时不符视为损坏）→ 返回带 `hunks` 的副本；缺失 / 损坏 / 校验失败 → `console.warn` advisory 一行并原样返回（`acceptedGapCovers` 走既有文件级回退——与"ownership 不可用按文件级"同一条既有降级路径）。两处调用点（权威门、预检）在读 `st.accept_dirty_gap` 后先过此函数，再调 `acceptedGapCovers`——两路同一加载函数同一口径。 3. **写入逻辑抽纯函数** `writeAcceptedGapAnchors({ changeDir, change, files, hunks, by, at })`（flow-parity.js）：写锚点文件 + 返回 flow-state 摘要记录；flow.js 写入点改为调用它（内存对象 `st.accept_dirty_gap` 仍挂 `hunks` 供本轮后续使用，不写盘）。 4. **不动**：`acceptedGapCovers` / `anchorsCoveredBy` / `workingHunkAnchors` 语义与签名；dirty 缺口三选一阻断门；ownership foreign / ambiguous 跨变更冲突判定；`--freeze-dirty` 的 `freeze_dirty` 记录（声明面内文件通常极少，且其锚点被 resolver 的 `matchFreezeDirty` 直接消费——不在本变更范围）；`change-patch.json acceptedDirtyGap` 留痕。 为什么不是"只存摘要不存锚点"：用户边界明确覆盖判定不能弱化——没有锚点就只能文件级（新增 hunk 不拦），等于弱化。为什么不是"存 .runtime"：.runtime 是机本位运行时目录，归档跨机不可读；锚点是签收审计证据，应随变更目录归档。 验收口径：消费仓不写；归档后推送统一 `sillyspec push`（by-change）。

## D-setup-013@v1 采用方案 A——受管资产清单驱动刷新引擎
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-008@v1
锚点：src/instruction-assets.js:listInstructionAssets（NEW）
最近确认：b7f1336e
理由：用户选定方案 A（2026-12-24 brainstorm Step 4）：新叶模块 `src/instruction-assets.js` 枚举包内全部受管资产（readdirSync `templates/`、`.claude/skills/sillyspec-*`、`assets/command-cards/`，不硬编码项目/语言）→ 统一清单；writer 策略表四种（instruction 节级合并 / pointer 迁移 / skill 目录尾锚行三态 / card 锚行三态）；`init` 复制、`--refresh-instructions`、freshness、doctor 四处消费同一清单。理由：C10「未来升级持续生效」是用户重点，加 skill/卡零代码进清单；本仓 `src/command-registry.js` 注册表模式是先例；B 的 sha 三态泛化被 skill-writer 吸收为实现细节。

## D-cli-entry-099@v1 全局钩子——挂点在 dir 锚定后、outFileRedirect 激活时静默、谓词含 unanchored、浅/深两档
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-012@v1
锚点：src/index.js:main（钩子挂点）
最近确认：b7f1336e
理由：① 挂点后移至 `dir` 完成 `resolveEffectiveDir` + worktree 锚定之后、命令分发之前；② `outFileRedirect` 非空时整体静默并跳过检查；③ `outdated` 谓词 = 任一入口 `outdated ∪ unanchored ∪ legacy-full`（`modified` 归 doctor 不提示）；④ 两档深度：浅档只比锚版本（每 skill 读 1 文件）供钩子，深档版本相同时算聚合 sha 供 refresh / doctor。
故障面：`--out-file` 模式下指引过期完全无提示（接受：该模式归平台机器消费，人读路径仍提示）
退役判据：平台 spawn 侧自动刷新指引后钩子可降级为 doctor 维度

## D-cli-entry-100@v1 micro_anchor.scope 成为 Micro 声明面单一源，多消费点同源解析
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-001@v1
锚点：src/change-list.js:resolveDeclaredDeliveryFace
最近确认：d19804b2
理由：用户要求 1：micro_anchor.scope 成为 Micro 的有效声明范围，预检、归属分析、冻结、dirty 门、升档判断保持一致。代码查证：现状多处各自从 design.md 解析——预检 src/flow-preflight.js:104、权威门 src/flow.js:3550、漂移检测 src/flow.js:3389、交付锚定 src/flow.js:3471、own/foreign 声明集 src/change-ownership.js:124（declaredPathsOf → src/foreign-declared.js:191 loadOwnDeclaredSet）；micro 无 design.md → 全部空集 → dirty 门 fail-closed 把范围外 dirty 全算缺口。
故障面：scope 条目写错（路径不存在/过宽）会把面外 dirty 误判面内阻断或反之——由升档 out_of_scope 与夹带 advisory 两道既有披露兜底，不新增静默面
退役判据：micro 协议退役或 design 清单成为 micro 必备件时，本接线随 micro_anchor 退役

## D-cli-entry-101@v1 范围外 dirty 自动 advisory——零签收、零无关 hunk 锚点、归档体积不增
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-002@v1
锚点：src/flow-parity.js:collectFreezeFiles
最近确认：d19804b2
理由：用户要求 2：已确认与当前交付无关的范围外 dirty 文件自动 advisory，不要求人工签收，不记录无关 hunk 锚点。代码查证：collectFreezeFiles（src/flow-parity.js:914）在声明面非空时已把面外 dirty 分流到 dirtyOutsideFace（advisory 不阻断、只打印不落盘）；--accept-dirty-gap 的锚点写入（src/flow.js:3760 writeAcceptedGapAnchors）只记 dirtyWarned。根因是 micro 声明面为空导致所有 dirty 进 dirtyWarned。接线 D-001 后该分流自动生效；关联仓案例一归档 flow-state.yaml 1092742 字节（旧式内嵌 115 文件 hunk 锚点）即本缺陷的体积实证。
故障面：scope 过宽时本应阻断的面内缺口被降为 advisory——由 D-003 越界升档与 ownership own/ambiguous 保护兜底

## D-cli-entry-102@v1 实际交付越界在实测前自动升档 v3（与 risk-recheck 升档同结果，时点前移）
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-003@v1
锚点：src/flow-preflight.js:collectCloseoutPreflight
最近确认：d19804b2
理由：用户裁决（AskUserQuestion 2026-12-24）：选「实测前自动升档（推荐）」——预检发现冻结面候选（提交面过滤后 ∪ 独占树 own dirty）含 scope 外文件 → flow.js 渲染层调用 escalateToV3 → exit 1 提示补 design 四节后 flow approve；与现状 risk-recheck 子步（src/flow.js:4185）升档结果完全一致，只是省掉一轮实测。预检层保持零写盘，升档写盘在渲染层。（返修 P1-2 修订：原「用户确认后编辑 micro_anchor.scope 并重新 approve」出路无效——escalateToV3 已删 mode 并迁移 ledger 4→3，该编辑不恢复 Micro 声明范围；出路改为仅一条：升档不可逆，范围修正在 v3 design「文件变更清单」进行〔已按 scope 回填含目录条目〕后 flow approve；禁止要求直接编辑机器状态。）
故障面：升档时点前移后 risk-recheck 的内容信号（PERMISSION_RE 等）在升档轮不再评估——升档后走 v3 risk-recheck，micro 信号本就不再适用，无净损失

## D-cli-entry-103@v1 禁止以默认开启 --accept-dirty-gap / --freeze-dirty 或关闭归属检查解决
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-006@v1
锚点：src/flow.js:3737
最近确认：d19804b2
理由：用户要求 4 明令禁止。本变更所有放行都必须来自「声明面 + 归属证据」的判定，不来自 flag 默认值翻转；范围内未提交修改、同文件并发修改（hunk 归属 ambiguous）、归属冲突仍按既有门阻断。

## D-cli-entry-104@v1 回归形态——自包含夹具化正式测试 + 本次真实历史重放留独立证据
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-007@v1
锚点：test/micro-scope-delivery-governance.test.mjs
最近确认：d19804b2
理由：用户裁决（AskUserQuestion 2026-12-24）：案例一 2026-12-23-micro-unarchived-diff-hint（文案 1 行 + 测试断言 1 行）、案例二 2026-12-23-micro-card-verify-status-color（徽标着色 + 内部函数/类型 + 同步测试），交付文件均为 frontend/src/components/changes/detail/change-micro-card.tsx 与其 __tests__/change-micro-card.test.tsx；在隔离临时 Git 仓重放，各自叠加 115 个范围外 dirty，scope 明确声明两文件，真实 Micro CLI 全链路，一次 flow done 归档、保持 Micro、不要求 --accept-dirty-gap、不夹带范围外文件。正式回归测试提炼为最小等价夹具（自包含、跨机可跑）；本次真实历史重放（提取真实 change.patch 内容到临时仓）作为独立实测证据记录耗时 / Git 调用次数 / 验证执行次数 / 归档体积。

## D-cli-entry-105@v1 实施方案选 A——声明面单一源接线，复用既有 dirty 分流
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-008@v1
锚点：src/change-list.js:resolveDeclaredDeliveryFace
最近确认：d19804b2
理由：用户选方案 A（推荐）：新增 resolveDeclaredDeliveryFace（design 清单 ∪ micro scope），预检 / 冻结 / dirty 门 / 漂移 / 锚定 / 夹带 advisory / own 声明集统一喂入；collectFreezeFiles.inFace 改 scopeEntryMatches；预检复用顶部归属快照 + HEAD/status 签名失效；micro 越界 finding 在渲染层升档。理由：src/flow-parity.js:914 既有分流已实现 advisory 语义，根因只是入参为空（src/flow-preflight.js:104、src/flow.js:3550 从不存在的 design.md 解析）；零新门、无 scope 路径逐字不变。
故障面：六消费点任一处漏接 helper → 口径再次分叉；以单测遍历消费点入参来源钉住
退役判据：同 D-001

## D-cli-entry-106@v1 声明面消费点的匹配语义逐点统一（own 优先 / foreign 排除 / 夹带 / 漂移 / 锚定 / 声明标志改前缀匹配）
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-011@v1
锚点：src/foreign-declared.js:splitOwnVsForeignDiffFiles
最近确认：d19804b2
理由：我的判断（审查发现，主代理采纳）：design 增「消费点匹配语义矩阵」逐点列现状/目标/理由；own 优先先于 foreign、两者均支持尾斜杠目录条目（own 用 `[...ownDeclared].some(scopeEntryMatches)`；foreign 精确 get 不中再遍历键）；夹带 advisory / 漂移 / 锚定 / 声明标志同款改 scopeEntryMatches； 增量复审补三处：risk-recheck 清单外信号（src/risk-recheck.js:141，升档回填目录条目下不误拦）、hunk 归属门（src/hunk-attribution.js:176、src/hunk-attribution.js:211）、评审包分类（src/flow-review-pack.js:138）同款对齐（我的判断，采纳复审 Q6/Q7 建议）；`filterCommittedFace.isDeclared` 保持 pathMatches（其目录条目匹配为既有行为）。既有分叉（pathMatches 双向无尾斜杠前缀 vs scopeEntryMatches 精确）保留并披露为 R-09。（修订：D-004@v2 已将 scopeEntryMatches 收敛为 pathMatches 去 glob，该分叉关闭，仅 glob 分叉保留——本条以 D-004@v2 为准。）e2e 增目录 scope 场景（own 优先回归钉）与 UU 冲突形态。
故障面：foreign 排除支持目录条目后，他变更的宽目录声明（7 天内活跃）会把本变更未声明文件判 foreign——与声明面外 advisory 结果一致（不阻断不冻结），不新增放行面；陈旧/归档残留排除既有
退役判据：同 D-004（design 清单结构化条目取代字符串匹配时整体退役）

## D-cli-entry-107@v2 声明面匹配语义收敛为 pathMatches 去 glob（精确 ∪ 尾斜杠前缀 ∪ 无尾斜杠目录前缀〔与 src/change-list.js:89 双向判定在叶子路径下等价〕），目录语义跨升档保留
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-004@v2
锚点：src/change-list.js:scopeEntryMatches
最近确认：d19804b2
理由：用户裁决（计划前返修）：确保目录语义跨升档保留，增加 Micro→v3→交付范围重新解析贯通回归，兼容既有 v2/v3。scopeEntryMatches 语义收敛为 pathMatches 去 glob：精确相等 ∪ 尾斜杠目录前缀 ∪ 无尾斜杠目录前缀（`file.startsWith(entry + '/')`，file 恒为叶子路径，与 src/change-list.js:89 双向判定等价）；glob 字符仍不参与 dirty 门与升档 out_of_scope（glob 条目仅在 isDeclared 保留既有分叉）。独立归一不复用 normalizePath（会吞尾斜杠目录语义并剥括号注记）。
supersedes：D-004@v1
故障面：v2/v3 design 清单含无尾斜杠目录条目（如 `src`）时 dirty 门从面外 advisory 变面内阻断——与 isDeclared 既有语义对齐、更保守；glob 条目分叉保留并披露
退役判据：design 清单解析器改为结构化条目（显式 kind: file|dir|glob）时，本函数由结构化匹配取代

## D-cli-entry-108@v2 归属快照签名四分量（实时 HEAD / status / dirty 内容+index blob / claims 文件）——任一漂移即重解析
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-005@v2
锚点：src/flow-preflight.js:ownershipSnapshotSig
最近确认：d19804b2
理由：用户裁决（计划前返修）：冻结前必须核对真实 HEAD、相关文件 index/worktree 内容身份及影响归属判定的证据，漂移重新解析，无漂移保持一次完整归属解析。签名改为四分量：head = 实时 git rev-parse HEAD；statusSha = status --porcelain -z 全量条目 sha256；contentSha = 交付 dirty 文件 worktree 内容 sha256 串联 + git ls-files -s -z index blob 条目 sha256；claimsSig = .sillyspec/.runtime/state 下 write-claims-* / claims-* / cli-claims-* 文件 (name,size,mtime) 序列 sha256。预检时点与冻结计算前各算一次，任一分量不同 → 重新 resolveChangeOwnership 一次并留痕；新快照同时供 acceptedGapCovers 使用。E8 改为同一次 flow done 内确定性注入（验证脚本执行期间改已签收文件 / 改 staged / 新增提交保持 clean），不得仅以两次 CLI 进程间变化证明。
supersedes：D-005@v1
故障面：contentSha 对 100+ dirty 文件逐一 readFileSync（~100ms 级）与一次 git ls-files -s 批量——比 D-005@v1 多两次轻量调用，净收益仍为正（省 1 次约 1.1s 解析）
退役判据：同 D-005@v1

## D-cli-entry-109@v1 micro 分支内预检前移——runVerifyPlan 之前拦截越界与范围内 dirty，不套普通轻量验收门
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-012@v1
锚点：src/flow.js:2780
最近确认：d19804b2
理由：用户裁决（计划前返修）：task-05 在 micro 分支 runVerifyPlan 之前插入 micro 专属预检调用（collectCloseoutPreflight 同参 + ownership=ownershipSnap + anchor=null），分支内阻断 reportMidFail('ledger')（与分支内既有阻断同款，非 :3150 的 'patch'），保证越界零实测、范围内 dirty 提前阻断；渲染仅处理 dirty-gap / orphan-face / micro-out-of-scope，不套普通轻量专属验收门；通过后置 _microPreflightPassed 跳过 :3084 重复预检；断点恢复（ledger done 续跑走 :3084 既有路径——该路径除新增 ownership 入参复用顶部快照外逐字不变）照常记录签名。
故障面：分支内预检与 :3084 预检重复或遗漏（R-11）——_microPreflightPassed 标志 + E2/E3/E10 断言兜底
退役判据：micro ledger 子步与普通轻量分支合并为单一入口时，分支内预检随合并消失

## D-cli-entry-110@v1 回归补充——原始声明范围对照、验证执行独立计数器、单进程内确定性漂移注入
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-013@v1
锚点：test/micro-scope-delivery-governance.test.mjs
最近确认：d19804b2
理由：用户裁决（计划前返修）：e2e 新增 6b（案例一原始 scope 仅 tsx → 测试文件越界 → 零实测升档不归档；案例二按历史 v3 轻量道 + 115 范围外 dirty → 既有分流 advisory 一次归档）；验证脚本每次运行 append hits 文件作为独立计数器（度量与零执行断言以其为准，verify_plan 为辅）；E8 改为同一次 flow done 内确定性注入（验证脚本执行期间：A 改已签收同一 dirty 文件内容 / B git add 改 staged / C 新增提交保持 clean），两进程间断点续跑场景降为补充 E10；既有度量全部保留。

## D-cli-entry-111@v1 2026-12-24-micro-baseline-supplement-guard——缺陷根因：2026-12-24-micro-agent-experience 的两个补充写入点——`flow done --scope`（cmdFlowDone
状态：implemented
变更：2026-12-24-micro-baseline-supplement-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-micro-baseline-supplement-guard/design.md
文件：src/flow.js, test/flow-micro-protocol.test.mjs
最近确认：17dae4cbc7326eb30d7bb4818082a2d5f9f9da18
理由：缺陷根因：2026-12-24-micro-agent-experience 的两个补充写入点——`flow done --scope`（cmdFlowDone 内 legacy 检查后）与恢复简报 `--verify/--check`（cmdFlowStart 恢复分支 autopilot 声明后）——都在既有漂移守卫（v3 门 2264-2276 内联块）**之前**执行，且写入时用**当前（可能已漂移的）** anchor 重建 spec_baseline。漂移守卫随后比对「当前 anchor vs 存档 baseline」恒一致 → 放行：未授权的需求漂移（criteria/title/input/tasks 头部）被洗进新批准基线。实测双通道 exit 0 归档、spec_approved=true、收据含被篡改标准。 修法：把 v3 门内的既有漂移守卫抽成**单源函数** `assertMicroBaselineIntactOrDie({ changeDir, st, change })`——用当前 tasks.md 头部 + micro_anchor **全字段**构建现值 baseline，与存档 spec_baseline 逐 sha 比对；漂移即复刻既有动作（清 spec_approved + spec_baseline_drift 标记 + 隔离旧结果 + 报错 exit 1，文案逐字沿用），无漂移静默返回。三处接线： 1. v3 门原内联块替换为调用（行为逐字不变，单一源防再漂移）； 2. `flow done --scope` 有写入意图时（_newPaths 非空）**写入前**调用——漂移在场先被拦，补充参数无法到达写入点；零新增路径不写入不调用（后续 v3 门兜底）； 3. 恢复简报 `--verify/--check` 有写入意图时（_added 非空）**写入前**调用——同构（resume 侧只清审批与报错，不调 done 侧缓存隔离函数）。 守卫通过后才写入补充并重锚 baseline——此时重锚基于**已验证无漂移**的 anchor，只叠加本次明确补充的 scope/checks 字段，合法变化免重新审批（既有用户裁决零回归）。

## D-cli-entry-112@v1 人类可读阻断形态——显式点渲染固定七段结构，兜底点追加「下一步」尾块
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-005@v1
锚点：src/cli-result.js:renderBlockedHuman
最近确认：17dae4cb
理由：我的判断：显式接线点由 `renderBlockedHuman(result)` 渲染固定七段结构，原散文语义保留为「阻断原因」文本（不改门禁判定）；未迁移点由主入口兜底在原 console.error 输出后追加统一「下一步」尾块（resume_command + help 指引），不重写原文案。
故障面：既有测试断言阻断文案原句（如 flow.test 对「spec 断点未批准」的匹配）可能因渲染形态变化而红——迁移时保留关键短语或同步改断言为结构字段。

## D-cli-entry-113@v2 reason_code 码表治理（修订：族清单以 design 为准；复用含 verify_lint_failed / unknown_facet；applyBlockedReason 映射）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-008@v2
锚点：src/cli-result.js:REASON_CODES
最近确认：17dae4cb
理由：我的判断（采纳 Grill A 一致性层与 B P1-2）：族清单以 design 接口定义为准（approval_ 族含 baseline_drift，新增 interaction_ 族）；复用 DIAGNOSTIC 同名码时含 verify_lint_failed（不用自造 lint_failed）与 unknown_facet，DIAGNOSTIC_CODES 表本身不动；next.js applyBlockedReason 词表（archived / target_missing / ownership_missing 等）映射到 change_archived / change_not_found / ownership_invalid，原字段保留；parity 增第三条「每个 blocked|needs_user 码在命令骨架 Map 有条目」。
supersedes：D-008@v1
故障面：两表并存期映射遗漏——接线点发射表外码；parity 测试与 docs-check 兜底。

## D-cli-entry-114@v1 CliResult.status 判定规则落码表（每条 REASON_CODES 带 status 字段）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-011@v1
锚点：src/cli-result.js:REASON_CODES
最近确认：17dae4cb
理由：我的判断：规则——`--wait` 挂起→paused（requires_user=true）；解除条件是用户动作（审批 / 签收 / 裁决 / 授权：spec_not_approved / baseline_drift / acceptance_required / dirty_gap / ownership_invalid / escalated_*）→needs_user；工具 / 环境 / 验证失败需先改代码或环境再重跑（test_failed / verify_lint_failed / verify_test_failed / internal_* / pointer_unreachable）→failed；其余非 ok→blocked。每条码表条目带 status，buildResult 缺省取码表值。

## D-cli-entry-115@v1 显式阻断七段写 stderr；gate / derive / progress show 人类面 stdout 零改动
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-012@v1
锚点：src/cli-result.js:renderBlockedHuman
最近确认：17dae4cb
理由：我的判断：新接线阻断点（flow / run / task-tick / master / worktree）的七段写 stderr（与既有 flow 阻断 console.error 同流，兼容 test/flow-micro-protocol:482 等 stderr 断言）；gate / derive / progress show 人类面既有 stdout 文案零改动，仅非零退出时经兜底追加 stderr 尾块。

## D-cli-entry-116@v1 兜底只注册 exit 事件钩子、不包装 process.exit；未知命令保持既有 exit 1
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-013@v1
锚点：src/cli-result.js:installResultFallback
最近确认：17dae4cb
理由：我的判断：删除 process.exit 包装，只注册 `process.on('exit')` 钩子（钩子整体 try/catch，异常不改退出码）；未知命令保持既有 exit 1，`unknown_command` 码 exit=1；退出码以码表 exit 字段为准（usage_* 与 DIAGNOSTIC exit-2 复用码→2，其余→1）。
故障面：若未来某处用 `process.reallyExit` 或 `process.abort()` 退出（当前 src/ 零命中）将绕过钩子——parity 测试可加 grep 守卫。
退役判据：全量显式接线后兜底只剩 internal_error 面。

## D-cli-entry-117@v1 --out-file 模式跳过兜底
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-014@v1
锚点：src/cli-result.js:installResultFallback
最近确认：17dae4cb
理由：我的判断：检测到 `--out-file` 即跳过兜底（该模式为机器消费，自有 JSON 在 out 文件；尾块逃逸 stderr 无意义且可能污染调用方日志）。

## D-cli-entry-118@v1 同义阻断跨命令面退出码不同时按命令面分码，不以覆盖 exitCode 抹平
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-015@v1
锚点：src/cli-result.js:REASON_CODES
最近确认：17dae4cb
理由：我的判断：按命令面分码——`change_not_found`(2) 仅用于 gate / derive / next / handoff 面；新增 `change_missing`(1) 用于 flow / task-tick / master 面「变更不存在」，保持既有 exit 1；emitResult 仍按码表 exit 设码，不引入「调用方覆盖 exitCode」的例外（避免每个接线点自记退出码的漂移面）。
故障面：后续新增同义阻断若忽略命令面直接复用码，仍可能撞退出码——parity 单测对复用码 exit 一致性钉死，接线点 review 核退出码。
退役判据：若未来各命令面统一「变更不存在」退出码（破坏性变更）可合并两码。

## D-cli-entry-119@v1 flow status --json 的 CliResult status 以 result_status 给出（旧 status 枚举原位）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-016@v1
锚点：src/flow.js:6358
最近确认：17dae4cb
理由：我的判断：旧 `status` 枚举原位不动（旧消费方优先），CliResult 的 status 在 flow status --json 面以 `result_status` 给出，其余 6 字段（stage / reason_code / next_actions / resume_command / required_reads / requires_user）顶层同名；活跃/已归档/目录在场三形态查询成功 result_status=ok（退出码仍 0），变更不存在 result_status=blocked + reason_code=change_missing（退出码仍 1）。gate / derive / progress show / next / handoff 面无同键冲突，直接用 `status`。
故障面：Agent 在 flow status 面按 CliResult 口径读 `status` 会拿到 'active' 等旧枚举——help 卡与黑盒原则提示词写明「flow status 看 result_status」。
退役判据：若未来 flow status --json 旧 status 枚举废弃（破坏性变更）可合并回单键。

## D-cli-entry-120@v1 main catch 面 module_load_failed / internal_error 退出码保持既有 1
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-017@v1
锚点：src/index.js:emitFatalTail
最近确认：17dae4cb
理由：我的判断：按 D-015@v1 同款「按命令面分码」精神处理——main catch 面退出码保持既有 1（C7 旧退出码语义不变优先），尾块 reason_code 仍给 module_load_failed / internal_error 以满足 FR-03 分类；码表 exit=2 为 gate / derive / progress show 面语义。本任务不改 REASON_CODES（src/cli-result.js 不在 task-03 allowed_paths），正式拆码或码表加 faces 字段留待后续变更，task-08 契约文档登记该面差异。
故障面：消费方按 reason_code 查码表 exit 得 2、实际退出码 1——两码在 main catch 面语义差异须在契约文档标注。
退役判据：码表引入 faces（命令面）字段或拆出 exit 1 的 main-catch 专用码后撤销本条。

## D-cli-entry-121@v1 flow 族阻断接线取「既有散文原位 + 七段追加」并存，而非替代散文
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-019@v1
锚点：src/flow.js:emitFlowBlock
最近确认：17dae4cb
理由：我的判断（执行期裁决，非破坏性）：取并存——既有 console.error 散文逐字保留（出路口与修复指引是契约面），`emitFlowBlock` 把统一七段（reason_code 身份码 + 缺失条件 + 由 resolveRecovery 现算的下一步/完成后 + 是否需用户决策）追加其后并置 emitted（主入口兜底不再重复追加）；退出码仍由调用方既有 process.exit(N) 决定。重复文本的收敛归 C3（输出精简）。
故障面：同一阻断 stderr 出现两段文本（散文 + 七段），token 成本上升——C3 收敛前的过渡态。
退役判据：C3（2026-12-24-agent-output-slim）落地输出精简后改回「七段替代散文」并迁移断言。

## D-cli-entry-122@v1 2026-12-25-workspace-bootstrap-consistency——实测缺陷（2026-12-25 新工作区 README 会话）：平台 pointer 的 specRoot（~/.sillyhub/daemon/specs/<
状态：implemented
变更：2026-12-25-workspace-bootstrap-consistency
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-workspace-bootstrap-consistency/design.md
文件：src/config-cat.js, src/flow-parity.js, src/flow.js, src/index.js, test/config-cat-redaction.test.mjs, test/config-cat.test.mjs, test/flow-local-yaml-resolution.test.mjs, test/init-help-shortcircuit.test.mjs, test/review-inline-dispatch.test.mjs, test/turbo-docs-auto.test.mjs
最近确认：46e3bb430843357e2540ec08e78d96832fd34cc3
理由：实测缺陷（2026-12-25 新工作区 README 会话）：平台 pointer 的 specRoot（~/.sillyhub/daemon/specs/<ws>/）缺 local.yaml，而仓内 `.sillyspec/local.yaml` 在场。`sillyspec config cat` 走 `src/config-cat.js` 的 `resolveLocalYaml` 候选链（spec 根 → cwd 祖先链 → git common-dir）能读到；flow 侧却只直读 `join(specBase, 'local.yaml')`（`cmdFlowStart` 存在性检查、`readFlowConfig`、`readChecksConfigFromLocal`、`readTestStrategyFromLocal`、两处 `_yamlText` 读、`flow-parity.readDirtyGateIgnore`），误报「local.yaml 不存在」拒启，三轮尝试后才由 `local detect` 把配置写进 specRoot 才通过。另 `sillyspec init --help` 未短路直接执行 `cmdInit`（改写 AGENTS.md/CLAUDE.md/skills）；`config cat` 原文输出 local.yaml，把 schema 标记 secret 的 platform.token / mcp.token 明文泄进会话导出。 三类修法： ① 统一 local.yaml 解析（FR-01）：`src/flow.js` 引入 `resolveLocalYaml` 作为 flow 侧定位单一源——新增 `resolveFlowLocalYamlPath(specBase, cwd)`（候选链命中取 `r.path`，未命中/异常回落 `join(specBase, 'local.yaml')`）；`readFlowConfig(specBase, cwd = null)`、`readChecksConfigFromLocal(specBase, cwd = null)`、`readTestStrategyFromLocal(specBase, cwd = null)` 增加可选 cwd 参数并只在该参数在场时走候选链（不传保持读 specBase 原口径，存量直调零变化）；`cmdFlowStart` 的 local.yaml 存在性检查与两处 `_yamlText` 改用助手并传 cwd；`src/flow-parity.js` 的 `readDirtyGateIgnore(specBase, cwd = null)` 同链，flow.js 两个调用点传 cwd。 ② init --help 短路（FR-02）：`src/index.js` `case 'init'` 入口检测 `--help` / `-h`，用 `command-registry.renderHelp('init')` 输出用法后 `break`（exit 0），不进入 `cmdInit`。 ③ config cat 脱敏（FR-03）：`src/config-cat.js` 新增 `redactLocalYaml(text)`——取 `config-schema.flatKeys()` 中 `secret === true` 的 key 集合（mcp.url / mcp.token / platform.url / platform.token），按 YAML 行缩进跟踪所在段与键，命中键的值替换为 `***`（键名/缩进/其余行不变）；`src/index.js` 的 config cat 文本输出与 `--json` 的 `content` 字段都过该函数。 范围声明：平台会话导出侧脱敏归 multi-agent-platform 仓，本次不动；凭据轮换由用户自行处理。

## D-cli-entry-123@v2 阶段精简细化：execute 相块三落点、输出纪律归 plan/execute/archive、skills/命令卡同步
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-006@v2
锚点：src/flow.js:1474-1475（autopilot start 即落 st.autopilot）;src/flow.js:2004（approve 由用户运行）;src/run/prompt.js:2150-2168
最近确认：80fe94ec
理由：我的判断（Grill A P1-2/G-003/G-006、Grill B G-006 修订，用户可否决）：① execute 相块三落点：flow approve 成功输出 ∪ 该变更首次 task tick（勾选 0→1）回显（交付纪律三行+指针）∪ 首次 flow done（substeps 全空）入口完整块（断点②/交付纪律/验收门预告/评审定档/冻结面），重入不重印；② stageRuleLines：brainstorm/plan=骨架命令；plan/execute/archive=输出纪律；execute/archive=local.yaml 构建+验证证据复用；③ 横幅每行标注目标相位（映射表入 docs/sillyspec/agent-output-slim.md）；④ 按 CLAUDE.md 规则 19 核对同步 .claude/skills/sillyspec-flow/SKILL.md 与 assets/command-cards/flow.md；复潮 C3 D-002@v1（否决改渲染）——复潮条件=用户 P1-1 明令。
supersedes：D-006@v1

## D-cli-entry-124@v1 整体实现路径选方案 A「契约信号派生」
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-009@v1
锚点：src/cli-result.js:202-220；multi-agent-platform/backend/app/modules/daemon/session/service/export.py:433-515；用户 2026-12-25 方案选择轮
最近确认：80fe94ec
理由：用户选方案 A（AskUserQuestion 单击确认）。要点：eval-report 输入适配器（本地 JSONL + 平台导出 full.json → 统一事件流）；分类只认三类结构化信号（CliResult 契约标记 / 项目派生验证命令 ∪ verify_plan 记录 / 工具结果结构信号），不确定进人工复核；--cross-check 交叉验证；复用接入 micro 统一验证计划执行点；铁律分栏 + 横幅相位化；问询授权谓词三处统一。覆盖 D-003~D-008，不违反任何当前版本决策。

## D-cli-entry-125@v1 方案 B「CLI 行为侧车」落选
状态：rejected
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-010@v1
锚点：用户 2026-12-25 方案选择轮（选 A）
最近确认：80fe94ec
理由：落选：需改 index.js 全部命令出口写侧车（触碰退出码/返回契约回归面），侧车仅覆盖新版 CLI 会话、对历史平台导出无增益（C2/C4 仍需 A 的适配器），并发多进程写侧车新增故障面。
否决理由：改动面扩到全命令出口且回归风险高，而对历史导出评估零增益
复潮条件：平台把结构化行为事件作为导出原生字段（或 CLI 侧车成为平台原生能力）且退出码契约有 e2e 全覆盖时

## D-cli-entry-126@v1 2026-12-25-micro-approve-channel-attest——Mac mini 会话 77676706（2026-12-25 07:48–07:52 UTC）实测：auto 选 micro（`--route-basis`）
状态：implemented
变更：2026-12-25-micro-approve-channel-attest
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-micro-approve-channel-attest/design.md
文件：docs/sillyspec/agent-profile-intelligent-routing.md, docs/sillyspec/file-lifecycle.md, src/flow.js, test/flow-micro-protocol.test.mjs, test/intelligent-routing.test.mjs
最近确认：4d950b1534f2f9a9858257476670b75aaf6e6bac
理由：Mac mini 会话 77676706（2026-12-25 07:48–07:52 UTC）实测：auto 选 micro（`--route-basis`）后，agent 在写完并提交 README 后才自行执行 `sillyspec flow approve --change …`（无任何通道 flag、无 AskUserQuestion 问用户）。`src/flow.js` `cmdFlowApprove` 的 micro 分支不看 `channelFlag`，恒写 `spec_approved_channel: 'user-confirmed'`、`approval.channel: 'confirm'` 并打印「通道：confirm」，留痕看上去像用户已确认——auto micro 的「须经 flow approve 由用户单击确认」实际无机器约束，agent 自批会被记成用户确认。另平台档案「走偏红旗」行仍把「跑 flow approve」列为走偏，与同一档案「auto 选 micro 仍须 flow approve 由用户单击确认」自相矛盾。 修法两处： ① `src/flow.js` micro 分支对齐普通轻量分支的 attest 三态：`--user-confirmed` → `spec_approved_channel='user-confirmed'`、`spec_attested_by=approvedBy`；`--self-approved` → `'agent-self'`、`spec_attested_by=approvedBy` + 自批警示与 `flow reject` 撤销指引；无 flag → `'unattested'`、`spec_attested_by=null` + 未声明通道警示（仍照常批准，不破坏既有无 flag 调用）。`approval.channel` 保持 `'confirm'`（`archiveEndAuthorized` 只认 `user-instruction`，语义零变化）；两 flag 互斥沿用命令层既有 exit 2。同步更新 src/flow.js 注释与 `docs/sillyspec/file-lifecycle.md` 审批行。 ② `docs/sillyspec/agent-profile-intelligent-routing.md` 增加「走偏红旗」行修正文案（auto micro 未经用户确认自行 flow approve / 带 --authorized 才是红旗；用户显式 --authorized 零点击路径不跑 flow approve；其余原句保留），按该文档步骤更新生产库档案 v9→v10 并新建会话核验 session_header（ops 动作，不在本仓交付面）。

## D-cli-entry-127@v1 2026-12-25-thin-skip-apply-pre-cancelled——补齐 `flow done --skip-apply` 的「cancel-child 先行处置、再补归档」形态：轻量受管子包的轮次已被 `master canc
状态：implemented
变更：2026-12-25-thin-skip-apply-pre-cancelled
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-thin-skip-apply-pre-cancelled/design.md
文件：docs/sillyspec/file-lifecycle.md, src/flow.js, src/run/complete-handlers.js, test/master-delivery-archive-gate.test.mjs
最近确认：f16eace454a8d729071558a9ab77755eeb3b17e1
理由：补齐 `flow done --skip-apply` 的「cancel-child 先行处置、再补归档」形态：轻量受管子包的轮次已被 `master cancel-child` 终态冻结（roundState=cancelled）后，归档子步仍按「先签发/复用轮次 → runArchiveChain → 归档后 cancel」的既有顺序走，`issueChildDeliveryRound` 对 cancelled 抛 `child_cancelled_terminal` 直接中止归档（2026-12-25 对 C3 实测 exit 1）；即便绕过签发，终写守卫 `verifyAndExecuteProtectedArchive` 也硬要求 roundState=delivered。上一变更（2026-12-25-thin-managed-skip-apply）只覆盖「归档时才 cancel」。 两处最小改动，其余零变化： 1. `src/flow.js` 归档子步：`--skip-apply` 且 ownership 已 `cancelled`（带既有 deliveryRoundId）→ **不重新签发**轮次，直接以既有轮次构造 `_archiveCtx`（`reused:true, preCancelled:true, skipApply:true`）走 `runArchiveChain(skipApply)` 留痕归档。归档链之后的轮次处置改为**先读归档侧 ownership**：已 `cancelled`（cancel-child 先行 / 重入补做命中）→ 只做幂等确认**不再调 cancel**（终态不可逆；父包已归档等冻结形态下 `cancelChildDeliveryRound` 会返回无 ownership 的冻结结果而误报失败），不覆写既有 cancelReason/cancelledAt；仍 `delivered`（含 preCancelled 后被手改回）→ 走既有 `cancelChildDeliveryRound`。未带旗标仍走既有签发路径并被 `child_cancelled_terminal` 拒（零放宽），仅补一行提示指路 `flow done --skip-apply`。 2. `src/run/complete-handlers.js` 终写守卫：`archiveCtx.skipApply === true` 时接受 `roundState === 'cancelled'`（显式留痕归档形态）；其余归档路径（run archive、自愈、无旗标）仍只认 delivered。`archiveCtx.skipApply` 由 flow done 归档子步按本次旗标写入——run archive 路径准入 `child-archive` 本就要求 delivered，不经本口。

## D-core-engine-136@v1 next 与 handoff 共用唯一 MASTER 状态评估并输出四类结构化字段
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-001@v1
锚点：src/handoff.js:134
最近确认：acc211bc
理由：我的判断：handoff 对受管变更复用 next.js 的状态评估（detectNextStep / 同一 inspectMaster+checkAdmission），不再用线性阶段推导覆盖；评估结果追加结构化字段 allowedActions / preconditions / masterCoordinationRequired，next 与 handoff 的 --json 均透传，人工输出同步呈现。handoff 推荐命令行与 resume_command 必须取 detectNextStep.nextCommand.argv 拼出的可执行命令（不切分 next 展示串、不按 suggestion.next 拼 --change <parent>）。普通非 MASTER 变更保持既有路径零回归。

## D-cli-entry-128@v2 handoff shell 适配补充自动探测优先级与兼容输出（supersedes D-002@v1）
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-002@v2
锚点：src/handoff.js:159
最近确认：acc211bc
理由：我的判断：auto 探测顺序=SILLYSPEC_SHELL → SHELL/MSYSTEM 含 bash/sh → bash；否则 Windows PSModulePath 在场 → powershell，缺省 cmd；非 Windows 缺省 bash。粘贴块先给当前 shell 可直接执行的行，再用注释行列其它 shell 等价写法（含 export 字样供既有 handoff-takeover-hint 测试识别），所有权提示保留「必须保持不变」措辞并明确同一 SESSION_ID 只允许一个活跃写者；单引号按 shell 转义规则处理。
supersedes：D-002@v1

## D-worktree-023@v2 start-child 复用检查取消长耗时主仓锁，改为失败重查与目录级指令资产归因（supersedes D-004@v1）
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-004@v2
锚点：src/master-cli.js:1239
最近确认：acc211bc
理由：我的判断：不包长耗时主仓锁（会被 stale 抢占且阻塞其它操作）；wm.create 失败后重查 meta 并短轮询（≤3s），占位 meta（provisioning:true）判 worktree_state_incomplete；git worktree add 自身保证不出现第二棵树。差异归因按根级 meta.json（仅路径===meta.json）与指令资产目录级判据（skill/card 目录的 SKILL.md/卡在当前或 HEAD 含尾锚，覆盖 references/** 漂移），其余一律 userChanges；git status 使用 --untracked-files=all。
supersedes：D-004@v1

## D-cli-entry-129@v2 Git 探测边界精确化：不可解析对象判否定，环境故障判无法核验（supersedes D-005@v1）
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-005@v2
锚点：src/master-cli.js:377
最近确认：acc211bc
理由：我的判断：probeGit 对 exit 128 且 stderr 命中 Not a valid commit name / bad object / unknown revision / not a valid object name 判 negative（保持既有 upstream_main_rewritten 等否定断言），仅 spawn error / EPERM / ETIMEDOUT / 信号 / not a git repository / dubious ownership / Permission denied / unable to access 等判 unavailable；警告命名统一 integration_base_verification_failed；master-branch-ops 既有 isAncestor fail-closed 行为留作已知边界。
supersedes：D-005@v1

## D-cli-entry-130@v1 平台可依赖的 CLI 状态与工作树复用契约写入验收报告
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-007@v1
锚点：src/master-cli.js:1350
最近确认：acc211bc
理由：我的判断：在 master-lifecycle-acceptance.md 固化：next/handoff 的 recommended/allowedActions/preconditions/masterCoordinationRequired 字段；master status 的 verification/verificationIssues 三态字段与警告码；start-child 的 worktree 状态字段、诊断码、可重试条件；以及不修改正式父包/事故树的保守恢复建议。

## D-worktree-024@v1 不忽略全部工作树差异或自动清理重建既有树
状态：rejected
变更：2026-12-28-master-lifecycle-recovery
原编号：D-010@v1
锚点：未记录
最近确认：acc211bc
理由：否决：会把业务修改误当工具文件丢失，或制造第二棵执行树/破坏事故现场证据。
否决理由：无法区分业务修改与工具生成文件，违反不覆盖用户修改与保留事故现场要求。
复潮条件：若后续引入可验证的工作树快照/基线哈希并获用户批准，可重新评估自动恢复策略。

## D-cli-entry-25xrvgl2@v1 2026-12-30-fr-rot-summary-and-close-timing——背景（2026-12-30 收口耗时隔离回放 R4/R5/R6）：flow done 41.9s 中 25.6s 花在非阻断「FR 腐烂 suspect」adv
状态：implemented
变更：2026-12-30-fr-rot-summary-and-close-timing
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-fr-rot-summary-and-close-timing/design.md
文件：docs/sillyspec/file-lifecycle.md, src/close-trace.js, src/flow.js, src/fr-history-summary.js, src/fr-index.js, src/stages/knowledge.js, test/close-trace.test.mjs, test/fr-rot-summary.test.mjs
最近确认：72a5517d01c689cd7d27080f4dc58e6daead7eaa
理由：背景（2026-12-30 收口耗时隔离回放 R4/R5/R6）：flow done 41.9s 中 25.6s 花在非阻断「FR 腐烂 suspect」advisory 上——`rotSuspectFlow` → `activeFrCoverageHits` → `partitionActiveByCoverage` → `frCoverageFiles` 源 3（历史回溯）：对 54 条来源缺归档覆盖的 active FR 逐条调用 `historyIndexFor`，每条先 `git rev-parse --all`（共 54 次）；首个未命中触发 `git log --all --name-only` 全仓 12k 提交建索引（1 次），去掉 FR 输入对照组耗时降至 20.4s、Git 进程 154→99。且 flow done 无分步计时，无法归因。 改法： 1. 新增 `src/fr-history-summary.js`：版本化摘要 `.runtime/cache/fr-history-summary.json`（`schemaVersion`/`refsSig`/`refsCount`/`head`/`builtAt`/`coverage`：变更名→历史文件[]），候选变更名来自 `scanFrIndex` 全量 FR 来源；`refreshFrHistorySummary` 每批只做一次引用快照 + 一次 `buildGitHistoryIndex`（一次 `git log --all`、至多两次 `git rev-parse --all`），构建前后 refs 指纹不一致重试一次、仍不一致不发布；O_EXCL 锁 + `writeAtomicSync` 原子写；读取侧按 `schemaVersion`/形状/`head` 判缺失/损坏/陈旧。 2. `src/fr-index.js`：`frCoverageFiles` / `partitionActiveByCoverage` / `activeFrCoverageHits` 增可选 `historyLookup`（默认不传 = 原 `historyIndexFor` 精确路径逐字不变，`collectFrLinkedTests` / `rankFrDigestForInjection` / `redomain-unmapped` 继续走原路）；新增 `pendingFrCount` / `pendingSources` 输出。`src/flow.js` 的 `rotSuspectFlow` 增 `cwd`，读摘要后传 `historyLookup`（摘要缺失/损坏/陈旧→「待分析」提示，不阻断、不伪报无问题），并回传摘要状态供遥测与计时 trace。 3. 新增 `src/close-trace.js` + `cmdFlowDone` 接线：`startCloseTrace` 用 `process.hrtime.bigint()` 单调时钟记各 phase（`mark()` 的每个子步 + ownership 阶段），`cache()` 记缓存复用/失效原因（fr 摘要状态），`GIT_TRACE2_EVENT` 临时文件聚合 git 子命令分类次数与耗时（flush 后删文件 + 恢复 env），attempt = 同 change 既有 trace 行数+1，archived/outcome，process exit 与 SIGINT/SIGTERM 也落部分记录；追加 `.runtime/temp/flow-done-trace.jsonl`。不采集完整参数或正文；`flow-telemetry.jsonl` 的 `protocolCalls` 记录不变。 4. `src/stages/knowledge.js` 新增 `fr-rot` 子命令路由（纯读状态 / `--refresh` / `--change` + `--files` 复算统计），实现走 `fr-history-summary.js` 的 `cmdFrRot`。

## D-cli-entry-0isyhhix@v1 2026-12-30-closure-no-rework-on-declaration-drift——方案分四块，均为 additive 新模块 + 现有入口接线（不重写收口状态机、不改 progress 库 schema、不触碰 P0-1 的计时与提醒面）：
状态：implemented
变更：2026-12-30-closure-no-rework-on-declaration-drift
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-closure-no-rework-on-declaration-drift/design.md
文件：.claude/skills/sillyspec-flow/SKILL.md, assets/command-cards/flow.md, docs/sillyspec/file-lifecycle.md, src/flow-micro.js, src/flow-preflight.js, src/flow-reconcile.js, src/flow-validity.js, src/review-dispatch.js, src/run/next.js, test/flow-closure-p0-2-replay.test.mjs, test/flow-declaration-reconcile.test.mjs, test/flow-dependency-invalidation.test.mjs, test/flow-spec-validity.test.mjs, test/review-dispatch-idempotency.test.mjs
最近确认：2b2d66782ab1cb5df60a1d5330eb29b30684dd55
理由：方案分四块，均为 additive 新模块 + 现有入口接线（不重写收口状态机、不改 progress 库 schema、不触碰 P0-1 的计时与提醒面）： 1. **统一只读有效性判定**（新增 `src/flow-validity.js`）：导出 `evaluateSpecValidity` 与 `computeSpecDependencyBasis`。一次读取 design / requirements / flow-state，复用既有 `splitDesignBlocks`、`validateSpecBaselineIntegrity`、`resolveDeclaredDeliveryFace`，返回结构化结果 `{ protocol, approval{historicallyApproved, approvedAt, approvedBy, channel, rejected}, current{valid, state}, drift{drifted, reasons[]}, dependencies, nextAction }`，纯只读零写盘。`flow status`（文本与 `--json`）、`sillyspec next`（`src/run/next.js`）与 `flow done` 前置门统一消费该函数，分别输出「历史批准」「当前有效性」「变化原因」。删除 `flow done` 前置门当前的提前写盘（`writeFlowState({spec_approved:false, spec_baseline_drift:true}) + invalidateSpecDependentResults`）动作，改为只读判定 + `emitFlowBlock` 阻断并给唯一恢复动作；真正的失效写入只在 `flow approve` 实际重新批准时按依赖分量执行。 2. **审批声明保留 + 实际交付自动对账**（新增 `src/flow-reconcile.js`）：审批时 `buildV3SpecBaseline` 把 `## 文件变更清单` 解析出的声明路径快照记入 `spec_baseline.declared_paths`（旧档缺失时从 design 现算兼容）；该受管块仍不可改删（编辑/删除仍触发审批失效，保留「改删声明」保护）。实际交付清单由冻结补丁（`change.patch` 文件段）与归属证据（`resolveChangeOwnership` 快照：own 文件/hunk 锚点 + 带变更名的提交）生成，经 `scopeEntryMatches` 分类 declared / auto_reconciled / undeclared / ownership_unknown。auto_reconciled 必须同时满足五条件：测试路径（单源复用 `flow-micro.js` 的 `isTestPath`）∧ 有本变更归属证据 ∧ diff 为新增文件或修改但经 `classifyTestFileEdits` 判定无弱化（用例/断言不净减、无 skip/only/todo/xfail 标记、非删除/重命名）∧ `computeSpecDependencyBasis` 的契约/验收清单/批准范围/风险画像分量与审批时一致 ∧ 非 micro 越界。通过者记入 flow-state `execution_supplements`（append-only：path/kind/head/patch_sha256/at/basis），不修改 design、不扩大批准范围、不充当归属凭据。夹带嫌疑 advisory 改写为「非阻断提醒」且不再指导编辑受管正文：自动对账者仅告知已记补充；其余文件提示「并行会话→pathspec 隔离 / 确属本变更的非测试文件须走显式重新批准（附代价说明）」。 3. **依赖分量失效判断**（`computeSpecDependencyBasis` + `flow approve` / `flow done` 接线）：依赖分量 = `contractSha`（做法概述/接口契约/盲维/风险/入口等契约受管块）· `declarationScopeSha`（批准声明路径集合）· `inventorySha`（验收清单：入口表行/成功标准）· `riskProfileSha`（风险自判展开集合 + 风险信号指纹）· `requirementsSha`（FR 行为句 + 测试绑定）。验收记录写入时固化 `basis` 快照；`acceptance_history` 只追加保留历史决定。当前适用性判定：行为/清单/授权范围分量一致 → `skip`/`self` 继续适用（记 carried_over）；`agent` 另须证据文件 sha256 与当前输入指纹一致；任一不满足 → 失效并输出精确原因列表。`flow approve` 以同一分量比较决定 artifacts/contract/acceptance/risk-recheck/review 的失效面，替代 `invalidateSpecDependentResults` 全量清空；`flow done` 首次发现漂移只读阻断零写盘。失效原因与重批/重录验收需求合并为一次 precheck 输出与一次询问指引，不代用户批准。自动对账测试使冻结补丁指纹变化 → 既有验证证据（`verify_plan` meta/ledger）按既有四元组自然失效，必须在新补丁上重新实测。v2/legacy/非 v3 协议走原逻辑零变化。 4. **评审派发幂等**（`src/review-dispatch.js` 新增 `ensureReviewDispatch`）：派发 ID 由材料指纹（change + head + design_sha256 + patch_fingerprint + 评审要求/任务书指纹）× 派发代次 `generation` 确定性派生（sha256 截取，不再每次 `randomUUID()`）；相同有效材料等待期间重入返回既有 active 派发（复用 ID、不刷新 `issued_at`）；显式重派（`--redispatch-review`）、显式取消（`--cancel-review`）、材料变化或超过 TTL（默认 24h，`local.yaml` 可选键 `review_dispatch_ttl_hours` 覆盖、坏值 fail-soft 回缺省）时 `generation+1` 生成新 ID，旧派发记入 `review_dispatch_history` 标 superseded / cancelled / expired；派发记录写操作以独占锁文件 `.review-dispatch.lock`（`wx` 创建 + 陈旧锁按 mtime 回收）串行化，同材料并发重入算得同一 ID 且记录幂等、只产生一条 active 派发；登记 PASS 后派发标 consumed，同 ID 重复/迟到 review.json 一律拒收隔离；`validateRealReviewEvidence` 增加派发状态校验（仅 active 可消费）。 收口预检聚合：`collectCloseoutPreflight` 返回值扩展为 `{ blockers, advisories, nextAction, pendingReview, supplements, validity, reconcile }`（旧字段 `findings / dirtyCount / dirtyOutsideFace / snapshotSig` 原样保留）；执行顺序改为「有效性 → 验收适用性 → 范围对账 → 风险 → 冻结」，全部前置满足后才分配或复用评审派发；文本、`--json` 与 `resolveRecovery` 恢复入口同源。

## D-cli-entry-3tmbditu@v1 2026-12-30-close-trace-respect-external-event——72a5517d 让 `startCloseTrace` 无条件把 `env.GIT_TRACE2_EVENT` 改成本进程临时路径，修复了嵌套场景 git.a
状态：implemented
变更：2026-12-30-close-trace-respect-external-event
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-close-trace-respect-external-event/design.md
文件：src/close-trace.js, test/close-trace.test.mjs
最近确认：dae5e16060eef1acaee97c1ced09063f7869448f
理由：72a5517d 让 `startCloseTrace` 无条件把 `env.GIT_TRACE2_EVENT` 改成本进程临时路径，修复了嵌套场景 git.available 恒 false，但截断了外部调用方已设的 trace 路径：`test/micro-scope-delivery-governance.test.mjs`「M 四项度量」注入 `GIT_TRACE2_EVENT: trace` 后，flow done 进程的 close-trace 把 env 覆写成自身临时路径，外部 trace 文件收不到任何 git 事件（`gitStarts=null` 基线红，临时挂在 local.yaml known_failures）。 本变更保留「总是为本进程设独立临时 trace 路径」（自身聚合不退化），并在 `flush` 时把本进程临时 trace2 文件的事件内容**追加**到 `prevEnvVal` 指向的原路径（仅当原值为路径形态：非空、非纯数字、非 true/false），随后 `cleanupEnv` 恢复 env 原值（既有逻辑）。实测 git trace2 对同一路径本身也是追加写（两次 `git rev-parse HEAD` 后行数 8→16、start 事件 2 条），追加语义与外部调用方预期一致。改 `src/close-trace.js` 一处逻辑 + `test/close-trace.test.mjs` 补断言/用例；不改 micro-scope 测试断言，并移除 `.sillyspec/local.yaml` 临时 known_failures 豁免。

## D-cli-entry-665hmno2@v1 2026-12-30-micro-escalation-precheck-recovery——真实案例（2026-12-30-rewrite-agents-instruction-template）在 micro 收口先花 101 秒跑完 ledger
状态：implemented
变更：2026-12-30-micro-escalation-precheck-recovery
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-micro-escalation-precheck-recovery/design.md
文件：.claude/skills/sillyspec-flow/SKILL.md, assets/command-cards/flow.md, src/cli-result.js, src/flow-micro.js, src/flow-preflight.js, src/flow-validity.js, src/micro-risk-face.js, test/flow-micro-escalation.test.mjs, test/micro-escalation-precheck.test.mjs, test/micro-escalation-recovery.test.mjs, test/micro-scope-delivery-governance.test.mjs
最近确认：574358884c72bdd4cdccc5e586648ea4a8022622
理由：真实案例（2026-12-30-rewrite-agents-instruction-template）在 micro 收口先花 101 秒跑完 ledger 验证（77.8s）与 patch 冻结（10.7s）并自动翻格，才在最终风险复核被 `touches_test_files` 升档；升档后原命令 `--scope` 被拒、又撞验收门。调查确认：既有「升档前置昂贵实测」只有 flow-preflight 的 scope 越界预检，测试弱化/内容信号等仍在昂贵步骤之后才判定；且 minimum-sufficient-routing 分支（未并入 main）与 main 规则口径存在版本分裂。本变更按「提前判定、规则同源、升档可恢复」三块落地，不改正常 Micro 审批/流程成本，不改任何门禁强度： 1. **低成本可信变更面 + 统一评估（前置判定）**：新增 `src/micro-risk-face.js` 的 `buildMicroCheapFace`——复用 flow-preflight 已算好的冻结面文件清单（committed ∪ worktree，与最终冻结同一套 filterCommittedFace/collectFreezeFiles 与 --freeze-dirty 折入规则），用与最终 patch 冻结同一构建器（buildOwnHunkPatch/buildFrozenPatch）只为这些文件生成 diff 文本，不做 numstat/scope-audit/整包冻结；产出 `{ files, diffText, fingerprint }`。前置判定与最终 risk-recheck 都调用同一个 `evaluateMicroEscalation`（同一输入定义：文件清单 + unified diff），因此规则天然一致。`flow done` 的 micro 分支在 ledger 之前调用；命中即 `escalateToV3` 并退出（零验证执行、零 change.patch）；通过则把 `micro_precheck` 指纹写入 flow-state；最终 risk-recheck 仍按冻结 patch 重新评估（权威），指纹变化留痕并重新核验。只有运行验证后才能发现的风险（验证失败/超时）保持既有后置处理。 2. **风险规则精度校准**：`classifyTestFileEdits` 与 `evaluateMicroEscalation` 产出结构化 `findings`（rule/type/decision/files/evidence）并保留既有 `reasons`/`checkedSignals` 兼容面（`touches_test_files` 仍为精确类别名）。校准：新增测试文件不单独升档；删除/重命名测试文件、用例净减、skip/only/todo/xfail 标记照常升档；**断言净减**升档但归 `decision:'user-confirm'`（语义歧义：合并/等价/删除过时文案断言 vs 真实弱化），汇总展示删除/新增断言数量与样例行，由用户确认，禁止 Agent 自证等价、也不把规则命中直接定性为恶意；新增测试基础设施（test 路径下的非用例文件）与 lint 豁免规则改动信号（白名单/known-failures 文件改动或 + 行新增 lint 抑制注释）升档；公共契约/权限/DDL/原语/路径/越界沿用既有收窄信号；交付面含归属非 own（foreign/ambiguous）的他会话文件时升档 `foreign_session_files`。修改既有断言但计数不减、模块内部实现/内部类型声明照旧不升档。 3. **升档汇总与恢复协议**：`escalateToV3` 接受 `reasons` 与结构化 `escalation`（mirror 分支字段 `escalated_to: 'v3'`、`risk_recheck.escalate_reasons`，另在顶层 `escalation` 持久化审计与 `source_approval`；幂等：已升档再调用不改写不重建）。输出统一走一个汇总渲染：命中文件、diff/行为证据、风险类型、规则判定原因、拟升档位、升档后新增工作量（design/requirements 缺口 + 验收选择）、可复用证据（micro_anchor 自动回填、已执行验证证据复用）、用户待决事项 + 可直接执行的恢复命令序列（`verify-drafts` → `approve --user-confirmed` → `done --acceptance`）。升档后重试原命令：`--scope` 与 design 文件变更清单一致时说明并放行（取消「仅 micro 通道」exit 2 死路），未批准且含新增路径时自动并入 design 清单，已批准含新增路径给可执行恢复路径；`--verify` 继续可用。升档后 v3 ledger：若 `verify_plan` 仍满足五条件（micro_anchor 保留、代码面未变）直接复用不重跑；代码面变化导致证据失效时重置 ledger/下游并按 `planVerifyReuse` 复用可复用项、只重跑受影响项。next/status/done/--json/resume_command 对升档态统一给出同一恢复路径（`flow approve --user-confirmed` 与验收提示）。用户拒绝升档（flow reject 或拒绝批准）即停止、不归档、不伪造同意。 **版本边界**：main 上 micro 仍带 flow approve（旧口径），minimum-sufficient-routing 分支（未并入）为 D-017 免审批口径。本变更不改审批门本身、不按旧口径新增任何正常 Micro 审批；升档后的确认通道 `flow approve --user-confirmed` 与「升档不继承 micro 免审批」同时兼容两种口径；字段名对齐分支 `escalated_to`/`risk_recheck.escalate_reasons` 便于后续合并。

## D-cli-entry-1ri0o7lj@v1 2026-12-30-review-fingerprint-idempotency——事故复现（已实测）：`computeReviewContext` 的评审材料用 `patch_fingerprint`（来自 `recheckRiskTriag
状态：implemented
变更：2026-12-30-review-fingerprint-idempotency
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-review-fingerprint-idempotency/design.md
文件：docs/sillyspec/file-lifecycle.md, src/flow.js, src/review-dispatch.js, src/review-fingerprint.js, test/review-fingerprint-idempotency.test.mjs
最近确认：44be6c97c7e806e46021fdc4fe0d735f423a9abe
理由：事故复现（已实测）：`computeReviewContext` 的评审材料用 `patch_fingerprint`（来自 `recheckRiskTriage`，含 `patchMeta.freeze` 的 `savedAt`/`head`）+ `taskbookBaseSha`（含任务书 head 行）+ HEAD 共同派生 `materialKey`；`savedAt` 每次重冻结必变（重验/重冻结后）、他侧提交使 HEAD 变 → `patch_fingerprint` 与 `materialKey` 变 → 派发 ID 更换且 `validateRealReviewEvidence` 判「上下文过期」→ 重评循环（8 次循环的根因）。 方案分四块（additive、不动冻结指纹、不动验证核心、不动既有测试断言）： 1. **新增「评审内容指纹」模块**（`src/review-fingerprint.js`）：`computeReviewContentFingerprint(parts)` 归一化并只哈希 8 个内容字段——`patch`（主仓 change.patch 正文）、`outerPatches`（`scopeAudit.repos[].patch` 正文按 key 排序）、`baseline`（change-patch.json baseline commit）、`design`（design.md 全文）、`requirements`（requirements.md 全文）、`risk`（`computeSpecDependencyBasis.riskProfileSha`）、`reviewRequirements`（lane + probeLines + 原始需求输入文本）、`deps`（`computeDepsFingerprint` 依赖清单指纹）；排除 savedAt、meta.head、派发 ID/代次、任务书纯格式。`diffReviewContentFields(prev, next)` 产出变化字段清单（field/label/before/after + unchanged 列表），`renderReviewContentDiff` 渲染文案。冻结指纹 `risk-recheck.patchFingerprint` 保持原样（仍含 savedAt/head，供审计/风险复核/归档），**不再用于评审判定**。 2. **派发幂等按内容指纹**（`src/flow.js` + `src/review-dispatch.js`）：`computeReviewContext` 返回新增 `review_content_fingerprint` 与 `review_content_fields`；派发 `materialKey = sha256({ change, review_content_fingerprint })`（不再含 head/savedAt/taskbook 全文）；`planReviewDispatch` 在 dispatch 记录保存 `review_content_fingerprint` / `review_content_fields`、history 条目追加 `review_content_fingerprint`。同内容 active 未过期 → 复用同一 ID（既有 reused 语义保持）；材料变化 → 轮换时用 `diffReviewContentFields` 输出「变化字段：… 旧→新」；复用时输出「评审结果可复用：…未变化…；冻结时间已更新不影响评审有效性」。 3. **停止同内容反复自动派发**：`planReviewDispatch` 在非显式重派、且即将自动轮换（material_changed 或 expired）时，统计同 `review_content_fingerprint` 的既有自动失效次数（existing + history 中 state ∈ superseded/expired 且 reason ≠ explicit_redispatch；有旧记录但缺 content 指纹的老档不计）≥ `MAX_SAME_CONTENT_AUTO_DISPATCH`（2）→ 返回 `action: 'halted_same_content'`（`halted: true`，不改 dispatch/history）；`flow.js` 收到后打印「内容未变化、停止自动派发」+ 差异 + 人工处置（`--redispatch-review` 显式重派不受 halted 限制），exit 1，不写新派发。 4. **结果校验改用内容指纹（旧档回退）**：`validateRealReviewEvidence` 在 binding 或 dispatch 带 `review_content_fingerprint` 时改比内容指纹（binding 不一致 = 未隔离仅拒收；dispatch 不一致 = quarantine 拒收）；不再比较含 savedAt/head 的 `patch_fingerprint`（design_sha256 仍随内容指纹一致）。旧档（无该字段）走原 `design_sha256`/`patch_fingerprint` 比较（存量测试零回归）。`writeReviewBinding` 因 spread `ctx` 自动写入 `review_content_fingerprint`，派发记录由 `planReviewDispatch` 写入；评审通过登记后 dispatch 标 consumed 逻辑不变。`validateReviewResultState` / 归档前守卫因调用 `validateRealReviewEvidence` 同源生效。验证与评审独立失效的前提由此成立：验证证据过期/重验/重冻结（savedAt 变）/他侧提交（head 变）都不改内容指纹 → 只重验不重评；业务代码/需求/设计/风险/依赖变化改内容指纹 → 正确重评。子步序（ledger→acceptance→patch→risk-recheck→review→…）保持不变，验证不足在 review 之前即阻断，不循环派评。

## D-cli-entry-0g0bk4dp@v1 2026-12-30-flow-snapshot-dedup——**问题依据**（前置调查 `p1-1-preinvestigation.md` + `git-trace.csv` R6 回放）：flow done 主路径
状态：implemented
变更：2026-12-30-flow-snapshot-dedup
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-flow-snapshot-dedup/design.md
文件：src/change-ownership.js, src/config-cat.js, src/flow-parity.js, src/flow-preflight.js, src/flow-snapshot.js, src/foreign-declared.js, src/scope-audit.js, src/semantic-guard.js, test/flow-snapshot-equivalence.test.mjs, test/flow-snapshot.test.mjs
最近确认：9c11b18bd45873fb30b5e36b977794831dfe0f05
理由：**问题依据**（前置调查 `p1-1-preinvestigation.md` + `git-trace.csv` R6 回放）：flow done 主路径 99 次 git 子进程中存在大量同参重复读取——`log --name-only --format=… baseline..HEAD`（COMMIT_LOG）11 次、`status --porcelain=v1 -z --untracked-files=all` 15 次、`rev-parse --git-common-dir` 8 次（其中 7 次来自 `config-cat.js:69 resolveLocalYaml` 无 memo）、`rev-parse HEAD` 8 次、基线窗口 `diff --name-only` 5 次（含非 -z 异形）、`--diff-filter=D` 1 次、`buildFrozenPatch` 空集仍跑 2 次、语义护栏逐文件 `diff HEAD -U0 -- <testfile>` 3 次、ownership 前置 `rev-parse` 5 连。99 进程 spawn 开销 ≈6s。 **方案**：新增 `src/flow-snapshot.js`「一次收口内的 Git 读快照」——进程内（单次 flow done CLI 生命周期）缓存上述读取的**原始 git 输出**，提供统一共享读取函数（无快照/不匹配 cwd/关闭开关时**回退原逐次 git 调用**，行为逐字不变）；`cmdFlowDone` 入口 `beginFlowSnapshot(...)` 建立快照、`endFlowSnapshot()` 结束。两处签名验证（预检时点与冻结前时点的 `ownershipSnapshotSig`）保持逐次 fresh 读，签名成功后 `noteFlowSnapshotSignature` 把快照 head 更新为签名值（head 变则清 log/diff 缓存）并清 status 缓存让后续读取重新取值。随后在 8 个文件做最小接线落地前置调查 Tier A 的 A1–A8：A1 COMMIT_LOG 共享（`change-ownership.js` / `foreign-declared.js` / `flow.js` 五类消费方）；A2 `config-cat.js` 的 `rev-parse --git-common-dir` 进程内 memo；A3 status 原始文本共享（`change-ownership.js` / `foreign-declared.js` / `flow-parity.js` / `flow.js`）；A4 HEAD 共享（`flow.js` 多处）；A5 基线窗口 `diff --name-only` 统一（`flow.js` 的 `changedFilesSinceBaseline` 与冻结面/hunk 门、`flow-preflight.js`）＋删除面由 `--name-status -z -M` 结果按 `D` 状态派生（`flow-parity.js collectDeletedFace`）；A6 `resolveChangeOwnership` 前置 rev-parse 合并为一次（成功路径），失败/槽位不足回退逐项调用；A7 `scope-audit.js buildFrozenPatch` 空 files 短路返回 `''`；A8 `semantic-guard.js detectAssertionRewrites` 批量 diff + 切分。 **明确不做**：blame 范围化/跨轮缓存（P1-1 后续）、跨轮 ownership 快照复用（B3，后续）、`--binary` 全量切片、verify-plan/verify-postcheck 内的条件面读取（本变更只动 flow done 主链当前触发面）。`SILLYSPEC_FLOW_SNAPSHOT=off` 整条回退到原路径；`SILLYSPEC_FLOW_SNAPSHOT_SHADOW=1` 每次命中额外跑原调用比对，失配即告警并返回 fresh 结果。

## D-cli-entry-2ecnfksx@v1 2026-12-30-micro-contract-and-hunk-noise——两个问题分别独立修复，互不依赖： 1. **Micro 契约判定精度（FR-01/02/03）**：新增叶模块 `src/micro-contract.js`，
状态：implemented
变更：2026-12-30-micro-contract-and-hunk-noise
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-micro-contract-and-hunk-noise/design.md
文件：src/flow-micro.js, src/flow.js, src/hunk-attribution.js, src/micro-contract.js, test/fixtures/micro-real-cases/dialog-active-turn-tool-revive.meta.json, test/fixtures/micro-real-cases/dialog-active-turn-tool-revive.patch, test/fixtures/micro-real-cases/progress-tool-running-indicator.meta.json, test/fixtures/micro-real-cases/progress-tool-running-indicator.patch, test/hunk-attribution-gate.test.mjs, test/hunk-attribution-parallel-noise.test.mjs, test/hunk-gate-commit-attribution.test.mjs, test/micro-contract-classification.test.mjs, test/micro-replay-archived-cases.test.mjs
最近确认：256f728cec44562c915b0b138eb8ee587e3cc7fd
理由：两个问题分别独立修复，互不依赖： 1. **Micro 契约判定精度（FR-01/02/03）**：新增叶模块 `src/micro-contract.js`，用「公开面模型」把 `MICRO_CONTRACT_RE` 命中的声明行分成「对外契约（升档）/ 内部模块共享（不升档）/ 无法判定（保守升档）」。公开面 = 最近 package.json 的 `exports/main/module/types/bin` 入口及其经 `export`/`export … from` 可达的模块链 + 包根/入口 `index.*` 约定 + 路由约定（Next.js `app/**/route|page`、`pages/**`、routes/controllers 目录）+ 契约层路径约定（api/dto/sdk/contracts/openapi/schema/proto、`*.d.ts`、api-types）+ 跨包被依赖（同仓其他 package.json 依赖该包名）的整包公开。显式 re-export / `module.exports` / `exports.x =` 无论位置保守升档；`export` 声明（含签名修改/删除）在公开面文件升档、非公开面文件记 `internal_share` 留痕不升档；无法判定（无 cwd / 无 package.json / 解析失败 / 文件缺失）整体回退旧口径。Python 同类：模块级 `def`（列 0 缩进）在包内且未被 `__init__.py` re-export/`__all__` 暴露 → 内部，缩进 `def` 是方法 → 内部，有包结构标记（`__init__.py`/`pyproject.toml`）才启用判定否则保守；Go：`package main` 或 `internal/` 路径下的导出 `func` → 内部，否则保守升档。权限信号（`MICRO_PERMISSION_RE`）改为剥离行注释与字符串/模板字面量内容后再匹配（`"Runtime Policy 拒绝"` 文案/注释不再误判，标识符与对象键仍命中）；markdown/文本文档不参与内容信号扫描（记 `doc_exempt`）。诊断上，`evaluateMicroEscalation` 的 findings/evidence 增强为 `file:line: 摘要`（按 `@@ -a,b +c,d @@` 推算增删行号），每个信号独立 findings、多信号同时命中全部保留。 2. **hunk 归属门并行降噪（FR-04/05）**：`runHunkAttributionGate` 把窗口提交面按互斥桶分类（本变更声明面归因 / 他侧归因 / 同文件混合 / 未归因），②跨变更竞争只对本变更相关文件（非纯他侧）判定——已进 `foreignByCommit` 的纯他侧文件不再因其他活跃变更声明而重复报竞争；③在途残留对本变更相关文件（声明面内 / 混合 / 未归因 / 有 ownership working own 锚点）照旧报 ⚠️，纯他侧且非声明面、无本变更 working 证据的文件进新桶 `foreignWip`（ℹ️ 聚合，不阻 ok）；无 ownership 快照或文件 degraded（证据不完整）时保持旧口径。汇总行改为「提交窗口（baseline..HEAD）N 个文件：本变更声明面 x、他侧归因 y、同文件混合 z、未归因 u」，风险信号单列计数。渲染新增 `opts.verbose`：默认 warn 聚合（同类前 3 条明细 + 聚合行与总数，提示报告文件路径），error 档强制全量；flow.js 把完整结果写 `changeDir/hunk-gate-report.json`、新增 `--hunk-verbose` flag 强制全量、修正 `⚠️ ⚠️` / `❌ ⚠️` 重复图标映射。 **已核实根因**（隔离复现，业务仓归档只读）：两个归档 patch 回放 `evaluateMicroEscalation` 分别得出 `content_signal:DECLARATION_RE`（3 处 `+export function reviveUnpairedToolSegments/RunningSpinner/RunningElapsed` 与 1 处 `+export function reviveActiveRunTurn`，均在前端内部组件文件）以及案例一的 `content_signal:PERMISSION_RE`（命中 `Runtime Policy 拒绝` 文案与 `.sillyspec/docs` 文档）与 `out_of_scope`；`src/hunk-attribution.js` 的 contended/residue 循环遍历整个 deliverables，`foreignByCommit` 文件再次被 foreign declarations 命中进 contended、工作树 dirty 进 residue，汇总行把窗口面写成「交付文件」。 **性能影响**：公开面解析只读该文件所属 package 的 package.json + 入口可达链（上限 64 个文件、深度 6，可按 cwd 缓存一次评估复用）；跨包依赖检查只需枚举仓内 package.json（跳过 node_modules/.git/dist 等目录，上限 64 个）。业务仓回放实测毫秒级；无全仓源码 grep、无依赖图解析。hunk 门只在原循环内改判定条件，无新增 git 调用（`countHunks` 只在需要时调用，未新增）。`hunk-gate-report.json` 写一次（数 KB）。

## D-cli-entry-3p9uu8tb@v1 2026-12-30-verify-plan-dedup-and-reuse——**问题实证**（案例 `2026-12-30-rewrite-agents-instruction-template`，4 轮 `flow done`，证据
状态：implemented
变更：2026-12-30-verify-plan-dedup-and-reuse
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-verify-plan-dedup-and-reuse/design.md
文件：docs/analysis/verify-plan-dedup-and-reuse-2026-12-30.md, docs/sillyspec/file-lifecycle.md, src/flow-preflight.js, src/flow.js, src/run/next.js, src/run/quick-audit.js, src/verify-code-identity.js, src/verify-plan-dedup.js, src/verify-plan.js, src/verify-postcheck.js, src/verify-precheck.js, test/flow-micro-protocol.test.mjs, test/lint-parallel.test.mjs, test/verify-code-identity.test.mjs, test/verify-plan-dedup.test.mjs, test/verify-precheck.test.mjs, test/verify-reuse-v3-e2e.test.mjs
最近确认：e064f79805643d0cf556469447beea87db4b7bab
理由：**问题实证**（案例 `2026-12-30-rewrite-agents-instruction-template`，4 轮 `flow done`，证据 `.sillyspec/.runtime/verify-runs/{20261230022733,20261230023527,20261230024129}` 与 `flow-state.yaml.verify_plan/substep_timings`）： - 轮 3 ledger 77.75s = ad-hoc 显式验证 15 文件 15.907s + 动态子集 3 文件 29.675s + 独立 lint 24.733s。同轮重复：① `test/verify-retire-template-cards.test.mjs` 同时在 `--verify` 15 文件命令与动态子集 3 文件命令里各跑一次；② 动态子集里的 `test/lint-parallel.test.mjs` L2 内部真实 spawn `node test/check-syntax.mjs`（28.226s），外层独立 lint 门同轮又跑同一命令（24.733s）——同轮 2 次完整 lint。 - 失败轮（轮 1/轮 2）的 verify_plan 未落盘（`flow.js` 只在通过后 `writeFlowState`），轮 2 已 passed 的 lint/ad-hoc 证据不可复用；轮 2→轮 3 间仅他侧提交使 `HEAD` 变化（本变更 5 个文件内容未变），`codeVersion.head` 全等判定使全部证据失效重跑；v3 轻量通道 ledger 子步完全没有按项复用（`planVerifyReuse` 只在 micro 分支接线，且 v3 meta 未写 depsHash）。 - 历史面：12 月 27 个归档变更的 verify_plan 平均单次 76.1s（test 项最大 189.7s）；701 份 verify-runs 中 74 个变更存在跨轮同一测试文件重复执行；动态子集命中 `lint-parallel.test.mjs` 4 次。 方案四块，全部 additive 新模块 + 现有入口最小接线（不改门禁强度、不改对账投影；仅对 `resolveVerifyInferredEntries` / `runVerifyTestCheck` / `runModuleSubset` / `runQuickTestLintGate` / `verifyPlanRunnerAdapter` 增可选 `excludeTestFiles` 形参（不传零行为）与 `flow-preflight` 的归属解析 `maxBlameLines` 传参）： 1. **同轮覆盖裁剪**（新增 `src/verify-plan-dedup.js`）：`parseTestRunnerCommand` 把「已知测试 runner + 纯文件列表」形态的命令结构化解析（`node --test <files...>` / `pytest <files...>` / `vitest run <files...>` / `jest <files...>`；含 `&&`/管道/重定向或含语义 flag 即判不可证明；未知或空格取值型 flag（无 `=`）一律 fail-closed 返回 null）；`sameRunnerEquivalent` 判定同 repo/cwd/env、同 runner、语义 flag 集合相等（仅中性输出格式 flag 差异，如 node 的 `--test-reporter` / `--test-reporter-destination` 白名单）；`applySameRoundCoverage` 在 `buildVerifyPlan` 之后、执行之前：若 required 项（ad-hoc / named）命令覆盖 inferred 项（仅 inferred 来源且非 required）的全部或部分文件，**裁剪推断项自身命令**——全覆则整项转 `presetStatus: skipped`（`presetReason` 记 coveredBy），部分覆则重建为「仅剩余文件」命令并重算 dedupKey（`verify-plan.js` 新增导出 `makeVerifyDedupKey` / `canonicalVerifyPlanHash`），**不把文件搬进 required/ad-hoc 命令**（ad-hoc 为主仓 cwd 执行、gate 的 inferred 在隔离快照 cwd 执行，跨执行环境 cwd 不等价不合并；裁剪留在推断项原执行通道/gate 内）；无法证明等价/命令过长（>7000）→ 原样不裁剪，decision 记原因；**coverage decisions 始终写入 `plan.coverage` 与 verify_plan.coverage（changed=false 也不丢弃 kept 原因）+ 决策日志**。同步更新 `inferred` entries（skipped 或裁剪后 resolvedCommands），并返回 `excludedTestFiles` 经 `verifyPlanRunnerAdapter`→`runQuickTestLintGate`→`runVerifyTestCheck`/`runModuleSubset`/`resolveVerifyInferredEntries` 的 `excludeTestFiles` 形参同口径从依赖选测剔除（不传零行为）。 2. **嵌套验证外供证据**（新增 `src/verify-precheck.js` + `runVerifyLintCheck` 顶部接线 + `test/lint-parallel.test.mjs` 记录）：测试内真实运行全量 lint（`node test/check-syntax.mjs`）后调用 `recordPrecheckEvidence` 把 `{schema, name:'lint', command, cwd, exitCode, durationMs, stdoutTail, createdAt}` 原子写入 `<specBase>/.runtime/verify-precheck/lint.json`；同轮独立 lint 门在 `runVerifyLintCheck` 解析命令后调用 `consumePrecheckEvidence`：同命令（`normalizeCommand` 归一）、同 cwd（realpath 归一、Windows 大小写不敏感）、`exitCode===0`、schema 合法、未过期（默认 10 分钟）全满足才消费——返回与真跑同形结果（含真实 durationMs/outputTail/tally/failureFiles:[]），一次性消费（读完即删）；任一不满足（缺文件/损坏/过期/命令或 cwd 不等/失败结果/快照 cwd 不匹配）→ 返回 miss 走原路真跑（fail-closed）。测试断言（lint 全绿 + 单次 <120s + 输出含统计）逐字保留，本改动只新增记录调用；证据的 durationMs 即外层 lint 门本次实测的真实耗时，阈值断言仍成立。 3. **失败轮证据落盘 + v3 通道按项复用**（`src/flow.js`）：micro 与 v3 ledger 子步在验证失败出口也把本轮 `verify_plan`（items 含 failed 项、meta、sufficiency、expected_items）写入 flow-state（不置 `substeps.ledger=done`、不翻格；`evaluateVerifyEvidence` 对 failed 项本就 ok=false，不会被误当有效证据）；重入时（micro 与 v3 的 ledger 未 done 分支）若 `st.verify_plan` 存在，用既有 `planVerifyReuse`（五条件 fail-closed）逐项判定——已通过（executed∧exit0∧outputSha256）且五条件全满足者复用（reused:true 不执行），失败项与失效项重跑；v3 分支补 `depsHash: computeDepsFingerprint({ cwd })` 进 meta（当前 v3 meta 缺 depsHash 使 depsUnchanged 恒 false，复用不可能成立），并把 meta 计算前移到 `runVerifyPlan` 之前以驱动复用。 4. **内容身份替代记账身份**（新增 `src/verify-code-identity.js`）：`computeCodeTreeHash` 用 `git rev-parse HEAD^{tree}` 取代码树内容指纹替代 `codeVersion.head` 的 commit 哈希（micro `computeMicroMetaNow` 与 v3 分支两处改为调用；commit amend/merge 重放而内容未变 → 不判漂移；git 不可用回退 null fail-closed）；`semanticAnchorHash` 对 v3 `spec_baseline` 只取设计语义字段（`design_sha256` + `blocks` + `order`，不含 `recorded_at`/`recorded_by`/`source` 审批记账字段）重算 `anchorHash`（重新批准而设计与计划未变 → anchorHash 不变 → 证据不失效；设计内容/受管块变化仍漂移失效）。micro 的 `anchorHash` 取 `micro_anchor`（本无记账字段），不改。 **不纳入（明确边界）**：跨会话并发同款验证的互斥/共享缓存（需全局锁与跨进程协调，风险高，列为后续）；按项输入依赖闭包级 codeSame（正向 import 图 + 测试读文件集合不可静态界定，继续以全局 codeVersion 判定）；开发期 Agent 手动自测（不在 CLI 控制面，仅维持既有「不必预跑同款命令」引导）；pre-push / CI 独立全量门不变。

## D-cli-entry-5ufxwx6u@v1 2026-12-30-cli-tick-hint-and-review-prompt-slim——P1-2 的 CLI 侧重做四件 additive 改动（不动既有对外行为、不改流程协议）： 1. **task tick 跟踪感知提交提示**（新增 `src
状态：implemented
变更：2026-12-30-cli-tick-hint-and-review-prompt-slim
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-cli-tick-hint-and-review-prompt-slim/design.md
文件：docs/sillyspec/file-lifecycle.md, src/change-ownership.js, src/config-cat.js, src/flow-parity.js, src/flow-preflight.js, src/flow-review.js, src/flow-snapshot.js, src/flow.js, src/foreign-declared.js, src/hunk-attribution.js, src/scope-audit.js, src/semantic-guard.js, src/task-tick.js, src/tick-commit-hint.js, test/anti-over-trigger-criteria.test.mjs, test/flow-done-advisory-summary.test.mjs, test/flow-review-pack.test.mjs, test/flow-status-pending-review.test.mjs, test/review-taskbook-scope-slim.test.mjs, test/tick-commit-hint.test.mjs
最近确认：a8cc40cf81924a573b1cd38167c17d20737251aa
理由：P1-2 的 CLI 侧重做四件 additive 改动（不动既有对外行为、不改流程协议）： 1. **task tick 跟踪感知提交提示**（新增 `src/tick-commit-hint.js`，`src/task-tick.js` 接线）：新模块导出 `classifyRepoPath({ cwd, path, git })` 与 `resolveTickCommitHint({ cwd, tasksPath, sidecarPath, git })`。逐路径用 `git ls-files --error-unmatch -- <path>` 判跟踪、`git check-ignore -q -- <path>` 判忽略（含 .gitignore/.git/info/exclude），产出 `{ tracked, ignored, committable, note }`：`tracked && ignored` 仍可入库（常规 git add 更新，不需 `-f`）；`!tracked && ignored` 不可入库；`!ignored` 可入库。`renderTickCommitHint({ hint, deliverable, changeName, taskId })` 生成唯一一段可执行提示：可入库证据路径按实际集合输出（都行→两条、仅一条→只给该条）；均不可入库时不输出含忽略路径的 `git add/commit`——有可提交交付候选时只给交付提交（消息带 `(<变更名> task-NN)`），否则给出交付提交/`review.json`/侧车留痕的证据说明并明确「禁止 git add -f 强加忽略路径」；`tasks.md` 零提交提醒仅在其可入库时输出；任务证据与逐项勾选要求逐字保留。 2. **评审任务书条件裁剪**（`src/flow-review.js`）：新增 `detectScopeSignals({ changeDir, originalInput })` → `{ split: true|false|null, deferral: true|false|null }`。判定：`originalInput.available !== true` 或文本读取失败 → 对应信号 `null`（不确定，保守保留）；扫描原始需求 + requirements + design + 存在 `delivery-proposal.json`/`architecture-assessment` 等 markdown：命中 拆分/MASTER/子包/独立验收/多包/多子包 等词 → `split=true`；命中 延期/延后/deferred/cancelled/architectureAssessment/masterAlternative/延迟交付 等 → `deferral=true`；否则 `false`。`buildDeliveryScopeItem(level, signals)` 拼装：核心范围完整性句恒在（多独立验收目标/隐式缩减/遗漏交付项/口头拆分未提案 + 原来源缺失标 `cannot_verify`、禁止假装通过）；`split !== false` 时才拼 MASTER 防误触发细则；`deferral !== false` 时才拼延期/architectureAssessment 细则。`renderReviewerTaskbook`/`renderQuickReviewTaskbook` 改调该函数并传入按 `changeDir+originalInput` 现算的信号；必查条数、fact-check 契约、`cannot_verify` 文案、产物 schema 全保留。 3. **flow done 输出瘦身**（`src/flow.js` + `src/flow-preflight.js`）：预检阻断段此前已一次报全并给唯一动作，补齐标题句「必须做的事」；非阻断提醒合并且去重：`collectCloseoutPreflight` 对 advisories 按 message 去重；`flow done` 的 FR 腐烂/FR 待分析提醒合并为至多一行并附详情入口（`sillyspec knowledge fr-rot --change <名>` / `flow status --json`），保留原关键词以免回归测试失锚；归档结束行沿用 `renderArchiveBreakpointLine`（已按 `archiveEndAuthorized` 分岔，授权态显示「已按用户授权直接归档——无需结束问询」，不新增确认；未授权保持原文）。在归档成功后对授权态补充一行「已结束」状态不改既有行。 4. **宿主续跑契约补齐**（`src/flow.js`）：评审任务书渲染完成后（新派发与复用两条路都走）写入 `join(changeDir, 'review-taskbook.md')`（同内容幂等覆盖）；`flow status --json` 顶层增 `pendingReview`：从 `st.review_dispatch` 与 `st.substeps.review` / `review.json` 存在性派生 `{ active, dispatchId, materialKey, designSha256, patchFingerprint, requirementsSha256, issuedAt, expiresAt, taskbookPath, generation }`（无待评审 → null）；只读不改既有字段/退出码。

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

## D-cli-entry-3coksvyx@v1 handoff 评审恢复三形态检测（结论已出待消费不提示重跑）
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-012@v1
锚点：src/handoff.js:169
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「统筹主会话 2026-12-30 绑定主控只读核实实证：T2 受管子会话的 review.json 已写入 specVerdict=fail 但宿主会话被 worker_auto_done_fallback 结束后无人消费——评审结果丢失（T1/T3）与结论已出待消费（T2）两种残留形态并存。我的判断：handoff 检测从两形态扩为三形态——形态 A（登记在场 review.json 缺失）/形态 B（verdict 未落，含 register-stage-review 骨架占位=双 cannot_verify+骨架标记——MUST 归 B 不得误判 C）→ 提示评审未完成+恢复命令；形态 C（verdict 已落但评审步未 --done 消费）→ 提示「评审结论已出（路径，specVerdict=<值>）待消费」+ 按 verdict 分叉下一步（fail→读阻断项走修复闭环后增量复审、pass→--done 收口），MUST NOT 提示重跑评审（重跑与已落盘结论冲突且浪费）。闭环已走完的评审不提示。门禁与 review.json 契约零变化。」
故障面：形态 C 判定依赖「评审步是否 --done 消费」的阶段事实——若进度库读失败退形态 A/B 保守提示（宁可多提示恢复命令，不错报「待消费」）。
退役判据：平台侧评审结论自动消费闭环（daemon 收评审结果后自动唤醒续跑）落地后，形态 C 提示降级为观察日志。

## D-stages-5z0se6kl@v2 评审分流缺省反转：无能力声明→同步等待
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-009@v2
锚点：src/stages/brainstorm.js
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「平台侧精确定位 fallback 误判根因（统筹主会话 2026-12-30 补充）：daemon 已有 `hasLiveBackgroundTasks` 门面，但 turn-report.ts:406 的 90s 定时器与 turn-events.ts:212 探测均未消费它、后台子代理对 backend 不可见、patrol.py:1828 的 idle_completed 派生也不读后台任务——**平台修复落地前所有 daemon 管理宿主都不具备可靠后台回调能力**。我的判断（用户原话的忠实实现）：用户原话按能力判定（『不具备后台任务可靠回调能力的宿主独立评审同步等待；支持可靠回调的宿主继续使用已有能力』），标记只是能力的代理信号——v1 的『标记缺席→保留既有后台指引』在修复落地前的平台宿主上会重演 T1/T2/T3 事故，故缺省反转：SILLYSPEC_MANAGED_CHILD 在场恒同步（双保险不变）；能力声明缺席→缺省同步等待（fail-safe）；能力声明在场（平台定稿 SILLYSPEC_BG_TASK_AWARE=1，daemon 门面真值探测注入）→ 保留后台能力指引+前提说明；本地交互宿主经能力声明或宿主自识别进入后台分支（自识别口径=CLAUDECODE/CLAUDE_CODE_ENTRYPOINT 环境标志在场，既有先例 src/agent-session-log.js:222；判定序：受管标记>能力声明>自识别>无信号缺省同步），不得静默收窄其既有能力。」
supersedes：D-009@v1
故障面：缺省同步会让具备真实后台能力的宿主（未声明能力的边缘形态，如某些本地 harness）多等评审墙钟——安全侧代价，可接受；能力声明误报（声明有能力实际无）会回到 v1 风险面，故声明信号必须来自平台门面真值而非静态配置。
退役判据：平台修复落地且门面信号全宿主透传后，三态收敛为按信号二态。

## D-cli-entry-5yc2u2zm@v1 2026-12-30-verify-evidence-final-consistency——问题复现（P1-2 归档 `2026-12-30-cli-tick-hint-and-review-prompt-slim`）：06:26Z 成功实测（隔离快照
状态：implemented
变更：2026-12-30-verify-evidence-final-consistency
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-verify-evidence-final-consistency/design.md
文件：docs/sillyspec/file-lifecycle.md, src/flow-parity.js, src/flow-state.js, src/flow.js, test/verify-evidence-final-consistency.test.mjs
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：问题复现（P1-2 归档 `2026-12-30-cli-tick-hint-and-review-prompt-slim`）：06:26Z 成功实测（隔离快照 082619）写 `verify_plan.meta.head=<bf1d3b76 树>`；之后 08:42/08:54 两笔 own 提交改动 `src/flow.js`、`src/flow-review.js` 等 4 个交付文件；09:01 收口重入时 ledger 已 done 直接 skip，回填实测面走 `backfillGateSummary` 读到主仓 `.runtime/verify-runs` 最新的旧失败目录 081853，close-receipt 因此同时出现「PASS」与「test: failed ← 081853」；`verify_plan` 仍是旧代码树的证据却以 PASS 归档。 修法（三处单源，不新增指纹字段、不改 verify-input 快照语义，与 P0-9 对齐）： 1. **旧失败摘要不残留**：`flow-parity.js` 新增纯函数 `pickResumeGateSummary({ stGateSummary, backfill })`——`stGateSummary` 优先并追加「（断点续跑回读）」，缺失才回落 `backfillGateSummary`（verify-runs）。flow.js 的 ledger skip 回填改调该函数；`flow-state.js` 新增 `appendVerifyFailureHistory(prevState, summary)` 纯函数，失败写盘把旧 `verify_failure` 移入 `verify_failure_history`（最多 20 条）、成功写盘把当前失败移入历史并置 null（失败出口同时清旧 `gate_summary`）；`flow-parity.js` 的 `renderVerifyReceipt` 增加可选入参 `verifyFailureHistory`，渲染独立「## 历史验证记录（非当前）」节。 2. **证据失效强制重验**：flow.js 内新增 closure `computeV3VerifyMetaNow()`，与 ledger v3 分支同源计算（`attributedChangedFiles` → `resolveVerifyInferredEntries` → `buildVerifyPlan` → `applySameRoundCoverage` + `computeCodeTreeHash` / `computeCodeDirtyFace` / `computeInputManifestSha` / `semanticAnchorHash(st.spec_baseline)` / `digestChecksConfig` / `computeDepsFingerprint` → `bindVerifyEvidenceMeta`），让 ledger 主路径、重入预检、归档守卫、回执判定共用同一份计划+meta 计算（ledger 分支改用该 helper 消除双写）。在 flow done 入口（micro 预检之后、artifacts 之前）对非 micro / 非升档 / 非极速且 `substeps.ledger==='done'` 的变更调用 `evaluateVerifyEvidence({ verifyPlan: st.verify_plan, metaNow, expectedPlan })`：不 ok（含 `verify_plan` 缺失/元数据漂移）→ `writeFlowState({ substeps: { ledger: null } })` 并打日志，本轮 ledger 重新执行；保留旧 `verify_plan` 供 `planVerifyReuse` 五条件按项复用（漂移项 codeSame=false 不判复用，只重跑受影响项）。归档守卫（micro / v3 守卫之后、close-receipt 之前）对非 micro 非极速再对账一次，不 ok 直接阻断且零归档副作用。 3. **回执结论如实**：`renderVerifyReceipt` 增加可选 `evidenceVerdict`（`{ ok, reasons?, turbo? }`）：`ok===true` → `PASS`；`ok===false` → `未验证/需重验（原因）`，极速模式 → `未验证（极速模式：不含测试客观核验）`；flow.js 收口调用点按 `verify_plan + 当前 metaNow/expectedPlan` 现算判定并传入（micro/升档用 `computeMicroMetaNow` 口径，其余 `computeV3VerifyMetaNow` 口径）。未传 `evidenceVerdict` 保持旧输出兼容既有单测。

## D-cli-entry-2lv573to@v1 2026-12-30-closeout-evidence-head-drift-immunity——真实案例（平台仓 micro 变更 `2026-12-30-pinned-sessions-visible-on-list-homepage`）：12:37–1
状态：implemented
变更：2026-12-30-closeout-evidence-head-drift-immunity
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-closeout-evidence-head-drift-immunity/design.md
文件：docs/sillyspec/file-lifecycle.md, src/flow-state.js, src/flow.js, src/run/explicit-attribution.js, src/run/verify-attribution.js, src/run/verify-input.js, src/verify-reuse.js, test/closeout-evidence-head-drift-immunity.test.mjs, test/micro-scope-delivery-governance.test.mjs, test/verify-evidence-final-consistency.test.mjs, test/verify-reuse.test.mjs
最近确认：335ec76a809de193420494d91c0e51bfb9c6ae53
理由：真实案例（平台仓 micro 变更 `2026-12-30-pinned-sessions-visible-on-list-homepage`）：12:37–12:54 跑了 6 次 flow done 共 17.7 分钟才归档。逐轮对应代码根因： ① 同轮内 ledger 实测期间他侧脏改 → 归档守卫 `evaluateVerifyEvidence` 比对全仓 `codeVersion.dirtyFaceHash` → `meta_drift:codeVersion.dirtyFaceHash` 阻断； ② 重入入口预检同口径失效 → `invalidateMicroEvidenceState` 重置 ledger + auto_ticked 回滚，`planVerifyReuse` 五条件 `codeSame` 绑定 `codeVersion.{head,patchSha256,dirtyFaceHash}` → 他侧提交 / 脏改使 0/4 复用、4 项全重跑； ③ `--verify "cd frontend && pnpm exec tsc --noEmit"` 失败（7 个类型错误全在他侧已提交文件）→ ad-hoc 项走 `runShellItem` 在主仓直跑、不经归属 → 「显式验证项非零」阻断；去掉 --verify 又撞「验证不充分」； ④ `inputManifestSha` 文件面 = `changedFilesSinceBaseline`（基线 diff ∪ 全工作区 status）仅剔他侧显式声明 → 他侧未声明提交 / 脏改混入 → 即便 v3 交付面口径 `compareDeliveryEvidenceMeta` 也会漂。 方案四点（与 P0-9 / P0-10 同源延伸，不新造判定体系）： 1. **micro 复核切交付面口径**（FR-01）：`src/flow.js` micro 路径五处 `evaluateVerifyEvidence({metaNow})`（序 0 入口预检 / ledger 幂等补勾 / 升档后复核 / 归档守卫 micro 段 / 证据一致性守卫 micro 与 `_escArch` 分支）改为 `evaluateDeliveryEvidence({..., allowAllSkipped: false})`——沿用 P0-10 单源，保持 micro 严格充分性；`compareVerifyEvidenceMeta` 保留给同轮登记自检（metaNow 与刚 bind 的 meta 同源，恒一致）。`src/verify-reuse.js` `evaluateReuseChecks.codeSame` 改为 `codeVersion.patchSha256` 全等（micro 恒 null===null 合法），`inputAndScopeSame` 对 `inputManifestSha` 要求双方在场且全等——own 交付变化仍由 `inputManifestSha` 兜底失效。 2. **inputManifestSha fail-closed + 文件面 own 化**（FR-02 / FR-04）：`src/flow-state.js` `compareDeliveryEvidenceMeta` 对 `inputManifestSha` 缺席判漂移（旧存量一次性重跑，同 depsHash 先例）。`src/run/verify-input.js` 把 `createVerificationInput` 内的 own 文件面过滤抽为导出纯函数 `filterOwnFaceFiles(files, ownership, {mode})`，两种模式：`snapshot`（缺省，快照 own 叠加面，口径逐字不变：`declared === false` 且无 own 证据剔除）与 `evidence`（证据 meta 绑定面，`computeInputManifestSha` 专用：**只剔明确他侧**——attribution=foreign 且无 own hunk / 文件级 claimedBy=other / 他侧变更 design 声明 competingDeclarers；ambiguous、无 claim 的 dirty own 文件与无条目文件一律保留参与）。两面目的不同：快照面决定「往快照叠什么」（ambiguous 不叠保持 HEAD，自洽）；证据面决定「哪些文件内容变化应使证据失效」（无法归属的脏文件可能是 own 未声明改动，必须保留——实施期实证：若证据面沿用 snapshot 口径，`--freeze-dirty` 的 dirty own 文件二次修改不再触发失效重验，micro-independent-repro 3 条既有反例回归红）。selection 摘要同用过滤后文件集。 3. **显式项纳入 A–F 归属**（FR-03）：新模块 `src/run/explicit-attribution.js` 编排对照（复用 P0-9 v2 的 `createVerificationInput` / `runControlCommand` / `extractFailureSignatures` / `classifyVerifyFailure` / `persistAttribution` / `formatAttributionLines`，不新造分类规则）： - 读失败输出（`evidence.logPath` 全文）→ `lint` + `test` 两种签名提取合并；空签名 → F。 - 对照序（仅失败路径付费）：**subject'** = HEAD 最终态主干快照（含 own、不含他侧脏改）内执行同命令 → passed 且被剔文件全部为明确他侧（guard，见「边界与并发」）⇒ 他侧未提交脏改引入，直接判 C；否则（failed，或 passed 但存在不可归属被剔文件 / unseparable）⇒ 继续 **基线-only** 对照 + **revert-own** 对照 → `classifyVerifyFailure({isolated: subject', baseline, revertOwn, unseparableFiles})`（捷径被 guard 拦下时改以主仓 subject 走 main 分支对照）。 - 命令 cwd 映射：`item.cwd` 空 → 快照根；相对 → 快照根下拼接；绝对且在主仓内 → 替换前缀；其余 → 对照 unavailable（F fail-closed）。 - `src/run/verify-attribution.js` 签名归一增强：剥 tsc `file(line,col)` 位置前缀、补 pytest `FAILED <用例>` 行（两侧同函数处理，既有格式零变化）。 - `src/flow.js` micro / v3 ledger 分支：shell 通道 failed 项先归属；allowed ⇒ 证据映射 `executed ∧ exitCode 0` + `attributionAllowed/attributionVerdict`（与 adapter P0-4 口径一致）+ `persistAttribution` + gate_summary 并入归属；A/D/E/F ⇒ 打印归属行与处置提示后阻断。归属放行项跨轮仍可复用（executed/exit0/outputSha256 在场），不重复跑对照。 4. **回归以案例为夹具**：micro + 并行他侧提交 + 他侧脏改 + 他侧类型错误 + 显式 verify，断言 ≤2 轮归档、第二轮 ledger(skip) 零重跑；另覆盖 own 变化必失效、本变更失败 A 阻断、v3 免疫。

## D-cli-entry-0t99egrx@v1 2026-12-31-review-on-demand-followup-fixes——P0-15（2026-12-30-review-on-demand-simplification）按需化独立评审后的收尾修复：只改 CLI 输出文案、评审任务书
状态：implemented
变更：2026-12-31-review-on-demand-followup-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-31-review-on-demand-followup-fixes/design.md
文件：src/flow-parity.js, src/flow-review.js, src/flow.js, test/flow-protocol.test.mjs, test/review-on-demand-followup.test.mjs
最近确认：481180d16a93d882329bf861feac23c016c92bf9
理由：P0-15（2026-12-30-review-on-demand-simplification）按需化独立评审后的收尾修复：只改 CLI 输出文案、评审任务书模板与字符串清理，并把 test/flow-protocol.test.mjs 的基线红夹具/断言对齐现行契约，不改评审判定逻辑与门禁。 1) `src/flow.js` 的 `renderMicroStartLines` 新增 `reviewForce` 参数：`reviewForce === true`（显式 `--micro --review`）时「三步收口」行改为「收口要求独立评审（已声明 --review）」并追加一行说明收口将下发评审任务书；未声明时输出逐字不变（保留「无独立评审」）。调用点透传 `reviewForce`。 2) `src/flow-review.js` 新增内部判定 `detectMicroForm(changeDir)`（flow-state 含 `mode: micro`，或 requirements.md/design.md 均缺席而 tasks.md 在场）：`renderReviewerTaskbook` 与 `renderQuickReviewTaskbook` 的【材料】清单与检查单第 1 条（及引用 design/requirements 的检查项措辞）按 micro 形态列真实在场材料（tasks.md / flow-state.yaml 的 micro_anchor / change.patch），非 micro 分支逐字保持原文本。 3) `src/flow.js` flow done 的 `!tier.required` 分支：风险提示下的指引由不可达的「同名 flow start --review 后重跑 flow done」改为「本变更已按需豁免独立评审；如需对后续变更启用独立评审，请在 flow start 时带 --review」；新增 `st.review_force === false` 分支——显式 `--no-review` 时只打一行「⚖️ 独立评审已按显式 --no-review 声明豁免」而不出风险提示/推销；未声明时行为不变。顺带把承诺词风险提示里残留的「（一票升级）」旧口径文案改为按需口径（避免「非阻断风险提示」里出现「一票升级」自相矛盾）。 4) `src/flow.js` 评审通过行与 `src/flow-parity.js` 回执豁免行去除 `sampled ? '…抽查采样命中' : ''` 死分支；`src/flow-review.js` 顶部注释「漏报兜底：豁免面 1/4 抽查采样…」改为按需口径。 5) `test/flow-protocol.test.mjs`：夹具提交消息改为带变更名归属（`(<change> task-NN)`）；⑮ 改写为「默认承诺词仅非阻断风险提示并继续收口」+ 新 ⑮b「显式 --review 全链」；⑰ 补 `--no-review` 豁免侧断言；⑭ 对齐相位移位后的执行相规则指引（`flow approve` 后的 `--freeze-dirty` 指引）；同文件 ①③⑥⑥b⑨⑬⑱ 同因夹具修复。新增 `test/review-on-demand-followup.test.mjs` 覆盖 micro --review 立项文案、micro 任务书适配与 sampled 清理回归。

## D-cli-entry-2o125aqk@v1 方案选择——阶梯文案统一 + 全流程选道留痕 + 前门弱提示·事后强信号·单源分发（方案 B）
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-001@v1
锚点：src/flow.js:1337
最近确认：4af98da0
理由：用户选方案 B：三层齐修——①文案阶梯重排（micro 前置、去「默认快道」标签、补流程足够性判断维度与禁止单独理由清单）；②routing 全流程留痕（复用 flow-state.routing 推广到 thin/full/adopt，--route-basis 全流程可选参数，非 micro 自动选道 stderr 一行弱提示不阻断，decided_by: user 收紧须有用户原话，升档 reasons 落盘，adopt 支持 --micro 收编）；③防绕过走前门弱提示 + 事后强信号（route-hindsight 增加 thin-but-micro-shaped 确定性信号，下一变更同意门点名）——与 D-unmapped-190@v1「前门弱盘问＋事后强信号」同构；④选道规则单源在工具仓，平台纪律段/档案/心跳投影/前端展示同步单源口径。
复潮条件：无（用户选定）

## D-cli-entry-2pxxyuev@v2 micro 事后信号仅留痕提醒统计，不进同意门（tier: thin 互斥假设修正）
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-003@v2
锚点：src/route-hindsight.js:249
最近确认：4af98da0
理由：用户裁决两点：①事实修正——真实 Micro 同样是 tier: thin + mode: micro，v1 以 tier=thin 做互斥假设错误（会把当前 micro 变更误标）；判定必须显式排除：当前 Micro（mode: micro 在场）、曾经 Micro 后升档（escalated_from_micro 非空）、用户显式指定流程（decided_by: user 两通道）、routing: manual 仓、缺失可靠证据（patch unavailable / 冻结面不可解析）、旧协议无法可靠判定（routing 块缺失的存量变更）。②处置降级——新增 micro 事后信号仅留痕、提醒和统计，MUST NOT 通过 exit 2 阻断下一无关变更；既有 Brainstorm 同意门行为保持不变。提醒形态：下一次 flow start 时 stderr 一行（不阻断，带变更名归属，reminded_at 一次性）；读取侧按 reasons 分流——仅含 thin-but-micro-shaped 走提醒路径，含 brainstorm 类 reasons 走既有 exit 2 门（混合历史标记 brainstorm 类优先，micro 提醒并入点名文案）。
supersedes：D-003@v1

## D-cli-entry-1xu9z3fc@v2 routing.selected 枚举收窄为 micro|thin|thick（full/master 由决策台账承载）
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-006@v2
锚点：src/flow.js:1337
最近确认：4af98da0
理由：独立评审批次 B3 裁决：枚举收窄为 micro|thin|thick（thick 写入点=--thick 显式升厚）；full/master 的选道可解释性由 brainstorm 决策台账承载——方案选择必落 decisions.md（本变更 D-001@v1 即实例），五问在 full/master 场景由决策台账回答，不设空枚举、不改 src/run/command.js。selected 不被升档改写、escalated_to 追加语义沿 v1 不变。
supersedes：D-006@v1

## D-cli-entry-4hpa2fm2@v1 全流程选道可解释性——协议层必带理由 + CLI 非阻断 + 决策台账结构化
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-007@v1
锚点：templates/agents-instruction.md:22
最近确认：4af98da0
理由：用户裁决三点落地：①协议层要求 Agent 自动选择更重流程（thin/full/master）时必须提供一句真实理由（走既有 --route-basis 参数，不新增独立文档或模型调用）；CLI 保持兼容非阻断（缺失仅弱提示，exit 0）。②完整流程与 MASTER 的结构化载体：decisions.md frontmatter 加 routing 块 {decided_by, selected, basis, authorization, recorded_at}（既有文件既有机制，不新增台账）——完整流程在 brainstorm Step 8 落值（selected: full）、MASTER 在 MASTER.md frontmatter 同构落值（selected: master，master_schema: v1 既有头的扩展键）；五问明细仍由 decisions.md 方案选择条目 + proposal.md 淘汰方案（更轻为何不满足）+ design.md scale 回答。③平台读取展示：backend parser 对变更目录 decisions.md/MASTER.md frontmatter 的 routing 块做结构化读取（既有扫目录能力扩展一个 frontmatter 解析），详情卡与 thin 同卡展示。

## D-cli-entry-4s7slxed@v1 黑盒验收与发布分离——隔离候选版本验证，正式发布不作首次验证前置
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-008@v1
锚点：未记录
最近确认：4af98da0
理由：用户裁决两点：①恢复 9+8 全场景覆盖，未执行的场景必须标记未完成，不允许部分通过（原「至少 5/8」门槛作废）。②隔离候选版本验证与正式发布/生产运营动作分开安排：工具仓构建候选版本（npm pack 本地 tgz 或仓内直跑路径），消费仓隔离副本以候选版本安装验证——MUST NOT 依赖正式 npm publish；正式发布、消费仓正式升级、生产档案 UPDATE 等生产运营动作排在黑盒验证通过之后，作为独立交付步骤（Wave 5）。
复潮条件：无

## D-cli-entry-5ud2jy0w@v1 平台 routing 投影走 parser 文档行单路径，心跳白名单不扩
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-009@v1
锚点：src/progress.js:691
最近确认：4af98da0
理由：补充调查实证（proposal.md 第八节逐跳证据）：心跳路径有三层白名单静默剥离（daemon upgrade.ts:553-584 → Pydantic heartbeat.py:207-238 → backend 落库 9 键整对象重建 runtime/service.py:931-943）+ 四个易失点（内存 Map 重启即失 / 15s 窗口 / 归档停采 / reparse 整包重建丢键且归档无自愈）；flow_kind 走 parser 文档行路径已被生产验证归档后可靠。裁决：routing 投影走 parser 单路径（change/parser.py 扩展解析 flow-state routing/mode/escalate_reasons 写 changes.stages["routing"] 子键，read-modify-write+行锁），四个端到端反例（两拍之间完成并归档/旧 daemon/重启恢复/归档后重新解析）全部在场；daemon 心跳三层白名单有意不扩（修透传=维护第二条平行数据源，违 C19 单源）；CLI progress --json 的 routing 字段服务本地消费面。

## D-cli-entry-1mbs8f4k@v1 候选版本与发布产物一致性——文档先行、摘要锁定、同产物发布
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-010@v1
锚点：CHANGELOG.md:7
最近确认：4af98da0
理由：用户裁决四点：①目标版本号（package.json 4.0.3→4.0.4）、package-lock.json、CHANGELOG.md（4.0.4 条目）、quick-retired R5 版本断言（test/quick-retired.test.mjs 等对模板/AGENTS.md 的版本锚断言）在候选构建前同步——版本与文档同步任务（task-10 扩展）MUST 先于候选打包（task-09）；②候选 tgz 记录 sha256 摘要进验收报告；③正式发布（task-11）MUST 使用与验收同一份 tgz（摘要核对一致才 publish），MUST NOT 重新打包；④验收后内容发生变化则重新构建并复验受影响面（回到 task-09）。

## D-cli-entry-5272xoqe@v1 hindsight 消费路径乐观并发——reminded_at 更新不得覆盖并行会话新标记
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-011@v1
锚点：src/route-hindsight.js:252
最近确认：4af98da0
理由：用户裁决补齐：既有 writeAtomicSync 只防撕裂不防丢失更新——标记写入（markRoutingHindsight）与提醒消费（reminded_at 更新）同为 read-判-write 序列，MUST 加乐观并发保护：写前重读比对（内容或 mtime），读写间隙槽位被并行会话改写（典型：micro 提醒消费间隙并行会话写入新 brainstorm 标记）则放弃本次 reminded_at 更新（保 brainstorm 标记，下次 flow start 重新提醒）；读、判定、合并（同变更双信号 reasons 合并）、消费四步全序列按此口径。增加确定性并发回归与混合标记回归；复用现有并发治理能力（writeAtomicSync + 既有 CAS/比对先例），不新增锁机制。

## D-core-engine-5rqt66z9@v1 CLI contract-sample 扩展 kinds 与真实输入来源
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-008@v1
锚点：src/stages/knowledge.js:956
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断：扩 `sillyspec knowledge contract-sample` kinds：evidence（取真实已归档变更 flow-state verify_plan 真实项 + change-patch 锚）与 diff-delete/diff-rename/diff-retry/diff-unknown-field（对真实归档变更目录真实文件运行 computeSpecOps 的真实输出；未知字段样本在真实 op 上附加确定性未知扩展字段并断言已知字段投影不变）；新增纯函数入 src/knowledge-contract-sample.js（零 fs，既有两 kind 不动），路由/帮助改 src/stages/knowledge.js:942 一带（既有 kinds 行为不变），同步 docs/sillyspec/file-lifecycle.md:486 命令描述；不改运行时路径。
故障面：扩展 contract-sample kinds 若改变既有两 kind 输出字段集或路由分发，会波及 T5 契约样本断言与下游消费方；新增纯函数若引入 fs 依赖会破坏零 fs 约定与单测可测性。
退役判据：契约 v1 不再新增样本种类、或 contract-sample 子命令整体并入统一契约校验器时，本扩展可收编重构。

## D-cli-entry-4nr6ugp1@v1 2027-01-01-closeout-evidence-receipt-gaps——三处收口缺口按「补通道 + 只读并入 + 回执补行」三条最小改动修复，不改动既有门禁强度与 spec 批准面： 1. **tick 证据通道真正进哨兵**（`s
状态：implemented
变更：2027-01-01-closeout-evidence-receipt-gaps
原编号：D-000@v1
锚点：.sillyspec/changes/2027-01-01-closeout-evidence-receipt-gaps/design.md
文件：docs/sillyspec/file-lifecycle.md, src/flow-parity.js, src/flow.js, src/hunk-attribution.js, src/sentinel-assertions.js, src/task-tick.js, test/close-receipt-micro.test.mjs, test/hunk-attribution-gate.test.mjs, test/sentinel-task-evidence.test.mjs, test/tick-evidence-multi-anchor.test.mjs
最近确认：d23e7e7141c938393c002dbda28c2d48b71fbf1b
理由：三处收口缺口按「补通道 + 只读并入 + 回执补行」三条最小改动修复，不改动既有门禁强度与 spec 批准面： 1. **tick 证据通道真正进哨兵**（`src/task-tick.js` + `src/sentinel-assertions.js` + `src/flow.js` 文案）： - task-tick.js 抽出内部证据追加 helper（读现有 `task-evidence.jsonl` → 按 `task + evidence 文本` 去重 → 追加四键 JSONL；写失败仅告警）。ticked 分支改走同一 helper（首见文本语义与原实现完全一致）；already 分支在解析到 `ev.text` 时也调用它补录并打印「证据已补录 / 幂等跳过」提示。`@路径` fail-soft（读取失败原样登记+告警、空文件登记 `@路径（空文件）`）保持不变。 - sentinel-assertions.js 新增导出 `isValidTaskEvidence(evidence)` 与内部读取 `readTaskEvidenceTasks(changeDir)`：逐行解析 `task-evidence.jsonl`（坏行忽略、task 归一 task-NN），只把**有效非空证据**计入任务集合。有效判据 = trim 非空 ∧ 非占位串（大小写不敏感黑名单 + 纯标点/符号串拒绝）；`@` 开头证据若带内联展开内容（`@路径\n内容`）按内联 trim 非空判有效，无内联（`@路径` 或 `@路径（空文件）`）时必须盘上存在且内容非空才有效。`detectFakeCheckCompletion` 的 missing 判定在 byCommit / byReview 之外并列 `byTaskEvidence`（提交 token 与 review.json 两通道零改动）。 - flow.js 拒收/回显/扫描面文案与 task-tick.js 注释按新契约更新（「自愿面不接任何收口门判据」旧口径作废）。 2. **hunk 归属声明面并入 execution_supplements**（`src/hunk-attribution.js`）：`collectDeclaredFace` 在已读取的 flow-state 上追加 `st.execution_supplements[].path`（normalizePath 后入 declared Set）；只读并入、不动 design.md/批准面/基线，否则未归因与竞争照旧。未归因渲染文案同步提及 execution_supplements。 3. **close-receipt 验收行**（`src/flow-parity.js` + `src/flow.js`）：`renderVerifyReceipt` 增加可选 `acceptance` / `cwd` 参数，helper 渲染 `- **验收**：agent（证据：<路径>）| self | skip`；绝对证据路径位于 cwd 下时相对化为正斜杠仓根相对路径，仓外/相对路径保留原样。渲染位放在 `- **实测面**：` 行后（v3 顶栏与 micro「## 验证」节两处同源，仅 acceptance 在场时输出——无 acceptance 旧输出逐字不变）。flow.js 合成回执时把 `_stReceipt.acceptance` 与 `cwd` 传入。

## D-cli-entry-2cc3v6si@v1 2027-01-01-master-child-delivered-gaps——两处缺口分别修复，不改写任何历史数据、不放宽防手改语义： 1. **T1 类锚比对误判**：`src/master-status.js` 的语义锚比对中，anc
状态：implemented
变更：2027-01-01-master-child-delivered-gaps
原编号：D-000@v1
锚点：.sillyspec/changes/2027-01-01-master-child-delivered-gaps/design.md
文件：src/flow.js, src/master-status.js, src/run/complete-handlers.js, test/master-archive-manifest-anchor.test.mjs, test/master-evidence.test.mjs
最近确认：040d6fe5605aba87ddb1557719f4aff03a03aa0b
理由：两处缺口分别修复，不改写任何历史数据、不放宽防手改语义： 1. **T1 类锚比对误判**：`src/master-status.js` 的语义锚比对中，anchor 缺席的键仅对归档后生命周期键 `archive` / `events` 允许现值为 `done`（非 done 仍按不一致处置）；其余 `SUBSTEP_KEYS_MANIFEST` 键与 `risk_recheck_status` 维持既有严格比对，手改 `review` 等字段仍会被判锚不一致。`src/flow.js` 将 `archive-manifest.json` 的签发移到 `archive` 与 `events` 子步落盘之后的成功收口路径（与 archive 子步的 `--skip-apply` 轮次冻结等中间动作解耦，失败时按成功路径才签发），使未来 manifest 的 substeps 与 flow-state 终态完整一致；旧 manifest 由上述兼容规则承接。 2. **T2/T3 类跨仓子包 QA 留档缺口**：`src/run/complete-handlers.js` 的 `not_managed` 归档分支在 `renameSyncRetry` 之前调用既有权威 `resolveCurrentExecuteQa(specBase, changeName)`，仅在 `state='ok'` 且 `pass=true` 时把注册评审 `review.json` 原字节写入 `srcDir/execute-qa-review.json`（与受管子包分支的 `preservedQaPathFor` 同文件、同源规则），随后随目录移动进入 archive。无登记/登记无效/未 pass 不写不改，流程/微变更无 execute QA 登记时零行为变化。 存量 T2/T3 的 runtime 证据已被归档回收，本次不伪造；按统筹裁决走「重跑真实评审」路线另行处置。

## D-cli-entry-2ipgfo8d@v1 2027-01-01-flow-done-precheck-micro-signals——三处收口体验缺口按「统一 mask 判据 + 补逐任务命令 + 入口并列前置检查」最小改动修复，不动既有门禁语义与 exit 码： 1. **micro 内容信
状态：implemented
变更：2027-01-01-flow-done-precheck-micro-signals
原编号：D-000@v1
锚点：.sillyspec/changes/2027-01-01-flow-done-precheck-micro-signals/design.md
文件：docs/sillyspec/file-lifecycle.md, src/flow-entry-precheck.js, src/flow-micro.js, src/flow.js, test/flow-done-entry-precheck.test.mjs, test/flow-micro-escalation.test.mjs
最近确认：06a2806bbd8428d3ad6f7e6260a0964a3102fd3b
理由：三处收口体验缺口按「统一 mask 判据 + 补逐任务命令 + 入口并列前置检查」最小改动修复，不动既有门禁语义与 exit 码： 1. **micro 内容信号统一剥离注释/字符串**（`src/flow-micro.js`）：`evaluateMicroEscalation` 的 contentSignals 循环里只有 `PERMISSION_RE` 用了 `scanSignal(re, { mask: maskNonCodeLine })`，其余 `IRREVERSIBLE_DDL_RE` / `PRIMITIVE_RE` / `ENTRY_RE` 直接扫原行；DECLARATION 走 `classifyDeclarationEscalation` 已在内部 mask。改为全部内容信号统一传 `mask: maskNonCodeLine`，并在 `checkedSignals` 追加 `comment_masked:content_signals` 留痕。`LINT_EXEMPTION_RE`（抑制注释必须命中）不 mask。测试文件 strategy 复核：`classifyTestFileEdits` 只在用例净减 / 断言净减（user-confirm 带增删证据）/ 新增 skip/only/todo/xfail 标记时升档，modified 无弱化走 `test_edit_checked` 放行并进 clearedFiles；新增测试文件不升档；`isTestInfraPath`（测试路径下非用例文件）升档语义保留——无「modified 本身即信号」漏洞，补回归用例锁住该契约。 2. **哨兵拒收逐任务命令**（`src/flow.js`）：`sent.status === 'fake'` 拒收块在既有通道说明后新增按 `sent.missing` 逐任务的 `sillyspec task tick --change <change> --task <task-NN> --evidence "<说明或 @证据路径>"` 命令（>8 个给模板 + 列表），另附提交 token / review.json / 取消勾选备选。 3. **flow done 入口并列前置检查**（新增 `src/flow-entry-precheck.js` + `src/flow.js` 接线）：在 `cmdFlowDone` 的 `--scope` 补充处理之后、spec 审批早退门（3094 行）之前，调用只读收集器 `collectFlowDoneEntryBlockers({ cwd, specBase, change, runtimeRoot, st, specApproved, acceptance, evidence })` 汇总全部可静态判定的阻断项：① spec 审批 / micro 升档待确认（`specApprovalValid` 结果由调用方传 + v3 `evaluateSpecValidity` 漂移项，去重）；② tasks 未全勾（仅非 micro）；③ 任务零证据（`detectFakeCheckCompletion`，复用 own 提交配对 + `tickTasksMd` 纯函数模拟自动勾选后的 tasks.md，不写盘）；④ 验收门缺失（复用 `acceptanceRequired` + ledger anchor）；⑤ 当已收集到至少一项其它阻断时，另调 `collectCloseoutPreflight` 把 dirty-gap / orphan-face / micro 越界预检分项并入（含 ownership 解析，仅在已确定会被拦的路径上发生）。存在 **≥2 项**阻断时一次性并列输出全部项（每项含修复命令）并 exit 1；单项时保持原门路径（原文案/exit 码不变）；全过静默继续。前置检查全程只读、fail-safe（各分项异常各自吞掉）。原门与哨兵原位置重算全部保留（兜底 + 防 TOCTOU）。

## D-cli-entry-3ir5zhtp@v1 2027-01-02-micro-escalation-false-positives——micro 升档三重误报是一个根因 + 两个连锁：`flow-micro.js` 的用例文件形态正则只认 JS/TS 的 `*.test.*` / `*.spe
状态：implemented
变更：2027-01-02-micro-escalation-false-positives
原编号：D-000@v1
锚点：.sillyspec/changes/2027-01-02-micro-escalation-false-positives/design.md
文件：src/entry-table.js, src/flow-draft.js, src/flow-micro.js, src/micro-contract.js, src/task-tick.js, src/tick-commit-hint.js, test/entry-table.test.mjs, test/flow-draft.test.mjs, test/flow-micro-escalation.test.mjs, test/micro-contract-classification.test.mjs, test/task-tick.test.mjs, test/tick-evidence-multi-anchor.test.mjs
最近确认：c1065ca760d09ad9186c3146f470e22f5dcdd99f
理由：micro 升档三重误报是一个根因 + 两个连锁：`flow-micro.js` 的用例文件形态正则只认 JS/TS 的 `*.test.*` / `*.spec.*`，不认 pytest 约定 `test_*.py` / `*_test.py`——pytest 用例文件被判「测试基础设施」，任何修改都 `test_infra_changed` 升档；这些文件因此进不了 clearedFiles，其增删行继续被内容信号扫，`async def test_*` 被 DECLARATION 分类器判 `unresolved-public-face`、多行 docstring 续行（行内无引号）逃过单行掩蔽命中 PERMISSION 信号——三路同时误报且升档不可逆。 修法分三层，全部在判定链内部，CLI 参数集零变化： 1. **用例文件形态扩展**（micro-contract.js 定义单一源，flow-micro.js 消费）：在既有 `*.test.*` / `*.spec.*` 之外补 pytest 双形态 `test_*.py` / `*_test.py` 与 Go 编译器强约定 `*_test.go`——三者都是「命名即可靠识别用例」的生态级约定；`conftest.py`、`tests/` 下非用例脚本不匹配任一形态，仍归 infra 升档。取舍：不补 Java/JUnit/Rust 等「靠注解/属性/目录识别」的语言（命名不可靠，误放真 infra 风险大于收益），也不把「测试目录下全部文件」算用例（会放过 conftest 等可放宽全局约束的脚本）。 2. **段级跨行掩蔽**（micro-contract.js）：把 `maskNonCodeLine` 重构为逐字符扫描核心 + 状态封装——新增段级掩蔽函数按 diff 段（含上下文行）跟踪块状态（Python 三引号 `"""`/`'''`、C 系块注释 `/* */`、JS 模板字面量），对增删行输出掩蔽文本；旧/新状态流按行符号分离（`-` 行走旧文件状态、`+` 行走新文件状态、上下文行双推进）；每个 hunk 起点重置状态（hunk 间不可见内容不猜——未闭合状态不跨 hunk 延续，宁可少掩蔽也不放宽）。块语法按扩展名白名单启用（py 系三引号、JS/TS/C 系块注释与反引号），shell/yaml 不启用防 glob `/*` 误开块。全部内容信号（PERMISSION/DDL/PRIMITIVE/ENTRY/DECLARATION）改用段级掩蔽；LINT_EXEMPTION_RE 保持扫原行（抑制注释必须命中）。单行 `maskNonCodeLine` 导出签名与语义不变。 3. **DECLARATION 测试豁免**（micro-contract.js）：测试用例文件（按 1 的形态判定）的声明行不进 public-face 判定，记 `test-exempt` internal 留痕；任何文件里 `def test_*`（含 `async def test_*`）符号级豁免（测试函数不构成对外契约）。显式 re-export 恒升档不变（契约面导出式变化，即使在测试文件）；非测试文件的 def/public 判定不变。`Test*` 类不做豁免：Python 裸 `class TestFoo` 本就不命中 MICRO_CONTRACT_RE，JS `export class Test*` 出现在测试文件已被文件级豁免覆盖、出现在业务文件可能是正常导出类。 另两个独立 UX 缺口同变更修：task tick 无 `--evidence` 翻格成功时输出补证据警告行（含现成命令），已勾任务带 `--evidence` 补写成功时主行改「证据已补写」语义；entry-table 校验器把节内首个管道行按表头校验——非标准五列表头直接报「表头须为 `| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |`」并指出当前表头，`verify-drafts --fix` 为缺失/空「入口与边界」节补齐表头模板（只插入不改写，已有管道行的节不插防歪表头混排）。
