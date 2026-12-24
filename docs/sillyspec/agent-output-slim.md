# 全阶段输出精简与业务源码阅读顺序（C3，2026-12-24-agent-output-slim）

> 父包 MASTER `2026-12-24-agent-workflow-efficiency` C3 子包；承接 I4（7 形态按当前阶段精简输出）与 I5（业务源码阅读范围）。
> 唯一代码单源：`src/output-slim.js`（`STAGE_OUTPUT_RULES` / `stageOutputHint` / `readOrderHint`）。

## 一、7 形态输出精简（按当前阶段给该给的信息）

| 形态 | 精简规则 |
|---|---|
| micro | 只给本次极简的当前操作与验证结果，不展开规格文档四节 |
| v3（普通轻量） | 只给当前阶段/子步所需的 FR 绑定、design 风险槽与收口动作 |
| brainstorm | 只给澄清问题、方案对比与设计产物槽位；其余规则按需展开 |
| plan | 只给 Wave 编排、TaskCard 与依赖契约；不重述需求全文 |
| execute | 只给当前任务卡与验证命令；不重述设计全文与已读上下文 |
| archive | 只给完成度、模块影响与归档动作；不重述实现细节 |
| master | 只给子包状态、下一可启动子包与联合验收事实；不重述单子包内容 |

未知形态回落 `default`（只给当前阶段该给的信息，其他规则按需展开），不抛错。

## 二、业务源码阅读顺序（父包 I5）

**业务源码阅读顺序**：任务卡/用户需求 → 模块知识与已有事实 → 相关符号/接口/调用关系 → 目标代码片段 → 必要时扩大；**禁止无目的全仓扫读**（先列范围再读）。

## 三、落点

- `src/output-slim.js`：规则单源（测试 `test/output-slim.test.mjs` 断言）。
- `src/run/prompt.js` 铁律段（step 0 注入）：追加一行引用单源。
- `templates/agents-instruction.md`「输出精简与读码顺序」节（刷新后进 AGENTS.md）。
- 不改既有阶段输出渲染（零回归）。
