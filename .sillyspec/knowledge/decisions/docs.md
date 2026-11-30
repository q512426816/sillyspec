# 决策知识 — docs

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-unmapped-299@v1 收割器机器自动拆 rejected 条目
状态：rejected
变更：2026-10-09-rejected-write-side
原编号：D-002@v1
锚点：未记录
最近确认：201c1c14d7319d6b00ca9f305d4cf95eeb7d2336
理由：不采用——拆条留在 agent 侧（D-001 路线）
否决理由：收割器是纯机械转写器，判不了「放弃方案」分界；槽4 模板问题文本每变更一字不差，照抄进条目零检索价值
复潮条件：槽4 作答先结构化（如模板化字段）使「放弃方案」出现可稳定解析的机械判据时可复潮

## D-unmapped-300@v1 distill 侧从 confirmed 散文解析死路自动拆条
状态：rejected
变更：2026-10-09-rejected-write-side
原编号：D-003@v1
锚点：未记录
最近确认：201c1c14d7319d6b00ca9f305d4cf95eeb7d2336
理由：不采用——语义判断后移到无 LLM 的层是更差的位置
否决理由：把语义判断后移到无 LLM 的纯函数层，散文「放弃方案①②③」形态解析脆弱，误拆漏拆都无兜底
复潮条件：decisions.md 作答全面结构化后（拆条在写侧完成成为前提），蒸馏层才有机械判据——彼时本方案反而无必要

## D-unmapped-301@v1 只修厚道不动轻量道
状态：rejected
变更：2026-10-09-rejected-write-side
原编号：D-004@v1
锚点：未记录
最近确认：201c1c14d7319d6b00ca9f305d4cf95eeb7d2336
理由：不采用——两道同修
否决理由：两道死路埋法同构（轻量收割模板必然埋散文），只修一半防复潮覆盖减半且 agent 行为指引不一致
复潮条件：轻量道废弃或槽4 收割机制下线时本裁定点自然消失

## D-unmapped-436@v1 存量 40+ 种散值 type 追溯清洗归档件
状态：rejected
变更：2026-10-20-decision-caliber-unify
原编号：D-002@v1
锚点：未记录
最近确认：8227bd0a861f8d1e52aa56ce90ae7626b84c6a71
理由：是否把历史手写散值条目（risk/term/premise/design 等）批量迁移为正典值？
否决理由：归档件是审计事实当时提名不追改（仓则）；散值条目本就解析保留不入选，清洗零收益且蒸馏行为难保零漂移，大面积改写归档件风险无限大
复潮条件：知识库检索对散值条目产生真实召回需求且可证明增量收益时（须先出干跑对照）

## D-docs-001@v1 2026-11-07-explore-logic-prototype——对照 mattpocock /prototype skill 三方分析（主分析+独立分析+证伪）终局结论：SillySpec 原型体系 UI-only，逻辑/状
状态：implemented
变更：2026-11-07-explore-logic-prototype
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-07-explore-logic-prototype/design.md
文件：docs/prompt/_extracted.json, docs/prompt/explore.md, src/stages/explore.js
最近确认：7098403292e3eb3b9f6fd925a3209d8f7ac451c3
理由：对照 mattpocock /prototype skill 三方分析（主分析+独立分析+证伪）终局结论：SillySpec 原型体系 UI-only，逻辑/状态模型类歧义缺「可交互证据」模态；但 brainstorm 侧不动（孤儿产物论证——下游 execute/gates/verify 三件套全是 UI 语义，逻辑原型在 brainstorm 生成无任何下游消费），explore 粗选件框架天然适配（手绘合法/不进变更目录/仅用户明确要求），零下游配套。 本变更只改 `src/stages/explore.js`「HTML 原型生成」节 prompt 三处：① 首句扩触发面（+状态机/流程/时序类歧义）；② 新增逻辑形 bullet（三要素+非 JS 复刻失真声明+不进变更目录）；③ 新增对比判据 bullet（结构性分歧+真实数据密度）。随后机械同步 docs/prompt 镜像与 skills 文档。

## D-docs-002@v1 2026-11-09-legacy-red-fixes——三类归因三类修法，全部锚定「修被误伤面，不改测试迁就错误」（AGENTS 规则 5 例外说明：FR-05 的测试断言更新属「测试锚定对象本身有意演进」——锚的不
状态：implemented
变更：2026-11-09-legacy-red-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-09-legacy-red-fixes/design.md
文件：docs/sillyspec/platform-interface-map.md, test/backlog-batch-e.test.mjs, test/prompt-golden.json, test/runtime-relayout.test.mjs, test/spec-dir-home-guard.test.mjs, test/thin-user-decision-record.test.mjs
最近确认：2fb976f8fef83434e51e49b6bb206579f8672b5c
理由：三类归因三类修法，全部锚定「修被误伤面，不改测试迁就错误」（AGENTS 规则 5 例外说明：FR-05 的测试断言更新属「测试锚定对象本身有意演进」——锚的不是逻辑是文案，文案演进提交 a556e117 是应然，故改测试是正确方向）： 1. **知识 SKILL 误回退恢复（FR-01）**：`git checkout 2b1fd2fb^ -- .claude/skills/sillyspec-knowledge/SKILL.md` 原样恢复 2026-11-07 三知识变更累积版（accept 命令行/refresh 退役/propose --body-file/K 形态四段模板）。选恢复而非改测试：SKILL 文档是功能面（accept 命令是 6a68770c 根因修复的对外入口），回退是 2b1fd2fb 的误伤（项目地图变更与知识 SKILL 无关），测试断言正确地拦住了它。 2. **残渣治理（FR-02）**：backlog-batch-e ③ MCP gate 段首尾加 `process.chdir` 到隔离 tmp 目录并复原——gate 的 `_pathWithDir` mkdir-p 语义决定了「cwd 落哪 runtime 目录建哪」，源头修掉；spec-dir-home-guard Test 5 前对 `test/.sillyspec` 做前置 rmSync 防护（auto-pull-throttle 残渣的源头未必只有一处，防护保证该测试不再依赖仓内整洁态）。顺手删除现存残渣（不进 git 的运行产物）。 3. **文案/行号锚对齐（FR-03/04/05）**：doc-ref 行号按当前源码实测更新（890→895/839、1217/1068/1144→1254/1282/1353、942→947、spec-sync.js:56→120、936 核对）；prompt-golden 走官方 `SILLYSPEC_REGEN_PROMPT_GOLDEN=1` 再生成（diff 随提交可审）；thin-record 断言更新到 a556e117 演进后的现行句。

## D-docs-003@v1 2026-11-12-knowledge-recall-gap-observe——在 `docs/troubleshooting.md` 追加第三条条目，登记「意图查询无法召回历史裁决」缺口。
状态：implemented
变更：2026-11-12-knowledge-recall-gap-observe
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-12-knowledge-recall-gap-observe/design.md
文件：docs/troubleshooting.md
最近确认：5da372df2670ba19a5e7b05fc3274fe198251a1c
理由：在 `docs/troubleshooting.md` 追加第三条条目，登记「意图查询无法召回历史裁决」缺口。不改任何代码——本变更只做观察项留痕，缺陷修复另立变更。 实证来源：2026-11-12 本会话先输出「架构级立项做生成式当前行为契约快照」的建议，事后 grep 才命中 `.sillyspec/changes/archive/2026-10-15-fr-chain-l3-adjudication/decisions.md` 的 D-001@v1——该能力已于四周前（28 天）被证伪冻结。 核查后根因比初始判断精确：该裁决按入选规则（`type=scope` 且 status 非 rejected → 不入库；值集见 `src/decision-values.js:31`，判定见 `src/decision-distill.js:100-106`）从未进入 `knowledge/decisions/`，同变更的 3 条 FR 已正常入 `knowledge/fr/core-engine.md`，唯独决策缺席。即问题不在召回算法，在决策根本没进召回池。 选 troubleshooting.md 而非 ROADMAP：ROADMAP 收规划面，本条已有实证后果（一次错误建议），符合 troubleshooting「撞过的问题」定位（CLAUDE.md 规则 18 同时点名两处，按性质择一）。

## D-docs-004@v1 2026-11-13-brainstorm-solution-constraint-gate——只改 `src/stages/brainstorm.js` 中「提出 2-3 种方案」步骤的 `definition.steps[].prompt`：在「操作」
状态：implemented
变更：2026-11-13-brainstorm-solution-constraint-gate
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-13-brainstorm-solution-constraint-gate/design.md
文件：docs/prompt/_extracted.json, docs/prompt/brainstorm.md, src/stages/brainstorm.js, test/brainstorm-solution-constraint-gate.test.mjs
最近确认：6150f50df9edc022c835b2fa0a70f5064c5684f7
理由：只改 `src/stages/brainstorm.js` 中「提出 2-3 种方案」步骤的 `definition.steps[].prompt`：在「操作」开头新增第 0 步「先固守约束」——把前置阶段 `[用户]` 需求点、`decisions.md` 中 accepted 的 `normalized_requirement`、用户硬边界汇总为编号硬约束清单 C1..Cn，作为候选方案的准入门槛；补充单方案如实上报、约束冲突处理、提交前自检表三段规则。随后运行 `node docs/prompt/_extract.mjs` 刷新提取产物并逐字同步 `docs/prompt/brainstorm.md`，新增测试锁住新文案。不改 CLI 代码路径、不改步骤名/waitOptions/输出契约。

## D-docs-005@v1 2026-11-14-wait-ask-tool-and-selfcheck-output——两处纯提示词/注入文本修改：① `src/stages/brainstorm.js` 方案步「### 输出」行把自检结果列为必产物（四行检查逐行打勾、✗ 回到对
状态：implemented
变更：2026-11-14-wait-ask-tool-and-selfcheck-output
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-14-wait-ask-tool-and-selfcheck-output/design.md
文件：docs/prompt/README.md, docs/prompt/_extracted.json, docs/prompt/brainstorm.md, src/run/prompt.js, src/stages/brainstorm.js, test/brainstorm-solution-constraint-gate.test.mjs, test/output-step-render.test.mjs
最近确认：0af491509194727609f0123bb9157859f570de0d
理由：两处纯提示词/注入文本修改：① `src/stages/brainstorm.js` 方案步「### 输出」行把自检结果列为必产物（四行检查逐行打勾、✗ 回到对应处理），使 FR-04 自检从过程动作升级为可审计产物——2026-11-13 变更上线实测自检表被整体跳过，根因是输出契约未包含它；② `src/run/prompt.js` outputStep 的「完成后执行」段在 requiresWait / mayNeedWait 两分支注入提问方式指引（优先 harness 交互询问工具、回答逐字带入 --answer），对齐 flow.js 三断点横幅已有的 AskUserQuestion 实践——完整流程 wait 步只给命令模板导致 agent 只发纯文字问题。auto 模式（autoMeta）跳过注入，零变化。

## D-docs-006@v1 2026-11-15-scan-audit-domain——上游变更 2026-11-14-scan-incremental 的 `_module-map` 对账存在多项目跨域污染：`computeIncremental
状态：implemented
变更：2026-11-15-scan-audit-domain
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-15-scan-audit-domain/design.md
文件：docs/sillyspec/file-lifecycle.md, src/scan-incremental.js, test/scan-incremental.test.mjs
最近确认：8f76681fb6d3515737e5b11a9c6da44838180d75
理由：上游变更 2026-11-14-scan-incremental 的 `_module-map` 对账存在多项目跨域污染：`computeIncrementalPlan` 的对账用「codegraph 索引全仓文件清单 × 本项目 scope」求未归属——多项目仓（如 multi-agent-platform 的 backend/frontend/daemon/SillyHub 子项目）里，其他项目的文件全部落在本项目 scope 之外，被误报为「未归属」（backend 项目实测误报 3296 个，真实盲区是根项目口径的 1 个）。 修复：对账按**注册项目 path 剥前缀对齐口径**——读 `projects/<projectName>.yaml` 的 `path`（子项目=其仓内目录如 `backend`；主项目 `path: .`/未注册=空前缀）：索引文件路径剥项目前缀后与 map paths（项目相对口径）比对，剥不动的文件（其他项目域内）不进对账分母与未归属（跨域污染修复）；空前缀项目（主项目/单项目仓）不剥不滤，根级散文件仍是该报的真实盲区（行为不变）。真机暴露的深层根因：子项目 map paths 是项目相对（`app/core/**`）而索引是全仓相对（`backend/app/...`）——上游「3296 未归属」本质是口径错配，本修复同时纠正覆盖判定。改动点集中在 `src/scan-incremental.js` 对账段（数行）+ 单测补正反例。 文件变更清单：`src/scan-incremental.js`（对账段剥前缀+双口径+readProjectPathPrefix 内联）、`test/scan-incremental.test.mjs`（新增域过滤 2 用例）、`docs/sillyspec/file-lifecycle.md`（scan 增量模式段补记对账口径对齐，收口补证提交 8f76681f）。

## D-docs-007@v1 2026-11-21-mattpocock-absorb-roadmap——把四子代理调研（生态分发/架构复用/方法论盲维/提示词微设计）的收敛结论作为新章节追加进 ROADMAP 文档：批次表（批 0-批 5）+ 搁置区 + 明确不抄
状态：implemented
变更：2026-11-21-mattpocock-absorb-roadmap
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-21-mattpocock-absorb-roadmap/design.md
文件：docs/ROADMAP.md
最近确认：9167bc28a3ae954abccba36f68dda69a716e7e23
理由：把四子代理调研（生态分发/架构复用/方法论盲维/提示词微设计）的收敛结论作为新章节追加进 ROADMAP 文档：批次表（批 0-批 5）+ 搁置区 + 明确不抄清单。只做登记不做实现——每个后续批次各自立项时按行引用本章条目。选纯文档追加形态：调研结论的时效价值在「可引用落盘」（防复潮：重复提案可一句引用关掉），实现动作归各批次变更，避免一个巨型变更混 doc 与 code。

## D-docs-008@v1 2026-11-21-prompt-microdesign-pack——按 docs/ROADMAP.md「mattpocock/skills 吸收路线」批 1，把五条提示词微设计直接织入阶段提示词源码：brainstorm.js
状态：implemented
变更：2026-11-21-prompt-microdesign-pack
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-21-prompt-microdesign-pack/design.md
文件：docs/prompt/_extracted.json, docs/prompt/brainstorm.md, docs/prompt/execute.md, docs/prompt/verify.md, docs/sillyspec/out-of-scope/README.md, docs/sillyspec/out-of-scope/mattpocock-skills-full-adoption.md, src/design-facts.js, src/index.js, src/stages/brainstorm.js, src/stages/execute.js, src/stages/verify.js, src/verify-probes.js, test/design-facts.test.mjs, test/prompt-golden.json
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64
理由：按 docs/ROADMAP.md「mattpocock/skills 吸收路线」批 1，把五条提示词微设计直接织入阶段提示词源码：brainstorm.js 两处（design 模板 8.5「测试 seam 约定」节+提问措辞「是=接受推荐」）、execute.js 三处（代码审查三层优先级/DEBUG 前缀/变异自证）、verify.js+verify-probes.js 一处（风险节回退门+爆炸半径字段），另建 out-of-scope 沉淀位。8.5 节采用 7.5 生命周期契约表的条件必填+豁免短语模式（不进 stage-contract-spec 硬门禁），使联动面收敛在模板×骨架×帮助文案×章节契约测试四处。提示词为数据源不是逻辑，改后机械再生 docs/prompt 镜像与 prompt 金档（设计内的快照维护通道）。

## D-docs-009@v1 2026-11-22-prompt-primitive-survey——派只读子代理全量扫描 `src/stages/*.js`（含 `templates/prompts/` 现状），识别被 ≥2 阶段/步骤复用的纪律散文段，产出结
状态：implemented
变更：2026-11-22-prompt-primitive-survey
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-22-prompt-primitive-survey/design.md
文件：docs/sillyspec/prompt-primitives-survey.md
最近确认：dddf86ff2fd0b1b145ea6c50af6439b5f05e65ef
理由：派只读子代理全量扫描 `src/stages/*.js`（含 `templates/prompts/` 现状），识别被 ≥2 阶段/步骤复用的纪律散文段，产出结构化清单落 `docs/sillyspec/prompt-primitives-survey.md`。选子代理扫描：stages 全量 ~5000+ 行，独立上下文做重复段比对不占主会话；选纯文档落盘（不动 src/）：批 3b/3c 是独立变更，本变更只供设计输入——调研与施工分离，避免一个变更既盘点又重构。

## D-docs-010@v1 2026-11-22-roadmap-loop-closure——三环闭合：①机器消费——拒绝概念与位置裁决走变更内 decisions.md 记 D-001/D-002，收口 distill 自动蒸馏进 knowledge
状态：implemented
变更：2026-11-22-roadmap-loop-closure
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-22-roadmap-loop-closure/design.md
文件：docs/ROADMAP.md, docs/sillyspec/out-of-scope/README.md, docs/sillyspec/out-of-scope/mattpocock-skills-full-adoption.md, docs/troubleshooting.md
最近确认：1bfcebf873204a5256a8c83cf495de4ca999186d
理由：三环闭合：①机器消费——拒绝概念与位置裁决走变更内 decisions.md 记 D-001/D-002，收口 distill 自动蒸馏进 knowledge decisions 域（这是工具自带的防复潮通道，批 0/批 1 误把同类内容写进无人检索的 md 是绕开了正道）；②状态推进——ROADMAP 迁入 `.sillyspec/docs/sillyspec/` 并加状态列，批 0-3a 回写已归档提交号；③位置归位——删除项目 docs/ 下的死文档（ROADMAP+out-of-scope），修正两份 CLAUDE.md 的过时指引句。归档件历史引用不追改（审计事实）。

## 拒绝 mattpocock skills 全量照搬流程形态（八条不抄与内核冲突点）

问题：是否把 mattpocock/skills（33 万 star 工程 skill 集）的流程形态整套搬进 SillySpec（纯提示词承载纪律/无状态机无门禁/Skill-tool 互调/GLOSSARY 单文件常读/配置落盘 docs/agents/frontier 整轮齐发/spec 禁写文件路径）？
答案：拒绝。SillySpec 的存在理由是机器护栏（CLI 状态机+实测门+冻结对账），纯提示词纪律上限是 agent 自觉、下限没有。
否决理由：1) frontier 整轮齐发与 brainstorm P0 逐轮逐问状态机冲突；2) spec 禁写文件路径拆掉 NEW: 前缀机器对账数据源；3) 双轴并行子代理评审的成本抵触审查经济学三律且遮蔽已由 review.json 硬门禁兜底；4) triage 状态机需绑外部 tracker 违反工具中立性规约 00；5) Skill-tool 互调不可验证，{{include:}} 模板才是同构等价物；6) GLOSSARY 取代 knowledge 会拆大仓路由机制；7) 配置落盘 docs/agents 与 local.yaml 双源漂移；8) 不发 npm/PR 关门/newsletter 漏斗不适用（护城河是进程+SQLite+实测门）。吸收的是文本工程纪律（seam 约定/三层审查优先级/微设计/原语复用），不是流程形态。
复潮条件：无（除非放弃机器护栏内核=产品重定位）。单项技术观察性吸收（wayfinder/retro）不属本拒绝范围。
来源：2026-11-21 四视角调研收敛；决策登记变更 2026-11-22-roadmap-loop-closure D-001。

## 路线规划类资产归工具工作区而非项目 docs（D-002 位置裁决）

问题：ROADMAP/规划/路线类资产放项目 docs/ 还是工具工作区 .sillyspec/？
答案：归工具工作区 .sillyspec/docs/sillyspec/ROADMAP.md；项目 docs/ 不承载工具域路线。
否决理由：项目 docs/ 下的路线文件无工具消费——不进 knowledge 检索注入（防复潮为零）、无状态回写（路线与事实脱节），是死文档；.sillyspec/ 是长期项目资产区（knowledge/模块映射/归档全在其中）非临时目录。闭环三环：拒绝概念走 decisions→distill 进 knowledge（机器检索）、路线状态随归档回写（批次表状态列）、位置归工作区与 scan 文档同域。
复潮条件：工具出现 roadmap 一等公民命令族（sillyspec roadmap add/tick）时可重评位置与形态；在那之前手工回写状态列够用。
来源：2026-11-22 用户裁决（会话原话「不写到工作目录里有什么用/工作目录肯定不是临时目录」）；决策登记变更 2026-11-22-roadmap-loop-closure D-002；路径迁移映射 docs/ROADMAP.md→.sillyspec/docs/sillyspec/ROADMAP.md、docs/sillyspec/out-of-scope/→撤销归 knowledge。

## D-docs-011@v1 2026-11-22-recommend-anchor-recorrect——三个独立小改共用一单（同属提示词纪律面+机械修复）：①brainstorm.js 第 7 条提问分型协议追加「推荐附一手依据锚」增量句（推荐答案机制的实证弱点—
状态：implemented
变更：2026-11-22-recommend-anchor-recorrect
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-22-recommend-anchor-recorrect/design.md
文件：docs/prompt/_extract.mjs, docs/prompt/_extracted.json, src/run/prompt.js, src/stages/brainstorm.js, test/brainstorm-prompt-discipline.test.mjs, test/output-step-render.test.mjs, test/prompt-extract-portable.test.mjs, test/prompt-golden.json
最近确认：1751c740c8609053d7f274fa5dc782ab61cbfb86
理由：三个独立小改共用一单（同属提示词纪律面+机械修复）：①brainstorm.js 第 7 条提问分型协议追加「推荐附一手依据锚」增量句（推荐答案机制的实证弱点——无依据推荐被用户识破，机制解=把调研深度变成推荐的硬前置）；②prompt.js 两处 wait 交互指引输出各追加一句中途纠正协议（wait-what 形态：纠正语义→停→复述目标→确认→再继续；挂两处既注入点最小扰动，autoMeta 分支不注入与既有分支条件一致）；③_extract.mjs 输出前归一化 demo 目录绝对路径（root 由 __dirname 推导，worktree 下跑渗入绝对路径——归一化函数 export 供直测，端到端双环境逐字节一致）。选此方案因为三处均为增量行/纯函数归一，不动任何既有语义，金档再生即可验证。

## D-docs-012@v1 2026-11-22-include-param-primitives——按批 3a survey（docs/sillyspec/prompt-primitives-survey.md）施工路径分两步：①扩展 `src/run/sha
状态：implemented
变更：2026-11-22-include-param-primitives
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-22-include-param-primitives/design.md
文件：docs/prompt/_extracted.json, docs/prompt/brainstorm.md, docs/prompt/execute.md, docs/prompt/plan.md, docs/prompt/verify.md, src/run/shared.js, src/stages/brainstorm.js, src/stages/execute.js, src/stages/plan.js, src/stages/verify.js, templates/prompts/foreground-sync.md, templates/prompts/material-pack-baseline.md, templates/prompts/review-subagent-discipline.md, templates/prompts/review-unsupervised-exempt.md, test/prompt-golden.json, test/prompt-include-params.test.mjs
最近确认：97c2b0a153618ea8a6f4e16a4ef4dadab9e00d9c
理由：按批 3a survey（docs/sillyspec/prompt-primitives-survey.md）施工路径分两步：①扩展 `src/run/shared.js` 的 resolvePromptIncludes——正则支持 `{{include: name|key=value|key2=value2}}` 参数段，模板文件内 `{{param:key}}` 占位被实参替换（缺参保留原样+warn；无参写法向后兼容；模板缺失保留占位符 warn 的 fail-soft 哲学不变）；②按 survey 顺序抽取四条高优原语进 templates/prompts/——高 2（前台同步禁后台，零参数直抽 ×2 处）与高 5（评审豁免，零参数直抽 ×3 处独立块，execute.js dispatchExec 段的指针句保留不动）；高 4（审查子代理纪律包，budget/scope 参数）与高 9（材料包基准面，pack 参数）参数化抽取，阶段特有差异段（既往勿重验/gate 重试修复）按最小扰动保留 stage 原文。选此方案因为共性进模板单一源+侧重走参数是 survey D 节既定路径，且每批抽取后金档可机械验证。

## D-docs-013@v1 2026-11-26-unavailable-wording-fix——只做三处文案订正，零逻辑改动： 1. `.sillyspec/local.yaml`：commands 段注释改为如实描述——`test: unavailabl
状态：implemented
变更：2026-11-26-unavailable-wording-fix
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-26-unavailable-wording-fix/design.md
文件：docs/sillyspec/file-lifecycle.md, src/stages/archive.js
最近确认：fe8f2eb82f23077004fbe816502adc814bcb7c15
理由：只做三处文案订正，零逻辑改动： 1. `.sillyspec/local.yaml`：commands 段注释改为如实描述——`test: unavailable` 仅取消显式命令，`extractTestCommand` 返回 null 后 `runFullCommand` 回退 `inferFullTestCommand` 结构推断照跑（引 `src/verify-postcheck.js:3056-3068`）；删除「unavailable→skip 逃逸」「关闭亲跑」表述。 2. `src/stages/archive.js:12`：首步注释同款订正（删除「D-008 关闭亲跑」）。 3. `docs/sillyspec/file-lifecycle.md:53`：archive 行「D-008 关闭亲跑留痕归 CI」改为如实语义。 选择「只改文字、不改配置取值」：用户明确选择「保持测试照跑 + 只订正文案」；改取值为空命令或 skip 都会改变实测行为，与选择相悖。

## D-docs-014@v1 2026-11-28-docs-anchor-repair——答：pre-push 的 docs gate 按「失效数 ≤ 基线」ratchet 拦截推送，当前工作区 155 处失效（HEAD 模式 186）— 绝大多数是
状态：implemented
变更：2026-11-28-docs-anchor-repair
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-docs-anchor-repair/design.md
文件：docs/sillyspec/archify-reference-analysis-2026-09-04.md, docs/sillyspec/architecture-4a.md, docs/sillyspec/doc-consistency-debt.md, docs/sillyspec/file-lifecycle.md, docs/sillyspec/platform-interface-map.md, docs/sillyspec/prompt-control-debt.md, docs/sillyspec/review-2026-08-20-full-audit.md, docs/sillyspec/sillyhub-path-a-contract.md, docs/troubleshooting.md
最近确认：3790c73790f0fafd315e9435cc9254fa62c3b255
理由：答：pre-push 的 docs gate 按「失效数 ≤ 基线」ratchet 拦截推送，当前工作区 155 处失效（HEAD 模式 186）— 绝大多数是 `repo://sillyhub/...` 跨仓引用随代码重构产生的行号漂移，以及 `2026-11-26-verify-stage-retire` 删除 verify 阶段后的过时路径。使用工具自带 `docs check --fix` 批量重锚可自动定位项（D-006 保守：歧义/无 token 线索保留待人工），一次性消除 93 处，剩余 62 处按原样留作存量（不硬改语义）。

## D-docs-015@v1 2026-11-29-hook-thin-flow-passthrough——**问题**：worktree-guard 的阶段门禁只认 execute/quick 两个 current_stage（`readCurrentStage`
状态：implemented
变更：2026-11-29-hook-thin-flow-passthrough
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-29-hook-thin-flow-passthrough/design.md
文件：docs/sillyspec/file-lifecycle/worktree-and-guard.md, docs/troubleshooting.md, src/hooks/worktree-guard.js, test/worktree-guard-thin-flow.test.mjs
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262
理由：**问题**：worktree-guard 的阶段门禁只认 execute/quick 两个 current_stage（`readCurrentStage` 的 SQL `IN ('execute','quick')`）。轻量变更在 DB 的 current_stage 是 thin 或 brainstorm，永远不在名单内——flow approve 批准后主仓写源码被拦「没有检测到活跃的 SillySpec 流程」；唯一出口是进已登记 worktree（`isInsideRegisteredWorktree` 位置豁免不问阶段），于是 agent 被迫建树、Junction node_modules、apply 回主仓，并把「源码只能在 worktree 改」固化成记忆。拦截提示还叫人「轻量变更走 flow」，走了 flow 仍被拦——自相矛盾。 **方案**：在 `shouldBlockWrite` / `shouldBlockBash` 的「非 execute/quick」分支内加一道 thin 判定。新增内部函数 `detectThinFlowState(projectRoot)`：用 `group_concat(name, char(10))` 单行单列 SQL 复用 `queryDbFirstCell` 的只读连接与 fail-closed 语义读出全部 active 变更名；逐个经 `safeChangeName` 防穿越后读 `.sillyspec/changes/<名>/flow-state.yaml`（js-yaml 惰性 `createRequire`，仅在有活跃变更且文件存在时加载——与 CLI `readFlowState` 同一解析器防漂移）；返回 `{ approved, unapproved }`——tier=thin 且 spec_approved=true 或 autopilot=true 记 approved，tier=thin 否则记 unapproved（都取 last_active 顺序首个）。Write 侧：approved → 放行；否则 unapproved → 新提示 `buildThinUnapprovedHint`；都没有 → 原 `buildStageHint`。Bash 侧：approved → 收窄版危险黑名单（`matchDangerBlacklist(command, { gitAllow: ['add','commit','mv','rm'] })`）拦、其余放行；否则原逻辑。 **为什么选它**：(a) 判据三条件（DB active + tier thin + 批准留痕）全是协议已有的权威源，不引入配置键——默认零配置可用；(b) 只在原分支内加判定，execute/quick 路径、`STAGE_HINTS` 原文、无 opts 的 `matchDangerBlacklist` 调用零改动；(c) 升厚（tier→thick）与归档（status→archived）自然不命中，与「升厚即失效恢复全量仪式」既有语义一致。

## D-docs-016@v1 2026-11-29-hook-stage-hint-readstage-fix——**问题**：`readCurrentStage` 的 SQL 是 `WHERE status='active' AND current_stage IN ('
状态：implemented
变更：2026-11-29-hook-stage-hint-readstage-fix
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-29-hook-stage-hint-readstage-fix/design.md
文件：docs/sillyspec/file-lifecycle/worktree-and-guard.md, src/hooks/worktree-guard.js, test/worktree-guard-thin-flow.test.mjs
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9
理由：**问题**：`readCurrentStage` 的 SQL 是 `WHERE status='active' AND current_stage IN ('execute','quick')`——只认两个阶段，其余阶段一律返回 null，调用方 `stage = null || '(none)'`，拦截提示永远是 `STAGE_HINTS['(none)']`「没有检测到活跃的 SillySpec 流程」。于是 `STAGE_HINTS` 的 brainstorm/plan/archive/explore 条目是死代码。本仓 12 个活跃变更全是 brainstorm，用户在主仓写源码会被告知「没有活跃流程」——与事实矛盾，误导 agent。 **方案**：`readCurrentStage` 改成一条带优先级排序的 SQL——`ORDER BY CASE WHEN current_stage IN ('execute','quick') THEN 0 ELSE 1 END, last_active DESC LIMIT 1`。语义：**有 execute/quick 活跃变更时优先返回它**（与改前完全一致，execute 期主仓必须进 worktree、最严格），**否则返回 newest active 变更的真实阶段**（brainstorm/plan/archive/scan/thin）。这样只改变「无 execute/quick 时」的返回值，从 null 变成真实阶段；有 execute/quick 时逐字不变。`isNoWorktreeMode` 的 SQL 不动（它专查 execute/quick 的 no_worktree 标记）。另外给 `STAGE_HINTS` 补 `scan`（DB 实证 20 条历史行）与 `thin`（flow-state 缺失时的回退）两个缺条目。 **为什么选它**：(a) 单条 SQL、单次只读连接，无额外开销；(b) execute/quick 优先保证既有最严格路径零回归；(c) 只改读阶段与两个提示条目，thin 判定、放行面、fail-closed 全不动。

## D-docs-017@v1 2026-11-29-verify-retire-residual-sweep——2026-11-26-verify-stage-retire 已完成架构面退役（阶段定义 / VALID_STAGES 等枚举 / TRANSITION / v
状态：implemented
变更：2026-11-29-verify-retire-residual-sweep
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-29-verify-retire-residual-sweep/design.md
文件：README.md, docs/prompt/README.md, docs/prompt/_extracted.json, docs/prompt/brainstorm.md, docs/prompt/execute.md, docs/prompt/index.html, docs/prompt/plan.md, docs/prompt/quick.md, docs/revision-mode.md, docs/sillyspec/architecture-4a.md, docs/sillyspec/file-lifecycle.md, docs/sillyspec/file-lifecycle/stage-artifacts.md, docs/sillyspec/file-lifecycle/storage-and-state.md, docs/sillyspec/interface-contract.md, docs/sillyspec/noai-ir-roadmap.md, docs/sillyspec/platform-interface-map.md, src/ceremony-tier.js, src/change-risk-profile.js, src/config-schema.js, src/contract-matrix.js
最近确认：55e964786f03de811efb9307f35e332ee29aec1b
理由：2026-11-26-verify-stage-retire 已完成架构面退役（阶段定义 / VALID_STAGES 等枚举 / TRANSITION / verify 专属门禁 / prompt 组装），本变更是其 design R-02「52 面清理遗漏 → P1」的收尾清扫：不引入新机制、不改阶段流转，只把工具内部仍按五阶段描述或仍含 verify 条目的逻辑与说明同步到四阶段。分三层： 1. **行为级**（`src/run/shared.js`、`src/watcher.js`、`src/run/stage.js`）：`STAGE_BURST_STAGES` 去 verify（burst 白名单与真实阶段集对齐）；`STAGE_WALL_STAGES` 收敛为 `['execute']`、`STAGE_WALL_PREDECESSOR` 删 verify 键（阶段墙作用面不再含永不命中的幽灵条目）；watcher `STAGE_FILES` 产物签名映射改归现行产出阶段——`verify-result.md` 由轻量道 flow done 在收口时产出→`archive`，`module-impact.md` / `symbol-impact.md` 由 plan 生成、execute 回填→`execute`；scan / gate-run 事件 `stage` 由 `'verify'` 改 `'archive'`（质量扫描现挂 archive 首步，`kind` 不动）；`run/stage.js` 共享主仓竞态防护条件删 `|| stageName === 'verify'`。 2. **文案级**（`src/stages/*.js` prompt 原文 + CLI console / help / config-schema note）：「由 verify 阶段写入 verify-result.md」→ 验收结论归 task `review.json` + archive 收口；「完整五阶段」→「完整流程（四阶段）」；「全量 npm test 留 task 收口与 verify --done」→「留 task 收口与 archive 收口门」；「verify 阶段会硬拦 / 兜底 / 兑现 requiredEvidence」→ 执法点归 archive 前置或派独立子代理补复核；「verify 探针 5 消费」→ 契约产物现存消费者 `sillyspec validate-artifacts`。**不动**：TaskCard frontmatter `verify:` 字段相关文案（每任务验证命令，与阶段无关）、历史实验数据引用（R9 verify 段 13.8M 等）、退役指路语（「verify 阶段已退役，请 run archive」）、legacy 盖戳注释与实现。 3. **镜像级**：`docs/prompt/*.md` 由 `node docs/prompt/_extract.mjs` 从源码再生（禁手改）；`README.md` / `docs/revision-mode.md` / `docs/sillyspec/file-lifecycle.md` 及 `file-lifecycle/*.md` / `interface-contract.md` / `architecture-4a.md` / `platform-interface-map.md` / `noai-ir-roadmap.md` / `docs/prompt/README.md` 手工修阶段序列与阶段表（verify 行标「已退役」或删除）；`.claude/skills/sillyspec-{auto,continue,flow,execute,doctor}/SKILL.md` 修指路。历史分析 / 复盘 / 对撞实验文档记录当时事实，不改。

## D-docs-018@v1 2026-11-30-runtime-cleanup-blacklist——把 `src/init.js` 的 `RUNTIME_KEEP`（保留 5 项、其余全删）替换为 `RUNTIME_PRUNE` 黑名单：只删确定可再生的缓存（
状态：implemented
变更：2026-11-30-runtime-cleanup-blacklist
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-runtime-cleanup-blacklist/design.md
文件：docs/sillyspec/file-lifecycle.md, src/init.js, src/run/command.js, test/runtime-cleanup-blacklist-guard.test.mjs, test/runtime-cleanup-keeps-worktree.test.mjs
最近确认：3b79a05cb8f9a7638b6fba116a03f9296cb91a76
理由：把 `src/init.js` 的 `RUNTIME_KEEP`（保留 5 项、其余全删）替换为 `RUNTIME_PRUNE` 黑名单：只删确定可再生的缓存（`artifacts`、`scan-runs`、`scan-projects.json`、`postcheck-result.json`、`step-guides`、`step-guide-state`、`logs`、`tmp`），其余（含未知子项、state/、temp/、stage-reviews/、merge-backups/、user-inputs.md）一律保留，与 `file-lifecycle.md:114` 既有声明一致。`codebase/` 整删与 `local.yaml` 保护不变。 把「真实资产判定」从 `run/command.js` 内联逻辑抽成 `init.js` 导出函数 `hasRealLocalAssets(legacyDir)`：changes/、projects/ 非空或 db 存在即真；db 判定兼认 `<legacy>/sillyspec.db`（旧布局）与 `<legacy>/.runtime/sillyspec.db`（新布局）。单源化防止两处判定再次漂移。

## D-docs-019@v1 2026-11-30-review-open-finding——在两处评审界面各追加一条「开放发现」纯文本条目，零逻辑分支、零新增门禁、零新增必读材料： 1. `src/stage-review-checklist.js`：
状态：implemented
变更：2026-11-30-review-open-finding
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-review-open-finding/design.md
文件：docs/prompt/_extracted.json, docs/prompt/brainstorm.md, src/flow-review.js, src/stage-review-checklist.js, src/stages/brainstorm.js, test/flow-review.test.mjs, test/stage-definitions.test.mjs, test/stage-review-checklist.test.mjs
最近确认：b103b74b319120c515c98942e8e1a337b03df1fb
理由：在两处评审界面各追加一条「开放发现」纯文本条目，零逻辑分支、零新增门禁、零新增必读材料： 1. `src/stage-review-checklist.js`：`REVIEW_CHECKLISTS.brainstorm` 尾部追加第 11 条交叉点项（自动进 Design Grill 交叉点块 + review-dispatch 的 brainstorm 阶段评审任务书）。 2. `src/stages/brainstorm.js`：「交叉点抽取」块尾静态说明句「后两条为命中条件注入项」改为语义化表述——新条目追加后位置词失效，会误指新条目。 3. `src/flow-review.js`：轻量评审任务书检查单追加第 7 条。**已核实** flow-review 不消费 `REVIEW_CHECKLISTS`（独立检查单），必须单独加——此前"全部通道自动生效"的初判是错的。 4. 测试两处（快照同步 + 渲染断言）；`docs/prompt/brainstorm.md` 由 `node docs/prompt/_extract.mjs` 机械再生。 选此方案而非 N 条金鱼并行代理：开放发现的价值在「问对问题」而非「多几个脑子」，清单级增量成本≈0 且随发布自动被现有评审通道消费；并行代理与 review-tier 风险定价体系逆方向，成本 ×N 且无法随变更规模动态降档。

## D-docs-020@v1 2026-11-30-scan-perproject-expand-retire——删除 `handleScanProjectListStep` 中的 perProject 步骤展开段与 `scan-projects.json` 读写，保留结构
状态：implemented
变更：2026-11-30-scan-perproject-expand-retire
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-scan-perproject-expand-retire/design.md
文件：docs/sillyspec/file-lifecycle.md, docs/sillyspec/file-lifecycle/stage-artifacts.md, docs/sillyspec/file-lifecycle/storage-and-state.md, src/init.js, src/run/complete-handlers.js, src/run/complete.js, test/run-complete-step-scan.test.mjs, test/run-sanitize-project-name.test.mjs
最近确认：9908842625a9f92dd54273a5eeeaf7f7b1911dd5
理由：删除 `handleScanProjectListStep` 中的 perProject 步骤展开段与 `scan-projects.json` 读写，保留结构化解析 / fallback / `validateParsedProjects` / `projects/<id>.yaml` 自动注册。scan 的多项目语义一直由 step prompt「对扫描列表中的每个项目分别执行」循环承载；展开机制自实现起即死——展开步名带 `[项目]` 后缀，下一条命令入口 `ensureStageSteps`（command.js:175）按精确名重播种必然丢弃，原始 perProject 步因 DB 步骤无 `perProject` 属性而残留，产生每次 scan 必现的假「步骤表漂移」警告。删除后步骤表恒为注册表长度，噪音源与死代码一并消失。顺带把自动注册的 `path:` 从绝对路径改为相对源码根的 posix 路径（本仓 `projects/` 被 git 追踪，绝对路径跨机器失效后 fallback 会把它当垃圾配置静默跳过）。

## D-docs-021@v1 2026-11-30-thin-passthrough-parallel-execute——**问题**：上一变更 `2026-11-29-hook-thin-flow-passthrough` 把 thin 放行放在 `shouldBlockWrit
状态：implemented
变更：2026-11-30-thin-passthrough-parallel-execute
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-thin-passthrough-parallel-execute/design.md
文件：docs/sillyspec/file-lifecycle/worktree-and-guard.md, src/hooks/worktree-guard.js, test/worktree-guard-thin-flow.test.mjs
最近确认：47902713dfe7ea66fd10b5f946fdc96d672e8978
理由：**问题**：上一变更 `2026-11-29-hook-thin-flow-passthrough` 把 thin 放行放在 `shouldBlockWrite` / `shouldBlockBash` 的「非 execute/quick」分支内。但 `readCurrentStage()` 的 SQL 是**项目级单值、execute/quick 优先**——只要任意他变更处于 execute，全局 `stage` 就是 `execute`，thin 放行分支整段被跳过，已批准 thin 在主仓写源码/Bash 交付命令仍被拦，被迫建 worktree（恰恰是上一变更想消除的绕行）。平台仓 2026-11-30 实证（`docs/sillyspec/2026-11-30-thin-passthrough-blocked-by-other-execute.md`）。 **方案**：把 thin 判定从「stage 判定之后」提到「stage 判定之前」——白名单/scan 守卫/worktree 位置豁免（已有前置 return）之后，立即 `detectThinFlowState`，命中已批准即按 thin 语义放行，不再受全局 stage 遮蔽。Write/Edit 侧加一道**归属护栏**：新增内部函数 `findOwningExecuteChange(absPath, projectRoot)`，遍历 DB active 的 execute/quick 变更，读各自 `design.md` 的「文件变更清单」（复用 `parseFileChangeList` + `pathMatches`，与 plan 覆盖对账同一解析口径），目标文件命中即不放行、改拦并指明归属变更——防 thin 顺带改写 execute 变更源码。Bash 侧无目标文件可解析，按已批准 thin 收窄危险黑名单（`THIN_ALLOWED_GIT_SUBS`）放行，破坏性命令仍拦（与平台反馈选项②一致：execute 变更的隔离由其自身 worktree 协议 + 主仓位置门禁保障，Bash 侧不叠加归属判定）。 **为什么选它**：(a) 与平台反馈的修复方向逐条对齐（前置放行 + design 清单护栏 + 不误伤 execute）；(b) 复用既有解析器，不新增配置键、不引入双解析器；(c) worktree 内写入在更早的 `isInsideRegisteredWorktree` 位置豁免即 return，不受影响；无 thin / 未批准 / 无 execute 的语义逐字不变。

## D-docs-022@v1 2026-11-30-scan-p2-cleanup——四项清扫：①删 `runScanPostCheck` 对 `outputText` 的 API 529/rate_limit 正则——step 11 noAI
状态：implemented
变更：2026-11-30-scan-p2-cleanup
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-scan-p2-cleanup/design.md
文件：docs/platform-scan-protocol.md, src/run/scan-profile.js, src/scan-postcheck.js, test/scan-postcheck.test.mjs, test/scan-profile.test.mjs
最近确认：4651edd68af64ed5341d5afd4790444c3fc1c3f6
理由：四项清扫：①删 `runScanPostCheck` 对 `outputText` 的 API 529/rate_limit 正则——step 11 noAI 化后该路径仅剩 step 10 摘要，正则价值归零；`formatStructuredResult` 同步删分类，`outputText` 参数保留避免改 4 个调用点。②`applyScanProfileSteps` standard 档 `skipNames` 移除「断点续扫检测」——该步 noAI 零 token，跳过反丢 step 5 依赖的缺失文档清单与 IR 增量 advisory。③frontmatter header 窗口抽常量 `FRONTMATTER_HEADER_WINDOW = 600`，postcheck（原 512）/backfill（原 512）/stamp（原 600）三处共用，统一宽松侧防长 frontmatter 误报 `docs_missing_header`。④手修本仓 scan 产物 `ARCHITECTURE.md` 两处 perProject 展开描述（机制已移除），引用行号更新为 `complete-handlers.js:1606`；不重扫（重扫成本远大于手修，frontmatter staleness 如实保留）。
