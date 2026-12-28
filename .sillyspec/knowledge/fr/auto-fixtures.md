---
author: sillyspec-fr-index
created_at: 2026-12-28T13:54:58.932Z
---

# FR 索引 — auto-fixtures

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 伪域（auto- 前缀）：由文件路径段投票派生，无模块卡——为该域补模块卡后，新变更将自动落回真域

## FR-auto-fixtures-001 a1527344 存量样本复算与可独立重放夹具
变更：2026-12-28-mm-t0-tool-baseline-fixture
状态：active
摘要：FR 存量复算冻结；模块索引冻结；7 类合成样本
依据决策：D-001@v1、D-004@v1、D-005@v1、D-006@v1
场景正文：
- 场景：FR 存量复算冻结 — Given a1527344 快照的 `.sillyspec/knowledge/fr/*.md`；When 运行 `test/a0-baseline-fixture.test.mjs` 读取冻结快照；Then 断言 FR 条目 2403、唯一「变更名+本地编号」组合 2400、三组真实重号（`2026-09-25-fr-agent-writable` FR-01、`2
- 场景：模块索引冻结 — Given a1527344 快照的模块索引；When 运行重放测试；Then 断言 22 个模块索引 768 条、其中 114 条带历史 `ql-` 前缀（口径以 a1527344 实际结果为准并在报告登记差异）
- 场景：7 类合成样本 — Given `test/fixtures/a0-baseline/synthetic-cases.json`；When 运行重放测试；Then 7 类样本（无来源、同名变更、同标题不同内容、迁域、改名、撤销、重放）判定语义断言通过（跨域投影同决策不算撞号、同标题不同内容不算重号等）
全文：.sillyspec/changes/archive/2026-12-28-mm-t0-tool-baseline-fixture/requirements.md#FR-01
最近确认：639003b4c674a73a21603470e9acf9161c45488a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-mm-t0-tool-baseline-fixture:flow:测试绑定FR-01
  tests: test/a0-baseline-fixture.test.mjs「A0 冻结快照：FR 2403 / 组合 2400 / 三组重号」 | test/a0-baseline-fixture.test.mjs「A0 冻结快照：模块索引 768 条含 114 条 ql- 前缀」 | test/a0-baseline-fixture.test.mjs「A0 合成样本：7 类判定语义」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-mm-t0-tool-baseline-fixture
  status: active

## FR-auto-fixtures-002 三项 11 月旧变更逐项处置登记
变更：2026-12-28-mm-t0-tool-baseline-fixture
状态：active
摘要：只登记不处置
依据决策：D-001@v1、D-002@v1
场景正文：
- 场景：只登记不处置 — Given 三个 11 月旧变更目录存在；When 采集提交历史/代码证据并产出 A0 结论报告；Then 报告含逐项处置登记与证据，三个目录原样未动
全文：.sillyspec/changes/archive/2026-12-28-mm-t0-tool-baseline-fixture/requirements.md#FR-02
最近确认：639003b4c674a73a21603470e9acf9161c45488a

## FR-auto-fixtures-003 在途改动归属核实
变更：2026-12-28-mm-t0-tool-baseline-fixture
状态：active
摘要：只读核实归属
依据决策：D-001@v1、D-003@v1
场景正文：
- 场景：只读核实归属 — Given 工具仓历史含 b3439129 / f93b9470 / 8f751c7d；When 核对 git log/show 与工作区状态；Then 报告含三项归属核实登记与证据，工作区与历史未被改写
全文：.sillyspec/changes/archive/2026-12-28-mm-t0-tool-baseline-fixture/requirements.md#FR-03
最近确认：639003b4c674a73a21603470e9acf9161c45488a

## FR-auto-fixtures-004 T2 双进程交错与 T3 备份泄漏反例隔离复现登记
变更：2026-12-28-mm-t0-tool-baseline-fixture
状态：active
摘要：反例登记可复现
依据决策：D-001@v1
场景正文：
- 场景：反例登记可复现 — Given 父包复核报告中的 T2/T3 反例；When 整理隔离复现登记；Then 报告含每个反例的出处、复现步骤与预期结果
全文：.sillyspec/changes/archive/2026-12-28-mm-t0-tool-baseline-fixture/requirements.md#FR-04
最近确认：639003b4c674a73a21603470e9acf9161c45488a

## FR-auto-fixtures-005 输出 T2/T3 可开工的 A0 结论与路径
变更：2026-12-28-mm-t0-tool-baseline-fixture
状态：active
摘要：结论落 git 跟踪面
依据决策：D-001@v1、D-004@v1、D-006@v1
场景正文：
- 场景：结论落 git 跟踪面 — Given T2/T3 在各自 worktree 工作；When 读取 `docs/sillyspec/a0-tool-baseline-report.md`；Then 可获得 A0 结论与可开工路径清单，且变更目录产物不进 T2/T3 视野不构成依赖
全文：.sillyspec/changes/archive/2026-12-28-mm-t0-tool-baseline-fixture/requirements.md#FR-05
最近确认：639003b4c674a73a21603470e9acf9161c45488a
