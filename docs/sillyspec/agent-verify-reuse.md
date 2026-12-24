# 验证证据复用与重复执行治理（C4，2026-12-24-agent-verify-reuse）

> 父包 MASTER `2026-12-24-agent-workflow-efficiency` C4 子包；承接 I6。
> 代码单源：`src/verify-reuse.js`（`REUSE_CONDITIONS` / `canReuseEvidence` / `describeReuseRule`）。

## 五条件（全部成立才可复用）

1. 相同代码内容
2. 相同验证命令及运行环境
3. 相同验证输入与覆盖范围
4. 已有可信成功证据
5. 未发生影响结果的依赖变化

## 规则

- 验证证据复用：上述五条件全部成立时才复用已有成功证据。
- 发生漂移只重跑受影响项（不得借复用跳过受影响面）。
- 独立全量门（pre-push / CI）始终保留，复用不豁免。
- 既有 `src/verify-postcheck.js` 实测/缓存逻辑零改动（本子包只做规则单源 + 提示词/文档）。
