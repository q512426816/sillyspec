---
author: t
created_at: 2026-11-30 15:49:09
source_commit: bb241cb2
updated_at: 2026-11-30T07:49:09.963Z
generator: sillyspec-scan
---

# 测试（Testing）

> 2026-11-30 全量重扫（--force-rescan）。本文依据 `package.json`、`test/run-tests.mjs`、`test/check-syntax.mjs`、`.github/workflows/ci.yml`、`.husky/pre-push` 实测重写；旧版（source_commit 4401b3d，210 文件、「CI 未配置」）已过时。

## 测试命令与分层

`package.json` scripts 定义了四条测试相关入口，主链路是「自研 runner + 并发子进程」：

| 命令 | 实际执行 | 用途 |
| --- | --- | --- |
| `npm test` | `node test/run-tests.mjs` | 收集并并发跑 `test/` 下全部 `*.test.mjs`（当前约 947 个） |
| `npm run test:core` | `node --test` + 60 个显式列出的核心文件 | 秒级—分钟级冒烟子集，覆盖 db/preview/flow/gate/push 等基座 |
| `npm run lint` | `node test/check-syntax.mjs` | 语法 + test/ 内容规则 + 未引用导出 + module-map 覆盖 |
| `npm run eval:dry / eval:pilot / eval:knowledge` | `node eval/run.mjs` / `node eval/knowledge/run.mjs` | 流程/知识库评测夹具 |

无 build 步骤：纯 ESM 直接发布，`bin/sillyspec.js` 即入口。

## 自研 runner（`test/run-tests.mjs`）

- 递归收集 `*.test.mjs`，每个文件用 `execFile` 独立子进程执行，单文件超时保护。
- 并发池：`CONCURRENCY = max(4, min(12, os.cpus().length))`（`test/run-tests.mjs:108`），完成一个补一个（`:166` 起）。
- 套件级隔离：入口 `mkdtempSync` 建唯一 `suiteTmp`（`test/run-tests.mjs:17`），子进程 `TEMP/TMP/TMPDIR/HOME/USERPROFILE` 全部指向该目录，并预置最小 `.gitconfig`——防并行双套件互踩固定 tmp 路径与污染真实 HOME。
- watcher 逃生阀：子进程环境注入 `SILLYSPEC_WATCHER=0`，避免测试期拉起观测旁路产生孤儿 watcher。
- 失败面增量复跑：`node test/run-tests.mjs --failed` 只重跑上次失败文件，清单落 `.sillyspec/.runtime/test-last-failures.txt`（`test/run-tests.mjs:88`；纯函数在 `test/runner-failure-face.mjs`，全绿自清）。

## 测试形态（三类）

1. **`node:test` + `node:assert`**：约 500 个文件 import `node:test`、约 514 个文件 import `node:assert`（大量文件两者并用 `describe`/`it`/`assert`）。
2. **CLI 子进程 harness**：`test/_cli-step-harness.mjs` 起 `spawnSync` 调 `bin/sillyspec.js`（`test/_cli-step-harness.mjs:9` 文件头说明），`makeRepo` 建临时 git 仓、`runCLI/runStage` 断言对外行为；`test/_complete-step-harness.mjs` 为其前身/补充。
3. **内联断言**：部分老测试仍用自定义 `assertEqual`/`assertThrows`，逐步向 `node:assert` 收敛。

测试规模按前缀（`ls test/*.test.mjs | awk`）：`worktree-*` 62、`quick-*` 43、`platform-*` 40、`knowledge-*` 32、`flow-*` 32、`plan-*` 27、`verify-*` 25（历史命名，verify 阶段已退役）、`archive-*` 23、`gate-*` 22、`stage-*` 19、`scan-*` 19。另有 `test/dispatch/`（strategy / path-a-probe / execute-dispatch-integration）、`test/helpers/`、`test/fixtures/`、`test/rt/`。

## lint 检查项（`test/check-syntax.mjs`）

`npm run lint` 不是 ESLint，是零依赖自研检查，全部 hard fail（非零退出）：

1. **语法**：并发池对 `src/` + `test/` 全部 `.js/.cjs/.mjs` 跑 `node --check`（`test/check-syntax.mjs:26` 起，池上限 8）。
2. **test/ 内容规则**：禁用 `console.assert`（失败只打印不抛，会让 runner 按 exit 0 误判绿），必须用 `node:assert`（`test/check-syntax.mjs:57` 的 `BAD` 字面量检测）。
3. **未引用导出**：`src/` 非入口模块的 `export` 符号在 `src/`+`test/` 其余文件零文本引用即报（`test/check-syntax.mjs:130` 判定；入口白名单 + `PENDING_EXPORT_WHITELIST` 契约过渡通道见 `test/check-syntax.mjs:83`）。
4. **module-map 覆盖**：`src/` 每个文件必须被 `.sillyspec/docs/sillyspec/modules/_module-map.yaml`（schema_version 2）的 paths 覆盖，否则报「模块归属盲区」（`test/check-syntax.mjs:151` 起）。

## 门禁（pre-push / CI）

- **`.husky/pre-push`**：跑 `npm run lint` + `node bin/sillyspec.js docs gate --against HEAD`（docs 引用 ratchet：失效数 ≤ `.sillyspec/docs-check-baseline` 放行，超基线拦，基线缺失 fail-closed exit 2）+ `archive_integrity` advisory（只告警不阻断）。**全量测试已移交 CI**，本地只留秒级 lint + docs 门。
- **`.github/workflows/ci.yml`**：三个 job——`lint`（`npm run lint`）、`test`（`npm ci` 后 `npm test --silent`，timeout 40 分钟，注释实测全量 10–20 分钟）、`docs-gate`（`docs gate --against HEAD`）。统一 Node 24（注释：Node 22 的 `mock.module` 内置模块 named exports 枚举不全）。
- **收口实测门**：SillySpec 自身 `flow done` / `archive` 首步会按变更测试面实测测试命令；本仓 `.sillyspec/local.yaml` 的 `commands.test: unavailable`（`unavailable` ≠ 跳过，执行层仍回退项目结构推断实测）。

## 已知测试纪律

- **不跑全量**：全量 10–20 分钟且并发负载下偶发套件间假红，日常只跑变更测试面，全量归 CI。失败后优先 `--failed` 增量复跑，别整体重跑。
- **先红后绿**：bug 类变更先写能复现的失败测试/命令，再改代码（sillyspec-diagnose 纪律）。
- **逻辑有误不改测试**：非测试逻辑本身有误时修逻辑，不修测试「通过」。
- **共享仓全量红先做归属判别**：非本变更引入的红如实留痕、不阻断收口。
- **套件隔离是硬前提**：新增测试若用固定 tmp 路径或写 HOME，必须走 harness 的隔离环境，否则并行双套件互踩。
- 跑批输出落 `.sillyspec/.runtime/logs/`，回看尾部，勿整段吞掉。
