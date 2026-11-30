---
author: t
created_at: 2026-11-30 15:49:09
source_commit: bb241cb2
updated_at: 2026-11-30T07:49:09.963Z
generator: sillyspec-scan
---

# 项目（Project）

> 2026-11-30 全量重扫（--force-rescan）。依据当前 `package.json`、`src/` 结构与 `docs/sillyspec/file-lifecycle.md` 重写；旧版（source_commit 4401b3d、verify 仍在阶段机）已过时。

## 项目简介

**SillySpec** 是一个给 AI Agent 调用的 **spec-driven 流程状态机 CLI**，一句话定位「流程状态机，让 AI 严格按步骤来」（`package.json` description：`SillySpec CLI — 流程状态机，让 AI 严格按步骤来`）。

它要解决的核心问题：AI coding agent（Claude Code / Cursor 等）直接上手编码时容易跳过需求澄清、方案设计、任务拆解等关键步骤，产出不可审计、难以复现。SillySpec 把变更生命周期固化为强制阶段与步骤，Agent 通过 CLI 报告「我在哪」，CLI 回「下一步做什么」，并在每步校验产出、推进状态；人只在关键决策点（批准、收口、归档）介入。

设计取向：**不是人类直接使用的产品，也不是处理业务逻辑的工具**——它是 Agent 的流程控制器。SillySpec 仓库自身即用 SillySpec 管理（dogfood）。

### 目标用户

- 用 AI agent 做严肃开发、需要流程约束与产物可追溯的开发者 / 小团队。
- 希望以 spec-driven 方式（先规格、后代码、再实测收口）管理 AI 协作变更的工程团队。
- 把 SillySpec 作为上层平台（如 SillyHub）流程后端的集成方。

## 技术栈

| 维度 | 选型 |
| --- | --- |
| 语言 | 纯 JavaScript（ESM，`"type": "module"`），无 TypeScript、无 build 步骤 |
| 运行时 | Node.js `>=22.13.0`（`package.json` engines；node:sqlite 原生引擎要求） |
| 入口 | `bin/sillyspec.js`（shebang）→ `src/index.js`（命令路由） |
| 存储 | Node 内置 `node:sqlite`（`DatabaseSync`，经 `src/db-engine.js` 抽象），库文件 `.sillyspec/.runtime/sillyspec.db` |
| 同步 / 网络 | 原生 `fetch`（平台 HTTP）、`ws`（dashboard / watcher 旁路）；MCP 客户端同走原生 fetch |
| 交互 UI | `@inquirer/prompts`（交互输入）、`chalk`（着色）、`ora`（spinner） |
| 配置 / 文档 | `js-yaml`（YAML）、`open`（打开浏览器）；local.yaml 键单一数据源在 `src/config-schema.js` |
| 文件监听 | `chokidar`（watcher；测试期 `SILLYSPEC_WATCHER=0` 关闭） |
| 测试 | 自研 runner `test/run-tests.mjs`（零第三方测试框架，`node:test` + `node:assert` 内置） |
| 源码规模 | `src/` 约 210 个 JS/CJS 模块、约 11.7 万行；`test/` 约 947 个 `*.test.mjs` |
| 依赖数 | 运行时仅 7 个（`@inquirer/prompts` / `chalk` / `chokidar` / `js-yaml` / `open` / `ora` / `ws`） |
| 版本 | 3.34.11（以 `package.json` 为准，`src/version.js` 轻量读取） |
| 子包 | `packages/dashboard/` 独立 dashboard 前端（预构建产物） |
| License | MIT |

## 核心概念

- **阶段（stage）/ 步骤（step）**：阶段机是 `brainstorm → plan → execute → archive`（**verify 已退役**，见 `docs/sillyspec/file-lifecycle.md:53`）。注册表 `src/stages/index.js` 导出 `stageRegistry`：`brainstorm`/`plan`/`execute` 为主流程，`scan`/`quick`/`explore`/`archive`/`status`/`doctor` 标记为 auxiliary。每个阶段由 `definition.steps[]` 定义，每步有 prompt、产物文件名与门禁；进度以 stage+step 粒度持久化。
- **变更（change）**：一次工作单元，产物落在 `.sillyspec/changes/<变更名>/`（design.md / plan.md / tasks.md / module-impact.md 等），归档后移入 `.sillyspec/changes/archive/`。多 agent 并行时以 `--change <名>` 隔离，change 所有权带 session 判定。
- **flow 轻量道**：需求已含决策的小/中改动走两调用协议 `flow start` → `flow done`（`src/flow.js:720` 的 `cmdFlowStart` 与 `cmdFlowDone`）。`flow start` 一次下发建变更、基线锚定与材料路径清单；`flow done` 是唯一裁决点，幂等执行工件校验、账本对账、实测门、distill 等子步。`local.yaml` 的 `flow.mode: thin|legacy` 控制，缺省 thin。
- **收口实测门**：verify 阶段退役后，测试实测前移到 `archive` 首步（`runArchiveCloseGate`，前缀 `archive-quality-scan-`）与 `flow done`；CLI 亲自跑变更测试面（新增测试 + 受影响既有面），失败阻断收口，不信任 agent 口头「已完成」。
- **知识库（knowledge）**：`src/knowledge-*.js` 一族（classify / digest / graph / match / vector / vocab / scope / stats / hits）提供决策、坑、词汇的可检索沉淀；`sillyspec knowledge search` 命中会由 CLI 自动注入 prompt；变更内 `decisions add` 随收口 distill 入库。
- **scan 工具链**：`sillyspec scan` 扫描代码库生成结构/架构/约定/测试/关注点/集成/项目七份文档 + `.sillyspec/docs/sillyspec/modules/_module-map.yaml` 模块映射（本文即 scan 产物之一）。
- **worktree 隔离**：变更可在 git worktree / native worktree / `in-place-fallback` 三种模式执行，子代理改动可 diff 合回主仓；平台模式可多仓共享单一进度库根。
- **平台同步 / dispatch**：`src/sync.js` 与 SillyHub 平台对接（进度/文档同步、审批），`src/dispatch/` 提供派发抽象（strategy / probe / backends）把子任务派给 worker。

## 仓库结构概览

```
bin/sillyspec.js          CLI shebang 入口，转发 src/index.js
src/
  index.js                命令路由巨壳（5738 行，子命令懒加载）
  stages/                 阶段定义 {brainstorm,plan,execute,archive,scan,quick,explore,status,doctor}
  run/                    运行期（command/complete/prompt/gates/stage/scan-*/archive-* 等）
  progress/               进度库（stage-machine / step-store / change-registry / consistency-doctor）
  dispatch/               SillyHub 派发（strategy / probe / backends）
  hooks/                  Claude hook（pre/post-tool-use.cjs、worktree-guard.js）
  sillyhub-mcp/           SillyHub MCP 客户端
  knowledge-*.js          知识库检索/蒸馏/图
  flow.js                 flow 轻量道两调用协议
  db.js / db-engine.js    node:sqlite 存储与损坏恢复
  docs-check.js           docs gate 行号/符号引用校验
  worktree*.js            worktree 生命周期与 apply
test/                     约 947 个 *.test.mjs + run-tests.mjs/check-syntax.mjs + harness/fixtures
docs/                     人类可读文档（sillyspec/ 设计文档、prompt/ 提示词镜像）
packages/dashboard/       独立 dashboard 子包
.sillyspec/               工具工作区（changes/ 变更、docs/ 模块文档与 scan、.runtime/ 运行时库）
.claude/skills/           SillySpec 自身 skill 定义
.github/workflows/ci.yml  CI：lint + test + docs-gate
.husky/pre-push           推送前 lint + docs gate
```

关键约束：`src/stages/*.js` 是提示词/步骤的唯一数据源，`docs/prompt/*.md` 是机械镜像（`docs/prompt/_extract.mjs` 再生）；新增 `src/` 文件必须录入 `_module-map.yaml`，否则 lint 红。
