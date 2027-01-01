# stages 变更索引

> 由 sillyspec modules split-changelog 自模块卡迁出（手工批次：节标题带后缀/MANUAL_NOTES 区，工具正则不认）；新条目继续追加到本文件，勿写回模块卡。

- ql-20260604-001-7a4c | 对齐 file-lifecycle 文档与阶段实现，修复 brainstorm 步骤丢失和 archive confirm 生命周期。
- ql-20260617-003-c3d9 | 收紧 Grill 流程语义，合并需求澄清 pass，并增强决策 ID/record 解析。
- ql-20260617-004-a91f | 缺 priority 的 unresolved/blocking decision 按 P1 阻断，并补充 parser 回归测试。
- ql-20260803-002-eff0 | archive step3 sync-module-docs 加 requiresWait，--continue 确认后回到本步由 agent 写模块卡片（修 verify-archive-flow-pitfalls 坑4）。
- ql-20260804-003-e439 | plan-postcheck 加 title_zh 完整性硬校验（prompt-control-debt plan-b：防子代理为压 20~40 行静默丢 frontmatter 字段）。
- ql-20260806-001-3e12 | 工具驾驭复盘 3 条反馈：brainstorm §6 文件变更清单加「字段数据流标注」引导（新增字段须交代 producer→consumer + 每跳归一化点）；plan related_tests 判据由「源文件是否共享」改为「既有测试断言是否失效」（覆盖 UI 文案/常量/签名等单文件场景）；stage-review review.json missing 加 .sillyspec 拼写变体检测提示（新增 src/spec-dir-typo.js）。
- ql-20260806-002-c4dd | 工具驾驭复盘第二批 exec-e/f：execute.js buildWavePrompt 调度要求 item4 + acceptanceSteps「运行测试」步加「既跑 lint check 也跑 formatter（ruff format/prettier --write）」引导（只 check 不 format 会留到 commit 被 pre-commit hook 拦）；「确认 worktree 路径」步加工具链预告（先 --version 确认，缺则 uv tool install/uv sync）。
- ql-20260807-002-cc15 | 修复 sss.md 报告的 4 个 P0 提示词/源码一致性缺陷：verify 探针5/6 把 advisory 误写成硬门控→措辞降级为 advisory（verify-probes.md+verify.js，源码本就 advisory 不硬阻断）；review-tier 示例 ≤5→≤3（docs/prompt 5 处说明段，源码阈值=3）；archive step2 删跑不通的伪 workflow 命令；doctor step0 删悬空 else/fi；同步 docs/prompt 镜像 + 重跑 _extract。
- ql-20260809-005-491b | brainstorm「生成规范文件」step 的 proposal/requirements/tasks 模板顶部内联 author/created_at frontmatter 块（tasks 补骨架模板插到 decisions 前），消除 agent 照抄 H1 标题漏写元数据；末尾注把"第一行标题"改为"标题（frontmatter 在前）"并文件列表补 tasks；同步 docs/prompt/brainstorm.md 镜像（重跑 _extract + 正则逐字替换 step8 块）。
- ql-20260812-006-d70c | execute.js buildWavePrompt「子代理 prompt 要点」加第 5 项「测试用例设计」复制引导 + `{{include: testcase-design}}`（task 含测试代码时调度者整段复制进子代理 prompt）；单一源 templates/prompts/testcase-design.md 6 条检查（覆盖/断言/行为vs实现/契约回归/时间敏感分支/隔离确定性），复用 P2.2.3 include 机制防三处手抄漂移；同步 docs/prompt 重提取 + README include 表。
- ql-20260812-009-dcb9 | verify 探针 3 加第 5 点「断言有效性抽查」（advisory persuasion 非硬门，同 full-a 集成盲区提示先例）：对核心测试抽查 ① 真实断言非空断言/getter setter ② 边界异常覆盖 ③ 测行为不测实现，与 execute testcase-design.md 6 条闭环；verify.js verify-result.md「探针结果」模板「测试覆盖」行改「测试覆盖（含断言有效性抽查）」；同步 docs/prompt 重提取 + verify.md 模板行；新增回归测试 verify-probes-assertion-quality.test.mjs 8 断言。
- ql-20260812-010-a950 | quick.js step2「实现并验证」操作 3 加"写测试时按下方「测试用例设计」检查" + 注入 `{{include: testcase-design}}`（复用单一源、模板自带标题；quick 静态 stage 无子代理派发，include 直接在 step prompt 解析）——quick 档位（≤3 文件小改动）测试质量与 execute/verify 同闭环；同步 docs/prompt 重提取 + quick.md step2 镜像 + include 注记；新增回归测试 quick-testcase-design-include.test.mjs 8 断言。
- ql-20260814-006-9a30 | review-tier tier 判定权归 plan_level（tier-plan-level 改造）：classifyReviewTier 改为确定性映射 none/light→self、full→independent，无 plan_level 阶段（brainstorm）才退文件数启发式（≤3 self）——此前 light+>3 文件被文件数强制 independent，agent 的 plan_level 自主判定被 CLI 第二套标准推翻且不透明（实证 agent 判 light 自审通过、完成时被 7 文件强制 independent review.json）。
- ql-20260814-007-b94b | brainstorm/brainstorm-auto 开放回答型 wait 步骤声明 waitFreeAnswer: true（「对话式探索与需求澄清」澄清追问），豁免 wait 选项单选强制（wait-choice-enforcement，complete.js enforceWaitChoice）——封闭单选 wait 的 --answer 必须命中 waitOptions，开放型为自由文本。**〔2026-08-16 移除〕**单选强制整道移除后 waitFreeAnswer 标记随之删除（豁免语义不再存在），wait 步骤 --answer 统一接受任意非空文本；waitOptions 保留仅作展示。
- ql-20260815-021-9886 | 坑6 修复：parseAllowedPaths/parseDependsOn 块正则 `[ \t]*` 化（原 `\s*\n` 贪婪吃换行，标准 YAML 顶格块列表 `allowed_paths:\n- a.js` 永远失配被静默判缺字段）+ 解析器入口统一 CRLF→LF（保护 worktree-apply/task-review 原生 readFileSync 调用方）+ allowed_paths 剥成对反引号；executePlanPostcheck 六检查改聚合输出（全部跑完一轮列出全部失败类，原失败一个抛一个）；stage-contract entry-point-wiring 复用 parseAllowedPaths 消同源漂移。
- ql-20260816-008-c809 | quick.js step3 prompt 删「QUICKLOG 在 .sillyspec/（gitignore）」错句——QUICKLOG 实际 git 跟踪（.sillyspec/quicklog/，--done 后需提交），改「.sillyspec/quicklog/（git 跟踪，--done 后需提交）」；同步 docs/prompt/quick.md 镜像（self-audit-2026-08-16 D21d）。
- ql-20260816-011-a79a | D 组 plan 系（self-audit D15/D19/D21b/D21c/D21）：plan step3 module-impact 生成段补「更新结果」表骨架（与 gates 死信门控同格式，agent 不再从 gate 报错反推格式）；主 agent TaskCard 验收清单改硬校验 9 字段/规范约定 5 字段分组（三份清单同源）；plan_level 落盘 plan.md frontmatter 持久锚点（治跨步对话记忆失忆）；taskcard-rules.md 补 title/title_zh 双语同义说明（治两字段逐字节相同的仪式化）；清 generate_blueprints 代号与 archive 维护注释。
- ql-20260816-012-a975 | D 组 verify 系（self-audit D16/D17/D21）：任务蓝图验收改对照 TaskCard frontmatter acceptance 列表逐条核验（原「checkbox 勾选」与 TaskCard 协议矛盾，产物正文无 checkbox）；verify-result Runtime Evidence 模板通用化（去 sillyhub 专有词，改按实际触碰组件填写，治模板教堆关键词过字面 gate 的自我拆台）；verify-probes.md 端点对账示例改通用占位；清旧 prompt 迁移史注释。
- ql-20260816-013-00e8 | D 组 scan/execute/brainstorm 系（self-audit D18/D21）：scan.js:141 node -e import 内部源码命令改 sillyspec workflow check scan-docs --project 子命令 + execute.js:326 改 sillyspec worktree meta（consumer 项目不再 ERR_MODULE_NOT_FOUND，同功能 CLI 子命令已存在）；brainstorm.js step8/scan.js Step11 检查项9 数字 step 引用改 step name（P6.4 裁决漏网）。同步 _extracted + 三镜像。
- ql-20260816-014-4a60 | D20 execute 指令强度收敛（纯减法）：去 5 处装饰性「（必须严格遵守）/（必须执行，不可跳过）」标题缀 + 收敛 Wave 步「必须并行+禁止串行等待」双强度为单一必须（必须 19→14、必须严格遵守 4→0）；保留全部承重 enforcement（并行/前台/Wave 字面/ID/编译纪律/lint+format）；同步 _extracted + execute.md 镜像 + 派发测试断言（旧标题字面）。
- 2026-08-17-execute-batch-dispatch | execute batch 调度：buildWavePrompt 可选 batch（三条件≤3，只合并实现不合并审查）。
- 2026-08-17-quick-close-linked-changes | quick.js step3 prompt「收尾推荐顺序」第 2 步补自动归档说明：--linked-changes 关联的真实变更 tasks.md 全勾选时 CLI 自动归档到 changes/archive/，无需再跑完整 archive 阶段；同步 file-lifecycle.md / quick.md 镜像 / sillyspec-quick SKILL.md。
- ql-20260817-005-4369 | execute.js buildWavePrompt「子代理 prompt 要点」新增第 6 项「增量落盘与中断接手指引」（429/API 配额/会话中断时输出已完成清单，主代理按磁盘产物接手）和第 7 项「任务边界铁律」（严格只实现本 task allowed_paths、design 指定接入位置逐字遵守、禁止顺手实现其他 task）；同步 docs/prompt/execute.md 镜像 + execute-dispatch-integration 断言。
- ql-20260818-006-b5ae | quick.js step1 prompt 补「🧭 文件预声明（多 agent 并发仓库推荐）」段：--done 审计按时间窗 diff 归属、并行会话窗口文件会混入文件行，建议启动即 --files 声明（声明即归属，配套 auditQuickCompletion attributedFiles 归属切分）；同步 _extracted + quick.md 镜像 + sillyspec-quick SKILL.md --files 表行。
- ql-20260819-003-9d6f | brainstorm.js「分段展示设计」step HTML 原型生成节删三条低保真指引（关键布局结构/不需完整功能/ASCII 线框风格），改高保真两条：布局/组件/交互按真实效果呈现供 execute 直接对照复用 + 优先复用项目现有技术栈/组件库/设计 token（先查 scan 文档）；与 execute.js 原型引用注入（照原型实现不重新发明）闭环；同步 _extracted + brainstorm.md 镜像。
- ql-20260819-004-ce90 | quick 轻量归档阶段闸（防误归档中途变更）：closeQuickLinkedChanges 原判定只看 tasks.md 全勾选——execute 完成后 tasks.md 必然全勾而 verify 未跑，穿插 quick 关联即被绕过 verify/archive 校验归档注销；新增 ProgressManager.getChangeStage（change-registry+facade 转发，读失败抛给上层 fail-closed），归档前查 current_stage，仅无 DB 记录或停在 scan/brainstorm（d192f89 原始 small 逃生通道场景）放行，plan/execute/verify/archive 一律 skip 提示走原流程；quick.js step3 prompt + quick.md 镜像 + SKILL.md + file-lifecycle.md 同步；test/quick-close-linked-changes.test.mjs 补 6 场景 + 新增 progress-get-change-stage.test.mjs。
- 2026-09-06-ir-stage-p3a | IR P3a plan 侧：plan.js 两步（生成分级计划/生成 TaskCard）prompt 注入 target_files 填写指引（正反例+与 allowed_paths 语义区分）；plan-postcheck 新增第 7 项检查 validateTargetFiles（parseTargetFiles 严格解析拒 glob/前缀/引号/绝对路径/UNC、幻觉路径 ERROR、缺失每变更汇总一条 WARNING、design 清单与 allowed_paths 双交叉、跨仓卡剔除）+ 聚合 failures[] 接入（检查 1f）；流程产物过滤硬编码同口径（worktree-apply→plan-postcheck 既有依赖边反向 import 成环，见 knowledge）。
- 2026-09-07-ir-stage-p3b | IR P3b：verify.js Step7 prompt 增两条纪律（预填探针段禁篡改——gate 重跑对比正文不符即拦；verify-facts.json 机器底稿禁手改）。
- 2026-09-07-ir-stage-p3c | IR P3c：brainstorm.js 模块域指引补 NEW:写法（冒号后不加空格，核验豁免+落地后补录）；Step6 操作 2 卸责 design-init（骨架预填决策追踪表，手写路径保留）。
- 2026-09-08-ir-verify-facts | verify.js step2/step7 槽位指引（证据账硬门口径 + 回执四字段）+ docs/prompt 镜像
- 2026-09-09-doctor-noai | doctor 阶段折叠 6→3 步（noAI 诊断步/修复决策/汇总）+ 移出 READONLY 常量
- 2026-09-09-plan-derived | Wave 违规自动修复（提案-验证-落盘）+ 合法串行静默 + plan_level 复核 warn；plan.js 审查清单补说明
- ql-20260911-017-0c35 | brainstorm step6 变更名规则三处标注「CLI 已强制：不合规 exit 2」（prompt 约束升级为硬门提示）
- ql-20260912-002-57c4 | verifyReviewGitEvidence 主仓 WIP 并入前剔除他者声明文件（复用 splitOwnVsForeignDiffFiles，opts 第参向后兼容）——共享仓他者 WIP 不再使 emptyDiff 伪造检测永不触发
- ql-20260912-003-b696 | stage-review 四处裸写改 writeAtomicSync（崩溃不留半截 review.json）+verify-postcheck bare 值引号容忍（Windows cd "..." 命令不再静默 skip test 硬门）
- ql-20260912-004-afa2 | parseFlowValue bare 逗号终止改键形态判别（pytest -k a,b 不截断）；known_failures 流式贪婪捕获（嵌套 ] 不清空，docs-check 复刻同口径）
- 2026-09-14-knowledge-loop-close | knowledge classify/stats 子命令（动态 import）+ quick/execute prompt 知识注入段
- 2026-09-16-friction5-hardening | plan-postcheck 顶层重复键硬检测（FR-02/D-004@v1）：新导出 detectDuplicateTopKeys(fmText) 纯函数（^key: 顶格锚定+CRLF 归一+1-based 行号，块列表/缩进子键/goal 折叠块天然不误报）；validatePlanFeasibility 每卡在必要字段检查前接线，重复键 error 阻断（文案含键名/次数/行号/「保留正确一处删其余」指引）——根治骨架反填 depends_on 后 agent 重复手填时 js-yaml throw 被四处 catch 静默吞字段（repo=null/契约空/命令不校验/best-effort 跳过）的入口失真。新增 test/taskcard-duplicate-key.test.mjs（4）；stages/verify.js 回执槽说明同步双形态（R1 文案面）
- ql-20260920-011-c0d4 | plan-postcheck Wave 拓扑守卫（assessWaveStructure 可合并相邻波对判据：≥2 → ERROR 硬拦伪并行串行链；diff=0 且波数≥5 → advisory 深链提示核 depends_on 过声明；同波共享文件分离合法豁免；不动 topoSortWaves 排序）；test/plan-wave-structure-guard.test.mjs 8/8（纯函数五态+executePlanPostcheck 集成三态）
- 2026-09-21-r5-efficiency-batch1 | R5 效率第 1 批三行为入 stages 域：plan 并批默认（prompt 话术+postcheck 纯增量 advisory，N≥4 阈值防 nag 环）/ execute 材料包行（assembleExecuteTaskMaterials 稳定段先行只摘不译，无映射零注入）/ 派发契约（B-⑥ 轮数纪律三行 + C-1 B1 返回契约 ≤25 行 + B2 回收瘦身，编号单调硬约束恒 9）——对账真相源零触碰；文本钉 test/dispatch-contract.test.mjs + test/execute-materials.test.mjs + test/plan-batch-advisory.test.mjs
- 2026-09-21-r5-efficiency-batch2 | M3 PLAN 粒度派发默认化（plan-postcheck recommendWaveGroups 导出纯函数：三条件贪心+批数护栏预算 n−min(3,n)；buildWavePrompt 推荐分组行注入+偏离披露+按组回收；判定①文案附分组；SillyHub 互斥/无 ≥2 组零注入，D-003@v1）+ M4 execution_mode 通道（plan light/full 模板键+判据话术；execute main 直写渲染分支：执行方式/工作目录/要点/调度纪律四段变体+派发段/互斥行/分组段/并发帽抑制，缺省 dispatch 逐字节零回归=黄金快照 6 形态 diff 实证，D-004@v1）。
| 2026-10-13 | 2026-10-13-cli-pit-fix-batch | 四例 CLI 摩擦坑修复（前会话已实证写好，倒推收尾）：①FR 域路由降级告警接专用命令 tests --redomai |
| 2026-10-13 | 2026-10-13-h2-repo-heading-parse | 动机：上一变更（2026-10-13-thin-empty-face-crosscheck）收尾探针实证：跨仓告警文案推 |
| 2026-10-13 | 2026-10-13-proto-real-code | 用户实证：brainstorm 生成的原型是手绘假 HTML，与实际前端代码栈不搭。根因是规则自相矛盾：ui-visua |
| 2026-10-13 | 2026-10-13-proto-reuse-register | fire-equipment 实证暴露规则缝隙：用户已提供可复跑 HTML 原型时，brainstorm 原型分级无「复 |
| 2026-10-14 | 2026-10-14-brainstorm-auto-retire | 用户裁决：删除 brainstorm-auto 自动道。排查实证：自动道 Step2 设计产物骨架自审为自由格式（不含原 |
| 2026-10-14 | 2026-10-14-decision-legacy-renumber | 存量决策号一次性迁移：701 legacy 节段→597 全局号+dry-run/apply 工具 |
| 2026-10-14 | 2026-10-14-scale-large-evidence | 镜像误判根治（用户批准的方案原文）：给 brainstorm Step 8 的 large 判据加反判据——「跨多端/多 |
| 2026-10-14 | 2026-10-14-tdd-scope-guidance | execute.js 主代理直写（execution_mode: main）任务闭环行 TDD 措辞改「按层适用」（纯逻辑先写测试再实现/行为契约断用户可见行为/样式与纯配置不写——判据见「测试用例设计」）；docs/prompt/_extracted.json 重提取。 |
| 2026-10-15 | 2026-10-15-brainstorm-interaction-refine | 头脑风暴交互精化：对照 Superpowers v7.0.0 brainstorming 重写，补齐… |
| 2026-10-15 | 2026-10-15-pitfall-batch-clearance | 消费仓 multi-agent-platform 变更 2026-10-14-admin-server-status 全 |
| 2026-10-15 | 2026-10-15-plan-review-focus | 计划盲区清单与比例自检——对照 Superpowers writing-plans 的 Review… |
| 2026-10-15 | 2026-10-15-title-label-skip | 标题/摘要提取对段头行免疫：标签行跳过取次行+复合词白名单+模块索引摘要同源+模板首行改概括句+存量… |
| 2026-10-15 | 2026-10-15-ui-proto-form-config | 四例原型形态偏档（fire-equipment/deploy-release-notes/knowl… |
| 2026-10-15 | 2026-10-15-vector-switch-discoverability | 效果评估清偿批 B1 收尾缺口（用户问出）：向量开关 knowledge.vector_search… |
| 2026-10-16 | 2026-10-16-title-range-gate | 变更标题强制 10 到 30 字命名 |
| 2026-10-20 | 2026-10-20-cli-worktree-cwd-anchor | CLI worktree 内跑自动锚定主仓根 |
| 2026-10-20 | 2026-10-20-decision-caliber-unify | 决策类型状态口径单一源统一 |
| 2026-10-20 | 2026-10-20-proto-provenance-hardline | dsh 会话 sess_a6c2804d 实证（用户裁决：平台仓不应单独做事，一切由工具引导驾驭）：… |
| 2026-10-21 | 2026-10-21-brainstorm-proto-worktree | 头脑风暴原型期早进工作树协议 |
| 2026-10-23 | 2026-10-21-knowledge-tier-denoise | 知识库分级治理：注入去噪、缓存止血与存量清偿 |
| 2026-10-23 | 2026-10-23-knowledge-scope-discoverability | 知识作用域发现面三处引导 |
| 2026-11-02 | 2026-11-02-knowledge-engine-tail | 检索引擎遗留收尾：向量融合与图卫生 |
| 2026-11-02 | 2026-11-02-knowledge-fusion | 检索融合与消费面 scope 键统一 |
| 2026-11-02 | 2026-11-02-knowledge-rank-denoise | 知识检索排序与降噪：四类缺陷转绿 |
| 2026-11-02 | 2026-11-02-knowledge-scope-recall | scope 召回两跳与手工条目可达 |
| 2026-11-02 | 2026-11-02-quicklog-inject-retire | quicklog 检索注入面下线 |
| 2026-11-03 | 2026-11-04-knowledge-search-positional | knowledge search 支持位置参数形态 |
| 2026-11-04 | 2026-11-04-question-typing-subagent-guard | 提问分型与子代理豁免两处提示词修正 |
| 2026-11-05 | 2026-11-05-knowledge-search-observability | 知识检索观测补盲与向量质量收口 |
| 2026-11-06 | 2026-11-06-knowledge-propose-body-file | 知识提议命令支持从文件读正文 |
| 2026-11-07 | 2026-11-07-explore-logic-prototype | 探索粗选件原型扩逻辑原型触发面 |
| 2026-11-06 | 2026-11-07-knowledge-accept-channel | 待审知识收口通道——proposed 可合并生效 |
| 2026-11-06 | 2026-11-07-knowledge-generated-retire | generated 切块死区退库 |
| 2026-11-12 | 2026-11-12-freeze-decision-recall | 2026-11-12-freeze-decision-recall |
| 2026-11-13 | 2026-11-13-brainstorm-solution-constraint-gate | 头脑风暴方案须逐条满足约束，禁止凑数 |
| 2026-11-14 | 2026-11-14-wait-ask-tool-and-selfcheck-output | 等待点询问工具化与方案自检入产物 |
| 2026-11-21 | 2026-11-21-prompt-microdesign-pack | 阶段提示词吸收微设计技巧包 |
| 2026-11-23 | 2026-11-22-include-param-primitives | prompt include 参数化与首批纪律原语抽取 |
| 2026-11-22 | 2026-11-22-recommend-anchor-recorrect | 提问推荐带依据锚与中途纠正协议 |
| 2026-11-26 | 2026-11-26-unavailable-wording-fix | 订正收口实测门配置文案与语义 |
| 2026-11-27 | 2026-11-27-cli-roundtrip-merge | 2026-11-27-cli-roundtrip-merge |
| 2026-11-29 | 2026-11-29-verify-retire-residual-sweep | verify 退役残留清扫：逻辑与说明同步四阶段 |
| 2026-11-30 | 2026-11-30-review-open-finding | 评审清单补开放发现项，抓更简单方案与既有覆盖 |
| 2026-11-30 | 2026-11-30-scan-postcheck-hardening | 收紧 scan postcheck 并同步文档 |
| 2026-11-30 | 2026-11-30-scan-toolchain-fixes | 修复 scan 工具链三处摩擦 |
| 2026-12-02 | 2026-12-02-knowledge-graph-cache-no-ttl | 知识图谱缓存去 TTL 并归档后预构建；动机与背景：knowledge-graph.js 的 GRA… |
| 2026-12-03 | 2026-12-03-knowledge-layering | 知识库三层分层CLI支持与本地检索叠加 |
| 2026-12-04 | 2026-12-04-knowledge-layer-root-shared | 知识分层 CLI 读取根对齐 shared 子树 |
| 2026-12-04 | 2026-12-04-review-speed-transparency | S2 审查提速与增量覆盖面显性化 |
| 2026-12-04 | 2026-12-04-s3-dual-lens-review | S3 评审改双视角并联与分歧复核 |
| 2026-12-14 | 2026-12-14-runtime-capability-facts | 2026-12-14-runtime-capability-facts |
| 2026-12-17 | 2026-12-17-worktree-pitfall-closeout | 工具仓四组未提交修复归属核对并分组落库 |
| 2026-12-19 | 2026-12-19-test-guidance-slimming | 测试引导减负与验证口径统一；动机：用户独立审计证实过度测试——近14天两仓新增测试占新增代码54%、… |
- 2026-12-29-minimum-sufficient-routing | brainstorm.js 早期规模筛查与 Step 8 出口加 micro 档判定（澄清后重新判断最小充分档，不因经历过 brainstorm 必然进更重流程；scale=small 细分满足 micro 准入优先 flow start --micro --route-basis 收编 / 否则轻量收编；四件套不删不覆盖契约）；prompt 镜像同步 docs/prompt/brainstorm.md。
| 2026-12-30 | 2026-12-30-fr-rot-summary-and-close-timing | FR 腐烂提醒读摘要与收口分段计时；2026-12-30 收口耗时实测：flow done 86s … |
| 2026-12-30 | 2026-12-30-init-and-spec-experience-p1-3 | 立项与规格文档体验优化 |
| 2026-12-30 | 2026-12-30-master-status-consistency | brainstorm Grill 评审指引宿主能力四支分流：{REVIEW_HOST_GUIDANCE} 占位符 + 条件化 Grill 并行化（受管/无信号→同步等待，SILLYSPEC_BG_TASK_AWARE/宿主自识别→后台） |
| 2026-12-30 | 2026-12-30-review-on-demand-simplification | 独立评审按需化：默认不强制，仅显式要求才评审；动机：平台开关已默认关闭但 SillySpec 自身仍… |
| 2026-12-31 | 2026-12-31-test-policy-consistency-fixes | 测试策略渲染一致性与共享验证追踪修复 |
| 2026-12-31 | 2026-12-31-test-strategy-slimming | 2026-12-31-test-strategy-slimming |
- ql-20260909-004 | archive 三重核对机械化：auditModuleImpactAgainstDiff + {ARCHIVE_IMPACT_AUDIT} 注入（agent 只裁决不一致项）
| 2026-09-17 | ql-20260917-001-7cd6（quick） | execute 歧义裁决权限声明（Superpowers v6.3 recorded rulings 采纳⑤剩余）：「确认执行范围」步新增「歧义裁决权限」段——非破坏性歧义（可逆/局部/不越 allowed_paths/不推翻 D-xxx）主代理自行裁决+落盘主仓 decisions.md 新条目（## D-xxx@v1: 接续编号，正文=歧义/选择/理由/影响 task）+Wave 完成披露「执行期裁决 N 条」供 review/verify 对账；破坏性/不可逆（删数据/重写他人模块/改共享配置或门禁/跳过测试/扩边界/推翻决策/跨仓）--wait 停人；拿不准按破坏性（fail-closed）；重复歧义引用既有条目。buildWavePrompt 加紧凑回呼（子代理报告冲突回主代理裁决、子代理不自行记 decisions）。新增 test/execute-ambiguity-ruling.test.mjs（15 断言）；docs/prompt/execute.md 镜像同步；docs check --fix 顺带重锚 architecture-4a/platform-interface-map/prompt-control-debt 三文档 execute.js 行漂移。 |
| 2026-09-17 | ql-20260917-002-5d8f（quick） | plan 全局硬约束段 + 实现者子代理触达（Superpowers v6.0 writing-plans 采纳④；Interfaces 半已完成——TaskCard provides/expects_from + postcheck 硬校验早已有，本项只补约束触达）：plan.js full 模板「## 任务总表/关键路径」后新增「## 全局硬约束（从 design.md 逐字抄录，绑定所有 task）」段（版本底线/依赖限制/命名文案/精确值/兼容策略/非目标边界；无跨 task 硬约束可省略）+ 汇总指引句同步；execute.js buildWavePrompt 机械提取 plan.md 该段作子代理 prompt 要点第 9 条逐字下发（「与本 task 蓝图冲突时以本段为准并上报主代理」；designHotzone 只达 Wave 协调者层，本段补齐子代理触达）——advisory：段缺/空体/坏文件零注入零阻断（对齐 hotzone 模式），超 2400 字截断。新增 test/plan-global-constraints.test.mjs（14 断言）；docs/prompt/plan.md 镜像同步；platform-interface-map 行漂移重锚。plan-postcheck 存在性校验（warning 级）留账未做。 |
| 2026-09-17 | ql-20260917-004-1a8a（quick） | quick 流程反馈两修复：① SKILL 文档 --input 从「强烈建议」升「启动必带（agent 视角必填）」——参数表补漏带代价（CLI 启动警告劝重启白跑一轮/占位标题/平台隐藏），生命周期命令与全部典型用法示例补 --input（豁免：关联变更可自动提取标题、CI 无语义场景）；② quick.js step3「QUICKLOG 正文核对」补括注示例由 auth/captcha 仿真路径（router.py/captcha_service.py）改为带「虚构占位示例，非任何会话的真实条目」标注的 <path/to/…> 占位符并明示核对对象是本会话 <quicklog-id> 条目——多会话并行时不再可能误认成本会话条目。docs/prompt/quick.md+_extracted.json 镜像流水线同步（顺带修复 step1 知识库注入段存量漂移）。 |
- ql-20260920-002 | P0 批（对撞实验驱动）：①plan.js TaskCard 步默认主代理直填（≤8任务/单仓不派子代理；>8且跨模块才batch≤3——6填卡子代理6.7M誊写税的终结）+brainstorm.js探索步薄跑判定（需求来源已收敛→直书结论省明知故问交互轮，Grill/规范文件永不省）②run/complete.js detectVerifyBatchFinish（verify批量补完：报告结论已填+facts在场+锚定步过→剩余step一次标完，收尾门禁照常全跑——verify尾巴110req/35M编排税的终结；8/8直测）③run/gate-snapshot.js双写一致性（主仓直写新/worktree陈旧→快照三方取新，行尾归一防autocrlf误判——红线机检变更import假红根因；5/5快照测试含新回归钉）
- ql-20260920-009 | 审查只读纪律（第四律，补 6361390c 三律缺口）——审查子代理工具面只读（Read/Grep/只读 Bash），禁 Edit/Write 被审产物，唯一可写 review.json；2026-09-20 实证 Grill 审查员在主会话零请求窗口直接 Edit design.md 15 处（独立性破坏/责任链断裂/48 回合爆炸三重危害），且③并行化下审查员后台改文件与主链前台写产物=同文件双写竞态——只读纪律是并行化的前置安全条件；brainstorm 全文版+plan/execute 浓缩版三处同位落码
| 2026-12-31 | 2027-01-01-archive-taskreview-legacy | 清理归档完成度遗留任务评审草稿复核回路 |
| 2027-01-01 | 2026-12-28-mm-t1-contract-data-format | 2026-12-28-mm-t1-contract-data-format |
