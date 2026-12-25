---
name: sillyspec:status
description: 状态查询：进度/变更清单/断点恢复入口
---
# 何时用

任何时刻查「我在哪、下一步做什么」——多变更并行时先看再动。

# 生命周期速查

```bash
export SILLYSPEC_SESSION_ID=<agent名+任务名>   # 每条命令都带（shell 状态不持久；多会话并行的所有权判定依赖它）
sillyspec progress show [--change <名>] [--all] [--json]
sillyspec status
# 有信号变更（冲突/滞留/疑似完成）保持详情渲染；--all 展开全部
# 在隔离 worktree 内跑时（守卫默认拒绝，需双 flag）：
#   sillyspec <cmd> --allow-worktree-cwd --spec-dir "<worktree>/.sillyspec"
```

# 防坑清单

- 多会话并行：变更各自 --change 隔离，永不 reset 他人变更。
- 下一步与阻断恢复：`sillyspec next --change <名> [--json]`（状态 + 下一步命令 + 依据）；阻断时 CLI 在 stderr 输出七段（当前阶段/当前任务/阻断原因/缺失条件/下一步/完成后/是否需要用户决策），`--json` 下看 stderr 尾行 `sillyspec_result` 或输出的 `next_actions` / `resume_command`——照抄执行，不自行编造。
- 黑盒使用（原则）：禁止读取 SillySpec 实现源码（node_modules/sillyspec/src 或工具仓 src/）查命令、门禁或恢复方式；依据只有 CLI 输出、`sillyspec help <命令>`、`sillyspec next --change <名>`；阻断按 `next_actions` / `resume_command` 执行；`--json` 下看 stderr 尾行 `sillyspec_result`。
- 中途停下不靠额外命令存进度——上次 --done 已落盘。

# 边界声明

本卡不含步骤内容——每步的具体指令由 `sillyspec run status` 按当前状态实时渲染（含门禁、审查档位、产物契约）。本卡只管启动与防坑。
<!-- sillyspec-card: v4.0.1 sha256=9d4273a0a83526b206aad015580700a2e166a5b423b5cc7bbe712b6717931b69 -->
