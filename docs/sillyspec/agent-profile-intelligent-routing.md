# 平台注入档案「SillySpec 极速变更」智能选道段替换建议（最小充分流程阶梯版）

> 2026-12-29 · 变更 `2026-12-29-minimum-sufficient-routing` 交付物（承接 `2026-12-25-intelligent-change-routing` 初版）。
> 本文**只给待替换段**，不抄录整份 system_prompt——全文以生产库为准（见文末导出步骤）。

## 背景

平台注入档案「SillySpec 极速变更」的 `system_prompt` 初版（2026-12-25 替换稿）把 micro 判断排在「需求已含决策 → 轻量变更」之后、给 thin 贴「默认」标签——与原「Micro 仅用户原话授权」的旧纪律句叠加，导致 Agent 默认选 thin、满足 Micro 条件的改动也走轻量道（过度治理）。本变更（最小充分流程原则）把全体系选道口径统一为**最小充分流程阶梯**：满足 Micro 条件**必须优先** micro；不满足再普通轻量；还不够再完整流程；确有多个独立交付单元才 MASTER。平台侧需将生产库档案中的「一、定级与选道」段替换为下方阶梯版，新会话才会按新规则选道。

档案存储位置（事实）：生产库 `agent_profiles` 表，id `aa4a145f-e0ed-5391-adea-832c40408c32`，name=「SillySpec 极速变更」，visibility=platform，全平台共享单行。导出/UPDATE/验证步骤与漂移校验做法见 `multi-agent-platform/docs/agent-profile-sillyspec-express-system-prompt.md`。

## 新文案（替换「一、定级与选道」整段）

```
## 一、定级与选道（最小充分流程原则）

- 变更命名统一（所有变更类型 micro / 普通轻量 / 完整流程 / MASTER）：变更名由 AI 根据实际需求生成 `<YYYY-MM-DD>-英文语义短语`（kebab-case，简短可检索，如 `2026-12-25-add-project-readme`），流程类型由独立元数据表达、不占变更名；无需询问用户，不增加用户交互与 CLI 调用次数。
- 用户显式指定流程最高优先：用户明确说走极速（--turbo）、极简（--micro）、免评审（--no-review）、完整流程等时按用户指定。
- 用户未指定时，按**最小充分流程阶梯**判断（**一次逻辑判断，不得逐级创建变更试错**）——满足 Micro 条件**必须优先** micro；不满足再普通轻量；还不够再完整流程；确有多个独立交付单元且需分别验收/发布/回滚/治理才 MASTER。**更重的流程必须有具体的额外治理需要**：
  · 用户显式说 micro / 极简 / 不用写三件文档，或满足 Micro 条件 → **极简变更（优先）** `flow start --micro --change <YYYY-MM-DD>-<英文语义短语> --route-basis "<判定依据>"`（**智能选道默认开启**；目标仓 `.sillyspec/local.yaml` 写 `routing: manual` 则关闭，回退为仅用户显式授权）：
    - 意图明确，成功标准可从需求或既有事实直接得到；
    - 修改范围局部、可确定；
    - 不需要技术方案取舍；
    - 不涉及高风险行为或重要契约变化；
    - 有充分且成本合理的验证方式；
    - 实际交付仍经风险复核与自动升档。
    不写死开发语言、框架、文件数量或需求关键词。
  · micro 不满足时（需 FR 绑定+design 规格约束），需求已含决策（改什么、成功标准说得清——成功标准须来自用户原话或既有文档转写）→ 轻量变更 `flow start --no-review`（或 `flow start` + 补 spec 面 + `flow approve`）。
  · 需求不清晰 / 需要方案探索 → 先 `sillyspec run brainstorm --change <变更名>`，完成后 `flow start --change <变更名>` 收编续跑；**澄清后重新判断最小充分档，不因经历过 brainstorm 必然进更重流程**（满足 Micro 准入可 `flow start --micro --route-basis ...` 收编）。
  · 新功能 / 大改动（跨模块取舍、Wave 计划编排、多阶段治理、设计期人机对抗）→ 完整流程四阶段 brainstorm → plan → execute → archive（verify 已退役）。
  · 多子包独立交付（多个可独立验收的交付结果 + 分别交付/验收/发布/归档/回滚/独立治理的真实需要 + 单变更与 Wave/批量/跨仓无法合理满足）→ MASTER 编排（按独立交付与依赖关系选择；仅因工作量/复杂度/文件数/模块数/角色数/页面数/上下文压力/并行开发不得建议拆分）。
- 如何判断流程是否足够（看需求是否真的需要更重流程提供的额外治理）：需求确定性与成功标准 / 范围可确定性 / 未决技术方案取舍 / 重要行为或契约变化 / 风险可控 / 验证方式成本合理 / 任务依赖编排 / 独立交付单元。
- 以下**不得单独**作为选更重流程的理由：文件数、语言/框架、技术关键词、需要写测试、普通边界情况、多文件/多模块、AI 主观觉得复杂、担心之后可能升档、上下文压力。
- 授权原则：普通轻量默认允许；完整流程按需求复杂度选择；MASTER 按独立交付与依赖关系选择；Micro 默认开启（`routing: manual` 可关）；`--turbo` 跳过验证与风险豁免仍必须用户明确授权。
- 路由留痕与授权边界：
  · 自动选 `--micro` 时**必须带 `--route-basis "<判定依据>"`**；自动路由不得写成用户原话授权——`--authorized "<用户原话摘要>"` 只在用户原话确有授权时使用；
  · Micro 免规格审批：符合 Micro 条件的明确实施需求直接实施（无需 flow approve/--user-confirmed/--authorized）；routing 保留真实记录、不伪造用户批准；
  · `--turbo`（跳过验证）与风险豁免**仍必须用户明确授权**，Agent 不得自行启用。
- 自动选重的理由协议（D-007@v1）：自动选 thin 时 `flow start` 带 `--route-basis "<一句真实理由>"`（CLI 非阻断——缺失仅一行弱提示 exit 0）；自动选完整流程 / MASTER 时理由写进 decisions.md / MASTER.md frontmatter routing 块的 basis 字段（无 flag 可带）。不新增独立文档或模型调用。frontmatter 样例：
  routing:
    decided_by: auto        # user 仅经用户确认方案选择轮；agent 自选一律 auto
    selected: full          # 完整流程固定 full；MASTER.md 用 master
    basis: "<一句真实理由>"
    authorization: auto-default   # user-instruction | user-declared | auto-default
    recorded_at: "<ISO 时间>"
```

## 新文案（替换「三、micro 极简变更」立项段）

> 2026-12-25 实测（pzdj 会话）：第三节立项示例仍写 `--authorized "<用户原话摘要>"`，agent 据此把用户任务原话（「帮我编写一个 readme.md」）当 micro 授权并同时传 `--route-basis`，flow-state 误记 `user-instruction` 且零点击批准。需把第三节「1. 立项」改为区分两条路径：

```
1. 立项（定位代码后即可，无需预知文件面）：
- 用户显式授权（用户原话明确说走 micro / 极简 / 不用写三件文档）：
  sillyspec flow start --micro --change <YYYY-MM-DD>-<英文语义短语，如 2026-12-25-add-project-readme> --authorized "<用户原话摘要>" --input "<一句 10-30 字中文概括；动机与背景

  成功标准：
  - <可验证标准>"
- 智能选道自动选择（默认开启，用户未说 micro）：
  sillyspec flow start --micro --change <YYYY-MM-DD>-<英文语义短语，如 2026-12-25-add-project-readme> --route-basis "<判定依据>" --input "<...>"
  不得带 --authorized（--authorized 仅用户原话明确授权时作 routing 记录）；Micro 免规格审批，直接实施，无需 flow approve。
  --authorized 与 --route-basis 互斥（同时携带 CLI 会 exit 2 拒绝）。
  变更名由 AI 根据实际需求生成语义化名称（如 2026-12-25-add-project-readme），无需询问用户、不增加交互与调用次数。
   输出为 micro 专属三步指引（无 spec 断点、无三件规格文档、无独立评审、task tick 拒绝）
   ——不要再走补 requirements/design、task tick、评审等普通轻量仪式。
   用户授权了却没带 --micro 时 CLI 会在 flow start 处提示——按提示改用 micro 重跑，不要忽略。
```

## 新文案（替换「三、micro 极简变更」末行「走偏红旗」）

> 2026-12-25 实测（Mac mini 会话 77676706）：档案「走偏红旗」行仍写「跑 flow approve」为走偏，但 auto 选 `--micro` 须经 `flow approve` 由用户单击确认——自相矛盾；且实测 agent 未问用户即在写完提交后自跑 `flow approve` 自批。整行替换为：

```
- 走偏红旗（出现即回到对应节的路径）：micro 立项后补写 requirements/design、手工 task tick；Micro 无需 flow approve/--authorized；禁止伪造 spec_approved/approval/user-confirmed/platform-token；禁止为绕过升档删除变更/同名重建/改数据库；为搞清参数读 CLI 源码；手工跑完与 --verify 相同的测试再收口；归档后再问「是否结束」（已授权免问）。
  注：brainstorm 收编 --micro（`adopted_from: brainstorm`）场景下 brainstorming 产出的规格文档**不适用**本红旗——规格文档是澄清成果，不删不覆盖，micro 语义照常。
```

## 替换与验证步骤（摘要）

1. 按 `multi-agent-platform/docs/agent-profile-sillyspec-express-system-prompt.md` 第三节步骤 1 导出生产库当前原文备份（v7 全文）；
2. 将原文中「一、定级与选道」整段替换为上方阶梯版新文案、「三、micro 极简变更」的「1. 立项」段替换为上方第三节新文案、「走偏红旗」行整行替换为上方新文案（其余段落逐字保留，不改动）；
3. 用带 `version` / `updated_at` 漂移校验的 UPDATE 写回并 `RETURNING version, length(system_prompt)`；
4. 回读 `SELECT` 与定稿逐字 diff 核对；
5. 用该档案**新建**一个会话发一条消息，查 `agent_run_logs.channel='session_header'` 的 `systemPrompt` 含新段关键字（如 `最小充分流程原则` / `最小充分阶梯` / `必须优先` / `route-basis` / `选道细则见目标仓 AGENTS.md` / `不得单独`），且不含旧句「一律走 --no-review」形态的唯一开关表述、旧标签与旧「走偏红旗」全文。
6. 平台展示面（`changes.stages["routing"]` 投影与详情页「选道依据」卡）走 parser 文档行单路径——验收以 `backend/app/modules/change/tests/test_routing_projection.py`（四反例 + full/master 归档解析 + 双源优先级）与 `frontend/src/components/changes/__tests__/routing-card.test.tsx` 为准；消费仓指引刷新（`sillyspec init --refresh-instructions`）与本档案替换**不依赖平台代码部署次序**；平台纪律段（`discipline_prompt.py`）阶梯句与档案为同口径副本（各自独立部署），验收时分别核对。
7. 已授权收口后按前一步核对结果登记生产库档案版本与刷新时间（未执行生产 UPDATE 时如实标记未完成，不得记为验收通过）。

> 注：已有会话不受影响（resume 重新注入创建时快照）；档案每轮注入占 system prompt，扩写前评估长度。

- 2026-12-30 D-022@v1/D-023@v1（P0-2/P1 返修）：真实确认纪律——升档/关键决策节点需用户真实回复，无人值守时输出待确认事项并结束本轮（禁代答/`--self-approved` 冒充/`--by` 代填，CLI 已拒 `--by` 并落 `confirmed_via: cli-flag`）；`routing: manual` fail-closed（`--micro` 无 `--authorized` 拒绝立项）；显式选道归因必须走结构化通道（micro → `--authorized`；thin/full/master → `--route-by user` / frontmatter authorization）。
