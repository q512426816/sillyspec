# execute（波次执行）阶段提示词

> **源文件**：`src/stages/execute.js`
> **阶段定位**：子代理并行 + 按 TDD 档位的测试策略 + 两阶段审查
> **类型**：主流程阶段
> **全局角色 persona**：高级工程师（先读规范再写代码，严格遵循 CONVENTIONS.md 和 plan.md；按 plan 搬砖，发现 plan 不合理就停下来反馈）
> **全局护栏 _globalGuardrails**：无（仅有 CLI 统一铁律，见 [README](./README.md)）
> **步骤总数**：12（4 前缀 + 3 Wave + 3 验收 + 2 后缀；Wave 步数随 plan.md 变化）

> 📌 本文档展示的是**每个 step 的 prompt 模板原文**。agent 实际收到的提示词 = `outputStep` 注入的 header + persona（仅首步）+ prompt 正文（占位符已替换）+ 完成契约（仅首步）+ 铁律 + `--wait/--done` 命令模板。注入细节见 [README.md](./README.md)。

---

## Step 1/12：进度确认

**元数据**
- optional：false
- **noAI：true（`_cliAction: progressConfirm`，2026-09-07 起）**——本步不渲染 prompt，CLI 自动执行（`src/run/progress-confirm.js`）：console 直出进度快照 + tasks 勾选计数（`readPlanCheckboxStatus` 同源）；执行范围以用户会话指定为准（$ARGUMENTS 不经 CLI）。执行后自动推进渲染 Step 2。
- 等待配置：无（noAI 步无等待语义）

---

## Step 2/12：加载上下文

**元数据**
- optional：false
- outputHint：上下文摘要 + 符号影响面结论
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `<project>` → 当前项目名（出现在 `.sillyspec/docs/<project>/...` 路径模板中）
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 `platformOpts.specRoot`（出现在 symbol-impact.md 报告落盘路径中）

**提示词原文**

````markdown
加载计划、设计和代码库上下文。

### 操作
1. 读取 tasks.md（任务注册表与勾选唯一真相；plan.md 只提供 Wave 分组/依赖结构——Wave 段下为纯 ID 引用行）
2. 读取 design.md（技术方案）
3. 读取 CONVENTIONS.md、ARCHITECTURE.md
4. 构建命令（CLI 自 local.yaml 注入，勿再读文件；未配置时按注入说明跑 local detect）：
{LOCAL_COMMANDS}
5. 加载项目总览 `.sillyspec/docs/<project>/scan/PROJECT.md`（如存在）

### 模块文档加载（细粒度卡优先——CLI 已按 tasks 卡 allowed_paths 级联匹配）
6. 读取下方注入的 per-task 模块卡表（{MODULE_RESOLVE_TABLE}）——跨全部 _module-map.yaml 最长前缀匹配，子项目细粒度卡优先于根层大卡
7. 主代理与子代理**只读表中命中的卡**：细粒度卡整卡可读（体量小、语义近）；仅粗粒度大卡命中时**按节读**——只读「契约摘要」「注意事项」「定位」，跳过「变更索引」「人工备注」等历史累积段
8. 实现代码时遵循模块卡中描述的接口约定、数据流和依赖关系
9. **利用模块索引快速定位源码**：
    - 用 entrypoints 字段直接找到模块对外 API 的源码位置
    - 用 main_symbols 字段找到核心类/函数的定义位置
    - 子代理优先读模块卡片理解语义，再读 entrypoints/main_symbols 对应的源码
10. 表查询命令同源可复跑：`sillyspec modules resolve --change <change-name>`（任务卡改动后重跑刷新表）

### 符号影响面扩展检查
11. **符号影响面扫描**（Critical — execute 前必做）：
    - **重入沿用（省重复消耗）**：若 symbol-impact.md 已存在、结论完整且其文件头「tasks.md 内容指纹」与当前 tasks.md 一致（中断续跑/阶段重开场景），直接复核沿用既有结论，**不重做调用点扫描**
    - **报告骨架勿手写**：先跑 `sillyspec symbol-impact --change <change-name>`——CLI 从 tasks.md 生成逐 task `<!--TODO-->` 骨架（gate 拦截时也会自动落一份）；把每行占位替换为真实结论（**未替换的 TODO 占位会被 gate 拒绝**，骨架不能直接过门）
    - 读取所有 tasks/task-NN.md，提取每个任务涉及的修改文件
    - 对每个修改文件，检查是否涉及以下变更类型：
      - class 构造函数参数变更（新增/删除/修改参数）
      - 接口（interface）定义变更
      - DTO / 类型定义变更
      - API client 方法签名变更
      - 函数/方法签名变更（参数增删改）
    - 如果涉及上述变更类型，执行调用点搜索（用于补骨架外的调用点证据，不是生成报告的方式）：
      ```bash
      rg "new ClassName(" src/
      rg "ClassName(" src/
      rg "methodName(" src/
      rg "import.*from.*filePath" src/
      ```
    - 将搜索到的调用点与 plan.md 和 tasks/task-NN.md 的 allowed_paths 对比
    - **发现调用点不在任何 task 的 allowed_paths 中 → 直接阻断 execute**
    - **报告落盘（CLI 硬校验）**：结论写入 `{SPEC_ROOT}/changes/<change-name>/symbol-impact.md`，每个 task 一行结论（task-XX: 变更类型 + 受影响调用点 + 是否在范围内；无签名级变更也要显式写「无签名级变更」）。`--done` 时 CLI 校验该文件存在且覆盖 plan.md 全部 task，缺失或不覆盖会阻断完成
    - 如果调用点不在范围内但任务明确写了"不改原因"，记录但不阻断

### 输出
已加载的上下文摘要（含模块文档 + 源码锚点）+ 符号影响面结论摘要
````

---

## Step 3/12：确认 worktree 路径

**元数据**
- optional：false
- outputHint：worktree 路径 + 分支名 + 模式
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `<change-name>` → 当前变更名（出现在 `sillyspec worktree meta <change-name>` 命令模板中）

**提示词原文**

````markdown
确认当前 worktree 状态（meta 已由 CLI 注入，勿再跑 worktree meta）。

### worktree 快照（CLI 注入）
{WORKTREE_META}

### 操作
1. **确认工具链可用**：worktree 内项目工具链（lint/format/test 二进制，如 ruff / prettier / uv）可能不全——对本次会用到的工具先跑一次 `--version` 确认；缺失则按项目方式安装（Python 项目 `uv tool install ruff` / `uv sync`，Node 项目 node_modules 已由 CLI 链接主仓）。不要等到 commit 才发现二进制不在 PATH 被 hook 拦。**Python 项目注意**：worktree 自建 .venv 只含 pyproject 声明依赖，pytest 等 dev 工具可能缺失——优先在 worktree 内补装（`uv sync --group dev` / `uv pip install pytest`），**不要回退用主仓 venv 跑测试**（主仓 venv 加载的可能是主仓代码而非 worktree 代码，环境不一致会掩真 bug）
2. **涉及后端端点的变更拍基线**：跑 `sillyspec endpoints baseline --change <change-name>` 拍变更前基线（幂等，已拍过会跳过；在 worktree 内跑即可——CLI 自动把扫描根与落点锚定主仓）——归档时用于计算端点增删

### 铁律
- **worktree 已由 CLI 在 execute 阶段启动时自动创建，不要自行创建或跳过**
- **后续所有子代理的 cwd 必须设为快照中的 worktreePath**
- 快照显示 meta 不可读（说明创建失败）→ 停止并报错
- **不要自行检查 git dirty/uncommitted 状态来判断是否可以进入 worktree，CLI 已自动处理**

### 输出
worktree 路径 + 分支名 + 模式


````

---

## Step 4/12：确认执行范围

**元数据**
- optional：false
- outputHint：Wave 分组 + 模型分配
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `{KNOWLEDGE_HIT_REPORT}` → 命中时为 `matchKnowledge()` 命中知识段（基于 changeName + plan.md 任务名匹配 `knowledge/` 目录条目）；无命中时为 `Status: no matches` 文本；`knowledge/glossary.md` 在场时两态均在尾部追加「📖 词汇基准」段（词汇旁路，不经命中匹配，零命中也注入）。同时落盘 `.runtime/knowledge-hit-report.json`
- `{DOCS_DEBT}` → `run/prompt.js` 调 `docs-debt.js` 的 `computeDocsDebt()` 算出的模块文档欠账事实（changedFiles 口径 = worktree 根已提交 `baselineCommit..HEAD` ∪ 未提交 status 并集 × `_module-map.yaml`），注入「### 模块文档欠账（CLI 算事实）」段；无欠账时替换为空串，异常时降级为单行说明

**提示词原文**

````markdown
解析任务，确认执行范围和确认模式。

### 操作
1. 从 plan 中解析 Wave 分组和任务列表
2. 模型档位：若 tasks.md 中某 task 标注了 [model:xxx]，启动该 task 子代理时按标签选模型（档位由 plan 阶段或用户在 tasks.md 显式标注，execute 不在此自动建议——关键词→档位无统一映射，自动建议反而易误导）
3. 确认频率：默认每个 Wave 完成后展示结果（wave 模式）；用户口头指定按 Task 展示或全自动时遵从
4. 知识库：CLI 已按任务上下文机械匹配（changeName + tasks.md 任务行）——命中时下方「知识命中报告」段直接含命中文件正文（top-3 截断），勿自行重跑 INDEX 匹配；无命中且确有需要时才读 `.sillyspec/knowledge/INDEX.md`

### 知识命中报告
{KNOWLEDGE_HIT_REPORT}

命中条目正文已由 CLI 机械注入如上（INDEX 行序 top-3 不同文件、单文件截断）——直接阅读获取项目约定与已知模式；Sources 清单中未注入正文的其他命中条目，需要时按路径自行读取。
如无命中条目（Status: no matches），跳过本节。

### 模块文档欠账（CLI 算事实）
{DOCS_DEBT}

如上为 CLI 用 git 事实算出的本变更触及模块文档欠账（无输出=无欠账或归属数据缺失）。
欠账处理：Wave 收尾时顺手同步对应模块卡，不必为此停下。变更索引类条目追加到卡同目录 `<module>.changelog.md` sidecar（无则创建；可先跑 `sillyspec modules split-changelog` 迁出历史段）——勿把历史条目堆回模块卡正文（卡是子代理的读取税）。
⚠️ **铁律：模块卡 / sidecar 一律写主仓绝对路径 `{SPEC_ROOT}/docs/<project>/modules/`（CLI 已替换为绝对路径）**——在 worktree 内执行时**绝不**写 worktree checkout 出来的 `.sillyspec` 副本（该副本随 worktree cleanup 整目录蒸发，主仓永远读不到；2026-09-10 实证 task-13 子代理写副本、归档阶段被迫 checkout 补救）。

### 交付边界（变更目录在场 delivery-proposal.json / delivery-boundary.json 时，2026-12-14-delivery-boundary-review / FR-04）
- 执行期只改实现文件 → 零触发（CLI 不以散文正则猜范围）；若需改交付承诺（增删/转移交付项、改验收、改依赖边或作用阶段、改跨包契约或版本）→ 先更新 `{SPEC_ROOT}/changes/<变更名>/delivery-proposal.json` → CLI 判承诺级变动置 `reassessment=pending_review`（只冻结 affectedChildIds 内子包与总体关闭，无关子包与已完成证据放行）→ `--wait` 挂起复评专属确认 → 用户受控裁决（approve token / 「确认修订」/「拒绝修订」）；普通「继续/确认」不授权。批准后由 C 增量应用（C 缺席保持 `pending_c_apply` 明示待处理，不谎报生效）；「拒绝修订」保留旧版基线与证据，旧批准不得用于新版。
- 每个 Wave 收尾核对账本：`handoff=pending_c_apply` 明示待 C 应用；`reassessment=pending_review` / 待确认问题未裁决 → 阶段收口被 gate 阻断（不得跳过、不得手改账本）。

### 歧义裁决权限（非破坏性自行裁决+记录，破坏性停人）
执行中撞到 plan/design 歧义或冲突（任务描述与代码现实不符、两任务契约打架、design 未覆盖的边界情况）时按破坏性分级处理，不要一律停下等用户、也不要静默猜测（外部实测：可控歧义一律停人导致执行会话停摆 9 小时）：
- **非破坏性歧义**（可逆、局部、不改既有 D-xxx 决策语义、不越 allowed_paths 边界、不删不改他人模块）：自行裁决继续干。裁决落盘 `{SPEC_ROOT}/changes/<变更名>/decisions.md` 新条目（接续既有最大编号，格式 `## D-xxx@v1: <短标题>`，正文含歧义描述/选择/理由/影响 task），并在该 Wave 完成输出中披露「执行期裁决 N 条：D-xxx…」——review/verify 据此对账。⚠️ decisions.md 一律写**主仓** `{SPEC_ROOT}` 绝对路径（CLI 已替换），勿写 worktree checkout 的 `.sillyspec` 副本（随 cleanup 蒸发，同模块卡铁律）。
- **破坏性/不可逆动作**（删数据/重写他人模块、改共享配置或门禁、跳过测试、扩大 allowed_paths 边界、推翻既有 D-xxx 决策、跨仓联动）：禁止自行裁决，`sillyspec run execute --wait --reason "<冲突描述>" --options "<裁决A>,<裁决B>,需要更多上下文"` 停人。
- 拿不准是否破坏性 → 按破坏性处理（fail-closed）；同一歧义重复出现 → 引用既有 D-xxx，不重复裁决。

### 铁律
- **不要询问用户确认频率**，默认 wave 模式；用户已明确口头指定时遵从其指定
````

---

## Step 5/12：Wave 1 执行

**元数据**
- optional：false
- mode：`implementation`
- outputHint：Wave 1 执行结果
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 `platformOpts.specRoot`（出现在 review.json 与 contract-artifacts 路径中）
- `{EXECUTE_RUN_ID}` → 当前 execute run 的固定 ID（从 `.runtime/current-execute-run-id-<change>` 读，无则 `generateExecuteRunId()` 生成并落盘），用于 `review.json` 路径
- `<change>`、`<module>` → 字面文案（路径/模块名模板，非标量占位符）

**本步出现的 include 指令**
- `{{include: testcase-design}}` → include 指令：`resolvePromptIncludes` 在占位符替换前，把仓库根 `templates/prompts/testcase-design.md` 的「测试用例设计」头部按层适用块（纯逻辑严格先行/行为契约断用户所见/视觉样式与纯配置不写）＋7 条检查（边界/异常、断言有效、测行为不测实现、契约与回归、时间敏感分支、隔离确定性、覆盖对账）拉进「子代理 prompt 要点」第 5 项后，供调度者整段复制进子代理 prompt（任务含测试代码时）

**本步的模式条件注入（M3/M4，2026-09-21-r5-efficiency-batch2）**
- **推荐分组行**（M3）：CLI 按三条件（allowed_paths 正交 / 无 provides-expects_from 契约链 / 组 ≤3，另内建批数护栏 ≥ min(3, N)）预计算本 Wave 推荐分组注入 batch 条件段后（agent 可偏离须在 Wave 摘要披露）——仅本地 Agent tool 派发路径渲染（SillyHub 一 Wave 一 mission 互斥）；无可并批（无 ≥2 组）零注入，输出与无该行时逐字节一致
- **execution_mode**（M4）：plan.md frontmatter `execution_mode: dispatch` 时整段执行方式换子代理派发指引；frontmatter `execution_mode: main`（或缺省不写/非法值——2026-09-23 R8 对撞后默认翻转）渲染主代理直写指引（逐任务：读卡→worktree 内实现→每任务 commit→锚点→review write→下一任务），派发段/子代理工作目录段/并发帽段/推荐分组段全抑制；worktree 隔离/写入守卫/review.json/verify 门禁与派发完全一致（只换执行宿主，不换防线）

**提示词原文**

````markdown
## Wave 1: 执行以下任务

## 执行方式

**主代理直写（execution_mode: main）——你直接实现，不派子代理。**

逐任务闭环（串行，完成一个再下一个）：读 task 卡（路径见下方任务摘要）→ 在 worktree 内实现（先读后写；测试先行规则按当前 TDD 档位——{TDD_POLICY}；判据见「测试用例设计」）→ 跑该 task 卡 verify 命令 → **本 task 的全部文件编辑攒到 task 完成时合并为一次提交**（不要每改一个文件就 wt-commit——合并提交省协议轮次，消息一次带全 task token）→ `sillyspec wt-commit --change <change-name> -- <task-files>` 逐任务提交 → 手动勾选 tasks.md 对应 checkbox（完成=实现+测试绿+wt-commit 即勾，2026-09-26 Task Review 退役起勾选回归 agent 手动，同 thin 工作单元语义）→ 下一任务。

worktree 隔离 / 写入守卫（allowed_paths）/ 收口门禁（archive 前置）全部保留——只换执行宿主，不换任何防线。

**评审派发保留（2026-09-23 R9 教训）**：直写只免「实现」的子代理派发——Stage Review（tier=independent，仅用户显式要求独立评审时）仍须派独立子代理执行（harness 有 Agent/Task 类工具必派：小上下文干重读活，省主会话 token 且保审查实效，R8 基线实证审查抓过真缺口）；确实无派发工具的环境按上方评审豁免处理（写 review-unsupervised.md 声明，不自审表演）。


### 工作目录（主代理直写）

本变更在隔离 worktree 内实现：`/tmp/worktrees/demo-change`——你（主代理）直接在该 worktree 内改代码并逐任务 commit（`sillyspec wt-commit --change <change-name> -- <task-files>`），不经子代理派发。

### 注意
蓝图文件（tasks.md / design.md / proposal.md / requirements.md）在主工作区 {SPEC_ROOT}/changes/<change>/ 下（CLI 已替换为主仓绝对路径），它们可能不在 worktree 中。读取蓝图时使用主工作区路径，不要拼接到 worktree 路径下。

⚠️ **铁律：spec 流程产物只写主仓 {SPEC_ROOT}，绝不写进 worktree 副本**——包括 module-impact.md / knowledge 条目 / 模块卡与 `<module>.changelog.md` sidecar。在 worktree 内发现 `.sillyspec/` 目录是 checkout 副本，写进去的任何内容都会随 worktree cleanup 整目录蒸发（2026-09-10 实证：模块文档写副本、归档被迫 checkout 补救）。子代理 prompt 中涉及此类产物时，必须原样带上主仓绝对路径。

⚠️ **Python 导入链陷阱（venv editable install，2026-09-18 实证）**：worktree 内跑任何 `import <项目包>` / dump_openapi / 代码生成类命令时，若用的是主仓 venv（junction 链接或裸调主仓 python），其 editable install（`_editable_impl_*.pth`）指向**主仓**绝对路径——项目包 import 会静默解析到主仓旧代码，产出旧 schema/旧行为且零报错（看似「改动没生效」）。**跑生成链前设 `PYTHONPATH=<worktree>/<项目源码根>`**（PYTHONPATH 优先于 .pth），或用 worktree 自建 venv；`sillyspec worktree doctor` 的 editable-install-escape 检查可提前暴露。



### 任务摘要（按需读取完整蓝图）
逐任务实现前先读该 task 卡（目标/边界/验收都在卡上，按需再读 design 对应节）：

task-01: 默认任务 1 (TBD) → task-01.md

实现要点：
1. 编码铁律：先读后写、遵守当前 TDD 档位的测试策略（见下方「测试用例设计」）、不编造方法、只做蓝图里写的事、遵守边界处理规则、不超出 allowed_paths
2. 如存在模块文档（{SPEC_ROOT}/docs/*/modules/），按需读取涉及模块的 <module>.md 参考接口约定和数据流——读主仓路径（CLI 已替换为绝对路径），不要读 worktree 副本
3. 任务含测试代码时，按下方「测试用例设计」整节设计测试用例
4. **增量落盘与中断接手指引**：每完成一个可见产出（代码/测试/文档），立即写盘并执行一次最小验证（如语法检查、单跑相关测试）。工作过程中如被 429/API 配额/会话中断，应在最终回复里输出「已完成清单」（含文件路径、测试命令、当前卡点），不要只输出结论——续跑时依据磁盘产物和该清单判断哪些已完成，避免重做已落盘的工作
   **中间验证定向优先：node --test <本任务测试文件>；全量归 CI 与门禁（pre-push 为 lint+docs gate），任务内不重复跑全量**
   **输出纪律**：测试/安装/构建类长输出命令一律重定向落盘（`> {SPEC_ROOT}/.runtime/logs/<名>.log 2>&1`，CLI 已替换为绝对路径）后 `tail -n 50` 回看结论、按需 grep——勿把全量输出读进上下文（长输出逐轮回放是 execute 段 token 膨胀主源，R12 对撞实证均轮 134K vs 其他 181-234K）
5. **任务边界铁律**：严格只实现本 task 的 `allowed_paths` 内文件；若 design.md/plan.md 明确指定了接口/回调/钩子接入位置，必须逐字遵守；不允许顺手实现其他 task 的内容。发现必须改其他 task 文件才能继续，先停下回到 plan 层重分任务边界，禁止私自越界

9. **轮数纪律（省 token 铁律）**：相邻同文件的多个改动合并为一次 Edit 批量提交（不逐处小改）；TodoWrite 只在阶段边界用、实现中途不连发；测试验证合并单次 Bash 跑完（多查一条命令串联），不逐文件逐轮跑
10. **返回契约**：子代理最终返回 ≤25 行结构化摘要——verdict（done|blocked）/ 触碰文件数 / 测试一行结果 / 偏差说明；实现细节不贴正文，落盘文件按需 Read
{{include: testcase-design}}


### Wave 开始前
1. 读取 design.md 的「非目标」与「兼容策略」章节（如存在），确保子代理不超范围、不破坏旧逻辑
2. 读取 plan.md 了解全局任务划分和依赖关系
3. 确认本 Wave 的输入/输出契约（前置 Wave 产出了什么，本 Wave 需要消费什么）
4. 检查前置 Wave 的产出是否完整（文件是否存在、测试是否通过）
5. **上下文分层加载**：
   - 🔥 热上下文：design.md 非目标/兼容策略 + 当前 Wave 任务（必须加载）
   - 🌡️ 温上下文：CONVENTIONS.md + ARCHITECTURE.md（需要时加载）
   - ❄️ 冷上下文：其他变更的 design.md、历史 plan.md（不要主动加载，除非明确需要）

### 歧义裁决（撞到 plan/design 歧义或冲突时）
非破坏性歧义（可逆、局部、不越界、不推翻 D-xxx）→ 主代理自行裁决继续：裁决写主仓 `{SPEC_ROOT}/changes/<变更名>/decisions.md` 新条目（`## D-xxx@v1: <短标题>` 接续编号，正文=歧义/选择/理由/影响 task），本 Wave 完成输出披露「执行期裁决 N 条」；review/verify 据此对账。破坏性/不可逆（删数据/重写他人模块、改共享配置或门禁、跳过测试、扩 allowed_paths、推翻既有决策、跨仓联动）→ `sillyspec run execute --wait` 停人。拿不准 → 按破坏性（fail-closed）；重复歧义引用既有 D-xxx。子代理报告的冲突（越界类）回主代理裁决，**子代理不自行记 decisions**。

### 中断续跑（如曾中断恢复）
execute 按 Wave 持久化进度，task 级进度靠 tasks.md checkbox 勾选。若本 Wave 曾因 429/API 配额/崩溃中断：
- tasks.md 中**已勾选 `- [x]` 的 task 已完成，跳过不重跑**（子代理也可能在完成前中断，重跑前先确认该 task 产出文件是否完整）
- 用 `sillyspec status` 查当前进度，重新 `sillyspec run execute` 会回到当前 Wave step 继续，**不要从零重置或重跑已完成 Wave**
- 本 Wave 已完成但不完整（产出缺文件）的 task 补做，不牵连其他 task


### 本 Wave 任务
- [ ] 默认任务 1 (TBD)

### 调度要求
1. **主代理直写纪律（execution_mode: main）**：逐任务串行闭环（读 task 卡 → worktree 内实现 → 跑该 task verify 命令 → wt-commit 逐任务提交 → 手动勾 tasks.md checkbox → 下一任务），不派子代理、不并行——直写模式串行是本通道契约；防线（worktree 隔离/写入守卫/收口门禁）与模式无关恒在。
2. **Reverse Sync**：子代理报告实现与 design.md 不一致时，先检查是代码错了还是文档有遗漏
3. **不要频繁编译！** 编译很慢，只在以下情况运行：
   - 写了大量代码后需要验证语法正确性
   - 最后一个 Wave 完成后做一次全量编译验证
   - 用户明确要求编译时
4. 每个任务完成后：
   - **使用 `sillyspec wt-commit --change <change-name> -- <task-files>` 串行提交**（坑 wt-parallel-commit-race：同一 Wave 多子代理共享 worktree，裸 `git add -A` 互卷 WIP / 撞 index.lock；`git add -A` 还会把并行子代理未提交的半成品一并暂存——**禁 `git add -A`**；sillyspec wt-commit 自动处理分支切换与序列化，无需手动 git 操作；未 commit 的新文件不在 base commit 也不在 index，apply --3way 报 "does not exist in index"）
   - commit 后 base..HEAD diff 完整、apply 顺畅（apply 与对账都吃真实提交面）
   - **手动勾选 tasks.md 对应 checkbox**（完成=实现+测试绿+wt-commit 即勾；勾选是批量完成与中断续跑的事实锚）
   - **任务边界上报（每任务一次，主仓根目录）**：勾选 checkbox 后跑一次 `sillyspec platform sync --change <change-name>`——以任务粒度把「最后信号」（last_pushed_at）与 tasks.md 勾选状态推上平台（变更中心「进行中」可见性）；未连接平台时该命令静默跳过，无需先检查连接状态
   - **既跑 lint check 也跑 formatter**：凡变更涉及的源码跑项目的 lint 检查 **和** 格式化（如 `ruff format` / `prettier --write`），不要只跑 check——只 check 不 format 会把格式问题留到 commit 时被 pre-commit hook 拦截（worktree 内二进制可能缺失，先 `which <bin>` 确认，缺则 `uv tool install` / `uv sync`）
   - 记录改动文件和测试结果
5. 遇到 BLOCKED → 记录原因，选择：重试/跳过/停止

### module-impact.md 更新（主代理在本 Wave 所有 task 完成后汇总）
本 Wave 内所有 task 完成、checkbox 勾好后，**由你（主代理/调度者）**汇总本 Wave 的实际代码变更，更新 {SPEC_ROOT}/changes/<change>/module-impact.md（plan 阶段已生成首版）：
- 基于本 Wave 各 task 的实际 git diff（不是计划）+ {SPEC_ROOT}/docs/<project>/modules/_module-map.yaml 对照
- 更新受影响模块的影响类型/说明（实际改动可能与 plan 首版预估不同，据实修正）
- **不由各 task 子代理分别改**（同 Wave 并行子代理改同一文件会互相覆盖）——只由主代理在 Wave 收尾统一更新一次
- 无 _module-map.yaml 时跳过模块匹配，仅按文件清单更新 unmapped 部分
这是可选更新（不阻断 execute 完成），但保持 module-impact 与实际变更一致利于 archive 终审（死信校验归 archive 前置）。

### 知识沉淀（主代理在本 Wave 收尾，与 module-impact.md 同批）
本 Wave 各 task 子代理报告里若提到**真正的项目特有坑**（跨变更可复用、未来 agent 可能再次踩到、且不是本任务专属细节），由你在 Wave 收尾统一追加到 `{SPEC_ROOT}/knowledge/uncategorized.md`：
- 条目格式：`## <一句话标题>` + 一段说明（坑的来龙去脉 + 规避/解法），末尾标注来源（task-XX）
- 不由各 task 子代理分别写（并行改同一文件会互相覆盖），只由主代理在 Wave 收尾统一追加——与 module-impact.md 同一收尾节奏
- 不要为了完成任务而硬凑条目；纯新增/纯样式/单点 bug 修复/临时绕过不写；拿不准时不写，宁缺毋滥
- execute 末步「知识库审阅」会检查待确认条目并提示用户归类

### 完成后
1. 为每个后端 router task 生成 API 端点 artifact——**用 CLI 命令，勿手扫装饰器手写（易漏 endpoint）**：
   - 聚合一次跑全：sillyspec endpoints extract --change <change> --all-tasks（逐 task 卡 allowed_paths 各自提取落盘，<change> = 当前变更名；供 sillyspec validate-artifacts 契约面校验消费）
   - CLI 静态扫描变更文件（FastAPI @router.* / Express router.* / Spring @*Mapping）生成
     {SPEC_ROOT}/.runtime/contract-artifacts/<task-name>/endpoints.json
   - 格式: { "task": "task-XX", "type": "backend_endpoints", "endpoints": [{ "method": "GET", "path": "/api/ppm/xxx" }] }（CLI 已按此格式写好，sillyspec validate-artifacts 直接消费）
   - 只提单 task（--task task-NN）会让探针 5 用局部端点集对账放大假 missing——多 task 变更必用 --all-tasks

````

---

## Step 6/12：Wave 2 执行

**元数据**
- optional：false
- mode：`implementation`
- outputHint：Wave 2 执行结果
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `{SPEC_ROOT}`、`{EXECUTE_RUN_ID}`、`<change>`、`<module>` — 同 Step 5

**提示词原文**

Wave 2 的 prompt 结构与 Step 5（Wave 1）**完全相同**，由同一个 `buildWavePrompt(wave, waveIndex, changeDir, worktreePath)` 函数生成（`src/stages/execute.js`）。两者唯一的差异在标题（`## Wave 2: 执行以下任务`）、`本 Wave 任务` 复选项与任务摘要中的 task 名（默认 3-wave 示例中 Wave 2 的 task 摘要为 `task-01: 默认任务 2 (TBD) → task-01.md`，本 Wave 任务为 `- [ ] 默认任务 2 (TBD)`）。

完整 prompt 模板请对照 [Step 5（Wave 1）](#step-512wave-1-执行)。实际各 Wave 的 **task 摘要、contractInjection（跨 task 端点/字段契约）、prototypeInjection（HTML 原型引用）随 plan.md 变化**——示例中 contractInjection/prototypeInjection 均为空字符串（无契约 / 无原型）；真实 plan.md 命中契约/原型时，`### API Contract Matrix`、`### 子代理 task-XX 的端点契约注入`、`### 子代理 task-XX 的字段契约注入`、`### 📐 原型参考（brainstorm 可视化确认）` 等段会插入到「Wave 开始前」与「本 Wave 任务」之间。**Task Review Gate** 段（强制每个 task 完成后、勾 checkbox 前写 `review.json`）原文保留在 Wave 1 完整 prompt 中，不在此重复粘贴。**知识沉淀**段（Wave 收尾追加 `knowledge/uncategorized.md`）同样保留在 Wave 1 完整 prompt 中，Wave 2/3 不在此重复。

---

## Step 7/12：Wave 3 执行

**元数据**
- optional：false
- mode：`implementation`
- outputHint：Wave 3 执行结果
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `{SPEC_ROOT}`、`{EXECUTE_RUN_ID}`、`<change>`、`<module>` — 同 Step 5

**提示词原文**

Wave 3 的 prompt 结构与 Step 5（Wave 1）**完全相同**，由同一个 `buildWavePrompt(wave, waveIndex, changeDir, worktreePath)` 函数生成（`src/stages/execute.js`）。两者唯一的差异在标题（`## Wave 3: 执行以下任务`）、`本 Wave 任务` 复选项与任务摘要中的 task 名（默认 3-wave 示例中 Wave 3 的 task 摘要为 `task-01: 默认任务 3 (TBD) → task-01.md`，本 Wave 任务为 `- [ ] 默认任务 3 (TBD)`）。

完整 prompt 模板请对照 [Step 5（Wave 1）](#step-512wave-1-执行)。contractInjection / prototypeInjection / Task Review Gate 的处理方式与 Step 6 一致，不在此重复粘贴。

---

## Step 8/12：对照设计检查

**元数据**
- optional：false
- mode：`acceptance`
- outputHint：设计对照检查清单
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `{REVIEW_TIER}` → 审查分级：`self`（当前 agent 自审）或 `independent`（强制独立子代理 + review.json）。由 `review-tier.js` 的 `classifyReviewTier({planLevel, designPath})` 按 plan_level / 变更文件数判定
- `{REVIEW_TIER_REASON}` → 分级理由文案（如 `变更文件 3 ≤ 3` 或 `plan_level=none...`）
- `{REVIEW_JSON_CONTRACT}` → `stage-review.js` 的 `renderReviewJsonContract()` 产出的 review.json 产物契约 markdown（schema + 完整示例 + docHash 算法）；execute 阶段主审查文档为 `design.md`
- `{PRIOR_REVIEW_FACTS}` → 复审回灌块（tier=independent 时注入，self/无历史为空串）：①前序阶段已实证 pass 结论（勿重验，封顶 15 条）②同阶段上一轮审查的未决 findings（fail/gap，逐项核验修复）与已实证 pass 面（勿重复报告）——`run/prompt.js` 从 `.runtime/stage-reviews/` 历史机械采集（`stage-review.js` collectSameStagePriorReview，骨架轮/他变更轮过滤）
- `{SPEC_ROOT}`、`{EXECUTE_RUN_ID}` → 审查范围分级段引用 task review.json 路径时使用（同 Step 5）

**提示词原文**

````markdown
对照 design.md 检查所有实现是否与设计一致。

### 执行方式（CLI 按变更规模判定，占位符由 run.js 注入）
tier: {REVIEW_TIER}（{REVIEW_TIER_REASON}）
- tier=self（默认按需独立评审）：当前 agent 汇总执行（对照 design.md 逐项检查 + 偏差说明）；S2/S3 风险档按需默认仅出非阻断提示，不强制独立评审
{{include: review-unsupervised-exempt}}
- tier=independent（仅用户显式要求：local.yaml ceremony.force_tier 为 S2/S3，或 MASTER 子包）：必须用 Agent tool 启动一个独立的 QA 子代理（独立上下文，不共享实现者的分析），子代理对照 design.md 逐项检查实现一致性并输出 review.json。review.json 产物契约（CLI Stage Review Gate 将硬校验，schema + 完整示例 + docHash 算法如下，照抄改值；reviewedFiles 除主文档 design.md 外可追加 git diff 涉及的源码文件）:
{PRIOR_REVIEW_FACTS}
{REVIEW_JSON_CONTRACT}
  该 acceptance review 同时覆盖"代码审查"视角（风格/bug/安全/冗余），后续代码审查步骤仅需轻量复审。

  **审查范围（Task Review 层已退役 2026-09-26——task 粒度不再有前置 review.json 可分层）**：QA 子代理对照 design×实际 diff 逐 task 核验实现一致性（含改动文件与 allowed_paths 对照），以下三项始终必查（task 粒度无前置评审兜底，全靠本层）：
  1. 跨 task 交界（A 产出的接口/数据结构与 B 的消费是否对得上）
  2. design.md 整体对照（最终实现拼起来是否仍符合设计意图，而非仅各 task 局部合规）
  3. 组装行为（全量测试/构建/启动通过——单 task 测试全绿 ≠ 组装正确）
  **交付边界对账（变更目录在场 `delivery-proposal.json` / `delivery-boundary.json` 时必查，2026-12-14-delivery-boundary-review / FR-04）**：实际交付是否覆盖提案全部 items（split-child 子包归属正确、无静默缩减）；执行期提案若发生承诺级变动，核对是否经 CLI 复评专属确认（`reassessment` 不得停在 `pending_review`）；`handoff=pending_c_apply` 只能写成「待 C 应用」，不得写成已生效。
  **反例测试核对**（R5 接线，2026-09-26 起随 Task Review 退役自 task 级评审铁律移驻本层）：本次变更新增守卫/门控/校验分支且配有测试时，核对配套反例断言——「守卫不该生效的场景确实不生效」（如：特性关闭时零写盘/无 spec 根零目录创建）。坑实证（R5 batch2 W1）：写盘分支守卫写成死赋值，三轮污染实证才修对——有反例一轮抓死。
  **变异造红自证**（mattpocock diagnosing-bugs Phase 5 同款纪律）：通过临时改代码/fixture 强制造红验证测试灵敏度时，必须 diff 干净副本确认变异真实生效后再信该红——变异未落盘/未生效时红来自别处，属假灵敏度，一轮骗过。

  **产物唯一化（省重复消耗）**：本步逐项对照结论**只落盘一份**——直接写进 review.json 的 `checklist` 数组（item=设计要点/FR/决策，note=实现状态 ✅/⚠️/❌ + 偏差说明 + commit 锚点），reviewerNotes 写汇总。**不要**另写独立的 design-check.md 长文（同一份 design×diff 二次消费；2026-08-22 实测该重复一遍 ≈8 分钟全量重读）。
  **执行纪律（坑 review-subagent-stall，2026-09-15 wp EHS 会话实证）**：brainstorm/plan 阶段已实证的结论（既往 stage-review checklist pass 项、file:line 锚点）直接引用勿重验；必读材料读完即逐条出结论落盘，仅结论存疑时定向补证，禁止循环扩大核验面（连续读文件 10+ 次仍零结论 = 基于已读材料立即收敛）。QA 子代理{{include: review-subagent-discipline}}
  **gate 重试修复**：review.json 落盘后若 design.md 又有改版，gate 会**自动机械重算 docHash 放行**（verdict/checklist 保留，结论是否仍适用于新文档需人工确认）——**不要重做审查**（重做=同一材料第三遍）；主文档路径错/缺失不会被自动修复，按 gate 报错修正 reviewedFiles[0]，或跑 `sillyspec register-stage-review --change <变更名> --stage execute --refresh-hash`。
  **审查经济学三律（2026-09-20 对撞实验驱动，同 brainstorm/plan 审查步）**：①请求预算硬钳——QA 子代理请求上限 **15 次**（材料包+抽查 task 的 diff 文件+全量重审 task 的核心文件），到达即出 verdict；②FAIL 后增量复审——resume 原 QA 子代理只发修复说明+diff 验证阻断项（不全文重审，5 倍差实证），checklist 追加增量复核行；③并行化——tier=independent 时 run_in_background: true 派发后主代理继续下一知识库审阅步骤，回收在即将 --done 代码审查步骤前；④**审查只读纪律**——QA 子代理工具面只读（Read/Grep/只读 Bash），禁止 Edit/Write 被审产物（源码/四件套/review.json 之外的生成物），唯一可写 review.json——发现问题写 checklist/blockers 由主代理/对应 task 修复（2026-09-20 实证 Grill 越权改 design 15 处：独立性破坏+责任链断裂+回合爆炸；③并行化下同文件双写竞态的前置防线）。

### 操作（材料包口径——2026-09-19-review-material-cli-wiring）
1. **评审材料包（基准面）**：CLI 已机械组装注入下方（src/review-material-pack.js assembleStageReviewMaterials('execute-qa')：diff 摘要＋design 热区＋验收清单）——{{include: material-pack-baseline}}审查范围按上方「审查范围」整段执行；tier=independent 时把整包贴进 QA 子代理派发 prompt：
{REVIEW_MATERIALS}
2. 逐一对照 design.md 中的设计要点与实际代码实现
3. 检查接口签名、数据结构、模块划分是否一致
4. 记录偏差项（偏差 ≠ 错误，可能是合理的实现调整）

### 输出
review.json 已落盘（checklist=逐项核验表）+ checklist 摘要与偏差说明；无独立长文产物
````

---

## Step 9/12：运行测试

**元数据**
- optional：false
- mode：`acceptance`
- outputHint：测试结果摘要
- 等待配置：无（可直接 `--done`）

**提示词原文**

````markdown
运行受本次改动影响的测试面，验证代码质量。

### 执行方式
本步骤由当前 agent 执行，不需要启动独立子代理。

### 操作
1. 构建命令（CLI 自 local.yaml 注入，勿再读文件；未配置时按注入说明跑 local detect）：
{LOCAL_COMMANDS}
2. 运行受本次改动影响的测试面（本变更测试文件 + 直接受影响既有面；全量归 CI 与门禁；验证手段按 requirements 验证方式——自动化测试 / 命令验证 / 行为实测 / 人工验收）
3. 运行 lint 检查 **+ 格式化**：凡变更涉及的源码，既跑 lint check 也跑 formatter（如 `ruff format` / `prettier --write` / `black`），不要只跑 check——只 check 不 format 会把格式问题留到 commit 时被 pre-commit hook 拦截
4. 如果有测试失败 → 分析原因，标注是代码问题还是测试本身的问题
5. 汇总测试结果

### 铁律
- **写完不回读**——写出的代码/文档落盘即可，收口门禁（archive 前置 / flow done）机械校验，回读是纯上下文税
{{include: foreground-sync}}
- **长输出跑批纪律（token 减负，R9 实证 verify 段 13.8M 输入中 4-6M 是裸输出摄取）**：全量/多文件测试与 lint 的输出重定向落文件（如 `> .runtime/test-out.log 2>&1`），上下文只回看尾部摘要与失败段（`tail -50` / `grep -E "FAIL|✗|Error"`）——长输出全文进上下文是单会话 token 累积大头；CLI 门禁自跑的测试已是摘要输出，不受本条约束
- **临时调试日志唯一前缀**：插桩排查的临调日志必须带 `[DEBUG-<id>]` 前缀（如 `[DEBUG-a4f2]`，一次排查一个 id）——收尾按前缀 grep 清零再交付；未带前缀的临调日志无人能系统性清除（带标的日志能死，无标的必残留）

### 输出
测试结果摘要：通过/失败/跳过数量 + 失败项分析
````

---

## Step 10/12：代码审查

**元数据**
- optional：true
- mode：`acceptance`
- outputHint：代码审查结果
- 等待配置：无（可直接 `--done`）

**提示词原文**

````markdown
对本次变更进行代码审查。

### 执行方式
本步骤由当前 agent 或一个 QA agent 汇总执行，不需要为每个文件启动独立子代理。

### 操作
1. 检查 git diff 查看所有变更
2. 审查要点：
   - 是否有明显的 bug 或安全漏洞
   - 是否有未处理的 TODO/FIXME
   - 错误处理是否完善
   - 是否有冗余代码或可简化的逻辑
   风格/规范类发现按三层优先级定级：
   - **第一层：仓内文档化规范优先**（CONVENTIONS.md / ARCHITECTURE.md）——仓规背书的写法即使踩中通用 smell 也不报（仓规覆盖基线）
   - **第二层：通用 smell 基线**（仓规未覆盖处适用：重复代码/魔法值/死代码/过长函数等）——只作 judgement call 标注（「疑似 X」），不作硬违反
   - **第三层：工具已拦不人工报**——lint/formatter/pre-commit/CI 已机械拦截的项（格式、命名规范类）不再进人工报告
3. 对照 ARCHITECTURE.md 检查架构合规性

### 输出
审查结果：问题列表（严重程度 + 建议修复方式）+ 总体评价
````

---

## Step 11/12：知识库审阅

**元数据**
- optional：true
- outputHint：知识条目数量
- 等待配置：无（可直接 `--done`）

**提示词原文**

````markdown
检查本轮执行产生的新知识。

### 操作
1. 检查 `.sillyspec/knowledge/uncategorized.md` 中待确认条目
2. 如有 → 提示用户审阅
3. 用户确认后改为 [已确认]，可归类到专题文件

### 输出
新知识条目数量 + 审阅提示（或"无新知识"）
````

---

## Step 12/12：完成确认

**元数据**
- optional：false
- outputHint：apply 结果
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `<change-name>` → 当前变更名（出现在 `WorktreeManager().getMeta('<change-name>')` 与 `sillyspec worktree assess/apply/diff/cleanup <change-name>` 命令模板中；受管子包预检/正式命令模板 `apply <change-name> --target-branch <branch> --repo <repo> --expect-tip <tip> --expect-round <round>` 亦含）

**提示词原文**

````markdown
所有任务完成后的收尾。

先检查当前 worktree 的隔离模式：
```bash
sillyspec worktree meta <change-name>
```
（CLI 子命令，输出 meta.json 的 mode / worktreePath 字段；无 meta 输出 no meta）

### 操作（mode = worktree，SillySpec 创建的隔离 worktree）

**自动审计流程（不需要用户确认代码）：**

1. 运行 `sillyspec worktree assess <change-name>` 自动风险审计
2. 系统按**交付目标**自动分流（CLI 读 master-ownership.json / 父包账本判定，输出 `Delivery:` 行），再检查：
   - patch --check 是否通过
   - 变更是否在 allowed_paths 内
   - 主工作区是否有未提交 dirty（拦截；已提交推进交 --3way 自动三路合并）
   - 是否有高风险文件（lockfile/migration/配置/入口）
   - diff 规模是否异常（普通变更 >5000 行硬上限；MASTER 受管子包规模只作 WARNING 提示）
3. 输出 Apply Decision：

```
Worktree Apply Decision
────────────────────────
Decision: SAFE | WARNING | BLOCKED
Delivery: ordinary | integration_branch (<childId> → <branch> [repo] round=<state>:<roundId>) | bootstrap_direct | defect
Changed files: N
Additions: +N  Deletions: -N
Scale:       N 文件 +N/-N｜测试 … ｜生成物 … ｜其他 … ｜未分类 …
Precheck:    ✅ 通过（只读，未写入） | 🚫 未通过        ← 仅 integration_branch 出现
Action: auto-applying | target-branch precheck（只读，不写入） | blocked
```

4. **Delivery = ordinary**（普通变更）：**SAFE** → 自动 `sillyspec worktree apply <change-name>` + cleanup；**WARNING** → 自动 apply + cleanup；**BLOCKED** → 不 apply，输出原因，提示用户检查（`sillyspec worktree diff` / `cleanup` 丢弃 / `--merge` 降级）
5. **Delivery = integration_branch**（MASTER 受管子包，交付目标是集成分支）：assess **只做目标分支预检、不写入**——按 `Action` 行给出的命令执行，不要自行拼参数：
   - 预检命令（带 `--check-only --json`，只读）：`sillyspec worktree apply <change-name> --target-branch <branch> --repo <repo> --expect-tip <tip> --expect-round <round> --check-only --json`
   - 预检通过 → 正式交付（去掉 `--check-only`，写入集成分支与 integrated[]；需父包已签发 deliveryRoundId）
   - **不要运行普通 `worktree apply`，不要运行 `cleanup`**（未集成前禁止清理；CLI 会拒绝并指路）
   - 轮次未签发/已失效（roundState=pending/invalidated/cancelled）→ 不可 apply：先完成 `sillyspec run execute --done`，由父包签发轮次后再预检/交付
6. **Delivery = bootstrap_direct**（受管自举子包）：与普通变更同款（assess SAFE/WARNING 自动 apply + cleanup）
7. **Delivery = defect**（归属/目标账本异常）：禁止 apply 与 cleanup，人工核实 master-ownership.json 与父包 master.json / master-repos.json / master-branch.json
8. 建议下一步：`sillyspec run archive`

### 操作（mode = native-worktree，用户已有的 linked worktree）
1. 同上自动审计流程
2. SAFE/WARNING（且 Delivery = ordinary / bootstrap_direct）→ `sillyspec worktree apply <change-name>`
3. **不要运行 cleanup**
4. 输出 Worktree: kept
5. 建议下一步：`sillyspec run archive`

### 操作（mode = in-place-fallback，降级模式无隔离目录）
1. 展示本次执行摘要（`git diff` 查看变更）
2. 跳过 apply 和 cleanup
3. 输出 Worktree: none
4. 建议下一步：`sillyspec run archive`

### 输出
Apply Decision + 下一步建议

### 注意
- 完成后运行 `sillyspec run execute --done` 即可自动推进阶段
````

---

## 动态步骤说明

execute 是**动态阶段**，steps 由 `buildExecuteSteps(planFilePath, options)`（`src/stages/execute.js`）在运行时生成，构成如下：

| 段 | 步数 | 来源 | 说明 |
|---|---|---|---|
| 固定前缀 | 4 | `fixedPrefix` | 进度确认 → 加载上下文 → 确认 worktree 路径 → 确认执行范围（含知识库命中报告） |
| Wave 执行 | N | `buildWavePrompt(wave, waveIndex, changeDir, worktreePath)` | N = `parseWavesFromPlan(plan.md)` 解析出的 Wave 数；**无 plan 或解析不到 task 时默认 3 Wave**（向后兼容） |
| 全局验收 | 3 | `acceptanceSteps` | 对照设计检查（`mode: acceptance`，含 review.json 契约）→ 运行测试 → 代码审查 |
| 固定后缀 | 2 | `fixedSuffix` | 知识库审阅 → 完成确认（assess 按交付目标分流：普通变更 apply/cleanup、MASTER 受管子包只做集成分支预检不写入） |

### Wave 数随 plan.md 变化

- 默认 3-wave 示例：N=3，总步骤数 = 4 + 3 + 3 + 2 = 12（即本文档展示的情况）。
- 真实 plan.md 有 M 个 Wave：总步骤数 = 4 + M + 3 + 2 = 9 + M。
- light/none plan.md（`## Tasks` 下直接列 task、无 `## Wave N` 标题）：`parseWavesFromPlan` 识别隐式任务区，**遇含 task-XX 编号的 checkbox 时惰性创建隐式 Wave** 收容，详见 `src/stages/execute.js` 的注释与 `docs/sillyspec/plan-light-needs-wave-heading.md`。

> 注（2026-09-17-feedback-hardening D-003@v1）：plan.md 无显式 Wave 划分时 parseWavesFromPlan 合成单隐式 Wave，buildWavePrompt 对其下发串行调度指令（禁止并行启动）；上方 fence 为显式 Wave 示例。

### Wave prompt 含契约 / 原型注入（示例中为空）

`buildWavePrompt` 会根据 plan.md / changeDir 动态插入以下段落（位置：`### Wave 开始前` 与 `### 本 Wave 任务` 之间）：

- **contractInjection（跨 task 契约）**：由 `buildContractMatrix(planContent, changeDir)` / `buildConsumerInjection` / `buildContractFieldInjection` 生成，包含 `### API Contract Matrix`、`### 子代理 task-XX 的端点契约注入`（`<contract-injection>`）、`### 子代理 task-XX 的字段契约注入`（`<contract-field-injection>`）。命中「provider 漏字段、consumer fallback 编造 → 运行时 403/500」这类 bug 时强制注入。本文档示例 plan.md 无 provider/consumer 契约，故 contractInjection 为空字符串。
- **prototypeInjection（HTML 原型引用）**：扫描 changeDir 下 `prototype-*.html`，命中则生成 `### 📐 原型参考（brainstorm 可视化确认）`，提示前端/UI task 照原型实现而非凭文字重新发明。本文档示例无原型文件，故 prototypeInjection 为空字符串。
- **worktreeSection**：`options.worktreePath` 非空时生成 `### 工作目录`，含 `"workdir": "${worktreePath}"` 的子代理调用模板。跨仓 task 支持下（`options.ctx` 传入 MultiRepoContext 且本 Wave 含跨仓 task 时），worktreeSection 切换为 **per-task 多值表**（主仓 task workdir=主仓 worktreePath，跨仓 task workdir=跨仓仓根）+ 跨仓 task commit 指引（直接改跨仓仓主干+commit，不经主仓 worktree）+ 双锡点（base_commit/head_commit）说明；无 ctx 或单仓 Wave 时沿用单值 worktreePath（零回归）。本文档示例由 `_extract.mjs` 不传 ctx 跑出，故展示单值版（零回归分支）。

### Task Review Gate 机制

每个 Wave prompt 内嵌 **Task Review Gate** 段（强制每个 task 完成后、勾 checkbox 前写 `review.json`），原文见 [Step 5（Wave 1）](#step-512wave-1-执行) 的完整 prompt。要点：

- `review.json` 路径：`{SPEC_ROOT}/.runtime/execute-runs/{EXECUTE_RUN_ID}/tasks/task-XX/review.json`，其中 `{EXECUTE_RUN_ID}` 是本 execute run 的固定 ID。
- 必填字段：`schemaVersion`、`task`、`base`/`head`（git commit）、`changedFiles`、`specVerdict`/`qualityVerdict`（`pass|fail|cannot_verify`）、`reviewerNotes`、`requiredEvidence`。
- `cannot_verify` 必须配合非空 `requiredEvidence`；归档前由独立子代理对照 task brief + git diff 补真实复核兑现（verify 阶段已退役，归档是最后一道完成度注视）。
- `sillyspec run execute --done` 会校验所有 task 的 review.json，缺失或 `fail` 会阻断 execute 完成。

机制总览见 [README.md「动态阶段说明 → execute」](./README.md#动态阶段说明)。
