# SillySpec 各阶段 CLI → Agent 提示词参考

本目录收录 SillySpec 每个阶段（stage）下、CLI 输出给 Agent 的**逐步提示词原文**，供后续编写/调整阶段 prompt 时对照参考。

> **数据保真**：所有 prompt 由 `docs/prompt/_extract.mjs` 机械提取自 `src/stages/*.js` 的运行时 `definition`（动态阶段 plan/execute 由 `buildPlanSteps`/`buildExecuteSteps` 用示例输入跑出真实步骤），落地为 `_extracted.json`。各 `<stage>.md` 的 prompt 正文与该 JSON 逐字一致，未经任何人工改写。

---

## 阶段总览

| 阶段 | 标题 | 类型 | 步骤数 | persona | 源文件 |
|---|---|---|---|---|---|
| [brainstorm](./brainstorm.md) | 头脑风暴 | 主流程 | 8 | 资深架构师 | `src/stages/brainstorm.js` |
| [plan](./plan.md) | 实现计划 | 主流程 | 5（动态） | 技术项目经理 | `src/stages/plan.js` |
| [execute](./execute.md) | 波次执行 | 主流程 | 12（动态） | 高级工程师 | `src/stages/execute.js` |
| [scan](./scan.md) | 项目扫描 | 辅助 | 11 | — | `src/stages/scan.js` |
| [quick](./quick.md) | 快速任务（通道已退役 v3.30.0——仅存量会话收尾，新工作走 flow start） | 辅助 | 3 | 全栈老兵 | `src/stages/quick.js` |
| [explore](./explore.md) | 自由探索 | 辅助 | 1 | 技术探索伙伴 | `src/stages/explore.js` |
| [archive](./archive.md) | 归档 | 辅助 | 6 | — | `src/stages/archive.js` |
| [status](./status.md) | 项目快照 | 辅助 | 3 | — | `src/stages/status.js` |
| [doctor](./doctor.md) | 自检 | 辅助 | 6 | — | `src/stages/doctor.js` |

> 主流程阶段（brainstorm → plan → execute → archive，verify 已退役）通过 `sillyspec run <stage>` 推进，有进度状态机。
> 辅助阶段（scan/quick/explore/archive/status/doctor）在 `stages/index.js` 标记 `auxiliary: true`，无活跃变更时也可执行。

---

## CLI 注入框架（`src/run/prompt.js` 的 `outputStep`）

Agent 每个 step 实际收到的提示词**不只有 prompt 正文**。`outputStep` 在 `console.log(step.prompt)` 前后会注入下列内容。各 `<stage>.md` 只展示 prompt 正文；以下注入项为所有阶段共有，在此统一说明。

### 输出顺序（每个 step）

1. **header 块**（`` --- `` 包裹）
   ```
   ---
   stage: <stageName>
   step: <i+1>/<total>
   stepName: <step.name>
   project: <projectName>
   change: <changeName>          # 有变更时
   changeDir: <changeDir>        # 有变更时
   ---
   ```
2. **persona**（仅 step 0 注入）— 见下表。
3. **全局护栏 `_globalGuardrails`**（当前无阶段声明——原 verify 护栏随阶段退役）。
4. **模块上下文**（仅 brainstorm / plan / execute）— 基于 `_module-map.yaml` 匹配任务命中的模块，注入 `### 📦 模块上下文` 段（模块职责/风险等级/核心文件/依赖）。
5. **修订上下文**（仅 revision 模式）— `### 🔄 Revision Context`，提示已有产物需更新而非重建。
6. **平台模式 directives**（仅平台模式 `platformOpts.specRoot`）— 路径约束 / Write 工具规则 / workflow yaml 占位符映射；scan 阶段每步注入，其余仅**首个 agent 可见步**（`firstRenderableIdx`——step0 为 noAI 时顺延，2026-09-07 起）。
7. **scanProfile directives**（仅 scan）— 子代理上限 / 文档上限约束。
8. **prompt 正文** — `step.prompt` 经 `resolvePromptIncludes`（拉 `{{include: name}}` 外部片段）+ 占位符替换（见下表）后的文本。
9. **本阶段历史用户回答**（有已记录的等待回答时）— `### 📜 本阶段历史用户回答（进度库回放，跨会话恢复用）`：整阶段各步骤累积的用户等待回答（含多轮与对应问题），由 `collectStageWaitHistory(progress, stageName)` 从进度库 `steps.wait_answers` 聚合。坑 stage-wait-history-not-replayed：此前新会话 `run <stage>` 续跑不回放历史回答，agent 只能重问已答过的问题。
10. **上一步用户回答**（仅 `--continue --answer`）— `### 📩 上一步用户回答`。
11. **完成契约**（仅 step 0）— `renderStageContract(stageName)`，从 `stage-contract-spec.js` 渲染的「该阶段机械校验通过条件」（事前预知 == 事后校验）。
12. **铁律**（仅 step 0）— 见下。
13. **路径与平台规则**（step 1+，有 changeName 或平台模式时）— 安全关键，每步提醒。
14. **完成后执行** — 根据 step 的 wait 配置，输出提问方式指引（AskUserQuestion 优先；auto 模式除外）+ `--done --answer` 合并式 / `--wait` 挂起 / `--done` 命令模板。

### persona 表（逐字，仅 step 0 注入）

> 源：`src/run/prompt.js` `personas` 对象。只对 brainstorm / plan / execute / quick / explore 这 5 个阶段注入（verify 已退役）。

| 阶段 | persona 文案 |
|---|---|
| brainstorm | `### 🎯 你的角色：资深架构师`<br>你是一位有 15 年经验的系统架构师。先理解业务本质，再设计技术方案。决策附理由，方案列 trade-off。不确定就说不确定，不猜。 |
| plan | `### 📋 你的角色：技术项目经理`<br>你是一位经验丰富的技术项目经理。任务拆解粒度均匀，依赖关系明确。每个任务有完成标准，Wave 间有依赖说明。条理清晰，不做模糊描述。 |
| execute | `### 💻 你的角色：高级工程师`<br>你是一位严谨的高级工程师。先读规范再写代码，严格遵循 CONVENTIONS.md 和 plan.md。**你不是设计师，是执行者——按 plan 搬砖，禁止发散思维。** 发现 plan 不合理就停下来反馈，不要自己改方案。代码有清晰职责划分，边界处理完善。少说多做，遇到规范冲突优先问。 |
| quick | `### 💻 你的角色：全栈老兵`<br>你是一位实战经验丰富的全栈工程师。不纠结架构和流程，理解需求就直接干。不确定的地方先问清楚再动手，先读后写，改完就收。问题排查思路开阔，前端报错不一定是前端问题——可能是后端数据、浏览器兼容、甚至设备硬件。解决方案实用接地气，用户描述有误敢于直接指出。 |
| explore | `### 🧭 你的角色：技术探索伙伴`<br>你帮助用户澄清问题、调查代码库、比较方案和暴露风险。探索阶段不写实现代码，不安装依赖，不把讨论强行推进成开发。 |

### 通用铁律（仅 step 0 注入，逐字）

> 源：`src/run/prompt.js` `outputStep` 铁律注入段（约 L540-548）。正向化：否定式（不得/不要）改正向指令 + 理由附着，弱模型遵从度更高。

- 文档优先：代码产出必须先有对应的设计/规范文档支撑。
- 聚焦本步骤：只执行本步骤描述的操作并完整做完；自行扩展或跳步会破坏状态机推进，后续步骤再做后续事。
- 已完成步骤视为只读：需修订用 `sillyspec run <stage> --reopen --from-step N` 回退重做，直接回头改会让进度记录与产物脱节。
- CLI 子命令以本 prompt 或上一条 `--done` 输出的字面为准；不确定时停下问用户，猜测命令会让状态机推进到错误位置。
- 本步骤产物落盘后立即执行 prompt 末尾的 `--done`：CLI 据此校验产出并推进状态机；不跑则进度永远停在本步。
- 变更目录改名用 `sillyspec change-rename <旧名> <新名>`：mv/rename 会漏改进度库引用，导致变更失联。
- 文档类型文件（.md/.yaml/.json 等）头部必须包含 author（git 用户名）和 created_at（精确到秒）
- 执行构建/测试前必须先读 local.yaml，优先使用其中配置的命令、路径和环境变量；未配置时才使用默认值
- **黑盒使用**（2026-12-25 起文案单源 `src/output-slim.js` hardRuleLines，prompt.js 渲染注入）：禁止读取 SillySpec 实现源码（node_modules/sillyspec/src 或工具仓 src/）查命令、门禁或恢复方式；依据只有 CLI 输出、`sillyspec help <命令>`、`sillyspec next --change <名>`；阻断按 `next_actions` / `resume_command` 执行；`--json` 下看 stderr 尾行 `sillyspec_result`。
- **验证证据复用**：相同代码内容 / 相同验证命令及运行环境 / 相同验证输入与覆盖范围 / 已有可信成功证据 / 未发生影响结果的依赖变化 五条件全部成立时才复用已有成功证据；发生漂移只重跑受影响项；独立全量门（pre-push / CI）始终保留。
- **输出精简与读码顺序**（`stageOutputHint(stageName)` 收真实阶段键；铁律分栏：九条硬规则全阶段恒在，阶段栏 `stageRuleLines(stage)` brainstorm=骨架命令 / plan=骨架命令+输出纪律 / execute·archive=local.yaml 构建+验证复用+输出纪律；2026-12-25 返修）：按当前阶段给该给的信息；业务源码阅读顺序：任务卡/用户需求 → 模块知识与已有事实 → 相关符号/接口/调用关系 → 目标代码片段 → 必要时扩大；禁止无目的全仓扫读。
- **问询与恢复**：仅需求不明确/方案取舍/设计审批/风险豁免才询问；已批准任务完成、已授权归档后是否结束、既定计划下一张任务卡、已明确授权下一阶段操作无需询问；跨会话恢复跑 `sillyspec next --change <名>`。

### 完成后执行命令模板（根据 wait 配置；2026-11-14-wait-ask-tool-and-selfcheck-output 起含提问方式指引，auto 模式除外）

`outputStep` 在每个 step 末尾输出提问方式指引（非 auto 模式）+ 下列之一：

- **`requiresWait: true`**（必须等待用户）：
  ```
  提问方式：优先用 harness 的交互询问工具（Claude Code 即 AskUserQuestion）把「<waitReason>」与候选项（<waitOptions，" / " 连接>）呈现给用户等其选择/作答——不要只发纯文字问题；拿到回答后逐字带入 --answer 按下方主路径收口。harness 无询问工具时才退回纯文字提问。
  本步骤需要用户决策——主路径一步合并完成（--answer 自动补全 wait 状态，省 2 次 CLI 往返）：
  sillyspec run <stage> --done --answer "用户回答" --change <change> --output "你的摘要"

  若用户暂不可达需先挂起：
  sillyspec run <stage> --wait --reason "<waitReason>" --options "<waitOptions 逗号分隔>" --change <change> --output "你的问题/方案摘要"
  （挂起后拿到回答，仍用上方一步合并命令收口——无需 --continue 单独解等待）
  ```
- **`conditionalWait` / 检测到 WAIT 指令**：先给提问方式指引 + 合并式分支（"如果需要用户决策（选择方案/确认设计等），优先用 harness 交互询问工具（Claude Code 即 AskUserQuestion）呈现问题与选项提问，拿到回答后一步完成（--answer 自动补全 wait 状态）"），再给 `--done` 分支（"如果不需要用户决策，正常完成"）。
- **普通步骤**：直接
  ```
  sillyspec run <stage> --done --change <change> --input "用户原始需求/反馈" --output "你的摘要"
  ```

---

## 占位符总表

prompt 正文中出现的占位符，运行时由 `outputStep` 替换。下表为完整映射（源：`src/run/prompt.js`）。

### 标量占位符（`<xxx>` 形式，全局替换）

| 占位符 | 替换为 | 出现阶段 |
|---|---|---|
| `<project>` | 当前项目名（`basename(cwd)` 或 db 项目名） | brainstorm / plan / execute / scan / quick / archive / status / doctor / explore |
| `<git-user>` | `git config user.name`（失败为 `unknown`） | brainstorm / quick / plan(TaskCard) |
| `<now-datetime>` | `YYYY-MM-DD HH:MM:SS`（执行时刻） | brainstorm / scan / plan(TaskCard) |
| `<now-timestamp>` | `YYYYMMDD-HHMMSS` | （预留，prompt 未直接引用） |
| `<now-date>` | `YYYY-MM-DD` | （预留） |
| `<change-name>` | 当前变更名（如 `2026-05-13-user-auth`） | brainstorm / execute / archive / explore |
| `<quick-session-id>` | quick 会话 ID（= changeName = `quick-<uuid8>`） | quick |
| `<quicklog-id>` | 从 `.runtime/quick-sessions/<sessionId>/guard.json` 读 `quicklogId`（未分配则 `(未分配)`） | quick |
| `<linked-changes>` | 从 guard.json 读关联变更列表（无则 `（无）`） | quick |

### 路径根占位符（`{XXX}` 形式，`applyRootPlaceholders` 替换）

| 占位符 | 常规模式替换为 | 平台模式替换为 | 出现阶段 |
|---|---|---|---|
| `{SPEC_ROOT}` | `platformOpts.specDriftAnchor \|\| cwd/.sillyspec`（worktree 漂移时锚定主仓 specBase，2026-08-13 修 execute review.json 提示路径分裂；`resolvePromptSpecBase` 统一解析） | `platformOpts.specRoot` | 多阶段 |
| `{DOCS_ROOT}` | `cwd/.sillyspec/docs/<project>` | `specRoot/docs/<project>` | scan |
| `{PROJECTS_ROOT}` | `cwd/.sillyspec/projects` | `specRoot/projects` | scan |
| `{WORKFLOWS_ROOT}` | `cwd/.sillyspec/workflows` | `specRoot/workflows` | scan |
| `{KNOWLEDGE_ROOT}` | `cwd/.sillyspec/knowledge` | `specRoot/knowledge` | scan |

### 动态块占位符（运行时生成的大段内容）

| 占位符 | 替换为 | 出现阶段 |
|---|---|---|
| `{KNOWLEDGE_HIT_REPORT}` | 命中时＝`matchKnowledge()` 命中知识段（基于 changeName + plan.md 任务名匹配 `knowledge/` 目录条目，top-3 文件正文注入）；零命中时＝既有 `Status: no matches` 报告；`knowledge/glossary.md` 在场时两态均在尾部追加「📖 词汇基准」段（词汇旁路，不经命中匹配、不占 top-3，零命中也注入）。同时落盘 `.runtime/knowledge-hit-report.json` | execute（确认执行范围步） |
| `{DECISION_HITS}` | 决策防复潮注入（`run/prompt.js` outputStep，brainstorm 专属）：`matchKnowledge()` 的 `decisionHits` 命中 `knowledge/INDEX.md` `## Decisions` 路由的 **rejected** 条目时渲染「否决决策提示」段（ID/标题/否决理由/复潮条件，提示勿重新提出已否决方案）；无命中替换为空串零输出。注入结果同步落盘 `.runtime/decision-hits.json`（与 KNOWLEDGE_HIT_REPORT 落盘同口径） | brainstorm（Step 2 加载项目上下文，knowledge 路由说明行内） |
| `{SCAN_STALENESS}` | scan 基线漂移事实注入（brainstorm 专属）：`scan-staleness.js` 的 `computeScanStaleness()` 算出 scan 文档 source_commit vs HEAD 的漂移事实，注入一行 `[docs-debt]` 提示；无 scan 文档（绿地）注入「跳过判定」；全降级不抛 | brainstorm（Step 2 加载项目上下文，读 scan 文档前） |
| `{CAPABILITY_FACTS}` | 运行时能力事实注入（brainstorm 专属，易变不入静态指纹）：`runtime-capability-facts.js` 的 `readFacts()` + `renderFacts()` 区分工具按任务跨仓能力、项目侧权威注册来源（仅规范侧可见单列不探测、拒读标未知不回退）及只读目录元数据检查（写权限恒未核验）；burst 合并渲染在同次内共享惰性观察上下文只读一次；异常降级受控未知行不阻断 | brainstorm（Step 2 早期规模筛查前、Step 3 需求范围评估） |
| `{DELIVERY_BOUNDARY}` | 交付边界只读快照（易变不入静态指纹，渲染严格零写盘）：`run/prompt.js` 的 `renderDeliveryBoundaryBlock()` 读取在场 `delivery-proposal.json` / `delivery-boundary.json`（`delivery-boundary.js` + `delivery-canonical.js`）渲染提案/账本摘要、pendingQuestion 受控选项（按问题类型：`approve:<questionId>:<revision>:<digest8>` / 「不拆」或「拒绝修订」；整段精确匹配才授权）、提案实时摘要与挂起摘要失配提示；无提案且无账本 → 空串；pendingQuestion 绑定本步但模板无本占位符时由 `outputStep` 尾部追加（渲染/恢复可见，挂起与裁决消费只在 `run/complete.js` 回答路径）；账本/提案损坏 → 渲染显式阻断提示 | brainstorm（Step 2 交付边界前置核对、Step 3 需求范围评估）及 plan/execute 绑定 pendingQuestion 的步骤（自动尾部追加） |
| `{EXECUTE_RUN_ID}` | 当前 execute run 的固定 ID（从 `.runtime/current-execute-run-id-<change>` 读，无则 `generateExecuteRunId()` 生成并落盘） | execute（每个 Wave 执行步，用于 task review.json 路径） |
| `{MODULE_RESOLVE_TABLE}` | 模块卡分级表注入（execute 专属）：`module-resolve.js` 的 `renderModuleResolveTable()`——tasks 卡 allowed_paths × 全部 `_module-map.yaml` 跨层最长前缀匹配（子项目细卡优先于根层大卡），供「加载上下文」步按需读卡控 token；无 map 时渲染跳过提示，占位符恒被替换 | execute（加载上下文步） |
| `{DOCS_DEBT}` | docs-debt 模块文档欠账事实注入（execute 专属）：`docs-debt.js` 的 `computeDocsDebt()`（worktree 根 git status+diff baseline..HEAD 并集 × module-map）产出 facts；空 facts 替换为空串（无债零输出，无残留占位符）；全降级不抛 | execute（每个 Wave 执行步） |
| `{REVIEW_TIER}` | 审查分级：`self`（当前 agent 自审）或 `independent`（强制独立子代理 + review.json）+ 仪式档位注入（S0-S3 菜单块，`renderCeremonyTierInjection`）。由 `review-tier.js` 的 `classifyReviewTier` 委托 `ceremony-tier.js` 定价（三轴取封顶；plan_level 仅编排不再独自决定 independent，2026-09-18-ceremony-risk-pricing） | brainstorm / plan / execute 的 review 步 |
| `{REVIEW_TIER_REASON}` | 分级理由文案（如 `变更文件 3 ≤ 3` 或 `plan_level=none...`） | 同上 |
| `{REVIEW_HOST_GUIDANCE}` | 评审指引宿主能力四支分流（2026-12-30-master-status-consistency / D-009@v2，`stage-review.js` 的 `renderReviewHostGuidance(env)`）：① `SILLYSPEC_MANAGED_CHILD=1` 受管会话 → 必须同步等待（禁止 run_in_background）；② `SILLYSPEC_BG_TASK_AWARE=1` → 可用后台；③ 宿主自识别（`CLAUDECODE`/`CLAUDE_CODE_ENTRYPOINT` 在场）→ 保留既有后台能力；④ 无信号 → 缺省同步等待（fail-safe） | brainstorm（Design Grill 交叉审查步） |
| `{STAGE_REVIEW_RUN_ID}` | stage review 运行 ID（从 `.runtime/current-stage-review-run-id-<stage>(-<change>)` 读，无则 `generateStageReviewRunId()` 生成并落盘；注入到 `{REVIEW_JSON_CONTRACT}` 的路径内，保证 prompt 注入的 ID == Stage Review Gate 读取的 ID） | 同上（经契约块内嵌） |
| `{REVIEW_JSON_CONTRACT}` | `stage-review.js` 的 `renderReviewJsonContract()` 产出的 review.json 产物契约 markdown：含 schema（schemaVersion=1、reviewType、verdicts∈pass/fail/cannot_verify、reviewedFiles、docHash）、完整示例、docHash 算法（主审查文档 sha256）。各阶段主审查文档：brainstorm/execute→design.md，plan→plan.md，propose→proposal.md | 同上 |
| `{REVIEW_SCHEMA_VERSION}` | task review.json 示例模板用，替换为 CLI 当前 `REVIEW_SCHEMA_VERSION` 常量值（`src/task-review.js`，现=1）。避免 agent 照抄 design 目标版本（1→2）与 CLI 写侧常量漂移；升 v2 时随常量走，prompt 自动跟。与 `{REVIEW_JSON_CONTRACT}` 内 schemaVersion 同源（均取自该常量） | execute（task review 示例模板） |
| `{TASK_COMPLETION_REPORT}` | `task-review.js` 的 `summarizeTaskCompletion({changeDir, runtimeRoot, changeName})` 产出的客观完成度报告：以 execute run 的 review.json verdict（specVerdict+qualityVerdict 均≠fail 视为完成）为准，替代 plan.md checkbox（依赖 autoCheckPlanFromReviews 回填，断裂时失真）；无 runId marker 时降级 checkbox 统计 + 标注 source | archive（Step 1 任务完成度检查） |
| `{WORKTREE_BASELINE_INFO}` | `run/prompt.js` 注入的 worktree 基线锚点：变更 worktree 分支名 + 真实基点（git merge-base）+「勿用主仓 HEAD 当基点」警示（主仓在 execute 期间被并行推进时，用错基点会把别人的演进误判为越权改动）。分支/meta 不可读时降级自查指引，占位符绝不残留 | verify（Step 2 加载规范并锚定） |
| `{EVIDENCE_AUTO_RECOMMENDATION}` | evidence-auto 推荐注入（`run/prompt.js` outputStep，原 verify 专属）：`verify-postcheck.js` 的 `resolveTestStrategy({yamlText, changeDir})` 按 local.yaml `test_strategy` 与变更文件解析出的 `evidence_auto_recommendation.summary`（含推荐理由、降级注记与「可在 verify-result.md 否决并改跑全量」路径——prompt 时点注入供 agent 预知并否决，与 --done 事后对账闭环）。仅 `test_strategy: evidence-auto` 且推荐非空时渲染；full/module/skip/未配置替换为空串；fail-soft：读取/解析异常降级单行说明不抛 | verify（运行测试和质量扫描步） |
| `{LOCAL_COMMANDS}` | 构建命令注入（2026-09-07 注入缺口批次）：local.yaml `commands:` 段原文（块级缩进扫描到下一顶层 key 止）；local.yaml 缺失/无 commands 段 → `sillyspec local detect` 指引文案。fail-soft 不留残留占位符 | brainstorm / plan / execute / quick（各「加载上下文/构建命令」步） |
| `{GIT_DIRTY}` | 工作区脏文件清单注入：`gitQuiet status --porcelain` 输出（>40 行截断提示）；干净仓 → 「工作区干净，无脏文件」 | quick（Step 3 暂存和更新记录） |
| `{SS_META}` | **auto 专属注入（2026-09-08-auto-driver）**：每步 prompt 尾部单行 `<!--SS-META:{json}-->` 机器可读块（stage/stepIndex/stepName/requiresUser 四源判定/doneCommand 与正文同源/waitHint）——driver 化元数据，agent 免关键词猜与命令记忆；单阶段 run 零显形（autoMeta 缺省 null） |
| `{TASKS_CHECKBOX}` | tasks.md 勾选状态投影：`- [ ]/- [x] task-NN` 行计数 + 逐行原文（>60 条截断）；无 tasks.md → 跳过说明 | verify（Step 3 逐项检查任务） |
> **降级**：当 review-tier / stage-review 注入抛异常时，`{REVIEW_TIER}`→`self`、`{REVIEW_TIER_REASON}`→`分级异常降级 self: <err>`、`{REVIEW_JSON_CONTRACT}`→精简契约提示，避免 prompt 残留裸占位符。

### include 指令

| 形式 | 行为 |
|---|---|
| `{{include: <name>}}` | `resolvePromptIncludes`（`src/run/shared.js`）在所有占位符替换**之前**，把仓库根 `templates/prompts/<name>.md` 文件内容拉进 prompt 正文（代码自动补 `.md` 后缀）。**plan 阶段「生成 TaskCard」step 使用了 `{{include: taskcard-rules}}`**（TaskCard 公共格式规则 + 保存前自检，每个子代理 prompt 展开后相同）；**execute 阶段「Wave 执行」step 使用了 `{{include: testcase-design}}`**（测试用例设计按层适用块＋7 条检查——纯逻辑先行/行为契约断用户所见/样式与纯配置不写，任务含测试代码时调度者整段复制进子代理 prompt）。 |

> ⚠️ **重要**：本目录各 `<stage>.md` 与 `_extracted.json` 展示的是 `resolvePromptIncludes` **替换前**的 prompt 原文，即保留 `{{include: taskcard-rules}}` / `{{include: testcase-design}}` 字面。agent 实际收到的是替换后的片段内容（运行时从 `templates/prompts/` 读取注入）。要查看展开后的片段全文，读 `templates/prompts/taskcard-rules.md` 或 `templates/prompts/testcase-design.md` 文件。

---

## 动态阶段说明

### plan（`buildPlanSteps(changeDir, planContent)`）

- 步骤构成：3 个固定 LLM 步骤（`stepClassify` 复杂度分类 → `stepGeneratePlan` 生成分级计划 → `stepReviewPlan` 审查计划）+ 1 个动态协调器步骤（`buildCoordinatorStep`，为每个 task 生成 TaskCard 子代理 prompt）+ 1 个 noAI postcheck 步骤（`buildPostcheckStep`，Wave 重排 + 一致性校验，无 prompt）。
- **任务数为 0**（plan.md 无 checkbox task）时，只返回 3 个固定步骤 + postcheck，**不含协调器步骤**。
- 协调器步骤的 prompt 含具体 task 清单与 changeDir，随变更变化；本目录展示的是 **3-task 示例**（task-01/02/03）的生成结果。

### execute（`buildExecuteSteps(planFilePath, options)`）

- 步骤构成：4 个固定前缀步骤（进度确认 → 加载上下文 → 确认 worktree 路径 → 确认执行范围）+ N 个 Wave 执行步骤（`buildWavePrompt`，N = plan.md 的 Wave 数，无 plan 时默认 3）+ 3 个全局验收步骤（对照设计检查 → 运行测试 → 代码审查）+ 2 个固定后缀步骤（知识库审阅 → 完成确认）。
- Wave prompt 含 contractInjection（跨 task 端点/字段契约，无契约时为空）、prototypeInjection（HTML 原型引用，无原型时为空）、worktree 路径段、task 摘要。本目录展示的是**默认 3-wave、无契约/原型**的生成结果，3 个 Wave prompt 内容相同（默认任务名）。
- 每个 Wave prompt 内嵌 **Task Review Gate**（强制每个 task 完成后、勾 checkbox 前写 `review.json`）和 **知识沉淀**段（Wave 收尾由主代理统一追加 `knowledge/uncategorized.md`，避免并行子代理改同一文件冲突）。

---

## 边缘阶段

- **propose**：`@deprecated`（入口移除 2026-06-14）。不在 `stageRegistry`，但 `stage-review.js` 仍有 propose 的 reviewType/proposal.md 残留逻辑。prompt 仅作历史参考。
- **brainstorm-auto**：已删除（2026-10-14-brainstorm-auto-retire——原型分级/真码口径盲区+双轨步骤表互踩面）。`run auto` 在 brainstorm 阶段用主模式 8 步表。
- **knowledge**（`src/stages/knowledge.js`）：知识库子命令（search/inspect/validate/refresh/propose），是独立 CLI 命令而非 run stage，结构为子命令式而非 `definition.steps`，故未纳入本目录。通过 `sillyspec-knowledge` skill 调用。

---

## 维护

- 修改 `src/stages/*.js` 的 prompt 后，重跑 `node docs/prompt/_extract.mjs` 刷新 `_extracted.json`，再同步对应 `<stage>.md`。
- 修改 `src/run/prompt.js` 的注入逻辑（persona / 铁律 / 占位符）后，同步更新本 README 的对应小节。
