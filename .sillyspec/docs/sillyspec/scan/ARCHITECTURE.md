---
author: t
created_at: 2026-11-30 15:49:09
source_commit: bb241cb2
updated_at: 2026-11-30T07:49:09.963Z
generator: sillyspec-scan
---

# 架构（Architecture）

> sillyspec 是一台"流程状态机"而非业务工具：它把 AI 协作开发拆成受控阶段，用 SQLite 进度库
> 记录每个变更（change）走到哪一步，据 agent 的 `--done` 收口校验产出、推进状态并渲染下一步
> 提示词。agent 通过 CLI 告诉它"我在哪"，CLI 回答"下一步做什么"。本文按当前源码（2026-11-30
> 全量重扫）描述实现，主流程为 `brainstorm → plan → execute → archive`（`verify` 已退役）。

## 技术栈

| 维度 | 选型与依据 |
| --- | --- |
| 运行时 | Node.js `>=22.13.0`，纯 ESM（`package.json` 的 `engines` 与 `"type":"module"`） |
| 入口 | `bin/sillyspec.js` 仅一行 `import '../src/index.js'`；命令分发 `main()` 在 `src/index.js:287` |
| 构建 | 无构建步骤，CLI 直接运行源码（`src/index.js:287` 的 `main` 即产即跑） |
| 运行时依赖 | `@inquirer/prompts`、`chalk`、`chokidar`、`js-yaml`、`open`、`ora`、`ws`（`package.json:34`） |
| 存储引擎 | `node:sqlite` 的 `DatabaseSync`，WAL 单写者模型；引擎抽象层在 `src/db-engine.js:12` 的 `openDatabase` |
| 测试 | `node:test`，`node test/run-tests.mjs` 并发池（`package.json:28`）；`test:core` 复用内置 runner |
| Lint | `node test/check-syntax.mjs` 全文件语法检查（`package.json:29`） |
| CI | `.github/workflows/ci.yml` 三 job：`lint` / `test` / `docs-gate`（node 24） |
| 平台接口 | Node 原生 `fetch`（Node 22+），无 axios 等第三方 HTTP 客户端 |

## 架构概览（分层与数据流）

整体是"命令分发 → 阶段机 → 阶段定义 → 运行器/门禁 → 存储"的单向调用栈，无环：

```
bin/sillyspec.js
  └─ src/index.js:287            main() 命令分发（init/setup/run/flow/task/worktree/mcp…）
       ├─ src/run/command.js:284 runCommand —— run <stage> 主入口
       │    └─ src/run/stage.js:32            runStage —— 推进某一阶段的一步
       │         ├─ src/run/prompt.js:913       outputStep —— 渲染下一步 prompt
       │         ├─ src/run/complete.js:185     completeStep —— --done 收口校验
       │         └─ src/run/gates.js:704        runStageCompletionGates —— 阶段完成门禁
       ├─ src/flow.js:720        cmdFlowStart —— 轻量道 2 调用协议：start
       ├─ src/flow.js:1441       cmdFlowDone  —— 轻量道 2 调用协议：done
       ├─ src/mcp-server.js:157  startMcpServer —— stdio JSON-RPC 只读工具
       └─ src/sync.js:491        SyncManager  —— SillyHub 平台投影（best-effort）
```

**数据流**：agent 调 CLI → CLI 读进度库（`src/progress.js:366` 的 `ProgressManager`）→ 依阶段
定义渲染 prompt 交回 agent → agent 产出文件后 `--done` → `completeStep` 跑校验/探针 → 通过则
推进并 `triggerSync` 投影到平台。一次「读进度 → 渲染 → 执行 → 收口」即一个步骤单元。

**命令面**：`run <stage>` 及其顶层别名（`scan/brainstorm/plan/execute/archive/status/doctor/auto`
等，见 `src/run/command.js:284`）；轻量快道 `flow start|done|status|approve`（`src/flow.js:3634`
的 `cmdFlow`）；`task`/`taskcard`/`worktree`/`push`/`docs`/`gate`/`derive`/`review` 等辅助命令
在 `src/index.js` 的 `case` 分发中统一路由。

## 核心模块

### 1. 阶段引擎与阶段机

- **阶段注册表**：`src/stages/index.js:14` 的 `stageRegistry` 汇总 9 个阶段定义——
  `brainstorm/plan/execute` 为主流程，`scan/quick/explore/archive/status/doctor` 标记 `auxiliary`。
- **主流程顺序**：`src/progress/shared.js:31` 的 `MAIN_FLOW_ORDER = ['brainstorm','plan','execute','archive']`，
  `verify` 已从流程移除；`STAGE_ORDER`（含 `scan`）供按名查找与显示。
- **静态 vs 动态步骤**：多数阶段在 `definition.steps` 静态声明步骤；`execute` 的 `steps` 为空数组，
  由 `src/stages/execute.js:1644` 的 `buildExecuteSteps()` 依 plan 的 Wave/Task 动态生成。
- **scan 步骤表恒定**：`src/stages/scan.js:10` 起为 11 个固定步骤（探测→构建列表→环境探测→
  断点续扫→深度扫描 7 份文档→本地配置→模块映射→模块卡片→业务流程→知识抽取→自检提交）。
  步骤表恒等于注册表长度，多项目扫描由步骤 prompt 内的循环承载，不按项目数动态展开步骤
  （2026-11-30 删除了 perProject 展开死代码）。
- **阶段机组件**：`src/progress/stage-machine.js:55`（`StageMachine`）、`src/progress/step-store.js:10`（`StepStore`）、`src/progress/change-registry.js:46`（`ChangeRegistry`）、`src/progress/consistency-doctor.js:13`（`ConsistencyDoctor`） 分别负责阶段状态推进、步骤存储、变更注册、进度一致性自检。

### 2. 进度库与存储

- **`ProgressManager`**（`src/progress.js:366`）：进度恢复与多变更并行的权威状态源，自身是
  阶段机的门面，把读写委托给 `DB` 与各叶子组件。
- **`DB` 封装**（`src/db.js:38`）：schema 版本 `DB_SCHEMA_VERSION = 8`（`src/db.js:12`），高频读
  路径靠版本戳跳过建表；`SQLITE_BUSY` 在应用层做有限退避重试。
- **引擎抽象**（`src/db-engine.js:12`）：把 `node:sqlite` 包装成 `openDatabase/applyPragmas/
  runTransaction` 三件套，消除与 `better-sqlite3` 的 API 缺口（`src/db-engine.js:29` 的
  手写 SAVEPOINT 事务）。
- **flow 状态落文件**：thin 道状态不落 DB（红线），写 `.sillyspec/changes/<名>/flow-state.yaml`，
  由 `src/flow-state.js:13` 的 `readFlowState` / `src/flow.js:55` 的 `writeFlowState` 原子读写。

### 3. 流程控制器（轻量道 2 调用协议）

`src/flow.js` 实现"一次 start + 一次 done"的极简协议：`start` 建 change、锚定基线、下发全部
材料**路径**清单（稳定前缀利于缓存）；`done` 是唯一裁决点，顺序执行工件校验 / P2 账本对账亲测 /
探针 / distill / 归档 / 事件收口等幂等子步。失败即整单 FAIL、不继续归档（fail-closed），半态可
重入但不可假绿。配置键为 `flow.mode: thin|legacy`，缺省 `thin`。

### 4. 平台同步与观测

- **`SyncManager`**（`src/sync.js:491`）：SillyHub 平台投影，best-effort——网络失败只 `console.warn`
  不抛错、不阻塞主流程。凭据来自 `.sillyspec/local.yaml` 的 `platform` 段或环境变量。
- **watcher 旁路**（`src/watcher.js:234` 的 `buildSnapshot`）：change 启动即拉起 detached 轮询
  进程，从产物签名（文件/git/工件）推断阶段并落事件流；事件恒带 `provisional:true`，平台只展示
  不判定，`--done` 是唯一真相。
- **出站 HTTP 调用**（CLI 作为客户端向平台推送，均为原生 `fetch`）：`src/agent-session-log.js:1070`
  推送 `/api/agent-logs`、`src/knowledge-hits.js:76` 推送 `/api/changes/-/hits-sync`、
  `src/quicklog.js:459` 推送 `/api/quicklog-entries`、`src/knowledge-vector.js:165` 调向量检索端点。

### 5. workflow 引擎

`src/workflow.js:28` 的 `loadWorkflow` 从 `.sillyspec/workflows/*.yaml` 加载声明式 workflow，
`src/workflow.js:279` 的 `runPostCheck` 校验产物（段落存在/占位符/行数/文档引用），按角色定位
失败并生成重试 prompt。它服务于编排型任务，与阶段机解耦、可独立运行。

### 6. MCP 只读接口

`src/mcp-server.js:157` 的 `startMcpServer` 在 stdio 上跑 JSON-RPC 2.0 行协议；工具表
`src/mcp-server.js:26` 的 `TOOLS` 仅暴露只读能力（`sillyspec_next` / `sillyspec_gate` /
`sillyspec_derive` / `sillyspec_progress`），全部经子进程 `--json` 执行，状态推进不暴露。

### 7. 扫描子系统

- **事实底稿**：`src/scan-facts.js` 把端点/依赖/规模/git 基线等机械事实一次性确定性抽取为
  `_facts.md`，子代理从"发现"降级为"解读"，避免按子代理数重复计费。
- **端点抽取**：`src/endpoint-extractor.js` 支持 Python FastAPI（`src/endpoint-extractor.js:87` 的
  `extractFastApiEndpoints`）、Express（`src/endpoint-extractor.js:129` 的 `extractExpressEndpoints`）、
  Spring（`src/endpoint-extractor.js:179` 的 `extractSpringEndpoints`）；后端扫描入口
  `scanBackendEndpoints`（`src/endpoint-extractor.js:284`），前端调用扫描入口 `scanFrontendApiCalls`
  （`src/endpoint-extractor.js:393`）。
- **三档 profile**：`src/run/scan-profile.js:66` 的 `computeScanProfile` 依规模判定 `quick|standard|deep`，
  `src/run/scan-profile.js:225` 的 `executeScanPostcheck` 驱动收口校验。
- **本地 postcheck**：`src/scan-postcheck.js:109` 返回 `success|completed_with_warnings|failed_post_check`
  三态（状态常量见 `src/constants.js:14`）；`src/run/complete-handlers.js:3125` 在完成处理中当
  status 为 `failed_post_check` 时强制阻断 clean success。frontmatter 头检查窗口统一为 600 字节
  （`src/scan-postcheck.js:23` 的 `FRONTMATTER_HEADER_WINDOW`）。

## 数据存储

| 存储 | 位置 | 说明 |
| --- | --- | --- |
| 进度库 | `.sillyspec/.runtime/sillyspec.db` | SQLite WAL（`node:sqlite`），schema v8，含全局状态/项目名/活跃变更 |
| flow 状态 | `.sillyspec/changes/<名>/flow-state.yaml` | thin 道状态，文件态不落 DB（`src/flow-state.js:13`） |
| 派生热缓存 | `.sillyspec/.runtime/cache/` | `src/hot-cache.js` 跨进程缓存冻结面派生结果，fail-open |
| scan 产物 | `docs/<project>/scan/*.md` | 7 份必需文档（清单见 `src/constants.js:61` 的 `SCAN_REQUIRED_DOCS`）+ `_facts.md`/`_env-detect.md` 非必需 |
| 变更目录 | `.sillyspec/changes/<名>/` | design/plan/tasks/决策/评审等变更级工件 |
| 知识库 | `.sillyspec/knowledge/` | 决策与经验索引，供 `knowledge-match` 检索注入 prompt |

历史上 v1/v2 用 `progress.json`，v3 起全部迁移 SQLite；`gate-status.json` 缓存双源已废除，
worktree guard 直读 `sillyspec.db`。

## 扩展点

- **新增阶段**：在 `src/stages/<name>.js` 导出 `definition`，并在 `src/stages/index.js:14` 的
  `stageRegistry` 注册；`verify` 退役即通过移除注册实现。
- **声明式 workflow**：在 `.sillyspec/workflows/*.yaml` 定义，由 `src/workflow.js:28` 加载执行。
- **新增命令**：在 `src/index.js` 加 `case` 分发；变更名参数形态登记进 `src/command-registry.js:18`
  的 `COMMAND_CHANGE_ARGS`，由 `main` 分发前统一消毒。
- **配置**：`.sillyspec/local.yaml`（`config-schema` 注册），默认零配置可用。
- **MCP 工具**：在 `src/mcp-server.js:26` 的 `TOOLS` 增条目并接 `callTool`。
- **git/hook 集成**：`src/git-helper.js:167` 的 `git()` 为统一 git 入口，hooks 与 commit-guard
  复用同一封装，保证 Windows/Linux/macOS 路径一致。
