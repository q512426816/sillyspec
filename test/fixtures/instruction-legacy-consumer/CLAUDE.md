<!-- SillySpec v3.26.9 — 由 sillyspec init 生成，可自由编辑；重跑 init 同版本不更新 -->
# Claude Code 指引

## 项目说明
本项目使用 **SillySpec** 管理变更，采用文档驱动开发。SillySpec 是给 Agent 调用的 CLI 流程控制器，不是给人类直接使用的产品，也不是处理业务逻辑的工具——你（Agent）通过 CLI 告诉它"我在哪"，它告诉你"下一步做什么"；你执行步骤，它校验产出、推进状态，人类只在关键决策点介入审批。要考虑多 agent 同时操作代码，代码随时可能变化。所有变更以稳定、可用、可维护为目标，按生产级标准处理。

## 核心规则
1. **禁止绕过本文件规则和 SillySpec 流程**。所有变更走 sillyspec 流程，不裸改裸提交。
2. **改代码前必须先说明依据**——依据的文档路径（design.md / 模块文档 / file-lifecycle.md）或现有代码依据，无依据不改。
3. **新功能 / 大改动走完整流程**：`brainstorm → plan → execute → archive`（四阶段，verify 已于 sillyspec 3.34.11 退役注销）。
4. **小修复 / 小调整走轻量变更（thin flow）**：`sillyspec flow start --change <名> --input "<多行需求>"` → 干活（改代码写测试）→ `sillyspec flow done --change <名>`。（quick 通道已退役 v3.30.0，新工作一律走 flow。）
5. **执行顺序**：文档 → 读代码 → 写测试 → 写实现 → 跑测试 → 验收 → 更新文档。
6. **判规模选档**：≤3 文件、范围明确走轻量变更 `flow`；多阶段 / 架构级走完整流程。
7. **代码先行不补流程（倒推 B 模式）**：代码若已先写好，**不回头补 brainstorm/plan 装样子**——直接 `sillyspec flow start` 立项登记已落盘改动，`sillyspec flow done` 一步收口，把改动如实登记进进度库。
8. **实证核验再 `flow done`**：`sillyspec flow done` 前，触及 `src`/`test` 的改动先跑相关测试 + lint；纯 doc/配置改动可跳过（lint 不扫 docs/，空转无信息），以落盘文件与测试结果为准，不信口头"已完成"。
9. **中途停下不靠额外命令存进度**——进度已由上一次 `--done` 自动落盘；恢复时用 `sillyspec progress show` 查看进度，再用 `sillyspec run <stage>` 续跑，不直接 commit 半成品。
10. **实现完成后对照文档验收**（design.md / 模块文档），并检查是否影响已有测试。
11. **非测试逻辑本身有误时，禁止改测试来"通过"**——修逻辑，不修测试。
12. **hook 拦截提交时禁止跳过**（`.husky/pre-push` / backend pre-commit），修复问题后再提交。**提交后必须核实落库**：`git commit` 后跑 `git log --oneline -1` 确认 HEAD 已移动——并行会话同仓（工作树有他人未暂存改动）时 pre-commit stash/restore 竞态会导致提交**静默不落**（输出仅 `[INFO] Restored changes from ...`，无 `[分支 hash]` 提交结果行，上游已知设计限制 pre-commit#2803/#2235）；发现未落则原命令重试（实测二次即成），禁止 `--no-verify` 绕过。
13. **代码必须兼容 Windows / Linux / macOS**（路径 / 换行 / 并发都要顾）。
14. **任务记录隔离**：永不重置 / reset / 清零已存在的 change；多个活跃 change 各自 `--change <名>` 隔离不重叠。（历史 QUICKLOG 文件与 ql-ID 条目仅作档案回读，不再追加。）
16. **代码可能随时在修改**（多 agent 并行），Edit 前重跑 + 查最新态；破坏性 git op 前先备份。
17. **不奉承用户**，禁止"你说得对"类话术，直接给结论、依据、方案。
18. **并行会话提交一律显式 pathspec**：共享主仓多个会话共用一个索引，`git commit` 不带路径会卷走他人已 `git add` 的文件（2026-11-25 实证：一次误卷 37 个文件）；`git add` 与带 pathspec 的 `git commit` 必须拆成两条命令（同链会被判「pathspec 与当前改动无交集」）。提交后必用 `git show --stat` 核对文件面，发现误卷立即软回退重提。
