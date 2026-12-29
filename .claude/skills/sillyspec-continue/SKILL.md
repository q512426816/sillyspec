---
name: sillyspec:continue
description: 自动判断并执行下一步
---

## 流程

**先跑 `sillyspec next`**——CLI 已内置全套探测（HANDOFF / 活跃变更逐个产物推断 / task 勾选进度 / scan 文档 / 绿地棕地判定），直接输出「状态 + 下一步命令 + 依据」。

1. 把探测结果转述给用户（状态 / 下一步 / 依据三行）。
2. 按输出的建议命令直接执行对应 skill（如 `sillyspec run brainstorm` / `plan` / `execute` / `archive`——verify 已退役）。
3. 仅当 CLI 异常或输出与实际明显不符时，才手工核对 `.sillyspec/` 下的产物文件后重新判断。

勿自行 ls/cat 重算探测表——那就是 `next` 命令本体。

## 用户指令
$ARGUMENTS

## 黑盒使用（原则）

禁止读取 SillySpec 实现源码（node_modules/sillyspec/src 或工具仓 src/）查命令、门禁或恢复方式；依据只有 CLI 输出、`sillyspec help <命令>`、`sillyspec next --change <名>`；阻断按 `next_actions` / `resume_command` 执行；`--json` 下看 stderr 尾行 `sillyspec_result`。
<!-- sillyspec-skill: v4.0.1 sha256=8287f3a62c986806a37fd1aaf1b31112099ea005b6edf84c7e2b84aba3ac1968 files=1 -->
