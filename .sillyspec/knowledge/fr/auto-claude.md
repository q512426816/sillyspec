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

## FR-auto-claude-016 test/review-inline-dispatch.test.mjs ⑤ 夹具交付提交消息改为哨兵配对格式 `docs (${cn} task-01)`（变更名与 task-NN 同一括号段内以空格相邻），e2e 走到评审缺席分支
变更：2026-12-21-inline-e2e-fixture-task-token
状态：active
摘要：夹具提交被哨兵识别为 task-01 证据
全文：.sillyspec/changes/archive/2026-12-21-inline-e2e-fixture-task-token/requirements.md#FR-01
最近确认：5b18aae2acf12cc439cf576d03f0a8a8e605779c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-inline-e2e-fixture-task-token:flow:测试绑定FR-01
  tests: test/review-inline-dispatch.test.mjs「⑤ e2e 键未配置：评审缺席分支与改前一致（任务书+exit 1，无 inline 尝试）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-inline-e2e-fixture-task-token
  status: active

## FR-auto-claude-017 ⑤ 断言原样通过：flow done exit≠0 且输出含「评审任务书如下，任务书原样复制给子代理」与「独立评审任务书」、不含「平台单调用」与「🛰️」——断言文本零改动
变更：2026-12-21-inline-e2e-fixture-task-token
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-inline-e2e-fixture-task-token/requirements.md#FR-02
最近确认：5b18aae2acf12cc439cf576d03f0a8a8e605779c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-inline-e2e-fixture-task-token:flow:测试绑定FR-02
  tests: test/review-inline-dispatch.test.mjs「⑤ e2e 键未配置：评审缺席分支与改前一致（任务书+exit 1，无 inline 尝试）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-inline-e2e-fixture-task-token
  status: active

## FR-auto-claude-018 `node --test test/review-inline-dispatch.test.mjs` 7/7 全绿
变更：2026-12-21-inline-e2e-fixture-task-token
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-inline-e2e-fixture-task-token/requirements.md#FR-03
最近确认：5b18aae2acf12cc439cf576d03f0a8a8e605779c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-inline-e2e-fixture-task-token:flow:测试绑定FR-03
  tests: test/review-inline-dispatch.test.mjs「全文件 7/7」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-inline-e2e-fixture-task-token
  status: active

## FR-auto-claude-019 local.yaml known_failures 移除 ⑤ 两条豁免条目（2026-12-20-shadow-review-origin-anchor 锚定式 + 2026-12-20-master-content-reuse-and-binding-evidence 裸子串式）及其归因注释
变更：2026-12-21-inline-e2e-fixture-task-token
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-inline-e2e-fixture-task-token/requirements.md#FR-04
最近确认：5b18aae2acf12cc439cf576d03f0a8a8e605779c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-inline-e2e-fixture-task-token:flow:测试绑定FR-04
  tests: test/review-inline-dispatch.test.mjs「⑤ e2e 键未配置：评审缺席分支与改前一致（任务书+exit 1，无 inline 尝试）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-inline-e2e-fixture-task-token
  status: active

## FR-auto-claude-020 test/review-dispatch-origin-session.test.mjs、test/shadow-dispatch-form.test.mjs、test/review-dispatch.test.mjs 跑后不回归
变更：2026-12-21-inline-e2e-fixture-task-token
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-inline-e2e-fixture-task-token/requirements.md#FR-05
最近确认：5b18aae2acf12cc439cf576d03f0a8a8e605779c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-inline-e2e-fixture-task-token:flow:测试绑定FR-05
  tests: test/review-dispatch-origin-session.test.mjs「全文件回归」 | test/review-dispatch.test.mjs「全文件回归」 | test/shadow-dispatch-form.test.mjs「全文件回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-inline-e2e-fixture-task-token
  status: active
