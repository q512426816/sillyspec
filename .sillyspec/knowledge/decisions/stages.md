# 决策知识 — stages

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-core-engine-002@v1 防复潮注入挂 brainstorm Step2（knowledge-match 扩展），不新建步骤
状态：implemented
原编号：D-006@v1
锚点：未记录
最近确认：未记录（2026-11-07 清除历史测试污染值）
理由：扩展 knowledge-match 扫描 knowledge/decisions/，Step2 加载上下文时命中即注入否决理由与复潮条件；不加新步骤、不动 Step3+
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

## D-stages-001@v1 doctor 漂移检测优先并入既有 step
状态：implemented
原编号：D-002@v1
锚点：src/stages/doctor.js:1
最近确认：8aab190
理由：优先并入既有检查段（决策待复核检查同段或汇总报告前），避免 doctor 步骤数再动（上一变更六步化已连带改 6 个测试）
来源：2026-08-24-decision-touch-cli-drift

## D-runtime-001@v1 决策触碰注入必须覆盖 Wave 步 prompt
状态：implemented
原编号：D-003@v1
锚点：src/run/prompt.js:502
最近确认：8aab190
理由：双渲染点：既有第 4 步注入（重入/reset 场景）+ Wave 步 prompt 追加渲染（buildWavePrompt 复用同一 facts 计算，changedFiles=porcelain ∪ baseline..HEAD），无新占位符
来源：2026-08-24-decision-touch-cli-drift
supersedes：无（修订 design 初稿注入时机）

## D-stages-002@v1 CLI 漂移检测双轨：git 比较 + version 兜底
状态：implemented
原编号：D-004@v1
锚点：src/doctor-diagnostics.js:933
最近确认：8aab190
理由：git 轨（有 .git 时 commit+归一化 remote 同源比较）+ version 兜底轨（package.json version 双仓比较）；同 version 不同 commit 的热改残余盲区显式声明
来源：2026-08-24-decision-touch-cli-drift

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

## D-cli-entry-002@v1 : 方案A 三件套——核验 gate + design-init 骨架 + _facts 注入
状态：implemented
变更：2026-09-07-ir-stage-p3c
原编号：D-003@v1
锚点：未记录
最近确认：6c3509b
理由：方案A：①validateDecisionModuleRefs（纯函数+brainstorm 末步 gate 接线，D-002 语义）②design-init CLI 命令（design.md 十三章节骨架：决策追踪表从 decisions.md 当前版本 D 条目预填、文件变更清单表骨架；Step 6 prompt 卸责为填骨架、不强制——存量手写路径保留）③brainstorm Step2 注入 docs/<project>/scan/_facts.md（存在时全文注入，红线同 scan：禁止重新 grep 底稿覆盖的机械事实）。拒绝方案B（新 YAML 载体：agent 手写前科、与 decisions.md 双写漂移）。

## D-stages-003@v1 : 三个阶段点展示分工（execute 全表 / verify 一行 / archive 全表）
状态：implemented
变更：2026-09-10-change-scope-audit
原编号：D-005@v1
锚点：未记录
最近确认：3f22d6b
理由：用户问「是不是应该在执行完成阶段就展示下更好呢」——采纳：execute --done 是代码改动冻结点且修正成本最低（agent 还在 execute 上下文可当场消化 ⚠️：补 design 声明或 output 注明）。verify 阶段禁改源码，全表必重复 → 一行漂移确认（与 execute 时点对比）。archive --confirm 是用户最终决策材料 → 全表复现。

## D-core-engine-005@v1 跨变更语义护栏的强制级别：advisory 注入系，不做硬阻断
状态：implemented
变更：2026-09-11-cross-change-decision-guard
原编号：D-001@v1
锚点：未记录
文件：src/run/prompt.js, src/run/quick-audit.js
最近确认：358af35
理由：**方案 A——三层 advisory**：①决策条目增机械可解析「文件：」字段（存量条目用锚点路径提取兼容，零迁移）②quick 进场按候选文件（--files+脏文件）反查知识库 implemented/rejected 决策 + git log 近 7 天他者变更交付归因，命中注入 advisory、零命中静默 ③quick --done 对「他者交付的测试文件断言行被改」输出 WARNING 级点名（具体断言+交付变更+决策指针），建议理由写进 quicklog --solution。全部非阻断，单开关 semantic_guard.enabled 默认开。

## D-stages-004@v1 排查结论：ql-020 任务行是设计内行为；真缺陷是 quick --done 自动归档竞态（防护已落地，热修让位并行会话）
状态：implemented
变更：2026-09-11-cross-change-decision-guard
原编号：D-002@v1
锚点：stages/quick.js
文件：src/run/complete-handlers.js
最近确认：358af35
理由：**任务行追加是设计内行为**（quick 启动契约：对每个关联变更 tasks.md 追加 `- [ ] <ql-id> <任务描述>`，stages/quick.js step1；关联本身是协作声明——两变更共享 decision-distill.js，ql-020 allowedFiles 含该文件），保留该行不覆盖，本变更任务追加其下。**真缺陷（quick-done-autoarchive-misfire 缺陷②，ql-20260819-010 只修了缺陷①）**：closeQuickLinkedChanges 阶段闸允许集含 brainstorm，stage_status=completed 闸只堵「brainstorm 完成→plan 开始」空窗——**brainstorm 进行中 + tasks.md 仅含 ql 行**（完整流程 plan 前无自有任务行，「isChangeTasksComplete 全勾」恒真空洞）时，关联 quick --done 勾掉 ql 行即触发在途变更被轻量归档注销。防护（本变更已落地）：写入自有未勾选 task-01..07 行——isChangeTasksComplete 恒 false 直至 execute/verify，彼时阶段不在允许集，竞态窗口关闭。

## D-stages-005@v2 quick --done 自动归档闸补时近性闸（缺陷②修复实现选型）
状态：implemented
变更：2026-09-11-cross-change-decision-guard
原编号：D-002@v2
锚点：未记录
文件：src/run/complete-handlers.js, src/progress/change-registry.js
最近确认：手动确认
理由：**复潮实现取时近性信号（v1 复潮条件三候选均被否）**——新增 getLatestActivityAt（变更全部 stages/steps completed_at 最大值，时近性只读），closeQuickLinkedChanges 在阶段闸后增 60 分钟进度活动窗：窗口内=会话分钟级在推进（在途）不自动归档，僵尸最后活动陈旧（或 null 无完成步）照常清理。否决理由：候选①「全勾判定要求存在非 ql 自有任务行」推翻 small 逃生通道（僵尸 tasks.md 本就仅含 ql 行，quick-done-linked-changes.test :249 锁定）；候选②「in_progress 一律不归档」推翻真·僵尸清理（:299 锁定）——阶段态区分不了「活跃在途」与「启动后弃单」，时近性是唯一同时保两条逃生通道语义的信号。pm 无 getLatestActivityAt（旧 mock/旧库）按无近期活动放行：误放行最坏回到缺陷②现状（tasks.md 自有未勾任务行防护兜底），误拦截则僵尸永不清——权衡取放行。
supersedes：D-002@v1（v1 的防护措施继续有效；本条补齐热修）

## D-core-engine-006@v1 覆盖矩阵判定权归 agent 语义判定 + 槽位 fail-closed，关键词只做提示
状态：implemented
变更：2026-09-14-acceptance-test-matrix
原编号：D-001@v1
锚点：未记录
最近确认：7d448ba
理由：三层分工：机械层只做结构归属（allowed_paths∩测试模式 ∪ review.changedFiles∩test/）与关键词命中提示（从 acceptance 提取标识符 grep 归属测试文件，展示命中词）；判定层归 agent 四枚举（covered/partial/uncovered/non-testable）+ 证据必填（测试名或 file:line）；门禁层 fail-closed 只查「槽位已填 + 证据在场」，不查判定内容（防关键词误报阻断 + 防橡皮图章两头堵）。备选否决：纯机械判定——中文 acceptance 与测试名语义鸿沟大，误报会逼 agent 假对齐；硬性全覆盖——文档/部署类 acceptance 合法无测试，需要 non-testable 逃生门。

## D-core-engine-019@v1 方案选择——A（评审材料包契约）胜出；1/2 合并为同一契约矛盾
状态：implemented
变更：2026-09-19-review-material-pack
原编号：D-001@v1
锚点：未记录
最近确认：7438d34
理由：选 A。**核心判断（用户）：原 1/2 不是两个功能，是同一处契约矛盾**——复审增量机制 2026-09-16 已进引擎（stage-review.js:513 renderPriorRoundFindingsMd 注入 {PRIOR_REVIEW_FACTS}，明文「以增量为主，不重演全量审查」；S3 菜单第二轮只盯首轮未决项），QA2 仍烧 135 万是因为同 prompt 里有更高优先级的反指令：Grill 输入材料段写死「必须读取完整 design.md」（brainstorm.js:417）与「素材宁可多读，不要只读摘要」（:424）；94 分钟事故后加的时间盒只限发散、没缩短必读清单——**子代理服从必读清单，不服从回灌块**。B（仅删清单无注入）被否：材料面失控、子代理自行检索重新发明热点；C（含填卡/轮次/计量）被否：范围炸且自吃狗粮。
故障面：材料包太薄→评审质量降为确认偏差放大器（对策见 D-003 基准面语义）。
退役判据：若材料包实测导致评审漏检率上升（P0/P1 逃逸到后续阶段），重审包的下限构成。

## D-stages-006@v1 四阶段包形态——不是一律叫 diff
状态：implemented
变更：2026-09-19-review-material-pack
原编号：D-002@v1
锚点：未记录
最近确认：7438d34
理由：按阶段给包：**Grill 首轮**＝design 要点＋文件清单＋五个交叉点＋五个点点名的源码片段（不是 ARCHITECTURE.md 加全部模块文档）；**plan 审**＝plan 相对 design 硬约束的差量；**execute QA**＝diff＋design 热区＋清单；**再审**＝上一轮 findings＋对应修复 diff——{PRIOR_REVIEW_FACTS} 从「建议」变为这一轮的**唯一材料**。
故障面：阶段误配包（如 QA 拿到 design 全文而非热区）——包注入位与阶段绑定，模板层防串。
退役判据：无。

## D-core-engine-020@v1 验收标准——可证伪的清单覆盖，不是 token 节省比例
状态：implemented
变更：2026-09-19-review-material-pack
原编号：D-003@v1
锚点：未记录
最近确认：7438d34
理由：不能——那个数是希望，写进 design 会变成无法证伪的成功标准。验收两条：①**清单上的每一条都能只靠材料包回答**；②**复审 prompt 里不再出现「读完整 design / 宁可多读」**（机械可查——补一条回归钉：grep 阶段 prompt 模板断言无此类指令字样）。
故障面：验收②的机械钉可能误伤合法表述（如「可按需定向查证」与「宁可多读」边界）——钉只匹配「必须读取完整/素材宁可多读」两个原语，正则收窄。
退役判据：无。

## D-stages-007@v1 包是必答基准面，不是禁读清单——独立评审的确认偏差阀
状态：implemented
变更：2026-09-19-review-material-pack
原编号：D-004@v1
锚点：未记录
最近确认：7438d34
理由：prompt 语义定为：**材料包是评审基准面（checklist 逐条只对包作答）；包外文件可按需定向查证，但必须列明查证过的文件，禁止全量扫读**。既删全读指令，又保留独立发现逃生阀。评审者首项 checklist 自检「材料包是否足以作答；不足即 cannot_verify＋列缺件」——包质量本身被门禁。
故障面：「定向查证」被滥用为变相全读——时间盒纪律仍在（连续 10+ 文件零结论即收敛），两层叠加。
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

## D-stages-008@v2 硬校验落点重定位——validatePlanFeasibility 入口（步骤 0b），非契约门禁预检
状态：implemented
变更：2026-09-20-taskcard-yaml-hardgate
原编号：D-001@v2
锚点：src/stages/plan-postcheck.js:1298（detectDuplicateTopKeys 调用点，0b 紧随其后）
最近确认：2a9e4a5f
理由：移至 validatePlanFeasibility 步骤 0b（紧随 :1298 重复键检测）。理由：①D-004@v1 先例——重复键（js-yaml 4 对重复映射键 throw）与非法 YAML 同为 jsYaml 抛错类，当时终裁「只能在 feasibility 入口单点拦截」，四处下游 catch 静默降级保留；②runPlanPostcheck 聚合器 1b 可行性先于 1c 契约校验同 pass 运行（src/stages/plan-postcheck.js:1741-1760），入口拦截即 plan 门全链路覆盖，「契约门禁空过」在聚合路径上不可能发生；③knowledge conventions「双维度报同一漂移信号时后加维度须豁免」——契约门禁再报 YAML 错=同一信号双维度重复刷屏。validateCrossTaskContracts 保持纯契约对账语义；parseTaskContracts 的 yamlError 键（显式降级注记）供独立消费方判读，jsdoc 注明 YAML 合法性归 feasibility。
supersedes：D-001@v1 的「落点 validateCrossTaskContracts 预检」条目；v1 其余内容（共享解析源/三态契约/探针 7 文案区分/additive 键）不变。

## D-unmapped-298@v1 写侧供料——死路走 rejected 通道的指令落点
状态：implemented
变更：2026-10-09-rejected-write-side
原编号：D-001@v1
锚点：src/stages/brainstorm.js:223
最近确认：201c1c14d7319d6b00ca9f305d4cf95eeb7d2336
理由：产生侧指令（brainstorm 提出方案步+对账步）与收割面底稿定性（flow 收割提示行+skill 指引）四个落点；机器收割器、蒸馏器、needsWait 闸原样不动——语义归 agent、机械转写归收割器、闸门已有只缺指令

## D-stages-009@v1 2026-11-04-question-typing-subagent-guard——两处一行级文本修正。
状态：implemented
变更：2026-11-04-question-typing-subagent-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-04-question-typing-subagent-guard/design.md
文件：AGENTS.md, src/stages/brainstorm.js, templates/agents-instruction.md, test/brainstorm-prompt-discipline.test.mjs
最近确认：eee2f97f69f775103193108f30eb32529c9511bf
理由：两处一行级文本修正。①src/stages/brainstorm.js B 节第 7 条「多选题优于开放式问题」一刀切通则改写为「意图问开放、决策给选项」分型规则——依据：superpowers 7.0.2 盲测实证（Ctrl+K 冲突场景裸问 which one 8/8 → 具名选项+推荐 8/8；意图类给选项会锚定用户，superpowers brainstorming SKILL.md Red Flags「Options steer」），保留原条目尾句（被问「你觉得呢」给具体方案标「我的判断」）。②templates/agents-instruction.md（init 复制源）与仓库根 AGENTS.md 在「项目说明」节后插入「子代理豁免」节——依据：superpowers using-superpowers SKILL.md SUBAGENT-STOP 标记与其 RELEASE-NOTES #2536 实证（子代理拿到主会话引导后先加载技能不干活）；本仓 grep 证实 AGENTS.md/flow prompt 均无子代理豁免行。两份文件同步改、同一提交交付，避免窗口期漂移。

## D-stages-010@v1 2026-11-07-knowledge-generated-retire——generated 切块是双仓审计实证的死区（INDEX 零引用、检索四层零消费、自带 INDEX 零读取方）且是双源漂移源（平台仓已实证同事实矛盾）。
状态：implemented
变更：2026-11-07-knowledge-generated-retire
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-07-knowledge-generated-retire/design.md
文件：src/stages/knowledge.js, test/knowledge-generated-retire.test.mjs
最近确认：a319d6d38ad27e63073b8777c0c771ca9eda69fa
理由：generated 切块是双仓审计实证的死区（INDEX 零引用、检索四层零消费、自带 INDEX 零读取方）且是双源漂移源（平台仓已实证同事实矛盾）。方案：cmdRefresh（src/stages/knowledge.js:417-530）整体替换为废弃提示函数（保留子命令入口防脚本断链，行为=输出说明零写盘）；本仓 generated 存量目录直接 git rm（34 文件，零消费删除零影响）；help 行与 SKILL.md 同步废弃说明。scan 文档本体（docs 项目 scan 目录）不动——它是模块卡与架构文档的原料，退出的只是它的切块镜像。

## D-stages-011@v1 2026-12-04-review-speed-transparency——四处收敛（全部在 prompt 契约与 schema 校验层，零运行时状态变更）：①把 brainstorm Grill 步与 plan 审查步的「请求预算硬钳
状态：implemented
变更：2026-12-04-review-speed-transparency
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-04-review-speed-transparency/design.md
文件：docs/prompt/_extracted.json, docs/prompt/brainstorm.md, docs/prompt/plan.md, src/stage-review.js, src/stages/brainstorm.js, src/stages/plan.js, test/review-economics-wording.test.mjs, test/stage-review.test.mjs
最近确认：19a73e91ecc54962a5dd684fb2aabafe3c6a104a
理由：四处收敛（全部在 prompt 契约与 schema 校验层，零运行时状态变更）：①把 brainstorm Grill 步与 plan 审查步的「请求预算硬钳」（12/10 次单请求计数）改为「取证动作 ≤10 次 + 批量取证指引」——实证依据：平台仓 2026-12-03-knowledge-layering 的 S2 首轮逐个 Read 19 文件耗 29 分钟，对照裸审 33 次 bash 批量取证（sed 多段/grep 批量/多文件串联）10 分 41 秒覆盖 20+ 文件，差距根源在取证密度而非模型能力；②Grill 派发指引与输出格式节强制三档平铺（阻断项/实现者追问/非阻断 gap）——实证：该次 S2 实际发现 24 条只展开 9 条，非阻断面被折叠进 review.json 造成「发现少」错觉；③review.json 契约新增可选字段 reviewScope（mode=full/incremental + coveredItems + fullReReview），schema 校验可选校验，增量 pass 出「仅覆盖首轮 N 条」警示 warnings 并经 validateStageReview 现有 warnings 通道透出——实证：增量复审 9/9 pass 被主代理与用户读成整体通过，且 docHash 占位 TODO 合法放行导致复审对象版本无法锚定；④两处派发指引各加一行子代理 model 轻快档建议。同步面：docs/prompt/ 镜像经 `node docs/prompt/_extract.mjs` 再生。

## D-stages-012@v1 2026-12-04-s3-dual-lens-review——把 S3 从「两轮独立评审」的串行表述改成「双视角并联 + 合并 + 分歧复核」。
状态：implemented
变更：2026-12-04-s3-dual-lens-review
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-04-s3-dual-lens-review/design.md
文件：docs/prompt/_extracted.json, docs/prompt/brainstorm.md, docs/prompt/plan.md, src/stage-review.js, src/stages/brainstorm.js, src/stages/plan.js, test/review-economics-wording.test.mjs, test/stage-review.test.mjs
最近确认：e5adc87f1ab12deef576e8a316b78a6c49ebed02
理由：把 S3 从「两轮独立评审」的串行表述改成「双视角并联 + 合并 + 分歧复核」。两路视角按需分工：A 视角沿用现行交叉审查模型（设计机制×现有代码），B 视角新增四件套横向对账（数据模型完整性/FR↔决策↔任务覆盖/计数与路径一致/文档自洽）——2026-12-03-knowledge-layering 实证：S2 的 9 条与外部裸审的 5 条 P0 几乎零重叠，说明单一视角存在结构性盲区。执行形态：两路子代理 `run_in_background: true` 并行派发，各写 `review-A.json` / `review-B.json` 中间件（Stage Review Gate 只认 review.json，中间件仅审计）；主代理合并为单一 review.json，checklist 项加可选 `lens:"A"|"B"`，verdict 取严（任一 fail → fail），分歧项在 reviewerNotes 标出并进入第二轮定向复核；第二轮只验分歧与首轮未决项，不重开全文。schema 侧只加可选 lens 校验，旧产物零回归。

## D-stages-013@v1 空结果不能证明没有能力
状态：implemented
变更：2026-12-14-runtime-capability-facts
原编号：D-002@v1
锚点：src/stages/plan-postcheck.js:268
最近确认：5d6001ff4037744c47219754a51c146174bb7738
理由：我的判断：分开保留文件可读性、解析结果和路径核验。只有确认配置有效且没有条目时才报告无关联注册，其他情况说明未知或部分核验。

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

## D-core-engine-107@v1 依赖阶段协议唯一来源——工具生命周期枚举、提案校验严格、消费侧保守生效不静默失效
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-016@v1
锚点：src/delivery-canonical.js
最近确认：e4564e5d
理由：外部核查平台仓真实已批准 MASTER（active r1）：dependencies 四条均为 `phase: "build"`，T1/P1/P2/P3 均未交付时 `runMasterAdmission` 对 P2 child-deliver@execute 放行（P3 同理）。根因（C 实现 + B/C 契约 + 提案生成规范三处共同缺陷）：① 提案提示词只写 `dependencies[]`（`from`/`to`/`phase`）不约束取值，Agent 按自然语言写 `build`；② B 结构校验 `validateDeliveryStructure` 对 phase 缺失仅 warning、任意值不校验（合法 JSON 即通过并进入摘要与批准）；③ C 消费 `phaseMatches` 用 `ctx.phase === phase || action.includes(phase)` 字符串匹配——`build` 永不匹配即静默失效，`step`/`child`/`archive` 等值经 includes 前后缀碰撞造成误拦/漏拦（`step` 拦探索却放行交付、`child` 拦全部）；调用方漏传 phase 时同样静默放行；`next.js` 把全部依赖目标一律标「受阻」且不核验上游真实交付、并把受阻子包推荐为下一步。

## D-worktree-018@v1 assess 契约增量字段 + apply --json 新错误码（三态 decision 不变）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-003@v1
锚点：src/worktree-apply.js:assessApplyRisk
最近确认：81c1ea7c
理由：我的判断（用户 2026-12-19 接受）：`assessApplyRisk` 返回值新增只读字段 `deliveryTarget{ lane, targetBranch, repo, tip, round, roundState, readyForApply, alreadyIntegrated, defects[] }` 与 `scale{ files, additions, deletions, test{files,additions,deletions}, generated{…}, other{…}, unclassified{…}, sources[] }`；`decision` 三态 `SAFE|WARNING|BLOCKED` 不变（受管子包轮次未签发 → BLOCKED，reasons 明确「禁止 apply 与 cleanup，先完成 execute 由父包签发轮次」）。`apply --json` 失败回执新增 error 码 `managed_child_requires_target_branch` / `managed_relation_defect`，沿用既有 `ok:false + error + errors[]` 结构（r4 D-021 契约增量兼容）。
故障面：无（纯增量）。
退役判据：沿用 D-001@v1。

## D-stages-016@v1 2026-12-19-test-guidance-slimming——用户独立审计（2026-12-19）证实过度测试的根因在工具引导层：testcase-design 模板只要求覆盖 （正常路径+边界+异常+相邻接口+每条 ac
状态：implemented
变更：2026-12-19-test-guidance-slimming
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-19-test-guidance-slimming/design.md
文件：docs/prompt/_extracted.json, docs/prompt/execute.md, docs/prompt/quick.md, src/run/quick-audit.js, src/stages/execute.js, templates/prompts/testcase-design.md, test/execute-testcase-design-include.test.mjs, test/quick-metrics-gate.test.mjs, test/quick-test-gate.test.mjs
最近确认：d25497ed72a7b7045daf8d5322dea640e16ba3ed
理由：用户独立审计（2026-12-19）证实过度测试的根因在工具引导层：testcase-design 模板只要求覆盖 （正常路径+边界+异常+相邻接口+每条 acceptance 至少一用例）不提复用；quick-audit 在 src≥3 且 测试零改动时发「测试面厚度」advisory（负激励——agent 为避免被质疑而多写）；全量口径三处冲突 （testcase-design「跑全量」vs execute.js「留收口门」vs flow-review.js「全量禁止」）。本变更只改 引导层：① 模板重写为「最小充分验证，按风险决定投入」——写测试前先查已有覆盖、允许零新增、 优先扩展已有用例/参数化/共享 fixture、每个新增用例须能说明独立防范的失败场景、验收允许共享 测试证据；保留按层适用判据（纯逻辑 test-first / 行为契约断言可见行为 / 视觉纯配置不写）与 断言质量条款。② 删除 buildTestSurfaceAdvisory（定义+唯一调用点+两处既有测试断言）——实测门 （收口实测 + CI）fail-closed 语义零改动，厚度约束让位给风险导向引导。③ 口径统一：模板清除 「跑全量」与退役「verify 探针 7 矩阵」残留；execute.js 中间验证句校正为「定向跑本任务测试文件， 全量归 CI（pre-push 为 lint+docs gate）」——以 flow-review.js 2026-10-21 口径为基准。④ 注入 测试松绑：结构锚（三条派发路径注入、无残留占位符）保留，旧六条逐条措辞在场断言替换为新引导 的少量关键语义锚。⑤ docs/prompt 镜像按同步规则再生成（skills 零引用无需动）。 验证结果复用（ledger 指纹命中免重跑）涉及实测缓存语义设计，不在本变更——另立后续变更。

## D-core-engine-126@v1 task-07 执行期遗留裁决——引用归属字面口径 / 全 null 变更名组 manual / --apply 写前 TOCTOU 再查；目标号保留域前缀
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-021@v1
锚点：src/decision-renumber.js:190
最近确认：384b36bb
理由：①引用归属按 D-011@v4 字面：引用行含变更名限定（changeQualified）且指向成员 → 归属该成员；限定指向非成员 → 归属不明；无限定行仅当引用方自身变更名（inChange）等于被指方某成员变更才可判定，否则归属不明（平台真实 `superseded_by：FR-backend-156` 所在条目变更 2026-09-26-… 不在成员中 → 归属不明 → 整组 manual）；任一归属不明或 ≥2 方被引用 → 整组 manual 并附 refs / 建议改写清单。②全 null 变更名重复组无保留方（变更名为空者恒为被撞）→ 整组 manual（reason all_null_change）；部分 null 组保留方从非空变更名字典序最小者选，null 成员恒迁移并以 change='unknown' 进 mintHashId。③--apply 在写前重新 collectExistingNumbers 全域查重，任一自动 op 的 toNumber 已被占用 → 整轮拒写（TOCTOU，不覆盖不二次撞号）；同批次 toNumber 互撞后者 manual（与已在场同用 reason target_occupied，message 区分「已在场」/「同批次 toNumber 互撞」）。④rehash toNumber = 域前缀 + mintHashId(change||'unknown', kind, parseInt(localId))（D-core-11@v1 → D-core-<hash>；FR-x-001 → FR-x-<hash>）；从原号取域前缀保留。⑤目标号与 fromId 纯号相同（真哈希碰撞）→ manual reason hash_collision；局部号 null / 交叉漂移 / fanout / 全 null 组级 manual 原因码固定。
故障面：inChange 等值归属在同变更多成员场景仍保守（min 成员唯一由 qualifier 区分）；--apply TOCTOU 再查为整轮拒写而非逐 op 降级（重跑重算计划即可）；非重复组（sameChangeConflicts / 撞号外的 drift）不在 duplicateOnly 修复范围
退役判据：契约 v1-locked 后修复工具口径随契约冻结；若引入中心发号服务（当前不做），hash 目标号形态随之退役

## D-core-engine-129@v1 实现方案选 B——延期四分类结构化（底座 D + deferrals[]）
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-006@v1
锚点：NEW:src/delivery-architecture.js
最近确认：edf12512
理由：用户选 B。底座 D：证据块 4 字段（D-001）+ `ensureDeliveryPendingQuestion` 挂起分支校验（D-004）+ `renderDeliveryBoundaryBlock` 与挂起输出追加 MASTER 备选块（D-002）+ `brainstorm.js:51-57` 重写为五步分离 + 审查清单三处（brainstorm checklist / flow SCOPE_ITEM_L1/L2）新增第三方向「延期绕过」+ `master-acceptance.md` adr 节（D-005）。在此之上 `architectureAssessment.deferrals[]`：每个 deferred item 一条 `{ itemId, kind ∈ committed-followup | excluded | optional-vision | data-dependent, trigger }`；deferrals[] 不进 manifest/digest。
故障面：Agent 误填 kind 规避 committed 义务（把承诺写成 optional-vision）——审查新方向对照原始来源核查 kind 判定 + 盲测统计误判率
退役判据：盲测连续两轮 kind 零误判且审查从不依赖 deferrals → 可降为 advisory

## D-stages-017@v1 盲测矩阵落点——增补 master-acceptance.md 新节，样本前缀 adr
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-005@v1
锚点：.sillyspec/docs/sillyspec/flows/master-acceptance.md:150
最近确认：edf12512
理由：我的判断：增补 `.sillyspec/docs/sillyspec/flows/master-acceptance.md` 新节「第三方向：防 deferred 绕过 MASTER 评估」（既有矩阵是单源，不另开文档）；样本前缀 `adr`（anti-defer-reduction）：adr-01～adr-07 对应派单防漏触发 7 例、adr-08～adr-11 对应边界样本 4 例；防误触发回归 = 重跑既有 aot01～aot10 要求零新误触发。盲测纪律复用既有 §0：干净上下文子代理、不暗示预期选道、以真实 CLI/账本/提案/确认选项/落盘产物判读，不以 Agent 口头自述代替。
退役判据：无

## D-stages-018@v1 真实盲测独立执行卡 task-07——21 样本实测 + 确认卡原文证据
状态：implemented
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-013@v1
锚点：.sillyspec/docs/sillyspec/flows/master-acceptance.md
最近确认：edf12512
理由：用户发现（P1-4）。裁决：新增 task-07 独立执行卡（W4，depends task-01～06）：aot01～10 防误触发回归 + adr-01～07 防漏触发 + adr-08～11 边界 = 21 样本，干净上下文子代理、不暗示预期选道；每样本落盘证据（提案 / 账本 / 挂起输出 / **确认卡原文——Agent 实际渲染的 AskUserQuestion 问题与选项全文**）；失败样本与环境中断样本单独登记；不得以矩阵文档代替实测。adr-07 Micro 原文重放必须看到真实确认卡内容。AC-05 从「矩阵在场」扩为「21 样本实测结果表在场」。产品提醒（D-002 信息展示型交互自然度）由此卡承接验证。
故障面：21 样本子代理派发成本与墙钟——execute 期按 Wave 4 单独编排，允许分批；aborted 不计失败但须重跑到有结论
退役判据：无

## D-setup-021@v2 黑盒使用原则落点（修订：命令卡只改 status.md，不新增卡）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-007@v2
锚点：templates/agents-instruction.md:1
最近确认：17dae4cb
理由：以 design 为准：不新增命令卡，`assets/command-cards/status.md` 扩 next 行、阻断尾块说明与黑盒原则句（Grill B 开放发现 a）。其余落点（agents-instruction 模板 / run/prompt.js 铁律 / 三个 SKILL.md）不变。
supersedes：D-007@v1

## D-stages-019@v1 父包协调期按既有协议合法化——只修推荐/文档/恢复，不新增门禁
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-003@v1
锚点：src/run/gates.js:1776
最近确认：acc211bc
理由：我的判断：隔离真实 CLI 已验证父包 `run execute` 入口允许显式进入且可逐步记录协调任务证据，必需子包未交付时父包 `execute --done` / archive 仍由既有联合验收与归档门禁阻断；无需新增阶段或放宽门禁。修复集中在 next/handoff 文案与结构化字段：推荐先推进子包、同时声明父包协调任务为允许动作、列明收口前提与需主控协调的 start-child/合入动作；并在验收报告写明子包启动不消费父包任务勾选的协议边界。

## D-core-engine-138@v1 不放宽父包 execute --done / 联合验收门让协调任务直接收口
状态：rejected
变更：2026-12-28-master-lifecycle-recovery
原编号：D-008@v1
锚点：未记录
最近确认：acc211bc
理由：否决：会跳过全部必需子包交付、父包 QA 与结构化联验报告，破坏联合验收与归档门禁强度。
否决理由：降低门禁强度并允许未联验的父包进入归档，违背既有批准协议与任务书硬约束。
复潮条件：仅在用户正式批准新的联合验收协议并显式豁免全量交付证据要求时重新评估（当前不满足）。

## D-stages-1j554vt2@v1 落选：仅文案规则
状态：rejected
变更：2026-12-30-master-status-consistency
原编号：D-010@v1
锚点：未记录
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：方案：不依赖环境变量，仅在评审指引与 handoff 写明规则。
否决理由：零机器强制，靠 agent 自觉——T1/T2/T3 三连事故证明纯指引不足以阻止后台评审被 auto_done 切断。
复潮条件：不适用（与 D-009 的文案半边重叠，无独立复潮价值）。

## D-stages-3rlj46o1@v1 落选：仅环境标记
状态：rejected
变更：2026-12-30-master-status-consistency
原编号：D-011@v1
锚点：未记录
最近确认：7226ed38e9fef14eeae235c7bb24ce576612775c
理由：方案：只按平台注入的标记切换同步/后台指引，不改通用文案。
否决理由：完全依赖平台注入时机——标记未注入时受管会话仍走后台评审，有再次被切断风险；且通用宿主得不到可靠回调前提教育。
复潮条件：不适用（与 D-009 的标记半边重叠，无独立复潮价值）。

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

## D-stages-4ij3o4l8@v1 2026-12-30-review-on-demand-simplification——独立评审从「默认强制」改为「按需能力」，单一判定原则：默认不要求独立评审，只有用户显式要求才进入独立评审，风险信号仅作非阻断提示。
状态：implemented
变更：2026-12-30-review-on-demand-simplification
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-review-on-demand-simplification/design.md
文件：.claude/skills/sillyspec-execute/references/review-gates.md, .claude/skills/sillyspec-flow/SKILL.md, assets/command-cards/flow.md, docs/prompt/_extracted.json, docs/prompt/brainstorm.md, docs/prompt/execute.md, docs/prompt/plan.md, docs/sillyspec/file-lifecycle.md, src/flow-parity.js, src/flow-review.js, src/flow.js, src/machine-interface.js, src/review-tier.js, src/run/gates.js, src/run/prompt.js, src/stage-review.js, src/stages/brainstorm.js, src/stages/execute.js, src/stages/plan.js, test/align-execute-review-gate.test.mjs
最近确认：906b66af69a35d8270a529d914b79bf4c790c4a1
理由：独立评审从「默认强制」改为「按需能力」，单一判定原则：默认不要求独立评审，只有用户显式要求才进入独立评审，风险信号仅作非阻断提示。 1) 轻量变更（thin flow）：`classifyReviewNeed` 保留全部危险信号检测（承诺词、盲维作答、不可逆面、diff 原语、决策密度、交付边界载体）作为 `riskHints` 提示；`required` 仅在 `reviewForce === true`（`flow start --review`）时为 true；关闭 1/4 抽样（`sampled` 恒 false）。`flow done` 的 review 子步默认打印风险提示后走豁免（保持 `review_binding=exempt`、`substeps.review=done`，不阻塞归档），显式要求时原样走任务书→review.json→FAIL 阻断/PASS 归档链路。 2) 完整流程（厚道）：`classifyReviewTier` 增加 `explicitIndependent` 入参与 `riskTier`/`advisory` 字段，默认 `tier='self'`；`gates.js` 的 Stage Review Gate 与 doctor align 前置门、`prompt.js` 的 `{REVIEW_TIER}` 注入统一调用新增的 `resolveIndependentReviewExplicit`（显式要求来源：`local.yaml ceremony.force_tier` 为 S2/S3，或 MASTER 子包 `master-ownership.json` 在场）。默认状态仅对 S2/S3 打印非阻断风险提示；显式要求时保持既有强制校验（FAIL 阻断/PASS 归档）。 3) 既有自动派发/指纹/review-dispatch 代码暂留不动（平台侧开关由平台侧治理）；确定性检查（实测门、证据一致性、交付归属、risk-recheck、micro 升档）零改动。 4) 文案、prompt 模板、命令卡、skills、模块文档与测试同步为按需口吻与新契约。

## D-stages-4si511fg@v1 2026-12-31-test-policy-consistency-fixes——独立修复已归档变更 2026-12-31-test-strategy-slimming 的三处复核缺陷，不扩展执行效率优化范围。
状态：implemented
变更：2026-12-31-test-policy-consistency-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-31-test-policy-consistency-fixes/design.md
文件：.claude/CLAUDE.md, .claude/skills/sillyspec-flow/SKILL.md, AGENTS.md, CLAUDE.md, assets/command-cards/flow.md, docs/prompt/_extracted.json, docs/prompt/execute.md, docs/prompt/plan.md, docs/sillyspec/file-lifecycle.md, src/change-ownership.js, src/dispatch/backends/local-agent.js, src/dispatch/backends/sillyhub-mcp.js, src/flow-draft.js, src/flow.js, src/stages/execute.js, src/stages/plan.js, src/tdd-policy.js, templates/agents-instruction.md, templates/prompts/testcase-design.md, test/flow-order-canon.test.mjs
最近确认：56c389ad8ffb5ee343d81ed8441f8d79fbb8715d
理由：独立修复已归档变更 2026-12-31-test-strategy-slimming 的三处复核缺陷，不扩展执行效率优化范围。 - **P1-1 渲染单源化**：测试先行规则只在 `src/tdd-policy.js` 的 `TDD_POLICY_LINES` 按档位生成（auto=仅高风险先行、off=均不先行、strict=纯逻辑与高风险先行）；`templates/prompts/testcase-design.md` 与 execute / dispatch 双后端 / flow / AGENTS / CLAUDE / skills / 命令卡的静态文本删掉写死的 auto 口径，只保留各档通用的风险分类、测试必要性（先判独立失败场景、复用优先、说不出来不写）、低价值禁令与质量条款；execute 步与 dispatch 指令改用 `{TDD_POLICY}` 占位符（outputStep 统一替换）；`flow start` 横幅不经 outputStep，直接嵌入 `renderTddPolicyLine(readTddMode(specBase))`。验收以三档最终渲染全文为准（仅当前档位标记在场、他档与旧静态措辞零命中）。 - **P1-2 共享/引用传播与门禁**：`src/flow-draft.js` 抽出 `parseVerificationSection`（行表 + `统一：`行）/ `resolveVerificationBasis`（沿 `复用|共享 FR-NN` / `复用变更级` 引用链求实际依据，visited 防环，缺失/循环/变更级缺失返回 problem）/ `verifyVerificationRows`（三处校验共用：空槽、缺行、无依据引用）；`extractRequirementBindings` 改为按解析后的实际依据产锚——统一行锚传播给无独立行的 FR，引用传播目标锚；`change-ownership.js` 声明面解析补 `统一：` 行。命令验证/行为实测/人工验收天然无测试路径不产锚，不新增任何表单。 - **P2 skills 副本刷新**：生成源 = 包内 `.claude/skills`（本仓经 npm link 即包源，`instruction-assets.js` INSTRUCTION_TARGETS 单源）；`.codex/.opencode/.zcode` 为 gitignored 安装副本，三态刷新（source==target 零写 / 锚 sha 不符=手改跳过 / 锚匹配=覆盖并备份）。修复源文件后运行 `node bin/sillyspec.js init --refresh-instructions` 刷新副本并核对口径；tdd-policy.test 增「源与在场副本口径守卫」。

## D-cli-entry-2o125aqk@v1 方案选择——阶梯文案统一 + 全流程选道留痕 + 前门弱提示·事后强信号·单源分发（方案 B）
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-001@v1
锚点：src/flow.js:1337
最近确认：4af98da0
理由：用户选方案 B：三层齐修——①文案阶梯重排（micro 前置、去「默认快道」标签、补流程足够性判断维度与禁止单独理由清单）；②routing 全流程留痕（复用 flow-state.routing 推广到 thin/full/adopt，--route-basis 全流程可选参数，非 micro 自动选道 stderr 一行弱提示不阻断，decided_by: user 收紧须有用户原话，升档 reasons 落盘，adopt 支持 --micro 收编）；③防绕过走前门弱提示 + 事后强信号（route-hindsight 增加 thin-but-micro-shaped 确定性信号，下一变更同意门点名）——与 D-unmapped-190@v1「前门弱盘问＋事后强信号」同构；④选道规则单源在工具仓，平台纪律段/档案/心跳投影/前端展示同步单源口径。
复潮条件：无（用户选定）

## D-cli-entry-4hpa2fm2@v1 全流程选道可解释性——协议层必带理由 + CLI 非阻断 + 决策台账结构化
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-007@v1
锚点：templates/agents-instruction.md:22
最近确认：4af98da0
理由：用户裁决三点落地：①协议层要求 Agent 自动选择更重流程（thin/full/master）时必须提供一句真实理由（走既有 --route-basis 参数，不新增独立文档或模型调用）；CLI 保持兼容非阻断（缺失仅弱提示，exit 0）。②完整流程与 MASTER 的结构化载体：decisions.md frontmatter 加 routing 块 {decided_by, selected, basis, authorization, recorded_at}（既有文件既有机制，不新增台账）——完整流程在 brainstorm Step 8 落值（selected: full）、MASTER 在 MASTER.md frontmatter 同构落值（selected: master，master_schema: v1 既有头的扩展键）；五问明细仍由 decisions.md 方案选择条目 + proposal.md 淘汰方案（更轻为何不满足）+ design.md scale 回答。③平台读取展示：backend parser 对变更目录 decisions.md/MASTER.md frontmatter 的 routing 块做结构化读取（既有扫目录能力扩展一个 frontmatter 解析），详情卡与 thin 同卡展示。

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
