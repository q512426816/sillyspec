# 无决策价值问询判定与跨会话恢复（C5，2026-12-24-agent-ask-resume）

> 父包 MASTER `2026-12-24-agent-workflow-efficiency` C5 子包；承接 I7。
> 代码单源：`src/ask-resume.js`（`NO_QUESTION_CASES` / `needsUserQuestion` / `resumeHint`）。

## 一、4 类无需询问（直接续跑）

1. 已批准任务执行完成
2. 已授权归档后是否结束
3. 既定计划中的下一张任务卡
4. 已明确授权的下一阶段操作

## 二、需要询问的节点

需求不明确、方案取舍、设计审批、风险豁免。

## 三、恢复指引

跨会话恢复/续跑：`sillyspec next --change <名>`（无变更名回落 `sillyspec next`）。

## 四、边界

- 既有 wait / AskUserQuestion 判定逻辑零改动（本包只做判定单源 + 提示词/文档）。
