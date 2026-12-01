---
author: sillyspec-fr-index
---
# FR 索引 — unmapped（检索面-only 停车场）

> 【2026-10-03-fr-governance-telemetry 治理评估】本池残余 2 条（2026-11-02-knowledge-redomain-map 裁剪 208 条平台重复后；原 625 条为治理评估时点数）：88 个来源变更批的覆盖文件缺失或
> 推导不出真域（多为 2026-05~07 存量薄道产物，归档件无交付面记录）——显式降级「检索面-only」：
> 不进注入/查重/测试门比对面（既有行为不变），条目仅供 knowledge search 检索与人工翻阅。
> 机械可判域的 98 条已迁 daemon（ID 不换号）；后续归档流程与 redomain 通道持续收编新增存量。

## FR-unmapped-714 现有测试不回归
变更：workspace-spec-root-managed-p0
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/workspace-spec-root-managed-p0/requirements.md#FR-05
最近确认：98d3e56dd

## FR-unmapped-732 stages 模块卡含 2026-11-13-brainstorm-solution-constraint-gate 注记节，内容与 src/stages/brainstorm.js「提出 2-3 种方案」prompt 一致
变更：2026-11-13-stages-module-doc-brainstorm-gate
状态：active
摘要：模块卡与源码对表
全文：.sillyspec/changes/archive/2026-11-13-stages-module-doc-brainstorm-gate/requirements.md#FR-01
最近确认：b869cd1a99fdae3c802c28f36598d8ff12d7943f

## FR-unmapped-733 模块卡头部 updated_at 更新为 2026-11-13
变更：2026-11-13-stages-module-doc-brainstorm-gate
状态：active
摘要：时间戳
全文：.sillyspec/changes/archive/2026-11-13-stages-module-doc-brainstorm-gate/requirements.md#FR-02
最近确认：b869cd1a99fdae3c802c28f36598d8ff12d7943f

## FR-unmapped-734 文档改动随变更提交入库（显式 pathspec）
变更：2026-11-13-stages-module-doc-brainstorm-gate
状态：active
摘要：提交面核对
全文：.sillyspec/changes/archive/2026-11-13-stages-module-doc-brainstorm-gate/requirements.md#FR-03
最近确认：b869cd1a99fdae3c802c28f36598d8ff12d7943f

## FR-unmapped-735 stages 模块卡注记节含 2026-11-14-wait-ask-tool-and-selfcheck-output 增补行（自检结果入产物），与 src/stages/brainstorm.js 输出契约一致
变更：2026-11-14-module-cards-wait-ask-note
状态：active
摘要：注记与源码对表
全文：.sillyspec/changes/archive/2026-11-14-module-cards-wait-ask-note/requirements.md#FR-01
最近确认：cda8a621816bbfb38a813e6cc1e3a263eff497ff

## FR-unmapped-736 runtime 模块卡含「wait 提问方式指引注入（2026-11-14-wait-ask-tool-and-selfcheck-output）」节，与 src/run/prompt.js 注入行为一致
变更：2026-11-14-module-cards-wait-ask-note
状态：active
摘要：注记与注入行为对表
全文：.sillyspec/changes/archive/2026-11-14-module-cards-wait-ask-note/requirements.md#FR-02
最近确认：cda8a621816bbfb38a813e6cc1e3a263eff497ff

## FR-unmapped-737 两卡 frontmatter updated_at 更新为 2026-11-14
变更：2026-11-14-module-cards-wait-ask-note
状态：active
摘要：时间戳
全文：.sillyspec/changes/archive/2026-11-14-module-cards-wait-ask-note/requirements.md#FR-03
最近确认：cda8a621816bbfb38a813e6cc1e3a263eff497ff

## FR-unmapped-738 文档改动随变更提交入库（显式 pathspec）
变更：2026-11-14-module-cards-wait-ask-note
状态：active
摘要：提交面核对
全文：.sillyspec/changes/archive/2026-11-14-module-cards-wait-ask-note/requirements.md#FR-04
最近确认：cda8a621816bbfb38a813e6cc1e3a263eff497ff

## FR-agent-001 .agents/skills/deploy/SKILL.md 存在且含五步链+坑清单速查表，frontmatter name/description 合规
变更：2026-11-04-deploy-skill
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-deploy-skill/requirements.md#FR-01
最近确认：5dfc97d629982c4f0a9875c9be08e077959201e2

## FR-agent-002 不影响交付面（shipped-hygiene 扫描面不含 .agents）与既有测试
变更：2026-11-04-deploy-skill
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-deploy-skill/requirements.md#FR-02
最近确认：5dfc97d629982c4f0a9875c9be08e077959201e2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-deploy-skill:flow:测试绑定FR-02
  tests: test/prompt-golden.test.mjs「stage 提示词金档比对」 | test/shipped-hygiene.test.mjs「交付面无开发物料」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-deploy-skill
  status: active
