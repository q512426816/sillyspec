---
author: t
created_at: 2026-11-30 15:49:09
source_commit: bb241cb2
updated_at: 2026-11-30T07:49:09.963Z
generator: sillyspec-scan
---

# 关注点（Concerns）

> 2026-11-30 全量重扫（--force-rescan）。来源均为本轮 grep/实测的真实条目，带 `path:line` 证据；旧版（source_commit 4401b3d）已过时，按当前源码重写。

## 代码质量

### 🔴 高

- **入口与核心文件超大，单文件承担多重职责**：`src/index.js` 5738 行（CLI 命令路由巨壳，64+ case 分支全部 `await import` 懒加载）、`src/verify-postcheck.js` 5203 行、`src/flow.js` 4023 行、`src/run/complete-handlers.js` 3635 行、`src/worktree-apply.js` 3018 行、`src/worktree.js` 2707 行、`src/sync.js` 2701 行。这些文件单点改动的影响面大、冲突面高（多 agent 并行时尤其），阅读与 review 成本随行数非线性上升。
- **无标准 lint / 静态分析框架**：`npm run lint` 是自研 `test/check-syntax.mjs`，只做 `node --check` 语法 + 四条内容规则（`console.assert` 禁用、未引用导出、module-map 覆盖），**没有** ESLint/Biome 级的未使用变量、未处理 Promise、复杂度、import 顺序等规则；质量靠人工巡检 + pre-push/CI 兜底。
- **best-effort 降级面庞大**：`src/` 下 `console.warn(` 共 768 处、分布于 65 个文件。关键路径（worktree 创建、平台同步、归档暂存、门禁快照）大量采用「失败只 warn 继续」而非阻断，降级后状态差异（如 `in-place-fallback` 标记 degraded）需人工感知，存在静默不完整执行的风险。

### 🟡 中

- **遗留待办注释残留 78 处**（源码内待办标记 grep 计数）：多在跨仓契约/平台端点尚未对齐处（如平台 API 边界），属预期内的待办，但缺少统一清单，易长期烂尾。
- **测试断言风格不统一**：约 514 个文件用 `node:assert`，但仍有部分老测试使用自定义 `assertEqual`/`assertThrows`，失败信息与可读性参差，尚未统一到共享 util。
- **verify 阶段退役后的命名残留**：阶段机已是 `brainstorm → plan → execute → archive`（`docs/sillyspec/file-lifecycle.md:53` 记载 verify 已删除），但 `src/verify-postcheck.js`（5203 行）及大量 `verify-*` 测试前缀仍在。该文件仍被 `src/flow.js`、`src/archive-delta.js`、`src/docs-check.js` 等复用（非死码），但「verify」命名与新四阶段心智不一致，检索与新人上手有误导成本。

### 🟢 低

- **`@deprecated` 标注 7 处**：旧 API 仍留在文件内未删，属渐进清理对象。
- **迁移兼容分支**：`src/db.js:107` 起保留 `.bak` 兼容回退、`src/migrate.js` 保留老结构迁移代码，向后兼容包袱可控但增加分支。

## 依赖风险

运行时依赖仅 7 个（`package.json` dependencies），整体轻量，选型主流、社区活跃，单点弃维护风险低；风险主要在「面窄但深」的间接约束：

### 🔴 高

- **无（未发现高危依赖）**。核心存储走 Node 内置 `node:sqlite`（`src/db-engine.js` 抽象），测试框架与 runner 零第三方，攻击面与供应链风险被显著压低。

### 🟡 中

- **Node 下限抬到 `>=22.13.0`**（`package.json` engines，node:sqlite 原生引擎要求），排除 LTS 18/20 用户群；CI 统一 Node 24（注释：Node 22 的内置模块 named exports 枚举不全），本地版本与 CI 版本需保持对齐，否则 `mock.module` 类测试会假红。
- **`@inquirer/prompts`（^7.10.1）/ `ora`（^9.3.0）大版本迭代较快**：交互与 spinner 属体验层，升级需回归交互路径；两者都只在 setup/交互命令使用，隔离面较好。
- **`chokidar`（^4.0）与 `ws`（^8.21.3）服务于 watcher / dashboard 旁路**：文件监听在 Windows 上的 inotify/fs 语义差异与文件锁是长期成本，测试环境需用 `SILLYSPEC_WATCHER=0` 逃生阀（见 TESTING）。
- **版本区间用 `^`**：有 `package-lock.json` 约束，但 CI 用 `npm ci` 锁定，本地偶发「先 `npm install` 漂移锁」需靠纪律避免。

### 🟢 低

- **`js-yaml`（^4.3.1）/ `open`（^10.1）/ `chalk`（^5.6.2）**：成熟稳定，升级风险低。
- **无 build/打包**：纯 ESM 直接发布，无 tree-shaking，主包体积与依赖直接成正比；`packages/dashboard/` 是独立子包预构建产物，不影响主 CLI。

## 架构债

### 🔴 高

- **归档 git add 目录级回退（已知遗留）**：归档收尾默认走窄化 pathspec `git add -- .sillyspec/changes/archive/<change>/`（`src/run/complete-handlers.js:653`），但当 `module-impact.md` 无「## 更新结果」表或读取失败时，**回退为目录级 `.sillyspec/docs/`**（`src/run/complete-handlers.js:725`，仅 warn 并提示用精确 pathspec）。在并行会话共享仓下，这会把同目录他人在途文件扫入共享暂存区——机制上未硬拦，靠 agent 提交纪律兜底。

### 🟡 中

- **docs/prompt 镜像是「源码 → md」手工同步**：唯一数据源是 `src/stages/*.js` + `src/run/prompt.js`，`docs/prompt/*.md` 为机械提取镜像（`docs/prompt/_extract.mjs` 头部说明）。改提示词必须「改源码 → 重跑 `_extract.mjs` → 逐字替换对应 md」，多一步手工环节即有漂移窗口；`docs/prompt/` 当前 11 个 md。
- **module-map 手工维护且不能重建**：`.sillyspec/docs/sillyspec/modules/_module-map.yaml` 头注明确「⚠️ 勿跑 modules rebuild --force——会清空本文件手动维护的 paths」；`test/check-syntax.mjs:151` 强制 `src/` 全覆盖，新文件漏录即 lint 红，但维护本身靠人工。
- **平台同步链路依赖外部 SillyHub 服务**：`src/sync.js` 2.7k 行的同步/审批逻辑与平台端点契约耦合，端点未对齐处只能本地降级；离线可完整运行，但双向协作体验受外部服务进度约束。
- **多 agent 并发协作陷阱面大**：暂存区夹带、幽灵变更复活、并行 archive 撞中途态等靠显式 pathspec / change 隔离 / ownership 守卫等机制 + agent 纪律共同约束，尚无单点硬保证。

### 🟢 低

- **状态时序债**：门禁快照、失败清单、runtime 产物多套生命周期并存，`runtime-paths.js` 的 state/temp 分层与黑名单清理已收敛大部分，历史命名（verify-runs 等）仍偶现于清理白/黑名单。
