---
author: qinyi
created_at: 2026-12-20T12:05:38+08:00
---

# run execute --done「批量完成」提示先于收尾 gate 打印——gate 回滚后步骤态不落盘、提示与进度面不一致

> 本档记录 execute 批量完成（`detectExecuteBatchFinish`）成功提示与最终落盘状态可能不一致的活跃坑。
> 首条：execute-batch-finish-prints-before-gates（2026-12-20 实证）。

## 坑 execute-batch-finish-prints-before-gates（实证 2026-12-20，变更 2026-12-18-shared-repo-change-ownership）

### 现象

`sillyspec run execute --change <名> --done "…"`（plan 全勾、task 5/5 已 tick）输出：

```text
🚀 execute 批量完成：plan 全勾 + 代码核验通过，一次性补完 5 个剩余 step → 进入阶段完成分支
…
🚫 Stage Review Gate — execute FAILED
   - 缺少 execute 阶段的 stage review.json — tier=independent 要求独立审查子代理产出
…
❌ execute 收口被 1 道纯文档门拦截
```

随后 `sillyspec progress show` 仍显示 `⬜ Wave 4 执行`、`⬜ 对照设计检查`、`⬜ 运行测试`、`⬜ 代码审查`、`⬜ 知识库审阅`、`⬜ 完成确认`——「一次性补完 5 个剩余 step」没有落盘，且输出里没有任何一行说明批量标记已被回滚。

### 机制

- `src/run/complete.js` `completeStep`：`detectExecuteBatchFinish` 把剩余 step 在**内存**里标 completed（打 `_batchAligned` 戳），紧接着就打印「🚀 execute 批量完成」；此后才跑阶段完成门（validators / verify 对账 / Stage Review Gate 等）。
- 任一门失败 → `src/run/gates.js` `rollbackCompletionAndReturn` → `rollbackStageCompletion`：带 `_batchAligned` 戳的步骤全部回滚 pending 并落盘。这是刻意的（坑 execute-batch-rollback-half-state：防「11 pending + 12-16 completed」半套状态），但回滚发生在成功提示**之后**，且不打任何「批量完成已回滚」提示。
- 结果：成功提示与落盘态矛盾；agent/用户只能靠 `progress show` 发现尾步并未完成，容易误判「execute 已过、可以归档」。

### 影响

- 进度面误读：按提示以为尾步已完成，直接去 `run archive` 会被归档门打回（或漏做代码审查 / 知识库审阅）。
- Agent 多跑一轮：需要再发 `--done` 才看到真正的阻断门（本例为 Stage Review 缺 review.json）。

### 修复方向（待工具侧立项）

1. 把「🚀 execute 批量完成」提示挪到所有完成门通过之后、落盘之前打印（提示即事实）。
2. 或在 `rollbackStageCompletion` 回滚了 ≥1 个 `_batchAligned` 步骤时打一行「↩️ 批量完成已随门失败回滚（N 步回到 pending），修复后重跑 --done」。
3. 门失败明细一次性全列的口径已覆盖 Stage Review 本身；缺的是回滚说明。

### 绕过（当前版本）

- 看到「🚀 批量完成」后以 `progress show` 为准；exit code ≠ 0 即尾步未落盘，按输出里的 ❌ 门修复后重跑同一条 `--done`（断点续）。
