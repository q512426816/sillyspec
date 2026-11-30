# 环境探测补充（机器拿不到的线索）

## 运行时与工具链

- Node.js >= 22.13.0（`package.json` engines；本机 v24.15.0）
- 纯 ESM（`"type": "module"`），**无构建步骤**（无 build script，CLI 直接以源码运行 `bin/sillyspec.js`）
- 依赖 7 个（`@inquirer/prompts` / `chalk` / `chokidar` / `js-yaml` / `open` / `ora` / `ws`），全部为运行时依赖

## 构建与测试命令（package.json scripts / CI 同源）

- `test` = `node test/run-tests.mjs`（自研 runner，按 `*.test.mjs` 约定收集）
- `test:core` = `node --test` + 60 个核心测试显式清单（CI 用）
- `lint` = `node test/check-syntax.mjs`（语法检查 + `test/` 内容规则 + 未引用导出 hard fail + module-map 覆盖）
- 无 `build` 命令

## CI（.github/workflows/ci.yml）

- 触发：push / PR 到 `main`；同分支新推取消旧跑（`concurrency.cancel-in-progress`）
- jobs：`lint`（ubuntu-latest，10 分钟超时）+ test
- 本地 `.husky/pre-push` 跑同款 lint

## 特殊环境要求

- 跨平台：Windows / Linux / macOS（路径分隔符、CRLF、并发均需兼容）
- `.sillyspec/local.yaml` 为 gitignored 凭据文件（平台 init lease / `local detect` / `platform connect` 写入）
- 进度库 `.sillyspec/.runtime/sillyspec.db`（SQLite WAL，`node:sqlite` 内置模块，无外部依赖）
