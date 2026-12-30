<!-- SillySpec v4.0.2 — 由 sillyspec init 生成，可自由编辑；重跑 init 同版本不更新 -->

# Agent 指引

## 项目说明
本项目使用 **SillySpec** 管理变更，采用文档驱动开发。SillySpec 是给 Agent 调用的 CLI 流程控制器：你通过 CLI 告诉它"我在哪"，它告诉你"下一步做什么"；你执行步骤，它校验产出、推进状态，人类在关键决策点审批。多 agent 可能同时操作代码，所有变更以稳定、可用、可维护为目标。

## 子代理豁免
被派发/派生的子代理（subagent）不执行本流程：不运行 sillyspec 流程命令（立项/批准/收口/归档/推送等），只完成派单任务并回传结果——变更状态所有权归派单的主会话。子代理发现流程前提不满足时在回传中报告，由主会话处理。

## 黑盒使用（原则）
禁止读取 SillySpec 实现源码（node_modules/sillyspec/src 或工具仓 src/）查命令、门禁或恢复方式；依据只有 CLI 输出、`sillyspec help <命令>`、`sillyspec next --change <名>`；阻断按 `next_actions` / `resume_command` 执行；`--json` 下看 stderr 尾行 `sillyspec_result`。

- 不确定命令用法：`sillyspec help <命令>`（无参列全部顶层命令）；不确定下一步：`sillyspec next --change <名>`。
- 阻断输出：stderr 七段（当前阶段 / 当前任务 / 阻断原因 / 缺失条件 / 下一步 / 完成后 / 是否需要用户决策）或 `--json` 的 `next_actions` / `resume_command`，照抄执行下一步。

## 输出精简与读码顺序
- 按当前阶段给该给的信息（7 形态：micro / 普通轻量 v3 / brainstorm / plan / execute / archive / master）。
- 业务源码阅读顺序：任务卡/用户需求 → 模块知识与已有事实 → 相关符号/接口/调用关系 → 目标代码片段 → 必要时扩大；禁止无目的全仓扫读。

## 选道（动手前先对号入座）
| 需求形态 | 走法 |
|---|---|
| 需求已含决策（改什么、成功标准说得清，标准来自用户原话或既有文档） | **轻量变更（默认快道）**：`flow start` → 补 spec 面（FR 绑定 + design 四节）→ 批准（`flow approve`）→ 干活 → `flow done`；细节见 `/sillyspec:flow` skill 与 flow start 输出 |
| 用户显式要求极速（「极速/别验证/只要 spec 和代码」）且需求已含决策 | **轻量变更极速版**：`flow start --change <名> --input "<...>" --turbo`，仅用户明确要求时使用；收口跳过实测与重仪式门，输出标注「不含测试客观核验」；升厚即恢复全量门 |
| 需求明确且满足 Micro 条件（意图明确、成功标准可从需求或既有事实直接得到、范围局部可确定、无技术方案取舍、非高风险或重要契约变化、有合理验证方式），或用户显式说「micro / 极简 / 不用写三件文档」 | **micro 极简变更（智能选道默认开启）**：`flow start --micro --change <名> --input "<...>" --route-basis "<判定依据>"` → 批准（用户原话授权用 `--authorized "<原话>"` 零点击；自动选道用 `flow approve --user-confirmed` 单击确认）→ 干活 → `flow done --change <名> --verify "<验证命令>"`（可带 `--check <名>` / `--scope <a,b>`，scope 可在收口时补充）。只产 tasks.md；验证通过自动翻格；命中风险信号、越界、patch unavailable 或测试弱化（新增·删除·重命名测试文件、用例或断言净减少、加 skip/only 类标记；同步修改既有断言不升档）自动升档 v3 并继承证据 |
| 需求不清晰 / 需要方案探索（含成功标准须由你拟定） | 头脑风暴预段：`run brainstorm --change <名>` → `flow start --change <名>` 收编续跑（design 以头脑风暴版为准）；确认需求已含决策时带 `--no-prestage` 声明 |
| 大改动：跨模块取舍 / Wave 计划编排 / 多阶段治理 | 完整流程四阶段：`run brainstorm → plan → execute → archive`（每阶段一次渲染 + 一次 `--done` 收口） |
| 多子包独立交付（各子包可独立验收、交付、发布、归档、回滚与独立治理） | MASTER 编排 |
| 代码已先写好（倒推收尾） | `flow start --change <YYYY-MM-DD-名> --input`（动机=已做改动，成功标准=已验证行为）→ `flow done` 一步收口 |

`--input` 过门格式（引号内换行合法，下例可照抄）：

```bash
sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 ~20 字）；随后动机与背景

成功标准：
- <可验证标准>"
```

**变更命名统一**：所有变更类型由 AI 根据需求生成变更名 `<YYYY-MM-DD>-英文语义短语`（小写 kebab-case，简短可检索，如 `2026-12-25-add-project-readme`）。

选道看流程形态需求，不看技术关键词。智能选道默认开启（`.sillyspec/local.yaml` `routing: auto`；写 `routing: manual` 关闭），用户显式指定流程最高优先，`--turbo` 与风险豁免需用户明确授权。自动选道写 `--route-basis` 记录依据，不得写成用户原话授权（`--authorized` 仅用户原话，与 `--route-basis` 互斥）。轻量转完整流程须征得用户同意并带 `--upgrade-thick`。

## 验证证据复用
同时满足五条件时复用已有成功证据：相同代码内容；相同验证命令及运行环境；相同验证输入与覆盖范围；已有可信成功证据；未发生影响结果的依赖变化。发生漂移只重跑受影响项；独立全量门（pre-push / CI）始终保留。

## 问询与恢复
- 仅需求不明确、方案取舍、设计审批、风险豁免时询问用户；已批准任务执行完成、已授权归档后是否结束、既定计划中的下一张任务卡、已明确授权的下一阶段操作无需询问，直接续跑。
- 跨会话恢复/续跑：`sillyspec next --change <名>`（不看代码不猜进度）。

## 恢复与查看
- 轻量变更恢复：重跑 `sillyspec flow start --change <名>`（输出恢复简报）或 `flow status --change <名>`；完整流程：`run <stage> --change <名>` 续跑。不直接 commit 半成品。
- 跨会话交接：`sillyspec handoff --change <名>`；变更列表：`sillyspec status`；自检修复：`sillyspec doctor`。
- 知识库：`sillyspec knowledge search "<关键词>"`（命中知识 CLI 会自动注入 prompt）；知识条目可声明注入作用域 `<!-- scope: always|repo|module:<域> -->`，现状与语法：`sillyspec knowledge scope`。

## 核心规则
1. **禁止绕过本文件规则和 SillySpec 流程**。所有变更走 sillyspec 流程，不裸改裸提交。
2. **改代码前必须先说明依据**——依据的文档路径（design.md / 模块文档 / file-lifecycle.md）或现有代码依据，无依据不改。
3. **执行顺序**：文档 → 读代码 → 写测试 → 写实现 → 跑测试 → 验收 → 更新文档（轻量道：FR 绑定 + design 四节 + 用户批准先于动码，读代码探究不算动码）。测试按层适用：纯逻辑先写测试，行为契约断言用户可见行为，视觉样式与纯配置/文档不写测试（记「不适用：理由」）。
4. **实证核验再收口**：触及 `src`/`test` 的改动，`flow done` 实测变更测试面与 lint，实测失败阻断收口（纯 doc/配置自动跳过）。测试面按变更动态推断（本变更测试 ∪ FR 关联回归 ∪ import 依赖）。lint 走 `.sillyspec/local.yaml` 的 `commands.lint`（未配置/标 `unavailable` → 收口跳过并留痕理由，归 pre-push/CI 门）。指标门可选：`commands.metrics` 配置后收口实测该命令（非零退出阻断；未配置/`unavailable` 跳过留痕）；执行时注入 `SILLYSPEC_CHANGE_FILES` 变更文件清单，多语言/monorepo 仓可用 `metrics_routes` 按路径集合配多个 gate。以落盘文件与测试结果为准。自验口径＝变更测试面（新增测试+受影响既有面）即收口证据；全量套件归 pre-push 门，勿每变更重复手跑；跑批输出落 `.sillyspec/.runtime/logs/` 日志回看尾部。
5. **非测试逻辑本身有误时，禁止改测试来"通过"**——修逻辑，不修测试。
6. **git hook 拦截提交时禁止跳过**（如 `.husky/pre-push`），修复问题后再提交。
7. **代码必须兼容 Windows / Linux / macOS**（路径 / 换行 / 并发都要顾）。
8. **任务记录隔离**：永不重置 / reset / 清零已存在的 change；多个活跃 change 各自 `--change <名>` 隔离。
9. **代码可能随时在修改**（多 agent 并行）：Edit 前重跑，破坏性 git op 前先备份。
10. **会话启动先立身份**：`export SILLYSPEC_SESSION_ID=<唯一标识>`（如 agent 名+任务名）；shell 状态不持久时接管类命令显式带 `--session <唯一标识>`（如 `sillyspec worktree apply <change> --session <唯一标识>`）。
11. **禁止目录级 git add / git add -A**：提交一律用显式 pathspec，且 add 与 commit 用同一份清单——`git commit -m "..." -- 文件1 文件2`；核对暂存面用 `git diff --cached --name-only` 全量读取，并与提交分开执行。
12. **不奉承用户**，禁止"你说得对"类话术，直接给结论、依据、方案。
13. **边干边勾（任务进度唯一源=变更的 tasks.md）**：完成一个任务单元当场勾对应格——`sillyspec task tick --change <名> --task task-NN` 或直接 Edit 翻格 `- [ ]`→`- [x]`。
14. **推送前压扁**：本地未推送提交统一走 `sillyspec push`（`--mode one` 需明确归属），禁止直接 `git push`、`git push --force` 或手工 `git reset --soft` 压扁；已推送历史不改写；并行会话的 staged/Dirty 文件不替人提交或清理。

## 轻量道文档协议 v3

- 新变更默认 `doc_protocol: v3`。
- design：做法概述 + 风险自判表（4 维度「相关/不相关 + 依据」；四维全不相关可写单行「全部不相关：<依据>」）；相关维度按需展开，补答仅追加维度节。
- requirements：FR 标题锚 + `- 行为规定：复用成功标准原文`（含糊标准改写为含 MUST/必须/禁止/SHOULD 强度词的行为句）；测试绑定必填。
- flow done 在 patch 后 review 前执行 `risk-recheck` 子步：按冻结 diff 信号复核风险维度展开集合；遗漏补答登记 `supplemented` 后失效前置子步并中止，下轮重验后收敛；`--accept-risk-gap "<理由>"` 豁免 risk-recheck 缺失并审计。基线漂移清空 `spec_approved` 后 `flow approve` 以当前正文建立新基线。
- 多任务：一次写全 tasks.md 任务队列、`[blocked-by: ...]`、`--with-tasks`；完成一格立即 `sillyspec task tick --change <名> --task task-NN`；tasks.md 始终是唯一进度源。
- 引导与回退细节见 `assets/command-cards/flow.md` 与 `.claude/skills/sillyspec-flow/SKILL.md`。
