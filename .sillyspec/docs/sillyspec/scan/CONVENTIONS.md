---
author: qinyi
created_at: 2026-05-13T08:37:40
source_commit: 71e38157
updated_at: 2026-11-30T00:00:00+08:00
generator: sillyspec-scan
---

# 代码约定（Conventions）

> 扫描来源：全量重扫（`--force-rescan`），基于当前源码（HEAD `71e38157`，版本 3.34.11）。
> 本文只记录「读代码/读流程约束态可验证」的约定，不枚举开放世界的框架或语言。关键事实均带 `path:line` 引用，便于机械核验。

## 技术栈与边界（事实底稿）

- 纯 ESM：`package.json:11` `"type": "module"`，无 build 步骤，源码直接运行（`bin/sillyspec.js:2` → `../src/index.js`）。
- Node 运行时下限 `>=22.13.0`（`package.json:16`）；运行时依赖 7 个（`@inquirer/prompts`/`chalk`/`chokidar`/`js-yaml`/`open`/`ora`/`ws`），无打包器、无转译。
- 脚本入口固定两条：`test`=`node test/run-tests.mjs`（`package.json:28`）、`lint`=`node test/check-syntax.mjs`（`package.json:29`）。
- 产品定位（`CLAUDE.md` 项目说明）：SillySpec 是「给 Agent 调用的 CLI 流程控制器」——CLI 说下一步做什么，Agent 执行，人类只在决策点审批；不是业务逻辑工具。此定位决定下文所有「隐形规则」。

## 代码风格

- **单引号字符串为主**，双引号仅在 JSON/含单引号的字面量中出现（`src/flow.js` 单/双引号比约 877:15）；缩进 2 空格。
- **分号风格按文件自治、不跨文件强制**：多数文件走无分号（ASI）风格（如 `test/check-syntax.mjs`、`docs/prompt/_extract.mjs`），部分文件带分号（如 `src/datetime.js:16-19`、`src/index.js:11`）。改动时保持所在文件现状一致，勿混排。
- **文件命名 kebab-case、函数/变量 camelCase、常量 UPPER_SNAKE**：如 `src/commit-guard.js`、`src/config-schema.js`，导出 `nowWallClock`/`SCAN_STATUS`（`src/constants.js:9`、`src/datetime.js:16`）。
- **状态枚举用 `Object.freeze` 冻结的字面量对象**，不引入 TS/枚举库：见 `src/constants.js:9` `SCAN_STATUS`、`src/constants.js:26` `WORKFLOW_STATUS`、`src/constants.js:33` `CHECK_SEVERITY`。
- **注释密度高且为中文「为什么」注释**：文件头常带事故溯源块（现象/根因/日期），如 `src/commit-guard.js:1-24`、`src/datetime.js:1-9`、`test/run-tests.mjs:13-32`。注释解释动机与坑，不复述代码；改代码时保留历史溯源。
- **人读时间字段统一走墙钟格式**：markdown/YAML frontmatter 用本地 `YYYY-MM-DD HH:mm:ss`（`nowWallClock`，`src/datetime.js:16`），机器可读处（JSON/DB/目录名）用 `toISOString()`——见 `src/datetime.js:1-9` 的约定说明，勿混用。
- **错误处理以「可操作错误信息 + 退出码」收口**：用户可纠正的错误 `process.exit(2)` 并打印「修复：…」提示（如 `src/flow.js:727-735`），硬失败 `process.exit(1)`（如 `src/flow.js:671-673`、`test/check-syntax.mjs:47-51`）。错误/提示文本默认中文。
- **跨平台是硬约束**：路径/换行/并发都要兼容 Windows/Linux/macOS（`CLAUDE.md:30`）；实现上用 `node:path` 拼路径、比较前归一为 posix（如 `src/flow.js:2686` 的 `toPosix`、`test/check-syntax.mjs:111` 的 `replaceAll('\\\\','/')`）。

## 框架隐形规则（流程约束，非代码可见但强约束）

- **CLI 只在主仓库根跑，永不 `cd` worktree**（`CLAUDE.md:31`）：在 worktree 内跑会写分裂进度库；只读探究用绝对路径或 `git -C`。此约束对应源码里大量以 `process.cwd()` 为锚的路径解析（`src/commit-guard.js:120`）。
- **任务记录隔离，永不 reset/清零既有 change**（`CLAUDE.md:32`）：多个活跃 change 各自 `--change <名>` 隔离；同一 QUICKLOG 的存量条目按 ql-ID 追加；主 QUICKLOG 超 500 行由 CLI 自动轮转到 `QUICKLOG-<user>-<日期>.md`，git diff 上的大幅删除是正常轮转，禁止从 git 恢复。
- **提交纪律：禁止目录级 `git add`/`git add -A`，add 与 commit 用同一份显式 pathspec**（`AGENTS.md:46`）：共享仓多会话下裸 `git commit` 会扫入他会话 staged 文件。`src/commit-guard.js` 是这条规则的机器兜底——S1/S2/S3 信号检测「扫入他者文件 / 跨变更目录 / pathspec 提交夹带」并仅告警不阻断（`src/commit-guard.js:1-24`）；钩子 fail-open，异常恒 exit 0。
- **hook 拦截提交时禁止跳过**（`AGENTS.md:41`，如 `.husky/pre-push`）：修复根因再提交，不允许 `--no-verify` 绕过。
- **推送前压扁统一走 `sillyspec push`**（`CLAUDE.md`/`AGENTS.md` 推送规则）：禁止直接 `git push`、`--force` 或手工 `git reset --soft`；已推送历史不改写，不替并行会话清理 staged/Dirty。
- **改代码前必须先说明依据**（`CLAUDE.md:12`）：先给 design.md/模块文档/file-lifecycle.md 或现有代码依据，无依据不改；执行顺序固定为 文档 → 读代码 → 写测试 → 写实现 → 跑测试 → 验收 → 更新文档。
- **非测试逻辑有误时禁止改测试「通过」**（`CLAUDE.md:28`）：修逻辑不修测试。

## 测试约定

- **按层适用**：纯逻辑先写测试；行为契约断言用户可见行为；视觉样式与纯配置/文档不写测试，记「不适用：理由」。
- **只跑变更相关测试，不跑全量**（`.claude/CLAUDE.md:12`）：全量套件归 pre-push/CI 门；收口证据＝变更测试面（新增测试+受影响既有面）+ lint。
- **测试文件命名 `*.test.mjs`**，runner 递归收集（含子目录如 `test/dispatch/`），见 `test/run-tests.mjs:69-79`。
- **test/ 禁用 `console.assert`**：其失败只打印不抛，runner 按 exit code 判通过会误显示绿；必须用 `node:assert`（`test/check-syntax.mjs:54-64` 的 lint 内容规则强制）。
- **套件级 TEMP/HOME 隔离**：runner 将子进程 `TEMP/TMP/TMPDIR/HOME/USERPROFILE` 统一指向唯一临时目录，避免并发双套件互踩（`test/run-tests.mjs:13-44`）；新增测试应复用此隔离，勿写死全局路径。
- **导出即契约**：`src/` 非入口模块的 `export` 符号在 `src/`+`test/` 其余文件零引用即 lint hard fail（`test/check-syntax.mjs:71-146`）——新导出一旦落盘必须被真实引用，或按白名单带变更名/接线归期注释（`test/check-syntax.mjs:80-105`）。
- **新文件必须录 `_module-map.yaml`**：`src/` 下新增文件未在 `.sillyspec/docs/sillyspec/modules/_module-map.yaml` 的模块 `paths` 覆盖，lint 直接失败（`test/check-syntax.mjs:148-166`）——模块卡匹配/影响推导/上下文注入依赖此映射。

## 文档约定

- **提示词唯一真相源 = `src/stages/*.js` 的 `definition.steps[].prompt`**（`CLAUDE.md:66`）+ `src/run/prompt.js` 注入框架；`docs/prompt/*.md` 只是机械提取的人类可读镜像，由 `node docs/prompt/_extract.mjs` 再生（`docs/prompt/_extract.mjs:1-13`、`docs/prompt/README.md:5`）。
- **禁止手改 md 里的 prompt 原文**（`CLAUDE.md:68`）：改提示词要改源码后重跑 `_extract.mjs`，否则下次提取被覆盖且与源码不一致。
- **文件生命周期同步**：改 `src/stages/*`、`src/run.js`、`src/progress.js` 等影响文件生命周期的代码，必须同步 `docs/sillyspec/file-lifecycle.md` 与相关 `.claude/skills/`（`CLAUDE.md` 文件生命周期章节）。
- **文档默认中文**，必要专业术语保留英文；错误信息/提示词/文档同此口径。
