---
author: flow-machine-draft
created_at: 2026-11-28T15:41:52.541Z
---
# 提案书（Proposal）— 2026-11-28-dirty-gate-deliverable-scope

## 动机

任务原话转写：共享仓 dirty 门按交付面收窄放行

动机与背景：平台会话用户（无源码、只在平台操作）反馈「必须提交才能归档」。查证根因：daemon 不自动建 worktree，平台会话全程在项目主仓跑，flow 薄道收口 dirty 门（src/flow.js:2226）对归属本变更的未提交文件硬阻断 exit 1；三选一提示里 git commit 最直观，用户被迫提交。修复两刀：A 治本——dirty 缺口与 design 文件变更清单求交为空（本地无关改动）时降 advisory 放行；B 文案——--accept-dirty-gap 提为第一建议。

成功标准：
- 共享主仓：dirty 缺口全在 design 交付面外 → 不阻断，advisory 留痕后放行
- 共享主仓：dirty 缺口含 design 交付面内文件 → 仍硬阻断 exit 1（原语义不变）
- design.md 清单缺失或不可解析 → 维持原硬阻断（fail-closed 不降级）
- 独占树（worktree / --freeze-dirty）行为逐字不变
- 报错三选一顺序：--accept-dirty-gap 第一、--freeze-dirty 第二、提交第三
- 新增测试覆盖四分支，既有 dirty 门测试零回归

## 变更范围

按成功标准机械推导，共 6 条验收面：
1. 共享主仓：dirty 缺口全在 design 交付面外 → 不阻断，advisory 留痕后放行
2. 共享主仓：dirty 缺口含 design 交付面内文件 → 仍硬阻断 exit 1（原语义不变）
3. design.md 清单缺失或不可解析 → 维持原硬阻断（fail-closed 不降级）
4. 独占树（worktree / --freeze-dirty）行为逐字不变
5. 报错三选一顺序：--accept-dirty-gap 第一、--freeze-dirty 第二、提交第三
6. 新增测试覆盖四分支，既有 dirty 门测试零回归

## 成功标准（可验证）

1. 共享主仓：dirty 缺口全在 design 交付面外 → 不阻断，advisory 留痕后放行
2. 共享主仓：dirty 缺口含 design 交付面内文件 → 仍硬阻断 exit 1（原语义不变）
3. design.md 清单缺失或不可解析 → 维持原硬阻断（fail-closed 不降级）
4. 独占树（worktree / --freeze-dirty）行为逐字不变
5. 报错三选一顺序：--accept-dirty-gap 第一、--freeze-dirty 第二、提交第三
6. 新增测试覆盖四分支，既有 dirty 门测试零回归
