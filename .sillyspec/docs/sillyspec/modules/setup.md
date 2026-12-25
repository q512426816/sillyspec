---
author: qinyi
created_at: 2026-06-01T09:05:00+08:00
updated_at: 2026-12-24T00:00:00+08:00
---

# setup
> 最后更新：2026-12-24
> 最近变更：2026-12-24-instruction-capability-sync（受管指引入口清单 `src/instruction-assets.js` 单源：`listInstructionAssets` 动态枚举 AGENTS.md 模板 / CLAUDE.md 指针 / `sillyspec-*` skills / 命令卡，`INSTRUCTION_TARGETS` 落点映射单源；四 writer 三态——skills 尾锚 `sillyspec-skill` 聚合 sha、CLAUDE.md 旧完整态迁移为指针 + 仓特定节、AGENTS.md 复用 4b-refresh、命令卡复用既有锚；退役检测在场即扫 + `--prune-retired` 备份后删；init 全量路径 skills 改手改保护（`--force-cards` 覆盖）；`--refresh-instructions` 扩为全入口；`.bak-v` 备份统一排除）/ ql-20260920-010-7a19（config-schema test_strategy desc 缺省语义更新——配了 modules: 块 → 缺省 module[v3.29.3 起收窄]，未配 → 缺省全量；无新键纯 note）/ 2026-09-19-span-risk-pattern-migration（config-schema ceremony 段 note 补 span 轴输入源表述——项目声明 _module-map.yaml 顶层 span_risk 段、无声明项目该维关闭不回退内置表；纯 note 同步无新 local 键）/ 2026-09-14-change-ownership-guards（config-schema 登记 live 键 change-ownership.heartbeat_minutes + local.yaml.example 注释段——所有者活跃心跳窗，reader=src/progress/change-registry.js 心跳窗解析）/ 2026-08-30 AGENTS.md 单源改造（init 指引注入：AGENTS.md 承载完整模板、CLAUDE.md 退化为 @AGENTS.md 指针，codex 与 claude 共用注入器）/ 2026-08-23-adopt-harness-practices（test_strategy 枚举扩 skip/evidence-auto + 新 live 键 decisions.behind_threshold）/ 2026-08-16-scan-docs-reconcile（config-schema/local-detect 补录归属；migrate.js 归属已划 migration 卡）
> R7 注记：2026-09-22-r7-protocol-surgery（config-schema 新增 flow 段三键：flow.mode thin|legacy / flow.edit_ratio_threshold / flow.edit_ratio_enforcement；local.yaml.example 同步）
> burst 注记：2026-09-22-stage-burst-fold（flow.mode desc 缺省语义更新：legacy（缺省——翻回，flow 族实验通道）/thin 显式开启薄跑道；无新键纯 desc 同步）
> 模块路径：src/init.js, src/setup.js, src/config-schema.js, src/local-detect.js（migrate.js 归 migration 卡）

## 职责
项目初始化、工具配置安装和文档迁移 — 负责 SillySpec 的首次设置和环境准备。

## 当前设计

setup 模块由三个文件组成，分别处理 SillySpec 生命周期的不同阶段：

**init.js** 是项目初始化入口，由 `cmdInit()`、`injectAgentsInstructions()`、`injectClaudePointer()` 和 `getVersion()` 组成。cmdInit 负责在目标项目中创建 `.sillyspec/` 目录结构，检测用户使用的 AI 工具（claude/cursor/openclaw/codex/gemini/opencode），通过交互式 inquirer 选择工具，复制对应的 skills 和配置文件。指令注入采用 AGENTS.md 单源方案（2026-08-30）：`injectAgentsInstructions` 为 AGENTS.md 注入完整指引模板（templates/agents-instruction.md，版本感知幂等三态四分支 + codex 老安装 `## SillySpec` 旧段迁移），claude/codex 共用；`injectClaudePointer` 为 Claude Code 写 CLAUDE.md 薄指针（`@AGENTS.md` 导入行）；gemini/opencode 维持各自文件的小段追加（GEMINI.md/INSTRUCTIONS.md）。getVersion 从 package.json 读取版本号。

**setup.js** 负责工具运行时的 MCP（Model Context Protocol）服务器配置和全局工具安装。cmdSetup 函数扫描可用的配置路径（Claude Code、Cursor 等），检测已安装的 MCP 工具，提供交互式安装界面。它管理三类工具：MCP_TOOLS（MCP 服务器）、DB_MCP_TOOLS（数据库相关 MCP）、GLOBAL_TOOLS（全局 CLI 工具）。

**migrate.js** 提供文档迁移功能，migrateDocs 函数处理旧版本 SillySpec 的文档结构迁移，包括项目配置 YAML → SQLite、代码库文档、知识库文档、快速日志等格式的转换。

**config-schema.js** 是 local.yaml 配置键的单一数据源（LOCAL_YAML_SCHEMA 集中全部已知键 + 生效状态 + 读取点），供 `sillyspec config schema`（人类可读树 / --json 机读）打印与 `sillyspec init` 调 renderExample() 落盘脱敏 local.yaml.example。2026-08-23 起 test_strategy 枚举扩 skip / evidence-auto（`src/config-schema.js:120`，D-005@v2：skip=真跳过不回退全量、verify 输出显式标注留审计痕迹；evidence-auto=按变更 module-impact.md 影响面推荐检查组合，缺失/不可解析降级 module 并注记；full/module 语义不变），
新增 live 键 `decisions.behind_threshold`（`src/config-schema.js:292`，决策 behind 复核阈值缺省 10，reader 为 `readDecisionRulesConfig` src/docs-check.js）；renderExample 落盘段与示例注释同步扩。

2026-09-14-change-ownership-guards 新增 live 键 `change-ownership.heartbeat_minutes`（`src/config-schema.js`，optional integer，缺省 15）——change 所有权活跃心跳窗口（分钟）：owner 非本会话且 last_active 距今在窗口内 → 拒绝接管类操作（`--takeover` 显式接管）；窗口外 → 放行并自动接管。reader 为 `resolveHeartbeatMs`（src/progress/change-registry.js 模块私有，唯一消费方 `assertChangeOwnership` 的心跳窗缺省解析——定向行扫描不引 YAML 依赖；值非正整数（含 0）回落缺省，防误配把活跃窗清零废掉护栏）；判级语义与接线见 progress / runtime / cli-entry 卡。`renderExample()` 落 local.yaml.example 注释段同步。

2026-09-19-span-risk-pattern-migration：ceremony 段 note 补 span 轴路径模式输入源表述（项目声明 `_module-map.yaml` 顶层 `span_risk` 段，装载 src/span-risk-surface.js；无声明项目该维关闭不回退内置表）——纯 note 文本同步，无新 local 键（span 轴 token 集无逐机覆盖语义，不设 blast_surfaces 式覆盖键）。

**local-detect.js** 是纯 fs 项目类型嗅探（detectLocalYaml）：不 spawn 子进程、不耗 token，几秒完成项目类型判定；只返回数据结构不写盘（create/gate 无需为此跑完整 scan），落盘由 CLI 路由 / scan.js 调用方负责。

## 对外接口（表格）

### src/init.js
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `getVersion()` | 从 package.json 读取 SillySpec 版本号 | — |
| `cmdInit(projectDir, options?)` | 初始化项目 — 创建目录结构、安装 skills | `projectDir, {tools?, subprojects?}` |
| `injectAgentsInstructions(projectDir)` | AGENTS.md 注入完整指引（版本感知幂等 + 旧段迁移），claude/codex 共用 | `projectDir` |
| `injectClaudePointer(projectDir)` | CLAUDE.md 写 `@AGENTS.md` 导入指针（薄文件；指针态按独占行 `@AGENTS.md` 判定） | `projectDir` |

### src/instruction-assets.js（2026-12-24-instruction-capability-sync，Layer 0 叶模块）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `INSTRUCTION_TARGETS` | 工具 → 落点目录映射单源（skill：claude/codex/openclaw/opencode/zcode；card：zcode/claude）——init.js 与 command-cards.js 从此 import | — |
| `listInstructionAssets({ packageRoot? })` | readdirSync 动态枚举包内四类受管资产，跳过 `.bak-v` | `packageRoot` 缺省包根 |
| `skillTreeSha(dir)` | skill 目录聚合 sha（剥 SKILL.md 尾锚、目录全部 .md、相对路径排序、CRLF 归一） | `dir` |
| `syncSkill({ projectDir, tool, asset, version, force, copyDir })` | skills 三态 writer（source==target 零写 / 无锚整目录备份后覆盖 / 有锚即算 sha：手改跳过、完好更新或 no-op） | `copyDir` 注入（init.js 的 copyDirSync） |
| `syncPointer({ projectDir, version, refresh, templatePath })` | CLAUDE.md：写指针 / 追加受管块 / 刷版本号 / legacy-full 备份后迁移 | — |
| `detectRetired({ projectDir })` / `pruneRetiredItem(path)` | 退役检测（落点在场即扫）/ 备份后删除（失败留痕不抛） | — |
| `refreshInstructionAssets({...})` | 刷新引擎：遍历清单调 writer → 退役检测 → 可选 prune；AGENTS.md 与命令卡经注入函数复用既有实现 | `tools, pruneRetired, noSkills, force, copyDir, injectAgents, injectCommandCards` |

### src/setup.js
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `cmdSetup(dir, options?)` | 配置工具 — 安装 MCP 服务器、全局工具 | `dir, options?` |

### src/migrate.js
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `migrateDocs(projectDir)` | 迁移旧版本文档到新结构 | `projectDir` |

## 关键数据流

1. **初始化流**: cmdInit → 检测/选择工具 → 创建 .sillyspec/ 目录 → 注入指令文件（AGENTS.md 完整指引 + CLAUDE.md 指针 / GEMINI.md / INSTRUCTIONS.md）→ 复制 skills → 生成配置 → 写入 .gitignore
2. **工具配置流**: cmdSetup → 扫描 MCP_CONFIG_PATHS → 检测已安装工具 → 交互选择 → 写入 MCP 配置文件
3. **迁移流**: migrateDocs → 读取旧格式文件 → 转换 → 写入新位置

## 设计决策（表格）

| 决策 | 原因 | 替代方案 |
|------|------|----------|
| 交互式工具选择（inquirer） | 用户环境多样，需灵活选择 | 自动检测 |
| VALID_TOOLS 硬编码列表 | 工具类型固定，可控 | 插件式注册 |
| MCP 配置路径按工具分开存储 | 不同工具有不同的配置文件位置 | 统一配置文件 |
| skills 按工具名子目录组织 | 各工具的 skill 格式不同 | 通用 skill 格式 |
| 迁移函数独立文件 | 迁移是一次性操作，与初始化逻辑解耦 | 内联到 init |

## 依赖关系
- 内部依赖：src/progress.js（ProgressManager，用于 init 中的数据库初始化）
- 外部依赖：@inquirer/prompts（checkbox, confirm, input）、chalk、ora、fs、path、child_process、url

## 注意事项
- VALID_TOOLS 和 TOOL_LABELS 必须同步维护
- cmdInit 支持 subprojects 参数，可为 monorepo 项目批量初始化
- setup.js 中的 MCP_CONFIG_PATHS 包含了各工具的配置文件路径（如 Claude 的 .claude/settings.json）
- migrate.js 假设旧格式目录结构存在，需在调用前检查
- getVersion 依赖 package.json 位置（通过 fileURLToPath 定位）

## 变更索引（表格，初始为空）
| 日期 | 变更名 | 摘要 |
|------|--------|------|
| 2026-08-19 | ql-20260819-015-65fa | init.js 子项目 repo 探测的 git remote get-url 改 execFileSync（去 shell 注入面） |
| 2026-09-14 | 2026-09-14-change-ownership-guards | config-schema.js 登记 live 键 `change-ownership.heartbeat_minutes`（optional integer，缺省 15；reader=src/progress/change-registry.js `resolveHeartbeatMs`）+ local.yaml.example 注释段（task-01） |
| 2026-09-19 | 2026-09-19-span-risk-pattern-migration | config-schema.js ceremony 段 note 补 span 轴路径模式输入源表述（项目声明 _module-map.yaml 顶层 span_risk 段、无声明项目该维关闭不回退内置表；无新 local 键） |

## 配置键注记（2026-09-27-gate-docs-cleanup）

- local.yaml 新增两枚分级门键（均 warn 默认、error 升阻断、off 关闭，缺席向后兼容）：
  `ui_visual_gate`（UI 视觉证据门，读取方 src/ui-visual.js readUiVisualGate）；
  `hunk_gate`（提交面行级归属门，读取方 src/hunk-attribution.js readHunkGate——error 档未归因与跨变更竞争阻断、在途残留恒警告）。
