---
author: sillyspec-fr-index
created_at: 2026-09-20T15:18:10.810Z
---

# FR 索引 — stages

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/stages.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-stages-001 单一 frontmatter 解析源
变更：2026-09-20-taskcard-yaml-hardgate
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given task 卡内容（任意形态：无 frontmatter / 合法 / 非法 YAML）；When plan-postcheck 与 verify-probes 解析其 frontmatter；Then 两者消费同一实现（src/taskcard-frontmatter.js），提取与 jsYaml 解析行为一致（CRLF 容错）
全文：.sillyspec/changes/archive/2026-09-20-taskcard-yaml-hardgate/requirements.md#FR-01
最近确认：2a9e4a5f

## FR-stages-002 plan 门禁硬校验（fail-closed）
变更：2026-09-20-taskcard-yaml-hardgate
状态：active
摘要：默认场景
依据决策：D-001@v2
场景正文：
- 场景：默认场景 — Given task 卡 frontmatter 非法 YAML（jsYaml 抛错）；When validatePlanFeasibility 运行（plan 门单点拦截，D-001@v2——先于契约校验同 pass）；Then 返回 ok=false，errors 含 `frontmatter 非法 YAML（<file>:<行>:<列> <message>）`（行=js-yaml m
全文：.sillyspec/changes/archive/2026-09-20-taskcard-yaml-hardgate/requirements.md#FR-02
最近确认：2a9e4a5f

## FR-stages-003 探针 7 如实文案
变更：2026-09-20-taskcard-yaml-hardgate
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given task 卡 frontmatter 非法 YAML；When 探针 7 构建+渲染；Then 输出 `- ⚠️ frontmatter 非法 YAML（...）` 行而非「卡无 acceptance——防御，plan-postcheck 已拦」；真无 a
全文：.sillyspec/changes/archive/2026-09-20-taskcard-yaml-hardgate/requirements.md#FR-03
最近确认：2a9e4a5f

## FR-stages-004 零回归
变更：2026-09-20-taskcard-yaml-hardgate
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 合法 task 卡（有/无 provides、expects_from、acceptance 字段）；When 全链路（parseTaskContracts / validateCrossTaskContracts / parseTaskAcceptance / 探针 7；Then 行为与现状一致（parseTaskContracts 仅 additive 新增 yamlError 键）
全文：.sillyspec/changes/archive/2026-09-20-taskcard-yaml-hardgate/requirements.md#FR-04
最近确认：2a9e4a5f

## FR-stages-005 plan 并批默认与护栏提醒
变更：2026-09-21-r5-efficiency-batch1
状态：active
摘要：文件正交任务默认并批；postcheck 正交未并批提示；护栏缺口提示
依据决策：D-002@v1
场景正文：
- 场景：文件正交任务默认并批 — Given plan 生成阶段，Wave 内存在 target_files 互斥且无 provides/expects_from 契约链的任务 ≥2 个；When 编排 agent 按 plan 步骤指令拆 Wave；Then 指令要求默认并批 2–4 任务/批，且并批后整 Wave 批数 ≥ min(3, 该 Wave 任务数)（N≥3 即至少 3 批）
- 场景：postcheck 正交未并批提示 — Given tasks/plan 已落盘，某 Wave 任务文件正交但全未并批；When plan-postcheck 运行 checkBatchAdvisory；Then 产出 warning 级提示（code=batch_orthogonal_unbundled），不阻断 --done
- 场景：护栏缺口提示 — Given 某 Wave 存在并批信号（批注行或卡 batch 字段）且并批后批数 < min(3, 任务数)；When plan-postcheck 运行 checkBatchAdvisory；Then 产出 warning 级提示（code=wave_inflight_below_floor），不阻断；返回数组支持多 Wave 各自命中——单 Wave 内两码
全文：.sillyspec/changes/archive/2026-09-21-r5-efficiency-batch1/requirements.md#FR-01
最近确认：33d66c90

## FR-stages-006 execute 任务材料包（只摘不译）
变更：2026-09-21-r5-efficiency-batch1
状态：active
摘要：两段式装配；上限截尾；派发引用
依据决策：D-002@v1、D-003@v1
场景正文：
- 场景：两段式装配 — Given 变更目录含 design.md（「接口定义」「文件变更清单」节）与 tasks/task-NN.md；When 调用 assembleExecuteTaskMaterials；Then 落盘 materials/task-NN.md：稳定段（固定节名机械选取原文 + 签名锚点）在前、专属段（task 要点 + allowed_paths + 符
- 场景：上限截尾 — Given 材料包超过 24576B；When 装配完成
- 场景：派发引用 — When buildWavePrompt 渲染；Then 「子代理 prompt 要点」含材料包路径行与「先读材料包、按锚点回源核对」指令
全文：.sillyspec/changes/archive/2026-09-21-r5-efficiency-batch1/requirements.md#FR-02
最近确认：33d66c90

## FR-stages-007 派发契约（轮数纪律 / 返回契约 / 回收瘦身）
变更：2026-09-21-r5-efficiency-batch1
状态：active
摘要：轮数纪律注入；子代理返回契约；回收瘦身
依据决策：D-001@v1、D-002@v1
场景正文：
- 场景：轮数纪律注入 — When buildWavePrompt 渲染；Then 派发要点含三行：相邻同文件改动合并单次 Edit / TodoWrite 阶段边界用不中途连发 / 测试验证合并单次 Bash 跑完
- 场景：子代理返回契约 — When 编排 agent 组装子代理 prompt；Then 含返回契约：≤25 行结构化摘要（verdict=done|blocked / 触碰文件数 / 测试一行结果 / 偏差说明），细节不贴正文
- 场景：回收瘦身 — When 回收约定段渲染；Then 含「审查回收输出 = verdict 一行 + blockers + review.json 路径，细节按需 Read 工件」；git diff 对账逻辑零改动
全文：.sillyspec/changes/archive/2026-09-21-r5-efficiency-batch1/requirements.md#FR-03
最近确认：33d66c90

## FR-stages-008 错键探针套件
变更：2026-09-21-r5-efficiency-batch1
状态：active
摘要：错键形态可判
依据决策：D-002@v1
场景正文：
- 场景：错键形态可判 — Given fixtures 含三类 R4 真实错键形态（键名单复数错配 / 前后端 payload 键漂移 / 路径段后缀错配）；When 测试以 fixtures 喂 verify-probes 键原语（extractPayloadKeys / extractFrontendPayloadFiel；Then 原语对错键形态判不匹配/不覆盖（防线敏感性机械可证）
全文：.sillyspec/changes/archive/2026-09-21-r5-efficiency-batch1/requirements.md#FR-04
最近确认：33d66c90

## FR-stages-009 src/stages/explore.js 操作清单含知识图谱查询项：影响面/历史决策/需求谱系类话题优先 graph 命令（impact/neighbors/path/summary 用例与场景各一句），并声明只读姿态不变（graph 命令全只读）
变更：2026-10-08-explore-knowledge-graph
状态：active
摘要：渲染面
全文：.sillyspec/changes/archive/2026-10-08-explore-knowledge-graph/requirements.md#FR-01
最近确认：16db850f0b8916acec0ecc26383b269a191fd0f3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-explore-knowledge-graph:flow:测试绑定FR-01
  tests: test/explore-graph-guidance.test.mjs「explore 只读铁律零漂移（图查询接入不破界）」 | test/explore-graph-guidance.test.mjs「explore 图查询指引：impact/neighbors/path/summary 四命令 + 防复潮提示在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-explore-knowledge-graph
  status: active

## FR-stages-010 docs/prompt/_extract.mjs 重跑后 explore.md prompt 正文与 _extracted.json 逐字一致（机械提取保真纪律）
变更：2026-10-08-explore-knowledge-graph
状态：active
摘要：镜像对账
全文：.sillyspec/changes/archive/2026-10-08-explore-knowledge-graph/requirements.md#FR-02
最近确认：16db850f0b8916acec0ecc26383b269a191fd0f3

## FR-stages-011 .claude/skills/sillyspec-explore/SKILL.md 补「知识图谱查询」能力段（何时用/用哪些命令/防复潮提示）
变更：2026-10-08-explore-knowledge-graph
状态：active
摘要：技能卡
全文：.sillyspec/changes/archive/2026-10-08-explore-knowledge-graph/requirements.md#FR-03
最近确认：16db850f0b8916acec0ecc26383b269a191fd0f3

## FR-stages-012 全量测试与 lint 零回归（output-step-render 等钉 explore prompt 的测试面核对）
变更：2026-10-08-explore-knowledge-graph
状态：active
摘要：回归面
全文：.sillyspec/changes/archive/2026-10-08-explore-knowledge-graph/requirements.md#FR-04
最近确认：16db850f0b8916acec0ecc26383b269a191fd0f3

## FR-stages-013 src/stages/explore.js：操作清单原第 3/4 项（rg 一行+图谱 8 行）合并重组织为「话题→兵器映射」小节（四兵器各一行带场景），总行数少于现状；铁律节与只读姿态零变化
变更：2026-10-09-explore-arsenal-map
状态：active
摘要：映射面
全文：.sillyspec/changes/archive/2026-10-09-explore-arsenal-map/requirements.md#FR-01
最近确认：61bf5923b9cb4e3826834ecfaceee0a09cb49622

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-explore-arsenal-map:flow:测试绑定FR-01
  tests: test/explore-graph-guidance.test.mjs「explore 话题→兵器映射：graph 四命令 + search/status 新兵器 + 防复潮提示在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-explore-arsenal-map
  status: active

## FR-stages-014 新增兵器落地：knowledge search --query（坑史检索）与 sillyspec status（在途面）进映射；graph 四命令/防复潮提示/全只读声明保留（钉子测试 explore-graph-guidance 既有断言不红）
变更：2026-10-09-explore-arsenal-map
状态：active
摘要：兵器齐备
全文：.sillyspec/changes/archive/2026-10-09-explore-arsenal-map/requirements.md#FR-02
最近确认：61bf5923b9cb4e3826834ecfaceee0a09cb49622

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-explore-arsenal-map:flow:测试绑定FR-02
  tests: test/explore-graph-guidance.test.mjs「explore 话题→兵器映射：graph 四命令 + search/status 新兵器 + 防复潮提示在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-explore-arsenal-map
  status: active

## FR-stages-015 docs/prompt/_extract.mjs 重跑 + explore.md 逐字镜像
变更：2026-10-09-explore-arsenal-map
状态：active
摘要：镜像对账
全文：.sillyspec/changes/archive/2026-10-09-explore-arsenal-map/requirements.md#FR-03
最近确认：61bf5923b9cb4e3826834ecfaceee0a09cb49622

## FR-stages-016 技能卡同步：调查类能力段合并为同形态映射块，frontmatter 逐字不变
变更：2026-10-09-explore-arsenal-map
状态：active
摘要：技能卡
全文：.sillyspec/changes/archive/2026-10-09-explore-arsenal-map/requirements.md#FR-04
最近确认：61bf5923b9cb4e3826834ecfaceee0a09cb49622

## FR-stages-017 钉子测试扩展：新兵器两断言（search/status 在场）；全量测试与 lint 零回归
变更：2026-10-09-explore-arsenal-map
状态：active
摘要：回归面
全文：.sillyspec/changes/archive/2026-10-09-explore-arsenal-map/requirements.md#FR-05
最近确认：61bf5923b9cb4e3826834ecfaceee0a09cb49622

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-explore-arsenal-map:flow:测试绑定FR-05
  tests: test/explore-graph-guidance.test.mjs「explore 只读铁律零漂移（兵器扩展不破界）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-explore-arsenal-map
  status: active

## FR-stages-018 brainstorm.js 提问规则分型：意图/动机类开放式不附选项，决策类具名选项+必带推荐，原一刀切措辞移除
变更：2026-11-04-question-typing-subagent-guard
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-question-typing-subagent-guard/requirements.md#FR-01
最近确认：eee2f97f69f775103193108f30eb32529c9511bf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-question-typing-subagent-guard:flow:测试绑定FR-01
  tests: test/brainstorm-prompt-discipline.test.mjs「提问分型规则文本断言」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-question-typing-subagent-guard
  status: active

## FR-stages-019 仓库 AGENTS.md 与 templates/agents-instruction.md 同步含子代理豁免条款（子代理不跑流程命令，状态归主会话）
变更：2026-11-04-question-typing-subagent-guard
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-question-typing-subagent-guard/requirements.md#FR-02
最近确认：eee2f97f69f775103193108f30eb32529c9511bf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-question-typing-subagent-guard:flow:测试绑定FR-02
  tests: test/brainstorm-prompt-discipline.test.mjs「子代理豁免条款双文件同步断言」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-question-typing-subagent-guard
  status: active

## FR-stages-020 既有测试面全绿
变更：2026-11-04-question-typing-subagent-guard
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-question-typing-subagent-guard/requirements.md#FR-03
最近确认：eee2f97f69f775103193108f30eb32529c9511bf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-question-typing-subagent-guard:flow:测试绑定FR-03
  tests: test/brainstorm-prompt-discipline.test.mjs「新增面自证」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-question-typing-subagent-guard
  status: active

## FR-stages-021 增量模式自动判定
变更：2026-11-14-scan-incremental
状态：active
摘要：默认场景
依据决策：D-003@v1、D-006@v1、D-007@v1
场景正文：
- 场景：默认场景 — Given 仓内有就绪 CodeGraph 索引（probeCodegraph available）且 scan 基线存在；When 用户运行 `sillyspec run scan`（不带显式 profile/force flag）；Then CLI 在既有 noAI 探测步输出路径判定（⚡增量：N 模块受影响 / M 篇章跳过 / 对账 X 未归属——一次给全依据），增量计划落盘 `.sillysp
全文：.sillyspec/changes/archive/2026-11-14-scan-incremental/requirements.md#FR-01
最近确认：c2191f4e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-14-scan-incremental:task-01:acc-0-9f7b2ce5
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-01:acc-1-4fb14b3b
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-01:acc-2-c859e0e2
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-01:acc-3-db64c863
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-02:acc-0-6a3a7202
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-02:acc-1-524d1407
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-02:acc-2-59558f82
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-02:acc-3-3cc64a1d
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-03:acc-0-4b195515
  tests: test/scan-incremental-wiring.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-03:acc-1-f89d3799
  tests: test/scan-incremental-wiring.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-03:acc-2-a9deac6b
  tests: test/scan-incremental-wiring.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-03:acc-3-8dd021a5
  tests: test/scan-incremental-wiring.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-03:acc-4-adabce5d
  tests: test/scan-incremental-wiring.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-06:acc-0-41102c32
  tests: test/agent-session-log.test.mjs | test/align-execute-review-gate.test.mjs | test/apply-stash-conflict-scan.test.mjs | test/backfill-reviews.test.mjs | test/brainstorm-auto-retire.test.mjs | test/brainstorm-exit-thin-default.test.mjs | test/brainstorm-solution-constraint-gate.test.mjs | test/change-exists-validation.test.mjs | test/change-ownership-guards.test.mjs | test/change-title-flow.test.mjs | test/cli-top-level-aliases.test.mjs | test/config-known-failures.test.mjs | test/continue-idempotent.test.mjs | test/decision-caliber-unify.test.mjs | test/default-no-dir-and-affinity.test.mjs | test/dispatch-contract.test.mjs | test/doc-ref-check.test.mjs | test/doctor-anchor-batch.test.mjs | test/doctor-local-yaml.test.mjs | test/done-heartbeat.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-06:acc-1-e385b173
  tests: test/agent-session-log.test.mjs | test/align-execute-review-gate.test.mjs | test/apply-stash-conflict-scan.test.mjs | test/backfill-reviews.test.mjs | test/brainstorm-auto-retire.test.mjs | test/brainstorm-exit-thin-default.test.mjs | test/brainstorm-solution-constraint-gate.test.mjs | test/change-exists-validation.test.mjs | test/change-ownership-guards.test.mjs | test/change-title-flow.test.mjs | test/cli-top-level-aliases.test.mjs | test/config-known-failures.test.mjs | test/continue-idempotent.test.mjs | test/decision-caliber-unify.test.mjs | test/default-no-dir-and-affinity.test.mjs | test/dispatch-contract.test.mjs | test/doc-ref-check.test.mjs | test/doctor-anchor-batch.test.mjs | test/doctor-local-yaml.test.mjs | test/done-heartbeat.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-06:acc-2-140cf9e2
  tests: test/agent-session-log.test.mjs | test/align-execute-review-gate.test.mjs | test/apply-stash-conflict-scan.test.mjs | test/backfill-reviews.test.mjs | test/brainstorm-auto-retire.test.mjs | test/brainstorm-exit-thin-default.test.mjs | test/brainstorm-solution-constraint-gate.test.mjs | test/change-exists-validation.test.mjs | test/change-ownership-guards.test.mjs | test/change-title-flow.test.mjs | test/cli-top-level-aliases.test.mjs | test/config-known-failures.test.mjs | test/continue-idempotent.test.mjs | test/decision-caliber-unify.test.mjs | test/default-no-dir-and-affinity.test.mjs | test/dispatch-contract.test.mjs | test/doc-ref-check.test.mjs | test/doctor-anchor-batch.test.mjs | test/doctor-local-yaml.test.mjs | test/done-heartbeat.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-06:acc-3-a01a9738
  tests: test/agent-session-log.test.mjs | test/align-execute-review-gate.test.mjs | test/apply-stash-conflict-scan.test.mjs | test/backfill-reviews.test.mjs | test/brainstorm-auto-retire.test.mjs | test/brainstorm-exit-thin-default.test.mjs | test/brainstorm-solution-constraint-gate.test.mjs | test/change-exists-validation.test.mjs | test/change-ownership-guards.test.mjs | test/change-title-flow.test.mjs | test/cli-top-level-aliases.test.mjs | test/config-known-failures.test.mjs | test/continue-idempotent.test.mjs | test/decision-caliber-unify.test.mjs | test/default-no-dir-and-affinity.test.mjs | test/dispatch-contract.test.mjs | test/doc-ref-check.test.mjs | test/doctor-anchor-batch.test.mjs | test/doctor-local-yaml.test.mjs | test/done-heartbeat.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active

## FR-stages-022 受影响归属与选择性重生成
变更：2026-11-14-scan-incremental
状态：active
摘要：默认场景
依据决策：D-001@v1、D-006@v1、D-009@v1
场景正文：
- 场景：默认场景 — Given 基线..HEAD 变化文件经 `matchFilesToModules` 归属到模块集合 A；When 增量路径执行；Then 只重生成 A 中模块的模块卡与映射增量条目；篇章按影响映射（结构信号→STRUCTURE/ARCHITECTURE，路由信号→INTEGRATIONS，证据不明
全文：.sillyspec/changes/archive/2026-11-14-scan-incremental/requirements.md#FR-02
最近确认：c2191f4e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-14-scan-incremental:task-04:acc-0-0baaebbb
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-04:acc-1-891d7576
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-04:acc-2-2a12b226
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active
- row: 2026-11-14-scan-incremental:task-04:acc-3-2fe0f954
  tests: test/scan-facts.test.mjs | test/scan-paths.test.mjs
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c2191f4eb1ce08a5280de2545bcbcd783860ac24
  source_change: 2026-11-14-scan-incremental
  status: active

## FR-stages-023 降级链零回归
变更：2026-11-14-scan-incremental
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given 未装 CodeGraph / 无索引 / 探测失败 / 超时 / 输出不可解析；When 运行 scan；Then 自动回退现行全量路径（一行警告留痕原因），产物/退出码/流程与改动前版本一致，绝不阻断
全文：.sillyspec/changes/archive/2026-11-14-scan-incremental/requirements.md#FR-03
最近确认：c2191f4e

## FR-stages-024 _module-map 对账报告
变更：2026-11-14-scan-incremental
状态：active
摘要：默认场景
依据决策：D-008@v1
场景正文：
- 场景：默认场景 — Given 索引全量文件清单（files flat，排除 .sillyspec/node_modules/构建产物等非源码前缀）与模块 paths 覆盖集；When 增量计划计算；Then 未归属文件清单与覆盖率落盘 `docs/<project>/scan/_module-map-audit.md`（`_` 前缀非基线载体，不参与 stalene
全文：.sillyspec/changes/archive/2026-11-14-scan-incremental/requirements.md#FR-04
最近确认：c2191f4e

## FR-stages-025 基线推进兼容
变更：2026-11-14-scan-incremental
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 增量 scan 正常完成（postcheck 通过）；When executeScanFinalize 增量分支执行；Then 重生成文档由 stampScanDocHeaders 盖章、未受影响文档经 bumpScanDocBaselines 推进——全部基线载体文档 source_c
全文：.sillyspec/changes/archive/2026-11-14-scan-incremental/requirements.md#FR-05
最近确认：c2191f4e

## FR-stages-026 软门回退
变更：2026-11-14-scan-incremental
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given 漂移超限（scope 内变更 >100 文件或落后 >200 commit，对齐 REFRESH_SOFT_GATE 语义）；When 计划计算；Then 返回全量建议并留痕（`--force-incremental` 显式可越）
全文：.sillyspec/changes/archive/2026-11-14-scan-incremental/requirements.md#FR-06
最近确认：c2191f4e

## FR-stages-027 flag 登记与指引
变更：2026-11-14-scan-incremental
状态：active
摘要：默认场景
依据决策：D-003@v1
场景正文：
- 场景：默认场景 — When 用户传 `--incremental`（显式请求增量，探测不可行时警告留痕+回退全量不 exit 非 0）或 `--force-incremental`；Then 两 flag 进入白名单与帮助文本，报错指引有效（防「指引指向未登记 flag」死路）
全文：.sillyspec/changes/archive/2026-11-14-scan-incremental/requirements.md#FR-07
最近确认：c2191f4e

## FR-stages-028 既有测试零回归
变更：2026-11-14-scan-incremental
状态：active
摘要：默认场景
依据决策：D-001@v1
场景正文：
- 场景：默认场景 — When 变更测试面运行；Then scan-diff / scan-staleness / scan-refresh / scan-postcheck 既有测试零改动零失败；scan-refre
全文：.sillyspec/changes/archive/2026-11-14-scan-incremental/requirements.md#FR-08
最近确认：c2191f4e

## FR-stages-029 verify 阶段删除与四阶段流转
变更：2026-11-26-verify-stage-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 本变更合入后；When agent 执行完整流程；Then 阶段序列为 brainstorm → plan → execute → archive；`run verify` 报「阶段已退役」并指路 `run archiv
全文：.sillyspec/changes/archive/2026-11-26-verify-stage-retire/requirements.md#FR-01
最近确认：3bfdbd8c

## FR-stages-030 archive 前置收口实测门（机制保留、本仓关闭态）
变更：2026-11-26-verify-stage-retire
状态：active
摘要：默认场景
依据决策：D-001@v1、D-005@v1、D-008@v1
场景正文：
- 场景：默认场景 — Given 变更 execute 完成、agent 调 `run archive`；When archive 第一个（noAI）步骤执行；Then 机制上 CLI 亲跑 `commands.test`（动态子集三源推断+指纹缓存，verify-quality-scan.js 更名 archive-quali
全文：.sillyspec/changes/archive/2026-11-26-verify-stage-retire/requirements.md#FR-02
最近确认：3bfdbd8c

## FR-stages-031 PID 登记/回收机制随阶段退役
变更：2026-11-26-verify-stage-retire
状态：active
摘要：默认场景
依据决策：D-001@v1、D-008@v1
场景正文：
- 场景：默认场景 — Given 阶段删除后 PID 登记源头（verify prompt）消失；When 本变更合入；Then `reapVerifyServices` 与 pids 文件读逻辑一并删除（不留死码）；execute 不新增登记指引；存量 `.runtime/verify-
全文：.sillyspec/changes/archive/2026-11-26-verify-stage-retire/requirements.md#FR-03
最近确认：3bfdbd8c

## FR-stages-032 verify.mode 开关退役
变更：2026-11-26-verify-stage-retire
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given 存量 local.yaml 残留 `verify: { mode: skip }`；When 本变更合入后任意命令运行；Then 键无消费者、读到忽略不报错；`src/verify-mode.js` 及其全部 import 清零；config-schema 注册项移除。
全文：.sillyspec/changes/archive/2026-11-26-verify-stage-retire/requirements.md#FR-04
最近确认：3bfdbd8c

## FR-stages-033 在途 verify 变更 legacy 完成路径
变更：2026-11-26-verify-stage-retire
状态：active
摘要：默认场景
依据决策：D-004@v1
场景正文：
- 场景：默认场景 — Given 升级时进度库存在 stage 停在 verify 的活跃变更；When 运行 `sillyspec doctor`（或阶段入口探测）；Then 检测到在途 verify 变更并提示一次性 legacy 盖完成戳（显式确认后 verify:in-progress → completed，随后走 archi
全文：.sillyspec/changes/archive/2026-11-26-verify-stage-retire/requirements.md#FR-05
最近确认：3bfdbd8c

## FR-stages-034 不发 npm 版本
变更：2026-11-26-verify-stage-retire
状态：active
摘要：默认场景
依据决策：D-003@v1
场景正文：
- 场景：默认场景 — Given 本变更合入；Then package.json 版本号不变（D-003）；版本面留给后续发版批次（届时建议 semver major + 迁移说明）。
全文：.sillyspec/changes/archive/2026-11-26-verify-stage-retire/requirements.md#FR-06
最近确认：3bfdbd8c

## FR-stages-035 验收范式降级显式声明
变更：2026-11-26-verify-stage-retire
状态：active
摘要：默认场景
依据决策：D-007@v1
场景正文：
- 场景：默认场景 — Given 完整流程验收强度与轻量道实测门趋同；When 任何人查阅本变更档案；Then D-007 + R-05 明示「完整流程独特价值＝plan 编排 + archive 文档同步/蒸馏，不再含更强验收」为刻意取舍（source=user），非疏
全文：.sillyspec/changes/archive/2026-11-26-verify-stage-retire/requirements.md#FR-07
最近确认：3bfdbd8c

## FR-stages-036 消费面清理护栏清零
变更：2026-11-26-verify-stage-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 52 个 src 消费面迁移完成；When 收口验证执行 `grep -rn "verify-result\|verify-probes\|'verify'" src --include=*.js`；Then 命中仅剩白名单（归档区历史读取、历史注释），其余清零。
全文：.sillyspec/changes/archive/2026-11-26-verify-stage-retire/requirements.md#FR-08
最近确认：3bfdbd8c

## FR-stages-037 brainstorm.js 与 plan.js 两处审查经济学三律文案改为「取证动作 ≤10 次 + 批量取证指引」（sed 多段/grep 批量/多文件串联，单文件整读仅限主审文档与决策台账），两处口径一致
变更：2026-12-04-review-speed-transparency
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-04-review-speed-transparency/requirements.md#FR-01
最近确认：19a73e91ecc54962a5dd684fb2aabafe3c6a104a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-review-speed-transparency:flow:测试绑定FR-01
  tests: test/review-economics-wording.test.mjs「两阶段三律文案含取证动作与批量取证指引且旧计数口径移除」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-review-speed-transparency
  status: active

## FR-stages-038 Grill 步派发指引与输出格式节要求最终文本摘要三档平铺：阻断项/实现者追问/非阻断 gap 逐条列出，不再只展开阻断项
变更：2026-12-04-review-speed-transparency
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-04-review-speed-transparency/requirements.md#FR-02
最近确认：19a73e91ecc54962a5dd684fb2aabafe3c6a104a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-review-speed-transparency:flow:测试绑定FR-02
  tests: test/review-economics-wording.test.mjs「Grill 派发与输出格式段三档平铺命名齐全」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-review-speed-transparency
  status: active

## FR-stages-039 renderReviewJsonContract 契约新增 reviewScope 字段说明与完整示例；validateStageReviewSchema 对其可选校验（存在时 mode∈{full,incremental} 且 incremental 时 coveredItems 非空），schema 校验有测试覆盖（红先绿后）
变更：2026-12-04-review-speed-transparency
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-04-review-speed-transparency/requirements.md#FR-03
最近确认：19a73e91ecc54962a5dd684fb2aabafe3c6a104a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-review-speed-transparency:flow:测试绑定FR-03
  tests: test/stage-review.test.mjs「reviewScope 可选校验：incremental 缺 coveredItems 拒/合法增量过/无字段零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-review-speed-transparency
  status: active

## FR-stages-040 增量复审律文案要求 resume 前先 --refresh-hash、复审 pass 更新 reviewScope(mode=incremental+coveredItems)；validateStageReviewSchema 读到 incremental pass 时产出警示行（warnings）供收口输出面透出
变更：2026-12-04-review-speed-transparency
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-04-review-speed-transparency/requirements.md#FR-04
最近确认：19a73e91ecc54962a5dd684fb2aabafe3c6a104a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-review-speed-transparency:flow:测试绑定FR-04
  tests: test/review-economics-wording.test.mjs「两处增量复审律含 --refresh-hash 与 reviewScope 更新要求」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-review-speed-transparency
  status: active

## FR-stages-041 两处派发指引均含子代理 model 轻快档建议行
变更：2026-12-04-review-speed-transparency
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-04-review-speed-transparency/requirements.md#FR-05
最近确认：19a73e91ecc54962a5dd684fb2aabafe3c6a104a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-review-speed-transparency:flow:测试绑定FR-05
  tests: test/review-economics-wording.test.mjs「两处派发指引含 model 轻快档建议」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-review-speed-transparency
  status: active

## FR-stages-042 brainstorm.js S3 档位文案统一为「双视角并联 + 合并 + 二轮只复核分歧」，明确 A/B 视角定义、并行派发、review-A/B.json 中间件、合并规则、lens 标注
变更：2026-12-04-s3-dual-lens-review
状态：active
摘要：S3 派发段
全文：.sillyspec/changes/archive/2026-12-04-s3-dual-lens-review/requirements.md#FR-01
最近确认：e5adc87f1ab12deef576e8a316b78a6c49ebed02

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-s3-dual-lens-review:flow:测试绑定FR-01
  tests: test/review-economics-wording.test.mjs「S3 双视角并联文案：A/B 视角、中间件、合并、分歧复核在场且旧串行表述移除」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-s3-dual-lens-review
  status: active

## FR-stages-043 brainstorm.js 新增「B 视角对账清单」：数据模型完整性（表/列/约束/外键）、FR↔决策↔任务覆盖、计数与路径跨文档一致、文档自洽（冲突条款）
变更：2026-12-04-s3-dual-lens-review
状态：active
摘要：B 视角清单在场
全文：.sillyspec/changes/archive/2026-12-04-s3-dual-lens-review/requirements.md#FR-02
最近确认：e5adc87f1ab12deef576e8a316b78a6c49ebed02

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-s3-dual-lens-review:flow:测试绑定FR-02
  tests: test/review-economics-wording.test.mjs「B 视角对账清单四类检查点在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-s3-dual-lens-review
  status: active

## FR-stages-044 plan.js S3 文案同款双视角并联（A=计划可执行性，B=计划与四件套对账），并给出 B 视角对账点
变更：2026-12-04-s3-dual-lens-review
状态：active
摘要：plan S3 文案
全文：.sillyspec/changes/archive/2026-12-04-s3-dual-lens-review/requirements.md#FR-03
最近确认：e5adc87f1ab12deef576e8a316b78a6c49ebed02

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-s3-dual-lens-review:flow:测试绑定FR-03
  tests: test/review-economics-wording.test.mjs「plan S3 双视角文案与 B 视角对账点」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-s3-dual-lens-review
  status: active

## FR-stages-045 stage-review.js 契约 checklist 项新增可选 lens（A|B）说明与示例；validateStageReviewSchema 对 lens 可选校验（存在时 ∈{A,B}），缺省零回归；有红先绿测试
变更：2026-12-04-s3-dual-lens-review
状态：active
摘要：lens 可选校验
全文：.sillyspec/changes/archive/2026-12-04-s3-dual-lens-review/requirements.md#FR-04
最近确认：e5adc87f1ab12deef576e8a316b78a6c49ebed02

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-s3-dual-lens-review:flow:测试绑定FR-04
  tests: test/stage-review.test.mjs「checklist lens 可选校验：A/B/缺省过，越界拒，旧产物零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-s3-dual-lens-review
  status: active

## FR-stages-046 新增文案回归测试断言两阶段 S3 含「双视角」「A 视角」「B 视角」「review-A/review-B」「lens」，且旧串行表述不再出现
变更：2026-12-04-s3-dual-lens-review
状态：active
摘要：文案回归
全文：.sillyspec/changes/archive/2026-12-04-s3-dual-lens-review/requirements.md#FR-05
最近确认：e5adc87f1ab12deef576e8a316b78a6c49ebed02

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-s3-dual-lens-review:flow:测试绑定FR-05
  tests: test/review-economics-wording.test.mjs「两阶段 S3 关键词命中与旧串行表述零命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-s3-dual-lens-review
  status: active

## FR-stages-047 保留原解析接口并提供同源诊断
变更：2026-12-14-runtime-capability-facts
状态：active
摘要：兼容原调用；空配置和局部异常
依据决策：D-001@v1、D-002@v1、D-004@v1、D-005@v1、D-006@v1
场景正文：
- 场景：兼容原调用 — Given 原有标量、对象、工作树子键、引号、注释、不同换行和重复键样本；When 老调用方使用 parseRepoRegistry，新调用方请求诊断；Then 原 Map 类型、键值、顺序和重复键行为必须保持一致。诊断必须复用同一解析过程，禁止维护另一套配置解释规则。
- 场景：空配置和局部异常 — Given 文件为空、没有注册段、显式空表、无法解释的登记或有效与异常条目并存；When 读取诊断；Then 只有可确认的空结果才可报告未发现注册。可疑段头、重复键、缺路径、异常嵌套或不支持的值必须标记未知或局部异常，保留无歧义有效项，不将异常键报告为可用。
全文：.sillyspec/changes/archive/2026-12-14-runtime-capability-facts/requirements.md#FR-01
最近确认：5d6001ff4037744c47219754a51c146174bb7738

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-14-runtime-capability-facts:flow:测试绑定FR-01
  tests: test/parse-repo.test.mjs「同源解析诊断与原 Map/worktree 兼容、空配置及局部异常混合输入」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-14-runtime-capability-facts
  status: active

## FR-stages-048 区分能力、注册来源及运行条件
变更：2026-12-14-runtime-capability-facts
状态：active
摘要：尚无计划；配置来源分离；安全展示
依据决策：D-001@v1、D-002@v1、D-003@v1、D-004@v1、D-006@v1
场景正文：
- 场景：尚无计划 — Given 没有 plan.md 且存在关联仓登记；When 生成当次事实；Then 必须独立呈现工具支持、项目侧注册来源、观察时间及未知条件。只读区分目录可见、缺失、非目录和权限未知。禁止试写或将可见等同可执行、可写或已授权。
- 场景：配置来源分离 — Given 项目侧和平台规范侧配置不同、项目文件不可读、仅规范侧有注册或两侧均缺失；When 检查当前执行侧配置；Then 必须分别报告项目侧结果、未知、仅规范侧可见且执行侧未确认、未配置。禁止把规范侧路径当作已注册的执行目标，禁止据此宣称工具不支持跨仓。
- 场景：安全展示 — Given 键中有控制字符、原始错误含路径或登记数量过多；When 展示摘要并向 B 提供事实；Then 必须隐藏绝对路径、原始值、控制字符及底层错误，稳定摘要注明省略数量和来源。禁止截断 B 所需的有效事实。
全文：.sillyspec/changes/archive/2026-12-14-runtime-capability-facts/requirements.md#FR-02
最近确认：5d6001ff4037744c47219754a51c146174bb7738

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-14-runtime-capability-facts:flow:测试绑定FR-02
  tests: test/runtime-capability-facts.test.mjs「无计划事实 v1、双根来源分离、只读目录状态、脱敏防泄露与长列表摘要」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-14-runtime-capability-facts
  status: active

## FR-stages-049 首次、收编与恢复展示当次事实
变更：2026-12-14-runtime-capability-facts
状态：active
摘要：早期入口；跨调用恢复
依据决策：D-001@v1、D-003@v1、D-004@v1、D-006@v1
场景正文：
- 场景：早期入口 — Given 首次 brainstorm、合并渲染或 flow start 首次与收编；When 输出范围或选道建议；Then 必须在判断之前展示同口径事实。知识摘要不可用时仍保留事实或明确未知，禁止据此自动选道、拆分和批准。
- 场景：跨调用恢复 — Given 变更已有跨仓基线，随后配置变化、路径失效或读取失败；When 通过任一入口恢复并命中静态指引缓存；Then 必须重读当前事实，禁止沿用过期可用性、覆盖 cross_baselines、污染静态指纹或改变既有失败语义。
全文：.sillyspec/changes/archive/2026-12-14-runtime-capability-facts/requirements.md#FR-03
最近确认：5d6001ff4037744c47219754a51c146174bb7738

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-14-runtime-capability-facts:flow:测试绑定FR-03
  tests: test/capability-facts-entry.test.mjs「真实 CLI brainstorm（首访/恢复/缓存重入/burst）与 flow start（fresh/adopt/resume）注入及 cross_baselines 隔离」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-14-runtime-capability-facts
  status: active

## FR-stages-050 testcase-design 模板与 execute 注入改为最小充分验证引导：写测试前先查已有覆盖、允许零新增测试、优先扩展已有用例/参数化/共享 fixture、每个新增用例能说明独立防范的失败场景
变更：2026-12-19-test-guidance-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-guidance-slimming/requirements.md#FR-01
最近确认：d25497ed72a7b7045daf8d5322dea640e16ba3ed

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-test-guidance-slimming:flow:测试绑定FR-01
  tests: test/execute-testcase-design-include.test.mjs「新引导语义锚：先查已有覆盖/允许零新增/优先扩展用例与参数化/独立失败场景/共享测试证据在注入内容在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-test-guidance-slimming
  status: active

## FR-stages-051 删除 quick-audit 按源码文件数判测试厚度的 advisory，消除为满足工具而写测试的负激励
变更：2026-12-19-test-guidance-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-guidance-slimming/requirements.md#FR-02
最近确认：d25497ed72a7b7045daf8d5322dea640e16ba3ed

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-test-guidance-slimming:flow:测试绑定FR-02
  tests: test/quick-metrics-gate.test.mjs | test/quick-test-gate.test.mjs「buildTestSurfaceAdvisory 断言段移除后其余 gate 用例不回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-test-guidance-slimming
  status: active

## FR-stages-052 验证范围口径统一为变更只跑受影响面、全量归 CI 与门禁：清除 testcase-design 残留的退役 verify 探针与跑全量表述，与 execute.js、flow-review.js 一致
变更：2026-12-19-test-guidance-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-guidance-slimming/requirements.md#FR-03
最近确认：d25497ed72a7b7045daf8d5322dea640e16ba3ed

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-test-guidance-slimming:flow:测试绑定FR-03
  tests: test/execute-testcase-design-include.test.mjs「注入内容负断言：无『跑全量』『verify 探针』残留 + execute 中间验证句含『全量归 CI』口径锚」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-test-guidance-slimming
  status: active

## FR-stages-053 模板注入测试从措辞绑定改为关键语义锚：改引导文案不连带打红非关键断言
变更：2026-12-19-test-guidance-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-guidance-slimming/requirements.md#FR-04
最近确认：d25497ed72a7b7045daf8d5322dea640e16ba3ed

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-test-guidance-slimming:flow:测试绑定FR-04
  tests: test/execute-testcase-design-include.test.mjs「结构锚保留（三路径注入计数+无残留占位符）、旧六条逐条措辞锚不再绑定」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-test-guidance-slimming
  status: active

## FR-stages-054 docs/prompt 镜像与 skills 按同步规则再生成，相关测试全绿
变更：2026-12-19-test-guidance-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-guidance-slimming/requirements.md#FR-05
最近确认：d25497ed72a7b7045daf8d5322dea640e16ba3ed
