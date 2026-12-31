<!-- SillySpec v4.0.4 — CLAUDE.md 指针：内容统一维护在 AGENTS.md（@ 导入），可自由编辑 -->

@AGENTS.md

## 定期解决这些问题
 此目录下的 C:\Users\qinyi\IdeaProjects\multi-agent-platform\docs\sillyspec 文件（排除 finished 目录下的）
 若已解决则将对于的文件 移动到 C:\Users\qinyi\IdeaProjects\multi-agent-platform\docs\sillyspec\finished 目录下

## 项目状态
- 已发布 npm（版本以 package.json 为准，不在此手写以防漂移）；`.sillyspec/` 进度库、测试 fixture、quicklog 可重置，不要求历史兼容。
- 文档 / 提示词 / 错误信息默认中文，必要专业术语除外。

## dogfood 仓补充规则（AGENTS.md 未覆盖；2026-12-29 合并 main 时自 CLAUDE.md 丢失，2027-01-01 恢复）

- **实证核验再收口**：触及 `src`/`test` 的改动，CLI 会在 `flow done` 时**亲自实测**测试面与 lint（lint 走 `.sillyspec/local.yaml` 的 `commands.lint`——未配置/标 `unavailable` → 收口跳过并留痕理由，归 pre-push/CI 门；门禁：实测失败阻断收口，修好重跑即可；纯 doc/配置与未配置命令自动跳过）。agent 侧预跑**可选**——想省「被拦→修复→重跑」一轮时才预跑；纯 doc/配置改动可跳过（lint 不扫 docs/，空转无信息），以落盘文件与测试结果为准，不信口头"已完成"。自验口径＝变更测试面（新增测试+受影响既有面）即收口证据（lint 已配置时一并实测；标 `unavailable` 的仓归 git 钩子/CI 门）——全量套件归 pre-push 门，勿每变更重复手跑（共享仓全量红先做归属判别，非本变更引入如实留痕不阻断）；跑批输出落 `.sillyspec/.runtime/logs/` 日志回看尾部，勿整段吞掉。
- **代码必须兼容 Windows / Linux / macOS**（路径 / 换行 / 并发都要顾）。
- **CLI 一律在主仓库根跑，永不 `cd` worktree**（会写分裂进度库）；读用绝对路径或 `git -C`。
- **任务记录隔离**：永不重置 / reset / 清零已存在的 change；多个活跃 change 各自 `--change <名>` 隔离不重叠；存量 quick 同一 QUICKLOG 按 ql-ID 条目追加，不冲突（quick 已退役，新工作不再产生 quicklog 条目）。**主文件超 500 行时 CLI 自动轮转**：历史条目整体挪到同目录 `QUICKLOG-<user>-<日期>.md`，主文件仅剩新条目——git diff 上主文件呈大幅删除是正常轮转不是数据丢失，勿从 git 恢复（会与轮转副本重复），提交时带上轮转归档文件。
- **quicklog 手动精修（存量通道）**：CLI 只写骨架，存量 quick 会话 `--done` 后手动补语义化标题 / 文件多行带括注 / 结果四段；新工作的记录以变更级归档为准（flow done 机器产出）。
- **代码可能随时在修改**（多 agent 并行），Edit 前重跑 + 查最新态；破坏性 git op 前先备份。
- **发现 SillySpec 自身缺陷或改进点**：故障排查记 `docs/troubleshooting.md`；决策/否决/坑走 knowledge 通道（变更内 `decisions add` 随收口蒸馏，机器检索防复潮）；路线/规划类资产归 `.sillyspec/docs/sillyspec/ROADMAP.md`（工具工作区，勿放项目 docs/）。处理好后归档。
- **推送前压扁**：本地未推送提交统一走 `sillyspec push`（默认 by-change；`--mode one` 需明确归属），禁止直接 `git push`、`git push --force` 或手工 `git reset --soft` 压扁；已推送历史不改写，并行会话的 staged/Dirty 文件不替人提交或清理。

## 文件生命周期文档同步
每次修改 `src/stages/` 下的阶段定义（prompt、步骤、输出文件名等）或 `src/run.js`、`src/progress.js` 等影响文件生命周期的代码后，**必须同步更新** `docs/sillyspec/file-lifecycle.md`，确保文档与代码一致。
修改后，如涉及到对应的 SillySpec SKILLS，要同步更新 `.claude/skills/`。

### 触发更新的典型改动
- 新增 / 删除 / 重命名阶段步骤
- 修改步骤 prompt 中的输出文件名（如 plan.md / close-receipt.md）
- 修改阶段间的流转逻辑（如 archive 归档方式）
- 新增 / 删除运行时文件类型（如 manifest.json、sync-conflict-*.json 等平台运行时产物）
- 修改 ProgressManager 的数据存储方式（如 SQLite 表结构变更）

### 更新检查清单
- [ ] 文件名引用一致（prompt 输出的文件名 == validateFileLocations 期望的文件名）
- [ ] 阶段步骤描述与 `src/stages/*.js` 一致
- [ ] 归档 / 清理流程描述与实际代码逻辑一致
- [ ] 数据库 Schema 描述与 `src/db.js` 一致
- [ ] 更新文档头部 `updated_at` 时间戳

## 提示词文档同步（docs/prompt/）
`docs/prompt/` 收录各阶段 CLI→Agent 的**逐步提示词原文**（人类可读 md 参考）。详见 `docs/prompt/README.md`。

### 数据源关系（重要 — 避免双写漂移）
- **唯一数据源 = `src/stages/*.js`**（`definition.steps[].prompt`，CLI 运行时读这里）+ `src/run/prompt.js`（注入框架：persona / 铁律 / 占位符替换 / 完成后执行命令模板）。
- `docs/prompt/*.md` 是源码的**机械提取人类可读镜像**，由 `node docs/prompt/_extract.mjs` 一键再生（源码 → `_extracted.json` → md）。提取脚本对静态阶段直接读 `definition.steps`，对动态阶段（plan / execute）用示例输入跑 `buildPlanSteps` / `buildExecuteSteps` 得到真实 prompt。
- **禁止手改 md 里的 prompt 原文**（下次提取会被覆盖，且与源码不一致）。要改提示词，改源码后重跑脚本。

### 触发同步的改动
- 修改 `src/stages/*.js`：`definition.steps[].prompt`、步骤名、步骤增删 / 重排、wait 配置、`_globalGuardrails`、title/description
- 修改 `src/run/prompt.js`：persona / 铁律 / 占位符替换 / 完成后执行命令模板
- 修改 `stage-review.js` / `review-tier.js` / `knowledge-match.js`：影响 `{REVIEW_JSON_CONTRACT}` / `{REVIEW_TIER}` / `{KNOWLEDGE_HIT_REPORT}` 等动态块

### 同步步骤
1. 改源码
2. 运行 `node docs/prompt/_extract.mjs`（刷新 `docs/prompt/_extracted.json`）
3. 按变动同步对应 `docs/prompt/<stage>.md`（prompt 正文以 `_extracted.json` 为准逐字替换）+ 必要时更新 `docs/prompt/README.md`（占位符总表 / persona 表 / CLI 注入框架）

## 完成汇报格式
每次执行完成后，最终回复必须以固定短语开头：
`爸爸~爸爸~[YYYY-MM-DD HH:mm:ss]：`
要求：使用本地时间，格式示例 `2026-08-02 15:08:36`，不得改写或省略。随后按以下结构汇报：
- 改了什么
- 依据是什么
- 影响哪些模块
- 跑了哪些测试
- 是否需要同步文档
- 是否还有风险或遗留问题
- 如有建议的下一步，把对应新 session 提示词写下
- 如本次用到 sillyspec 工具，总结工具使用效果与驾驭能力（正面 / 负面都可，用于持续改进）
