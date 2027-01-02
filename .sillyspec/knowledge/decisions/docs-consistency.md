# 决策知识 — docs-consistency

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-docs-consistency-006@v1 决策活跃库为文件型 knowledge/decisions/，不进 SQLite
状态：implemented
原编号：D-002@v1
锚点：未记录
最近确认：未记录（2026-11-07 清除历史测试污染值）
理由：文件型，与 knowledge/ 同构；progress DB 仍是进度唯一权威，不扩表
来源：2026-08-23-adopt-harness-practices

## D-docs-consistency-007@v1 docs-check 决策规则 advisory 起步，稳定后升 error
状态：implemented
原编号：D-003@v1
锚点：未记录
最近确认：未记录（2026-11-07 清除历史测试污染值）
理由：起步 advisory（warn 不阻断）；dogfood 一个稳定周期后另立小变更升 error
来源：2026-08-23-adopt-harness-practices

## D-docs-consistency-001@v1 decisions.md 记录契约扩展四字段，保纯函数提炼
状态：implemented
原编号：D-007@v1
锚点：未记录
最近确认：未记录（2026-11-07 清除历史测试污染值）
理由：扩展 brainstorm Step6 决策记录模板，四字段在决策产生时写入（锚点：src/…:NN、模块域：module-id、否决理由/复潮条件：rejected 必填）；decision-distill 保持纯函数机械提炼。放弃备选「archive 时 agent 辅助补推」——归档时上下文陈旧、LLM 补推易错、不可确定性测试
来源：2026-08-23-adopt-harness-practices

## D-docs-consistency-002@v1 方案A：复用现有管道（用户批准）
状态：implemented
原编号：D-001@v1
锚点：src/docs-debt.js:1
最近确认：8aab190
理由：锚点触碰走 docs-debt facts 注入形态（纯函数+同一注入点）；漂移检测走 doctor 既有检查项形态（同"决策待复核检查"先例）；不新增占位符体系/新步骤结构/新命令
来源：2026-08-24-decision-touch-cli-drift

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

## D-docs-consistency-008@v1 : 范围=提案摘果子五项，路径推断引擎与一站式 docs fix 本次不做
状态：implemented
变更：2026-09-08-docs-fix-capability
原编号：D-001@v1
锚点：未记录
最近确认：6db00e8
理由：用户确认按「有价值子集」立项：①解析修复（括号路径/省略号模糊引用/中文顿号拆分——消假阳性）；②`docs migrate --from/--to` 确定性批量路径迁移；③snapshot/archive 豁免；④`--json` 补 candidates 候选数组；⑤报告出口统一 stdout（用户同日新痛点实证添头，见 D-005）。路径推断引擎（置信度/上下文打分）、`docs fix` 一站式循环收敛、`--interactive`、`gate --delta-only` 明确不做——稳态（基线 0 + 行号重锚已有）无用武之地，YAGNI，等第二次批量事件再认领。

## D-docs-consistency-009@v1 : migrate 语义=确定性文本替换+替换后即校验，纯 file:line 引用面
状态：implemented
变更：2026-09-08-docs-fix-capability
原编号：D-002@v1
锚点：未记录
最近确认：6db00e8
理由：只做用户显式给定的 `--from/--to` 前缀/字面替换（确定性、零推断），改动面=docs check 所辖 .md 文件中的引用文本（file:line 记法）；默认 dry-run 列出计划，`--apply` 才写盘；写盘后自动跑一次 docs check 报告替换后失效数（防 from/to 给反）。不碰 git 历史、不改非引用文本。

## D-docs-consistency-010@v1 : 豁免双通道=目录约定优先 + frontmatter doc_type: snapshot
状态：implemented
变更：2026-09-08-docs-fix-capability
原编号：D-003@v1
锚点：未记录
最近确认：6db00e8
理由：双通道：①目录约定——路径含 `archive/` 或 `finished/` 段自动豁免（含平台仓 docs/sillyspec/finished/ 先例）；②frontmatter `doc_type: snapshot` 显式标注豁免。豁免=不计入 docs check 失效数（跳过校验），`--json` 的 skipped 汇总里可见。可 `--no-exempt` 关闭（排查用）。

## D-docs-consistency-011@v1 : 代码组织=方案A 薄新模块（migrate 复用 docs-check 提取器）
状态：implemented
变更：2026-09-08-docs-fix-capability
原编号：D-004@v1
锚点：未记录
最近确认：6db00e8
理由：方案A（薄新模块）：解析修复/豁免/candidates 全部改在 src/docs-check.js（提取与校验同文件，改解析不动提取器位置）；新增 src/docs-migrate.js 只做「复用 docs-check 导出的提取/校验 + 确定性替换 + dry-run/--apply」，CLI 接线仿 docs gate。理由：引用记法单一来源（顿号拆分/省略号跳过等解析规则若两处实现必漂移）；与 docs-gate.js 同构（薄判定+IO 分离）；方案B 独立实现 duplication 违 D-008 单一源精神，方案C 并入 docs-check.js 使该文件职责膨胀（已 1051 行）。用户预授权依据：立项前评估即按此形态描述并获"按有价值的内容帮我立项做吧"批准；纯代码组织细节不阻塞等待。

## D-docs-consistency-012@v1 : 报告出口统一 stdout——诊断文本走 stderr、报告走 stdout
状态：implemented
变更：2026-09-08-docs-fix-capability
原编号：D-005@v1
锚点：未记录
最近确认：6db00e8
理由：双轨出口规则：--json 模式保持 stdout 纯 JSON（已满足，不动）；非 JSON 模式下**报告内容（✅/❌ 失效清单/重锚报告/修复回执/修复指引）统一 stdout**（机器可捕获、可管道），stderr 仅留运行时诊断（⚠️ warnings、配置错误、内部异常）。docs gate 失败输出同样归一 stdout。采纳依据：用户实测新痛点，属解析修复项添头（第 5 小项）；不采纳「统一全 stderr」——报告是主输出、管道场景 stdout 才能进下一跳。

## D-docs-consistency-013@v1 : REF_RE 正则采用展开循环形，原子序列形 ReDoS 实证否决
状态：implemented
变更：2026-09-08-docs-fix-capability
原编号：D-006@v1
锚点：未记录
最近确认：6db00e8
理由：否决原子序列形，采用展开循环形 `[A-Za-z0-9_.\-\/]*(?:\([A-Za-z0-9_.\-\/]+\)[A-Za-z0-9_.\-\/]*)*`。否决理由：Design Grill 实证原子序列形为经典 `(a+)+` ReDoS——对无 `:N` 后缀的长 token 指数爆炸（n=24→1.2s、n=30→73.8s/token），GitHub 源码 URL/Java FQN 类常见文本即触发挂死 docs check；「两分支首字符不相交→无灾难回溯」推理不成立（只覆盖分支间歧义，未覆盖 plain 分支跨外层迭代的划分歧义）。展开循环形每次迭代必含括号段→划分唯一→线性（Grill 已验证 6 行为用例等价、evil 用例 0.01ms）。

## D-core-engine-005@v1 跨变更语义护栏的强制级别：advisory 注入系，不做硬阻断
状态：implemented
变更：2026-09-11-cross-change-decision-guard
原编号：D-001@v1
锚点：未记录
文件：src/decision-distill.js
最近确认：358af35
理由：**方案 A——三层 advisory**：①决策条目增机械可解析「文件：」字段（存量条目用锚点路径提取兼容，零迁移）②quick 进场按候选文件（--files+脏文件）反查知识库 implemented/rejected 决策 + git log 近 7 天他者变更交付归因，命中注入 advisory、零命中静默 ③quick --done 对「他者交付的测试文件断言行被改」输出 WARNING 级点名（具体断言+交付变更+决策指针），建议理由写进 quicklog --solution。全部非阻断，单开关 semantic_guard.enabled 默认开。

## D-core-engine-011@v1 范围=7 份 scan 文档刷新闭环，不碰模块卡/map 结构/knowledge（复潮边界记录）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-001@v1
锚点：未记录
最近确认：318e80c
理由：只做 scan 7 文档（docs/<project>/scan/*.md）。模块卡归 archive（sync-module-docs）、_module-map 结构归 `modules rebuild --force`（merge 语义，手动字段全保留）、knowledge 是人工追加域——refresh 越界会变成第三个写入方，重新打开 D-7 推迟方案 C 的双轨问题。知识库 decisions/core-engine.md D-001@v1（ir-stage-p3d）原句「增量 scan 引擎不做（scan facts 全量幂等，增量属 scan 域）」是范围切割非方向否决——本变更即 scan 域立项，复潮条件满足。

## D-core-engine-012@v2 基线语义=per-doc bump + 消费方三方对齐（scan-diff 取最旧 / scan-staleness 取最旧 / worktree-guard 经 D-007 握手）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-003@v2
锚点：未记录
最近确认：318e80c
理由：per-doc bump 不变（只推进本次核对过的文档）。v1 漏盘了第三个消费方 scan-staleness（src/scan-staleness.js:49-57「任一文档代表整批」break 首个命中——readdirSync 顺序决定读到新/旧基线，per-doc bump 后 advisory 会随机失真）；且 v1 对 worktree-guard 的论证有误：guard 写入用 40 位全哈希（src/run/stage.js:291 rev-parse HEAD）而 frontmatter 盖章 7 位短哈希（src/scan-postcheck.js:528 --short），worktree-guard.js:214 精确比对**恒不等**——「异基线触发保护、同基线放行」的前提不成立，实际是 guard 存在即恒拦。修正：①scan-diff readSourceCommit 聚合=最旧提交时间（v1 原案）；②scan-staleness 同口径改「收集全部 source_commit、按最旧（落后最多）计」——最坏情况口径，宁可多提醒不漏报；③worktree-guard 交互由 D-007@v1 握手机制解决，7/40 位错配作为存量 bug 在本变更顺带修复（归一化比对）。
supersedes：D-003@v1

## D-core-engine-014@v1 Grill 复核 P2 收口——聚合键改「落后最多」（拓扑）+ --done 内容比对门 + finalize specDir 口径
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-009@v1
锚点：未记录
最近确认：318e80c
理由：①聚合键从「提交时间最旧」改为「落后最多」：对去重基线集逐个 rev-list --count，取计数最大者（拓扑序免疫日期倒挂，且直接就是保守目标本体——落后最多=漂移窗最大）；N≤去重基线数，成本可忽略。②finalizeRefresh 内 specDir = platformOpts?.specRoot || null 再传 runScanPostCheck（对齐 scan-profile.js:356 executeScanFinalize 口径）。③①拍在 guard.refreshDocs 各条目记文档内容 sha256；--done 逐文档比对——内容未变者**默认不 bump**，打印「未编辑即盖章」提示，需显式 --docs 点名或 --force 才推进（工单零改动文档本就不该吃新基线）。附带 P3 措辞修正：①拍写面表述补 _facts.md；FR-5 ④dirty 明确 --force 不可越；staleness 聚合条目从 FR-7 挪入 FR-4；审计平台路径根=resolveRuntimeRoot(platformOpts, specBase)。

## D-core-engine-016@v2 重定范围——四件事编队（supersedes D-001@v1 五刀编队）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-001@v2
锚点：未记录
最近确认：7438d34
理由：范围收成四件事（用户裁定原文「范围收成四件事：路径声明的 blast、追赶重定价、span 标题、高报记账」）：①blast 轴项目化（D-008）②追赶重定价（D-003 保留）③span 标题（D-004 保留）④高报记账（D-005 保留）。刀 1/5 作废（D-002/D-006 superseded）；变更名保留不改（内容重定，目录 churn 无收益）。
故障面：范围仍跨三模块+scan 文档——rebuild 保留手工字段（D-008）与九消费点切换是两大执行风险，分别以回归测试与逐点处置表对冲。
退役判据：若路径声明面实证维护成本过高（声明漂移没人管），重审是否引入 scan 自动推导建议（仍需人工确认落 map）。

## D-docs-consistency-014@v2 rebuild 保留机制实证修正——--force 文本回插（supersedes D-008@v1 的 rebuild 表述，其余条款不变）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-008@v2
锚点：未记录
最近确认：7438d34
理由：修法改为：--force 重发射时从 existingMap 文本提取顶层 blast 段原样回插（未知顶层段通用回插）；回归钉断言「--force 写盘后 blast 段在场且字节不变」。v1 其余条款（map 主声明/local 只升/未命中 S1/禁回退词表/不留 legacy）不变。
故障面：文本回插对坏形态 blast 段（手写残缺 yaml）的容错——提取失败时警告并丢弃该段（rebuild 本就是重建语义，宁失勿错），回归钉覆盖健康段。
退役判据：同 D-008@v1。

## D-core-engine-018@v1 sillyspec 自举声明表口径——S3 钉真运行时域、门禁判定文件 S2、core-engine 不整模块标价
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-010@v1
锚点：未记录
最近确认：7438d34
理由：**S3+evidence 只钉真正的会话/租约/worktree/dispatch 路径**（runtime 会话域文件、worktree 模块、dispatch 域）；**门禁判定文件最多 S2**（stage-contract/verify-postcheck/verify-probes/ceremony-tier/review-tier/change-risk-profile/quick-gate-profile/probe7-anchor-check/run/gates 等）；**core-engine 不整模块标价**（datetime/constants/fs-atomic/taskcard 等零声明）。按此口径 api-matrix 类变更新架构下 = S2（8 文件 span），不是 S3——「改门禁判定白名单」与「改会话租约」不同价。具体路径清单在 design 落全量表。
故障面：声明表与模块演化脱节（新文件落错价）——map 评审流程可见，scan 层不自动改价（宁缺勿错）。
退役判据：无。

## D-docs-consistency-005@v1 非目标显式清单＋合规项
状态：implemented
变更：2026-09-19-review-material-pack
原编号：D-005@v1
锚点：docs/prompt/_extract.mjs
最近确认：7438d34
理由：非目标：不改评审轮次（S2/S3 菜单不动）、不改填卡步骤（plan.js:500 的 batch 子代理另立变更或明示非目标）、不动事实面计量（⑥ 另走 quick）、不吞 verify 级联死锁两轮（已有 postmortem ql-013）。**合规项（本变更触 src/stages/*.js prompt，CLAUDE.md 规则 19）**：改完必须重跑 `node docs/prompt/_extract.mjs` 并同步 docs/prompt/*.md——列入文件清单，防 doc-ref-check 层面返工。**自指纪律**：本变更在评审域，brainstorm 完成门按当时 design 定档且只升不降——risk_level 必须在该 --done 前写入 frontmatter（否则关键词定顶格、把要省的钱先花掉）。
故障面：无。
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

## D-docs-consistency-015@v1 本仓自举表——定制而非照抄六域（migration 族 + scheduling 族含 dispatch）
状态：implemented
变更：2026-09-19-span-risk-pattern-migration
原编号：D-004@v1
锚点：未记录
最近确认：c796534
理由：定制：migration 族（migrate/migration/migrations）+ scheduling 族（dispatch/scheduler/scheduling/cron/job/jobs），共 9 token。依据：①现行六域中 auth/permission/billing/lock 在本仓 src/ 零路径实体（grep 实证无 auth/billing/permission 命名文件；lock 无 lock 命名文件）——声明无实体的域是死配置，违反「项目自己的危险面自己声明」口径；②migration 族保住现行命中面（src/migrate.js、src/docs-migrate.js 今日即被 migrations?/migrate 命中——迁移工具/文档迁移是本仓真风险域）；③scheduling 族是本 dispatch/异步任务域的自 declaration（现行通用表 schedul(?:er|ing)|cron|jobs? 在本仓恰零命中，dispatch 词不在通用表——本仓按自身模块图补 declaration：src/dispatch/、src/review-dispatch.js），这是迁移的立意本身：声名面反映项目实况而非全宇宙猜测。行为面如实登记：本仓 dispatch 域文件自本变更起 span 命中→S2 / quick L2（比现行严）——这正是声明面该有的灵敏度。
故障面：dispatch 域灵敏度上升带来的误伤面（纯文档性 dispatch 改动也被 quick L2 提示）——L2 是 advisory 不阻断；dispatch 域确属异步任务风险域，误伤面可接受。
退役判据：本仓模块图重构使 dispatch/migration 域消亡时随 map 评审退役。

## D-unmapped-435@v1 决策值集正典=写入白名单与蒸馏入选集并集（8 类 7 态单一源）
状态：implemented
变更：2026-10-20-decision-caliber-unify
原编号：D-001@v1
锚点：src/decision-values.js
最近确认：8227bd0a861f8d1e52aa56ce90ae7626b84c6a71
理由：正典集取并集（type 8 值=status quo 蒸馏 7 类加 scope；status 7 值照旧）且 implemented 计入蒸馏入选：蒸馏 7 类集是修 feasibility 漏选事故的既定意图、scope 排除是文档明载刻意设计；知识库入选输出值本叫「状态：implemented」，输入声明 implemented 却永不入选是遗留缺陷，纳入才写读闭合。单一源 src/decision-values.js，brainstorm 提示清单改常量插值（源头不可漂移）

## D-docs-consistency-016@v1 2026-11-04-archive-baseline-entry——在 src/decision-distill.js 的 distillIntoKnowledge 注入「叙事基线条目」：parseDecisions 后构造 b
状态：implemented
变更：2026-11-04-archive-baseline-entry
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-04-archive-baseline-entry/design.md
文件：src/archive-baseline-replay.js, src/decision-distill.js, src/knowledge-match.js, test/archive-baseline-entry.test.mjs
最近确认：8664008791f4f457425593045ccc2416ca3ff9aa
理由：在 src/decision-distill.js 的 distillIntoKnowledge 注入「叙事基线条目」：parseDecisions 后构造 buildBaselineEntry（读 design 做法概述段、flow-state 标题、change-patch 交付面，模块匹配派生域），合格即以 D-000@v1 人工条目同构形态进 batch，走既有 入选/幂等/发号/写入 机器（零新写入路径）。存量回放经同一函数的 baselineOnly 参数只写基线不碰人工存量（src/archive-baseline-replay.js 编排扫描/门控/幂等预扫，词表参数化）。排序去重挂 src/knowledge-match.js 的 scoredHuman 比较器（同文件内原编号 D-000 者降位）。选此方案而非复活槽4 收割/归档检索通道的原因：槽4 已于 2026-11-02-slot4-harvest-retire 下线（产物全模板底稿致停车场膨胀，刚治理完）；检索通道（B）被评审与数据实测双重否决（D-002 边界治理成本/双通道维护/与蒸馏重复）。

## D-docs-consistency-017@v1 2026-11-30-refs-length-cap——REF_RE/SYMBOL_REF_RE 的文件段 `[A-Za-z0-9_.\-\/]*` 改 `{0,256}`、括号段内容 `+` 改 `{1,256}`
状态：implemented
变更：2026-11-30-refs-length-cap
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-refs-length-cap/design.md
文件：src/docs-check.js, test/refs-length-cap.test.mjs
最近确认：01f748f01becc31b2dfd513ea63ab20d9fe7482a
理由：REF_RE/SYMBOL_REF_RE 的文件段 `[A-Za-z0-9_.\-\/]*` 改 `{0,256}`、括号段内容 `+` 改 `{1,256}`、括号后段 `*` 改 `{0,256}`。字符类含 `.` 时，无限量词在未命中 `\.(ext)` 前需逐字符回退，整行 O(L²)；帽把每次尝试限制在常数窗口内。正常路径长度远小于帽，检出结果不变（C1 形态回归锁定）。

## D-docs-consistency-018@v1 2026-11-30-design-facts-close-index——删除逐路径 BFS 的 suggestClosePaths，新增 buildBasenameIndex(root)：一次受控 BFS（跳 node_module
状态：implemented
变更：2026-11-30-design-facts-close-index
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-design-facts-close-index/design.md
文件：src/design-facts.js, test/design-facts-close-index.test.mjs
最近确认：c7c446e3ce55dde82c0545a59a6771edca557fe4
理由：删除逐路径 BFS 的 suggestClosePaths，新增 buildBasenameIndex(root)：一次受控 BFS（跳 node_modules/.git/dist 等，8000 文件帽）建 basename→相对路径数组（同名保留 3 条最短）；validateDesignFileList 内 closeIndexCache 按根缓存，失效路径建议改查索引。

## D-docs-consistency-019@v1 2026-11-30-docs-symbol-cursor——符号锚二遍扫描引入 symCursor/symLine：每匹配前仅推进上锚到本锚之间的换行计数，docLine=symLine；与行号式游标口径一致，去掉每条全
状态：implemented
变更：2026-11-30-docs-symbol-cursor
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-docs-symbol-cursor/design.md
文件：src/docs-check.js, test/docs-symbol-cursor.test.mjs
最近确认：f73f8defb9ba3736d604644acc3ad910a26f8512
理由：符号锚二遍扫描引入 symCursor/symLine：每匹配前仅推进上锚到本锚之间的换行计数，docLine=symLine；与行号式游标口径一致，去掉每条全文切片分配。回归钉住混排行号与 60 条逐条正确。

## D-docs-consistency-020@v1 2026-11-30-docs-refs-linear——collectDocRefs 重写：按行 split，再按空白/反引号/引号/尖括号/竖线/中文标点切 token；token 无 ':' 直接跳过；先 ^..
状态：implemented
变更：2026-11-30-docs-refs-linear
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-docs-refs-linear/design.md
文件：src/docs-check.js, test/docs-refs-linear.test.mjs, test/docs-symbol-cursor.test.mjs
最近确认：836dbbb87332db468c48f2dbaab48b7a95142f57
理由：collectDocRefs 重写：按行 split，再按空白/反引号/引号/尖括号/竖线/中文标点切 token；token 无 ':' 直接跳过；先 ^...$ 锚定 REF/SYMBOL 全匹配（单起点 O(段长)，长 pad token 仅常数成本），锚定失败才在 token 内做两次 matchAll 回退（markdown 链接/相邻引号内嵌，token 有界）。docLine=行索引。金标准语料与旧全文正则逐项对拍。

## D-docs-consistency-021@v1 2026-11-30-misc-loose-ends-sweep——巡检结论：runDecisionRules 零生产调用（仅测试），在 JSDoc 显式标注未接线与接线热点；knowledge-vector 已有 AbortS
状态：implemented
变更：2026-11-30-misc-loose-ends-sweep
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-misc-loose-ends-sweep/design.md
文件：docs/sillyspec/platform-interface-map.md, src/decision-distill.js, src/docs-check.js, src/fr-index.js, test/decisions-lifecycle.test.mjs, test/knowledge-write-atomic.test.mjs, test/misc-loose-ends-sweep.test.mjs
最近确认：71e3815752a2073bb846b22bd9cfa8afbecb252a
理由：巡检结论：runDecisionRules 零生产调用（仅测试），在 JSDoc 显式标注未接线与接线热点；knowledge-vector 已有 AbortSignal.timeout 与 fail-soft，无越界缺陷；docs-check applyFix 多引用按行内降序替换（无偏移错位）。修复前批锁落点回归：.distill.lock/.fr-index.lock 改置 knowledgeRoot 根，避免零输出路径凭空创建 decisions//fr/ 子目录（幂等测试钉）。

## D-docs-consistency-022@v1 2026-12-17-docs-gate-ignored-head-reader——`src/docs-check.js` 的 `createHeadReader` 现用 `git status --porcelain` 判未跟踪，但 giti
状态：implemented
变更：2026-12-17-docs-gate-ignored-head-reader
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-17-docs-gate-ignored-head-reader/design.md
文件：src/docs-check.js, test/docs-check-against-head.test.mjs
最近确认：8dd84de613f1a2096545d9ffc55d929034e2de07
理由：`src/docs-check.js` 的 `createHeadReader` 现用 `git status --porcelain` 判未跟踪，但 gitignore 的 目录不会出现在普通 status 中，其下文档被误当「干净：磁盘即 HEAD」读盘校验（坑 2026-12-17-docs-gate-gitignored-changes-dir-counted：`.sillyspec/changes/` 等忽略文档使本地 docs gate --against HEAD 失效数虚高、pre-push 恒拦）。改为给 status 命令加 `--ignored`，把 `!!` 未跟踪忽略条目单独收集（目录记前缀、单文件记精确路径），在 `st === undefined`（普通 status 无记录）时按 HEAD 无此文件处理（readText 返回 null、existsAt 返回 false）。 已跟踪文件即使位于忽略目录内，普通 status 仍会出现 M/D/R 条目，走原分支不受影响；非 git 仓 回退与未跟踪 `??` 目录前缀逻辑保持不变。

## D-docs-consistency-023@v1 2026-12-17-archive-impact-audit-tsx-paths——`src/archive-delta.js` 的 `auditModuleImpactAgainstDiff` 原来用全文反引号正则收集矩阵文件路径： 扩展名枚
状态：implemented
变更：2026-12-17-archive-impact-audit-tsx-paths
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-17-archive-impact-audit-tsx-paths/design.md
文件：src/archive-delta.js, test/archive-closeout-mech.test.mjs
最近确认：2a5b5642cea9ad6f15b4cd807a0d355cd521f55b
理由：`src/archive-delta.js` 的 `auditModuleImpactAgainstDiff` 原来用全文反引号正则收集矩阵文件路径： 扩展名枚举只有 `js|mjs|ts|py|java|md|yaml`（缺 `tsx/jsx/mts/cts/json/sql/sh`），且只认反引号包裹的 单元格——矩阵 `.tsx` 行与裸路径单元格恒漏识别，说明段反引号路径（如 `_module-map.yaml`）反被计入。 改为 `collectModuleImpactFiles`：只扫描 `## 模块影响矩阵` 节内的表格；按表头「文件/路径/file/path」 列定位文件列（找不到时全表单元格兜底）；单元格内反引号路径与裸路径同等识别，按扩展名通配 `\.[A-Za-z0-9]+$` 收集（覆盖 tsx/jsx 等），过滤 `...` 截断路径与说明段文本。第三重模块归属 审计保持原实现不变。

## D-docs-consistency-024@v1 知识条目 UID 格式由 T5 直接定义并写入工具仓契约主本
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-001@v1
锚点：.sillyspec/changes/2026-12-14-sillyspec-c1-c3-knowledge/design.md:10
最近确认：384b36bb
理由：用户选定：T5 在本变更直接定义知识条目 / 模块索引事件的 UID 与版本语义，写入工具仓契约主本 docs/sillyspec/ 的知识条目章节；T1 立项时 A1 范围缩为证据 / 差异结构 + 联合 P1 冻结 v1-locked。总纲 MASTER §2 T1 行需回写并追加 decisions（按总纲 §7 颗粒度调整规则）。
故障面：T5 定义的 UID 格式在 T1+P1 冻结校准時被改动，而 P3 已按旧草案开发双读——以「本变更产出即 v1-draft 知识条目节、冻结只校准样本值不改形态」+ 冻结前 P3 只做隔离样本开发缓解
退役判据：契约 v1-locked 冻结后本决策完成使命，UID 格式以契约主本为准

## D-core-engine-110@v1 新发号 D 号与 FR 号同时切换为确定性短哈希，存量数字号零触碰、读侧双形态
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-002@v1
锚点：src/decision-distill.js:879
最近确认：384b36bb
理由：我的判断（收尾一轮用户未答，按推荐项落盘，用户可否决）：D 与 FR 两个发号器同时替换为基于 (changeName, localId) 的确定性短哈希；存量条目保留数字号不迁移；全部读侧正则改双形态 `-(?:\d+|[a-z0-9]{6,8})`。依据：两套发号器同病（本机扫描 max+1），只切其一会把 FR 撞号原样留下；全库无按全局号尾段数值排序的比较器，切哈希不破坏时序语义；域/尾段分界在 base36 下无歧义（尾字符集不含 `-`）。
故障面：漏改任一静默失配正则则新号条目在对应消费面「隐身」且无报错（图谱边 / doctor 计数 / repair-paths 扫描）；以「双形态正则单一源派生 + 每处受阻点带新号正例」兜底
退役判据：若未来引入中心发号服务（总纲 §6 当前明确不做），本地哈希发号可退役

## D-docs-consistency-025@v1 契约主本与 v1-draft 样本在工具仓的落位
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-010@v1
锚点：src/fr-index.js:211
最近确认：384b36bb
理由：我的判断（Step 5 设计确认轮用户已过目并选「确认」）：主本 docs/sillyspec/spec-sync-contract-data-format.md（与平台仓镜像副本同名，便于摘要比对），本变更只写「知识条目 / 模块索引事件」章节并以状态头标明 v1-draft 未锁定，证据 / 差异结构章节留 T1(A1)；样本落 docs/sillyspec/contracts/samples/v1-draft/knowledge-entry.json 与 module-index-event.json，由本变更实现的 CLI 子命令真实输出固化。
故障面：T1(A1) 立项时改动 T5 已写章节的形态——以 D-001 故障面缓解（冻结只校准不改形）+ 状态头显式 draft 兜底
退役判据：契约 v1-locked 冻结后，路径与状态头由契约自身治理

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

## D-docs-consistency-026@v1 收尾登记——跨仓待办（总纲回写 / P3 七处正则）与 D-019 观察口径确认
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-022@v1
锚点：docs/sillyspec/spec-sync-contract-data-format.md:1
最近确认：384b36bb
理由：①跨仓待办（归总纲维护人 / P3 子包，本包不提交）：(a) 平台仓总纲 MASTER §2 T1 行回写（T5 已直接把知识条目 / 模块索引事件 UID 与版本语义写入工具仓契约主本，T1(A1) 范围缩为证据/差异结构 + 联合 P1 冻结 v1-locked；总纲 §7 颗粒度回写 + 追加 decisions）；(b) 平台仓 P3 七处受阻正则（backend 5 / frontend 2）切双形态哈希尾并按 D-014 加编号结束边界 `(?![a-z0-9])`，同步 P3 四处既有缺口（按总纲 P3 卡片登记）；(c) P4 开启 `knowledge.mint_scheme: hash` 前确认 P3 双读落地。②D-019 观察确认：same-side-dup 冲突组成员（sideDupConflictKeys）刻意不进入全局 dup-global 聚合——该组已经以 same-side-dup 冲突标记闭合输出并 exit 1（所有原文保留、不归约），若再入 dup-global 会把同一段二次包裹进第二个冲突组造成重复输出；自动迁移 / 并集无损语义不受影响，属报告口径设计取舍而非缺陷（如未来要并列计数可在 doctor 展示层单独列，不在 driver 改输出结构）。
故障面：总纲回写若不完成，T1(A1) 立项可能按旧总纲把知识条目 UID 章节当空白重写（D-001 缓解：主本 v1-draft 只校准不改形）；P3 未落前手动启 hash 会让新条目在平台检索隐身（config-validate warn）
退役判据：总纲回写与 P3 双读完成并 v1-locked 后本登记退役

## D-setup-009@v1 Wave 4~6 独立复核返修——mint_scheme 补 local.yaml.example；merge_driver_registered 对未启用知识库面仓跳过；file-lifecycle 正文落地
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-023@v1
锚点：src/doctor-diagnostics.js:2638
最近确认：384b36bb
理由：①renderExample 的 # knowledge: 段补 # mint_scheme: numeric 示例行（含 knowledge 首段 + mint_scheme 末段 token），config-schema 套件回绿；②detectMergeDriverRegistered 对「未启用知识库面」的仓（无 .sillyspec/knowledge、无 merge=sillyspec-* 规则、无 merge.sillyspec-*.driver 配置三者皆无）跳过不告警（pass:true, skipped:true），有知识库面或已有任一配置/规则才做三查并给 setup 指引——保护全新/临时仓 doctor exit 0 契约；merge-driver-install 测试医生用例补建 .sillyspec/knowledge 并加 fresh git 仓 skip 断言；③file-lifecycle.md 正文补「知识库多机协作文件与子命令」节（.gitattributes / merge driver 退出码 / doctor 三查 / mint_scheme / 三新子命令）。
故障面：已有 .sillyspec/knowledge 但从未运行 setup 的仓仍报 WARNING（预期——正是需 setup 指引的目标仓）；全员未装且无 knowledge 的仓 doctor 保持退出 0（原契约）
退役判据：若 doctor 退出码契约改为 warning 也退 1（全仓级变更），本跳过口径重审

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

## D-docs-consistency-1a164n3y@v1 契约主本与样本落位（v1-draft 历史样本保留不改写）
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-002@v1
锚点：docs/sillyspec/spec-sync-contract-data-format.md:59
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断：契约主本维持工具仓 docs/sillyspec/spec-sync-contract-data-format.md（旧总纲 D-010@v1 数据格式域权威在工具仓）；新增样本落 docs/sillyspec/contracts/samples/v1-locked/，既有 v1-draft 样本（knowledge-entry.json / module-index-event.json）原样保留不覆盖（历史层）；平台仓镜像仍为 docs/contracts/spec-sync-contract-data-format.md（P1 产出，不由 T1 单方面修改）。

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
