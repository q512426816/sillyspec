---
author: sillyspec-fr-index
created_at: 2026-12-23T04:59:38.169Z
---

# FR 索引 — auto-backend

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 伪域（auto- 前缀）：由文件路径段投票派生，无模块卡——为该域补模块卡后，新变更将自动落回真域

## FR-auto-backend-001 跨仓承接与平台仓双账治理
变更：2026-12-21-micro-sillyhub-card
状态：active
摘要：默认场景
依据决策：D-001@v1、D-007@v1、D-008@v1
场景正文：
- 场景：默认场景 — Given C2 为父包 2026-12-21-micro-flow-protocol 的受管子包（C2，required）；When 执行跨仓承接（register-repo、绑定 childRepos、master start-child、任务卡）
全文：.sillyspec/changes/archive/2026-12-21-micro-sillyhub-card/requirements.md#FR-01
最近确认：24a74fa5

## FR-auto-backend-002 micro 文档形态原生识别与契约解析
变更：2026-12-21-micro-sillyhub-card
状态：active
摘要：默认场景；非 micro 变更零回归；坏数据降级
依据决策：D-002@v1、D-005@v1、D-009@v1
场景正文：
- 场景：默认场景 — Given 变更目录存在 `flow-state.yaml` 且 `mode: micro`（在途或归档）；When 平台解析/reparse 或请求变更详情；Then 平台 MUST 以 `mode === 'micro'` 为唯一判据识别 micro 变更，并 MUST 按契约 `micro-doc-shape` v1 结构
- 场景：非 micro 变更零回归 — Given 变更无 `flow-state.yaml` 或 `mode !== 'micro'`；When 平台解析/列表/详情；Then `ChangeRead.micro` MUST 为 null、`ChangeSummary.is_micro` MUST 为 false，既有路径行为 MUST
- 场景：坏数据降级 — Given `flow-state.yaml` 为坏 YAML、缺 `micro_anchor`/`verify_plan` 字段，或 `close-receipt.md`；When 平台解析或请求详情；Then 平台 MUST fail-soft 降级（缺项显示占位、`degraded=true`），MUST NOT 抛异常或返回 500，MUST NOT 阻断 rep
全文：.sillyspec/changes/archive/2026-12-21-micro-sillyhub-card/requirements.md#FR-02
最近确认：24a74fa5

## FR-auto-backend-003 极简变更单卡片展示
变更：2026-12-21-micro-sillyhub-card
状态：active
摘要：默认场景；列表 micro 标识
依据决策：D-003@v1、D-009@v1、D-010@v1、D-011@v1
场景正文：
- 场景：默认场景 — Given micro 变更详情返回 `ChangeRead.micro` 非空；When 用户在 SillyHub 打开变更详情页；Then 前端 MUST 在概览首屏展示单卡片，含需求 / 变更 / 验证 / 证据四段且各段可折叠展开；在途变更展示 `micro_anchor` + 当前状态，归档变
- 场景：列表 micro 标识 — Given 变更列表返回 `ChangeSummary.is_micro === true`；When 列表渲染变更行；Then 列表 MUST 展示 micro 形态标识，且 MUST NOT 改动既有列表骨架；`is_micro` 为 false 时 MUST NOT 显示该标识。
全文：.sillyspec/changes/archive/2026-12-21-micro-sillyhub-card/requirements.md#FR-03
最近确认：24a74fa5

## FR-auto-backend-004 验证证据、代码差异与降级一致性展示
变更：2026-12-21-micro-sillyhub-card
状态：active
摘要：默认场景
依据决策：D-004@v1、D-005@v1、D-006@v1、D-009@v1
场景正文：
- 场景：默认场景 — Given micro 变更存在 `verify_plan.items`/`meta`/`sufficiency` 或 `change-patch.json`/`chang；When 单卡片渲染「验证」「证据」「代码差异」段；Then 验证证据表 MUST 展示名称/来源/required/repo/cwd/命令/exit/耗时/输出指纹/日志路径，并展示 `sufficiency` 与 me
全文：.sillyspec/changes/archive/2026-12-21-micro-sillyhub-card/requirements.md#FR-04
最近确认：24a74fa5
