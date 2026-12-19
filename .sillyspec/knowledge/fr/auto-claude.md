---
author: sillyspec-fr-index
created_at: 2026-12-19T14:53:25.902Z
---

# FR 索引 — auto-claude

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 伪域（auto- 前缀）：由文件路径段投票派生，无模块卡——为该域补模块卡后，新变更将自动落回真域

## FR-auto-claude-013 冒烟失败后的复跑提示改为重新执行 --smoke（非 smoke 模式保持 --failed 提示不变）
变更：2026-12-19-smoke-rebind-fixes
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-smoke-rebind-fixes/requirements.md#FR-01
最近确认：273043636b00ea3878da3179a239dd1e438a88a5

## FR-auto-claude-014 FR-cli-entry-762 绑定经 tests 正式机制纠正：解绑错误路径行、绑定 deps-hub-direct-tests.test.mjs，绑定解析核验通过
变更：2026-12-19-smoke-rebind-fixes
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-smoke-rebind-fixes/requirements.md#FR-02
最近确认：273043636b00ea3878da3179a239dd1e438a88a5

## FR-auto-claude-015 复跑提示分支有测试覆盖或入口实测证据；既有 runner 族测试不回归
变更：2026-12-19-smoke-rebind-fixes
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-smoke-rebind-fixes/requirements.md#FR-03
最近确认：273043636b00ea3878da3179a239dd1e438a88a5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-smoke-rebind-fixes:flow:测试绑定FR-03
  tests: test/deps-hub-direct-tests.test.mjs「directTests 族 5 用例不回归」 | test/runner-modes.test.mjs「runner 族回归 18 用例」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-smoke-rebind-fixes
  status: active
