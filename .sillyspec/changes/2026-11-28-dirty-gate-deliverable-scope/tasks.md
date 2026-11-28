---
author: flow-machine-draft
created_at: 2026-11-28T15:41:52.541Z
---
# 任务注册表（Tasks）— 2026-11-28-dirty-gate-deliverable-scope

- [x] task-01: 共享主仓：dirty 缺口全在 design 交付面外 → 不阻断，advisory 留痕后放行
- [x] task-02: 共享主仓：dirty 缺口含 design 交付面内文件 → 仍硬阻断 exit 1（原语义不变）
- [x] task-03: design.md 清单缺失或不可解析 → 维持原硬阻断（fail-closed 不降级）
- [x] task-04: 独占树（worktree / --freeze-dirty）行为逐字不变
- [x] task-05: 报错三选一顺序：--accept-dirty-gap 第一、--freeze-dirty 第二、提交第三
- [x] task-06: 新增测试覆盖四分支，既有 dirty 门测试零回归
- [x] task-07: 交付纪律 prompt 条件化（flow.js:1238-1240 横幅 + :824 断点①提示三分支口径，gitignore 仓勾选证据走侧车）
- [x] task-08: 同步更新 test/tick-loop-nudge.test.mjs ③ 断言到条件化文案契约
