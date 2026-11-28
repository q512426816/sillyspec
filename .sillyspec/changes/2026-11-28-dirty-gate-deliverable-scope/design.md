---
author: flow-machine-draft
created_at: 2026-11-28T15:41:52.541Z
---
# 设计记录（Design Record）— 2026-11-28-dirty-gate-deliverable-scope

## 做法概述

本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。

三刀修复「平台用户被迫提交才能归档」：A `collectFreezeFiles` 增 `declaredPaths` 参数，dirty 缺口按 design 交付面收窄——面外（与本变更无关的本地工作）归 `dirtyOutsideFace` 降 advisory 放行，面内仍硬阻断；预检与权威门同调此函数（单一源防漂移）。B 两处阻断提示的三选一把 `--accept-dirty-gap`（无损出口）提为①。C `flow start` 横幅与断点①提示的「交付纪律」按仓形态条件化：worktree 自动并入无需提交 / 共享仓三选一 / `.sillyspec` 被 gitignore 的仓勾选证据走 `task-ticks.jsonl`/`review.json` 侧车、禁止 `git add` 被忽略路径。

**证据**：会话导出 `非智能产线检验_5c6d0de2`（2026-11-25）——交付纪律单一路径文案（`src/flow.js:1238-1240`/`:824`）是「必须提交」的直接来源；其仓 `.sillyspec` gitignore 下 `git add` 撞 `paths are ignored` 2 次，tasks.md 提交指引不可执行。

## 接口契约

动了哪些函数/端点/命令/文件格式？对外可见的签名或行为变化是什么（含「无」的说明）？

- `collectFreezeFiles({ cwd, specBase, change, committed, exclusive, declaredPaths? })` → `{ files, dirtyAdded, dirtyWarned, dirtyIgnored, dirtyOutsideFace }`。新参数可选、新返回字段缺省 `[]`——旧调用方零感知（0 端点 / 0 CLI 命令 / 0 文件格式变化）。
- `declaredPaths` 解析口径：`parseFileChangeListDetailed(<changeDir>/design.md)` 剥 `NEW:` + 排除 `.sillyspec/` 前缀 + 正斜杠归一。
- 行为变化（唯一可见）：共享主仓 `flow done` 在「dirty 全在交付面外」时由硬阻断变为 advisory 放行；三选一提示顺序变化；交付纪律文案条件化。

## 边界与并发（盲维四问——每问必答，答不了即设计缺口）

1. 乱序/迟到到达：输入或事件乱序时，本设计的假设还成立吗？
   → 成立。判定输入=收口时点的一次性快照（flow-state + git status + design 清单），无事件流、无时序假设。
2. 并发写：两个执行体同时操作同一数据/文件会发生什么？
   → 本变更只改读侧判定与文案，不新增写面；`collectFreezeFiles` 原为纯读，保持不变。共享仓并行会话的归属切分（`splitOwnVsForeignDiffFiles`）行为不动。
3. 切换/生命周期：会话、请求或变更中途切换/中断时状态是否安全？
   → 安全。判定无持久化状态（无新 flow-state 字段）；`--accept-dirty-gap` 既有持久化签收机制不动。断点重入时按当时快照重算，口径不变。
4. 作用域：跨工作区/跨仓/多实例时数据会不会串台？
   → 不会。`declaredPaths` 取自本变更自己的 `changeDir/design.md`；dirty 集来自 `cwd` 单仓 git status；无跨仓读取。

## 风险与死路

本方案最大的风险是什么？试过但放弃的方案及放弃理由？

- **最大风险**：design 清单漏写实际交付文件且该文件恰好 dirty → 误判面外放行、冻结件缺件。缓解：面外 advisory **逐文件点名**（收口日志可审计）；`--freeze-dirty` 可强制全量兜底。
- **放弃方案①「平台会话自动建 worktree」**：治本但改动跨仓（daemon 生命周期+平台会话编排），远超轻量变更边界；留作后续完整流程评估。
- **放弃方案②「dirty 门整体降为 advisory」**：会让「交付面内未提交」也放行——冻结件缺交付、审计失效，与门存在理由冲突。
- **放弃方案③「按提交归属四信号扩展」**：`splitOwnVsForeignDiffFiles` 已有切分，未改它是因为本次问题是「面内外」而非「谁的文件」；两轴正交，混改扩大风险面。

## 文件变更清单

| 操作 | 路径 | 说明 |
|---|---|---|
| 修改 | src/flow-parity.js | `collectFreezeFiles` 增 `declaredPaths` 参数 + `dirtyOutsideFace` 返回字段（面内收窄，缺省 fail-closed） |
| 修改 | src/flow-preflight.js | 解析 design 声明面传入 + 面外 advisory 披露 |
| 修改 | src/flow.js | 权威门传 declaredPaths + 面外 advisory 行；预检/权威两处三选一顺序改；交付纪律两处文案条件化 |
| 修改 | test/tick-loop-nudge.test.mjs | ③ 断言同步到条件化文案契约 |
| 新增 | NEW:test/dirty-gate-deliverable-scope.test.mjs | FR-01/02/03/04/05 五分支用例 |

## 非目标

1. 不改 `--freeze-dirty`/`--accept-dirty-gap` 现有语义与持久化签收机制。
2. 不改 exclusive 路径任何行为（FR-04 显式断言）。
3. 不自动判断 dirty 是否属并行会话（`splitOwnVsForeignDiffFiles` 归属切分不动）。
4. 不发版/推送（走 sillyspec push 协议）。
