---
author: t
created_at: 2026-11-30 15:49:09
source_commit: bb241cb2
updated_at: 2026-11-30T07:49:09.963Z
generator: sillyspec-scan
---

# 目录结构（Structure）

> 生成：sillyspec-scan · source_commit 180c6ffa · updated_at 2026-11-30T15:40:00+08:00

SillySpec 是一个纯 ESM 的 Node.js CLI（package.json 版本 3.34.11，`engines.node >= 22.13.0`），用状态机驱动 AI 按阶段推进 spec-driven 开发。无构建步骤，`bin/sillyspec.js` 只做 `import '../src/index.js'`（`bin/sillyspec.js:2`），所有逻辑在 `src/` 下。源码规模约 240 个源文件、6815KB。

## 顶层目录树

```
sillyspec/
├── bin/
│   └── sillyspec.js          # 可执行入口：shebang + import ../src/index.js
├── src/                      # 核心源码（全部 .js ESM，进度存储走 node:sqlite）
│   ├── index.js              # CLI 主入口：参数解析 / 子命令路由 / 懒加载重模块
│   ├── run.js                # run 命令 barrel（re-export 叶子模块契约）
│   ├── workflow.js           # 命令→阶段编排
│   ├── stages/               # 阶段定义（prompt / steps / 流转）
│   ├── run/                  # run 命令叶子实现（门控、prompt 注入、完成处理）
│   ├── progress/             # 进度状态机与 SQLite 存储
│   ├── hooks/                # Claude Code tool-use 钩子
│   ├── dispatch/             # 平台分身派发（探测/策略/后端）
│   ├── sillyhub-mcp/         # SillyHub MCP 客户端（streamable HTTP）
│   ├── mcp-server.js         # 自身作为 stdio MCP server
│   └── *.js                  # 根级工具模块（按域分组，见下）
├── test/                     # 测试（node:test，954 个 *.mjs）+ dispatch/ fixtures/ helpers/ rt/
├── docs/                     # 人类可读文档（file-lifecycle / prompt 镜像 / sillyspec 设计）
│   └── prompt/               # 由 src/stages/*.js 机械提取的提示词镜像
├── templates/                # 安装到目标项目的模板（agents-instruction / prompts / workflows）
├── eval/                     # 评测套件（run.mjs、tasks/、knowledge/、lib/）
├── packages/dashboard/       # 可选 Web 面板子包（Vite/Vue 前端 + ws/chokidar 服务器）
├── quicklog/                 # 存量轻量会话记录
├── .claude/ .husky/ .sillyspec/  # 技能定义 / git 钩子 / 自身 dogfood 进度库
└── package.json              # 7 个运行时依赖，scripts: test / lint / eval
```

## 目录职责

- **`bin/`**：唯一可执行分发点，无业务逻辑。
- **`src/`**：CLI 全部实现。入口 `src/index.js` 采用「轻路径零加载」策略——把 progress / run 链动态 import，使 `--version`/help 不白付模块启动税（`src/index.js:15` 注释区）。命令→变更名参数形态由 `src/command-registry.js` 单源校验。
- **`src/stages/`**：九个阶段定义（brainstorm / plan / execute / scan / quick / explore / archive / status / doctor）+ `knowledge.js`、`index.js` 聚合、`cmd-existence.js`、`plan-postcheck.js`。每个文件导出 `definition`（title/steps/prompt）。
- **`src/run/`**：`run` 命令的叶子模块——`command.js`、`stage.js`、`next.js`、`prompt.js`（persona/铁律/占位符注入）、`gates.js`、`gate-snapshot.js`、`complete-handlers.js`、`complete.js`、`shared.js`、`scan-profile.js`、`test-ledger.js`、`bg-sync.js`（detached 后台同步）等；`src/run.js` 仅作 barrel。
- **`src/progress/`**：`stage-machine.js`、`step-store.js`、`change-registry.js`、`consistency-doctor.js`、`shared.js`——进度状态机与 SQLite 持久化。
- **`src/hooks/`**：`claude-pre-tool-use.cjs`、`claude-post-tool-use.cjs`、`worktree-guard.js`，供宿主仓 settings.json 直接引用。
- **`src/dispatch/`**：平台分身派发——`probe.js`（能力/凭据探测）、`strategy.js`、`backends/`（派发后端）。
- **`src/sillyhub-mcp/`**：`client.js` + `config.js`，SillyHub MCP streamable HTTP 客户端与凭据读取。
- **`test/`**：`node:test` 单测；`test/run-tests.mjs` 全量入口，`test/check-syntax.mjs` 作 lint。本地单测文件数量级 950+，并有 `dispatch/`、`fixtures/`、`helpers/`、`rt/` 支撑目录。
- **`docs/`**：`docs/sillyspec/file-lifecycle.md` 记录运行时文件生命周期；`docs/prompt/` 是阶段提示词的机械镜像（勿手改，源在 `src/stages/*.js`）。
- **`templates/`**：`agents-instruction.md`、`prompts/`（评审/任务卡/测试设计等片段）、`workflows/`（`archive-impact.yaml`、`scan-docs.yaml`），由 `init`/`setup` 安装到宿主项目。
- **`eval/`**：CLI 行为评测，`run.mjs` 跑 tasks，`knowledge/` 跑知识库评测。
- **`packages/dashboard/`**：独立子包，`server/index.js`（ws + open 打开浏览器）、`server/watcher.js`（chokidar 文件监听）、`src/` Vue 前端、`dist/` 构建产物。

## src 根级工具模块分组

- **CLI / 编排**：`index.js`、`workflow.js`、`command-registry.js`、`command-cards.js`、`constants.js`、`version.js`、`datetime.js`、`runtime-paths.js`。
- **进度 / 变更状态**：`progress.js`、`change-list.js`、`change-identity.js`、`change-risk-profile.js`、`flow.js`、`flow-state.js`、`flow-preflight.js`、`flow-parity.js`、`patch-reanchor.js`、`timeline.js`、`checkpoint.js`。
- **阶段门控 / 评审**：`stage-contract.js`、`stage-contract-engine.js`、`stage-contract-spec.js`、`stage-review.js`、`stage-review-checklist.js`、`review-dispatch.js`、`review-probes.js`、`review-tier.js`、`review-material-pack.js`、`task-review.js`、`test-bindings.js`、`validate-artifacts.js`。
- **知识库 / 检索**：`knowledge-classify.js`、`knowledge-digest.js`、`knowledge-graph.js`、`knowledge-hits.js`、`knowledge-match.js`、`knowledge-scope.js`、`knowledge-stats.js`、`knowledge-vector.js`、`knowledge-vocab.js`。
- **scan / 文档**：`scan-facts.js`、`scan-codegraph.js`、`scan-diff.js`、`scan-incremental.js`、`scan-postcheck.js`、`scan-refresh.js`、`scan-staleness.js`、`docs-check.js`、`docs-debt.js`、`docs-gate.js`、`docs-migrate.js`、`map-build.js`、`map-diff.js`、`modules.js`、`module-impact.js`。
- **同步 / 平台**：`sync.js`、`spec-sync.js`、`spec-sync-guard.js`、`final-sync.js`、`agent-session-log.js`、`quicklog.js`、`watcher.js`、`push.js`、`handoff.js`。
- **git / worktree**：`git-helper.js`（统一 `git`/`safeGit`/`gitQuiet`）、`worktree.js`、`worktree-apply.js`、`worktree-cross.js`、`worktree-deps.js`、`worktree-policy.js`、`wt-commit.js`、`commit-guard.js`、`commit-suggest.js`、`blame`/`hunk-attribution.js`、`deleted-ledger.js`。
- **文件 / 配置 / 校验**：`fs-atomic.js`、`config-schema.js`、`config-validate.js`、`config-cat.js`、`local-detect.js`、`local-register.js`、`file-guard.js`、`write-audit.js`、`md-fence.js`、`yaml-scalar-unquote.js`、`endpoint-extractor.js`、`endpoint-baseline.js`。
- **任务卡 / FR**：`taskcard.js`、`taskcard-frontmatter.js`、`taskcard-placeholders.js`、`task-tick.js`、`task-done.js`、`fr-index.js`、`entry-table.js`、`contract-matrix.js`。
- **其他**：`db.js`、`db-engine.js`、`mcp-server.js`、`machine-interface.js`、`doctor-diagnostics.js`、`diagnostic-codes.js`、`runtime-hygiene.js`、`hot-cache.js`、`classify-change.js`、`route-hindsight.js`。

## 选读提示

`src/run.js`、`src/index.js` 是入口层，改流程先看 `src/stages/*.js` 与 `src/run/*.js`；文件生命周期以 `docs/sillyspec/file-lifecycle.md` 与 `src/db.js` 为准。`packages/dashboard/` 是可选子包，不参与主 CLI 运行时。
