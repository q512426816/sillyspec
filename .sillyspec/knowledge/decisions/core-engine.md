---
author: qinyi
created_at: 2026-08-23T22:40:00+08:00
---

# 决策知识 — core-engine

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-core-engine-023@v1 SQLite 引擎访问收敛 db-engine.js 单点
来源：seed-2026-08-23（历史坑手工回填）
状态：implemented
原编号：D-903@v1
锚点：src/db-engine.js:12
最近确认：71a7fe6
理由：所有 SQLite 访问必须经 src/db-engine.js 单一换引擎点——sql.js（WASM）时代无 FTS5/native 扩展且纯内存需整库 export 落盘，2026-08-11 换 node:sqlite DatabaseSync；引擎能力取舍（pragma/transaction/pluck 缺口消解）都在此层判断，勿绕过 db.js/db-engine.js 直用驱动。

## D-core-engine-001@v2 test_strategy 实为两值，skip 接线兑现声明语义 + 增 evidence-auto
状态：implemented
原编号：D-005@v2
锚点：src/verify-postcheck.js
最近确认：未记录（2026-11-07 清除历史测试污染值）
理由：修正认知前提：`full/module` 语义不变；`skip` 从「声明未接线（配置后实际全量）」接线为「真跳过」；新增 `evidence-auto`（按 module-impact.md 推荐检查组合，缺失降级 module）；消费端 extractTestStrategy 在 src/verify-postcheck.js 接线（v1 遗漏的真实 reader）
来源：2026-08-23-adopt-harness-practices
supersedes：D-005@v1

## D-core-engine-002@v1 防复潮注入挂 brainstorm Step2（knowledge-match 扩展），不新建步骤
状态：implemented
原编号：D-006@v1
锚点：未记录
最近确认：未记录（2026-11-07 清除历史测试污染值）
理由：扩展 knowledge-match 扫描 knowledge/decisions/，Step2 加载上下文时命中即注入否决理由与复潮条件；不加新步骤、不动 Step3+
来源：2026-08-23-adopt-harness-practices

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

## D-core-engine-005@v1 跨变更语义护栏的强制级别：advisory 注入系，不做硬阻断
状态：implemented
变更：2026-09-11-cross-change-decision-guard
原编号：D-001@v1
锚点：未记录
文件：src/knowledge-match.js
最近确认：358af35
理由：**方案 A——三层 advisory**：①决策条目增机械可解析「文件：」字段（存量条目用锚点路径提取兼容，零迁移）②quick 进场按候选文件（--files+脏文件）反查知识库 implemented/rejected 决策 + git log 近 7 天他者变更交付归因，命中注入 advisory、零命中静默 ③quick --done 对「他者交付的测试文件断言行被改」输出 WARNING 级点名（具体断言+交付变更+决策指针），建议理由写进 quicklog --solution。全部非阻断，单开关 semantic_guard.enabled 默认开。

## D-core-engine-009@v1 quick 出口分级门禁（L0/L1/L2 机械画像），不新增第三条车道
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-002@v1
锚点：未记录
最近确认：e84bc89
理由：不新增 mid 车道（自选车道会被激励扭曲绕过：95% 超限 quick 本就是 agent 自选、独立完成绕过 full 仪式；新车道=新状态机+新 prompt 面，违背纯减法原则）。改为 quick --done 出口按 CLI 侧机械信号自动升级：L0=现状 test/lint 实测门；L1（跨≥2 模块 或 ≥4 文件）=+每文件注记非空+测试增量检查；L2（跨≥4 模块 或 风险特征命中）=+模块文档认领或显式 --no-docs 豁免留痕+运行时证据要求。判定输入用 CLI 自算 changedFiles×module-map，不用 --files 自声明（37.1% 超限条目存在未声明脏文件）。

## D-core-engine-024@v1 新门禁 advisory 起步，稳定后另立变更升 blocking
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-003@v1
锚点：未记录
最近确认：e84bc89
理由：沿用 docs-consistency D-003 先例（docs-check 决策规则 advisory 起步，稳定后升 error）：L1/L2 起步 advisory（warn 打印+quicklog reasons 落账），dogfood 一个稳定周期后另立小变更升级阻断。避免 sillyhub 等存量大流量仓升级即被新门禁卡死。

## D-core-engine-025@v2 风险命中 v1 收敛为路径模式，diff 关键词维度延后
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-004@v2
锚点：未记录
最近确认：e84bc89
理由：Design Grill 独立审查（2026-09-14 brainstorm-review-2026-09-14-093804）阻断 2：quick 审计链无 diff 文本入参（changedFiles 是路径清单），引入 diff 扫描需加 git 子进程（违背零子进程承诺）且 scope-audit 冻结重放态只有 rows 路径、diff 维度不可重放。收敛：v1 风险命中=路径模式 only（确定性、可重放、零子进程），覆盖 auth/permission/billing/migration/锁/调度主要踩坑域；diff 关键词维度出现真实需求时另立变更。运行时证据要求与人工确认排除条款不变。

## D-core-engine-026@v1 门禁切分点数字以真实模块图谱重算为准
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-006@v1
锚点：未记录
最近确认：e84bc89
理由：交叉表两套启发式模块映射下格子数字不稳定（同一格 n=8 vs n=38），但交互模式稳定。阈值初值按本轮统计取（L1: 跨≥2 或 ≥4 文件；L2: 跨≥4 或风险命中），design 期用 _module-map.yaml 真实图谱重算 sillyhub 数据校准，作为本变更第一个实证任务。

## D-core-engine-027@v1 实现形态选方案 B——独立纯函数信号模块 quick-gate-profile
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-007@v1
锚点：src/quick-gate-profile.js
最近确认：e84bc89
理由：用户选方案 B（2026-09-14 对话轮，单字确认"b"）：新建纯函数信号模块（暂名 src/quick-gate-profile.js，命名 design 期可调），输入 changedFiles + _module-map.yaml + 风险特征表 → 输出画像 {模块跨度, 模块清单, 文件数, 风险命中, 门禁级别}；scope-audit.js 的 auditQuickCompletion 只调用不内联。拒绝 A（信号计算锁死 quick 链路、verify 侧将来无法复用、难单测）；拒绝 C（单消费场景 YAGNI、新配置面=新误判面、违背纯减法原则）。

## D-cli-entry-007@v1 scope-audit 命令增强为门禁画像独立出口（表格 + --json，可重放）
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-008@v1
锚点：未记录
最近确认：e84bc89
理由：用户 2026-09-14 指定（设计确认轮顺带需求）：现有 `sillyspec scope-audit --change <变更名或quick会话id>` 增强为画像出口——表格与 `--json` 两条出口均含 gate 画像（文件数/模块跨度/模块清单/风险命中/门禁级别）与 L1/L2 advisory 发现；利用该命令既有的 quick 会话（quick-<8hex>）与归档变更重放能力，历史会话可回溯审计。与 D-006 校准任务打通：`--json` 批量重放 sillyhub 历史会话即真实图谱交叉表。维持命令 advisory 只读定位，不设门禁。

## D-core-engine-010@v1 门禁阈值支持 local.yaml quick-gate 段覆写，缺省=校准默认值
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-009@v1
锚点：未记录
最近确认：e84bc89
理由：用户 2026-09-14（execute Step2 期追加）：THRESHOLDS 四键（l1_span/l1_files/l2_span/l2_files_degraded）经 local.yaml quick-gate 段覆写，未配置时用代码内默认值（即 task-05 校准定稿值）。与 D-007 否决的「配置化 gate 引擎」边界不同——不引入规则表达式/检查项配置面，仅四个数值键；默认值仍集中 quick-gate-profile.js 单点，config-schema.js 按「local.yaml 键单一数据源」惯例登记四 optional 键。

## D-core-engine-011@v1 范围=7 份 scan 文档刷新闭环，不碰模块卡/map 结构/knowledge（复潮边界记录）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-001@v1
锚点：未记录
最近确认：318e80c
理由：只做 scan 7 文档（docs/<project>/scan/*.md）。模块卡归 archive（sync-module-docs）、_module-map 结构归 `modules rebuild --force`（merge 语义，手动字段全保留）、knowledge 是人工追加域——refresh 越界会变成第三个写入方，重新打开 D-7 推迟方案 C 的双轨问题。知识库 decisions/core-engine.md D-001@v1（ir-stage-p3d）原句「增量 scan 引擎不做（scan facts 全量幂等，增量属 scan 域）」是范围切割非方向否决——本变更即 scan 域立项，复潮条件满足。

## D-cli-entry-008@v1 入口形态=`sillyspec scan refresh` 子命令（CLI 算差异+门控+出工单，agent 手术编辑，--done 盖章）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-002@v1
锚点：未记录
最近确认：318e80c
理由：独立子命令 `sillyspec scan refresh`（与 `scan diff` 同族旁路，不动 scan 主流程 11 步注册表）。两拍交互：①refresh（只读）= 算受影响文档集 + 门控 + 渲染手术工单（每文档：过时引用清单 + 相关 diff hunks + commit messages + 编辑纪律）；agent 按工单定点编辑文档正文。②`scan refresh --done` = stamp bump 盖章（只推进本次核对过的文档的 source_commit/updated_at，generator 标 scan-refresh）+ 跑 postcheck + 记录刷新审计。依据：D-7 落地记录明确刷新形态为「agent 按清单定点补」；仓库哲学 CLI 预咀嚼事实、agent 从发现降级为解读；scan diff 已是该模式的只读半边。用户在 2026-09-14 对话轮对「落地形态」建议回复「干」= 预授权。

## D-core-engine-012@v2 基线语义=per-doc bump + 消费方三方对齐（scan-diff 取最旧 / scan-staleness 取最旧 / worktree-guard 经 D-007 握手）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-003@v2
锚点：未记录
最近确认：318e80c
理由：per-doc bump 不变（只推进本次核对过的文档）。v1 漏盘了第三个消费方 scan-staleness（src/scan-staleness.js:49-57「任一文档代表整批」break 首个命中——readdirSync 顺序决定读到新/旧基线，per-doc bump 后 advisory 会随机失真）；且 v1 对 worktree-guard 的论证有误：guard 写入用 40 位全哈希（src/run/stage.js:291 rev-parse HEAD）而 frontmatter 盖章 7 位短哈希（src/scan-postcheck.js:528 --short），worktree-guard.js:214 精确比对**恒不等**——「异基线触发保护、同基线放行」的前提不成立，实际是 guard 存在即恒拦。修正：①scan-diff readSourceCommit 聚合=最旧提交时间（v1 原案）；②scan-staleness 同口径改「收集全部 source_commit、按最旧（落后最多）计」——最坏情况口径，宁可多提醒不漏报；③worktree-guard 交互由 D-007@v1 握手机制解决，7/40 位错配作为存量 bug 在本变更顺带修复（归一化比对）。
supersedes：D-003@v1

## D-core-engine-013@v1 refresh 编辑拍 × scan 覆盖保护=guard 握手（mode+refreshDocs 白名单前置分支，顺带修 7/40 位错配）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-007@v1
锚点：未记录
最近确认：318e80c
理由：握手机制三件：①refresh ①拍**原子写** scan-guard.json 为刷新会话态：{ name_zh: '增量刷新守卫', mode: 'scan-refresh', refreshDocs: ['docs/<p>/scan/<doc>.md', ...]（相对 specRoot 的 POSIX 路径）, sourceCommit: <7 位短 HEAD——与盖章同格式>, startedAt: now, forceRescan: false }；②worktree-guard.js shouldBlockScanDocOverwrite 在 guard 读取后加**前置分支**：guard.mode==='scan-refresh' 且目标文档相对路径 ∈ refreshDocs → 放行；不在白名单的 scan 文档继续走原保护（非本次刷新面不放松）；③顺带修存量 bug：check-1 比对前双方归一为 7 位短哈希（String(x).slice(0,7)），恢复「同基线放行/异基线拦截」的设计本意（现 7 vs 40 恒拦）。不做 draft 暂存区方案（agent 写 .runtime 草稿 + CLI apply——复杂度不成比例且 postcheck 时序别扭）；不滥用 forceRescan=true（会全局解除保护到下次 scan，攻击面过大）。--done 后 guard 不清理（沿用现状「下次 run scan 重写」语义，与 scan 会话同款生命周期）。

## D-core-engine-028@v1 三处 scope 口径显式化（dirtyCheck 空范围回退 / 受影响集全量变更集 / 软门 scope 过滤计数）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-008@v1
锚点：未记录
最近确认：318e80c
理由：①dirtyCheck：scope 非空=限 scope 内未提交改动；scope 空（module-map 缺失/解析为空）=回退全仓源码面（git status --porcelain 排除 .sillyspec/**、node_modules、dist、build、.git——scan 文档自身的预期脏不阻断，源码脏即拒，保守 fail-closed）并附 warning 提示先跑 modules rebuild；②受影响文档集的变更集=**全量变更集（不经 scope 过滤）**——与 scan-diff staleRefs 同语义（staleRefs 注释明示「引用自带范围，范围外命中同样过时」），scope 过滤的是文件级漂移归模块，不是引用过期判定；③软门漂移计数=scope 过滤后的 driftCount（与 scan diff 的 driftCount 同口径，可比可解释）。

## D-core-engine-014@v1 Grill 复核 P2 收口——聚合键改「落后最多」（拓扑）+ --done 内容比对门 + finalize specDir 口径
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-009@v1
锚点：未记录
最近确认：318e80c
理由：①聚合键从「提交时间最旧」改为「落后最多」：对去重基线集逐个 rev-list --count，取计数最大者（拓扑序免疫日期倒挂，且直接就是保守目标本体——落后最多=漂移窗最大）；N≤去重基线数，成本可忽略。②finalizeRefresh 内 specDir = platformOpts?.specRoot || null 再传 runScanPostCheck（对齐 scan-profile.js:356 executeScanFinalize 口径）。③①拍在 guard.refreshDocs 各条目记文档内容 sha256；--done 逐文档比对——内容未变者**默认不 bump**，打印「未编辑即盖章」提示，需显式 --docs 点名或 --force 才推进（工单零改动文档本就不该吃新基线）。附带 P3 措辞修正：①拍写面表述补 _facts.md；FR-5 ④dirty 明确 --force 不可越；staleness 聚合条目从 FR-7 挪入 FR-4；审计平台路径根=resolveRuntimeRoot(platformOpts, specBase)。

## D-core-engine-029@v1 回退门=硬门三条件 + 软门阈值告警（--force 可越软门不可越硬门）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-005@v1
锚点：未记录
最近确认：318e80c
理由：硬门（拒绝执行，--force 也不可越）：①任一 scan 文档无 source_commit（旧版/绿地——无基线可增量）；②基线非 HEAD 祖先（分支切换/rebase——diff 两快照对比呈假象，本仓 brainstorm 注入漂移事实 2026-09-14 实证出现过）；③受影响文档含 scan_depth: quick（浅文档本就该 --deep 升级全量重写）。软门（warning 建议全量，--force 可继续）：漂移合计 > 100 文件或 behindCommits > 200（token 收益消失，一致性风险上升——阈值仿 staleness 50/14 的量级惯例放大）。依据：仓库近案 fail-closed 惯例（ql-20260914-003 双占用硬拦不猜归属）。

## D-core-engine-007@v1 mergeDirtyOverlapThreeWay 写回后补显式 pathspec git add + apply-manifest.json 指纹
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-001@v1
锚点：未记录
最近确认：23dc755
理由：§64 护栏①：mergeDirtyOverlapThreeWay clean 写回（worktree-apply.js:143）后立即 `git add -- <该批文件显式 pathspec>`（对齐 archive git add 下沉先例）；apply 成功尾声落 apply-manifest.json（文件→sha256 指纹，全量 applied 面=patch 面∪merge 面），供 verify/doctor 做 apply 后漂移检测（staged/worktree 与指纹比对，不一致显式警告）。

## D-core-engine-008@v1 方案 A——manifest 落变更目录（verify-facts 先例）+ doctor 既有检查项
状态：implemented
变更：2026-09-14-apply-conflict-hardening
原编号：D-005@v1
锚点：未记录
最近确认：23dc755
理由：用户选 A（2026-09-14 对话轮，确认 manifest 体量后拍板）：apply-manifest.json 落变更目录（verify-facts.json「CLI 全权写审计底稿」同款先例，随归档留存可审计）；漂移检测走 doctor 既有检查项形态（decision-touch-cli-drift D-001/D-002 先例：不加新命令/新步骤/新占位符）。体量依据：每文件≈150B（路径+sha256+JSON 结构），典型 apply 10-40 文件=3-6KB，极端 50 文件<8KB。拒绝 B（.runtime 随清理丢历史，检测时点优势不抵）；拒绝 C（丢 §64 护栏①后半「apply 后丢失/篡改可检测」价值）。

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

## D-core-engine-006@v1 覆盖矩阵判定权归 agent 语义判定 + 槽位 fail-closed，关键词只做提示
状态：implemented
变更：2026-09-14-acceptance-test-matrix
原编号：D-001@v1
锚点：未记录
最近确认：7d448ba
理由：三层分工：机械层只做结构归属（allowed_paths∩测试模式 ∪ review.changedFiles∩test/）与关键词命中提示（从 acceptance 提取标识符 grep 归属测试文件，展示命中词）；判定层归 agent 四枚举（covered/partial/uncovered/non-testable）+ 证据必填（测试名或 file:line）；门禁层 fail-closed 只查「槽位已填 + 证据在场」，不查判定内容（防关键词误报阻断 + 防橡皮图章两头堵）。备选否决：纯机械判定——中文 acceptance 与测试名语义鸿沟大，误报会逼 agent 假对齐；硬性全覆盖——文档/部署类 acceptance 合法无测试，需要 non-testable 逃生门。

## D-core-engine-030@v2 台账格式定案 JSON 数组 + 锁（supersedes D-001@v1 的 JSONL 措辞）
状态：implemented
变更：2026-09-15-tax-governance
原编号：D-001@v2
锚点：未记录
最近确认：793951e
理由：JSON 数组 + withFileLock + writeAtomicSync（friction-tally 锁先例）——改动面最小；坏文件=空数组重启全量历史为容忍立场（台账是行为数据非审计账，friction-tally history 本就 20 条截尾同哲学）。v1 answer 中「单行小 JSON + 容忍残行（同 hits.jsonl 模式）」措辞作废。滚动挂 consume 侧 merge-by-change（v1 未涉，Grill P1-1 补）。
supersedes：D-001@v1
故障面：台账坏文件=全量历史重启（容忍立场）；merge 写失败 fail-soft 丢本条不阻断收尾
退役判据：台账积累 50+ 条后阈值提示从未触发行动，或字段覆盖率三个月 <50%，降级纯记录

## D-core-engine-015@v1 勾选守卫 diff 集对齐 D-004@v1（库内）worktree 分支 diff+porcelain 口径，抽公共 helper
状态：implemented
变更：2026-09-15-worktree-dual-truth-gates
原编号：D-004@v1
锚点：src/run/complete.js:prefetchDiffFileSet
最近确认：42cef77
理由：不降级。根因是 `prefetchDiffFileSet` 的 diffFileSet 只算 `git diff base..head`（worktree 已提交），而草稿归属（generateTaskReviewDrafts）并入了 porcelain 未提交 + merge-base committed 补齐——子代理默认不 commit 时 diffFileSet 恒空/缺文件，勾选守卫全部跳过。修法：把「worktree 改动文件集（porcelain ∪ committed merge-base 补齐）」抽成公共 helper，complete.js 勾选守卫与 task-review.js 草稿归因共用（两处既有「口径须同步改」注记正好收口）。同文件多 task 归属：`attributeSuspectTasks` 首中即止改全量多归属（map 值 string[]），③类报告渲染完整作者列表。
故障面：helper 对 meta 缺失/in-place 返回 [] → 守卫退回 base..head 现状（fail-open 不放大勾选面）；多归属渲染膨胀 → 截断展示
退役判据：review/勾选改为 per-task 锡点锚定（base/head 写进 task 卡）全量落地时

## D-core-engine-031@v1 required-evidence 消费侧双根核验，生成时机不动
状态：implemented
变更：2026-09-15-worktree-dual-truth-gates
原编号：D-005@v1
锚点：src/verify-postcheck.js:runRequiredEvidenceCheckV2
最近确认：42cef77
理由：消费侧。`runRequiredEvidenceCheckV2` 逐文件核验（存在性/mtime）从单根（主仓 cwd）改双根：候选根 = [cwd, worktree 根]（worktree 根经 `specBase/.runtime/worktrees/<change>/meta.json` 解析，与 resolveVerifyChangedFiles 同源）；文件在任一根存在即 filesExist=true，mtime 取所在根 stat。diffHit 不动（resolveVerifyChangedFiles 已 worktree-aware）。生成时机不动——execute 期 Task Review Gate 写入是既有契约（gates.js:1172?）。
故障面：worktree 根解析失败 → 退单根现状（误报回潮但不误放行）；双根同文件内容分叉取 worktree mtime → 主仓后写场景误判 mtimeOk=false → 属实报（主仓后写=apply 后态，不该在 verify 期）
退役判据：verify 核验统一改在 worktree 内执行（单根化）时

## D-core-engine-032@v1 接口矩阵引入第五判定形态 covered-service（service 层承接计入覆盖）
状态：implemented
变更：2026-09-19-api-matrix-service-coverage
原编号：D-001@v1
锚点：未记录
最近确认：7438d34
理由：新增 verdict 枚举 `covered-service`：**计入分子、分母不变**（区别于 non-testable 的分母扣除——那是「不可测」，service 承接是「已测、覆盖层不同」）；证据列必须含**真实测试锚点**（复用 probe7-anchor-check 的测试文件口径：`.test.` / `test/` 路径 / file:line 形态），缺锚点即 error（与 non-testable 必须有一句理由同构——防滥用是 D-004@v1(api-coverage-smoke)「防挑好测的测」立意的延续，虚标 covered 反而是当前最大的诚实性漏洞）；不触发 PASS 封顶降级（区别于 partial——service 承接是已完成态不是移交待办），但 advisory 单独计数「N 端点由 service 层测试承接（非端点级）」保持评审可见。
故障面：全部端点都标 covered-service、零端点级验证的系统性逃避——advisory 计数保持可见但不阻断（先观察滥用面再考虑上限；写端点的回执/集成门禁是独立门照常拦截）。
退役判据：若接口矩阵迁结构化产物（design-frontmatter/api.yaml），覆盖形态语义随预填源切换重审；advisory 实证滥用面可忽略时移除计数注记。

## D-core-engine-033@v1 MATRIX_VERDICT_WHITELIST 两矩阵共用——covered-service 联动接受而非拆分
状态：implemented
变更：2026-09-19-api-matrix-service-coverage
原编号：D-002@v1
锚点：未记录
最近确认：7438d34
理由：接受联动不拆白名单。依据：两矩阵判定词汇本就「骨架口径注记字面同源」；验收矩阵语义上「验收项由非端点层测试承接」本就是正当形态（单测承接验收项是常态），联动是语义修正而非风险扩散。执行时必须核实探针 7 门（:872 附近）对 covered-service 的记账路径——不得落进 unfilled 分支误报。
故障面：探针 7 记账分支若显式枚举 verdict 值（而非白名单判非）会把 covered-service 误判 unfilled——需测试覆盖「验收矩阵含 covered-service 行」用例。
退役判据：若两矩阵判定词汇语义分化（各自需要不同枚举集），拆白名单为两份。

## D-core-engine-034@v1 方案选择——A（新枚举 covered-service）胜出
状态：implemented
变更：2026-09-19-api-matrix-service-coverage
原编号：D-003@v1
锚点：未记录
最近确认：7438d34
理由：选 A。**用户未应答（自主模式推进，非用户确认——可否决：--reopen 重选）**，依据：用户原始反馈方向（诚实标注 service 承接、不再被迫虚标 covered）与 A 完全对齐；B 的最小改动恰好牺牲本变更的目的本身（端点级/间接区分度、承接占比可审计、防滥用——原虚标问题被合法化）；C 把 partial 语义重载为「间接覆盖可放行」，与移交联动/PASS 封顶分支纠缠最深、回归面最大。
故障面：自主选案未经用户实时确认——用户回看时若否决 A，需 --reopen 从 step 4 重做并 supersedes 本条。
退役判据：用户回看确认方案 A（step 5 设计确认轮已实质覆盖——设计为 A 的直接展开且获用户实答「确认设计，继续」）。

## D-core-engine-017@v1 完成门「声明追赶重定价」——无摩擦可降、摩擦地板不退（「只升不降」契约修订）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-003@v1
锚点：未记录
最近确认：7438d34
理由：escalateCeremonyTierAtGate 在档位文件在场时先用当前 design/plan 重跑 computeInitialCeremonyTierDoc，再跑摩擦升档。**transitions 为空且 ledger 摩擦未超阈：开跑价整档换成重算结果，可升可降**，reasons 留「声明追赶重定价」；**已有摩擦迁移：地板不退**，重算只更新 blast/span 分量，最终档=max(重算档, 摩擦地板)。懒 agent 靠删关键词把真 S3 写成 S0 仍由收口双跑按实际 diff 硬拦（verify-postcheck 事实面 detectChangeRisk 无声明通道）。
故障面：重定价抖动（design 反复改声明 → 档位反复横跳）——每次迁移留 transitions 审计痕，评审可见；摩擦地板保证已付仪式价不白付。
退役判据：若声明通道前移到定价时刻强制存在（如 brainstorm 门要求 frontmatter 先行），追赶重定价需求自然消失。

## D-core-engine-035@v1 双跑高报 severity warn——只记账不阻断
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-005@v1
锚点：未记录
最近确认：7438d34
理由：增加高报态：事实档低于声明档 → severity 'warn'，写入 reasons/notes，verify 不回滚、archive 不阻断、不记 gate_rollback 摩擦；低报维持 error 硬拦。消费面（runCeremonyDualRunCheck 返回结构与 complete-handlers 接线）同步 'warn' 非阻断语义。
故障面：高报免费化被滥用来「买保险」——高报自身代价是更重仪式（S3 两轮评审），自罚机制天然存在，无外部性。
退役判据：无（单向低报硬拦是不可让步的诚实性门）。

## D-core-engine-016@v2 重定范围——四件事编队（supersedes D-001@v1 五刀编队）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-001@v2
锚点：未记录
最近确认：7438d34
理由：范围收成四件事（用户裁定原文「范围收成四件事：路径声明的 blast、追赶重定价、span 标题、高报记账」）：①blast 轴项目化（D-008）②追赶重定价（D-003 保留）③span 标题（D-004 保留）④高报记账（D-005 保留）。刀 1/5 作废（D-002/D-006 superseded）；变更名保留不改（内容重定，目录 churn 无收益）。
故障面：范围仍跨三模块+scan 文档——rebuild 保留手工字段（D-008）与九消费点切换是两大执行风险，分别以回归测试与逐点处置表对冲。
退役判据：若路径声明面实证维护成本过高（声明漂移没人管），重审是否引入 scan 自动推导建议（仍需人工确认落 map）。

## D-core-engine-036@v2 在途 api-matrix 变更不动档位文件（supersedes D-007@v1，entryPoint 论断随词表退役作废）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-007@v2
锚点：未记录
最近确认：7438d34
理由：只保留：在途 api-matrix-service-coverage 继续按已锁定的 S3 跑完（已付仪式不追溯，排期解耦）。entryPoint「词汇碰撞非边界 bug」论断随散文匹配退役失去对象（D-008）——新架构下该词不再被任何路径匹配。
故障面：无（零动作决策）。
退役判据：无。

## D-core-engine-037@v1 仪式档与证据门分离——证据只认显式标记，不从仪式档推断
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-009@v1
锚点：未记录
最近确认：7438d34
理由：blast 声明两项独立属性：`tier`（仪式档）与 `evidence: true`（需要真实集成证据）。**证据门只认显式标了 evidence 的路径，不从 tier S3 推断**；evidence 命中**不被 risk_level 显式声明豁免**（豁免=改 map，git 可见——今日显式短路「声明 doc-only 连证据门都免」的懒 agent 洞顺手收掉）；risk_level 仍可经 D-003 追赶压低仪式档。requiredVerification 生成源从 level 词汇推断改为 evidence 位直出。
故障面：evidence 位滥用（全仓标 true）→ 证据门大面积误拦——自举声明表只挂真运行时域（D-010），map 评审可见。
退役判据：无（分离是不可让步的语义边界）。

## D-core-engine-018@v1 sillyspec 自举声明表口径——S3 钉真运行时域、门禁判定文件 S2、core-engine 不整模块标价
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-010@v1
锚点：未记录
最近确认：7438d34
理由：**S3+evidence 只钉真正的会话/租约/worktree/dispatch 路径**（runtime 会话域文件、worktree 模块、dispatch 域）；**门禁判定文件最多 S2**（stage-contract/verify-postcheck/verify-probes/ceremony-tier/review-tier/change-risk-profile/quick-gate-profile/probe7-anchor-check/run/gates 等）；**core-engine 不整模块标价**（datetime/constants/fs-atomic/taskcard 等零声明）。按此口径 api-matrix 类变更新架构下 = S2（8 文件 span），不是 S3——「改门禁判定白名单」与「改会话租约」不同价。具体路径清单在 design 落全量表。
故障面：声明表与模块演化脱节（新文件落错价）——map 评审流程可见，scan 层不自动改价（宁缺勿错）。
退役判据：无。

## D-core-engine-038@v1 QUICK_RISK_PATH_PATTERNS 同族登记——管道建好后迁，不单独立刀
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-011@v1
锚点：未记录
最近确认：7438d34
理由：本变更只在 design 登记同族关系与迁移方向（blast 声明管道落地后，该表迁为项目可配置——本仓自举声明可吸收或保留为缺省种子待定），**不扩刀不单独立刀**。
故障面：遗忘——design 与归档蒸馏双登记（archive 时 decisions 提炼进知识库）。
退役判据：迁移变更落地时本条 superseded。

## D-core-engine-019@v1 方案选择——A（评审材料包契约）胜出；1/2 合并为同一契约矛盾
状态：implemented
变更：2026-09-19-review-material-pack
原编号：D-001@v1
锚点：未记录
最近确认：7438d34
理由：选 A。**核心判断（用户）：原 1/2 不是两个功能，是同一处契约矛盾**——复审增量机制 2026-09-16 已进引擎（stage-review.js:513 renderPriorRoundFindingsMd 注入 {PRIOR_REVIEW_FACTS}，明文「以增量为主，不重演全量审查」；S3 菜单第二轮只盯首轮未决项），QA2 仍烧 135 万是因为同 prompt 里有更高优先级的反指令：Grill 输入材料段写死「必须读取完整 design.md」（brainstorm.js:417）与「素材宁可多读，不要只读摘要」（:424）；94 分钟事故后加的时间盒只限发散、没缩短必读清单——**子代理服从必读清单，不服从回灌块**。B（仅删清单无注入）被否：材料面失控、子代理自行检索重新发明热点；C（含填卡/轮次/计量）被否：范围炸且自吃狗粮。
故障面：材料包太薄→评审质量降为确认偏差放大器（对策见 D-003 基准面语义）。
退役判据：若材料包实测导致评审漏检率上升（P0/P1 逃逸到后续阶段），重审包的下限构成。

## D-core-engine-020@v1 验收标准——可证伪的清单覆盖，不是 token 节省比例
状态：implemented
变更：2026-09-19-review-material-pack
原编号：D-003@v1
锚点：未记录
最近确认：7438d34
理由：不能——那个数是希望，写进 design 会变成无法证伪的成功标准。验收两条：①**清单上的每一条都能只靠材料包回答**；②**复审 prompt 里不再出现「读完整 design / 宁可多读」**（机械可查——补一条回归钉：grep 阶段 prompt 模板断言无此类指令字样）。
故障面：验收②的机械钉可能误伤合法表述（如「可按需定向查证」与「宁可多读」边界）——钉只匹配「必须读取完整/素材宁可多读」两个原语，正则收窄。
退役判据：无。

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

## D-core-engine-039@v1 执行期裁决——连带测试翻新面扩展两文件（Grill 枚举遗漏）+ design 阈值措辞修正
状态：implemented
变更：2026-09-19-span-risk-pattern-migration
原编号：D-005@v1
锚点：未记录
最近确认：c796534
理由：扩翻新面：两测试文件补翻新（夹具 map 补 span_risk 段走真实装载路径——比注入更端到端），design 文件清单/任务卡 allowed_paths/tasks.md 同步扩面；阈值措辞全文修正为「阈值 8/3/2 三常量」（约束实质=三常量零改动，已满足且继续满足）。非破坏性：可逆、局部、不改 D-001~D-004 语义、不越变更边界（两文件属本变更行为契约的直接连带测试，FR-03 同类翻新义务）。
故障面：夹具补段后夹具 map 与真实 map 演进脱节（token 变更夹具不跟）——夹具只钉本变更语义所需最小 token 集（auth 族），真实口径以仓 map 为准。
退役判据：无（连带翻新属一次性收口）。

## D-cli-entry-010@v1 收口范围=方案B（读面闭环+遍历召回接线）
状态：implemented
变更：2026-10-08-knowledge-graph
原编号：D-001@v1
锚点：未记录
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69
理由：用户选方案B：读面闭环（本体表 + knowledge-graph.js 派生图 + knowledge graph 子命令 + doctor 图完整性检查）+ matchKnowledgeHybrid 新增 scope 遍历召回层与防复潮保底；平台侧 graph-search 端点与 stats 图维度指标不在本变更范围

## D-core-engine-040@v1 本体三档强度与逐边传递规则，遍历召回只走强边
状态：implemented
变更：2026-10-08-knowledge-graph
原编号：D-002@v1
锚点：未记录
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69
理由：三档分强/中/弱：强边（anchors/supersedes/from-change/belongs-module/module-dep/module-files/deliverables/change-modules/test-binding/describes/changelog-of/changelog-entry）可进 impact 闭包与召回传播；中边（doc-refs/scan-refs，随代码漂移的正文引用）仅查询展示；弱边（route/entry-link 预留）仅展示与自检。可传递边仅 supersedes（版本链）与 module-dep（依赖闭包）
故障面：强弱分档错误导致召回漏（错标弱）或洪水（错标强）；分档表为 design.md 本体节定稿契约
退役判据：实测遍历召回命中率持续低于本地词片回退层时重审分档

## D-core-engine-041@v1 与 project-map 墓碑切割——无导航文档/无刷新机制/内存派生
状态：implemented
变更：2026-10-08-knowledge-graph
原编号：D-003@v1
锚点：未记录
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69
理由：不新增任何人读导航文档；不新增任何刷新/缓存机制；图=buildKnowledgeGraph() 解析时内存派生随建随用；md/yaml 真相源一字不动。产出只有机器查询面与自检面

## D-core-engine-042@v1 查询入口键=机器算，agent 不以自由文本为图查询键
状态：implemented
变更：2026-10-08-knowledge-graph
原编号：D-004@v1
锚点：未记录
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69
理由：入口三键全部机器算：①变更执行期 scope 文件集（resolveVerifyChangedFiles 既有函数，CLI 算事实）；②需求期承接引用（brainstorm Step8 注入清单）∪ 声明模块域反查（belongs-module）∪ 词面三层兜底（既有）；③手动 CLI 锚点（文件/模块/变更名）。词面是弱入口（既有三层在管），结构键（diff/承接/模块域）是强入口（本变更新增）
故障面：scope 集计算失败/为空时整层静默跳过（降级即现状），不抛错阻断调用方
退役判据：若实测 scope 遍历召回命中与词面三层高度重合（增量趋零），重审第四层存续

## D-core-engine-043@v1 deliverables 双源=design.md 交付表 ∪ change-patch.json files
状态：implemented
变更：2026-10-08-knowledge-graph
原编号：D-005@v1
锚点：src/fr-index.js:frCoverageFiles
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69
理由：双源并集（fr-index frCoverageFiles 同款）：厚道主源 design.md 交付清单表（剥反引号/NEW: 前缀），thin 主源 change-patch.json 的 files；统一剔 .sillyspec/ 前缀、POSIX 归一。change-modules 边由 deliverables ∩ 模块 paths 前缀匹配派生（最长前缀优先）

## D-unmapped-139@v1 变更期 trace 载体 = changes/<名>/test-trace.json
状态：implemented
变更：2026-09-24-fr-test-bindings
原编号：D-001@v1
锚点：未记录
最近确认：6ac260bd
理由：

## D-unmapped-140@v1 两处真源 + 单点解析模块（src/test-bindings.js）
状态：implemented
变更：2026-09-24-fr-test-bindings
原编号：D-002@v1
锚点：未记录
最近确认：6ac260bd
理由：

## D-unmapped-141@v1 晋升时机 = verify --done 矩阵门通过时
状态：implemented
变更：2026-09-24-fr-test-bindings
原编号：D-003@v1
锚点：未记录
最近确认：6ac260bd
理由：

## D-unmapped-142@v1 quick 行落 candidate（诚实优先）
状态：implemented
变更：2026-09-24-fr-test-bindings
原编号：D-004@v1
锚点：未记录
最近确认：6ac260bd
理由：

## D-unmapped-143@v1 orphan 行身份 = acc-<index>-<textHash8>
状态：implemented
变更：2026-09-24-fr-test-bindings
原编号：D-005@v1
锚点：未记录
最近确认：6ac260bd
理由：

## D-unmapped-144@v1 锚点集=task 卡 requirement_ids 并集；差集保守向
状态：implemented
变更：2026-09-24-fr-test-readside
原编号：D-001@v1
锚点：未记录
最近确认：82002514
理由：

## D-unmapped-145@v1 现选测逐字保留，残差只在结果层加法
状态：implemented
变更：2026-09-24-fr-test-readside
原编号：D-002@v1
锚点：未记录
最近确认：82002514
理由：

## D-unmapped-146@v1 runner 复用 buildDepsBatches 推断面
状态：implemented
变更：2026-09-24-fr-test-readside
原编号：D-003@v1
锚点：未记录
最近确认：82002514
理由：

## D-unmapped-147@v1 悬空硬错=门入口 fail-fast
状态：implemented
变更：2026-09-24-fr-test-readside
原编号：D-004@v1
锚点：未记录
最近确认：82002514
理由：

## D-unmapped-148@v1 披露真源=JSON sidecar
状态：implemented
变更：2026-09-24-fr-test-readside
原编号：D-005@v1
锚点：未记录
最近确认：82002514
理由：

## D-unmapped-149@v1 trace 非空变更账本停复用（fail-closed）
状态：implemented
变更：2026-09-24-fr-test-readside
原编号：D-006@v1
锚点：未记录
最近确认：82002514
理由：

## D-unmapped-186@v1 范围裁定——只管 thin 道入口，run 族入口不动
状态：implemented
变更：2026-09-28-unclear-req-to-brainstorm
原编号：D-002@v1
锚点：src/db.js:266
最近确认：cb6fc0a0
理由：不需要。run 族（完整流程）本来就从 brainstorm 阶段起步（.sillyspec 状态机 stage 序列 brainstorm→…→archive，src/db.js:266 current_stage 默认 'brainstorm'），不存在「跳过头脑风暴」问题；失效面只在 thin 道 flow start 直通

## D-unmapped-197@v1 否决入库侧路由词表派生——同窗词片按序截断=抽签
状态：rejected
变更：2026-09-29-decision-route-vocab
原编号：D-001@v1
锚点：未记录
文件：.sillyspec/changes/2026-09-29-decision-route-vocab/decisions.md, .sillyspec/changes/2026-09-29-decision-route-vocab/design.md, .sillyspec/changes/2026-09-29-decision-route-vocab/flow-state.yaml, .sillyspec/changes/2026-09-29-decision-route-vocab/proposal.md, .sillyspec/changes/2026-09-29-decision-route-vocab/requirements.md, .sillyspec/changes/2026-09-29-decision-route-vocab/tasks.md, src/decision-distill.js, src/flow.js, src/knowledge-match.js, src/knowledge-vector.js, src/run/complete.js, src/run/prompt.js, src/stages/knowledge.js, test/decision-route-vocab.test.mjs, test/decision-supersede.test.mjs, test/decisions-lifecycle.test.mjs, test/knowledge-vector-recall.test.mjs
最近确认：b8a7ccc9f572b09dbe993ae9c84a9841391181bf
理由：实测否决：unmapped.md n∈[2,3] 窗词片千级（同日三口径复测 844~1176 随并行漂移），目标词（谓词 n=2）深藏数百名——任何 cap 都是抽签而非选择；入库时挑选词表与「枚举定义开放世界」同构（挑选权无处安放）。改查询侧：只测查询自身几十个词片，无挑选无 cap。
否决理由：同窗词片按序截断=抽签，选择面无信号；且 INDEX 行膨胀不可读。
复潮条件：出现可靠的封闭面词显著性判据（非出现频次）或蒸馏 agent 主动写 tag 的机制落地。

## D-unmapped-315@v1 跨仓 diff 正文收口冻结内嵌 change-patch.json（scopeAudit.repos[].patch）
状态：implemented
变更：2026-10-10-cross-repo-patch-freeze
原编号：D-001@v1
锚点：src/scope-audit.js:reconcileCrossRepoPlan
最近确认：becd7a9c24abb735c295a05c467176ddea5241de
理由：收口时点（execute --done 与 flow done 两通道）按 repos[].anchor 窗口对每个已注册跨仓采集 diff 正文，内嵌 change-patch.json `scopeAudit.repos[].patch` + `patchSha256`（\n 归一 sha256）；不落独立文件族（方案 A，破单套两件纪律、读侧动面最大，记非目标）、不混单 change.patch（方案 C，git apply 必失效，否决）。
故障面：大 patch 使 JSON 体积膨胀（R-01，binary 折叠+文件面过滤缓解，v1 接受）；B/C 档字面 ref 窗口漂移（R-02，采集与窗口判定同步段完成，anchor.label 诚实标注）
退役判据：平台出现按仓 diff 独立展示/apply 需求时，升级方案 A 独立文件族（接口不锁死）

## D-unmapped-317@v1 patch 采集窗口与行数窗口同根同窗；顶级主仓投影面不动
状态：implemented
变更：2026-10-10-cross-repo-patch-freeze
原编号：D-003@v1
锚点：src/scope-audit.js:computeFullFlowAudit
最近确认：becd7a9c24abb735c295a05c467176ddea5241de
理由：patch 窗口 = 行数采集窗口（A/B' 档锚 hash 为 baseRef；B 档 HEAD~1 窗口用字面 HEAD~1、C 档未提交窗口用字面 HEAD，工作树口径含 untracked 自拼 hunk——buildFrozenPatch 既有形态），「与行数同根同锚」契约延续到正文粒度；顶级 files[]/totals 保持主仓实改投影（projectTraceFaceRows 不动，既有单测钉住），全景走 scopeAudit.rows（全三态）+ scopeAudit.repos[]（锚点/计数/正文）——展示面由平台读 scopeAudit 承接，「沉淀资产面 vs 对账面」双层架构（2026-10-07-unify-close-trace）不破。
故障面：平台不读 scopeAudit.repos[] 时展示面仍只见主仓——本变更供数完整，展示承接是 SillyHub 侧一次读侧适配（跨仓协作边界，显式声明）
退役判据：顶级面与对账面双层架构被平台统一读法取代时重估

## D-unmapped-374@v1 stage-review 错位目录读侧容错（不搬文件不改 marker 形态）
状态：implemented
变更：2026-10-15-pitfall-batch-clearance
原编号：D-001@v1
锚点：未记录
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7
理由：读侧三级探测容错（规范 → 双前缀 → 裸 runId），写入侧恒规范路径，SKILL.md 口径统一为「目录名 = <stage>- + marker 值原样」
故障面：容错探测每读点三次 existsSync（可忽略）；错位文件永不迁移可能在 stage-reviews/ 长期共存（审计面可见 docHash 刷新留痕）
退役判据：存量错位目录自然消亡且 skill 文档新口径运行一个季度无新错位报告时可收敛为单形态探测

## D-unmapped-375@v1 错位目录归一否决「marker 值改为完整目录名」
状态：rejected
变更：2026-10-15-pitfall-batch-clearance
原编号：D-002@v1
锚点：未记录
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7
理由：否决，选读侧容错
否决理由：改 marker 写入形态破坏全部存量 marker 读取兼容（getLatestStageReviewRunId 校验 review- 前缀、prompt {STAGE_REVIEW_RUN_ID} 注入、fallback 扫描三处按裸 runId 契约），迁移成本与风险远高于读侧 existsSync 容错
复潮条件：出现 marker 值与目录名形态再次分叉的系统性新需求（如 per-change 多 review 并存需目录名携带更多语义）时重议

## D-unmapped-376@v1 archive 完成度缺口走「批量完成自动补草稿」而非「复合真相源」
状态：implemented
变更：2026-10-15-pitfall-batch-clearance
原编号：D-003@v1
锚点：未记录
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7
理由：detectExecuteBatchFinish 复核循环前调既有 generateTaskReviewDrafts 幂等补缺失草稿（挂在 runId marker 读取前，run 缺失一并建立）；archive 真相源语义不变
故障面：cannot_verify 草稿计数为 completed（summarize 单列 cannotVerifyCount 可见）——草稿≠真验过，verify 兑证/人工复核仍是升级通道
退役判据：archive 完成度判定改为 tasks.md+acceptance 复合真相源时本钩子可退化为 advisory

## D-unmapped-377@v1 archive 复合真相源方案否决
状态：rejected
变更：2026-10-15-pitfall-batch-clearance
原编号：D-004@v1
锚点：未记录
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7
理由：否决，选 D-003 自动补草稿
否决理由：复合真相源改动语义面大（summarize 三消费方连锁）且与 backfill-reviews 手动通道先例冲突；自动补草稿复用既有幂等生成器，改动收敛在批量完成单点
复潮条件：草稿补齐路径在生产再出现「草稿冒充完成」误判（cannot_verify 被当 pass 消费）时重议复合真相源

## D-unmapped-378@v1 对账 EOL-only 过滤用配对探测（正向信号才剔）
状态：implemented
变更：2026-10-15-pitfall-batch-clearance
原编号：D-005@v1
锚点：未记录
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7
理由：每个 plain diff 源配一次同范围 --ignore-cr-at-eol --numstat 对照，差集=纯行尾差异才剔（absence-based 不可用）；未跟踪豁免；探测失败 fail-open
故障面：post-apply 全量并入 main 后 B1 基点=分支 tip，已提交行尾重写不进 plain diff 不过滤（保守保留，软 note 无）——仅工作树与 form A 已提交段两探测面覆盖
退役判据：仓统一定 .gitattributes 行尾策略后 gen 类脚本不再产纯行尾 diff 时可退役

## D-unmapped-379@v1 代勾证据源收敛为 subject token × allowed_paths 交叠
状态：implemented
变更：2026-10-15-pitfall-batch-clearance
原编号：D-006@v1
锚点：未记录
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7
理由：提交 subject 行（%s）的 task-NN token 为证据，卡面 allowed_paths 在场时要求提及该 task 的提交触及面与声明面交叠（parseAllowedPaths+pathMatches 与草稿归属同口径）；无卡面退化仅 subject；shouldAutoCheckTask 草稿守卫 ctx 缺席同样保守不勾
故障面：漏勾方向保守（卡面 allowed_paths 声明面与实际改动不符时退化人工勾选）；execute-batch 两用例的「ctx 缺省草稿照勾」向后兼容钉随本决策更新为保守不勾
退役判据：task 完成事实锚出现更权威信号（如 review verdict 全链在场）时可退化为纯 review 锚

## D-core-engine-044@v1 2026-11-04-fence-aware-task-rows——新增 src/md-fence.js 共享 util：`fenceScan(md)` 逐行扫描 ```/~~~ 围栏开合，返回每行 in-fence 标记数组与
状态：implemented
变更：2026-11-04-fence-aware-task-rows
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-04-fence-aware-task-rows/design.md
文件：src/md-fence.js, src/task-tick.js, test/md-fence-task-rows.test.mjs
最近确认：f86ad32ff24f9a928673e58da5662b04ad77eb0d
理由：新增 src/md-fence.js 共享 util：`fenceScan(md)` 逐行扫描 ```/~~~ 围栏开合，返回每行 in-fence 标记数组与未闭合标志/起始行号。task-tick.js 的 collectRows 按标记过滤行；翻格替换由「全文正则 m 标记一把替换」改为「围栏感知定位目标行 → 仅该行替换 checkbox 态字符」——字节级保留靠按 \n split 重 join（\r 留在行内不丢，CRLF 透明）。围栏语法取 CommonMark 实用子集：开栏=行首 ≤3 空格缩进的 ``` 或 ~~~（可带信息串），闭栏=同字符、长度不小于开栏、行内仅空白的栏线。依据：superpowers #2436（task-brief 未闭合围栏把 177 行任务吞成 1159 行五任务简报）；本仓 grep 证实 task 行正则消费方 12+ 处，本变更只接 task-tick（tick/进度回显真源），其余消费方按需收编。

## D-core-engine-045@v1 2026-11-04-doctor-injection-budget——src/doctor-diagnostics.js 新增 detectInjectionBudget(cwd) 探测器（detectDocBloat 同款形态：
状态：implemented
变更：2026-11-04-doctor-injection-budget
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-04-doctor-injection-budget/design.md
文件：src/doctor-diagnostics.js, test/doctor-injection-budget.test.mjs
最近确认：cdcce4ca0a02678854dced87f7bb66f7335250a4
理由：src/doctor-diagnostics.js 新增 detectInjectionBudget(cwd) 探测器（detectDocBloat 同款形态：软限→WARNING 不 FAIL、fail-soft 跳过），挂入 runDoctorDiagnostics 的 dimensions 数组，renderDoctorSummary/formatDoctorJson 走既有通用渲染零改动。扫描面：仓根 AGENTS.md/CLAUDE.md/SKILL.md、templates/agents-instruction.md（模板源，sillyspec 本仓开发面）、.claude/skills/*/SKILL.md 逐文件 statSync 字节量，预算 20000 字节——对齐 Claude Code 系 harness 压缩截断线（superpowers #2481：截断后超线内容对 agent 不可见，SDD 技能丢五轮修复上限跑 18 轮）。选 WARN 制而非测试硬门：① silyspec-execute SKILL.md 实况 18.9KB 已贴线，硬门上线即红且阈值无事故校准依据；② 阈值待首次真实截断事故校准后再考虑升格（doctor WARN 即校准数据源）。

## D-core-engine-046@v1 2026-11-05-knowledge-search-observability——三子代理交叉分析（2026-11-05）定档的第一批改进：观测补盲（channel 记录、零命中落盘、search 面遥测、测试污染隔离）+ 两处廉价质量收口（
状态：implemented
变更：2026-11-05-knowledge-search-observability
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-05-knowledge-search-observability/design.md
文件：src/flow.js, src/knowledge-match.js, src/knowledge-vector.js, src/stages/execute.js, src/stages/knowledge.js, test/knowledge-gate-denoise.test.mjs, test/knowledge-inject-ranking.test.mjs, test/knowledge-vector-observability.test.mjs, test/thin-inject-telemetry.test.mjs
最近确认：eb1e8fde9b9d946ed93dd0a0dda3ac1273c937c6
理由：三子代理交叉分析（2026-11-05）定档的第一批改进：观测补盲（channel 记录、零命中落盘、search 面遥测、测试污染隔离）+ 两处廉价质量收口（向量去重、真实分透出）+ 一处预算修正（超时 env 化）。全部落在 CLI 消费端（sillyspec 仓）——遵循「平台只做语义召回，策略面本地解析」架构原则（噪音地板留第二批、英文词表与换模型按触发条件缓办，见变更 proposal）。遥测复用 knowledge-hits.js 底座（appendKnowledgeHit 透传任意字段、平台直报 best-effort 现成），零新存储面：channel/zeroHit 是 inject 记录新字段、search 是新 type，stats 按 type 严格过滤故零回归。 去重与分数透出都在 buildResultFromPlatform 单点实现（跨文件重复根因=平台 parse_decision_entries 无跨文件去重，CLI 端修是唯一不碰平台契约的位置；平台侧语料重复本身是 epoch 迁移遗留，治理另案）。

## D-core-engine-047@v1 2026-11-07-knowledge-accept-channel——proposed/ 待审区只进不出（CLI 侧核查实证：classify 只吃 uncategorized.md，proposed 零消费方，SKILL.md「
状态：implemented
变更：2026-11-07-knowledge-accept-channel
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-07-knowledge-accept-channel/design.md
文件：src/knowledge-classify.js, src/knowledge-digest.js, src/stages/knowledge.js, test/knowledge-accept-channel.test.mjs
最近确认：26e955214b2179a03f78992127ef72a125a97d31
理由：proposed/ 待审区只进不出（CLI 侧核查实证：classify 只吃 uncategorized.md，proposed 零消费方，SKILL.md「仅用户明确要求才合并」指向不存在的命令）。方案：在 src/knowledge-classify.js 新增导出 `acceptProposedEntry` + CLI 入口 `cmdKnowledgeAccept`（stages/knowledge.js 二级路由挂 `accept` case）——读 proposed/<slug>.md 解析 frontmatter（category）/ `#` 标题 / 正文（剥 cmdPropose 生成的尾注分隔行），迁移原语全部复用 classify 既有私有件（normalizeTargetFile/categoryForTarget/resolveKeywords/detectEol/insertRouteLine + 同款追加块与 duplicate 判定，src/knowledge-classify.js:335），落盘顺序沿用「先追加后删除」（条目不丢可手工 revert），源清理=删除整个 proposed 文件（区别于 classify 删 uncategorized 段）。选复用而非改 classifyUncategorizedEntry 签名：该函数强耦合 uncategorized 寻址/删段（三通道寻址 qlId），扩参会牵动既有契约；平行函数共享私有件零回归。

## D-core-engine-048@v1 2026-11-07-knowledge-k-shape-minimal——K 形态契约的完整字段化（独立发号/解析器/退役判据机器化）是更大设计，本变更只落三件最小事：①目标集扩展——knowledge-classify.js 的 C
状态：implemented
变更：2026-11-07-knowledge-k-shape-minimal
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-07-knowledge-k-shape-minimal/design.md
文件：src/knowledge-classify.js, test/knowledge-k-shape-minimal.test.mjs
最近确认：67ac73e82c0edf8c458673836c358f07472426a1
理由：K 形态契约的完整字段化（独立发号/解析器/退役判据机器化）是更大设计，本变更只落三件最小事：①目标集扩展——knowledge-classify.js 的 CATEGORY_SECTIONS 与 ACCEPT_TARGETS 各加两行（sillyspec-gotchas/testing-gotchas），修掉「gotcha 知识被迫落 known-issues」的语义错位（昨日 6 条合入已现此妥协）；②accept 输出结构完整度 advisory——正文段标题机械检测（问题/解法类），缺失列 structuralWarnings 不阻断，作为 K 四段结构的质量信号面（不挡紧急合并，完整契约落地前的过渡形态）；③SKILL.md 补四段模板指引（propose 撰写参照）。选 advisory 而非硬校验：既有合入流（平台 merge/CLI accept 双端）格式已多元，硬门会把历史形态大量打回——advisory 先立信号，完整 K 契约变更再决定是否升硬门。

## D-core-engine-049@v1 2026-11-08-bare-commit-attribution-narrow——单点细分 `src/foreign-declared.js` 的提交归属判定：`buildCommitAttribution` 给每个文件 entry 增加 `
状态：implemented
变更：2026-11-08-bare-commit-attribution-narrow
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-08-bare-commit-attribution-narrow/design.md
文件：src/foreign-declared.js, src/hunk-attribution.js, test/commit-attribution-split.test.mjs, test/hunk-attribution-gate.test.mjs, test/hunk-gate-commit-attribution.test.mjs
最近确认：f7a44cb911a1b61b99d9cd613ead38d7e02946e3
理由：单点细分 `src/foreign-declared.js` 的提交归属判定：`buildCommitAttribution` 给每个文件 entry 增加 `tokened` 标记（任一 touch 该文件的提交 subject 含 `task-\d+` token 或变更名）；`isForeignByCommit` 语义从「unknown 恒 own」细分为「unknown 且无 token 证据且 owners 不含本变更名 → foreign，否则 own」。三消费面（splitOwnVsForeignDiffFiles 的 own/foreign 切分、flow-parity.filterCommittedFace 的冻结面过滤、flow.js attributedChangedFiles 的 FR 域/实测面）全部经由这两个函数单源，单点改全链生效，消费端零改动。 选 token 细分而非 `--fr-scope=declared` flag 或 unknown 全剔的理由：原 fail-closed（2026-10-05 引入「无后缀裸提交触碰恒 own」）的前提是「自己的交付提交可能不带变更名」——thin-tasks-v3（2026-10-07）起交付提交必带 task-NN token（勾选证据协议，收口哨兵逐格核 token），前提已过时；纯裸提交（release 生成器/Merge/归档 chore）恰是坑②实证的污染源形态。unknown 全剔会误剔本变更无 token 提交（协议只要求 token 不强制变更名），token 细分是唯一同时满足「剔污染源/保自己交付/他侧 token 提交不劣化（保守 own）」三约束的最小面。flag 方案默认噪音仍在、需每次显式携带，治标。

## D-core-engine-050@v1 2026-11-09-archive-landing-visibility——生产实证（multi-agent-platform 仓 2026-11-09 三变更）：flow done 归档子步把「未落库 🚨 警告」打在输出中段，最后一
状态：implemented
变更：2026-11-09-archive-landing-visibility
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-09-archive-landing-visibility/design.md
文件：src/doctor-diagnostics.js, src/flow.js, src/run/complete-handlers.js, test/archive-landing-epilogue.test.mjs
最近确认：a2ff988adc92c46be407c9f6d8d4e108b5df424a
理由：生产实证（multi-agent-platform 仓 2026-11-09 三变更）：flow done 归档子步把「未落库 🚨 警告」打在输出中段，最后一行是「✅ flow done 完成」——尾部消费（agent tail / 人扫一眼）得到假成功，归档件滞留共享暂存区（并行 index 手术曾丢提交）。归档提交由 agent 手工执行是既有设计（共享仓竞态 + pre-commit hook 纪律，complete-handlers.js 注释论证），本变更不动它，补两处： - **终态可见性**：flow.js 在终态成功行打印时独立重算落库状态（git ls-tree HEAD + archiveLandedInHeadTree），新增导出纯函数 `renderArchiveLandingEpilogue`（complete-handlers.js，落库→单行确认 / 未落库→🚨 尾块含 resolveArchiveCommitPathspecs 构成的幂等命令）作为输出最后内容；exit code 保持 0。 - **doctor 兜底**：doctor-diagnostics.js 新增只读检查项 `detectArchiveCommitResidue`——暂存区条目（src/dst 任一侧）落在 changes/<名>/ 或 changes/archive/<名>/ 且该名未落 HEAD → WARNING + safe_actions 修复命令；干净 PASSED、非仓 skipped。

## D-core-engine-051@v1 2026-11-11-deps-hub-symbol-narrow——现行 import 依赖回归面（`discoverModuleDependentTests`，src/verify-postcheck.js:1130）按**模
状态：implemented
变更：2026-11-11-deps-hub-symbol-narrow
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-11-deps-hub-symbol-narrow/design.md
文件：src/deps-symbol-narrow.js, src/index.js, src/verify-postcheck.js, test/deps-symbol-narrow.test.mjs
最近确认：5bfa52450e168cf326f7037243bfab23133dfd96
理由：现行 import 依赖回归面（`discoverModuleDependentTests`，src/verify-postcheck.js:1130）按**模块路径子串**匹配：变更枢纽模块任一导出，全部引用该路径的测试入面（「只可能多跑不漏」——2026-09-26-dynamic-test-inference 契约），枢纽模块（依赖方众多的 mcp_tools 类）单符号改动拖全量面。本变更加一层**符号收敛**：从变更 diff 提取「触达导出符号集」，模块路径命中且命名导入不含任何触达符号的依赖测试出面。收敛只在枢纽面激活（模块路径命中数 > 8，常量 `DEPS_SYMBOL_NARROW_HUB_MIN`，无配置键——默认零配置可用纪律）；所有不确定形态 fail-open 保留（多跑侧不变量只在「命名导入且全不触达」这一可判定形态上放开，该放开正是本变更的目的、用户显式决策）。语言面：JS/TS 适配器先行；Python 等其他语言无符号信息 → 整体回落模块路径匹配（不锁死语言，新增语言加提取适配即可）。

## D-core-engine-052@v1 2026-11-12-verify-probes-md-facts-refresh——改 `src/verify-probes.js` 的 `writeVerifyFacts`（verify-probes 命令的 facts 落盘点）：合并 pr
状态：implemented
变更：2026-11-12-verify-probes-md-facts-refresh
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-12-verify-probes-md-facts-refresh/design.md
文件：src/verify-probes.js, test/verify-facts-v2.test.mjs
最近确认：53bcb058b7cb3d575eaba9b1b43db1da376f0124
理由：改 `src/verify-probes.js` 的 `writeVerifyFacts`（verify-probes 命令的 facts 落盘点）：合并 prev 固化段之后、写盘之前，若变更目录存在 `verify-result.md` 则用本文件既有的三个解析器（parseHandoverRows / parseDbScriptDeclarations / countMatrixPartialRows）重解析并覆盖 `handover` / `dbScriptDeclarations` / `matrixPartialRows` 三段。理由：这三个字段是 verify-result.md 的纯派生（md 是真相源），此前唯一产出入口是 gates verify 收尾的 `backfillFactsFromMdAndTests`，导致 gate 拦截提示「重跑 verify-probes 幂等刷新 facts 即可消解」与实际行为不符（重跑只保留旧段不产新段，2026-11-11-workspace-ia-redesign 实证只能靠 `--done` 回填）。

## D-core-engine-053@v1 FR 索引 L3 实验证伪条款裁决——L3 冻结不建，fr 索引降级保留为检索/注入面
状态：implemented
变更：2026-10-15-fr-chain-l3-adjudication
原编号：D-001@v1
锚点：未记录
文件：src/knowledge-stats.js
最近确认：未记录
理由：观察期满足（epoch 2026-09-18 后归档变更 20 个，落在条款 20-30 带内）；证伪三条件全中——①承接引用率趋零（窗口 1/452≈0%，分子 fr-supersede 涉及变更数 1、分母索引来源变更数 452）；②fr-supersede 事件稀少（窗口 2 次、1 变更）；③重复 FR 仍靠人眼发现（fr-duplicate-warning 24 次、0 候选动作）。按条款明文裁决：**冻结 L3——活规格树/承接引用驱动取代链不建**；fr 索引降级保留为检索/注入面（L2 素材：fr-inject 注入、域路由、绑定面照常）。此为条款预设的合法结局而非失败（「已经有索引了」不构成「必须盖房」的义务）。
supersedes：无（L3 从未落地，无可取代物）
复潮条件：若未来出现（a）承接行被高频自然书写（fr-supersede 事件在无外部推动下增长）或（b）活规格树有了具体消费需求（跨变更需求谱系查询成为高频动作），可重启 L3 评估——重启须引用届时遥测证明条件 (a)/(b) 成立。

## D-core-engine-054@v1 2026-10-15-fr-chain-l3-adjudication——按 2026-09-18-fr-index-l1 design 实验裁决条款（护栏①·证伪出口）执行正式裁决。
状态：implemented
变更：2026-10-15-fr-chain-l3-adjudication
原编号：D-000@v1
锚点：.sillyspec/changes/archive/2026-10-15-fr-chain-l3-adjudication/design.md
文件：src/knowledge-stats.js
最近确认：未记录
理由：按 2026-09-18-fr-index-l1 design 实验裁决条款（护栏①·证伪出口）执行正式裁决。观察期：epoch 2026-09-18 后归档变更 20 个（条款 20-30 带内达标）。证伪三条件全中：①承接引用率趋零（窗口 1/452≈0%）；②fr-supersede 事件稀少（窗口 2 次/1 变更）；③重复 FR 仍靠人眼发现（fr-duplicate-warning 24 次零候选动作）。条款明文结局：**冻结 L3（活规格树不建），fr 索引降级保留为检索/注入面**——「此为合法结局而非失败」。落地三件：decisions.md 落 D-001@v1 裁决条目（四类遥测计数+条款依据+复潮条件，随归档蒸馏入 knowledge/decisions/）；knowledge-stats.js FR 实验区两渲染位头行带已裁决注记（FR_L3_ADJUDICATED_NOTE 常量单一源）、裁决候选 Top-10 视图退役为冻结注记（adjudicationCandidates JSON 数据面保留）；fr 检索/注入/绑定面代码零触碰。

## D-core-engine-055@v1 用复潮条件而非新增类型区分「必须召回的能力冻结/否决」与「不需召回的范围取舍」
状态：implemented
变更：2026-11-12-freeze-decision-recall
原编号：D-001@v1
锚点：未记录
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：采用「是否写了复潮条件」：type=scope 且写了复潮条件 → 必须入库；未写复潮条件的 scope 决策 = 纯范围取舍，保持排除。依据：本仓 3 条 scope 决策恰好被该判据分开——friction-signal-hint（纯范围，无复潮条件）、D-001@v1（能力冻结，有复潮条件）、decision-caliber-unify（实为否决，有否决理由+复潮条件）。语义上复潮条件是决策者主动写下的「未来重启条件」，丢弃它等于丢弃召回信号。

## D-core-engine-056@v1 新增 freeze 类型作为能力冻结的显式通道
状态：rejected
变更：2026-11-12-freeze-decision-recall
原编号：D-002@v1
锚点：未记录
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：用哪个判据区分「该召回的能力冻结/否决」与「不该召回的范围取舍」？
否决理由：类型需在决策记录时人工标注，而写决策的 agent 未必知道这是能力冻结；且存量 D-001@v1 已标 scope 不会自动变，第三条实为否决而非冻结需另处理——新类型治不了存量。
复潮条件：复潮条件判据在实跑中误召回率过高（如 agent 无脑给所有 scope 补复潮条件导致噪音回流），且该噪音无法靠 score 过滤收敛时，再考虑引入显式类型分流。

## D-core-engine-057@v1 新增 freeze 类型与复潮条件判据并行
状态：rejected
变更：2026-11-12-freeze-decision-recall
原编号：D-003@v1
锚点：未记录
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：用哪个判据区分「该召回的能力冻结/否决」与「不该召回的范围取舍」？
否决理由：功能最全但改动面最大：类型白名单（decision-values）、写入校验（decisions-io）、提示清单（prompt 模板与 docs/prompt 提取链）、蒸馏、注入共四处以上，且两条判据并存会让「哪条优先」成为新的歧义源。
复潮条件：出现「复潮条件表述模糊但类型明确为冻结」的实例，且该实例因复潮条件缺失而被漏召回时，可把 freeze 类型作为复潮条件的补充通道重启评估。

## D-core-engine-058@v1 复潮条件作为独立入选通道：不论 type，写了复潮条件且 status 未失效即入库
状态：implemented
变更：2026-11-12-freeze-decision-recall
原编号：D-004@v1
锚点：run/prompt.js:1437
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：在 dispositionOf 增加第二判据：entry.revisitWhen && (status 为空或 ∈{confirmed,accepted,implemented}) → 有否决理由走 rejected 通道、否则走 implemented 通道。渲染侧为 implemented 条目补「复潮条件：」行（解析侧 knowledge-match.js:175 已支持该字段）。注入面两处（flow.js:357、run/prompt.js:1437）过滤条件加 || h.revisitWhen。

## D-core-engine-059@v1 scope 专属例外：只在 dispositionOf 为 scope 开特例分支
状态：rejected
变更：2026-11-12-freeze-decision-recall
原编号：D-005@v1
锚点：未记录
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：选哪个实现方案？（判据已定为复潮条件）
否决理由：补丁式改动——把复潮条件当作 scope 的附属特例，而非独立的召回信号；其他类型（如 boundary/definition）带复潮条件时仍被静默丢弃，根因会换壳重演。
复潮条件：实测确认带复潮条件的决策 100% 都发生在 scope 类型上（其他类型从不写复潮条件）时，scope 特例即可等价于通道路由，可简化实现。

## D-core-engine-060@v1 绕开蒸馏：flow start 直扫 archive/*/decisions.md 提取复潮条件条目
状态：rejected
变更：2026-11-12-freeze-decision-recall
原编号：D-006@v1
锚点：未记录
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：选哪个实现方案？（判据已定为复潮条件）
否决理由：每次 flow start O(N) 扫全部归档；绕过既有幂等蒸馏管线形成第二真相源；knowledge search 与图谱仍查不到这些决策，检索面割裂。
复潮条件：蒸馏管线本身被证实不可靠（如入库条目长期与归档漂移且无法收敛）时，直扫归档可作为降级通道重启评估。

## D-core-engine-061@v1 新增 knowledge distill-backfill 子命令：对 archive/* 幂等重跑蒸馏并回填存量
状态：implemented
变更：2026-11-12-freeze-decision-recall
原编号：D-007@v1
锚点：未记录
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：新增 sillyspec knowledge distill-backfill [--dry-run]：遍历 changes/archive/*/ 逐个调 distillIntoKnowledge（幂等键为 号+变更，重跑零漂移），dry-run 先行输出将写入条目清单。改规则只对今后归档生效，不回填则本次事情的 D-001@v1 仍缺席。该机制留存供今后 distill 规则再变时复用。

## D-core-engine-062@v1 只修规则不回头填：未来新决策正常入库，存量 3 条继续缺席
状态：rejected
变更：2026-11-12-freeze-decision-recall
原编号：D-008@v1
锚点：未记录
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：存量 3 条 scope 决策怎么回填？
否决理由：修了管道但漏水的桶还是空的——本次事件的 D-001@v1「冻结 L3」仍不可召回，下次同样的错误建议会再次发生，变更的核心价值不成立。
复潮条件：若确认存量回填的成本高于收益（如归档变更规模达数千、单次全量重跑不可接受），可改为只修规则并逐条按需手工摘录。

## D-core-engine-063@v1 一次性 node 脚本回填，不新增 CLI 子命令
状态：rejected
变更：2026-11-12-freeze-decision-recall
原编号：D-009@v1
锚点：未记录
最近确认：d15c2e235e2c43f4a33b4ebec7504aa6cfe19e27
理由：存量 3 条 scope 决策怎么回填？
否决理由：不可复用、不可审计——distill 规则今后再变时还得再写一次；一次性脚本不进入产品路径，回填动作无留痕。
复潮条件：若 distill 规则此后长期不再变更（仅此一次调整），一次性脚本的复用价值归零，可简化为脚本。

## D-core-engine-064@v1 2026-11-13-probe7-existing-tests-cap——三处小改，全部围绕探针 7（`src/verify-probes.js`）的既有用例候选链路： ① `renderProbe7Lines` 的既有用例候选行改为
状态：implemented
变更：2026-11-13-probe7-existing-tests-cap
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-13-probe7-existing-tests-cap/design.md
文件：src/verify-probes.js, test/pitfall-probe7-noise.test.mjs
最近确认：06236b4defccc512597eb3aaf97d8ef97fc0b7e0
理由：三处小改，全部围绕探针 7（`src/verify-probes.js`）的既有用例候选链路： ① `renderProbe7Lines` 的既有用例候选行改为「前 5 + …共 N 个」展示帽（与同函数既有 `attribCell`/`hintCell` 的 `slice(0,5)` 先例同款）；② 同一渲染批次内按候选集内容签名去重——首卡全量（带帽）渲染，后续卡折叠为「同上（见 task-XX，共 N 个）」；③ `buildVerifyFacts` 在 `result.probe7` 在场时把 existingTests 全量去重后按候选集分组写入 verify-facts.json 顶层 `probe7ExistingTests` 段，兑现原注释「候选全量在 facts/trace」的承诺，md 只留展示帽与计数。 不改收集路径（`collectFrLinkedTests` 的注入条件与顺序全保持），不动矩阵其它列，不动 `verify-postcheck` 的解析口径（该行本就非门禁锚点）。

## D-core-engine-065@v1 2026-11-23-probe1-bracket-path-blind——两处改动，都在 `src/verify-probes.js`。
状态：implemented
变更：2026-11-23-probe1-bracket-path-blind
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-23-probe1-bracket-path-blind/design.md
文件：src/verify-probes.js, test/verify-probes.test.mjs
最近确认：526c3adae96fd8de73804c7b83eae41a633d5ab4
理由：两处改动，都在 `src/verify-probes.js`。其一，探针 1 主循环改为「字面路径优先」：先剥 `NEW:` 前缀，再按字面路径解析（主仓存在→扫描；主仓缺失但 worktree 存在→扫描并计 `worktreeHits`），两处都不存在时才判通配符入 `globEntries`，无通配才入 `skippedFiles`。原逻辑先判 `/[*?[\]]/` 再判存在，导致 `[id]` 这类字面路径永远被跳过。其二，`renderVerifyProbesReport` 收紧结论：`matches` 为空时不再无条件打 ✅，仅当 `globEntries` 与 `skippedFiles` 也全空才输出全清结论，否则输出 ⚠️「结论不完整」。选择「字面存在优先」而非解析方括号内容，是因为 `[id]` 与 `[a-z]` 形态相似、正则判不准；一次 `existsSync` 即可覆盖 Next.js / Vue 动态路由，且对真 glob（字面不存在）零影响。

## D-core-engine-066@v1 2026-11-25-freeze-face-body-attribution-and-review-base-fallback——缺陷一在 `src/foreign-declared.js`：`COMMIT_LOG_ARGS` 只取 `%s`（标题），`parseCommitLog` 因此
状态：implemented
变更：2026-11-25-freeze-face-body-attribution-and-review-base-fallback
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-25-freeze-face-body-attribution-and-review-base-fallback/design.md
文件：src/foreign-declared.js, src/task-review.js, test/commit-attribution-split.test.mjs, test/flowdone-disposition-drift.test.mjs, test/review-write.test.mjs
最近确认：5c6285ea105e36cbb48dca14e405c6c9703ddd7d
理由：缺陷一在 `src/foreign-declared.js`：`COMMIT_LOG_ARGS` 只取 `%s`（标题），`parseCommitLog` 因此看不到正文；而仓内提交惯例把 `(<变更名> task-NN)` 写在正文 footer，导致标题无名的本变更提交被 `buildCommitAttribution` 判为 pure-bare → `isForeignByCommit` 判 foreign → `filterCommittedFace` 把已提交交付文件剔出冻结面。做法：git log 格式追加 `%b`（正文）并以 `%x1e` 分隔文件列表，`parseCommitLog` 返回 `body`；归属判定（`isOwnByFacts` / `buildCommitAttribution` / `isOwnCommitForChange` 链路）改为在「标题 ∪ 正文」文本上解析变更名与 task token，标题优先、正文兜底。 缺陷二在 `src/task-review.js`：`writeTaskReview` 的 base 只从 worktree meta 取，meta 清理后即报「无法确定 base/head」。做法：base 解析链补一级回退——读变更目录（活跃或归档）`flow-state.yaml` 的 `baseline_commit`；该回退生效且未显式覆盖 changedFiles 时，用 `git diff base..HEAD`（∩ task 卡 allowed_paths）补出改动面，并保留主仓未提交改动并入。若调用方只给 `--changed-files`，base/head 双双回退 HEAD 并给 warning。

## D-core-engine-067@v1 2026-11-26-verify-skip-switch——只加一个仓级开关，不改阶段壳、不删 26 个消费面。
状态：implemented
变更：2026-11-26-verify-skip-switch
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-26-verify-skip-switch/design.md
文件：docs/sillyspec/file-lifecycle.md, src/config-schema.js, src/run/next.js, src/run/stage.js, src/stage-contract.js, src/verify-mode.js, test/verify-skip-mode.test.mjs
最近确认：9401af1412ef9864ca05e6ddcd87792b98015b84
理由：只加一个仓级开关，不改阶段壳、不删 26 个消费面。开关键 `verify.mode`（枚举 `full` | `skip`，缺省 `full`），落在 local.yaml 既有 `verify.*` 配置区。 - 读取：新增叶子模块 `src/verify-mode.js`，导出 `readVerifyMode(specBase)` 与纯判定 `shouldSkipVerify({ specBase, stageName })`，复用仓内既有 local.yaml 解析工具，fail-soft：读不到/值非法一律按 `full`。 - 跳过：`src/run/stage.js` 的 `runStage` 在阶段转换校验通过后、渲染步骤前判断——`verify` 阶段且开关为 `skip` 时，打印一行留痕（跳过原因 + 如何恢复），把 verify 全部步骤与阶段标记 completed 后返回，不渲染任何 prompt，不写任何产物。 - 放行：`src/stage-contract.js` 的 `resolveFactsExpected(changeDir)` 在 skip 档直接返回 `false`（由 changeDir 推导 specBase），使 verify/archive 完成门的 factsExpected fail-closed 按存量兼容口径跳过。 - 路由：`src/run/next.js` 的 `inferChange` 在 skip 档且无 `verify-result.md` 时直接提示 `run archive`，避免状态机一直停在「待验证」。

## D-core-engine-068@v1 2026-11-26-fr-anchor-underscore-domain-align——词表对齐（charset 补下划线），不改任何流程结构：FR 全局 id 的域段取自模块 id（`resolveTouchedDomains` 命中的模块目录名
状态：implemented
变更：2026-11-26-fr-anchor-underscore-domain-align
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-26-fr-anchor-underscore-domain-align/design.md
文件：src/fr-index.js, src/knowledge-graph.js, src/test-bindings.js, test/fr-anchor-underscore.test.mjs
最近确认：7cf8089430dc3b19b71d32b80561ba51db7f9445
理由：词表对齐（charset 补下划线），不改任何流程结构：FR 全局 id 的域段取自模块 id（`resolveTouchedDomains` 命中的模块目录名，`tool_gateway`/`frontend_components` 等下划线形态属正常产出），发号侧字符串拼接不设字符集，而九处解析/校验正则的域字符类均不含 `_`——补齐即可，单调放宽（任何此前通过的锚仍然通过，仅新增合法形态）。改四处： 1. `src/test-bindings.js`：ANCHOR_RE（FR 分支 `[A-Za-z0-9-]+` → `[A-Za-z0-9_-]+`）、frEntryExists 两处标题扫描（523/550 同步）。 2. `src/fr-index.js`：FR_SECTION_RE（`[a-z0-9-]` → `[a-z0-9_-]`，注释同步「含连字符」→「含连字符/下划线」）、FR_GLOBAL_ID_RE 同步、退役理由令牌扫描（:199）、索引节头扫描（:777）。 3. `src/knowledge-graph.js`：FR 节头解析（:233）与承接引用 supersede 扫描（:241）。 4. 新增 `test/fr-anchor-underscore.test.mjs`：FR-01/02/03 三组先红后绿用例（ANCHOR_RE/normalizeRow/upsertFrBindings、四侧词表解析与重读不丢节、既有形态零回归）。 测试先行：新增用例先实证红（现状 ANCHOR_RE 拒 FR-tool_gateway-001、FR_SECTION_RE 不识别带下划线节头），实现后转绿。

## D-core-engine-069@v1 2026-11-29-verify-deadcode-cleanup——上一变更 verify-retire-residual-sweep 按 D-003 把这些定性为「可识别死码」但不删（死码清理独立项）。
状态：implemented
变更：2026-11-29-verify-deadcode-cleanup
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-29-verify-deadcode-cleanup/design.md
文件：src/test-bindings.js, templates/prompts/verify-probes.md, test/test-bindings.test.mjs
最近确认：6a0e0892e4eaaec558f4be76f2979e3354815825
理由：上一变更 verify-retire-residual-sweep 按 D-003 把这些定性为「可识别死码」但不删（死码清理独立项）。本变更专删两处**确证零生产调用且不连坐**的死码： 1. `src/test-bindings.js` 的 `promoteTraceFromMatrix`（原 `run verify --done` 绑定晋升路径）——verify 阶段退役后 `src/` 零调用，仅 `test/test-bindings.test.mjs` 的 B3 用例在测。函数体内调的 `readChangeTrace` / `writeChangeTrace` / `normalizeRow` 是模块共享 helper（`parseEntryBindings` / `upsertFrBindings` 等仍用），**不连坐删除**；只删函数体 + 其 JSDoc。 2. `templates/prompts/verify-probes.md`——`{{include: verify-probes}}` 已零引用（原在 verify 阶段的「对照设计检查」step，随阶段删除），无任何脚本读取，纯死模板。 做法=纯删除（不新增机制）：`src` 删函数段、`test` 删 import item + B3 用例块、`templates` 删文件。复核后 **`verifyApiParity` 不删**——它有 7 个测试文件依赖（probe5-*×4 / contract-matrix-pipeline / final-verify-feedback / fullflow-feedback-five）且保留供未来独立对账工具，不属纯死码，只删真正零引用的两项。

## D-core-engine-070@v1 2026-11-30-deps-batches-runner-flags-wire——`buildDepsBatches` 增加 `specBase = null` 参数并改为导出（直测先例：`readRunnerFlags` 同款）。
状态：implemented
变更：2026-11-30-deps-batches-runner-flags-wire
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-deps-batches-runner-flags-wire/design.md
文件：src/verify-postcheck.js, test/deps-batches-runner-flags.test.mjs
最近确认：c119072c7585956dcd9b79d4bf358c6e3df42579
理由：`buildDepsBatches` 增加 `specBase = null` 参数并改为导出（直测先例：`readRunnerFlags` 同款）。三处接线：`runModuleSubset`（已有 specBase）在 3988 调用点传入；`runTraceResidual` 与 `runTraceResidualInner` 增加 `specBase` 参数并在 3691 调用点传入，`runVerifyTestCheck` 在 3764 调用 `runTraceResidual` 时透传自己的 `specBase`。函数体内 `readRunnerFlags(specBase)` 从此读到真实配置：`flagsSuffix('js')` 注入 jsNative 批、`runner_flags.py` 追加到 py 组命令尾、`flagsSuffix('jsx')` 注入 jsx 批——与既有注释承诺一致。

## D-core-engine-071@v1 2026-11-30-fr-index-history-batch——`frCoverageFiles` 的源3 从「每变更一次 `git log --all --grep <名>`」改为「一次 `git log --all --
状态：implemented
变更：2026-11-30-fr-index-history-batch
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-fr-index-history-batch/design.md
文件：src/fr-index.js, test/fr-index-history-batch.test.mjs
最近确认：85266f096db15979eec692e082e489f12f25de3c
理由：`frCoverageFiles` 的源3 从「每变更一次 `git log --all --grep <名>`」改为「一次 `git log --all --name-only --pretty=format:%x1e%B%x1f` 建全历史块索引，进程内按 refs 指纹缓存」：`buildGitHistoryIndex` 产 `{ sig, blocks:[{message, files}] }`，`historyIndexFor` 以 `git rev-parse --all` 为缓存键（refs 前进即重建），`coverageFromHistory` 按「消息含变更名」子串分桶对齐旧 `--grep` 口径。另按审查建议：源1（design 交付表）/源2（change-patch.json）已有文件即短路，历史面只作缺省恢复。 不做「一次 spawn 后按 --grep 多模式」：`--grep` 多模式会改变并集语义；块索引同一次 IO 且可分桶复用，语义更直白。

## D-core-engine-072@v1 2026-11-30-deps-symbol-batch-diff——`collectTouchedExportSymbols` 从逐文件 `git diff … -- <f>` / `git ls-files -- <f>` 改
状态：implemented
变更：2026-11-30-deps-symbol-batch-diff
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-deps-symbol-batch-diff/design.md
文件：src/deps-symbol-narrow.js, test/deps-symbol-batch-diff.test.mjs
最近确认：cae143a882f90399ea3309fee03ad0661df571f9
理由：`collectTouchedExportSymbols` 从逐文件 `git diff … -- <f>` / `git ls-files -- <f>` 改为：anchor 面与脏面各一次无 pathspec `git diff`，`splitDiffByFile` 按 `diff --git a/<p> b/<p>` 头切段归并到 Map；跟踪判定惰性调用一次 `git ls-files -z`。未跟踪新文件仍按「全文件 + 行」合成 diff（等量旧语义）。子进程 2N~3N → ≤3。 不改 `extractTouchedExports` 的词法/span 逻辑——本变更只换 diff 取数层，符号判定保持单测已锁定的行为（B2/B3 与既有 9 例同面验证）。带空格/非 ASCII 路径的 diff 头会被 git 引号化——此类文件按「无 diff」落跟踪兜底（跟踪文件→不收窄=模块级，安全向）。

## D-core-engine-073@v1 2026-11-30-bindings-from-text——`test-bindings.js` 抽出 `readEntryBindingsFromText(text, frId)`：按 `## <id>` 段切片 +
状态：implemented
变更：2026-11-30-bindings-from-text
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-bindings-from-text/design.md
文件：src/knowledge-digest.js, src/test-bindings.js, test/bindings-from-text.test.mjs
最近确认：57df4d8c4768cedc919dbbbe8e72908d0e4984b1
理由：`test-bindings.js` 抽出 `readEntryBindingsFromText(text, frId)`：按 `## <id>` 段切片 + `parseEntryBindings`，段缺失 null / 段在场无块 []；`readFrBindings` 逐文件读时复用它（找到段即返回，保持旧「首个命中文件」语义）。`knowledge-digest.js` 循环内改用 `readEntryBindingsFromText(text, e.id) || []`——text 已在手，O(条目×文件) 降到 O(条目)。

## D-core-engine-074@v1 2026-11-30-knowledge-write-atomic——fs-atomic 新增 `withSyncFileLock`（O_EXCL + 25ms 重试 + 60s 陈旧接管，fail-open）。
状态：implemented
变更：2026-11-30-knowledge-write-atomic
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-knowledge-write-atomic/design.md
文件：src/decision-distill.js, src/fr-index.js, src/fs-atomic.js, src/run/complete.js, src/run/gates.js, test/knowledge-write-atomic.test.mjs
最近确认：00cc697a75ab839b7bf4bd6dab22c5e77e236388
理由：fs-atomic 新增 `withSyncFileLock`（O_EXCL + 25ms 重试 + 60s 陈旧接管，fail-open）。fr-index 拆 `indexRequirementsCore`，外壳套 `fr/fr-index.lock`；域写改 `writeAtomicSync`；幂等闸改条目级（change+title 键，只补缺失，返回 `skipped` 说明）。decision-distill 拆 `distillIntoKnowledgeCore` 套 `decisions/.distill.lock`；INDEX/域写改 `writeAtomicSync`；域写前比对渲染文本，一致则跳过并回撤 written（文件级幂等）；同版本同渲染行不再报 update。附带修复：3-3 的 CAS 在长门窗口把 **gates 自身合法写** 判为并行冲突（quick --done exit 1）——`completeStageGates` 增 `onPersist` 回调接同一乐观锚，completeStep 在 gates 前刷新锚。

## D-core-engine-075@v1 2026-11-30-doctor-safe-actions——retired-verify-in-flight 与 change↔db 两个维度的字符串条目改为 `{ action }` 对象；`formatDoctorJ
状态：implemented
变更：2026-11-30-doctor-safe-actions
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-doctor-safe-actions/design.md
文件：src/doctor-diagnostics.js, test/doctor-safe-actions.test.mjs
最近确认：f0052214b9e65756a31f8a6655d0fb49ed681f54
理由：retired-verify-in-flight 与 change↔db 两个维度的字符串条目改为 `{ action }` 对象；`formatDoctorJson` 与 `renderDoctorSummary` 对历史/注入的字符串条目做同口径兜底（`typeof a === 'string' ? { action: a } : a`），确保 --json 消费方永远拿到对象、数字索引键不再出现，人类摘要不再打 `undefined`。

## D-core-engine-076@v1 2026-11-30-redomain-history-index——`frCoverageFiles` 增可选 `historyIndex`，缺省仍用 refs 指纹缓存路径（零回归）；`redomain-unmapped` 在
状态：implemented
变更：2026-11-30-redomain-history-index
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-redomain-history-index/design.md
文件：src/fr-index.js, src/redomain-unmapped.js, test/redomain-history-index.test.mjs
最近确认：34faa2e12a7c0a4a2e76b9d1a67a1d73963a0573
理由：`frCoverageFiles` 增可选 `historyIndex`，缺省仍用 refs 指纹缓存路径（零回归）；`redomain-unmapped` 在 `planUnmappedRedomain` 内用惰性 `safeBuildHistoryIndex(archiveRoot)`（按 archiveRoot 进程内缓存、异常回落 null）一次性构建，decisions/fr 两面共享透传。unmapped 段数从数百次 rev-parse/全量 log 降到一次。

## D-core-engine-077@v1 2026-11-30-endpoint-scan-fixes——新增导出 `makeLineCounter(content)`：一次扫描换行 offset，返回二分查询；三个提取器每文件建一次（Express 在注释掩码后的
状态：implemented
变更：2026-11-30-endpoint-scan-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-endpoint-scan-fixes/design.md
文件：src/endpoint-extractor.js, test/endpoint-scan-fixes.test.mjs
最近确认：5b2f14d5c4d51af28810165f5c29be79ddd26d82
理由：新增导出 `makeLineCounter(content)`：一次扫描换行 offset，返回二分查询；三个提取器每文件建一次（Express 在注释掩码后的 content 上建，与旧索引口径一致）。`BACKEND_DIR_EXCLUDE` 的 `/test/i` 收窄为 `^(test|tests|__tests__|e2e)$`；删除无效的目录级 `.d.ts` 规则，改在两个 walker 的文件分支按文件名跳过。

## D-core-engine-078@v1 2026-11-30-checkpoint-tick-scope——新增 tmpIndexPathFor(gitDir, session)：会话+pid+随机段；createCheckpoint 使用之并保留 sessionId
状态：implemented
变更：2026-11-30-checkpoint-tick-scope
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-checkpoint-tick-scope/design.md
文件：src/checkpoint.js, test/checkpoint-tick-scope.test.mjs
最近确认：bd17531d1b36f0bc971863aa7f3334896e6f8eb1
理由：新增 tmpIndexPathFor(gitDir, session)：会话+pid+随机段；createCheckpoint 使用之并保留 sessionId 供提交消息。新增 collectSnapshotPaths：diff HEAD 与未跟踪集合并集，经 check-ignore 过滤后按 200/块 `add -A --`；替换裸 add -A（对非忽略文件语义等价，避免全仓索引重算，并消除命令行长度风险）。

## D-core-engine-079@v1 2026-12-02-knowledge-graph-cache-no-ttl——三点改动，一条主线「让图谱缓存只在输入面真变时失效，并把失效后的 40s 重建从读者路径挪到归档后后台」： ① **去 TTL**（src/knowledge-
状态：implemented
变更：2026-12-02-knowledge-graph-cache-no-ttl
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-02-knowledge-graph-cache-no-ttl/design.md
文件：src/knowledge-graph-warm.js, src/knowledge-graph.js, src/run/complete-handlers.js, src/stages/knowledge.js, test/knowledge-graph-warm.test.mjs, test/knowledge-hotpath-cache.test.mjs, test/knowledge-propose-body-file.test.mjs
最近确认：655ada92b1edd6080b35f907d018deb7e00d33d1
理由：三点改动，一条主线「让图谱缓存只在输入面真变时失效，并把失效后的 40s 重建从读者路径挪到归档后后台」： ① **去 TTL**（src/knowledge-graph.js）：删 `GRAPH_CACHE_TTL_MS` 常量，`buildKnowledgeGraph` 调 `readHotCache` 时 `ttlMs` 传 0。hot-cache.js 既有契约 `ttlMs>0 && 超窗 → null`（hot-cache.js:26）——0 即不限时，hot-cache.js 零改动。缓存闸门从「指纹+TTL+版本」三闸减为「指纹+版本」两闸，剩余两闸语义不变。动机：指纹已含 `dirStamp(changes/archive)`（knowledge-graph.js:442），本仓日均归档 5～10 次——每次归档指纹必变、缓存必失效，TTL 在此基础上再叠一层 10min 硬过期是多余的第三道失效；全量重建 ~40s 超 daemon 30s 超时，平台图谱页冷启动必超时（2026-12-01 实测 summary 冷 40.7s / 热 6.4s）。陈旧边界由「10min 有界」改为「指纹驱动」，残余陈旧（深层 docs 子目录就地重写不触 fileDirStamp）由 ② 的归档后强制重建收敛——每次归档等于一次全量重建，本仓节奏下陈旧上限 ≈ 两次归档间隔；逃生阀 `SILLYSPEC_HOT_CACHE=off`（hot-cache.js:21）照旧可随时强制重建。 ② **归档后预构建**（新增 src/knowledge-graph-warm.js + runArchiveChain 接线）：父子同模块（bg-sync.js 同款纪律）——父侧 `spawnGraphCacheWarm(specRoot, { spawnImpl })`：逃生阀判定（`SILLYSPEC_GRAPH_WARM_BG=0` / `SILLYSPEC_HOT_CACHE=off` → skipped）→ `node -e` bootstrap（file URL 动态 import knowledge-graph.js，调 `rebuildKnowledgeGraphCache(specRoot)`）`detached:true` + `stdio:'ignore'` + `unref()`，父进程零等待；子侧 `warmGraphCacheFromEnv`：fresh 全量重建 + 写缓存（knowledge-graph.js 新增导出 `rebuildKnowledgeCache`——强制不走热缓存读，顺带收敛 ① 留下的深层陈旧）+ 写 marker `.runtime/cache/knowledge-graph.warm.json`（warmedAt/durationMs/nodeCount/edgeCount/specRoot）。`runArchiveChain` 新增 `graphWarmImpl` 注入缝（缺省真实实现），在归档 rename 成功路径末尾（git 窄化 add 与 advisory 探测之后、函数 return 前）动态 import 调用，try/catch fail-soft 打一行 warn。两个归档入口（flow done 归档子步 flow.js:3253、`run archive --done` 的 archiveChangeDirectory complete-handlers.js:1473）都经 runArchiveChain——单点接线全覆盖；「归档目录已存在且子步全 done」自愈路径不触发。 ③ **propose H1 去重**（src/stages/knowledge.js cmdPropose）：正则 `/^#[ \t]+\S/` 作用于 `bodyText.trimStart()`——命中即 content 数组去掉 `` `# ${title}` `` 与其后空行两条；argv 与文件通道同款判定；空正文兜底串 `(no body provided)` 与 `##` 开头正文不命中，既有自动 H1 行为零变化。

## D-core-engine-080@v1 2026-12-03-closeout-guidance-polish——四处都是「CLI 已经算得出来、却让 agent 自己拼或反复撞墙」的输出面问题，改法各自局部、互不耦合，合为一个变更只因同属「收口/勾选链路指引」主题： ①
状态：implemented
变更：2026-12-03-closeout-guidance-polish
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-03-closeout-guidance-polish/design.md
文件：src/checkpoint.js, src/contract-reconcile.js, src/flow.js, src/git-helper.js, src/run/complete-handlers.js, src/task-tick.js, test/contract-reconcile.test.mjs, test/flow-done-acceptance-gate.test.mjs, test/flow-epilogue-doc-tracking.test.mjs, test/git-helper-injection.test.mjs, test/shadow-checkpoint.test.mjs, test/task-tick.test.mjs
最近确认：26a1d5a17222abaaf073a13906eeffd04664089b
理由：四处都是「CLI 已经算得出来、却让 agent 自己拼或反复撞墙」的输出面问题，改法各自局部、互不耦合，合为一个变更只因同属「收口/勾选链路指引」主题： ① **蒸馏面落库指引失效检测**（`renderDocTrackingEpilogue`）：命令打印时暂存区有 N 个蒸馏文件，agent 执行时已被并行会话落库或卷走，`git commit -- <cells>` 报 pathspec did not match / nothing to commit。repo 路径（`renderArchiveCommitHint`）早有「若执行报 pathspec 不匹配…」提示，platform 路径漏了。对齐补两行：执行前核对命令 + 失败释义与闭环核对命令（`git log -1 -- <cells>` 逐文件核对已在 HEAD 即闭环，仍未入库的重核暂存面后以其为 pathspec 重跑）。渲染时无法预知未来，失效检测只能以「教 agent 自检」形态给出——这是纯函数改文案，零 git 调用。 ② **勾选随交付入库候选面**（`task-tick.js`）：`<交付文件…>` 占位符要 agent 自拼。CLI 读 `git status --porcelain -uall`（遵守 gitignore；`-uall` 展开 untracked 目录防整目录 pathspec 夹带），解析路径（rename 取箭头后、剥引号）并过滤 `.sillyspec/` 前缀（已提交面无需再 add，故不并 baseline..HEAD）——作**候选面**自动填入命令，上方标注「含他侧文件请删」；候选为空或超过 40 个（大概率混入他侧/产物）退回占位符形态。多会话共享仓是第一约束，自动填充不能替代核对，只把「拼」换成「删」。 ③ **影子存档超时**（`checkpoint.js`）：各 git 调用用 `git()/gitQuiet()` 的 5s 写侧缺省，机器忙（实测门并行）时 2.5 万文件仓 ETIMEDOUT → 每次 tick 打一行 skip。读侧换仓内既有 `gitRead`（缺省 30s，2026-11-30-git-read-failclosed 先例）；写侧（read-tree/add/reset/write-tree/commit-tree/update-ref）传 30s 并对 ETIMEDOUT 重试一次——`git()` 补 `retryOnTimeout` 选项（与 `safeGit` 同语义，默认 false 向后兼容）。仍失败时 task tick 对 skipped 按「同变更同原因」计数：第 1 次照常一行，第 2 次起静默，原因变化或期间 created/noop 则重置——状态落 `.runtime/state/checkpoint-skip-<change>.json`（机本位，与 watcher-events 同族）。 ④ **验收清单行为契约折叠**（`flow.js renderAcceptanceChecklist`）：kind=行为的 manual 行与入口表「入口 → 预期行为」语义重叠且在 `📋 契约对账` 段已逐行显示过。渲染抽为 `contract-reconcile.js` 导出的纯函数 `renderManualContractLines`：符号类 manual 照旧逐行，行为类折叠一行「☐ 行为契约 N 条需人判（见上方入口表 / 📋 契约对账段）」；行为类为 0 零新增行。

## D-core-engine-081@v1 2026-12-03-knowledge-layering——为对接平台侧知识库三层分层（workspace / project / global），在 sillyspec CLI 侧做五处收敛改动： 1. 在 `src/
状态：implemented
变更：2026-12-03-knowledge-layering
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-03-knowledge-layering/design.md
文件：.claude/skills/sillyspec-config/SKILL.md, src/decision-distill.js, src/flow.js, src/knowledge-scope.js, src/knowledge-vector.js, src/stages/knowledge.js, test/knowledge-layering.test.mjs, test/knowledge-scope-cmd.test.mjs
最近确认：a4f992e618ec5a5cb0779566ef611c69a020e056
理由：为对接平台侧知识库三层分层（workspace / project / global），在 sillyspec CLI 侧做五处收敛改动： 1. 在 `src/stages/knowledge.js` 中增加显式 `--spec-dir` 存在性校验 `validateExplicitSpecDir`（悬空即 fail-loud 返回 `spec_dir_missing`，禁止 `cmdPropose` 静默 `mkdir` 孤儿目录），在 `scanMdFiles` 中排除 `eval/` 子目录，并确保 `propose / validate / refresh / digest / scope` 均走同一 `--spec-dir` 解析与校验。 2. 在 `src/knowledge-vector.js` 的 `buildResultFromPlatform` 中放宽前缀过滤：无 `layer` 或 `layer === 'workspace'` 且非 `shared/` 路径走原有本地解析链（零回归）；带 `layer`（`project | global`）或 `shared/<层>/knowledge/...` 形态的跨层候选直接构造带 `layer` 标注的条目与 `decisionHits`，并在 `src/stages/knowledge.js` 的 `buildSearchMatches` 透出 `layer` 与来源层标签（`[通用层]` / `[项目层]`）。 3. 同步更新 `src/knowledge-scope.js` 注释、`src/stages/knowledge.js` 的 `scope` 自查文案与 `.claude/skills/sillyspec-config/SKILL.md` 中的 `repo`/`always` 语义定义。 4. 在 `src/decision-distill.js` 中新增并导出 `assertNotSharedGlobalTarget(knowledgeRoot)`，在 `distillIntoKnowledge` 入口处拦截任何指向 `shared/global` 的自动写入。 5. 新增 `.layers/{global,project}/knowledge` 容错叠加：在 `src/stages/knowledge.js`（`cmdSearch`）与 `src/flow.js`（`always` 注入链）中分别实现缺席跳过、在场按「通用 → 项目 → 本仓」拼接的轻量骨架。

## D-core-engine-082@v1 2026-12-04-knowledge-layer-root-shared——平台契约已定稿：知识项目层与通用层的语料根是贡献仓 spec 根下 `shared/<层>/knowledge/`（`backend/app/modules/k
状态：implemented
变更：2026-12-04-knowledge-layer-root-shared
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-04-knowledge-layer-root-shared/design.md
文件：src/knowledge-scope.js, src/stages/knowledge.js, test/knowledge-layering.test.mjs
最近确认：6ee8aa2894e758ad79e140ffd67f9ff1fa7f8af0
理由：平台契约已定稿：知识项目层与通用层的语料根是贡献仓 spec 根下 `shared/<层>/knowledge/`（`backend/app/modules/knowledge/sources.py` 实装）。CLI 侧仍按平台契约定稿前的临时骨架读 `join(specBase, '.layers')`，该目录从未有真实数据，导致本地词面检索与 flow start always 注入完全搜不到上层知识（设计 R-07 登记待联调）。 本变更只改层根默认值：`cmdSearch` 与 `collectLayeredAlwaysKnowledge` 从 `join(specBase, '.layers')` 改为 `join(specBase, 'shared')`，层内结构 `<层>/knowledge` 保持不变，`layersRoot` 显式覆写参数继续优先。同时同步注释与测试夹具口径。平台后端零改动。

## D-core-engine-083@v1 2026-12-10-archived-residual-overlap-false-positive——归档流程的实际形态是「产物复制到 `changes/archive/<名>/`，原目录留作归档前快照」 （且被 git 跟踪），而 overlap-detect
状态：implemented
变更：2026-12-10-archived-residual-overlap-false-positive
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-10-archived-residual-overlap-false-positive/design.md
文件：src/foreign-declared.js, src/overlap-detect.js, test/foreign-declared-stale-liveness.test.mjs, test/overlap-detect.test.mjs
最近确认：191a18143c8d842d75703f2576ac733131e72ea8
理由：归档流程的实际形态是「产物复制到 `changes/archive/<名>/`，原目录留作归档前快照」 （且被 git 跟踪），而 overlap-detect.js 头注释的设计假设是「归档=目录移入 archive， 天然退出反查表」——假设与实现脱节，两个枚举面把残留目录当活跃变更： - `overlap-detect.js detectDeclaredOverlaps`：只排除 `archive` 目录本身，逐变更名 不查 archive 正本 → verify-drafts「重叠路由」与 `sillyspec overlap` 对刚归档变更 误报； - `foreign-declared.js collectForeignDeclaredFiles` ② 段：「目录在即视为在途变更」 + 7 天 mtime 时效——刚归档的变更残留 mtime 新鲜逃过时效 → hunk 归属门「跨变更 竞争」误报（2026-12-10 实证：multi-agent-platform 仓 5 个已归档变更的残留目录 全部误报，逐 hunk 核对纯空转）。 修法：两处枚举各加一道「archive 正本在场即跳过」判断（`existsSync(join(changesDir, 'archive', <名>))`），真·活跃变更判定完全不变。选这个方案因为判据与「归档」的 语义单源（archive 目录在场=已收口），比修 mtime 时效（时效是活性信号不是终态 信号，调参治标）更准；不做「归档时顺手删原目录」（动归档流程影响面大，且残留 目录是既有审计形态，另属独立改进）。

## D-core-engine-084@v1 2026-12-11-checkpoint-tracked-ignored——根因：`collectSnapshotPaths` 用 `git check-ignore` 过滤路径，但 check-ignore 默认查 index——已跟
状态：implemented
变更：2026-12-11-checkpoint-tracked-ignored
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-11-checkpoint-tracked-ignored/design.md
文件：src/checkpoint.js, test/checkpoint-tick-scope.test.mjs
最近确认：988b22d0ef0fb3c186a24d4a3befe515c141520d
理由：根因：`collectSnapshotPaths` 用 `git check-ignore` 过滤路径，但 check-ignore 默认查 index——已跟踪文件即使命中 .gitignore 规则也不上报，于是「已跟踪且位于忽略目录下」的路径留在候选面；随后 `git add -A -- <路径>` 被 git 以 "paths are ignored" 拒绝，异常被 fail-open 吞成 `git-error`，影子存档整体跳过。 修复：给 `createCheckpoint` 的分块 add 加 `-f`。安全性论证：候选面在 add 前已由 `diff HEAD ∪ ls-files --others --exclude-standard` 收集并经 check-ignore 过滤——未跟踪且被忽略的文件根本不在列表里；`-f` 只影响列表内路径，即只放行「已跟踪」文件（含忽略目录下的已跟踪修改），不扩大实际入快照面。硬排除清单（node_modules / .env* / .sillyspec/.runtime 等）的 reset 步骤保持不变，仍是第二道防线。

## D-core-engine-085@v1 2026-12-11-cross-repo-probe-attribution——问题：`flow done` 的「未标注跨仓交付窗口探测」对每张注册仓调用 `collectRepoActual`，而 `flow-start-baseline
状态：implemented
变更：2026-12-11-cross-repo-probe-attribution
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-11-cross-repo-probe-attribution/design.md
文件：src/cross-repo-reconcile.js, src/flow.js, test/thin-empty-face-crosscheck.test.mjs
最近确认：7973023d61cdb224ac27da4a9c7bac4315d475c2
理由：问题：`flow done` 的「未标注跨仓交付窗口探测」对每张注册仓调用 `collectRepoActual`，而 `flow-start-baseline` 档在「零 token 命中」时按既有设计回退全窗口（含未提交脏文件）——并行会话留在注册仓的无关改动被当成交付面点名（2026-12-11 实证：sillyspec 工具仓 3 个他侧脏文件）。 做法：在 `collectRepoActual` 返回值新增机器可读的 `attributed` 布尔标记（reviews-range / worktree-baseline-window 天然属于本变更 → true；flow-start-baseline 取 token 命中 `_tokenHit`；B/C 档与 degraded 无归属证据 → false），既有字段与各档采集行为零变化；`flow.js` 的探测消费侧跳过 `attributed === false` 的仓。这样只收窄「advisory 探测」的噪音面，verify 侧对账（仍消费未过滤的 files）语义不变。

## D-core-engine-086@v1 2026-12-15-autotick-change-attribution——根因：两处机器代勾（execute --done 的 `autoTickTasksFromCommitSubjects` @src/run/complete.j
状态：implemented
变更：2026-12-15-autotick-change-attribution
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-15-autotick-change-attribution/design.md
文件：docs/sillyspec/file-lifecycle.md, src/db.js, src/flow.js, src/foreign-declared.js, src/progress.js, src/progress/stage-machine.js, src/run/complete.js, src/sentinel-assertions.js, test/autotick-change-attribution.test.mjs, test/autotick-execute-done-attribution.test.mjs, test/autotick-flow-done-attribution.test.mjs, test/autotick-repro-ab.test.mjs, test/flow-done-preflight.test.mjs, test/flow-redline-frontload.test.mjs, test/pitfall-autotick-anchor.test.mjs, test/sentinel-evidence-scope.test.mjs, test/sentinel-wiring.test.mjs, test/task-tick.test.mjs
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989
理由：根因：两处机器代勾（execute --done 的 `autoTickTasksFromCommitSubjects` @src/run/complete.js、flow done 的 governance-autopilot 代勾 @src/flow.js）都把「提交消息里的 task-NN token」直接当成本变更任务的完成证据，不核验提交属于哪个变更、token 属于哪个变更；execute 侧还以「最近 20 笔提交」为扫描窗口（无基线概念），且把多笔提交的文件集合并后与卡面交叠（跨提交拼凑）。共享仓并行变更下，A 包提交只要 subject 含同号 task、文件与本变更卡 allowed_paths 交叠，就代勾 B 包任务（delivery-boundary-review D-013@v1 实证：72e75804/5d6001ff 误勾 B task-02/03）。同根因第三处：flow done 哨兵用同一份未过滤提交为「已勾任务」背书。 方案：**提交归属复用既有单一源，token 归属新增配对纯函数，三处共用；不新造机制**。`src/foreign-declared.js` 已是 patch 冻结/漂移检测的提交归属判定单一源：`isOwnByFacts` 三值（true=标题/正文括号内变更名精确等于当前变更，或无名 task 提交触及当前变更目录；false=明确他变更；null=分不清）、`COMMIT_LOG_ARGS`+`parseCommitLog`、`changesDirPrefixFor`。本变更新增两个纯函数： - `partitionCommitsByOwnership(commits, changeName, changesDirPrefix)` → `{ own, foreign, ambiguous }`（提交级归属三组切分，按 isOwnByFacts）。 - `pairTaskTokensToChange(commit, changeName, changesDirPrefix)` → `Set<task-NN>`（**任务级归属**，与提交级分开核验——用户约束 2）：扫描标题∪正文的括号段，段内「变更名精确等于当前变更 ∧ token」共现 → 该段 token 计入；段内有变更名但非当前变更 → 不计；段内无变更名 → 仅当该提交触及且仅触及当前变更目录才计入（task tick 指引把 tasks.md/侧车随交付同提交入库的 CLI 结构化形态）；段外（散文句中）token 一律不计（用户约束 4——不枚举否定关键词，只认结构化标记）。无 changeName 时退化旧语义（全文展开 token 全计——哨兵无 changeDir 的调用/存量测试）。 三个消费面按各自 fail 方向取用： - **execute 代勾**：只认 own（null 不勾——代勾是进度推进，fail-closed 宁缺勿假；与 patch 冻结面「分不清保守 own」方向相反，有意为之）× 配对 token × **同一笔提交**文件与 allowed_paths 交叠（无卡面退化仅配对 token）；窗口从「最近 20 笔」改为基线锚 `base..HEAD`。 - **flow 代勾**：窗口已是 `baseline_commit..HEAD`，own × 配对 token 才勾；证据面「整条消息」保留但只认括号段（2026-09-25 校准升级为「配对段」）。 - **flow 哨兵**：提交 token 证据 = own 组配对 token（`detectFakeCheckCompletion` 内 `commitAttributableTo` 的「未点名兼容」退役）；review.json 两通道维持为独立证据补足；缺证据拒收并点名归属不明提交与恢复路径。 窗口锚（用户约束 1）：优先级 execute 轮次锚 `reopenHead` > worktree meta `baselineCommit||baseHash` > flow-state `baseline_commit`；无锚不扫不勾。`reopenHead` 必须跨进程持久化——`stages` 表是固定列（`src/progress.js` SELECT/UPSERT 显式列清单），新增 `reopen_head` 列：`src/db.js` 幂等 `_migrateAddColumn`，`progress.js` read 行映射与 `_write` UPSERT 读写，`reopenStage` 写值（`git rev-parse HEAD`，非 git 仓 null）。**已发生 reopen（revision>0）但 reopenHead 缺失/不可解析/非 HEAD 祖先 → 停止自动勾选并诊断，不降级到更早基线**（旧轮次证据不得进入新轮次）。 为什么不用作者补判（FR-07 `ownAuthors`）：本仓多会话共用同一 git 身份，作者集无法区分会话，且其「分不清保守 own」方向与代勾 fail-closed 相反。保留自动勾选的判断：`(<变更名> task-NN)` 是 task tick 教学模板与本仓提交规范的既有结构化形态，归属+配对核验后仍是可靠证据——机制保留，只修归属。worktree 分支 wt-commit 提交、跨仓 task 提交本就不在主仓 HEAD 历史（现状扫不到），本次不扩大。

## D-core-engine-087@v1 2026-12-15-autotick-task-identity-hardening——上轮（2026-12-15-autotick-change-attribution）把自动勾选收敛为「提交归属 × token 配对 × 同笔交叠」后，独立复验
状态：implemented
变更：2026-12-15-autotick-task-identity-hardening
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-15-autotick-task-identity-hardening/design.md
文件：docs/sillyspec/file-lifecycle.md, src/db.js, src/flow.js, src/foreign-declared.js, src/run/complete.js, src/sentinel-assertions.js, test/autotick-change-attribution.test.mjs, test/autotick-task-identity-cli.test.mjs, test/autotick-task-identity.test.mjs
最近确认：513222002ac176733cc5848517c0a02a7be4c145
理由：上轮（2026-12-15-autotick-change-attribution）把自动勾选收敛为「提交归属 × token 配对 × 同笔交叠」后，独立复验实证两处同根因的**任务身份识别**漏洞，加排查中发现的持久化缺陷一处： ① **token 边界与配对协议不严**（`src/sentinel-assertions.js`）：`pairTaskTokensToChange` 的段内扫描 `TASK_TOKEN_SCAN_RE = /task-(\d{1,2})(?!\d)/gi` 无左边界——`subtask-01`/`x-task-01` 子串命中 task-01，而同模块哨兵 `taskTokenRe` 早有左边界 `(?:^|[^A-Za-z0-9_-])`，两套口径漂移；且段内**全部** token 都配给变更名——「括号内有变更名 ≠ 其中所有自然语言提及都是交付声明」。修法：左边界抽成单一源常量（`TASK_TOKEN_LEFT_BOUNDARY`，落 foreign-declared.js 供两模块共用——sentinel 已单向依赖 foreign，无环），`TASK_TOKEN_SCAN_RE` / `expandTaskShorthand` / foreign 的 `TASK_TOKEN_RE` 全部接同一边界；配对改**协议匹配**——有名段只认「段首变更名紧随的 token 列表」`<变更名><sep⁺>task-NN(<sep⁺>task-MM)*`（sep = 空白或连写符），列表遇非 token 字符即终止；无名段须整段为 token 列表。不枚举否定关键词——靠结构不靠猜。 ② **任务行定位**（`src/run/complete.js` autoTick、`src/flow.js` autopilot）：两处用「行内任意位置含 task-NN」正则（`(.*task-NN[:\s])`）翻格，描述引用其他任务时勾错行。修法：复用 `src/task-tick.js` 的 `tickTasksMd`（已是 task tick 命令的生产解析器：围栏感知、`] task-NN:` 紧邻 id 精确匹配、行内只动 checkbox 字符、CRLF 保留、幂等 already）——两入口不再各维护正则。 ③ **存量库迁移未生效**（`src/db.js`）：上轮加 `stages.reopen_head` 列的 `_migrateAddColumn` 但未 bump `DB_SCHEMA_VERSION`，`init()` 按 `.schema-version` 戳匹配跳过 `_createSchema`——本仓主库至今无该列（`PRAGMA table_info` 实证）；临时测试库 `_freshCreate` 必跑 schema 故上轮测试全绿未暴露。修法：按 db.js 头注约定 bump 8→9 触发幂等重跑。该项为排查①②时的流程前置阻塞（立项命令本身 `no such column`），先最小解锁后立项，本变更内登记并补测试。 不扩大：归属三值切分、窗口锚、哨兵 review 通道、reopenStage 写值、平台载荷均不动；worktree 分支/跨仓扫描面不新增。

## D-core-engine-088@v1 2026-12-15-autotick-token-right-boundary——上轮（2026-12-15-autotick-task-identity-hardening）把 token 左边界抽成单一源后，独立复验实证右边界仍只排数字：
状态：implemented
变更：2026-12-15-autotick-token-right-boundary
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-15-autotick-token-right-boundary/design.md
文件：docs/sillyspec/file-lifecycle.md, src/foreign-declared.js, src/sentinel-assertions.js, test/autotick-token-right-boundary.test.mjs
最近确认：e331e2406df2fc204495af714289dfcad6c5eba8
理由：上轮（2026-12-15-autotick-task-identity-hardening）把 token 左边界抽成单一源后，独立复验实证右边界仍只排数字：`(?!\d)` 让 `task-01-extra` / `task-01_test` / `task-01a` 被识别为 task-01（配对扫描、哨兵 `taskTokenRe`、提交级 `TASK_TOKEN_RE` 同病）；同形态附带两处——连写展开的组内数字无右边界，`task-01/02a` 被切成 `task-01 task-02 a` 制造假 token；哨兵判集行锚 `CHECKED_TASK_LINE_RE` 对 `] task-\d+` 无右边界，非正典行 `- [x] task-01-extra:` 被当作 task-01 的完成主张。 修法：右边界抽成与左边界**同字符类**的单一源常量 `TASK_TOKEN_RIGHT_BOUNDARY = '(?![A-Za-z0-9_-])'`（落 foreign-declared.js，与 `TASK_TOKEN_LEFT_BOUNDARY` 并列；字符类抽 `TASK_TOKEN_BOUNDARY_CLASS` 两边派生），四处 token 正则全部接同一常量；`expandTaskShorthand` 组内数字同边界（整体回溯 → `task-01/02a` 不展开）；`CHECKED_TASK_LINE_RE` 加 `(?=:)` 与 task-tick.js `TASK_ROW_RE` 的 `] task-NN:` 同口径。不扩大：`.` 不纳入字符类（`task-01.md` 文件引用形态是否排除待用户裁决——保持与左边界对称）；tasks.md 其他解析器（parseTaskRegistry / readPlanCheckboxStatus）不动。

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

## D-core-engine-098@v1 关系写入竞争时停止
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-003@v1
锚点：src/fs-atomic.js:104
最近确认：e4564e5d
理由：我的判断：不能。锁超时继续执行会破坏父清单版本互斥，须在无法取得写权时停止并重读。子目录还要独占创建，防不同父变更争用。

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

## D-core-engine-102@v1 子包归属身份独立核验——ownership 不自证、活动/归档不拼接、四入口同源
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-010@v1
锚点：src/master-status.js
最近确认：e4564e5d
理由：src/master-status.js 新增 verifyChildOwnershipIdentity：以当前规范化项目身份（ctx.project / master.project）、父包 active 清单条目（id/dir）与目录位置为独立依据核对 ownership.project/parentId/childId、publishedRevision（须为 1 ≤ publishedRevision ≤ active.revision，保留合法增量修订中旧子包 publishedRevision 早于当前 active 的兼容）、roundSeq 与 deliveryRoundId（须匹配 r<roundSeq>-<8hex> 内部一致）；活动目录与归档目录并存 → identity_conflict:dir_duplicated 冲突且证据不拼接（活动目录独占证据来源，缺席才用归档目录；活动在场但缺归属 → 冲突不回落归档）；指向本父包却不在 active 清单的归属 → orphan_child_ownership。任一冲突 → identityOk=false、delivered=false、blockers 列 identity_conflict:<字段>，不计有效交付、不生成联验、不放行归档。inspectMaster 一次核验并随 summary 下发；checkAdmission/computeJointVerdict/acceptJoint/verifyJointBeforeArchive 与 complete-handlers 归档锁内重验统一消费 inspectMaster 结果（锁内不再自写子包判定）。

## D-core-engine-103@v1 子包交付路径由真实完成事实判定——flow/run 路径与 thin/thick 治理强度解耦
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-011@v1
锚点：src/master-status.js
最近确认：e4564e5d
理由：inspectChild 的 lane 不再看 tier：flow-state.yaml 子步全 done → lightweight（flow 路径真实完成，tier 无关）；否则 execute completed / execute QA 在场或进度库已有 plan/execute 阶段记录 → full（主动转完整流程）；否则 flow-state 在场 → lightweight 进行中（含自动升厚未完成，blockers 列子步未齐）；否则 undecided。自动升厚（upgrade_reason 在场、仍 flow 路径）与主动转完整流程（run 路径事实）在子包摘要 path/governance 字段区分；交付证据按路径取（flow：归档目录 + close-receipt.md + change-patch.json + 子步全 done；full：execute completed + QA pass）。

## D-core-engine-104@v1 联合验收报告结构化准入——frontmatter 绑定当前 active 与子包轮次，四件套不作联验依据
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-012@v1
锚点：src/master-status.js
最近确认：e4564e5d
理由：联验报告契约：父包变更目录（或父 QA reviewedFiles 指向）的 .md 须带 YAML frontmatter kind: joint-acceptance-report、schemaVersion: 1、parentId、revision、digest、children: [{childId, deliveryRoundId}]（覆盖全部必需子包且与当前轮次一致）、verdict: accepted|rejected（.json 同键对象等效）。collectAndAcceptJoint / acceptJoint 锁内重验 / verifyJointBeforeArchive / 归档锁内重验只认结构化绑定且与当前 active revision/digest、各子包当前 deliveryRoundId 吻合的报告为 acceptanceReportRefs；design/requirements/tasks/plan 与文件名关键词不作联验依据（四件套另记 designBasisRefs 供追溯）；无合格报告 → joint_acceptance_report_missing / _stale / _mismatch / _rejected 阻断 accepted 并打印绑定模板；不猜散文关键词、不硬编码业务/项目/框架。

## D-core-engine-105@v1 当前有效父 QA 登记同源核验——登记三件自洽、当前登记优先、证据集合派生匹配
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-013@v1
锚点：src/master-status.js
最近确认：e4564e5d
理由：src/master-status.js 新增唯一来源 resolveCurrentExecuteQa(specBase, changeName)：当前登记 = marker `current-stage-review-run-id-execute-<change>` ↔ run 目录 ↔ review.json 三者自洽。marker 在场即权威——内容须 review- 前缀、run 目录与 review.json 须在场且可解析、reviewType 须 acceptance、reviewedFiles[0] 须为 changes/<change>/design.md（审查身份归属本变更）；指向错误 / 目录丢失 / 不可解析分别 parent_qa_registration_invalid / parent_qa_registration_lost / parent_qa_corrupted 一律 fail-closed 且不回退目录扫描；marker 缺席才按目录扫描取最新且归属本变更的评审（与 Stage Review Gate 读侧同源），全无 → parent_qa_review_missing。verifyParentQaCurrent 以当前登记为准核对 joint.current（全部命中项一并列出）：当前 QA 非 pass → parent_qa_not_pass；当前登记路径 ≠ joint.parentQaRef → parent_qa_superseded（存在更新登记，旧联合结论失效须重验——即使新登记亦 pass）；同路径 SHA ≠ joint.parentQaSha256 → parent_qa_evidence_replaced。四入口同源消费：collectAndAcceptJoint（采集，改以 resolveCurrentExecuteQa 取当前登记）、verifyJointBeforeArchive（归档预检，含 archive 阶段入口准入）、verifyJointArchiveEvidence（终写锁内重验，含自愈#1/#2 恢复补注销）、acceptJoint（锁内重验）；inspectMaster 汇总下发 parentQa 与 jointQaReasons 供 checkAdmission 父级动作同判。子包证据集合派生匹配：acceptJoint 锁内 / verifyJointBeforeArchive / verifyJointArchiveEvidence 以 buildChildDeliveryEvidence 按子包真实交付身份 / 轮次 / 路径重新派生应有证据集合（轻量：归档目录 flow-state / close-receipt / change-patch / requirements / design；完整：四件套 + execute QA 评审引用或留档副本），joint 记录 childDeliveries[].evidenceRefs 逐条解析（含归档重映射与留档副本回退）后须与派生集合路径与 SHA 一一对应——缺 → child_evidence_incomplete、多出或替换 → child_evidence_unexpected；parentQaRef 须等于当前登记路径。失效与重验语义：联验后追加任何新登记（pass 或 fail）→ 旧联合结论一律失效并阻断归档，须经父包 run execute --reopen --from-step 完成确认 → --done 以当前登记重新采集落盘（history 保留旧结论）。合法归档后的子包 QA 留档副本与归档重映射按既有留档契约核验（不影响历史归档）；父 QA 当前登记核验作用于父包归档前（含手工搬目录的自愈#2——runtime 未回收，登记须在场）。不针对本地管理员任意篡改全部可信数据建立额外安全系统（marker 与评审目录可同时手造者超出威胁模型）。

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

## D-core-engine-108@v1 2026-12-17-worktree-pitfall-closeout——倒推 B 模式收编工作区四组已落盘、验证绿但未提交的修复，核对归属后分组提交收口： 1. **worktree 基线锚点显式改写**：`WorktreeMana
状态：implemented
变更：2026-12-17-worktree-pitfall-closeout
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-17-worktree-pitfall-closeout/design.md
文件：src/checkpoint.js, src/flow.js, src/index.js, src/stages/plan-postcheck.js, src/verify-postcheck.js, src/worktree.js, test/flow-done-acceptance-gate.test.mjs, test/flow-done-preflight.test.mjs, test/plan-target-files.test.mjs, test/worktree-meta-set-base.test.mjs
最近确认：4f3b24e863e49c8e144303f9c63f79eab1c815e1
理由：倒推 B 模式收编工作区四组已落盘、验证绿但未提交的修复，核对归属后分组提交收口： 1. **worktree 基线锚点显式改写**：`WorktreeManager.setBase`（src/worktree.js）+ `sillyspec worktree meta <change-name> --set-base <rev>`（src/index.js）——code-first 场景 baseHash 记成 execute 启动时刻导致 evidence 假阴性，官方命令替代手改 meta.json；写前 `.bak-set-base-<ts>` 备份、原子写、祖先护栏 fail-closed。 2. **flow done 首跑双阻断现成命令与合并处置序列**：src/flow.js 的 dirty-gap 出路附 `pathspec=缺口全集` 的 git add / git commit 命令（≤20 文件；>20 退回文字指引），dirty-gap 与 acceptance 同现时追加「先提交交付面 → 验收三选一 → 带 flag 重跑」序列。 3. **verify 跳过回执未实测警示 + checkpoint NUL 文本化**：src/verify-postcheck.js 把「⚠️ 未实测…测试未跑≠测试通过」并入 skipped / evidence-auto 的 reason 首句（flow.js 回执只取首句）；src/checkpoint.js 4 处真实 NUL 分隔符字节改为 `'\u0000'` 转义文本（字符串值不变，git 恢复按文本处理）。 4. **TaskCard target_files 引号剥除与测试修复**：src/stages/plan-postcheck.js 的 `parseTargetFiles` 剥除 YAML 合法首尾对称 `'` / `"` 包裹后按裸路径判定（反引号/内部/不对称引号仍 invalid）；test/plan-target-files.test.mjs 移除 verify 退役后失效的 gates 导入与 D 段、B2 改为内部引号非法样例，文件恢复可加载且 75/75 通过。 不触碰：CLAUDE.md 的版本横幅修改与 `.claude/commands` / `.codex` / `.opencode` 未跟踪目录（非本轮修复面，留待属主/他侧会话处理）。

## D-worktree-016@v2 parent_active（本目录是 MASTER 父包）判 ordinary 带父包标注——修正 v1 故障面措辞（supersedes: D-001@v1 故障面）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-001@v2
锚点：src/worktree-delivery-routing.js:resolveDeliveryRouting
最近确认：81c1ea7c
理由：**用户裁决（2026-12-19 plan 执行前确认门 AskUserQuestion「D-001@v2 裁决边界」：接受 parent_active→ordinary）**——判 ordinary，next 注明「MASTER 父包自身变更，走普通交付契约」。理由（主代理提出、用户过目确认）：① 父包不是被集成编排的对象——集成分支 `sillyspec/master/<parentId>` 是子包交付目标，父包自身若有代码交付，默认分支是其唯一合法目标；② 判 defect 会使 `apply --target-branch`（not_managed_child 拒）与普通 apply（defect 拒）双拒成死路，父包代码交付无任何通道；③ 既有先例 childFlowLaneAdmission 对 `kind !== 'child'` 放行（src/master-status.js:1469）。**其余非子包受管形态**（mixed_role / child_ownership_corrupted / child_ownership_unreadable / approval_without_master / parent_relation_lost / joint_without_master / master_corrupted / master_unreadable / approvals_unreadable）仍一律 defect——v1 故障面该部分不变；v1 故障面中「parent_active 一律 defect」措辞作废。
故障面：若子包目录被误植入 master.json 洗白为父包——identifyManagedRelation 判 mixed_role（目录同时持 ownership，src/master-manifest.js:190）→ defect 兜住；父包目录被删 master.json 后残留 approvals → approval_without_master → defect。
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

## D-core-engine-109@v1 2026-12-20-bootstrap-binding-base-field——只改 `src/master-cli.js` 四处 + 单测：① `evaluateBindingEvidence` 两条绑定写入（manifest+conte
状态：implemented
变更：2026-12-20-bootstrap-binding-base-field
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-20-bootstrap-binding-base-field/design.md
文件：src/master-cli.js, test/master-cli-branch.test.mjs
最近确认：723daf070999121793bcb38c8c7ee31cc7d5220a
理由：只改 `src/master-cli.js` 四处 + 单测：① `evaluateBindingEvidence` 两条绑定写入（manifest+content / change-patch-head）补 `base: defHead`；② `computeAttestFlow` 的 user-attest 绑定补 `base: defHead`；③ `revalidateExistingBinding` 对存量无 `base` 的绑定在重验通过时回填 `base: defHead`（新增局部 `withBase`，已带 base 的原样保留）。选这个方案而不是改 T2 合入门放宽校验：合入门按「绑定 base 为默认分支 HEAD 祖先」判 stale 是 D-032/D-033 的证据契约（绑定随 base 推进而失效），放宽会让 bootstrap 子包在 main 改写后仍放行；缺的是 T1 写入侧字段，补齐即与合入门契约对齐。真实缺陷来源：MASTER `2026-12-16-master-subchange-orchestration` 首次真实走到「第 0 批自举子包 + merge-to-main」，被 `round_delivery_bootstrap_base_stale`（P1/T1/T2）挡住；T2 E2E 只覆盖 integrated 子包。

## D-core-engine-110@v1 新发号 D 号与 FR 号同时切换为确定性短哈希，存量数字号零触碰、读侧双形态
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-002@v1
锚点：src/decision-distill.js:879
最近确认：384b36bb
理由：我的判断（收尾一轮用户未答，按推荐项落盘，用户可否决）：D 与 FR 两个发号器同时替换为基于 (changeName, localId) 的确定性短哈希；存量条目保留数字号不迁移；全部读侧正则改双形态 `-(?:\d+|[a-z0-9]{6,8})`。依据：两套发号器同病（本机扫描 max+1），只切其一会把 FR 撞号原样留下；全库无按全局号尾段数值排序的比较器，切哈希不破坏时序语义；域/尾段分界在 base36 下无歧义（尾字符集不含 `-`）。
故障面：漏改任一静默失配正则则新号条目在对应消费面「隐身」且无报错（图谱边 / doctor 计数 / repair-paths 扫描）；以「双形态正则单一源派生 + 每处受阻点带新号正例」兜底
退役判据：若未来引入中心发号服务（总纲 §6 当前明确不做），本地哈希发号可退役

## D-setup-008@v1 merge driver 随本包发布即生效，独立记录新写入受 flag 门控等 P4
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-003@v1
锚点：src/flow-parity.js:161
最近确认：384b36bb
理由：我的判断（收尾一轮用户未答，按推荐项落盘，用户可否决）：merge driver 不受 P4 门控，随本包发布即生效（`.gitattributes` 进仓 + setup/init 写本地 `git config merge.<name>.driver` + doctor 检查注册状态）；只有「独立记录新写入」受 feature flag 门控等 P4。依据：总纲 MASTER §4 把开启对象限定为「C2/C3 新写入」；merge driver 只改本地 `git merge` 行为、不经平台同步、无跨端契约面，对存量聚合文件是纯改善。
故障面：driver 未在某台机器注册时该机 merge 仍走默认文本合并出冲突——以 doctor 检查 + setup 幂等写入 + .gitattributes 进仓兜底
退役判据：独立记录写入全面启用、共享聚合文件退化为纯派生视图后，merge driver 可退役

## D-core-engine-111@v1 写入结构与合并策略——方案 B：共享聚合文件为真源 + 条目级 Git merge driver
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-005@v1
锚点：src/decision-distill.js:404
最近确认：384b36bb
理由：用户选定方案 B：knowledge/decisions/<域>.md 与 knowledge/fr/<域>.md 仍是唯一真源；merge driver 以条目节段为原子单位做三方并集；哈希号保证多机新增永不撞号，故并集无歧义；INDEX 路由行从条目集重建；*.changelog.md 按变更名去重并集。「独立记录」裁决为逻辑独立：条目 UID 全局唯一、以条目为独立写入单元、多机独立新增互不覆盖。演进路径单向平滑——B 的条目并集逻辑在物理独立方案下仍是过渡期必需，后续若需物理独立可增量演进。
故障面：driver 注册是本地 git config、不随仓传播——未注册机器 merge 退回默认文本合并出冲突；以 .gitattributes 进仓 + setup/init 幂等写 config + doctor 报告未注册兜底
退役判据：若未来落地 records/entries 物理独立层，共享聚合文件退化为派生视图，条目级 driver 可退役

## D-core-engine-112@v1 落选——记录层 + 派生视图（方案 A）
状态：rejected
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-006@v1
锚点：未记录
最近确认：384b36bb
理由：落选方案 A：新写入落 knowledge/records/<changeName>.jsonl（一变更一文件），聚合 md 退化为可重建派生视图，driver 对视图文件重跑单文件 rebuild。
否决理由：改动面最大（≈10-12 文件 + 四类视图生成器）；records 与 legacy md 双真源期读侧须合并两源；P3 需新增 jsonl ingest 路径——而用户痛点（撞号 + 合并冲突）在 B 下已全覆盖，A 的增量收益（写入不碰共享文件）当前不需要。
复潮条件：出现 B 无法消解的合并形态（同 UID 条目两机高频真矛盾，或聚合文件体积致 driver 解析成为瓶颈），或平台侧明确要求机器可读条目真源（P3 不愿解析 md）时，可重议 A。

## D-core-engine-113@v1 落选——一条目一文件（方案 C）
状态：rejected
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-007@v1
锚点：未记录
最近确认：384b36bb
理由：落选方案 C：每条目一个 knowledge/entries/<kind>/<uid>.md，聚合 md 全部由 rebuild 生成，driver 只处理 INDEX/changelog。
否决理由：文件数爆炸（本仓决策 600+/FR 1400+，平台仓更多）——git status / scan / INDEX 重建 / Windows 杀软扫描成本断崖；条目文件 rename/delete 的 git 合并语义需额外处理；与现有读侧完全断裂。
复潮条件：知识库条目量级下降两个数量级，或 git/文件系统对小文件海量目录的成本不再是问题时，可重议 C。

## D-core-engine-114@v1 哈希发号受 mint_scheme 开关控制且缺省 numeric，双形态读侧常开
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-008@v1
锚点：src/config-schema.js:100
最近确认：384b36bb
理由：我的判断（Step 5 设计确认轮用户已过目并选「确认」）：哈希发号受 local.yaml 新键 knowledge.mint_scheme（numeric | hash）控制，缺省 numeric 即现状行为；双形态读侧（正则接受哈希尾）不受开关控制、随 T5 发布常开。依据：总纲规定 C2/C3 新写入由 P4 试点后开启；平台仓 7 处受阻正则归 P3 尚未落地，P3 前发哈希号会使新条目在平台检索隐身；读侧常开使别机合并来的哈希号条目本机可读并为 P4 预置。
故障面：用户误以为升级后即不再撞号——numeric 缺省下撞号仍可能，只是由 merge driver 把静默丢失变为显式冲突标记；以 doctor 提示「mint_scheme=numeric，哈希发号未启用（待 P4）」缓解
退役判据：P4 试点通过后缺省翻为 hash，开关可退役

## D-core-engine-115@v1 哈希取 8 位小写 base36；driver 命令串用绝对路径 node + bin
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-009@v1
锚点：bin/sillyspec.js:2
最近确认：384b36bb
理由：我的判断（Step 5 设计确认轮用户已过目并选「确认」）：hash = base36(sha256(changeName '\0' kind '\0' localNumber)) 前 8 位小写（36^8≈2.8e12，万条内碰撞概率 <2e-5），写前全域在场查重兜底；driver 命令串写 node "<bin 绝对路径>" merge-driver <kind> %O %A %B %P，bin 路径由运行中 CLI 的入口推导，setup/init 每次幂等刷新以跟随升级；正则尾段 [a-z0-9]{6,8} 兼容 6-8 位，存量 3 位数字走数字分支。
故障面：极小概率哈希碰撞——写前查重使蒸馏子步报错而非静默重号，doctor 可见
退役判据：若中心发号服务落地（总纲 §6 当前明确不做），本地哈希可退役

## D-core-engine-116@v1 全局号正则编号结束边界 (?![a-z0-9]) 为硬约束
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-014@v1
锚点：src/fr-index.js:211
最近确认：384b36bb
理由：用户审查裁决：所有全局号正则（节头与全匹配校验）在编号后强制负向前瞻 (?![a-z0-9]) 作为结束边界；决策侧因 @v 锚定本就安全，前瞻加上作防御；存量数字号（后接空格 / 行尾 / @v）零影响。task-01 单测加数字开头哈希的完整解析断言，task-02 总闸改引后同款复验。
故障面：其他消费方（平台仓 P3 七处正则）若照抄无边界形态会复现同一截断——契约主本知识条目章 MUST 写明结束边界为文法硬约束，跨仓待办同步 P3
退役判据：契约 v1-locked 后文法由契约主本治理

## D-core-engine-117@v2 FR 局部号来源统一为 extractFrLocalId——原编号字段 → 全文锚 → null（取代 v1）
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-013@v2
锚点：src/fr-index.js:454
最近确认：384b36bb
理由：用户二次复核裁决：src/knowledge-id.js 导出纯函数 extractFrLocalId(entry) 作唯一提取规则——优先「原编号」字段 → 否则「全文：」锚的 #FR-NN → 均无返回 null；task-03（identity_drift 判定）/ task-06（检出）/ task-07（局部号进 mintHashId）MUST 一律经此函数、MUST NOT 各自解析；返回 null 的段不可自动迁移（manual）。v1 的身份定义 / 幂等改键 / identity_drift 单列全部沿用。
supersedes：D-013@v1
故障面：未来若 fr-index 开始写「原编号」字段，优先级规则自动生效；若「全文：」锚格式变化（如归档目录改名）提取失效返回 null → 退化为 manual 不写盘，doctor 可见
退役判据：契约 v1-locked 后 FR 身份与局部号来源由契约主本定义

## D-core-engine-118@v4 撞号修复执行期三边界——N 方撞号 / 按文件原子 / 目标号占用 manual；crossedWithDrift 字段契约统一（取代 v3）
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-011@v4
锚点：src/decision-renumber.js:125
最近确认：384b36bb
理由：用户三次复核裁决：①N 方语义——保留方唯一（恰好一方被引用 → 该方；全部无引用 → 变更名字典序最小），其余 N-1 方各迁哈希号（每方独立 op）；≥2 方被引用 / 任一引用归属不明 / 任一方 crossedWithDrift / fanout 多文件 / 局部号 null → 整组 manual；检出口径 sections 全量输出不截断。②原子单位改为文件——同文件多 op 在内存顺序应用后合并为恰一次 writeAtomicSync（沿用 applyRenumberPlan 现有按文件汇总形态 src/decision-renumber.js:125-135）；指纹校验按文件在写前做一次；跨文件中途失败（A 写成 B 失败）重跑时 planRenumber 重扫、A 已迁移不再出 op、B 自然收敛（幂等）。③目标号写前全域在场查重命中 → 该 op 标 manual，MUST NOT 覆盖也 MUST NOT 二次撞号；manual 按 op 独立判定、不拖累同文件其余 op。④字段名契约统一：内部与 --json 输出键一律 camelCase crossedWithDrift（与 sameChangeConflicts / identityDrift 同风格），crossed_with_drift 仅作人类可读原因码文案；生产者与消费者读写同一键。⑤自动覆盖率以 task-06 引用扫描器对真实数据的正式结果为准（初筛 65/106 组无正文引用无交叉，可能可自动迁移），MUST NOT 以未验证的「多数落 manual」为设计前提。v3 的保守裁决 / 不改写引用 / 交叉优先级 / fanout manual 全部沿用。
supersedes：D-011@v3
故障面：同文件多 op 中某个 op 因目标号占用落 manual 时，其余 op 仍可自动执行（manual 按 op 判定、写入按文件合并）——计划输出须逐 op 标注 manual 原因，避免一个 manual op 把整文件拖成全 manual 或反之漏写；N 方组中部分方 fanout 部分方单文件时整组 manual（任一方 fanout 即整组），不接受部分迁移
退役判据：契约 v1-locked 后新号永不撞号、存量撞号清理完毕，口径随修复工具一并冻结

## D-core-engine-119@v1 执行期裁决——knowledge-graph FR supersedes 边改为节点建齐后补挂（既有静默丢边缺陷）
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-015@v1
锚点：src/knowledge-graph.js:254
最近确认：384b36bb
理由：我的判断（非破坏性局部裁决，不越界不推翻决策）：修——knowledge-graph.js 在 task-02 allowed_paths 内，且与 D-012「无损贯穿标准」直接冲突（静默丢边 = 静默丢失取代关系）。最小修复：FR 节点先全量 addNode（幂等）再进边循环，与决策面「边统一在节点面建齐后补挂」同口径（源码既有注释 2026-10-14-supersedes-mislink-and-change-display）。
故障面：若未来有边型依赖「节点按行序逐步出现」的假设（当前无）会受影响——节点注册与边挂接分离是更严格的形态，不引入新假设
退役判据：图构建重构为两阶段（节点面 / 边面）统一实现时，本修补自然并入

## D-core-engine-120@v3 撞号 / 同侧重复仅「合并引入或改动」才记冲突——base 预存且两侧未动的组逐字透传（取代 v2）
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-012@v3
锚点：src/merge-driver.js:101
最近确认：384b36bb
理由：执行期裁决（独立复核 B-1，非破坏性局部细化、不推翻无损不变量）：冲突判定改为「仅合并引入或改动」——dup-global 组全部成员两侧均等于 base（unchanged）→ 逐字透传不记冲突；same-side-dup 组 base 已预存且 ours / theirs 字节集均等于 base → 逐字透传不记冲突；任一侧引入 / 改动（字节集 ≠ base）才记冲突并闭合标记。无损不变量不变：任何组都不归约、不择一。检出职责不变：预存撞号仍由 doctor / knowledge validate 报出（task-06），修复归 renumber --duplicates 人工触发。v2 的身份键 / 同侧检测 / 删除三态全部沿用。
supersedes：D-012@v2
故障面：预存撞号文件在 git 层面 merge 零冲突后，撞号仍留在库中——感知面只剩 doctor / validate 的 WARNING 与 CI validate 的 error（本仓 0 组、平台仓接入时 126 组恒红直到 renumber 清理）；接受：这是「修复归人工工具」的既定分工，driver 不越权修数据。运营面（增量复审 ③-2）：任何触碰撞号组成员的写入（含 renumber 前给撞号旧条目补 superseded_by）都让该文件本次 merge 记 dup-global 冲突 exit 1——这是「合并改动撞号组」的预期告警，清理路径仍是 renumber --duplicates（task-07），driver 不按 o==t 放宽（双侧同改一致仍记冲突，保守方向，复审 ③-3）
退役判据：同 D-012@v2

## D-core-engine-121@v1 执行期裁决——driver 输出形态：ours 原序骨架 + theirs 新增按键追加，冲突组按首个成员位置就地展开（补登记）
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-016@v1
锚点：src/merge-driver.js:194
最近确认：384b36bb
理由：执行期裁决（补登记，非新决策）：输出形态 = preamble 取 ours；ours 段保持原文件顺序为骨架；theirs 新增段按 design 排序键（变更名 / number 字典序 + version 升序，localeCompare 'en'）追加；冲突组（modify / add-add / delete-modify / same-side-dup / dup-global）在 ours 骨架中首个成员位置就地展开并包条目外标记，整组只输出一次；ours 骨架无成员的冲突组（双侧新增撞号等）追加在骨架末尾。排序键只约束「新增段追加序」，MUST NOT 重排既有行。复审 ③-4 返修：dup-global 组成员从 kept 移出后旧实现落空到末尾，改为经 dupGlobalMemberKeys 在骨架循环按首个成员位置展开并标记全部成员 emitted。
故障面：就地展开以 ours 骨架中首个出现的成员定位——theirs 侧修改导致的 dup-global 组若 ours 版本仍在骨架中，标记块落在 ours 版本原位（预期：冲突在该条目位置可见）；全 theirs 侧成员（ours 无该 key）的组落末尾。两种位置均经 conflicts[] 的 key 可定位，不影响无损不变量
退役判据：若未来 driver 改为「按 design 排序键全量重排」且有噪音 diff 的实测容忍依据，本裁决随之退役

## D-core-engine-122@v1 Wave 3 复核返修杂项——标记闭合与来源侧、FR 版本空串、mintHashId 整匹配 fail-closed、readMintScheme 剥引号、引用扫描边界、task-07 可测缝 DI、删除矩阵适用预存同侧重复组
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-017@v1
锚点：src/merge-driver.js:148
最近确认：384b36bb
理由：执行期裁决（逐条）：①renderDup 标记三元组恒闭合（单侧组也输出 <<<<<<< ours / ======= / >>>>>>> theirs）；②kept 记录来源侧（ours / theirs），dup-global 按来源侧分组渲染；③findDuplicateGlobalIds 分组键与 version 对非有限版本输出空串，doctor / validate 不拼 @v；④mintHashId 局部号整匹配（可选前缀 + 数字 + 可选 @v），尾随垃圾抛错；⑤readMintScheme 剥 YAML 引号；⑥scanGlobalIdRefs lookbehind 允许 - / ← 紧贴前缀、注释改准、绑定块只在行首新字段标签（非 row/tests/status 等块内字段）退出；⑦task-07 可测缝用依赖注入：planRenumber(knowledgeRoot, { duplicateOnly, mint = mintHashId }) 与 cmdRenumber 的 --apply 走 opts.write（缺省 writeAtomicSync）——单测以注入计数器断言「每文件恰一次写」与 mock 同值哈希，不 monkeypatch ESM 导出；⑧task-07 rehash op 的 FR fromId 为纯号 FR-x-N（无 @v），决策为 D-x-N@vN；⑨删除矩阵对 base 预存同侧重复组同样适用——一侧 / 双侧整组删除且对侧字节集 == base → 取删除（sideDupDeletedKeys：不输出、不进 oMap / tMap，避免 theirs 预存条目泄漏为「新增」或 ours 预存条目复活），对侧有改动仍走冲突分支保留修改方。
故障面：注入口（mint / write）若被生产调用方误传自定义实现会绕过确定性发号或原子写——CLI 入口 MUST 不暴露这两个参数（仅单测经函数直调注入），命令行无对应 flag
退役判据：task-07 落地后若引入通用 DI 测试基建（如 node:test mock.module 可用），注入口可收敛到基建统一形态

## D-core-engine-123@v1 Wave 3 第二轮独立复核返修——同侧重复组部分删除 / 引用扫描跨 kind 与读失败 fail-closed / validate 退出码 / driver 读失败与零改动逐字透传 / FR 无锚身份不明
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-018@v1
锚点：src/merge-driver.js:1
最近确认：384b36bb
理由：用户裁决（不重新选型、不扩大业务范围）：①同侧重复先收集三侧重复键全集（任一侧 ≥2），再读取每侧完整成员（含仅剩一条）；删除矩阵对预存重复组适用（对侧未动且本侧为 base 子多重集 → 取删除并保留存活成员；双侧结果一致 → 取 ours），其余冲突 same-side-dup 两侧完整成员成对保留、标记恒闭合；合并引入重复仍冲突不归约；三侧字节相同 → 零改动逐字透传原样返回（保留 CRLF/空行/尾空白，decision/fr/index 三 kind 同口径）。②scanGlobalIdRefs 对任意 kind 均扫 decisions / fr / INDEX（跨 kind 引用契约面），文件读取失败包装后抛错（fail-closed），validate 将扫描异常记 error 不放行；维护「读取失败不可作 refs=[] 的安全依据」。③cmdValidate errors 非空时 process.exitCode = 1（CI 实际阻断），warning 不设退出码。④runMergeDriver 任一 %O/%A/%B 读失败返回 255 且不写 %A、不创建文件。⑤fr-index 移除无锚存量按标题兜底的幂等键——局部号不可提取的同变更条目显式 warning（身份不明）、按未索引处理；同标题不同局部号必须索引。⑥decision-global-id-epoch 旧源码字面量断言改为导出 detectDecisionDrift 的行为断言（局部/全局/CJK 域/哈希尾 4 条计数、越界号不计）。
故障面：fr-index 无锚存量按未索引处理后重跑会再发一次号（显式 warning 提示补「全文：」锚或人工核对）——已接受为「不静默判已索引」的代价；读失败改为抛错后 doctor 撞号维度 catch 降级为 skipped（fail-soft 披露），validate 走 error fail-closed
退役判据：同 D-012@v2 / D-013@v2；无锚存量按统一规则补锚后由契约主本接管

## D-core-engine-124@v1 第二轮复核收尾——全局撞号检测覆盖同侧重复存活成员 / validate 全失败出口统一退出码 / 部分删除存活成员保留原始位置
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-019@v1
锚点：src/merge-driver.js:169
最近确认：384b36bb
理由：①全局撞号检测候选集从 kept 扩展为「最终存活成员全集」——kept + sideDupPass 存活（O 成员，unchanged=true）+ sideDupKeep 存活（存活成员，unchanged=true）；按裸号聚合后照 D-012@v3 判定（成员 changes ≥2 且非全员 unchanged 才冲突）；存活成员参与冲突时整组在首个成员位置就地展开一次，标记闭合、全部有效记录保留；全员 unchanged 的预存撞号仍透传不冲突。②cmdValidate 统一失败出口：spec_dir_missing / knowledge_dir_missing / errors 非空均设 process.exitCode=1，纯 warning 保持 0；仅 CLI 入口（cmdKnowledge 注入 `__cli: true`）设退出码，函数直调不污染宿主进程（保护既有 in-process 测试）。③部分删除的 keep 存活成员按字节多重集在 O 骨架逐位输出（每个存活成员保留自己的原始位置，不集中挪到首成员位置；keep 存活 ⊆ O 多重集恒成立）；透传成员本就按 O 原序输出。
故障面：存活成员参与 dup-global 时冲突组整体移动到 ours 骨架首个成员位置（D-016 既有口径）；keep 存活成员 ⊆ O 多重集依赖分支前提，若未来放宽 keep 来源需重审 O 原位输出；`__cli` 注入仅在 cmdKnowledge 'validate' 分发点，直接 import cmdValidate 的调用方（测试）不设进程退出码
退役判据：同 D-012@v2 / D-016@v1

## D-core-engine-125@v1 执行期裁决——sillyspec-knowledge 单 driver 两 kind 经 %P 路径分派；setup 非交互形态也安装 driver
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-020@v1
锚点：src/merge-driver-install.js:1
最近确认：384b36bb
理由：执行期裁决（非破坏性、不改 design 方案 B 边界）：①配置三条 driver——sillyspec-knowledge（kind=knowledge）、sillyspec-index（kind=index）、sillyspec-changelog（kind=changelog）；CLI `sillyspec merge-driver knowledge %O %A %B %P` 在 index.js 入口按 %P 路径分派（含 /fr/ → fr，含 /decisions/ → decision；路径不可用回退读 %A 首段节头 `## FR-` / `## D-`）；不改 merge-driver.js 核心逻辑（task-05 约束）。②installMergeDriver 幂等：.gitattributes 已存在规则行跳过不改既有行、git config 值相同不重写（重复运行 `.gitattributes` 与 `.git/config` 字节零 diff）；非 git 仓返回 skipped=not_git_repo fail-soft。③cmdSetup 在 --list 之外、TTY 判定之前调用 installMergeDriver（非交互 --json 输出含 mergeDriver 状态）；doInstall 在 skills 复制前调用（noSkills/platformMode 也执行，错误不阻断 init）。
故障面：%P 路径分派依赖 git 传路径（含 fr/ 或 decisions/ 目录名）；若未来 knowledge 文件名脱离该目录结构，回退读 %A 首段节头仍可判定（FR-/D-）；非交互 setup 输出 JSON 新增 mergeDriver 字段（向后兼容追加）
退役判据：若 gitattributes 改为分别为 decision 与 fr 配独立 driver 名（需 design 修订），本分派裁决随之退役

## D-core-engine-126@v1 task-07 执行期遗留裁决——引用归属字面口径 / 全 null 变更名组 manual / --apply 写前 TOCTOU 再查；目标号保留域前缀
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-021@v1
锚点：src/decision-renumber.js:190
最近确认：384b36bb
理由：①引用归属按 D-011@v4 字面：引用行含变更名限定（changeQualified）且指向成员 → 归属该成员；限定指向非成员 → 归属不明；无限定行仅当引用方自身变更名（inChange）等于被指方某成员变更才可判定，否则归属不明（平台真实 `superseded_by：FR-backend-156` 所在条目变更 2026-09-26-… 不在成员中 → 归属不明 → 整组 manual）；任一归属不明或 ≥2 方被引用 → 整组 manual 并附 refs / 建议改写清单。②全 null 变更名重复组无保留方（变更名为空者恒为被撞）→ 整组 manual（reason all_null_change）；部分 null 组保留方从非空变更名字典序最小者选，null 成员恒迁移并以 change='unknown' 进 mintHashId。③--apply 在写前重新 collectExistingNumbers 全域查重，任一自动 op 的 toNumber 已被占用 → 整轮拒写（TOCTOU，不覆盖不二次撞号）；同批次 toNumber 互撞后者 manual（与已在场同用 reason target_occupied，message 区分「已在场」/「同批次 toNumber 互撞」）。④rehash toNumber = 域前缀 + mintHashId(change||'unknown', kind, parseInt(localId))（D-core-11@v1 → D-core-<hash>；FR-x-001 → FR-x-<hash>）；从原号取域前缀保留。⑤目标号与 fromId 纯号相同（真哈希碰撞）→ manual reason hash_collision；局部号 null / 交叉漂移 / fanout / 全 null 组级 manual 原因码固定。
故障面：inChange 等值归属在同变更多成员场景仍保守（min 成员唯一由 qualifier 区分）；--apply TOCTOU 再查为整轮拒写而非逐 op 降级（重跑重算计划即可）；非重复组（sameChangeConflicts / 撞号外的 drift）不在 duplicateOnly 修复范围
退役判据：契约 v1-locked 后修复工具口径随契约冻结；若引入中心发号服务（当前不做），hash 目标号形态随之退役

## D-setup-009@v1 Wave 4~6 独立复核返修——mint_scheme 补 local.yaml.example；merge_driver_registered 对未启用知识库面仓跳过；file-lifecycle 正文落地
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-023@v1
锚点：src/doctor-diagnostics.js:2638
最近确认：384b36bb
理由：①renderExample 的 # knowledge: 段补 # mint_scheme: numeric 示例行（含 knowledge 首段 + mint_scheme 末段 token），config-schema 套件回绿；②detectMergeDriverRegistered 对「未启用知识库面」的仓（无 .sillyspec/knowledge、无 merge=sillyspec-* 规则、无 merge.sillyspec-*.driver 配置三者皆无）跳过不告警（pass:true, skipped:true），有知识库面或已有任一配置/规则才做三查并给 setup 指引——保护全新/临时仓 doctor exit 0 契约；merge-driver-install 测试医生用例补建 .sillyspec/knowledge 并加 fresh git 仓 skip 断言；③file-lifecycle.md 正文补「知识库多机协作文件与子命令」节（.gitattributes / merge driver 退出码 / doctor 三查 / mint_scheme / 三新子命令）。
故障面：已有 .sillyspec/knowledge 但从未运行 setup 的仓仍报 WARNING（预期——正是需 setup 指引的目标仓）；全员未装且无 knowledge 的仓 doctor 保持退出 0（原契约）
退役判据：若 doctor 退出码契约改为 warning 也退 1（全仓级变更），本跳过口径重审

## D-core-engine-127@v1 2026-12-21-master-joint-gate-zero-children——联验报告契约的三处口径互斥是死锁根因：`parseJointAcceptanceReport`（`src/master-status.js`）要求 `child
状态：implemented
变更：2026-12-21-master-joint-gate-zero-children
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-21-master-joint-gate-zero-children/design.md
文件：docs/sillyspec/file-lifecycle.md, src/master-status.js, test/_master-test-helpers.mjs, test/master-evidence.test.mjs
最近确认：a1773b013028c8e5d217fa20b4ab7a3708e84c7d
理由：联验报告契约的三处口径互斥是死锁根因：`parseJointAcceptanceReport`（`src/master-status.js`）要求 `children` 为**非空**数组，`jointReportBindingIssues` 对零必需子包的父包又把任何子包条目判 `children_extra`，而缺报告时打印的 `jointReportBindingTemplate` 对零子包父包渲染裸 `children:`（YAML null）——single-change-with-triage 父包无论怎么写报告都过不了 `collectJointOnExecuteDone`。 修法只放开「空数组」这一个形态，不动绑定语义：① 解析侧 `children` 须为数组，`[]` 合法，null / 非数组仍拒（须显式写出）；条目结构校验不变。② 模板对零必需子包输出 `children: []`，照抄即可通过（非零子包父包仍逐条列出 childId/deliveryRoundId）。③ 绑定侧不改：必需子包缺失 → `children_missing`，多余条目 → `children_extra`——即零子包父包伪造子包仍被拒，有子包父包漏写仍被拒；`computeJointVerdict` / `verifyJointBeforeArchive` 对 `required=0` 的计数与四元组核验本就成立，零改动。测试助手 `jointReportMd` 同步支持空列表，契约文档 `docs/sillyspec/file-lifecycle.md` 联验报告条目补「零子包父包为 `children: []`」。

## D-core-engine-128@v2 证据块 summary 恒非空——viable=false 亦须写不可行原因（supersedes D-001@v1）
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-001@v2
锚点：NEW:src/delivery-architecture.js
最近确认：edf12512
理由：我的判断（采纳 Design Grill 独立审查追问 2 / gap 2）：不允许——summary 恒非空。`viable=true` 写拆分收益 + 保持单变更的具体问题，`viable=false` 写不可行原因。理由：R-03/R-09「Agent 把 viable 写 false 规避 MASTER 备选展示」是本设计最大绕过口之一，强制写不可行原因给独立审查一个结构化抓手，成本仅一个非空校验。D-001@v1 其余字段契约不变。
supersedes：D-001@v1
故障面：Agent 在 summary 写空话敷衍不可行原因——审查条目「viable=false 须属实」对照原始来源复核 + 盲测统计
退役判据：同 D-001@v1

## D-core-engine-129@v1 实现方案选 B——延期四分类结构化（底座 D + deferrals[]）
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-006@v1
锚点：NEW:src/delivery-architecture.js
最近确认：edf12512
理由：用户选 B。底座 D：证据块 4 字段（D-001）+ `ensureDeliveryPendingQuestion` 挂起分支校验（D-004）+ `renderDeliveryBoundaryBlock` 与挂起输出追加 MASTER 备选块（D-002）+ `brainstorm.js:51-57` 重写为五步分离 + 审查清单三处（brainstorm checklist / flow SCOPE_ITEM_L1/L2）新增第三方向「延期绕过」+ `master-acceptance.md` adr 节（D-005）。在此之上 `architectureAssessment.deferrals[]`：每个 deferred item 一条 `{ itemId, kind ∈ committed-followup | excluded | optional-vision | data-dependent, trigger }`；deferrals[] 不进 manifest/digest。
故障面：Agent 误填 kind 规避 committed 义务（把承诺写成 optional-vision）——审查新方向对照原始来源核查 kind 判定 + 盲测统计误判率
退役判据：盲测连续两轮 kind 零误判且审查从不依赖 deferrals → 可降为 advisory

## D-core-engine-130@v1 MASTER 备选展示留痕三态持久化到 decisions[] 与 revisions[]
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-011@v1
锚点：src/delivery-boundary.js:505
最近确认：edf12512
理由：用户发现（P1-3）。裁决：`approveDelivery` step1 的 approved decision 与 step3 的 revisions 条目均持久化三字段——`masterAlternativeShown`（CLI 是否已渲染备选块：可核验，由 CLI 写入）/ `masterAlternativeSummary` / `masterAlternativeCardPresented`（Agent 是否在真实用户确认卡展示：Agent 自述、不可核验，缺省 null）。三态事实：`cli_rendered`（shown=true）/ `agent_card_claimed`（cardPresented=true，自述）/ `not_shown`（shown≠true）。design 诚实写明「CLI 打印 ≠ 用户看见」边界。轻量道 `thin_approved` decision 同记三字段（autopilot 无确认卡 → cardPresented=null 且 reason 注明 channel）。
故障面：Agent 虚报 cardPresented=true——审查项对不可核验字段标 cannot_verify 不采信；盲测 adr-07 要求落盘确认卡原文作外部证据（D-013@v1）
退役判据：无

## D-core-engine-131@v1 viable 严格 boolean + required/viable 语义一致性校验
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-012@v1
锚点：NEW:src/delivery-architecture.js
最近确认：edf12512
理由：用户发现（P2-1）。裁决：`viable` 缺失 / null / 非 boolean 一律 `master_alternative_invalid`（与 summary 空同码）；`masterNecessity.required === true && masterAlternative.viable === false` → 新错误码 `master_alternative_contradiction`（Agent 判 MASTER 必要却声明备选不可行，须二选一）。D-001@v2 其余契约不变。
退役判据：无

## D-cli-entry-079@v1 Git 路径解析统一采用 NUL 分隔机器输出（中文/空格/特殊字符/重命名/删除；P0-1 r3）
状态：implemented
变更：2026-12-21-micro-spec-core
原编号：D-042@v1
锚点：src/git-helper.js:378
最近确认：3ab6876d
理由：统一改读 NUL 分隔机器输出，不再解析默认 porcelain 的行内引号/八进制转义。src/git-helper.js 新增 `parseGitStatusZ(text)`（处理 `status --porcelain=v1 -z --untracked-files=all` 的 `XY path\0[orig\0]`，rename/copy 取新路径并保留旧路径，原样保留空格/引号/中文/换行，不 trim）、`readGitStatusZ(cwd)` 与 `readGitNameOnlyZ(cwd,args)`（`diff --name-only -z` 等）；computeCodeDirtyFace、flow changedFilesSinceBaseline / filterPreChangeUntracked / flow diff / freeze dirty split、flow-parity collectFreezeFiles / collectDeletedFace、verify-postcheck resolveVerifyChangedFiles / diff / status 面、archive-quality-scan 指纹与脏内容键、foreign-declared getMainDirtySet 统一迁移。反例：解析器单元（中文/空格/引号/rename/delete）、computeCodeDirtyFace 重命名/删除/内容漂移、中文文件真实 CLI --freeze-dirty 收口与补丁重放、断点二次修改重验重建补丁。
故障面：中文路径在默认 core.quotepath 下变成八进制转义→stat 失败标 deleted→dirtyFaceHash 恒值；--freeze-dirty 补丁或二次修改重验与验证工作区不一致。
退役判据：若后续统一以 Git 对象库/内容寻址直接采集变更面且不解析 porcelain 文本，本条收编为统一采集层契约。

## D-core-engine-132@v1 2026-12-23-execute-closeout-friction-fixes——三处摩擦都出在 execute 收口链上，各自用最小改动修： - **① 联验报告缺失只给模板不给落点**：`src/master-status.js` 在 `
状态：implemented
变更：2026-12-23-execute-closeout-friction-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-23-execute-closeout-friction-fixes/design.md
文件：src/config-schema.js, src/contract-matrix.js, src/master-status.js, src/worktree-apply.js, src/worktree-policy.js, test/contract-matrix-pipeline.test.mjs, test/master-evidence.test.mjs, test/worktree-apply-diff-size.test.mjs, test/worktree-policy-scale.test.mjs, test/worktree-policy.test.mjs
最近确认：76c7ba74d3fbeeb58048ae38c5e682f4e88c4d63
理由：三处摩擦都出在 execute 收口链上，各自用最小改动修： - **① 联验报告缺失只给模板不给落点**：`src/master-status.js` 在 `joint_acceptance_report_missing` 分支拼 `template` 时，紧跟绑定模板追加一行「建议落盘：<父变更目录相对路径>/joint-acceptance-report.md（文件名不限……）」。只改文案，不动 `discoverJointAcceptanceReports` 的 frontmatter 解析与绑定比对——零子包父包 `children: []` 识别面与既有测试零变化。选文案而非「CLI 自动生成报告文件」：报告的 verdict 是人工判断，工具不该替用户盖章。 - **② 5000 行硬上限无开关**：`src/worktree-policy.js` 从 local.yaml `worktree.scale` 段多读两个非负整数 `maxLines` / `warnLines`（缺省 5000 / 2000，与现状逐字一致）；`src/worktree-apply.js` 检查 6 改按配置阈值判定，BLOCKED / WARNING 文案带生效阈值，BLOCKED 追加「可在 local.yaml worktree.scale.maxLines 调高或置 0」与「先跑 `worktree apply --check-only` 只读预检」提示。选「配置键」而非「CLI flag」：与 `worktree.policy.*` 选择记忆同款（按仓记忆，无人值守跑批也能一次配好）；`0` 为显式关闭（不是把默认值调大）。 - **⑤ 契约 artifact 全仓扫描噪声**：`src/contract-matrix.js` `extractProviderArtifact` 先读该 task 卡 `allowed_paths`（复用已导入的 `parseAllowedPaths`），有则只扫这些文件（相对 worktree 根解析、不存在回落 cwd、目录走目录扫描、method+path 去重），空则回落整 worktree（既有夹具形态零变化）——与 CLI `endpoints extract --all-tasks` 口径对齐。`buildConsumerInjection` 单 provider 超 50 条截断并列完整清单位置，防 826 条端点灌进子代理 prompt。

## D-cli-entry-084@v1 文档面零手写——取消三件且归档禁止补生成，tasks.md 自动生成并自动勾选
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-004@v1
锚点：NEW:src/flow-micro.js
最近确认：8ca89649
理由：用户定稿：取消三件，归档时禁止补生成；tasks.md 由 CLI 自动生成（标题/范围/做法/风险/验收/任务行）作为唯一进度源，验证通过后自动勾选；复用 close-receipt.md 承载原始需求、实际变更、验证结果、风险复核与交付记录。
故障面：下游消费者（FR 索引/蒸馏/平台卡片）读缺失三件报错——第一期逐消费者加 mode 分支（D-009）；第二期前平台显示过渡形态（风险登记）
退役判据：无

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

## D-core-engine-133@v1 2026-12-24-change-ownership-batch-git——问题根因：`resolveChangeOwnership`（src/change-ownership.js:451-863）在「已提交侧」（L589 循环）与「
状态：implemented
变更：2026-12-24-change-ownership-batch-git
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-change-ownership-batch-git/design.md
文件：src/change-ownership.js, test/change-ownership-batch.test.mjs
最近确认：f0706a88ecac26e33662c5b36f26a3ccfbeced96
理由：问题根因：`resolveChangeOwnership`（src/change-ownership.js:451-863）在「已提交侧」（L589 循环）与「工作区侧」（L682 循环）两个文件级循环内逐文件 spawn git 子进程——逐文件 `show`、`rev-parse HEAD:path`、`ls-files -s`、`hash-object`、`diff -U0 -- <file>`，删除行反查再按（提交, 文件）对调用 `show sha^:path` 与 `diff sha^ sha -- path`。Windows 每次 spawn 约 28-31ms，共享主仓 154 个 dirty 文件即 1043 次调用累计 32.6s；且 `flow done`（src/flow.js:2100-2105）、`task tick`（src/task-tick.js:355）、`flow-preflight`（src/flow-preflight.js:92）三个入口每次调用都全额支付，与变更规模完全脱钩。 方案（只换读取方式，不动任何归属判定）： 1. **hunk 来源改「一次全量 diff + 按文件切分」**：新增 `splitUnifiedDiffByFile(text)`，把 `git diff -U0` 全量输出按 `diff --git a/X b/Y` 头切成以新路径为键的段文本 Map；被 C 风格加引号的路径经既有 `unquoteGitPath`（src/git-helper.js）还原。已提交侧用 `-M baseline..HEAD` 全量（与 name-status 同算法配对 rename，段挂新名，与逐文件 `-- orig new` 一致）；工作区侧 `--cached HEAD` 与无参两次全量显式 `--no-renames`（逐文件单路径 pathspec 下 rename 本就不配对，口径一致）；删除行反查按提交去重，每提交一次 `diff -U0 --no-renames sha^ sha` 全量 + 切分。 2. **对象内容与 blob sha 改批量**：新增 `readCatFileBatch(revs)`——一次 `git cat-file --batch`，stdin 多行 rev，按协议「sha type size 换行 + size 字节 + 换行」切 Buffer（missing / ambiguous → null），替代全部逐文件 `show`（含 Buffer 形态的字节身份核验）与 `rev-parse HEAD:path`；新增 `hashObjectsBatch(paths)`——`hash-object --stdin-paths`（工作区不存在的路径预置 null、含换行路径回退逐文件）；新增 `lsFilesStageBatch(paths)`——`ls-files -s -z` 分块 pathspec（每块 ≤64 路径），同路径多行取首行，与逐文件正则取首行一致（unmerged 多 stage 语义不变）。 3. **惰性预取保持惰性**：removedKeys 仅对「非超帽、有 hunk 且存在删除行」的文件预取其触碰提交的父版本内容与单提交 diff，与现状按需调用的集合相同。 4. **fail-soft 不劣化**：批量调用失败（非 0 退出 / 超时）或解析失配（条目数与输入不等）→ 该批作废并回退逐文件口径，null 语义与现状逐文件失败一致。 5. **blame 保持逐文件**：git 无批量 blame，其次数 = 窗口内提交触碰的文件数（非 dirty 文件数），本次场景 5 次 1.9s，不在热点。 调用次数模型：常数（基础 rev-parse / log / status / name-status ≈8 + 全量 diff 3 + cat-file ≤3 + hash-object 1 + ls-files ⌈N/64⌉）+ 已提交文件数（blame）+ 含删除行的提交数（反查 diff）；随 N 的线性项被消除。 验收口径说明：主仓墙钟实测数据落 tasks.md 对应任务行括注与收口汇报（v3 协议下 design 批准后除追加维度节外冻结，不回填本文件）。

## D-cli-entry-100@v1 micro_anchor.scope 成为 Micro 声明面单一源，多消费点同源解析
状态：implemented
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-001@v1
锚点：src/change-list.js:resolveDeclaredDeliveryFace
最近确认：d19804b2
理由：用户要求 1：micro_anchor.scope 成为 Micro 的有效声明范围，预检、归属分析、冻结、dirty 门、升档判断保持一致。代码查证：现状多处各自从 design.md 解析——预检 src/flow-preflight.js:104、权威门 src/flow.js:3550、漂移检测 src/flow.js:3389、交付锚定 src/flow.js:3471、own/foreign 声明集 src/change-ownership.js:124（declaredPathsOf → src/foreign-declared.js:191 loadOwnDeclaredSet）；micro 无 design.md → 全部空集 → dirty 门 fail-closed 把范围外 dirty 全算缺口。
故障面：scope 条目写错（路径不存在/过宽）会把面外 dirty 误判面内阻断或反之——由升档 out_of_scope 与夹带 advisory 两道既有披露兜底，不新增静默面
退役判据：micro 协议退役或 design 清单成为 micro 必备件时，本接线随 micro_anchor 退役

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

## D-cli-entry-113@v2 reason_code 码表治理（修订：族清单以 design 为准；复用含 verify_lint_failed / unknown_facet；applyBlockedReason 映射）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-008@v2
锚点：src/cli-result.js:REASON_CODES
最近确认：17dae4cb
理由：我的判断（采纳 Grill A 一致性层与 B P1-2）：族清单以 design 接口定义为准（approval_ 族含 baseline_drift，新增 interaction_ 族）；复用 DIAGNOSTIC 同名码时含 verify_lint_failed（不用自造 lint_failed）与 unknown_facet，DIAGNOSTIC_CODES 表本身不动；next.js applyBlockedReason 词表（archived / target_missing / ownership_missing 等）映射到 change_archived / change_not_found / ownership_invalid，原字段保留；parity 增第三条「每个 blocked|needs_user 码在命令骨架 Map 有条目」。
supersedes：D-008@v1
故障面：两表并存期映射遗漏——接线点发射表外码；parity 测试与 docs-check 兜底。

## D-core-engine-134@v1 2026-12-25-cli-windows-hide——`sillyspec` CLI 中有 9 处 `execFileSync('git', …)` / `spawnSync('git', …)` 未传 `wind
状态：implemented
变更：2026-12-25-cli-windows-hide
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-cli-windows-hide/design.md
文件：src/contract-reconcile.js, src/delivery-canonical.js, src/deps-symbol-narrow.js, src/fr-index.js, src/merge-driver.js, src/worktree.js, src/write-claims.js, test/windows-hide-spawn.test.mjs
最近确认：b2ddf3544095228edb1215f6b94b0f7bb20097fb
理由：`sillyspec` CLI 中有 9 处 `execFileSync('git', …)` / `spawnSync('git', …)` 未传 `windowsHide: true`。Node 在 Windows 上默认 `windowsHide=false`：当父进程（如 SillyHub daemon，无自有控制台）调用 `sillyspec` CLI 时，每个这类 git 子进程都会新开一个控制台窗口并一闪而过（用户现象：桌面版时不时黑框闪现）。修法：逐处 options 对象增加 `windowsHide: true`（与 `src/git-helper.js` 既有 git 包装器一致），不动参数数组、cwd、timeout、maxBuffer、stdio 与错误语义。同步在 `test/windows-hide-spawn.test.mjs` 加静态扫描断言：这 7 个文件中每个 `execFileSync(`/`spawnSync(` 调用块都含 `windowsHide: true`。 不涉及：`src/run/*`、`verify-postcheck` 等已带 `windowsHide` 的点；POSIX-only 路径不受影响。

## D-core-engine-135@v1 2026-12-28-ownership-snapshot-slim——三处热点对应三个子改动： 1. **快照瘦身**（`src/change-ownership.js` resolveChangeOwnership 的 untr
状态：implemented
变更：2026-12-28-ownership-snapshot-slim
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-28-ownership-snapshot-slim/design.md
文件：src/change-ownership.js, src/flow-preflight.js, test/change-ownership-batch.test.mjs, test/change-ownership.test.mjs, test/flow-done-preflight.test.mjs, test/flow-micro-protocol.test.mjs
最近确认：6fb03f62ed61fb3b3a0af3ffba530b31a69f83df
理由：三处热点对应三个子改动： 1. **快照瘦身**（`src/change-ownership.js` resolveChangeOwnership 的 untracked 分支）：非声明面（declaredList ∪ uniqueDeclared 均未命中）且无 `flow_state.freeze_dirty` 声明的 untracked 文件，buildHunk 不再构建逐行三元锚点——`anchors`/`anchorOwnership` 置空数组，hunk 增加 `anchorsOmitted: true` 留痕；oldRange/newRange/patchHash/attribution 照常。**保留锚点条件集**（评审轮修正，见执行期事实）：声明面 ∪ freeze_dirty 显式声明 ∪ 他侧 claim 竞争在场 ∪ `exclusiveWorktree`（hunk own 证据靠锚点进 computeOwnershipDigest）∪ `accept_dirty_gap.files` 在案（签收三元覆盖判定）∪ 首次 `--accept-dirty-gap` 签收时现算补录（flow.js 对 anchorsOmitted 文件用 `workingUntrackedAnchors` 算同构锚点入 dirty-gap-anchors.json）。依据：own 锚点只可能落在声明面文件（loadClaims `usable` 要求 path ∈ 声明面或唯一声明，src/change-ownership.js L434-441），非声明面逐行锚点是 47MB 体积与解析墙钟的主因（pzdj 实测 929 个 dirty 文件中 928 个为非声明 untracked/ambiguous，files 键 47.5MB，单文件 anchors 达 874KB）。 2. **签名流式化**（`src/flow-preflight.js` ownershipSnapshotSig）：dirty 内容分量从「每文件全文 `toString('hex')` 拼巨串再整体 sha256」改为逐文件 `createHash('sha256').update(读文件 Buffer).digest('hex')` 拼接（`${path}\0file:<digest>`）。签名仅存于 flow done 进程内存（_preflightSig，flow.js L2313）做同次收口比对、不持久化，算法调整无跨版本兼容面；四分量语义（HEAD/status/dirty 内容+index blob/claims，D-cli-entry-108@v2）不变。 3. **patch 子步可观测性**（`src/flow.js`）：签名比对、（漂移）重解析、冻结计算、own hunk 补丁构建四段各记墙钟，细分键（`patch:sig` / `patch:resolve` / `patch:freeze` / `patch:build`）随既有 mark('patch') 写入 flow-state `substep_timings` 同一 map——本轮 47s 收口中约 21s 落在子步计时盲区，先补可观测性便于后续精准治理（含 ledger 子步 3.37s 的定位）。 为什么选这个方案：省略规则的安全边界可从既有代码静态论证（digest/own 判定只消费 own 锚点；dirty 签收已有文件级 contentSha256 退化路径 L473/L1155），不改任何导出签名、不引入新依赖；相比「锚点惰性重建」（改消费面 API）与「锚点截断指纹」（仍保留逐行计算成本），本方案杠杆最大、回归面最小。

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

## D-stages-019@v1 父包协调期按既有协议合法化——只修推荐/文档/恢复，不新增门禁
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-003@v1
锚点：src/run/gates.js:1776
最近确认：acc211bc
理由：我的判断：隔离真实 CLI 已验证父包 `run execute` 入口允许显式进入且可逐步记录协调任务证据，必需子包未交付时父包 `execute --done` / archive 仍由既有联合验收与归档门禁阻断；无需新增阶段或放宽门禁。修复集中在 next/handoff 文案与结构化字段：推荐先推进子包、同时声明父包协调任务为允许动作、列明收口前提与需主控协调的 start-child/合入动作；并在验收报告写明子包启动不消费父包任务勾选的协议边界。

## D-cli-entry-129@v2 Git 探测边界精确化：不可解析对象判否定，环境故障判无法核验（supersedes D-005@v1）
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-005@v2
锚点：src/master-cli.js:377
最近确认：acc211bc
理由：我的判断：probeGit 对 exit 128 且 stderr 命中 Not a valid commit name / bad object / unknown revision / not a valid object name 判 negative（保持既有 upstream_main_rewritten 等否定断言），仅 spawn error / EPERM / ETIMEDOUT / 信号 / not a git repository / dubious ownership / Permission denied / unable to access 等判 unavailable；警告命名统一 integration_base_verification_failed；master-branch-ops 既有 isAncestor fail-closed 行为留作已知边界。
supersedes：D-005@v1

## D-core-engine-137@v1 四阶段依赖语义按既有批准协议保持，不擅自扩展到阶段入口阻断
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-006@v1
锚点：test/master-lifecycle-e2e.test.mjs:455
最近确认：acc211bc
理由：我的判断：按现有批准协议与 E2E 回归，依赖约束在受管子包的阶段收口门（checkAdmission）、flow 入口、master start-child 与 master status 的 ready/readyForExecute 生效；`run brainstorm/execute` 可进入并推进步骤，但阶段不能完成、不会签发交付轮次。本次不扩大到入口阻断（属扩大依赖语义，须单独审批）；在验收报告明确登记该设计边界，并用真实 CLI 回归锚定现有语义（含 phase=brainstorm 阻断 start-child/flow start、phase=execute 仅约束 execute 收口、上游 reopen 重新约束）。

## D-core-engine-138@v1 不放宽父包 execute --done / 联合验收门让协调任务直接收口
状态：rejected
变更：2026-12-28-master-lifecycle-recovery
原编号：D-008@v1
锚点：未记录
最近确认：acc211bc
理由：否决：会跳过全部必需子包交付、父包 QA 与结构化联验报告，破坏联合验收与归档门禁强度。
否决理由：降低门禁强度并允许未联验的父包进入归档，违背既有批准协议与任务书硬约束。
复潮条件：仅在用户正式批准新的联合验收协议并显式豁免全量交付证据要求时重新评估（当前不满足）。

## D-core-engine-139@v1 不把依赖约束扩大到 run brainstorm / run execute 阶段入口硬阻断
状态：rejected
变更：2026-12-28-master-lifecycle-recovery
原编号：D-009@v1
锚点：未记录
最近确认：acc211bc
理由：否决：现有批准协议（D-016@v1 / E2E-15/16）在阶段收口门、flow 入口、start-child 与 status 生效；入口阻断属于扩大依赖语义，未经审批不做。
否决理由：未经审批扩大依赖语义，会改变既有 run brainstorm/execute 可推进步骤的批准行为并破坏 E2E-15/16 契约。
复潮条件：用户明确批准入口级依赖阻断（新协议修订）且同步更新依赖阶段文档与全部回归锚后可重新评估。

## D-core-engine-140@v1 等价已应用判定采用「信号组合 + 冲突块包含核对」，不单靠 -X ours 或单靠变更名
状态：implemented
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-001@v1
锚点：src/master-branch-ops.js:linearReplayOnto
最近确认：a683e3fa
理由：我的判断（依据真实历史实验与隔离复现）：按顺序做三层信号——① 既有空 diff 等价（无冲突合并结果树 == P 树，保持既有语义）；② patch-id 等价（c 的 `git diff c^ c | git patch-id --stable` 与主分支独有提交池 `rev-list --no-merges ^<tip> <onto>` 中某提交 patch-id 相等）；③ 冲突包含核对（常规 merge-tree 报冲突时，先用 `merge-tree --write-tree --merge-base=c^ -X ours P c` 确认 ours-wins 结果树 == P 树，再用 `git merge-file --diff3` 对每个冲突文件逐冲突块核对 theirs 段（含其相对 base 的新增/删除语义）是否已被 ours 段包含：新增行须在 ours 出现、删除行须在 ours 已不存在）。三层都不满足即判真冲突 fail-closed。变更归属（commit subject 中的 change 名）只作诊断证据（`matchedChange`），不单独作为跳过依据。
故障面：冲突块包含核对对「删除语义」判断过宽可能误跳；缓解：只用行级计数包含（新增须出现、删除须消失）且任何解析/执行失败都降级为真冲突
退役判据：平台侧不再产生同变更不同 SHA 的重复历史且 sync-main 不再重放等价提交时，可只保留空 diff 分支

## D-core-engine-141@v1 等价判定内置于 linearReplayOnto 逐提交循环，成功才 CAS 推进；全部跳过沿用既有 update-ref 到 onto
状态：implemented
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-002@v1
锚点：src/master-branch-ops.js:linearReplayOnto
最近确认：a683e3fa
理由：我的判断：判定在 `linearReplayOnto` 的逐提交重放循环内（在 merge-tree 冲突失败分支之前），所有重放/跳过结果先在内存中计算，只有全部处理成功才执行一次 CAS `update-ref`（现有线性推进语义）；任一真冲突立即返回 fail-closed（ref/账本零写，与现状一致）。全部被跳过时与既有「全部空映射」路径一致：`parent` 保持为 onto，末尾 `update-ref` 把集成分支线性推进到 onto（不 force、不改写历史对象）。不采用「先整体 merge-tree 再回推」等改写历史方案。
故障面：全部跳过时分支 tip 移到 onto，原集成分支独有提交不再在 tip 祖先链上——依赖 `mapping` 空映射 + `replayEmpty` 维持账本锚的交付判定（见 D-004）
退役判据：无

## D-core-engine-142@v1 新增字段命名与向后兼容契约
状态：implemented
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-003@v1
锚点：src/master-branch-ops.js:syncMain
最近确认：a683e3fa
理由：我的判断：`linearReplayOnto` 返回与 `syncMain` 的 `branches[]` 条目新增（可选）字段——`skippedEquivalent: [{ commit, reason, evidence? }]`（reason ∈ `empty_diff` | `patch_id_match` | `contained_in_default_branch`）、`replayReport: [{ commit, status: 'applied'|'skipped_equivalent'|'conflict', reason?, to?, conflicts?, suggestion?, matchedChange? }]`；真冲突时 `errors[]` 仍为既有 `{repo, code:'sync_main_conflict', message, conflicts?}`, 附加 `suggestion` 与 `skippedEquivalentCount`。旧字段 `skipped[]`（原因值仍只有 `already_in_default_branch` / `squash_merged`）、`replayed[]`、`mapping[]`、`noop`、`fastForward`、`alreadyMerged` 形态与语义保持不变；等价跳过不写入 `skipped[]`。
故障面：旧消费者若对 branches[] 做严格键白名单校验会被新字段影响——本仓既有 JSON 消费者均为宽松读取；测试断言按字段值读取
退役判据：无

## D-core-engine-143@v1 等价跳过复用 mapping 空映射与 replayEmpty 语义（不新增 replayEquivalent 字段）
状态：implemented
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-004@v1
锚点：src/master-branch-ops.js:syncMain
最近确认：a683e3fa
理由：我的判断：等价跳过时在 `mapping` 增加 `{from: c, to: parent, empty: true}`（与既有空提交映射一致），使 `syncMain` 既有 `remapEntry` 自动走 `m.empty` 分支给锚打 `replayEmpty: true`；`assessBranchDelivery` 对 `replayEmpty` 已判 merged(replay_empty)（既有逻辑），`worktree-target-apply`/`revert-child` 已把 replayEmpty 当非真实载体处理——不新增 `replayEquivalent` 字段、不改 assess/apply/revert 消费者。等价跳过不写入 `skipped[]`，因此不会触发既有 `*_anchor_not_in_replay` 警告逻辑之外的变更。
故障面：`mapping` 条数包含等价跳过（此前只含实际重放与空映射）——映射数组语义仍是「chain 内每个重放提交的去向」，一致
退役判据：无

## D-core-engine-144@v1 变更归属仅作诊断证据，不作为跳过依据
状态：implemented
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-005@v1
锚点：src/master-branch-ops.js:linearReplayOnto
最近确认：a683e3fa
理由：我的判断：不能单独作为跳过依据（同名变更可能存在后续修复提交，或同名但内容不同）。仅从主分支独有提交与 c 的 subject 提取 change 名（正则 `YYYY-MM-DD-kebab`），在 pass/fail 诊断中标注 `matchedChange`（same-change-different-content 时提示「同变更但内容有差异」），跳过仍以 D-001 的实证信号为准。
故障面：change 名提取正则可能误抓日期样式普通文本——只影响诊断字符串
退役判据：无

## D-core-engine-145@v1 平台侧 `merge:` 前缀 conflictId 与 opKey 不匹配只在验收报告标注，本仓不改平台
状态：implemented
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-006@v1
锚点：.sillyspec/changes/2026-12-28-master-sync-main-idempotent-replay/sync-main-acceptance.md:平台侧问题标注
最近确认：a683e3fa
理由：我的判断：不属本仓。平台侧对 sync_main 失败写的冲突 conflictId 为 `merge:<opKey>`，而 `resolve_conflict` 的 retry 调 `rearm_integration_op(constraints, conflict_id_s)` 按 `op["opKey"] == op_key` 精确匹配，故 `merge:` 前缀永远匹配不到 op → `rearmed=false`。本仓只在验收报告将此项显式标注为「平台侧问题」并附证据位置，不改平台代码。
故障面：平台侧不修则真实父包 conflict retry 仍无效——验收报告给主控会话重跑步骤（绕开 retry：手工重派/重新入队）并提示平台侧另案修复
退役判据：平台侧修复 `merge:` 前缀映射后删除此标注

## D-core-engine-146@v1 方案选择——采用方案 A（linearReplayOnto 逐提交三层等价信号 + 冲突块包含核对）
状态：implemented
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-007@v1
锚点：src/master-branch-ops.js:linearReplayOnto
最近确认：a683e3fa
理由：用户选择方案 A：在 linearReplayOnto 逐提交循环内做三层等价信号（既有空 diff → patch-id 命中主分支独有提交池 → 冲突块级 ours 包含 theirs 核对，且 -X ours 归约树须等于父树），等价跳过写 mapping 空映射并记录 skippedEquivalent/replayReport；真冲突 fail-closed 附诊断建议。
故障面：冲突块解析实现复杂度高——解析失败/异常一律降级真冲突 fail-closed
退役判据：无

## D-core-engine-147@v1 等价判定第四信号「同变更归属兜底」（supersedes D-005@v1）——同名 change + 文件面覆盖 + 内容贴近
状态：implemented
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-010@v1
锚点：src/master-branch-ops.js:classifySameChangeEquivalence
最近确认：a683e3fa
理由：我的判断（依据真实账本隔离克隆验证输出 + 契约 §5.2）：新增第四信号 `same_change_in_default_branch`，仅在前三信号（empty_diff / patch_id_match / contained_in_default_branch）判非等价后兜底使用；触发条件三合一：① c 的 subject 提取 change 名 X，主分支独有提交中存在同 X 提交 m；② c 改动文件全集 ⊆ 同名提交改动文件并集（文件面覆盖）；③ c 与最佳同名提交 m 逐文件对比：identical 文件比例 ≥ 0.8 且差异文件数 ≤ 1。记录 evidence { matchedChange, matchedCommit, filesCovered, identicalFiles }。这替代 D-005 的「change 名仅诊断、不得单独触发跳过」限制（D-005@v1 被本决策 supersede）；不采用 D-009 否决的「按 change 名分组 + 组级 patch-id 整组跳过」。
supersedes：D-005@v1
故障面：同名变更且文件面覆盖、内容 80% 接近时可能把「同名的后续不同提交」误判等价跳过——由「仅冲突路径兜底 + 文件面覆盖 + identical≥0.8 且差异≤1」三条件收窄；真冲突负例（同名异内容 1 文件全异）保持 fail-closed
退役判据：若平台 side 不再产出「同变更不同 SHA」副本或 push/apply 引入稳定 change-id + 内容哈希可机读校验，可收紧本信号

## D-core-engine-148@v1 树等价短路判定位置——重放循环内每提交处理前比对 `parent^{tree} === tip^{tree}`
状态：implemented
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
原编号：D-001@v1
锚点：src/master-branch-ops.js:474
最近确认：926b38bf
理由：检查放在 `linearReplayOnto` 逐提交循环内、每个提交处理之前：取 `parent^{tree}` 与循环前缓存的 `tipTree` 比对，相同 → 剩余未处理提交（含当前）全部判 `tree_equivalent` 空映射跳过并终止循环。idx=0 时 parent=onto，天然等价于「重放前整体树检查」（2026-12-29 07:30 真实现场：工具仓集成分支 6cbbb627 与 main 926b38bf 两树相同，第一个提交前即命中，6 个独有提交整体跳过，不会走到 d3282358 的逐提交冲突）；idx>0 时覆盖「前缀提交真实 applied 后树恰好等于 tip 树」的迭代抵消形态。优先于 merge-tree 与四信号执行（一次 `rev-parse ^{tree}` 开销最小、判定最强——树 id 相等是精确相等不是启发式）；树不等价时走既有逐提交判定，四信号与真冲突 fail-closed 原样保留。
退役判据：若未来重放模型改为非逐提交线性（如批量 merge-tree），本判定位置需重新设计。

## D-core-engine-149@v1 短路后的 ref 移动与锚语义完全沿既有尾部逻辑，不新增 ref 操作分支
状态：implemented
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
原编号：D-002@v1
锚点：src/master-branch-ops.js:523
最近确认：926b38bf
理由：我的判断：短路只改变「提交条目的判定结果」（跳过+空映射+parent 不动），ref 移动完全复用既有尾部逻辑——parent!==tip 时末尾 CAS `update-ref` 把分支线性推进到 parent（含派单要求的 fast-forward/update-ref 到 onto 场景：全部跳过时 parent===onto）；`commits.length===0 && anchorApplied` 时既有 noop 保护（D-026@v1 ④ 锚失祖保护）原样生效，不新增任何分支。锚存在且切片后提交全部被短路跳过时沿 r12 等价跳过同型行为（推进到 onto），锚缺失时 syncMain 既有 `remapEntry`/「链上锚缺失不设锚」处理（src/master-branch-ops.js:1500）自动承接——不为树等价另造锚语义。CAS 语义不变：无 force、无 reset、并发推进时 `integration_branch_cas_failed` 零写。
退役判据：不适用（兼容性约定随线性重放模型存续）。

## D-core-engine-150@v1 `tree_equivalent` 条目字段形态与旧字段兼容
状态：implemented
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
原编号：D-003@v1
锚点：src/master-branch-ops.js:501
最近确认：926b38bf
理由：我的判断：`mapping.push({from: c, to: parent, empty: true})`（与既有等价跳过同型 → `replayEmpty` → `assessBranchDelivery` merged(replay_empty) 语义自动继承，不产生 anchor 警告）；`skippedEquivalent.push({commit, reason: 'tree_equivalent'})`（不带 evidence，与 empty_diff 同型——reason 本身自明：当前重放位置树==分支 tip 树）；`replayReport.push({commit, status: 'skipped_equivalent', reason: 'tree_equivalent'})`。旧字段 `skipped[]`/`replayed[]`/`conflicts[]`/`noop`/`fastForward`/`behindMain`/`diverged` 形态与取值口径不变；`skippedEquivalent.reason` 新增枚举值 `tree_equivalent` 为附加（旧消费者忽略即可）。成功短路路径 `errors=[]`、`conflicts` 天然为空。CLI 文本沿既有 `skippedEquivalent=N` 行，为 tree_equivalent 增补一句可读说明（树已与默认分支一致）。
退役判据：不适用（字段契约随 r12 契约族存续）。

## D-core-engine-151@v1 方案选定——循环内树等价短路（唯一满足全部硬约束的方案）
状态：implemented
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
原编号：D-004@v1
锚点：src/master-branch-ops.js:474
最近确认：926b38bf
理由：采用方案 A「循环内每提交处理前比对 parent^{tree}===tip^{tree}，命中则剩余提交整体空映射跳过」。硬约束：C1 树等价时 sync-main 必须成功（ok=true、conflicts=[]、分支 CAS 推进到 onto，无 force/drop/reset）；C2 覆盖重放前与重放中两个位置；C3 逐提交留痕（reason tree_equivalent）且旧字段兼容（空映射→replayEmpty→assess 继承）；C4 树不等价场景四信号与真冲突 fail-closed 原样；C5 mergedThrough 锚/CAS/noop 既有语义不变。方案 A 逐条全 ✓（C1：idx=0 命中→parent=onto→尾部 CAS；C2：循环内检查天然覆盖两位置；C3：D-003@v1 字段形态；C4：树不等价不进短路分支，既有路径逐项不变；C5：D-002@v1 ref/锚沿既有尾部逻辑）。自检：合格方案穷尽后仅 1 个（淘汰项见 D-005@v1/D-006@v1）；方案 A 与淘汰项在「检查位置/检查时机」取舍轴上位置实质不同；核心思路+落点+成本+失败模式齐备。成本：src/master-branch-ops.js 一处循环内检查（约 15 行）+ 测试 + 文档。失败模式：rev-parse ^{tree} 异常/空值 → 不短路（fail-closed 走既有路径）。
退役判据：不适用（方案选择记录）。

## D-core-engine-152@v1 跨仓子包「真实 specBase」定位与读面切换——inspectChild 对跨仓子包改读子仓 specBase
状态：implemented
变更：2026-12-29-master-cross-repo-child-status-aggregation
原编号：D-001@v1
锚点：src/master-status.js:347
最近确认：92a8b64e
理由：由 `childRepos[childId]` 中非 `main` 仓 key 判「跨仓」；仓根 = `repoRoots[repoKey]`；**真实 specBase = `<repoRoot>/.sillyspec`**。`inspectChild` 对跨仓子包把「变更面」读源切到该真实 specBase：activeDir/archivedDir/flowState/tasks/progress(`readProgressFacts(childSpecBase, dir)`)/QA(`resolveCurrentExecuteQa(childSpecBase, dir)`)/evidenceRefs(`relPosix(childSpecBase, abs)`)。**父 specBase 仍保留**：`master-ownership.json` 的读取（归属凭据/轮次权威）+ `verifyChildOwnershipIdentity`（对父 active 清单核验）+ parent 关系。通路：buildMasterSnapshot 把 `{repoRoots, childRepos}` 经 inspectMaster ctx 传入 inspectChildren→inspectChild（缺失时回落旧行为，见 D-003@v1）。不新增外部依赖、不改账本。
退役判据：若未来跨仓子包统一改在父 specBase 走全流程（子仓仅作 worktree），本归集读源可退役。

## D-core-engine-153@v1 跨仓子包「交付正式信号」——父 ownership 无终态 + 子仓真实 specBase 归档证据齐备即判 delivered
状态：implemented
变更：2026-12-29-master-cross-repo-child-status-aggregation
原编号：D-002@v1
锚点：src/master-status.js:407
最近确认：92a8b64e
理由：① **roundState/deliveryRoundId 的权威仍是父 specBase 子包目录的 `master-ownership.json`**（`issueChildDeliveryRound` 语义不变：既有签发点是子仓 flow done 归档子步（src/flow.js:5612）与 run execute --done（src/run/gates.js:1787），两者都要求 changeDir 有 master-ownership.json——跨仓子包真实 changeDir 在子仓、无此文件，故历史 T0–T4 从未签发（roundState=pending）。**本变更不改写父 ownership 文件**，也不新增签发命令；「跨仓签轮入口」作为平台侧配合项写入验收报告契约（平台侧可经 master 动作/编排发起，CLI 侧签发语义保持 `issueChildDeliveryRound` 不变）。② **跨仓子包 delivered 判据（本变更新增，与既有 lightweight/full 证据判据同源、均基于子仓真实 specBase）**：`crossRepo && identity.ok && 父 roundState ∉ {cancelled, invalidated} && 子仓证据齐备`——lightweight（子仓 flow-state 子步全 done + archived + close-receipt + change-patch）或 full（execute completed + QA pass）；满足则 `delivered: true` 且快照 lifecycle 判 `delivered`。roundState/deliveryRoundId 字段仍原样透出（pending/null 不改写）。③ **integrated[]**：写**父 `master-branch.json` 对应 `repo=<跨仓 repo>` 的分支条目**（既有 `upsertIntegratedRecord` 字段形态 `{childId, deliveryRoundId, repo, commit, at}`，src/worktree-target-apply.js:192-217）——跨仓子包交付落地仓即该 repo 的集成分支；无签发轮次时不伪造 integrated 记录（当前不写）。④ 依赖语义不变：`dependency_unmet` 只看 `fromChild.delivered`（src/master-status.js:761），本变更不触碰 `dependencyAppliesToStage` 与 phase 门禁（brainstorm/execute 阶段规则原样）。
退役判据：若平台侧补齐跨仓子包父签轮次入口并完成历史补签，crossRepo 归档证据即 delivered 的分支可收窄为「roundState=delivered 单一判据」。

## D-core-engine-154@v1 fail-closed 诊断与历史账本兼容
状态：implemented
变更：2026-12-29-master-cross-repo-child-status-aggregation
原编号：D-003@v1
锚点：src/master-status.js:355
最近确认：92a8b64e
理由：① 无 `childRepos` 上下文或其不含该 childId（旧调用方、历史账本缺 master-repos.json）→ 完全回退既有行为（只读父 specBase），零变化。② 跨仓但子仓仓根未注册/路径不存在/子仓 specBase 目录缺失 → **fail-closed 不伪报**：不按子仓读证据也不把父骨架当真实进度报「骨架未启动」？—— 折中：保留既有 blockers 计算但追加明确诊断 `cross_repo_specbase_unavailable:<repo>:<path>`，且不产生 delivered=true；inspectChild 结果附 `crossRepo: { repo, specBase, available: false }`。③ 正常可用时附 `crossRepo: { repo, specBase, available: true }`。④ 非跨仓子包零行为变化（同函数同分支原样）。⑤ `inspectMaster` 的其它调用方（gates/next）无 repoRoots/childRepos 时同样回退旧行为，不因缺 ctx 崩。
退役判据：不适用（兼容性约定随跨仓子包形态存续）。

## D-core-engine-155@v1 方案选定——inspectChild 一侧切换「有效 specBase」单一读源（方案 A）
状态：implemented
变更：2026-12-29-master-cross-repo-child-status-aggregation
原编号：D-004@v1
锚点：src/master-status.js:347
最近确认：92a8b64e
理由：选定方案 A：`inspectChild` 内解析一次「有效 specBase」（跨仓→子仓 `.sillyspec`，否则父 specBase），后续所有变更面读取统一走该有效 specBase；父 ownership/identity 仍读父 specBase。硬约束 C1 子仓归档后父快照识别 delivered；C2 子仓进行中识别 in_progress 与 stage（progress 来自子仓 DB）；C3 路径缺失明确诊断不伪报；C4 历史账本/非跨仓零变化；C5 不扩大依赖语义/不改平台。方案 A 全 ✓。失败模式：跨仓判定不中（childRepos 缺失）→ 回退旧行为（不崩）；子仓元数据损坏 → 沿用既有 flowState/qa 读取的容错（null）。
退役判据：不适用（方案选择记录）。

## D-core-engine-03hz015g@v1 广义树等价——判定从「parent 树精确相等」扩为「tip 树 ∈ onto 可达历史树集合 ∪ {parent 树}」
状态：implemented
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
原编号：D-001@v1
锚点：src/master-branch-ops.js:480
最近确认：e0b7bbfa
理由：把树等价判定集合扩为「onto 可达历史中某提交的树」+「当前 parent 树」：循环前一次 `git log --format=%T <onto>` 扫 ≤tip 树是否在历史树集合（可通过 `git log --format=%H %T <onto>` 同时得匹配 commit 供 evidence）；命中则在首次迭代（idx=0）即触发与 r13 同一短路：commits.slice(idx) 整体 tree_equivalent 空映射跳过 + 尾部既有 CAS update-ref 推进分支到 onto。**精确 tree-id 相等**（不是相似度启发式）；仅命中历史时在 skippedEquivalent 条目加 `evidence: { matchedCommit }`（可选字段，failed closed，旧消费者忽略即可）。
退役判据：若重放模型不再按 tree 等价短路判定（如改为三方合并归约），本判定可随 r13 一起退役。

## D-core-engine-2ljfend0@v1 复用 r13 字段/交互语义，不新增 reason
状态：implemented
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
原编号：D-002@v1
锚点：src/master-branch-ops.js:485
最近确认：e0b7bbfa
理由：复用 r13：reason 仍 `tree_equivalent`（skippedEquivalent[] 与 replayReport[] 同 r13）；仅 history 命中（tip 树 !== parent 树）时给 skippedEquivalent 条目加 evidence `{ matchedCommit }`（可选）；ref 移动/锚/CAS/尾部三态完全沿用既有（全部跳过时 parent===onto，末尾 CAS update-ref 线性推进到 onto，无 force）；旧字段（skipped/replayed/mapping/noop/fastForward/behindMain/diverged/conflicts）形态与口径不变；CLI 文本无需改（既有 skippedEquivalent=N 与 tree_equivalent 说明照旧）。
退役判据：不适用（字段契约随 r13 契约族存续）。

## D-core-engine-1nbml1mi@v1 方案选定——历史树精确匹配（方案 A，唯一满足硬约束且不误跳）
状态：implemented
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
原编号：D-004@v1
锚点：src/master-branch-ops.js:480
最近确认：e0b7bbfa
理由：选方案 A「tip 树 ∈ onto 可达历史树集合（精确 tree oid 相等）」：现场即 tree(926b38bf)==tree(6cbbb627)，该 commit 是 main 祖先 → 判定成立且精确无可争议。硬约束：C1 main 前进后 sync-main 须再次成功（ok:true、skippedEquivalent 全 tree_equivalent、tip→onto、无 force）；C2 不误跳真冲突（仅精确 tree oid）；C3 既有 r13/r12 行为与旧字段零变化；C4 无 schema/账本变化。方案 A 全 ✓；方案 B、C 见 D-005@v1、D-006@v1。
退役判据：不适用（方案选择记录）。

## D-core-engine-1fzjm4wd@v1 执行期裁决——历史树匹配由「循环前预检」改为「冲突路径 r12 四信号之后兜底」（且要求 replayed.length===0）
状态：implemented
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
原编号：D-007@v1
锚点：src/master-branch-ops.js:521
最近确认：e0b7bbfa
理由：改放冲突路径 classifyConflictEquivalence（r12 四信号）判不出之后、且 replayed.length === 0（此前无 applied 提交、parent 仍为 onto）时：命中即对 commits.slice(idx) 整体 tree_equivalent 空映射跳过（附 evidence.matchedCommit）并 break。理由：预检会抢先命中 r12 既有 fixture（main 历史含同树提交）→ 把 patch_id_match/contained_in_default_branch 的 reason 改为 tree_equivalent，致 r12 4 用例失败（不可改既有测试放水）；兜底位置保留 r12 分类覆盖率与语义，且真实现场（main 前进后）仍命中（639003b4 empty_diff、8881e9e9 contained 之后 d3282358 冲突→兜底→剩余 4 条 tree_equivalent）。
退役判据：若将来统一 reason 语义并接受改 r12 断言，可重议预检位置。

## D-runtime-1uqsjpnm@v1 七项外部核查独立复现结论与归因
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-001@v1
锚点：src/run/next.js:386
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「我的判断（2026-12-30 正常权限环境只读复现，样本=平台仓 2026-12-28-multimachine-reliability-managed r2）：①next 摘要『8 个未启动』但明细有 T4 轻量进行中——复现，真实实现缺陷（src/run/next.js:386 `total=requiredUndelivered.length` 文案写『未启动』，未交付≠未启动）；②master status 将 brainstorm in-progress 的 P2/T1/T2/T3 标 skeleton——复现，真实实现缺陷（src/master-status.js:605 isChildBrainstormIncomplete 把 brainstorm 非 completed 一律判骨架，lifecycle 判定复用准入门判据）；③P1/T0 已归档——复现，行为正确（lifecycle=archived delivered=true）；④P3/T5 未启动——复现，行为正确但 T5 附加 identity_conflict:dir_missing 噪声（未启动子包无目录是常态非冲突，src/master-status.js:294）；⑤ready 含已启动 T4——复现，语义表达缺陷（ready 真实语义=child-start 准入允许，src/master-cli.js:542，被误读为『应新开会话』）；⑥readyForExecute=[] 与设计并行不冲突——复现，行为正确（execute 准入+codeAvailable 合取，设计阶段自然不满足）；⑦EPERM/进度库访问失败——正常权限环境全部命令成功，归因外部执行环境限制，但工具对读取失败 catch→null→skeleton（src/master-status.js:69 readProgressFacts 四种 null 不分）会把环境限制放大成错误『骨架』结论，缺 unknown 态是真实实现缺陷。跨仓读取（r14 归集）工作正常，progress 字段正确来自归属仓。」
故障面：复现样本为活的 MASTER（用户 12-30 冻结设计续跑），若用户后续推进子包，行号与状态可能漂移——设计以机制定性为准，不以样本瞬时值为准。

## D-core-engine-1eowdcvm@v1 「skeleton」双语义矛盾是状态误判的结构性根因
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-002@v1
锚点：src/master-status.js:605
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「我的判断：『skeleton』一词承载两种语义——契约语义（2026-12-28-master-lifecycle-recovery 生命周期契约表：child-start 事件使子包 skeleton→in_progress，即 skeleton=未派发）与判据语义（isChildBrainstormIncomplete=brainstorm 未 completed，用于准入门拦骨架进 plan/execute/archive）。准入门复用判据语义是安全正确的；但 lifecycle 展示也用同一判据，把『已派发正在做 brainstorm』拉回 skeleton，与契约表矛盾，并与 next 明细（childStageLabel 同样不分 pending/in-progress，src/run/next.js:179）、next 摘要计数（requiredUndelivered 标『未启动』）叠加成多套口径。」
故障面：拆分语义时若误动准入门判据，会削弱骨架门禁（禁止削弱清单）——门禁与展示必须走不同消费路径。

## D-core-engine-1uyg5h16@v1 方案选定：判定下沉单源 + phase 正交字段（方案 A）
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-004@v1
锚点：src/master-status.js:605
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「用户选定方案 A：在 src/master-status.js 新增互斥 10 态 phase 判定（skeleton_pending/brainstorming/planning/plan_completed/executing/flow_in_progress/delivered/archived/cancelled/unknown），输入=既有 inspectChild 事实，readProgressFacts 拆分读取失败原因；lifecycle 既有 7 态枚举与值不变（平台消费契约零破坏），phase 为 additive 新字段；门禁判据（isChildBrainstormIncomplete 准入消费）原样不动，仅展示语义拆分；next 摘要计数按 phase 分桶、明细文案按 phase 出、handoff 自动同源。」
故障面：phase 与 lifecycle 双枚举并存，消费方需理解两轴关系（lifecycle=交付/生命周期轴，phase=流程阶段轴）——接口文档必须写明映射表。
退役判据：若未来平台消费面全部切换到 phase 且 lifecycle 无消费者，可评估合并单字段（需单独变更证明）。

## D-core-engine-3u0ozm1p@v1 落选：直接扩展 lifecycle 枚举拆 skeleton（方案 B）
状态：rejected
变更：2026-12-30-master-status-consistency
原编号：D-005@v1
锚点：未记录
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：方案 B：把 lifecycle 从 7 态扩到 10+ 态（skeleton 拆 not_started/brainstorming/planning/plan_completed/executing，加 unknown）。
否决理由：破坏既有 JSON 契约（C1）——平台仓 master-card-state-truth/patrol 等既有消费按 lifecycle 值走分支，拆枚举属破坏性变更需两仓同步改造；且 lifecycle 混「交付轴」与「阶段轴」，互斥枚举会压扁「已取消但曾 plan 完成」类组合事实。
复潮条件：平台消费面完成 lifecycle→phase 全量切换且 lifecycle 无剩余消费者后，可评估合并单字段。

## D-core-engine-65sltx7a@v1 落选：仅修文案与计数（方案 C）
状态：rejected
变更：2026-12-30-master-status-consistency
原编号：D-006@v1
锚点：未记录
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：方案 C：不动 JSON 结构，只改 next.js 计数文案、childStageLabel 文案、master status 文本行。
否决理由：违反 C2/C3——JSON 里 progress=null 无法区分「未注册/库缺失/读取失败」，机器接口拿不到 unknown 态，信息不可用仍会被平台消费方解释为骨架。
复潮条件：不适用（结构性不满足红线，无复潮价值）。

## D-core-engine-07r8e3e7@v1 ready 保留原义 + 新增 dispatchable/resumable 分列
状态：implemented
变更：2026-12-30-master-status-consistency
原编号：D-007@v1
锚点：src/master-cli.js:542
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：「用户选定：ready 含义不变（child-start 准入允许），新增 dispatchable（未启动且准入允许，可派发）与 resumable（已有流程应续跑）两个 ID 数组；文本渲染分列『可派发 / 可续跑』。零契约破坏。」
故障面：dispatchable 判定依赖 phase=skeleton_pending——若 phase 误判则分列失真，与 phase 判定共担故障面。

## D-core-engine-1mhpmskq@v1 落选：直接改 ready 语义
状态：rejected
变更：2026-12-30-master-status-consistency
原编号：D-008@v1
锚点：未记录
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：方案：ready 改为只含「未启动且准入允许」的子包，已启动的移入新字段。
否决理由：破坏性变更——平台现有按 ready 派发的逻辑行为静默改变，需两仓同步改造并回归，违反 C1 兼容优先。
复潮条件：平台派发消费面显式声明切换到 dispatchable 且 ready 无剩余派发消费者后可评估。

## D-core-engine-09hi7exm@v1 2026-12-30-task-tick-fast-path——task tick 新勾一格的 `ticked` 分支当前同步串三件重活：① `createCheckpoint` 全套临时索引操作（read-tree + a
状态：implemented
变更：2026-12-30-task-tick-fast-path
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-task-tick-fast-path/design.md
文件：docs/sillyspec/file-lifecycle.md, src/change-ownership.js, src/checkpoint.js, src/task-tick.js, test/task-tick-fast-path.test.mjs, test/task-tick.test.mjs
最近确认：b715185a78d1e203c5cc820a042e41c68ef5e82e
理由：task tick 新勾一格的 `ticked` 分支当前同步串三件重活：① `createCheckpoint` 全套临时索引操作（read-tree + add + write-tree + commit-tree，大仓秒级）；② `resolveChangeOwnership` 全量归属解析（逐文件 `git blame --line-porcelain` + 多轮批量 git，平台仓实测 39.8s / 本仓 15.5s）——而它只为「候选交付面提示」这一个 advisory 教学面服务；③ `triggerSync` 每 tick spawn 一次后台 node 子进程。勾选本该是毫秒级动作（P0-12 实测 5 格 3-4 分钟）。 方案：三条快路径 + 一条观测，全部 fail-open、不触碰权威门。 1. **ownership 快路径（大头，40s → ~0.3s）**：tick 不再调 `resolveChangeOwnership`，改为读落盘 ownership 缓存（`readOwnershipCache`，`.runtime/state/ownership-<change>.json`，此前只有写入方无读取方）+ 轻量新鲜度校验（纯函数 `ownershipSnapshotFresh`）：`rev-parse HEAD` 与快照 `head` 一致、且 `git status --porcelain -uall`（本就要跑的一次读数）解析出的路径集合与快照 `working` 文件集合一致 → 复用快照做候选面过滤并标注「ownership 快照复用」；不一致/缺失/legacyFallback → 回退现网旧口径（未过滤 + 「含他侧文件请删」）并提示原因。权威门（flow done / preflight 的即时 `resolveChangeOwnership`）零改动——R-03「判定以即时计算为准」不被削弱，tick 候选面本就是「候选仍需核对后抄」的 advisory。 2. **checkpoint 内容指纹短路**：`createCheckpoint` 在 read-tree 前先算工作区内容指纹（HEAD + `diff --name-only -z HEAD` ∪ `ls-files --others --exclude-standard -z` 的路径集，存在文件一次 `hash-object --stdin-paths` 批量取 blob sha，拼成清单文本——路径集是快照路径集的超集，超集指纹相同 ⇒ 快照树必然相同 ⇒ 短路无损）；指纹与上次成功存档后落盘的指纹一致 → 直接返回 `{kind:'noop', deduped:true}`，跳过全套索引操作。指纹文件放 gitDir（`sillyspec-cp-fp-<change>`，与 ref 同生命周期，`deleteCheckpointRef` 时一并清理）。指纹不用哈希摘要——blob sha 本身是内容哈希，清单全文即指纹，守住 checkpoint.js「仅 fs/path/仓内模块」零依赖测试钉。 3. **sync 时间窗去抖**：triggerSync 前查 `.runtime/state/tick-sync-debounce-<change>.json` 时间戳，窗内（缺省 60s，`SILLYSPEC_TICK_SYNC_DEBOUNCE_MS` 覆盖、0 关闭）跳过并提示「已合并，由下条命令 / flow done / watcher 收敛」；窗内跳过不写新戳。bg-sync 既有单飞锁 + rerunQueued 合并语义不变。 4. **计时观测**：tick 尾部往 `<runtimeRoot>/temp/task-tick-trace.jsonl`（temp/ 可删产物，与 flow-done-trace 同族）append 一行 `{ts, change, task, wallMs, phases:{checkpoint,ownership,sync,hint}, checkpointKind, syncDebounced, ownershipSource}`；`SILLYSPEC_TICK_TRACE=off` 关闭，写失败静默。

## D-core-engine-01hntn5p@v1 2026-12-31-flow-start-knowledge-perf——背景（2026-12-31 19:05 平台仓实测 flow start 知识注入冷路径 ~120s）：`flowKnowledgeDigest` 三处同步重活
状态：implemented
变更：2026-12-31-flow-start-knowledge-perf
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-31-flow-start-knowledge-perf/design.md
文件：docs/sillyspec/file-lifecycle.md, src/docs-debt.js, src/flow-parity.js, src/flow.js, src/fr-index.js, src/knowledge-graph-warm.js, src/knowledge-graph.js, src/knowledge-vector.js, test/flow-start-knowledge-perf.test.mjs, test/knowledge-graph-warm-race.test.mjs
最近确认：9482fa4cf04f201f9372dcfb7f5c095bace69311
理由：背景（2026-12-31 19:05 平台仓实测 flow start 知识注入冷路径 ~120s）：`flowKnowledgeDigest` 三处同步重活——① 图谱指纹 miss 后 `getKnowledgeGraph`/`buildKnowledgeGraph` 同步全量重建 75.4s（`buildKnowledgeGraphFresh` profile 实证：`addEdge` 去重线性 `some` 扫描占 63%，归档交付面按项目循环重复读 design.md/change-patch.json 5 次占 16.5%）；② `rankFrDigestForInjection` 35.2s（`partitionActiveByCoverage` 对 913 个来源变更逐个读归档 design/patch；60 个归档覆盖为空的来源逐条触发 `git rev-parse --all`（0.5s/次）并在首次触发 `git log --all --name-only` 全量索引 ~16-30s）；③ `renderThinDocsDebt` 23s（15 个模块逐个 2 次 `git log -1 -- <path>` + `rev-list --count`，单次 1.4-1.6s）。 改法： 1. **图谱（`src/knowledge-graph.js` + `src/knowledge-graph-warm.js` + `src/knowledge-vector.js`）**：`getKnowledgeGraph` 改 stale-while-revalidate——指纹命中走热缓存；指纹失配但版本匹配的旧缓存立即返回并触发后台刷新（`ensureGraphRefresh` 单飞锁 O_EXCL + detached 子进程）；无任何缓存时在时间预算（默认 2500ms，`buildKnowledgeGraphFresh` 内循环检查 deadline 超时抛 `GRAPH_BUILD_BUDGET_EXCEEDED`）内尝试同步构建，超预算降级返回 `null`（调用方跳过 scope 融合，保持词面路由/回退语义）、写 `.runtime/cache/knowledge-graph.degrade.json` 留痕并触发后台刷新。`SILLYSPEC_HOT_CACHE=off` 保持旧同步语义。`rebuildKnowledgeCache` 构建前后各算一次指纹，仅一致才写缓存，不一致重试一次、仍不一致不写盘（修 warm 与归档写盘竞态；marker 记 attempts/converged/fingerprint）。同时优化 `buildKnowledgeGraphFresh` 本身：`addEdge` 去重改 Set O(1)；归档交付面按变更目录记忆化解析（跨项目复用）；`moduleOf` 按文件记忆化；FR id 集合化——语义（节点/边/顺序）保持不变。 2. **FR 覆盖（`src/fr-index.js` + `src/flow.js`）**：新增 `resolveCoverageMap` 批量解析来源变更覆盖——归档覆盖按每个变更 `design.md`/`change-patch.json` 的 `mtimeMs:size` 指纹缓存到 `.runtime/cache/fr-coverage-cache.json`（指纹变化/新增变更即重算）；历史覆盖优先用调用方传入的 `historyLookup`（`flowKnowledgeDigest` 在 `readFrHistorySummary` 状态 ok 时传 `makeFrHistoryLookup`），缺失时走按 refs 指纹（`git rev-parse --all`）缓存的冷路径：`historyCoverageForNames` 两步查询（一次 `git log --all --pretty=format:%x1e%H%x1f%B%x1f` 取全部提交消息，命中变更名的提交再 `git log --no-walk=unsorted --name-only` 取文件列表），结果与 `coverageFromHistory` 等价并写入历史缓存；refs 指纹变化即失效。`rankFrDigestForInjection` 用 `resolveCoverageMap` 预填 `covCache`，`partitionActiveByCoverage` 口径不变。 3. **docs debt（`src/docs-debt.js` + `src/flow-parity.js`）**：`computeDocsDebt` 按模块缓存 behind 结果（`.runtime/cache/docs-debt-cache.json`）：条目含 `head/docHead + srcPaths/docPath key + srcCommit/docCommit/behind/neverCommitted/notes`；HEAD 与 key 匹配直接复用（零 `git log`）；HEAD 前进时先 `git merge-base --is-ancestor` 校验，再以一次 `git diff --name-only old..new` 判定受影响模块，仅重算受影响者（非祖先关系则全量重算）。`renderThinDocsDebt` 传 `budgetMs`（默认 1500ms）：超预算的未算模块延迟跳过（本次不出该行）、写 `.runtime/cache/docs-debt.degrade.json` 留痕并 spawn detached 预热子进程 `spawnDocsDebtWarm`（单飞锁，`warmDocsDebtCache` 全量算完落缓存）；thin 渲染跳过卡内失效引用检查（`includeInline:false`，不展示）。

## D-core-engine-4t6dnj70@v1 2026-12-31-flow-done-perf——背景（2026-12-31 平台仓 `flow done` 实测 100s，两次尝试）：尝试 1 在验收参数校验（`--acceptance agent` 缺
状态：implemented
变更：2026-12-31-flow-done-perf
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-31-flow-done-perf/design.md
文件：docs/sillyspec/file-lifecycle.md, src/change-ownership.js, src/flow.js, src/run/quick-audit.js, src/verify-postcheck.js, test/flow-done-perf.test.mjs
最近确认：ce481dc4e9d0421964b3c08661ee1c1273162fff
理由：背景（2026-12-31 平台仓 `flow done` 实测 100s，两次尝试）：尝试 1 在验收参数校验（`--acceptance agent` 缺 `--evidence`，exit 2、零写入）被拦，却已在入口顶部付掉 13.1s ownership（blame 9.3s）；成功轮 wall 84.8s 中 ownership 27.5s，ledger 阶段内 `verify.snapshotBuild` 等待 13.4s（`createVerificationInput` 建隔离快照的 worktree add/reset），而该仓 `test_strategy: skip` 且 `commands.lint` 未配置——test/lint 两项均 skipped，没有任何验证会执行。 改法三处（不改变归属/验证判定语义与输出）： 1. **ownership 下移 + 输入签名缓存（`src/change-ownership.js` + `src/flow.js`）**： - `flow.js` 把入口顶部的 ownership 解析块整体移到全部便宜确定性前置门之后（验收参数校验、spec 审批/漂移门、`--scope`、受管子包准入之后，子步序列/证据复验之前），被前置门拦下的尝试零归属成本。 - `change-ownership.js` 新增 `ownershipInputSignature`：从 `resolveChangeOwnership` 实际读取的同一批数据源计算输入签名——root/head/baseline、`status` 全量条目（xy/path/orig）、脏文件工作区字节内容、`ls-files -s` index blob、claims 状态文件内容（write-claims/claims/cli-claims/claim-bindings）、本变更声明面与他者声明面（经既有 `declaredPathsOf` / `collectForeignDeclarersUnified` 口径）、flow-state 相关字段（baseline_commit/mode/freeze_dirty/accept_dirty_gap/micro_anchor/spec_baseline）、worktree meta.json、解析选项（maxBlameLines/claimSessionId/exclusiveWorktree/runtimeRoot）；任一读失败返回 null（fail-closed 不复用）。 - 新增 `resolveChangeOwnershipCached`：签名一致且缓存快照 `inputSignature` 匹配、非 `legacyFallback`、head/baseline 一致（`ownershipCacheReusable` 纯函数）→ 复用落盘快照（`readOwnershipCache`）；否则重新解析并通过 `opts.cacheSignature` 让 `finishSnapshot` 把签名随快照落盘（缓存副本带 `inputSignature`，内存快照形态不变）。确定性降级快照（over-max-lines/lossy-utf8/file-level/deletion-unmatched——平台仓大文件常态）仍可带签名缓存复用（输入签名覆盖其内容输入）；瞬态 git 读失败（blame/status/commit-log/name-status/diff 失败或批量回退，`_transientFailure`/`cacheUnsafe`）不落签名，避免瞬态失败快照被缓存持久化；blame 失败同时标记该文件 `degraded`/`blame-failed`。 - 同轮内「预检时点签名 vs patch 冻结前签名」漂移重解析（`ownershipSnapshotSig`）保持不变；`flow.js` 记录 `close-trace` 缓存事件 `ownershipSnapshot`（hit/miss）。 2. **验证全 skipped 短路隔离快照（`src/run/quick-audit.js` + `src/verify-postcheck.js` + `src/verify-plan.js` + `src/flow.js`）**： - `verify-postcheck.js` 新增只读判定 `sideGatesWillExecute({ specBase, changeFiles })`（`commands.metrics` 已配置即真；`metrics_routes` 存在且命中变更面即真）。 - `quick-audit.js` 在快照构建前先归一 `precomputedRoles` 的 test/lint 角色：当两者均 `skipped`、调用方未声明外部可执行项（新增入参 `externalExecutable`）、且无会执行的侧门，走 verifyInput 隔离路径时跳过 `createVerificationInput` 快照与输入指纹计算；test/lint 仍按 precomputed 角色如实产出 skipped（含原 reason），对账/回执不变。任何不确定（缺角色、判定异常、有侧门、有外部项）一律照旧构建（fail-closed）；非 verifyInput 老路径（`createGateSnapshot`）不变。 - `verifyPlanRunnerAdapter` 新增 `externalExecutable` 选项透传到 gate；`flow.js` 的 micro/v3 两处 adapter 按计划是否含 `execChannel === 'shell'` 的显式项（`--verify`/`--check`）传入——有显式项即照旧构建快照。 3. **测试与文档**：新增 `test/flow-done-perf.test.mjs` 覆盖签名稳定/各分量失效/越界脏改/flow-state 字段失效、缓存命中与降级不复用、快照短路与仍构建、前置门零 ownership；同步 `docs/sillyspec/file-lifecycle.md` 中 ownership 缓存文件说明。

## D-docs-consistency-1a164n3y@v1 契约主本与样本落位（v1-draft 历史样本保留不改写）
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-002@v1
锚点：docs/sillyspec/spec-sync-contract-data-format.md:59
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断：契约主本维持工具仓 docs/sillyspec/spec-sync-contract-data-format.md（旧总纲 D-010@v1 数据格式域权威在工具仓）；新增样本落 docs/sillyspec/contracts/samples/v1-locked/，既有 v1-draft 样本（knowledge-entry.json / module-index-event.json）原样保留不覆盖（历史层）；平台仓镜像仍为 docs/contracts/spec-sync-contract-data-format.md（P1 产出，不由 T1 单方面修改）。

## D-core-engine-5rqt66z9@v1 CLI contract-sample 扩展 kinds 与真实输入来源
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-008@v1
锚点：src/stages/knowledge.js:956
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断：扩 `sillyspec knowledge contract-sample` kinds：evidence（取真实已归档变更 flow-state verify_plan 真实项 + change-patch 锚）与 diff-delete/diff-rename/diff-retry/diff-unknown-field（对真实归档变更目录真实文件运行 computeSpecOps 的真实输出；未知字段样本在真实 op 上附加确定性未知扩展字段并断言已知字段投影不变）；新增纯函数入 src/knowledge-contract-sample.js（零 fs，既有两 kind 不动），路由/帮助改 src/stages/knowledge.js:942 一带（既有 kinds 行为不变），同步 docs/sillyspec/file-lifecycle.md:486 命令描述；不改运行时路径。
故障面：扩展 contract-sample kinds 若改变既有两 kind 输出字段集或路由分发，会波及 T5 契约样本断言与下游消费方；新增纯函数若引入 fs 依赖会破坏零 fs 约定与单测可测性。
退役判据：契约 v1 不再新增样本种类、或 contract-sample 子命令整体并入统一契约校验器时，本扩展可收编重构。

## D-core-engine-1utkv7nf@v1 模块同键异摘要 / 同名不同源裁决口径——报冲突阻断（取代旧 T5 ours 优先）
状态：implemented
变更：2026-12-28-mm-t5-knowledge-gap
原编号：D-001@v1
锚点：src/merge-driver.js:292
最近确认：9a13947d
理由：用户选定「报冲突阻断」：双方均偏离 base 且彼此不同（同键异 payload / 异摘要）→ 输出行级冲突标记并记 conflict（exit 1），保留 base/双方原文交人工解；一方等于 base 仍取另一方；单侧删除语义沿用既有（base 有 / 对侧未动 → 取删除）。
故障面：同键分歧从静默择一侧变为 merge 冲突需人工解，增加合并摩擦；以「一方==base 仍自动取」与冲突标记定界最小化误报
退役判据：若后续引入独立机器记录/自动裁决且能证明不丢差异，再评估放宽

## D-core-engine-5miws78e@v1 共享样本 v1 扩展不修改已冻结 v1-locked 清单
状态：implemented
变更：2026-12-28-mm-t5-knowledge-gap
原编号：D-003@v1
锚点：src/knowledge-contract-sample.js:204
最近确认：9a13947d
理由：我的判断：不改 docs/sillyspec/contracts/samples/v1-locked/ 的已冻结 7 样本与 SHA256SUMS.json（T1 冻结摘要 / 回执已签），补缺样本另落独立样本组目录（自带 SHA256SUMS.json + 由 CLI 真实输出固化），P3 消费同组样本并比对摘要；具体目录名在 design 定。
故障面：若直接将补缺样本塞入 v1-locked 目录致 T1 冻结清单漂移；以独立目录 + 自有清单规避
退役判据：若未来契约升版本（v1.1）统一重算清单并双侧重新冻结核对时，本安排随版本合并而退役

## D-core-engine-542zsamu@v1 实现路径选方案 A——既有入口点状扩展 + 测试为证据（不新增 CLI 命令与 CI 步）
状态：implemented
变更：2026-12-28-mm-t5-knowledge-gap
原编号：D-004@v1
锚点：src/merge-driver.js:292
最近确认：9a13947d
理由：用户选定方案 A：在既有入口做点状扩展、验证证据全部落为可复跑 node:test（真实 git 仓库/CLI 子进程/共享样本）：① src/merge-driver.js 行类（index/changelog）同键三侧分歧→行级冲突标记 + conflict + exit 1，既有 ours 优先测试反转；② src/knowledge-contract-sample.js + src/stages/knowledge.js 的 contract-sample 扩 kinds（unknown-field-roundtrip / same-name-diff-source / same-key-diff-summary），真实输出固化到独立样本组（自带 SHA256SUMS），不改 v1-locked；③ 新增测试覆盖共享样本喂工具侧消费者（迁域/停用/图谱边/绑定/旧端往返/导出）、真实 git merge 驱动命中与 check-attr 验证、无驱动环境 `knowledge validate` 兜底、两机 100+100 合成合并 200 可追溯且重跑不增量、干净环境（空缓存+禁用退役组件）重建两遍输出一致；不新增 CLI 命令、不新增 CI 步（test job 自动跑，docs-gate 已有 knowledge validate）。
故障面：真实 git 子进程测试在 Windows/CI 不稳（复核机 e2e/install 曾 fail）；以跨平台参数（windowsHide、tmpdir、无 shell）与显式断言兜底
退役判据：若后续需要统一审计入口（P4 联验要求单命令证据）再评估升格方案 B

## D-core-engine-648a6wa0@v1 落选——新增 `knowledge gap-verify` 独立审计命令 + CI 步（方案 B）
状态：rejected
变更：2026-12-28-mm-t5-knowledge-gap
原编号：D-005@v1
锚点：未记录
最近确认：9a13947d
理由：落选方案 B：新增 `sillyspec knowledge gap-verify` 子命令（新叶子模块 + stages/knowledge 路由 + CI 新步）把四问打包为单条可复跑审计命令并输出 JSON 摘要。
否决理由：新增 CLI 面带动 help/命令卡/技能/文档/模块卡同步税，维护面大；命令逻辑与测试双轨易漂移，CI 时长增加——补缺性质不需要新命令
复潮条件：P4 联验明确提出「必须单命令复跑并消费 JSON 摘要」或需对第三方交付审计证据包时，可重议方案 B

## D-core-engine-0kbqlf6o@v1 落选——补缺校验并入 `knowledge validate` / doctor 诊断（方案 C）
状态：rejected
变更：2026-12-28-mm-t5-knowledge-gap
原编号：D-006@v1
锚点：src/stages/knowledge.js:327
最近确认：9a13947d
理由：落选方案 C：把可运行时化的校验（驱动命中/共享样本自检/重建一致性摘要）折入 `knowledge validate` 新检查项 / doctor 新诊断码，CI 现有 knowledge validate 步自动覆盖。
否决理由：validate 诊断面膨胀、把场景验证与常规校验耦合且拖慢常驻路径、改变既有退出码契约面；100+100 重场景不适合每次 validate 常驻
复潮条件：若需在生产/CI 对真实仓库常态巡检驱动占位与共享样本漂移（而非一次性补缺验收），可重议方案 C

## D-core-engine-1f3ady3g@v1 2027-01-02-crossrepo-merge-integrated-gate——根因：跨仓直达交付子包（如 MASTER `2026-12-28-multimachine-reliability-managed` 的 T0–T5，`chil
状态：implemented
变更：2027-01-02-crossrepo-merge-integrated-gate
原编号：D-000@v1
锚点：.sillyspec/changes/2027-01-02-crossrepo-merge-integrated-gate/design.md
文件：src/master-branch-ops.js, src/master-delivery-evidence.js, src/master-status.js, test/master-crossrepo-cri-gate.test.mjs
最近确认：555d02466d1b1447a806a46c9fae05a73b5c8e77
理由：根因：跨仓直达交付子包（如 MASTER `2026-12-28-multimachine-reliability-managed` 的 T0–T5，`childRepos` 仅 `sillyspec`）的内容直接提交到子仓默认分支，从不经集成分支 `worktree apply`，其 `master-branch.json branches[sillyspec].integrated[]` 恒为空；而 `merge_to_main` 的 `verifyCurrentRoundIntegrated`（CRI）对「已签发 delivered 轮次」的子包一律要求归属仓 `integrated[]` 有当前轮次精确条目 → 必报 `round_delivery_missing` 阻断 `merge_joint_invalid`。 做法：在 CRI（`src/master-branch-ops.js` `verifyCurrentRoundIntegrated`）的逐仓核验中，保持原有 integrated 条目判定为第一优先（命中即走原路径零变化）；未命中且该仓是子包的首个非 main 归属仓（`childRepos[childId]` 中第一个非 `main` key，与 master-status `resolveChildSpecBase` 同口径）时，改核「子仓直达交付证据」：子仓根经调用方 `repoRoots`（或 `cwd` 同源根表）或父 `specBase/local.yaml` `repos:` 解析 → `<子仓根>/.sillyspec` 存在 → 调共享新函数 `assessCrossRepoChildDelivery`（落 `src/master-delivery-evidence.js`，交付证据单一口径叶子模块）核子仓真实 specBase 的交付证据（与 master-status `inspectChild` 跨仓 `delivered` 判据同源：轻量 = 归档目录 + flow-state 子步全 done + close-receipt.md + change-patch.json + archive-manifest 语义锚一致；完整 = execute 完成 + QA pass）。证据齐备 → 视为满足集成要求（entries 记 `crossRepo: true`）；子仓 specBase 可用但证据缺失 → 报新原因码 `round_delivery_crossrepo_evidence_missing:<id>@<round>:<repo>:<basis>`；子仓 specBase 不可用 → 不进入跨仓分支，落回既有 `round_delivery_missing`（原 fail-closed 语义不变）。 为让 CRI 与 inspectChild 同源而不制造模块环（`master-status.js` 静态依赖 `master-branch-ops.js`，后者按设计禁止静态回引 master-status），把 inspectChild 已用的纯函数（`readProgressFacts`/`resolveCurrentExecuteQa`/`readPreservedQa`/`findStageReview`/`lighterSubstepsAllDone`/归档锚语义校验等）自 `master-status.js` 机械迁入叶子模块 `src/master-delivery-evidence.js`，两边共同 import，判定逻辑与文案逐字保持。 不做的选择：不逐文件核验交付文件是否在子仓默认分支——实测 T0/T1 的 `change-patch.json head` 非 main 祖先（后被 squash/重排），T2/T3 交付面含 `.runtime` 残渣不在 main；按文件/祖先核验会误杀真实已交付子包。跨仓直达交付的契约就是「交付即落默认分支」，故以子仓证据齐备判定。
