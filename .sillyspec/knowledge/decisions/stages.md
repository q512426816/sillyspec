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
