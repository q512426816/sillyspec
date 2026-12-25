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

## 三、真实问询路径按授权态执行（2026-12-25 返修，`2026-12-25-agent-efficiency-review-fix` FR-05，D-007@v2，复潮 C5 D-002@v1）

- **授权谓词单源**：`archiveEndAuthorized(st)` = `st.autopilot === true`（用户显式「直接跑完/不用问我」）∨ `approval.channel === 'user-instruction'`（`--authorized` 原话授权）。`approval.channel` 封闭集 user-instruction / confirm——confirm 是 spec 批准通道，不算归档授权。`needsUserQuestion('authorized-archive-end', { authorized })` 成为该谓词的调用点（单参语义不变：4 类无需询问）。
- **三处真实渲染点**（均在 `src/flow.js`，micro/v3 同口径）：
  1. `renderArchiveBreakpointLine`（flow done 尾部归档断点行）：授权 → 「已按用户授权直接归档…无需结束问询」（micro 句逐字不变，v3 新增同义句）；未授权 → 既有「📦 归档断点：…用 AskUserQuestion…」逐字不变。
  2. 执行相块 ③ 行（flow approve 输出 / 首次 flow done 入口）：授权 → 「归档后无需结束问询」；未授权 → AskUserQuestion 呈现结果与选项。首进横幅在 autopilot 声明态把三断点头改写为「①②③人审全免」。
  3. `flow status` 归档相位：授权 → 追加「📦 已授权（autopilot / user-instruction）：归档后无需结束问询」；`requires_user=needsApproval` 是 spec 相批准信号，不动。
- **保留的用户决策点**：断点① spec 批准（非 autopilot 恒在）、brainstorm 需求澄清、验收门三选一（self/agent/skip）、`--accept-risk-gap` 风险豁免、`design-approval` / `risk-waiver` / `requirement-ambiguous` 类 `needsUserQuestion` 恒 true（授权态不豁免）。
- **回归**：`test/ask-resume.test.mjs`（谓词 / 第二参）、`test/stage-output-slim-render.test.mjs`（真实路径三处 + 未授权三处文案在场）。
