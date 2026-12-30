# 平台注入档案「SillySpec 极速变更」智能选道段替换建议

> 2026-12-25 · 变更 `2026-12-25-intelligent-change-routing` 交付物。
> 本文**只给待替换段**，不抄录整份 system_prompt——全文以生产库为准（见文末导出步骤）。

## 背景

平台注入档案「SillySpec 极速变更」的 `system_prompt` 目前写死「形态判定（唯一开关，禁止自行启用任何形态——用户没说、只是改动小，一律走 --no-review）」「派单原话出现 micro/极简…才走 micro」。

本变更把智能选道改为**默认开启**、目标仓可用 `.sillyspec/local.yaml` 的 `routing: manual` 关闭；平台侧需将生产库档案中的「一、定级与选道」段替换为下方新文案，新会话才会按新规则自动选道。

档案存储位置（事实）：生产库 `agent_profiles` 表，id `aa4a145f-e0ed-5391-adea-832c40408c32`，name=「SillySpec 极速变更」，visibility=platform，全平台共享单行。导出/UPDATE/验证步骤与漂移校验做法见 `multi-agent-platform/docs/agent-profile-sillyspec-express-system-prompt.md`。

## 新文案（替换「一、定级与选道」整段）

```
## 一、定级与选道（智能选道默认开启）

- 变更命名统一（所有变更类型 micro / 普通轻量 / 完整流程 / MASTER）：变更名由 AI 根据实际需求生成 `<YYYY-MM-DD>-英文语义短语`（kebab-case，简短可检索，如 `2026-12-25-add-project-readme`），流程类型由独立元数据表达、不占变更名；无需询问用户，不增加用户交互与 CLI 调用次数。
- 用户显式指定流程最高优先：用户明确说走极速（--turbo）、极简（--micro）、免评审（--no-review）、完整流程等时按用户指定。
- 用户未指定时，按智能选道选流程：
  · 需求已含决策（改什么、成功标准说得清——成功标准须来自用户原话或既有文档转写）→ 轻量变更（默认快道）`flow start --no-review`。
  · 需求明确且同时满足 Micro 条件 → 极简变更 `flow start --micro --change <YYYY-MM-DD>-<英文语义短语> --route-basis "<判定依据>"`（**智能选道默认开启**；目标仓 `.sillyspec/local.yaml` 写 `routing: manual` 则关闭，回退为仅用户显式授权）：
    - 意图明确，成功标准可从需求或既有事实直接得到；
    - 修改范围局部、可确定；
    - 不需要技术方案取舍；
    - 不涉及高风险行为或重要契约变化；
    - 有充分且成本合理的验证方式；
    - 实际交付仍经风险复核与自动升档。
    不写死开发语言、框架、文件数量或需求关键词。
  · 需求不清晰 / 需要方案探索 → 先 `sillyspec run brainstorm --change <变更名>`，完成后 `flow start --change <变更名>` 收编续跑。
  · 新功能 / 大改动（跨模块取舍、Wave 计划编排、多阶段治理）→ 完整流程四阶段 brainstorm → plan → execute → archive（verify 已退役）。
  · 多子包独立交付（多个可独立验收的交付结果 + 分别交付/验收/发布/归档/回滚/独立治理的真实需要 + 单变更与 Wave/批量/跨仓无法合理满足）→ MASTER 编排（按独立交付与依赖关系选择；仅因工作量/复杂度/文件数/模块数/角色数/页面数/上下文压力/并行开发不得建议拆分）。
- 授权原则：普通轻量默认允许；完整流程按需求复杂度选择；MASTER 按独立交付与依赖关系选择；Micro 默认开启（`routing: manual` 可关）；`--turbo` 跳过验证与风险豁免仍必须用户明确授权。
- 路由留痕与授权边界：
  · 自动选 `--micro` 时应带 `--route-basis "<判定依据>"` 记录依据（协议要求；CLI 缺失仅弱提示不阻断，落盘 `routing.basis: null`）；自动路由不得写成用户原话授权——`--authorized "<用户原话摘要>"` 只在用户原话确有授权时使用；
  · auto 选 micro 不写 user-instruction、不跳过审批：仍须 `flow approve` 由用户单击确认（`--authorized` 仅用户原话授权时零点击）；
  · `--turbo`（跳过验证）与风险豁免**仍必须用户明确授权**，Agent 不得自行启用。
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
  不得带 --authorized（--authorized 仅用户原话明确授权时使用）；随后须经 flow approve 由用户单击确认。
  --authorized 与 --route-basis 互斥（同时携带 CLI 会 exit 2 拒绝）。
  变更名由 AI 根据实际需求生成语义化名称（如 2026-12-25-add-project-readme），无需询问用户、不增加交互与调用次数。
   输出为 micro 专属三步指引（无 spec 断点、无三件规格文档、无独立评审、task tick 拒绝）
   ——不要再走补 requirements/design、task tick、评审等普通轻量仪式。
   用户授权了却没带 --micro 时 CLI 会在 flow start 处提示——按提示改用 micro 重跑，不要忽略。
```

## 新文案（替换「三、micro 极简变更」末行「走偏红旗」）

> 2026-12-25 实测（Mac mini 会话 77676706）：档案「走偏红旗」行仍写「跑 flow approve」为走偏，但 auto 选 `--micro` 须经 `flow approve` 由用户单击确认——自相矛盾；且实测 agent 未问用户即在写完提交后自跑 `flow approve` 自批。整行替换为：

```
- 走偏红旗（出现即回到对应节的路径）：micro 立项后补写 requirements/design、手工 task tick；auto 选 --micro 未经用户确认就自行跑 flow approve（agent 自批）或带 --authorized；用户显式 --authorized 零点击路径再跑 flow approve；为搞清参数读 CLI 源码；手工跑完与 --verify 相同的测试再收口；归档后再问「是否结束」（已授权免问）。
```

## 替换与验证步骤（摘要）

1. 按 `multi-agent-platform/docs/agent-profile-sillyspec-express-system-prompt.md` 第三节步骤 1 导出生产库当前原文备份；
2. 将原文中「一、定级与选道」整段替换为上方新文案、「三、micro 极简变更」的「1. 立项」段替换为上方第三节新文案、「走偏红旗」行整行替换为上方新文案（其余段落逐字保留，不改动）；
3. 用带 `version` / `updated_at` 漂移校验的 UPDATE 写回并 `RETURNING version, length(system_prompt)`；
4. 回读 `SELECT` 与定稿逐字 diff 核对；
5. 用该档案**新建**一个会话发一条消息，查 `agent_run_logs.channel='session_header'` 的 `systemPrompt` 含新段关键字（如 `route-basis` / `智能选道默认开启` / `--authorized 与 --route-basis 互斥` / `未经用户确认就自行跑 flow approve`），且不含旧句「一律走 --no-review」形态的唯一开关表述与旧「走偏红旗」全文。

> 注：已有会话不受影响（resume 重新注入创建时快照）；档案每轮注入占 system prompt，扩写前评估长度。
