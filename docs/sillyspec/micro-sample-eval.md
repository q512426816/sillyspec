---
author: qinyi
created_at: 2026-12-23 09:10:00
---

# Micro 极简变更·真实样本评估（评估方案 + 首轮条件性报告）

> 父包：`.sillyspec/changes/2026-12-21-micro-flow-protocol`（MASTER r2；子包 C3，验收引用 I9）。本文档为 SillySpec C3 评估产物：评估口径与数据源映射、报告模板、默认选道门槛与复评触发条件，以及 2026-12-23 首轮条件性报告（真实样本 n=0）。

## 1. 目的与状态

评估对象：micro 极简变更协议（父包第一期，C1 交付 `2026-12-21-micro-spec-core`；`flow start --micro` → `flow done` 两调用协议，复用 flow 收口管道，不产三件规格文档）。

评估目标（父包 I9）：以真实项目样本评估四类指标——误判率 / 额外流程耗时 / Token 消耗——并回收父包风险 R-10 的 FR 漂移率，产出评估报告与默认选道决策记录；**结论条件性，不要求代码改动**。

本轮状态（2026-12-23）：micro 尚未合入 `main`、未随 npm 发版（`package.json:3` 版本 4.0.1，2026-12-10 发布），**真实 micro 样本为 0**。因此本轮交付评估方案 + 首轮条件性报告（样本不足 → 维持默认选道现状），并写入复评触发条件（§7）。

## 2. 样本纳入与排除标准

样本单元 = 一个已收口的变更（变更目录 `.sillyspec/changes/<名>/`；归档件位于 `.sillyspec/changes/archive/*/`）。

**纳入**（全部满足）：

1. `flow-state.yaml` 在场，且 `mode: micro`，或 `escalated_from_micro` 非空（micro 自动升档为 v3 的样本，单列升档组）；
2. 变更已收口：micro 收口有 `close-receipt.md` 五节；升档样本走完 v3 收口；
3. 真实项目变更——排除测试夹具 / E2E 合成样本。

**排除**：

- 测试夹具、E2E / repro 合成变更（`test/` 下的 fixture）；
- 未收口、缺 `flow-state.yaml`、`close-receipt.md` 不全的样本；
- `patch unavailable` 样本不计入误升档率分母（单列升档原因统计）。

## 3. 指标定义

### 3.1 误判率（双向）

- **误升档率** = 升档样本中事后复核判定「实际不构成高风险、本可 micro 收口」的占比。
  - 升档样本识别：`flow-state.yaml` 的 `escalated_from_micro` 非空（`src/flow-micro.js:277` `escalated_from_micro`）。
  - 触发原因还原：升档时 `risk_recheck` 只写 `{ status: 'escalated', mode: 'micro', at }`（`src/flow-micro.js:280` `risk_recheck`），不写 reasons；因此按冻结 patch（`change.patch`）+ 冻结文件清单（`change-patch.json` 的 `files`）+ `flow-state.yaml` 的 `micro_anchor.scope` 重放 `evaluateMicroEscalation`（`src/flow-micro.js:178` `evaluateMicroEscalation`）还原触发信号（六类：content_signal / path_signal / touches_test_files / out_of_scope / patch_unavailable / frozen_face_unresolvable）；复核依据 = 冻结 diff + 该样本 v3 评审结论（`review.json`）+ 人工复核记录。
  - 分类统计：按触发信号类别分别报「命中数 → 复核后确认 / 误判」。
- **漏升档率** = 未升档的 micro 收口样本中，事后抽检发现「命中风险信号却未被拦下」的占比。
  - 方法：对未升档样本以相同输入重放 `evaluateMicroEscalation` + 人工抽检冻结 patch 与 close-receipt 证据；重放命中但实际已 micro 收口 → 记漏升档候选，人工复核确认。
- 两类均报**分子 / 分母 / 样本清单 / 触发明细**；分母为 0 → 记「无法计算」，不报 0%。

### 3.2 额外流程耗时

- 口径：`flow start` → `flow done` 的 CLI 子步耗时之和——取 `flow-state.yaml` 的 `substep_timings`（`src/flow.js:2488` `_substepTimings`；`mark()` 写于 `src/flow.js:2493` `substep_timings`）；`close-receipt.md` 的「子步计时」为同源展示（`src/flow-parity.js:374` `substepTimings`）。排除开发 / 构建 / 外部等待（父包设计目标「≤10 秒为实测目标非门槛」同口径）。
- 统计：各子步耗时 + 总计的 p50 / p90。
- 交叉复核：`timeline.md` / `task-ticks.jsonl` / `watcher-events-<名>.jsonl` 时间戳给出端到端墙钟（含开发 / 等待）——两套数分开报，不混用。
- 缺失：缺 `substep_timings` 的样本标注缺失并排除出分位统计；与 v3 基线对照仅报口径一致的可比项。

### 3.3 Token 消耗

- 口径：单变更 agent token 总消耗 = input + output tokens，从 agent 会话日志 transcript 的 usage 字段逐会话汇总（各 harness 的 transcript 格式见 `src/agent-session-log.js`；CLI 会话登记面 token 不落盘：`src/agent-session-log.js:507` `detectCursorAgentTranscripts`）。
- 覆盖：报**可观测覆盖率** = 有效样本 / 全部样本；取不到真实 usage 的样本记 `unknown` 并排除出均值 / 分位——**绝不估算、绝不伪造**（沿用平台 FR-03 口径）。
- 基线对照：同类型 v3 轻量变更样本同法同口径取数。

### 3.4 FR 漂移率（回收父包 R-10）

- micro 不产 FR（父包 D-008）：micro 改动既有行为时，既有 FR / 模块文档可能未同步。
- 口径：对 micro 收口样本按冻结 diff 触及的既有行为面抽样，判定是否命中既有 FR / 模块文档描述的行为——命中且未同步记一次「FR 漂移」。
- 计算：FR 漂移率 = 漂移样本数 / 抽检样本数；报告附抽检清单与判定记录；无抽检记「未评估」，抽检不足门槛只报清单不下结论。

## 4. 数据源与字段映射表

| 指标 | 数据源（仓根相对） | 字段 / 证据 | 缺失时处理 |
|---|---|---|---|
| 样本识别 | `.sillyspec/changes/<名>/flow-state.yaml` | `mode`、`escalated_from_micro`、`approval`、`spec_baseline`、`auto_ticked`、`micro_anchor` | 缺 flow-state → 排除样本 |
| 误判率 | `flow-state.yaml` + `change.patch` / `change-patch.json` + `review.json` | `escalated_from_micro`；重放 `evaluateMicroEscalation` 的 `reasons` / `checkedSignals`；冻结 `files`；`micro_anchor.scope`；v3 评审结论 | 缺冻结 patch / files / scope 任一项 → 记「无法还原」并排除该样本 |
| 额外流程耗时 | `flow-state.yaml` + `close-receipt.md` | `substep_timings`；close-receipt「子步计时」表；`verify_plan` 证据表每项 `durationMs` | 缺 substep_timings → 标注缺失并排除分位 |
| 时间线交叉复核 | `timeline.md` / `task-ticks.jsonl` / `watcher-events-<名>.jsonl` | 事件 `ts` | 缺失 → 只报子步耗时 |
| 验证证据 | `close-receipt.md` / `flow-state.yaml` | `verify_plan`（`items` / `meta` / `sufficiency`）、`gate_summary` | 缺失 → 标注证据不完整 |
| Token | agent 会话日志 transcript | harness usage 字段（input / output tokens） | 取不到 → `unknown`，不进统计，报覆盖率 |
| FR 漂移 | `change.patch` + `knowledge/fr/*.md` + 模块文档 | 冻结 diff 触及的行为面、既有 FR 描述 | 无抽检 → 记「未评估」 |

> 落盘字段依据（实机代码核对）：`substep_timings` 写于 `src/flow.js:2488` `_substepTimings`；未升档复核写 `risk_recheck`（`src/flow.js:4193` `checkedSignals`）；升档写 `escalated_from_micro`（`src/flow-micro.js:277` `escalated_from_micro`）；自动翻格豁免判据见 `src/flow-state.js:203` `isMicroAutoTicked`。

## 5. 报告模板

每轮评估报告按下列 7 节输出：

1. **样本盘点**——检索范围与样本数（micro 收口袋 / 升档组）、纳入与排除计数、数据可观测覆盖率。
2. **误判率**——误升档率：分子 / 分母 / 按信号分类明细表；漏升档率：分子 / 分母 / 抽检清单。
3. **额外流程耗时**——各子步 p50 / p90 / 总耗时；与 v3 基线同口径对照；缺失样本说明。
4. **Token 消耗**——可观测样本均值 / 分位、覆盖率、与 v3 基线对照；`unknown` 样本数。
5. **FR 漂移率**——抽检清单、漂移判定、分子 / 分母。
6. **条件性结论与选道决策**——按 §6 门槛逐条判定（满足 / 未满足 / 无法判定）；结论只写「维持现状」或「建议切换」两种之一；未达门槛必须写维持现状。
7. **局限**——数据缺口、门槛校准建议、复评触发时间。

## 6. 默认选道门槛（初始拟定，复评可校准）

| # | 门槛 | 判定 |
|---|---|---|
| G1 | 样本量 ≥ 20 个已收口真实 micro 变更，其中升档样本 ≥ 5 | 否则误判率只报计数、不判 |
| G2 | 误升档率 ≤ 20% 且 漏升档率 = 0 | 二值判定 |
| G3 | 额外流程耗时 p50 ≤ 10s（实测目标非门槛，仅记录） | 记录项，不作阻断 |
| G4 | Token 消耗较 v3 基线降幅 ≥ 30%（可观测样本口径） | 二值判定 |
| G5 | FR 漂移率 ≤ 10% | 二值判定 |
| G6 | 无 P0 事故（高风险改动被误放行） | 二值判定 |

- 全部满足（G1、G2、G4、G5、G6 通过）→ 建议**将 micro 设为轻量变更默认档**（用户裁决；另立变更改 `AGENTS.md` / `CLAUDE.md` / `.claude/skills/` 选道表）。
- 任一未满足或样本不足 → **维持现状**（micro 仅用户显式授权，`--micro` 纪律不变）；本评估不改选道文档。

## 7. 复评触发条件

micro 随 npm 发版上线后，满足任一条件即触发复评（另立评估变更执行，按本方案出报告）：

- 满足 G1 样本量门槛（≥ 20 已收口 + 升档样本 ≥ 5）；或
- 距 micro 首次发版满 4 周（以先到者为准）。

## 8. 首轮条件性报告（2026-12-23，n=0）

- **样本盘点**：截至 2026-12-23，已检查的可用工作区仓库变更目录中未发现 `mode: micro` 的真实变更；micro 未合 `main`、未随 npm 发版（`package.json:3` 版本 4.0.1，2026-12-10 发布）→ 纳入样本 **n = 0**（micro 收口袋 0 / 升档组 0）。
- **误判率**：分母为 0 → 无法计算。
- **额外流程耗时**：无样本 → 未评估。
- **Token 消耗**：无样本 → 未评估（可观测覆盖率 0/0）。
- **FR 漂移率**：无抽检 → 未评估。
- **默认选道决策（条件式）**：n=0 未达 G1 → **维持现状**——micro 仍为显式授权档（`--micro` 须用户原话授权或单击确认）；不切换默认选道；复评触发条件见 §7。
- **本轮不是最终选道结论**；最终结论待样本积累后按 §7 复评产出。

## 9. 局限与后续

- Token 数据源依赖各 harness transcript 的 usage 字段，可观测覆盖率可能低于 100%（缺样本记 `unknown`）。
- 默认选道门槛（§6）为初始估计，复评时可按真实分布校准（并随决策记录版本化）。
- 样本盘点不写死任何具体项目名或仓表——样本由使用方按 §2 纳入标准提供，工具对无限制项目适用。
- 复评时按 §5 报告模板另立评估变更；本方案文档保持稳定，复评报告可另立文件或追加节。
