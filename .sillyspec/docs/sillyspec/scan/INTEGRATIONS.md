---
author: t
created_at: 2026-11-30 15:49:09
source_commit: bb241cb2
updated_at: 2026-11-30T07:49:09.963Z
generator: sillyspec-scan
---

# 集成（Integrations）

> 生成：sillyspec-scan · source_commit 180c6ffa · updated_at 2026-11-30T15:40:00+08:00

SillySpec 主 CLI 运行时依赖 7 个 npm 包，但 `src/` 直接 import 的只有 `js-yaml`、`@inquirer/prompts`、`chalk`、`ora`；`chokidar` / `ws` / `open` 仅在可选子包 `packages/dashboard/` 中使用。对外集成以「Node 原生 fetch / child_process 子进程」为主，均遵循 best-effort：网络或外部工具失败只告警，不阻塞主流程。

## 1. 平台同步（SillyHub HTTP）

- **原生 fetch 作 HTTP 客户端**：`src/sync.js:304`（`fetchJson`）、`src/sync.js:340`（`fetchJsonWithStatus`）是统一请求封装（超时走 `AbortSignal.timeout`，`src/sync.js:274`）；`src/sync.js:84`（`readPlatformConfig`）实现凭据优先级（env `SILLYHUB_PLATFORM_URL` / `SILLYHUB_PLATFORM_TOKEN` > local.yaml platform 段）。
- **进度 / 文档 / 审批端点**：`POST {url}/api/changes/{name}/progress`（`src/sync.js:846`）、`POST .../documents`（`src/sync.js:1326`）、`GET .../approval`（`src/sync.js:1371`）。
- **工作区注册**：`/api/health`（`src/sync.js:526`）、`/api/workspaces/resolve-by-root-path`（`src/sync.js:541`）、`/api/workspaces/{id}/mcp-tokens`（`src/sync.js:566`）。
- **变更事件上行**：watcher 进程 `POST /api/changes/{name}/events`（`src/watcher.js:889`，单事件契约），best-effort、5s 超时、`SILLYSPEC_WATCHER_PUSH=0` 关闭。
- **知识 / 快速记录 / 向量检索**：`POST .../api/changes/-/hits-sync`（`src/knowledge-hits.js:76`）、`POST .../api/quicklog-entries`（`src/quicklog.js:459`）、`/api/spec/knowledge/vector-search`（`src/knowledge-vector.js:56` 定义、`src/knowledge-vector.js:165` 调用）。
- **spec 同步清单**：`src/spec-sync.js:967`（manifest 增量拉取）、`:1001`（全量）、`:1099`（上传）。
- **后台同步**：`src/run/bg-sync.js:2` 把同步拆进 detached 子进程（父进程 spawn + unref 即刻返回），避免末步 `--done` 被网络拖住。

## 2. MCP（Model Context Protocol）

- **自身作为 stdio MCP server**：`src/mcp-server.js:26`（`TOOLS`）——`sillyspec mcp` 启动，JSON-RPC 2.0 行协议，暴露只读工具 `sillyspec_next` / `sillyspec_gate` / `sillyspec_derive` / `sillyspec_progress`，全部经子进程 `--json` 执行。
- **SillyHub MCP 客户端（streamable HTTP）**：`src/sillyhub-mcp/client.js:34`（`SillyHubMcpClient`）——`POST {url}/mcp/`（尾斜杠必需、Bearer token、协议 2025-11-25），响应兼容 `application/json` 与 SSE；凭据读取见 `src/sillyhub-mcp/config.js:31`（`readMcpConfig`，local.yaml `mcp` 段 > env fallback）。
- **消费点**：`src/review-dispatch.js:583` 动态构造 `SillyHubMcpClient` 做评审派发回收；`src/dispatch/probe.js`、`strategy.js` 用于能力探测与派发策略。
- **CodeGraph**：在本仓以 **CLI 子进程** 形式集成（`src/scan-codegraph.js:2` 统一封装层，执行 `codegraph` 可执行文件、注入 `CODEGRAPH_DIR=.sillyspec-codegraph` 于 `src/scan-codegraph.js:22`），供增量 scan 建/更符号图；此为进程集成而非在仓内起 MCP 客户端。

## 3. 文件系统监听

- **主 CLI：轮询快照 diff**，不用 `fs.watch` / `chokidar`：`src/watcher.js:37` 引入 `child_process` 的 `spawn`，`src/watcher.js:54` 设 `POLL_INTERVAL_MS`（3000ms）；注释（`src/watcher.js:15`）明确弃 `fs.watch` 以规避 Windows/网络盘不可靠与递归噪声，事件恒 `provisional`，平台仅展示。
- **子包 Dashboard：chokidar**：`packages/dashboard/server/watcher.js:219`（`chokidar.watch`）——文件首行 `import chokidar from 'chokidar'`。

## 4. 进程外工具（git）

- **统一 git 封装**：`src/git-helper.js:1`——数组形式 `execFileSync('git', ...)`（`src/git-helper.js:138`/`:176`），带 `-c safe.directory` 与 `-C cwd`，规避 shell 拆词与命令注入；导出 `git` / `safeGit` / `gitQuiet`，被 worktree 链与 run 层共用。

## 5. 浏览器

- **open**（仅子包）：`packages/dashboard/server/index.js:7` `import open from 'open'`，启动面板后打开默认浏览器。

## 6. WebSocket（仅子包）

- **ws**：`packages/dashboard/server/index.js:2` `import { WebSocketServer } from 'ws'`，`:519` 创建 `WebSocketServer` 推送执行日志给 Vue 前端。

## 7. 通知 / daemon 上报

- **Agent 日志上报平台**：`POST {url}/api/agent-logs`（`src/agent-session-log.js:1070`），Bearer platform token；落盘后立即 REST 上报，失败本地兜底。
- **daemon 注入通道**：`src/agent-session-log.js:1149` 回落到 `env SILLYHUB_SESSION_ID`（sillyhub-daemon 派发平台会话时注入），用于平台关联派发来源；`originator` 一并带出供平台识别（`src/agent-session-log.js:263`）。

## 风险与约束

- 所有平台 HTTP 均为 best-effort：未配置凭据、非 2xx、网络失败一律降级本地，不抛穿主流程（`src/sillyhub-mcp/client.js:1` 与 `src/sync.js:76` 注释一致口径）。
- 依赖 Node >= 22.13.0：使用原生 fetch、`node:sqlite`、ESM，无第三方 HTTP / DB 库。
- 平台 API 契约以 `docs/sillyspec/sillyhub-*.md` 与 `src/sync.js` 实际路径为准；改动端点需同步 `src/endpoint-extractor.js` 抽出的基线。
