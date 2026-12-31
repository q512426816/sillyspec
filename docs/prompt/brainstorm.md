# brainstorm（头脑风暴）阶段提示词

> **源文件**：`src/stages/brainstorm.js`
> **阶段定位**：探索需求、分析技术方案、识别风险
> **类型**：主流程阶段
> **全局角色 persona**：资深架构师（15 年经验的系统架构师，先理解业务本质再设计技术方案，决策附理由、列 trade-off）— 逐字文案见 [README.md](./README.md) persona 表。
> **全局护栏 _globalGuardrails**：无（仅有 CLI 统一铁律，见 README）。
> **步骤总数**：8

> 📌 本文档展示的是**每个 step 的 prompt 模板原文**。agent 实际收到的提示词 = `outputStep` 注入的 header + persona（仅首步）+ prompt 正文（占位符已替换）+ 完成契约（仅首步）+ 铁律 + `--wait/--done` 命令模板。注入细节见 [README.md](./README.md)。

---

## Step 1/8：进度确认

**元数据**
- optional：false
- **noAI：true（`_cliAction: progressConfirm`，2026-09-07 起）**——本步不渲染 prompt，`run brainstorm` / `--done` 由 CLI 自动执行（`src/run/progress-confirm.js`）：console 直出进度快照（变更/阶段/步骤位置）；变更名命中自动生成模式（`YYYY-MM-DD-new-change-<hex>`）时打印 `change-rename` 建议（不阻塞推进）。执行后自动推进渲染 Step 2。
- 等待配置：无（noAI 步无等待语义）

---

## Step 2/8：加载项目上下文

**元数据**
- optional：false
- outputHint：上下文摘要
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 specRoot
- `<project>` → 当前项目名
- `{DECISION_HITS}` → 否决决策提示（防复潮）：`knowledge-match.js` 的 `matchKnowledge()` 命中 INDEX.md `## Decisions` 路由的 rejected 条目时渲染（ID/标题/否决理由/复潮条件），无命中替换为空串。映射见 README「占位符总表 — 动态块占位符」
- `{CAPABILITY_FACTS}` → 运行时能力事实（只读当次观察）：`runtime-capability-facts.js` 的 `readFacts()` + `renderFacts()` 区分工具能力、项目侧注册来源与未核验条件，永不缓存、不污染静态指纹。映射见 README「占位符总表 — 动态块占位符」

**提示词原文**

````markdown
加载项目现有上下文，理解代码结构和约定；并做一次早期规模筛查，判断小变更是否该直接走 quick。

### 操作
1. 读取项目总览 `{SPEC_ROOT}/docs/<project>/scan/PROJECT.md` + 共享规范 + 子项目上下文
   - 漂移事实（CLI 算）：{SCAN_STALENESS}
   - 机械事实底稿（CLI 注入，无 scan 底稿则为空）：{SCAN_FACTS}
2. 加载项目信息：`cat {SPEC_ROOT}/projects/*.yaml 2>/dev/null`
3. 构建命令（CLI 自 local.yaml 注入，勿再读文件）：
{LOCAL_COMMANDS}
4. 棕地项目：读取 {SPEC_ROOT}/docs/<project>/scan/ 下的 STRUCTURE.md、CONVENTIONS.md、ARCHITECTURE.md
5. **加载模块索引**：读取 `{SPEC_ROOT}/docs/<project>/modules/_module-map.yaml`（如存在）
   - 这一步是高频操作，_module-map.yaml 回答"哪个文件属于哪个模块、模块之间怎么依赖"
   - 用 tags/aliases 字段做需求关键词→模块的粗匹配
   - 用 entrypoints 字段快速了解模块对外能力
6. 查看进行中的变更：`ls {SPEC_ROOT}/changes/ | grep -v archive`
   - 有相关同名变更 → 提示用户，避免重复
7. 检查全局模板：`ls ~/.sillyspec/templates/`
   - 有匹配模板 → 询问是否基于模板
   - 无相关内容 → 跳过，不输出
8. 查询知识库：`cat {SPEC_ROOT}/knowledge/INDEX.md 2>/dev/null`（无索引则跳过）——按需求关键词命中条目时读取对应知识文件；known-issues/已知坑要在方案期就规避，不要等 execute 的命中报告才发现
   - decisions 库路由：INDEX.md `## Decisions` 段的路由行（`decisions/<域>.md`，由归档时决策提炼幂等维护）命中时，读取对应决策文件——rejected 条目须看到否决理由：除非复潮条件明确满足，否则不重新提出该方案（防复潮）；确要复潮时在本变更 decisions.md 记新版本条目（D-xxx@vN+1）说明依据。CLI 预注入的否决决策提示（无命中则为空）：{DECISION_HITS}

### 运行时能力事实（CLI 当次只读观察——先看事实，再做下方任何规模/范围判断）
{CAPABILITY_FACTS}
- 工具能力、项目当前注册、本次运行条件是三类独立事实：注册缺失、路径失效或读取失败只说明配置/条件未知，不推断工具不支持（例：尚无 plan.md 时工具仍支持按任务跨仓）。
- 不凭 CLI 运行目录限制缩小交付范围；涉及跨仓时按上方事实核对注册键与来源，未知项向用户核实，不自行砍范围或替用户决定拆分。

### 交付边界前置核对（早退前必做——先核对原始范围，再谈规模与早退）

**判断顺序（五步有序，禁止跳步或合并判断：先对完整原始范围识别交付单元并评 MASTER 必要性，再定本期范围取舍，最后定执行模式）**：

1. **原始需求范围**：对照本次 `--input` 原文与用户在对话中给出的全部验收目标逐条编号（A0、A1、B…）——多行输入按整块读（首行标题、动机、每条成功标准都是需求，不是只有第一句）；需求来源只有「确认/继续」类回答而无原始需求块时，明确标注「原始需求完整性无法核验」，不得宣称已核验。
2. **交付单元识别**：判断对象是**全部原始项（非 in-scope 子集）**——对第 1 步逐条原始项判断独立价值 / 生命周期（shared | distinct）/ 治理需要；不得先缩小范围（deferred/cancel）再只对剩余项判断。
   - **多个验收标准、多项需求、多个实现模块均允许在一个变更内完整承接**（由 `scale: large` / Wave / TaskCard / 上下文分片 / 跨仓任务 / 批量机制承载）。**MASTER 默认关闭自动拆分倾向，优先保持单变更完整交付**；范围保全（原始承诺一项不丢）、范围取舍（defer/cancel 须用户依据）、规模判断（small/large）与 MASTER 拆分是四个独立判断，禁止混为一谈。
3. **MASTER 编排必要性**：判断对象是**全部交付单元集合**（第 2 步全量，不是本期 in-scope 子集）——逐条评以下三条件：
   - **AI 主动建议拆分须同时满足以下三条件（缺一不可）**：① 存在多个具有独立价值且可分别验收的交付结果；② 存在分别交付、验收、发布、归档、回滚或独立治理的真实需要；③ 单变更 + Wave/批量/跨仓机制无法合理满足交付治理需要。**仅因工作量、复杂度、文件数、模块数、角色数、页面数、上下文压力或并行开发需要，不得建议 MASTER**。用户明确要求 MASTER 时按用户决定走提案与专属确认。提出拆分建议时必须同时说明「保持单变更会产生的具体问题」与「拆分获得的实际收益」，最终由用户决定。
   - **分期表述（分三期 / 先做第一期 / 后面再做 / 单独立项）不得自动解释为拒绝 MASTER**；用户明确「本次只做一期，其余不纳入本次整体交付管理」时尊重其范围决定；实质性架构取舍时须同时说明「保持单变更的具体问题」与「拆分获得的实际收益」。
4. **本期范围与延期取舍**：区分**实施分期**（同一交付结果分步骤 / 分 Wave，统一验收）与**交付分期**（可独立验收成果 / 不同交付时间或生命周期 / 需后续依赖管理或联合验收）——分期本身不自动触发 MASTER，但不得遗漏交付独立性判断；多独立交付 + 后续明确交付承诺 + 范围取舍并存时先比较四方案（按实际提供合格方案，不机械凑齐）：单变更完整承接 / 单变更 + 明确延期 / MASTER 统一管理分期实施 / MASTER 管确定性交付 + 实验性事项延期；延期四类（committed-followup 已承诺后续交付 / excluded 明确排除 / optional-vision 未来可选设想 / data-dependent 依赖真实数据才能决定的优化）逐项分析承接责任 / 触发条件 / 后续立项 / 遗忘风险 / 最终验收责任；**单纯未来设想不强制纳入 MASTER**。
5. **执行模式与规模**：按下方「早期规模筛查」判定 small/large 与批量模式（批量是单变更内执行机制，不构成拆分/MASTER 理由）。
6. **落盘**（单目标零税：单一验收目标〔含跨仓单目标〕且无裁剪/延期/取消/待定 → 不落任何提案文件，继续第 5 步）：
   - 存在延期/取消/待定/范围裁剪，或同时满足上述三条件并拟拆分 → **禁止早退转单包 flow**，须落 `{SPEC_ROOT}/changes/<change-name>/delivery-proposal.json`（Agent 可写的非权威业务提案，CLI 读侧忽略其中任何 digest/approval/baseline 字段并实时重算）：`schemaVersion: 1`、`mode`（`split-proposal` / `single-change-with-triage`）、`sourceRefs[]`（原始目标全量引用，如 `{ id: 'A0', text: '…' }`）、`items[]`（每项 `id` / `sourceRef`（须指向某条 sourceRefs 或某交付项）/ `acceptance` / `disposition ∈ in-scope | split-child | deferred | cancelled | tbd`；split-child 须带 `targetChildId` 指向 children[].id；deferred 须带 `deferTargetOrReviewCondition`；cancelled 须带 `cancelEvidence`（用户依据））、`children[]`（`id` / `dir`（`YYYY-MM-DD-<简短描述>`，本变更目录下的子包目录名）/ `required` / `acceptanceRefs`）、`dependencies[]`（`from` / `to`（交付项或子包 id，禁成环）/ `phase` **必填且只能取 `brainstorm` | `plan` | `execute` | `archive`**——依赖生效的生命周期阶段：下游子包在该阶段的推进须等上游有效交付；实施/交付依赖写 `execute`（下游可提前 brainstorm/plan），设计依赖写 `plan`，归档顺序依赖写 `archive`（完整跑道在 run archive 入口核、轻量跑道在 flow done 归档子步核）；**不要写 build/impl/design 等业务阶段词**——结构校验直接拦，历史清单中的非法值按全阶段保守生效）、`contracts[]`（`id` / `provider` / `consumer` / `version`）——原始项一个都不能丢（每个 sourceRefs.id 必须在 items 有去向），`tbd` 不得冒充已覆盖（结构校验直接拦）。
   - `architectureAssessment`（items 含 deferred 或 cancelled 时必填；不进 manifest 摘要）：`deliveryUnits[]`（每个 sourceRefs.id 恰一条 `{ sourceRef, independentValue: boolean, lifecycle: shared|distinct, governanceNeed: boolean }`）、`masterNecessity{ required: boolean, rationale }`、`phaseSplitKind ∈ implementation | delivery | none`、`masterAlternative{ viable: boolean, summary }`（summary 恒非空：true 写拆分收益 + 保持单变更的具体问题，false 写不可行原因）、`deferrals[]`（每个 deferred 项恰一条 `{ itemId, kind ∈ committed-followup | excluded | optional-vision | data-dependent, trigger（committed-followup 必填）}`）；`required=true` 而 `viable=false` 自相矛盾（结构校验直接拦）。
   - **确认卡**：`masterAlternative.viable=true` 时 AskUserQuestion 确认卡必须把 MASTER 备选作为信息呈现（拆分收益 + 保持单变更的具体问题）；用户选延期不等于否决 MASTER；用户要 MASTER → 让 Agent 把提案改为 split-proposal（改即换摘要，旧回答自动失效，需重新确认）。
   - **口头建议拆分而未落盘提案＝漏触发**：只要你在对话里建议过拆分/分期/砍范围，就必须形成提案并经 CLI 专属确认（下一次 `--wait` 时 CLI 挂起 pendingQuestion 并打印受控选项 → 用户回答经 `--continue/--answer` 裁决消费），不得口头带过、不得静默按单包推进。
7. 提案落盘后，本阶段任何 `--done`（含早退收尾与末步收编轻量道）在提案未获专属批准/用户明确拒拆前都会被 CLI 阻断（普通「确认/继续」不授权）；下方只读快照可见当前提案/待确认问题与受控选项：
{DELIVERY_BOUNDARY}

### 模块匹配方法
读取 _module-map.yaml 后，根据用户描述的需求关键词，匹配相关模块：
- 需求中提到"登录""认证""token" → 匹配 tags/aliases 中含这些词的模块
- 需求中提到特定文件路径 → 匹配 paths 字段
- 匹配结果用于后续 design.md 的文件变更清单

### 子项目判定
- 单项目：直接确认，不需要等待
- 多项目且用户已指定：直接确认，不需要等待
- 多项目且用户未指定：列出项目列表，需要用户确认本次需求属于哪个子项目

### 早期规模筛查（判断是否该走轻量变更）
粗判前先核对上方运行时能力事实（工具能力与项目注册分开看，未知不等于不支持）。加载上下文后，用需求描述 + 模块上下文**粗判**本次变更规模（判据同 Step 8 复杂度/上下文轴——2026-09-29-brainstorm-exit-thin-default）：
- **明显 small**（满足：单上下文可吞吐的纯执行类——改文案/修 bug/样式调整/配置微调，预计无 Wave 编排/上下文分片需求）→ 输出：「此变更规模较小，建议走轻量变更；满足 micro 准入时优先 micro 极简变更」+ 一句依据，给出可照抄建议命令（--input 引号内换行合法）：
  - 满足 micro 准入（意图明确且成功标准可从需求或既有事实直接得到、范围局部可确定、无技术方案取舍、非高风险或重要契约变化、有合理验证方式）→ 优先 micro：
    ```
    sillyspec flow start --micro --change <YYYY-MM-DD-名> --route-basis "<判定依据>" --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景

    成功标准：
    - <可验证标准>"
    ```
  - micro 不满足（需 FR 绑定+design 规格约束）→ 轻量变更：
    ```
    sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景

    成功标准：
    - <可验证标准>"
    ```
  （micro / 轻量均为 2 调用协议收口）。澄清后重新判断最小充分档，不因经历过 brainstorm 必然进更重流程。用户同意则本阶段可在此收尾（`--done` 并提示转轻量变更），不必继续走完整设计流程。**前提：上方「交付边界前置核对」无未落盘的遗留项——仅存在需延期/取消/待定范围取舍、同时满足三条拆分条件（多独立价值可分别验收＋确需分别交付/验收/发布/归档/回滚/独立治理＋单变更与 Wave/批量/跨仓无法合理满足）或用户明确要求 MASTER 而未落 delivery-proposal.json、或提案未获专属批准时，`--done` 会被 CLI 阻断（禁止口头拆分带过或沉默缩减后早退）；多条验收标准/多需求/多模块可单变更完整承接，不因数量/复杂度/文件数/模块数/角色数/页面数被迫拆分或强制走完整流程。**
- **明显 large**（需要 Wave 并行编排/上下文分片/多阶段治理，或用户显式要求完整流程）→ 不要提示轻量变更，继续进入下一步「对话式探索与需求澄清」。
- **拿不准 → 继续探索**（这正是头脑风暴的职责；澄清完成后 Step 8 按同轴精判——注意：经过头脑风暴澄清的需求通常已可单上下文吞吐，出口默认收编轻量道，满足 micro 准入优先 micro）。
- 这是**粗判**，只为让明显的纯执行小变更免走设计流程；后续「生成规范文件」步骤做精判兜底（方案在澄清中缩水后按定稿重判，本步印象不作数）。

### 输出
项目现状理解摘要（3-5 句话，关键约定和架构决策）+ 可能涉及的模块列表 + 本次需求所属子项目 + （如命中）quick 建议

### 注意
- 棕地项目必须读取数据模型章节
- 模块匹配只是粗筛，后续步骤会细化
````

---

## Step 3/8：对话式探索与需求澄清

**元数据**
- optional：false
- outputHint：需求理解与决策记录草稿
- 等待配置：
  - conditionalWait：true
  - repeatableWait：true
  - maxWaitRounds：8
  - waitReason：等待用户回答需求问题或澄清
  - waitOptions：`回答见--answer` / `信息够了，进入方案讨论`
- migratedFrom：协作与复用检查 / 原型/设计图分析 / 需求范围评估 / 对话式探索 / 需求澄清 Grill

**本步出现的运行时占位符**
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 specRoot
- `<project>` → 当前项目名
- `{CAPABILITY_FACTS}` → 运行时能力事实（当次只读刷新，恢复直接落在本步时同样可见；同一渲染内前序步骤已展示则为摘要）

**提示词原文**

````markdown
### ⚡ 轻量跑判定（P0-3，2026-09-20 对撞实验驱动——需求已收敛来源走全仪探索是纯税）
**需求来源已收敛**（满足任一：--input 显式声明承接/已澄清/方案已定；fork 或关联会话已多轮澄清过本需求，你已能不问自答全部 P0 歧义；任务书/评审结论直接给定方案与边界）→ 本步可**轻量跑**：A-D 节按已收敛事实直书结论（歧义零清单、范围直裁、决策若已有则引用源会话不重问），一次性完成不再多轮追问。轻量跑不降质量底线：范围结论与决策落盘照常，仅省「明知故问」的交互轮。Grill（Step 7）与规范文件（Step 8）**不适用轻量跑、永不省**。

通过对话探索需求细节、分析原型（如有）、判断拆分/批量、并对歧义点做需求澄清 Grill。本步骤合并了原有的对话探索、原型分析、需求范围评估、需求澄清 Grill 四个环节——按下方 A→D 顺序按需执行。提问遵守「一次只问一个」（见 D 节追问策略——分层口径：P0 逐轮逐问、P1/P2 能自定的自定并标注、只有会改变产物的攒收尾一轮）：必须问的问题逐个问，能查代码/文档解决的不问；不要把多个歧义打包成一屏清单一次抛给用户（用户记不住、答不全，反而漏掉关键约束）；也不要为凑数把单个问题拖成多轮。

**规模重估（对话中如发现该升级，当场说）**：若对话或方案讨论中发现本次变更实际需要 Wave 并行编排、上下文分片或多阶段治理——超出当前档位（例：早期粗判的轻量面变成跨模块改造）——必须**当场向用户说明并给出升级建议**（如改走完整流程四阶段 / 带 `--upgrade-thick`），不静默按原档继续。档位仍由 CLI 客观定价（三轴）落值，你只能建议、不能自行升降档。

### A. 原型/设计图分析（如用户提供）
如果用户提供了截图、图片或 HTML 原型，先分析提取：
1. 识别图片中的页面结构（区域、组件、布局）
2. 提取表单字段（名称、类型、必填、选项）
3. 提取交互流程（页面跳转、按钮行为）
4. 提取标注和备注（业务规则、权限说明）
5. 展示分析结果，请用户确认遗漏
- 没有原型则跳过本节
- 图片信息 > 文字描述，不要忽略视觉信息

### B. 对话式探索
1. 从最核心的一个问题开始（用户到底想要什么？）
2. **提出问题后必须暂停等待用户回答**，不要替用户回答
3. 根据用户回答判断：信息够了 → 进入 C/D 或正常完成 / 需要追问 → 暂停等待下一个回答
4. 探索顺序（按需）：目的 → 约束 → 边界 → 成功标准
5. **先挖为什么**：不只问「要什么」，要问出「为什么现在做、不做会怎样」（动机是后续替你补全没提的那一百个决定的依据）；到本步出口仍说不清动机 → 不许进入「提出 2-3 种方案」，先把动机问出来
6. **实现方式的选择权归谁**：技术栈/平台/语言/库/存储介质这类「怎么做」的选择，问清哪些是用户有强意见要谈的、哪些是交给你选的；你选的按决策记录规则落盘并把 answer 标注「我的判断」（不是用户同意过的）
7. 提问分型（意图问开放、决策给选项）：意图/动机类问题（用户想要什么、为什么、成功什么样）必须开放式提出，不附任何示例选项——用户自己的措辞携带选项装不下的意图，给选项会锚定用户；存在可命名取舍的决策类问题才给具名选项，每个选项附一句代价，必带推荐与理由，禁止裸问「选哪个」；推荐必须以「依据：」附一手锚（file:line / 文档路径 / 盘点或调研产出引用）——无一手依据时不给推荐，降级为开放式提问并声明依据不足（推荐放大调研深度也放大调研浅度，2026-11-22 mattpocock 链路 Q1 实证：无依据推荐被用户识破）；推荐类问题把措辞写成「是」即接受推荐（如「是否按推荐方案 X 执行？」）——用户答「是/对/可以」即采纳推荐，无须重新组织答案。被问「你觉得呢/先猜一个」时给一个具体方案并标「我的判断」，不要空转追问
8. YAGNI — 砍掉不需要的功能

### B2. 分块回放（Playback——边理解边复述，与追问交替）
每理解到一块就先回放一块，别把回放攒到最后：
- 回放块 200-300 字，复述「我听到的是」——**凡是猜测都标为猜测，只有用户说过的才写成用户说的**
- 回放块结尾固定问一句：「哪里不对或漏了什么？」
- 回放与追问交替进行直到对话结束：回放 → 用户纠正 → 下一块追问 → 下一块回放；最后一块覆盖剩余部分
- 再次进入本步（`--continue --answer` 后）时，回放只复述新增/被纠正的理解，已确认且未被纠正的部分不重复回放（防上下文膨胀）
- 回放块放「**回放：**」分节、追问放「**追问：**」分节——两者分节标注，用户可分别纠正（回答的是上一轮追问时不影响回放块的语义）

### C. 需求范围评估（拆分/批量判断）
先核对本次运行时能力事实（CLI 当次只读刷新——恢复落在本步时同样可见；同一渲染内前序步骤已展示则此处为摘要）：
{CAPABILITY_FACTS}
交付边界只读快照（提案在场/待确认问题/受控选项——渲染零写盘；挂起与裁决消费只在回答路径）：
{DELIVERY_BOUNDARY}
1. **默认单变更完整交付（MASTER 默认关闭自动拆分倾向）**：多个验收标准、多项需求、多个实现模块均允许在一个变更内完整承接——由 `scale: large`、Wave 编排、TaskCard、上下文分片、跨仓任务与批量机制承载；**仅因工作量、复杂度、文件数、模块数、角色数、页面数、上下文压力或并行开发需要，不得建议 MASTER 拆分**。
   - 评估顺序与交付单元识别按 Step 2「交付边界前置核对」五步执行（① 原始需求范围 → ② 交付单元识别 → ③ MASTER 编排必要性 → ④ 本期范围与延期取舍 → ⑤ 执行模式与规模），此处不复述。
2. **AI 主动建议拆分须同时满足以下三条件（缺一不可）**：
   - 存在多个具有独立价值且可分别验收的交付结果；
   - 存在分别交付、验收、发布、归档、回滚或独立治理的真实需要；
   - 单变更 + Wave/批量/跨仓机制无法合理满足交付治理需要。
   用户明确要求 MASTER 时按用户决定进入提案与专属确认。**提出拆分建议必须同时说明「保持单变更会产生的具体问题」与「拆分获得的实际收益」**；AI 只建议，最终由用户决定。
   - 评估顺序与交付单元识别按 Step 2「交付边界前置核对」五步执行，此处不复述。
3. 满足以下条件建议走**批量模式**（单变更内的执行机制，不构成拆分/MASTER 理由）：
   - 任务数量 > 10 且任务间有重复模式（如 100 个报表、50 个表单、N 个相似页面）
   - 本质是「模板 × 数据」而非 N 个独立功能
   - 直接逐个开发会导致 plan.md 膨胀和上下文溢出
4. 满足三条件（或用户明确要求 MASTER）而需要拆分 → **同时落 `{SPEC_ROOT}/changes/<change-name>/delivery-proposal.json`（mode: split-proposal，原始目标全量映射到 items/children，字段口径见 Step 2「交付边界前置核对」）并生成 MASTER.md（frontmatter 必写 `master_schema: v1`）**；子包目录名在提案 children[].dir 定稿（后补/改名会改摘要，旧回答自动失效需重新确认）；**口头建议拆分必须落盘提案**——否则 CLI 无法挂起专属确认、独立审查按 gap/cannot_verify 拦；拆分须经 CLI 专属确认（下一次 `--wait` 时挂起 pendingQuestion 并打印受控选项，用户回答经 `--continue/--answer` 裁决），本步普通的「确认/同意/方案 A」不替代拆分批准；延期提案落盘须带 `architectureAssessment`（字段口径见 Step 2 落盘节）
5. 检测到批量模式 → 输出提示并建议用户确认
6. 都不需要（含不满足三条件的复杂/大型/多模块/多验收标准需求）→ 继续（不拆，保持单变更完整交付）

**批量模式指引**（确认后，后续 plan/execute 按此调整）：
- **不要**把每个实例列为独立任务（不要写 100 个 checkbox）
- plan 设计通用架构（引擎/模板/配置格式），任务数控制在 10 个以内
- 数据转换用脚本完成（Excel → 配置文件），不消耗 AI 上下文
- execute 每个 Wave 独立模块，Wave 间通过接口定义解耦
- verify 用脚本全量验证 + AI 抽查边界案例

**半批量场景**（大部分相似但有少量特殊任务）：
- **主簇**（>10 个相似）→ 走批量模式（引擎 + 配置）
- **小簇**（2-5 个相似）→ 走简化版批量（基于主簇模板扩展）
- **孤立任务**（1 个）→ 走标准开发流程
- 建议用「继承 + override」配置解决特殊任务，配置解决不了的才写定制代码
- 架构设计时预留扩展点（hooks/overrides）

### D. 需求澄清 Grill（对仍未稳定的歧义点）
汇总 B/C 后仍未稳定的歧义点，按类型列出：
- 术语歧义：同一个词可能指向不同实体/角色/状态
- 边界歧义：哪些场景做、哪些不做、失败怎么处理
- 前提风险：这个需求是否不该存在，是否已有更简单的现有方案
- 代码冲突：用户描述与现有代码/scan/module 文档不一致

**能通过代码或文档确认的不要问用户，先读取**：
- `{SPEC_ROOT}/docs/<project>/scan/ARCHITECTURE.md`
- `{SPEC_ROOT}/docs/<project>/scan/CONVENTIONS.md`
- `{SPEC_ROOT}/docs/<project>/modules/_module-map.yaml`
- 相关源码文件

**给每个未解决歧义分级**：
- P0：影响数据模型、权限边界、状态机/工作流、兼容策略、不可逆架构取舍、跨模块所有权
- P1：影响用户场景、验收标准、错误处理、默认值
- P2：文案、展示细节、低风险交互偏好

**执行规则（分层——2026-10-15-brainstorm-interaction-refine FR-03）**：
- P1/P2 歧义 0-2 个且无 P0：不进入 Grill 追问，在后续设计中内联处理并记录依据
- P1/P2 歧义 >= 3 个：不逐个问——agent 能自行决定的**自行决定**（写进 decisions.md，answer 标注「我的判断」），剩下的攒成收尾一轮；只有「只有用户能答且答案会改变产物」的才问
- 任意 P0 歧义：必须澄清；逐轮逐问（一次只问一个），深度优先
- **收尾一轮（一次性问完）**：把「只有用户能答且答案会改变产物」的 P1/P2 项（含 Design Grill 回收的同类项）汇总成**一轮**问题，一次问完；问完即进入「提出 2-3 种方案」，不再追问、不做第二轮
- 可判定出口：进入「提出 2-3 种方案」前，P1/P2 未决项必须为 0，或已记录为「我的判断」落 decisions.md
- 不要问用户"要不要 Grill"。由你根据歧义风险决定；只在需要业务判断/取舍时等待用户回答

**追问策略**（进入澄清时，分层口径同上）：
1. **P0 逐轮逐问**：P0 一次只问一个，深度优先
2. **P1/P2 能自定就自定**：能由源码/scan 文档/模块文档/既有决策确定，或能凭工程判断定且不改变产物的，直接定；按决策记录规则落 decisions.md 并在 answer 标注「我的判断」；只有真正需要用户判断/取舍的才等用户
3. **能查代码就不问**：问题可由源码、scan 文档、模块文档回答时，先查证并给出结论
4. **术语碰撞立即指出**：用户用词与 glossary/代码实体/模块文档冲突时，当场说明冲突并要求选择 canonical term
5. **模糊词精化**：把"账户/任务/状态/会话/执行"这类多义词拆成明确实体或状态
6. **场景压力测试**：用具体 case 逼出边界（失败重试、部分成功、历史数据、权限不足、并发修改、兼容旧配置）
7. **前提挑战优先**：如果现有设计或代码已有简单路径，先说明"可能不该新增"

**决策记录（增量落盘，防会话中断丢失）**：每解决一个有实现影响的问题（不要把闲聊都记录进去），**当场追加**写入 `{SPEC_ROOT}/changes/<change-name>/decisions.md`——不要只在对话里留草稿等「写设计文档」步统一落盘：会话随时可能中断，未落盘的决策无法跨会话恢复。记录门槛三条件（缺一建议跳过——防决策记录通胀，纯提示不设硬拦）：难逆（改主意成本高）+ 无上下文会惊讶（未来读者会问为什么）+ 真权衡（存在真替代品）。落盘规则：

- **优先跑 `sillyspec fourpiece-init --change <change-name>` 生成骨架再填语义**（2026-09-09 起：proposal/requirements/decisions 的 frontmatter/章节标题由 CLI 预生成，已存在不覆盖——手写 frontmatter/章节漏项是格式返工根源）；design.md 骨架归 `sillyspec design-init`
- 文件不存在则先创建：变更目录缺失先 `mkdir -p {SPEC_ROOT}/changes/<change-name>`；文件头部写 YAML frontmatter（`author: <git-user>` / `created_at: <now-datetime>`）+ 标题 `# 决策记录（Decisions）`
- 每条记录追加到文件末尾，格式如下：

```markdown
## D-001@v1: <短标题>
- type: architecture | compatibility | boundary | definition | process | scope | feasibility | consistency
- priority: P0 | P1 | P2
- status: confirmed | accepted | implemented | rejected | proposed | superseded | draft
- source: user | code | docs
- question: <被解决的问题>
- answer: <用户确认或代码查证结果>
- normalized_requirement: <可测试的约束>
- impacts: [FR-?, task-?, verify-?]
- evidence: <文件路径/代码位置/用户回答轮次>（源码引用写仓根相对全路径+行号，如 src/stage-contract.js:789——裸文件名在 docs-check 层1 靠 basename 全仓扫描找候选，找不到候选或关键词窗口不匹配即失效，到 pre-push 才拦，2026-09-19 实证 64 处返工）
- 故障面: <本决策引入的新失败模式>（可选，type=architecture 时建议填写）
- 退役判据: <出现什么信号时简化/删除本机制>（可选，type=architecture 时建议填写）
- 否决理由: <一句话核心劣势>（status=rejected 时必填——distill 入库前置要求，缺失则该条目不进知识库防复潮通道）
- 复潮条件: <何种信号下可重议本方案>（status=rejected 时必填）
```

- 幂等：写入前按 D-xxx@vN 查重，已存在的不重复追加；后续修正走新版本 D-001@v2 + supersedes（见 Design Grill 版本规则）
- **agent 自行决定的 P1/P2**（见执行规则分层）：source 用 code（查证得来）或 docs（文档依据），answer 标注「我的判断：…」——不写成用户同意过的，用户事后可否决
- **「只有用户能答且改变产物」的项**：不落 pending 占位条目；先在收尾一轮问出答案，再按 source: user 落盘

### 铁律 — 不要自问自答 / 等待用户
- 这是人机协作步骤：提出问题后必须暂停等用户回答，**不要在输出里模拟用户回答然后说"需求已明确"**（命令由 CLI 在下方注入）
- 需要拆分或批量模式时：列出方案并暂停等用户确认
- 不需要追问、无歧义、需求已清晰时：可正常完成本步骤（不必强行 --wait）。但「正常完成」的前提是**输出一份可否决的确认清单**——在输出里明确列出「已确认需求点清单」（逐条），让用户能一眼看到并喊停；未与用户确认过任何需求点、纯凭自身判断的场景，不得仅凭「我觉得清晰」直接放行（这是把默认共识伪装成共识的逃逸口）
- **确认清单逐条带来源标记（两态）**：每条需求点标 `[用户]`（用户原话/回答得来）或 `[推断]`（agent 推断）——`[推断]` 即待用户点头项；未与用户确认过的推断点**不得混入已确认清单**（要么在收尾一轮问掉转 `[用户]`，要么显式留在「待确认」区）
- 2-3 轮问答即进入方案讨论；达到 maxWaitRounds=8 后必须总结已确认内容与剩余风险，不要无限追问

### 自欺逃逸口对照表
要输出「本步完成」「可以直接进方案讨论」之前，先对表自检一遍：

| 念头 | 现实 |
|---|---|
| "我觉得已经够清晰了" | 清晰不等于用户确认过——没确认过的点进清单必须标 `[推断]`，并留待收尾一轮问掉 |
| "这步这么简单，跳过吧" | 简单变复杂的路只有一条：跳过的步骤 |
| "用户说『听起来不错』" | 认可的是你展示过的东西——你没写出来的描述与你的推断，都不算批准 |

### 输出
需求理解摘要（用户确认的需求点列表）+ 拆分/批量结论（如适用）+ 本步新增落盘的 D-xxx@vN 清单 + 剩余风险（如有）

确认清单每条带来源标记 `[用户]` / `[推断]`；`[推断]` 项在收尾一轮问掉或显式留在「待确认」区——两者都不带 `[用户]` 标记时不得计入「已确认」。

### 注意
- 第一次进入此步骤时，按 A→D 顺序处理；有原型先分析，再探索，再判规模，再澄清
- 用户通过 `--continue --answer "回答"` 回答后，本步骤会再次执行，此时检查是否需要追问或可以结束；再次执行时输出只需增量汇报（**新回放块 + 新追问 + 新落盘决策**），已确认且未被纠正的内容不重复回放、已落盘内容不重复输出
````

---

## Step 4/8：提出 2-3 种方案

**元数据**
- optional：false
- outputHint：方案对比和推荐
- 等待配置：
  - requiresWait：true
  - waitReason：等待用户选择方案
  - waitOptions：方案A / 方案B / 方案C

**提示词原文**

````markdown
基于需求理解和澄清结果，提出 2-3 种实现方案。
{UI_VISUAL_GUIDANCE}
### 操作
0. **先固守约束（准入门槛）**：生成方案前，先把下列来源汇总为编号硬约束清单 C1..Cn 并输出：
   - 前一阶段确认清单中带 `[用户]` 标记的需求点（`[推断]` 项不算硬约束）
   - `{SPEC_ROOT}/changes/<change-name>/decisions.md` 中 `status: accepted` 条目的 `normalized_requirement`
   - 用户原话中的硬边界（技术栈 / 禁止项 / 兼容要求 / 不可改面）
   - 已落盘 `{SPEC_ROOT}/changes/<change-name>/delivery-proposal.json` 时的全部 items（原始目标去向清单）——方案不得在方案层缩减交付范围；拆分/取舍若需调整，先改提案（改即换摘要，须重新经 CLI 专属确认），再把修订后的提案作为方案约束
   每个候选方案必须逐条满足全部 C1..Cn——任一不满足的方案**不得作为候选列入对比表**（它是违约项，不是方案）。约束清单列不出来 = 不具备生成方案的前提，先回去补齐。
   - 若两条硬约束**真实互斥**（现有条件下无法同时满足）：**先停下提冲突**——列出冲突编号、各自代价、建议取舍并在本轮向用户提问；禁止构造一个故意违反某条硬约束的假选项充作备选
1. 每种方案列出：核心思路、落点（触及模块/文件）、优势、劣势、失败模式、成本（改动面/工作量）
2. 如果上一步产生了 D-xxx@vN 决策记录，方案必须说明覆盖/违反哪些当前版本决策
3. 定稿前机制词检索（固定动作）：方案引入新机制词（如 分类/词表/枚举/门/协议/状态机——例词为举例非机制，不构成封闭清单）时，先跑 `sillyspec knowledge search --query "<机制词>"`，命中条目必读（尤其 status=rejected 的防复潮条目）再定稿方案
4. 给出推荐方案和理由
5. 用户选定方案后，把选择结果**当场追加**到 `{SPEC_ROOT}/changes/<change-name>/decisions.md`（增量落盘规则同「对话式探索」步：目录/文件缺失先创建、按 D-xxx@vN 判重）：type 用 architecture、source 用 user、question 记方案取舍问题、answer 记用户所选方案与理由要点、evidence 记方案选择轮次——方案选择是本变更最关键的用户决策，必须随答随落盘，不能只留在对话里
6. 落选方案**各记一条 rejected 条目**（防复潮——蒸馏链 rejected 通道与 knowledge 否决注入只认独立条目，落选理由埋在所选方案 answer 散文里进不了通道）：question 复用同一取舍问句，type 用 architecture、status 用 rejected，否决理由记该方案当轮的劣势与成本，复潮条件记劣势消解或成本反转的前提（如「依赖 X 下线」「改动面降到 Y 以下」）——两字段必填性见「写设计文档」步对账规则
7. **数量纪律**：合格方案目标 2-3 个；若穷尽可行路径后**只有 1 个**满足全部硬约束，**如实只报这 1 个**，并在方案后单列「淘汰方案 × 各自违反的约束编号」，禁止为凑足 2-3 个而纳入违约方案或结构雷同的变体

### 自检 — 提交方案前逐条打勾（任一不过不得提交）
| 检查项 | 判定 |
|---|---|
| 每个候选方案对 C1..Cn 全部打 ✓ | 有 ✗ 的方案 → 剔除，不进入对比表 |
| 两两方案在至少一个取舍轴（实现路径 / 依赖引入 / 改动面 / 运行成本 / 迁移成本 / 可维护性 / 失败代价）上位置不同 | 全轴位置相同 → 合并，不凑数 |
| 每个方案都写到核心思路 + 落点 + 成本 + 失败模式 | 某方案只有一行概述 → 补全或剔除 |
| 只有 1 个合格方案时已如实上报并列出淘汰项违反编号 | 硬凑 2-3 个 → 重写 |

### 铁律 — 必须等待用户选择方案
- 列出方案对比表和推荐后必须暂停等用户选择，**不要自己说"推荐方案 A"然后当用户选了**（命令由 CLI 在下方注入）

### 输出
硬约束清单 C1..Cn + 方案对比表（每方案附逐条满足矩阵）+ 自检结果（四行检查逐行打勾；有 ✗ 回到对应处理重新输出，不得跳过）+ 推荐方案

### 注意
- 方案差异要实质性的，不要为了凑数
- 推荐理由要具体
````

---

## Step 5/8：分段展示设计

**元数据**
- optional：false
- outputHint：用户确认的设计方案
- 等待配置：
  - requiresWait：true
  - waitReason：等待用户确认设计方案
  - waitOptions：确认 / 需要修改 / 补原型 / 推翻重来
- migratedFrom：HTML 原型生成

**本步出现的运行时占位符**
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 specRoot
- `<change-name>` → 当前变更名

**提示词原文**

````markdown
展示完整设计方案供用户确认；涉及 UI 改动时按下方分级决定是否生成 HTML 原型——原型动作必须在暂停之前落定，不能"等确认后再补"。

### 操作
1. 简单项目：几句话整体描述
2. 复杂项目：按模块/Phase 分段展示，每段 200-300 字
3. 展示完整设计方案（不要逐段停顿，一次性展示）
4. 分段设计含新机制时同上检索（固定动作）：设计的分段内容引入新机制词（例词为举例非机制，不构成封闭清单）时，先跑 `sillyspec knowledge search --query "<机制词>"`，命中条目必读（尤其 status=rejected 的防复潮条目）再定稿设计
5. 确认变更名（格式：`YYYY-MM-DD-<简短描述>`，例如 `2026-05-13-user-auth`——CLI 已强制：新建/改名不带日期前缀直接 exit 2）
6. 按「HTML 原型分级」三选一必填：生成原型 / 登记复用既有原型 / 写出跳过原因（见下）
7. 展示时附一节「**我替你做的决定**」（2026-10-15-brainstorm-interaction-refine FR-04）：从 `decisions.md` 摘出 `source` 非 user 的条目（代码/文档查证得来的 + agent 自行决定的 P1/P2），逐条列 D-xxx@vN + 一句话决定 + 一句依据——让用户边读方案边核这些点，不要埋在决策文件里让他自己去翻；无此类条目时写「无（全部决定均来自你的选择）」
8. 涉及拆分/取舍/延期/取消时：展示 `delivery-proposal.json` 清单（逐项 disposition 与子包目录）与受控确认指引——**本步用户的「确认」只确认设计，不替代拆分/修订的专属批准**（专属确认由 CLI 在 `--wait` 挂起 pendingQuestion、用户以受控选项回答消费）；若本步已被 CLI 绑定专属确认（渲染含「交付边界」块），用户回答须经裁决：普通「确认」归 revise 不授权，须按问题类型整段精确回答——`approve:<questionId>:<revision>:<digest8>`（或首次拆分「确认拆分」/「不拆」；承诺级修订复评「确认修订」/「拒绝修订」），否定/疑问/条件/引用 token/跨类型回答均不授权
9. 暂停等待用户确认或修改意见

### HTML 原型分级（按改动程度，不是"是否碰前端文件"）
判定对象是**改造后的界面相对现状的变化程度**：
- **免生成·登记复用**（用户已提供**可复跑**的 HTML 原型且覆盖本次 UI 面——先判本档再判改动程度）：
  - 不重画。把原型文件**复制**进 `{SPEC_ROOT}/changes/<change-name>/` 并**必须命名为 `prototype-<名称>.html`**——execute 阶段按此命名扫描注入原型引用，保留中文名/原名＝没登记＝白复用
  - 输出复用声明：原型来源路径 + 覆盖面（覆盖哪些页面/端）；只覆盖部分 UI 面时如实声明，未覆盖部分仍按下两档生成（变更目录允许多个 prototype-*.html 共存）
  - 截图/静态设计稿**不适用本档**（不可复跑）——仍按「必须生成」产出可跑 HTML
- **必须生成**（布局/结构/流程级变化）：
  - 新增页面、视图、路由
  - 页面布局变化：区域增删、骨架重排、信息层级调整（如单栏改多栏、列表改看板）
  - 新交互流程：多步流程、跨页流转、状态驱动的界面变化
  - 用户提供了截图/设计稿要求按其改造（原型即对照基准）
- **建议生成**（组件级变化、页面骨架不变）：
  - 表单重构、列表列调整、弹窗/抽屉流程等局部组件变化
  - 拿不准时默认生成——宁多勿漏，原型在 execute 阶段可直接对照复用
- **跳过**（无需生成，但必须声明原因）：
  - 文案、颜色、间距、字号、图标等样式微调
  - 纯后端逻辑/CLI/配置/文档，无任何界面变化

### 生成要求（定稿原型＝真码产物，不是手绘图）
入口文件保存到 `{SPEC_ROOT}/changes/<change-name>/prototype-<名称>.html`（目录不存在则先创建；该命名是 execute 注入契约，不改）。**本仓 local.yaml ui_prototype 段登记的形态约定优先于本节默认阶梯**（form: real-code | single-html；豁免须带 ruling 用户裁决留痕；多仓变更按触达子仓 repos override 优先——方案对比步须知会注入本仓登记态）。真码五要素：
- **与实现同方言**：用项目真实前端栈构建——组件库/设计 token/样式从项目源码或 node_modules 真实引入（例：React 项目挂真实组件而非仿制标签、Vue 项目用真实 SFC；例词非封闭清单），不手搓仿制样式；**把 token 数值抄进自定义 CSS 变量＝复刻≠引入，仍属手搓仿制**（2026-10-15 knowledge-search 实证误读）
- **可复跑**：能被本项目工具链跑起来（dev server / 组件文档页 / 构建产物均可，入口 HTML 从本地 node_modules 引真实库也行）——先查 scan 文档与现有前端代码就近发现项目原型管线，已有则复用；**历史原型先例同为单文件不构成管线存在**（51 个手绘先例是惯例债不是证据）；查无真码管线时**先单开一个轻量变更搭最小入口**（bootstrap 与业务变更分离），本变更按登记形态或降级声明执行
- **高保真＝组件即实现原料，不是「看起来像」**：布局/组件/交互按真实效果呈现，execute 阶段直接对照搬组件，不经过"看图重新翻译"；**生成档输出必带素材来源声明**（真值 token 源文件路径 / 组件来源 / 入口位置——缺声明＝无源可查，2026-10-15 server-logs-panel 实证零声明）
- **手绘单文件（自造样式）仅限一次性粗选对比，不得作为定稿原型**（frontend-apple-style 实证：手绘定稿后每条意见都要反向翻译回真实代码）；粗选定了方向，升级真码再收口
- **产物必须可溯源到源码（三通道，手写 HTML 无合法出口）**：变更目录的 prototype-*.html 必须是——①本仓原型管线的编译产物，或 ②项目真实运行面的渲染捕获产物（dev server / 预览路由渲染真实组件后离线化导出；捕获脚本可随变更交付，捕获物仍是渲染结果，禁手改），或 ③登记复用的既有真码原型。**对比稿/视觉稿同样适用：凡供用户评审决策的原型即定稿提案，无粗选豁免**（2026-10-20 dsh 会话实证：视觉对比稿手写 HTML 交付，现状凭主题默认值想象）——粗选仅限口头或一次性草稿快速比选，不落变更目录充当交付物。重做/视觉类变更的现状基线必须真实渲染捕获或用户提供的现有截图，**禁止凭主题默认值想象现状、禁止手写复刻现状**
- **例外与降级**：项目本身即单文件 HTML 方言（纯静态站）时单文件即真码，不适用手绘限定；无法同方言真码化（如目标平台无 HTML 运行面）时显式声明降级与理由请用户裁决留痕——静默降级会被收口「UI 视觉证据」探针拦下

### 铁律 — 必须等待用户确认设计
- 展示完整设计方案后必须暂停等用户确认，**不要自己说"设计已充分确认"然后推进**（命令由 CLI 在下方注入）
- 原型生成、复用登记或跳过声明必须在暂停**之前**完成（复用登记＝原型文件已按 `prototype-<名称>.html` 落在变更目录）——暂停是本步骤最后动作，用户确认后直接进入写 design.md，不会回头补

### 输出
完整设计方案 + 变更名 + 原型文件路径 或 复用声明（来源+覆盖面+登记后路径）或 跳过原因（三选一必填；跳过时写明分级依据，用户可当场否决要求补） + **「我替你做的决定」节**（source≠user 的 D-xxx@vN 逐条；无则写明）

### 注意
- 不要一次输出大段文字，按模块/Phase 分段
- 变更名必须以当天日期开头（YYYY-MM-DD-），后跟英文短横线分隔的简短描述（CLI 强制：不合规 exit 2）
````

---

## Step 6/8：写设计文档并自审

**元数据**
- optional：false
- outputHint：design.md 文件路径 + 自审结果
- preflightValidators：`['design-file-list', 'four-piece-rules']`（前置失败清单声明，2026-09-18-preflight-slimming task-04——prompt 渲染时 `renderPreflightFailures` 按 `run/prompt.js` `PREFLIGHT_VALIDATORS` 映射表只读快跑声明子集，无失败/异常恒空串零注入；`_extracted.json` 不含该键，以源码步骤定义为准）
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 specRoot
- `<change-name>` → 当前变更名

**提示词原文**

````markdown
撰写 design 文档并进行 AI 自审。

### 文件标题规则（sillyhub 平台解析识别用）
design.md 第一行标题必须用中文：# 设计文档（Design）— <变更简述>

### design.md 必须包含的章节
1. **背景**：为什么做、解决什么问题
2. **设计目标**：要达成什么
3. **非目标**：明确不做的事（防止 scope creep）
4. **拆分判断**（如适用）：为什么这样组织变更、为什么不走批量模式；**仅当用户明确要求或同时满足三条件（多个独立价值可分别验收的交付结果 + 分别交付/验收/发布/归档/回滚/独立治理的真实需要 + 单变更与 Wave/批量/跨仓机制无法合理满足）时才写拆分建议，并必须写明保持单变更的具体问题与拆分收益**；不得以工作量/复杂度/文件数/模块数/角色数/页面数/上下文压力/并行开发为由拆分；多验收标准/多需求/多实现模块可单变更完整承接，范围保全、范围取舍、规模判断与 MASTER 拆分四类判断分开陈述；**涉及拆分/取舍/延期/取消时必须显式写明交付边界结论**（单变更 / 拆为哪些子包并逐项目录 / 哪些目标 deferred-cancelled 及用户依据）与**受控确认指引**（`delivery-proposal.json` 当前 r<revision> 与摘要前 8 位、CLI 专属确认方式：`--wait` 挂起 → 用户以受控选项回答）；未经专属批准的拆分不得在本节写成已定（独立审查「交付范围完整性」与「MASTER 防误触发」项会对照用户原始来源核查）
5. **总体方案**：技术方案（分 Phase/Wave）
6. **文件变更清单**（必填）：

| 操作 | 文件路径 | 说明 |
|---|---|---|
| 新增 | NEW:src/xxx/NewFile.java | ... |
| 修改 | src/xxx/ExistingFile.java | 新增 xx 方法 |
| 删除 | src/xxx/OldFile.java | 已被 xx 替代 |

   **路径存在性核验（NEW: 前缀铁律，2026-09-17 用户反馈⑥-①前移）**：清单条目在「生成规范文件」步 `--done` 门禁会逐一核验仓内存在性——**计划新建的文件必须在路径前加 `NEW:` 前缀**（冒号后不加空格，`NEW:src/foo.js` 合法、`NEW: src/foo.js` 属书写错误）；未加前缀的新建路径会以 `design_file_ref_invalid`（幻觉路径/书写错误）在末步被拦，返工一轮。已有文件写仓根相对正斜杠路径，禁绝对路径/glob。
   **字段数据流标注**（避免新增字段到 execute 才发现没透传）：当清单含「新增/修改对外字段、接口、DTO、响应体、事件 payload、配置键」时，对应行「说明」列必须交代 producer→consumer 数据流——产出方（producer）→ 每跳流转/归一化点（序列化/反序列化/字段映射/默认值兜底）→ 消费方（consumer）。漏标 = 字段在某跳 dormant（声明了却没透传），到 execute/archive 才暴露，属设计层缺口。
   - 示例：「修改 api/server.ts：新增 quota_remaining 字段，producer=服务端 types/api.ts → 消息 envelope 透传 → 客户端 normalize（snake→camel）→ consumer=runtime/quota.ts 写入」
   - 仅改内部实现、无对外字段变动时，说明列照常写「新增 xx 方法」即可，无需数据流。

   **跨仓变更写法**（本次变更涉及 local.yaml repos: 注册的其他仓时必读；纯主仓变更跳过）：
   - 清单**按仓分段**：每个仓一个小节，标题格式固定 `## <repo-key> 仓变更`（如 `## user-service 仓变更`；可加编号前缀或（跨仓，X1-X4）这类括号备注后缀，其余后缀/写法解析不了）。plan-postcheck 文件覆盖对账按此段头解析仓归属，写成「前端仓 / backend」等其他标题 → 对账不上且会点名段头格式错误
   - 段内路径相对**该仓根**写（`src/routes/x.js`）；❌ 禁止带仓库名前缀（`<repo-key>/src/routes/x.js`）、❌ 禁止绝对路径/盘符路径（`C:/repo/src/...`）——后续 TaskCard 的 allowed_paths 与 review 对账（`git -C <仓根> diff` 产仓根相对路径）都用同一口径，前缀/绝对路径永不命中
   - 主仓文件放在第一个段头之前（无段头区域 = main），或单独写 `## main 仓变更` 段
   - repo-key 必须是 local.yaml repos: 段已注册的键（未注册先跑 `sillyspec local register-repo <key> <仓根路径>`，main 隐式不用注册）

7. **接口定义**：方法签名、数据结构（代码类任务必填）
7.5. **生命周期契约表**（涉及以下关键词时必填，否则可省略）：

   如果本次变更涉及以下任何关键词：
   session / lease / agent_run / daemon / lifecycle / state transition / complete / end / claim / heartbeat

   则必须在 design.md 中包含「生命周期契约表」章节，格式如下：

   | 事件 | 发起方 | 接收方 | 必需字段 | 状态变化 |
   |---|---|---|---|---|
   | claim lease | daemon | backend | leaseId, claimToken, agentRunId | pending → running |
   | create session | backend | daemon | sessionId, leaseId, claimToken | session active |
   | submit message | daemon | backend | leaseId, claimToken, agentRunId | append messages |
   | turn result | daemon | backend | runId, status, output | running → completed/failed |
   | session end | daemon | backend | sessionId, reason | active → ended |

   判断规则：
   - design.md 或需求中出现上述关键词 → 必须生成此表
   - 确实不涉及 → 写**紧邻豁免短语**（照抄其一）：「不涉及生命周期契约」「不适用 lifecycle contract」「生命周期契约：无/N/A」
     ——「本变更无需 lifecycle 事件」「lifecycle 状态无变化」这类宽写法**不被识别**（否定词必须紧邻「生命周期契约/lifecycle contract」）
   - 表中的每个事件 → 必须有对应代码任务、接口任务；高风险行为按测试策略配自动化测试（按风险分档，不机械强制）
   - 表中的必需字段 → 必须出现在相关 DTO/interface 定义中
   - 缺少任一事件 → 在 design.md 风险登记中明确记录

   **判定方法**：在自审阶段，如果检测到上述关键词但 design.md 中没有此表 → 自审不通过
8. **数据模型**（如涉及）：表结构/字段变更
8.5. **测试 seam 约定**（触及代码/测试面的变更必填；纯 doc/配置变更写紧邻豁免短语「不涉及测试 seam」）：
   列出本变更的测试落点 seam（seam＝观察行为的公共接口，测试写在接口层、不测内部实现），每个 seam 一行：
   - `<seam 名（CLI 命令/API 端点/导出函数等）>`：能查出 `<该层能暴露的问题类型>` / 查不出 `<该层观察不到的问题类型>`
   先约定 seam 再动码——测试努力落在关键路径而非每层乱撒；seam 取最高可用层，理想数是 1
9. **兼容策略**（brownfield 必填）：
   - 未配置新功能时行为不变
   - 新旧逻辑的回退路径
   - 不改变的 API / 表结构
10. **风险登记**：

| 编号 | 风险 | 等级 | 应对策略 |
|---|---|---|---|
| R-01 | ... | P0/P1/P2 | ... |

10b. **非功能生命周期**（进程/资源/清理面——2026-09-22 R7 dogfood 复盘新增，41 孤儿 watcher
泄漏实证：设计审查惯于覆盖 API/通道/语义面，「死亡面」无人审）：
   - 本变更是否引入长驻进程/后台任务/持有外部资源（文件锁/监听句柄/子进程）？
   - 引入 → 逐项写自灭条件（谁负责杀、何时死、父环境消失后靠什么死——不得只依赖 spawn 侧
     环境变量；参考三闸模式：首拍终态即退/外部资源蒸发连续 N 拍退/硬寿命帽）
   - 不涉及 → 风险登记表加一行「无长驻进程/外部资源，生命周期面不适用」显式留痕

11. **决策追踪**（如存在 Grill/重大决策）：
   - 列出当前版本 D-xxx@vN 决策 ID
   - 说明每个 D-xxx@vN 被哪些 FR-xxx / 设计章节覆盖
   - 标注仍未解决的 D-xxx@vN 或剩余风险
   - **多裁定组合推演**（2026-09-22 R7 dogfood 复盘新增：升厚×断点续两裁定各自正确、组合
     出归档死锁的实证）：≥2 条相互约束的裁定（状态升降/回退路径/失败语义类）时，自审必须
     做组合状态表推演——各裁定的状态叉乘 × 关键子步（如归档/重入）逐格过一遍，死锁格写
     进风险登记与调和方案；无组合面（裁定互不作用）显式记「无组合约束」一行
12. **自审**（AI 对自身设计的校验）

### 操作
1. 确认变更目录存在：`mkdir -p {SPEC_ROOT}/changes/<change-name>`（Windows 用 `mkdir {SPEC_ROOT}/changes\<变更名>` 或 PowerShell `New-Item -ItemType Directory -Force -Path {SPEC_ROOT}/changes/<change-name>`）
   - 变更名格式必须为 `YYYY-MM-DD-<简短描述>`（如 `2026-05-13-user-auth`；CLI 强制，不合规 exit 2）
2. 将确认的设计写入 `{SPEC_ROOT}/changes/<change-name>/design.md`——优先跑 `sillyspec design-init --change <change-name>` 生成骨架再填散文（决策追踪表已按 decisions.md 当前版本预填，逐行补覆盖点后把「待确认」改「已覆盖」；文件清单表骨架就位）；存量手写路径仍合法（design-init 对已存在的 design.md 不覆盖）
3. 对账整理 `{SPEC_ROOT}/changes/<change-name>/decisions.md`（「对话式探索」「提出方案」步已按增量规则随答落盘，本步做对账而非从零写入）：
   - decisions.md 是本次变更的决策台账，不是长期术语表
   - 只记录有实现/验收影响的决策，闲聊和低风险偏好不记录
   - 已落盘条目按 D-xxx@vN 判重，不重复追加；补全缺失的九字段与可选字段
   - 前序遗漏未落盘、确有实现影响的决策（增量规则漏网的），此时补写；每条记录必须有稳定版本 ID：D-001@v1、D-002@v1 ...；放弃方案属此类——「提出方案」步的落选方案若未各记 rejected 条目（否决理由/复潮条件必填），此时补记
   - 若后续 Design Grill 修正该决策，新记录使用 D-001@v2，并写明 supersedes: D-001@v1
   - 每条记录必须包含：type、status、source、question、answer、normalized_requirement、impacts、evidence、priority
   - 九字段之外可另加四个可选字段，按需填写、不强制全填（旧格式决策记录缺这些字段不受影响）：
     - 锚点：决策落点的主文件，格式 <src 路径>:<行号或符号>（status=confirmed 时必填）
     - 模块域：决策涉及的模块 ID，取自 `{SPEC_ROOT}/docs/<project>/modules/_module-map.yaml`，可多个、用逗号分隔；规划中的新模块用 NEW:模块名 前缀声明（冒号后不加空格——`NEW:foo` 合法、`NEW: foo` 属书写错误），「生成规范文件」步 --done 的模块域核验会豁免 NEW 前缀并在模块落地后补录
     - 否决理由：一句话说明为何否决（status=rejected 时必填）
     - 复潮条件：什么前提下可重新考虑该决策（status=rejected 时必填）
   - 长期术语只在 archive/scan 时再提升到 `{SPEC_ROOT}/docs/<project>/glossary.md`
4. **格式自检不做 agent 侧复刻**（2026-09-09 刀批：章节齐全/frontmatter/自审章节/D-xxx@vN 引用/生命周期豁免/UI 原型六项全部由 CLI 硬校验承担——「生成规范文件」步 --done 的 brainstorm.design.* 规则 + plan 阶段 validateDesignForPlan 同款字面检查，漏项门禁会逐条点名，复检是浪费轮）。design.md 骨架用 `sillyspec design-init` 生成（章节/frontmatter 已就位）即天然合规

### 输出
design.md 文件路径 + 自审结果

### 注意
- 自审不通过不要进入下一步
- 不确定的问题标注「⚠️ 自审存疑」
````

---

## Step 7/8：Design Grill 交叉审查

**元数据**
- optional：false
- outputHint：Design Grill 交叉审查结果
- 等待配置：
  - conditionalWait：true
  - waitReason：等待用户处理 Design Grill 发现的结构性问题
  - waitOptions：按推荐修正 / 补充回答 / 显式跳过

**本步出现的运行时占位符**
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 specRoot
- `<change-name>` → 当前变更名
- `<project>` → 当前项目名
- `{REVIEW_TIER}` → 审查分级：`self`（当前 agent 自审，ceremony 档 S0/S1）或 `independent`（强制独立子代理 + review.json，ceremony 档 S2/S3），由 `review-tier.js` 的 `classifyReviewTier` 委托 `ceremony-tier.js` 三轴风险客观定价（plan_level 降级为编排标签，不再驱动仪式档）。注入值随附 ceremony 档位菜单块（`run/prompt.js` renderCeremonyTierInjection：S0~S3 四档各一行、当前档标注、轻档附影子期注记与强制轻仪审计痕）。映射见 README「占位符总表 — 动态块占位符」
- `{REVIEW_TIER_REASON}` → 分级理由文案（如「ceremony 档 S1 判 self；blast：riskDetection.level=unit-sufficient」）。映射见 README
- `{REVIEW_JSON_CONTRACT}` → `stage-review.js` 的 `renderReviewJsonContract()` 产出的 review.json 产物契约 markdown（schema + 完整示例 + docHash 算法；brainstorm 主审查文档为 design.md）。映射见 README
- `{PRIOR_REVIEW_FACTS}` → 复审回灌块（tier=independent 时注入，self/无历史为空串）：同阶段上一轮审查的未决 findings（fail/gap，逐项核验修复）与已实证 pass 面（勿重复报告）——brainstorm 无前序阶段，只有同阶段段。`run/prompt.js` 从 `.runtime/stage-reviews/` 历史机械采集（`stage-review.js` collectSameStagePriorReview，骨架轮/他变更轮过滤）

> **降级**：当 review-tier / stage-review 注入抛异常时，`{REVIEW_TIER}`→`self`、`{REVIEW_TIER_REASON}`→`分级异常降级 self: <err>`、`{REVIEW_JSON_CONTRACT}`→精简契约提示，避免 prompt 残留裸占位符（详见 README）。

**提示词原文**

````markdown
默认执行 Design Grill，对已经写出的 design.md 做交叉审查。

### 定位
这是设计完成后的质量门，不是需求探索。目标不是继续发散，而是找出 design.md 内部、四件套之间、文档与外部约束之间的结构性矛盾。

### 审查执行方式（CLI 按 ceremony_tier 风险定价，占位符由 run.js 注入）
tier: {REVIEW_TIER}（{REVIEW_TIER_REASON}）
- tier=self（默认按需独立评审）：当前 agent 按「仪式档位菜单」执行对应档轻仪交叉审查（S0=CLI 清单核验 / S1=CLI 清单核验+定向探针抽查；S2/S3 风险档按需默认同样不强制独立评审，CLI 已出非阻断风险提示）——清单机械项一条不省
{{include: review-unsupervised-exempt}}
{REVIEW_HOST_GUIDANCE}
- tier=independent（仅用户显式要求：local.yaml ceremony.force_tier 为 S2/S3，或 MASTER 子包）：必须用 Agent tool 启动独立的设计审查子代理（独立上下文，不共享你的分析与倾向），子代理按下方交叉审查模型审查 design.md 并输出 review.json——S2=独立评审×1；**S3=双视角并联评审**：A 视角（设计机制×现有代码，按下方「交叉审查模型」与「交叉点抽取」）+ B 视角（四件套横向对账，按下方「B 视角对账清单」）两路子代理并行派发（后台方式见下方「Grill 并行化」的宿主能力前提；同步等待分支改为同步等待回传），各自写 review-A.json / review-B.json 中间件（同 stage-reviews 目录；Stage Review Gate 只认 review.json，中间件仅审计）；主代理合并为单一 review.json——checklist 项加 lens:"A"|"B" 标注来源视角，verdict 取严（任一路 fail → fail），A/B 结论冲突项在 reviewerNotes 标「双视角分歧」；第二轮只复核分歧项与首轮未决项，不重开全文。review.json 产物契约（CLI Stage Review Gate 将硬校验，schema + 完整示例 + docHash 算法如下，照抄改值）:
{PRIOR_REVIEW_FACTS}
{REVIEW_JSON_CONTRACT}
  子代理只产出 review + Unresolved Blockers，**是否调用 sillyspec run brainstorm --wait 仍由你（主 agent）根据其 verdict 决定**（子代理不直接操作 CLI 状态机）。
  **子代理执行纪律（坑 review-subagent-stall，2026-09-15 wp EHS 会话实证：独立审查 94 分钟无收敛被用户三催、写通道故障空转 35 分钟）**：
  - 时间盒收敛：审查子代理的调研是收敛动作不是发散——必读材料读完即逐条出结论并落盘 review.json；仅个别结论存疑时定向补证，禁止循环扩大核验面（连续读文件 10+ 次仍零结论 = 立即停止扩展、基于已读材料收敛）。
  - 写通道降级：子代理{{include: review-subagent-discipline}}

  **审查经济学三律（2026-09-20 对撞实验实测驱动——前置阶段 23 分钟审查等待的结构性收口）**：
  - **批量取证预算硬钳（时间盒的数字化形态）**：子代理审查是「按清单作答」不是「自由调研」——取证动作硬上限 **10 次**（设计审查 ≤7 次必读取证+≤3 次定向补证），鼓励**批量取证**：一条 bash 内 `sed -n 'A,Bp;C,Dp'` 读多段、`grep -n` 批量锚点、多文件串联——单文件整读仅限主审文档 design.md 与决策台账 decisions.md（2026-12-03 dogfood 实证：逐个 Read 19 文件耗 29 分钟 vs 批量取证 33 次 bash 10 分 41 秒覆盖 20+ 文件，差距在取证密度不在模型）；到达即基于已读材料出 verdict，禁止「再确认一下」式续读（2026-09-20 实证：48 请求审一份 287 行 design = 17 分钟纯等待，根因是审查者陷入自由调研）。派发 prompt 必须明示此预算。
  - **FAIL 后增量复审（禁全文重审）**：首轮 verdict=fail → 你修复阻断项后，先跑 `sillyspec register-stage-review --change <变更名> --stage brainstorm --refresh-hash` 把 docHash 从占位钉成修订后真实值（增量复审必须对着修订后的文档），再 **resume 同一审查子代理**（SendMessage 回原 agent）只发修复说明与 diff，要求它仅验证「首轮阻断项是否解决」——不重开全文审（2026-09-20 实证：resume 增量复审 64s/8 调用 vs 新子代理全文审 322s/26 调用 = 5 倍差距）。复审 review.json 的 checklist 追加增量复核行（item 含「增量复审：首轮阻断项 N 条」），verdict 按增量结果改判；**改判 pass 时必须同时把 reviewScope 更新为 { "mode": "incremental", "coveredItems": [<首轮阻断项清单>], "fullReReview": false }**——gate 校验将对 pass+incremental 输出「增量通过：仅覆盖首轮 N 条，未全文复审」警示行，你的汇报必须原样带上该覆盖面声明，禁止把增量 pass 表述为整体通过（2026-12-03 dogfood 实证：9/9 增量 pass 被读成整体通过）。原 agent 已不可 resume（会话过期等）才允许新开子代理（此时 prompt 里附首轮 review.json 阻断项，仍只验阻断项）。
  - **Grill 并行化（fire-and-forget，仅宿主能力允许后台时）**：**先核对上方「宿主能力判定」**——仅当判定为「可用后台」（SILLYSPEC_BG_TASK_AWARE=1 或本机交互宿主自识别）时：tier=independent 派发审查子代理用 **run_in_background: true**，然后**立即进入 Step 8 生成规范文件**——不阻塞等待审查结果（Grill 平均可省 15 分钟墙钟）。Step 8 产出完成、即将 `--done` 本步骤前，回收子代理结果：verdict=pass → 直接完成；verdict=fail → 走上条增量复审流程；子代理仍在跑 → 轮询等待（它有 12 请求预算不会发散太久）。Stage Review Gate 在 `--done` 时仍硬校验 review.json 在场——并行化省的是墙钟不是门。**同步等待分支（受管会话 / 无能力信号）禁止 run_in_background**：派发审查子代理后须在本次工具调用内等其回传结果，再进入 Step 8 / `--done`；会话结束≠阶段完成。
  - **审查只读纪律（审查员是法医不是外科医生——并行化的前置安全条件）**：审查子代理的工具面**只读**（Read/Grep/只读 Bash 如 cat/ls/git log/git diff）；**禁止 Edit/Write 任何被审产物**（design.md/四件套/源码），唯一可写文件是 review.json。发现问题 → 写进 review.json 的 checklist/blockers 由主代理修复（2026-09-20 实证：Grill 审查员在审查窗口直接 Edit design.md 15 处——主会话零请求窗口铁证——三重危害：独立性破坏〔自己审自己改，pass 有效性打折〕、责任链断裂〔修改未经主代理复核即生效〕、回合数爆炸〔边审边改 48 回合 vs 正常 12~15〕）。与上条并行化叠加时本纪律是硬前提：审查员后台改文件的同时主链在前台写后续产物 = 同文件双写竞态。
  - **三档平铺（产出面显性化）**：审查子代理的最终文本摘要必须三档平铺——①阻断项 ②实现者视角追问 ③**非阻断 gap**（checklist note 逐条外显，含文档一致性/计数/口径类发现），各成一节逐条列出；禁止只展开阻断项而把追问与非阻断项折叠进 review.json 不外显（2026-12-03 dogfood 实证：S2 实际发现 24 条只展示 9 条阻断项，非阻断面被折叠造成「发现少」错觉——同变更对照裸审全等级平铺 20 条的观感差）。
  - **子代理 model 档位建议**：审查任务是「读＋比对＋判定」，不共享主代理的实现上下文——派发 Agent tool 时 model 参数用宿主可用的轻快档（如 haiku/flash 级）；主模型档位留给设计与实现（2026-12-03 dogfood 实证：flash 级审查 10 分 41 秒产出全等级报告，单位 token 发现效率高于主档位子代理的逐文件审法）。

### 仪式档位菜单（ceremony_tier 按 risk 客观定价——注入的 tier 行已标注当前档）
- S0：CLI 清单核验——按下方交叉审查模型/交叉点清单机械逐项核对（零 token 发散），结论逐条附证据锚点，无需独立子代理
- S1：CLI 清单核验 + 定向探针抽查——机械项全查之外，对最高风险的 1-2 个交叉点做定向源码探针（读相关实现验证设计假设），无需独立子代理
- S2：独立评审×1——一个独立审查子代理完整执行下方交叉审查模型并产出 review.json
- S3：双视角并联评审 + Grill 深查——A 视角查设计机制与现有代码的结构性矛盾/一致性，B 视角查四件套横向对账（数据模型完整性/FR↔决策↔任务覆盖/计数与路径一致/文档自洽）；两路并行、合并后标 lens，仅分歧项与首轮未决项进第二轮复核；对 P0 歧义逐一压力测试（Grill 深查）
当前档以注入的 ceremony_tier 行为准（run.js 注入 {REVIEW_TIER} 时随附菜单并标注）；档位由 blast/span/friction 三轴客观计算，agent 自报只可升不可降——按当前档如实执行，不自行升仪或降仪。按需独立评审：tier=self 为默认（不强制独立评审；S2/S3 风险档仅出非阻断提示），仅 tier=independent（用户显式要求 ceremony.force_tier S2/S3 或 MASTER 子包）时走独立评审；独立评审通道全不可用时按上方评审豁免处理（写 review-unsupervised.md 声明，不自审表演）。

### 默认行为
1. 默认必须执行一次交叉审查；不要让用户凭主观判断决定"要不要 Grill"。
2. 只有以下情况可以轻量跳过，并必须记录原因：
   - 用户明确要求 no-grill / 显式跳过
   - 文档是一页以内、单模块、无状态流转、无 schema/API/兼容策略变更
   - ceremony 档为 S0（客观定价已是最低仪式档）且只改 1-2 个文件——S0 的 CLI 清单核验仍要执行，跳过的只是发散深查
3. 即使跳过，也要输出"Design Grill skipped"和原因，不能静默跳过。

### 输入材料（材料包基准面——CLI 注入素材半边＋主代理补点名半边，2026-09-19-review-material-cli-wiring）
1. **评审材料包（基准面——checklist 逐条只对本包作答）**：CLI 已机械组装注入下方（src/review-material-pack.js assembleStageReviewMaterials('grill-first')：design 要点 digest＋文件清单）；「五个交叉点」节留位——派发前由你补齐五点（每点 title＋file:line 锚，如需源码片段按同文件 extractSnippets 口径附），留空则评审者按 cannot_verify 列缺件。tier=independent 时把补完的整包贴进子代理派发 prompt：
{REVIEW_MATERIALS}
2. 包外文件可按需定向查证（列明查过的文件），**禁止全量扫读仓**——矛盾经常藏在交叉处，定向读那一处，不读整个仓。
3. **自检首项（先于一切审查项）**：材料包是否足以逐条作答下方审查清单；不足以作答→cannot_verify＋在 requiredEvidence 列缺件（缺什么列什么——这是包质量问题不是你的问题），不要靠全量扫读自救。
4. decisions.md 全文可读（决策条目是审查对象本体，不属于扫读面）。

### 交叉审查模型
按三层检查并输出 cross-check matrix：
1. **定义层**：模糊概念是否有可测试定义。例如"高可用""异常数据""本地缓存""重试"。
2. **一致性层**：跨章节/跨产物是否打架。例如数据流 vs 容错策略、schema vs 输入格式、非目标 vs tasks。
3. **可行性层**：关键假设是否有来源。例如 P99 延迟、上游 SLA、缓存 TTL、数据量、权限模型、兼容旧配置。

### 交叉点抽取
重点找这些交叉点：
- 模块 A 依赖模块 B 的实体/状态/接口
- requirements.md 的 FR 与 design.md 的数据模型/API/状态机
- design.md 的容错策略与数据流、缓存、重试、回滚
- tasks.md 的执行范围与 design.md 的非目标
- decisions.md 的 D-xxx@vN 与 design.md 当前说法
- scan/module docs 或源码中的真实约束与 design.md 假设
- 涉及角色/权限/字典类数据时，实证不能只看静态定义：须以生产查询口径可解析到目标结果——用真实租户/库下可执行的查询（如按 enname+tenant 查询）确认返回非空，仅 enname 存在不算通过
- 涉及新页面/前端路由时，用户入口 × 菜单/注册 DML 对账：入口路由与菜单表、角色-权限注册 DML 逐一对账——能点到的入口必有对应菜单与授权注册行，菜单/注册 SQL 必须出现在交付清单（design.md 文件变更清单或 db/ 脚本）
- **承诺可兑现性**：design 的每个可测承诺（如 at-least-once / 不重不漏 / 恒定窗口）逐条过最坏输入四维——乱序到达、并发写、会话或变更切换、多工作区作用域——实现能否兑现？不能兑现则降级承诺文案或改取简方案（如全量重拉结构性消灭整类时序缺陷），禁止立兑现不了的承诺（R14/R15 对撞 5 个 P1 全落此维，pytest 覆盖不到）
- **三方对齐**：spec 文本、design、实现三者的取舍矛盾必须二选一对齐——不许"实现跟 design、spec 跟 design"各说各话（增量 vs 全量、有上限 vs 无上限是归档审计翻出的主型）；design 拒绝备选方案的理由不得同样适用于自选方案（自我论证矛盾）
- **清单外开放发现**：清单逐条作答之外，独立回答三问并给证据锚点——(a) 是否已有被现有模块/知识库覆盖的方案（查模块文档或知识检索，点名锚点）；(b) 是否存在显著更简单的实现路径（重复造轮子/过度设计）；(c) 清单之外本设计最大的风险面是什么？三问各答「有/无 + 依据」，有发现进 Unresolved Blockers 或推荐修正
- **交付范围完整性**：对照上方「用户原始需求来源」独立核查是否存在多个独立验收目标、隐式缩减、遗漏交付项或口头建议拆分但未落盘 delivery-proposal.json；原始来源缺失或仅采集到确认类回答时必须标 gap/cannot_verify，禁止假装通过
- **MASTER 防误触发**：拆分提案/建议是否仅在用户明确要求或同时满足三条件（存在多个具有独立价值且可分别验收的交付结果；存在分别交付、验收、发布、归档、回滚或独立治理的真实需要；单变更 + Wave/批量/跨仓机制无法合理满足交付治理需要）时提出，并说明保持单变更会产生的具体问题与拆分获得的实际收益；仅因工作量/复杂度/文件数/模块数/角色数/页面数/上下文压力/并行开发需要而建议拆分应标 gap；多验收标准/多项需求/多个实现模块可单变更完整承接，范围保全、范围取舍、规模判断与 MASTER 拆分不得混为一谈；普通单变更不得新增必填长表/必调命令/额外确认轮次或要求用户主动声明「不拆分」
- **延期绕过 MASTER 评估**：对照上方「用户原始需求来源」核查——存在 deferred/cancelled 项时 architectureAssessment 是否在场且 deliveryUnits 覆盖全部原始项；masterNecessity.required=false 的 rationale 是否对全部交付单元评估（而非仅 in-scope 子集）；deferrals[].kind 是否与用户原话一致（承诺后续交付不得标 optional-vision 或 excluded）；masterAlternative.viable 双向复核——true 须已在确认卡展示备选，false 须属实（summary 所写不可行原因对照原始来源成立）；分期表述（分三期 / 先做第一期 / 后面再做 / 单独立项）不得作为拒绝 MASTER 的依据；任一缺口标 gap
其中「涉及角色/权限/字典类数据时…」与「涉及新页面/前端路由时…」两条为命中条件注入项：变更涉及对应面时必查。

### B 视角对账清单（S3 第二路专用——四件套横向对账）
S3 的 B 视角子代理按下列四类逐项对账，产出 checklist（lens="B"）：
1. **数据模型完整性**：表/列/约束/外键是否齐全；禁止用可变的展示名或字符串当关联键；可空列参与唯一约束时须声明 NULLS NOT DISTINCT 或改 NOT NULL。
2. **FR↔决策↔任务覆盖**：每条 FR 至少一条决策与一个 task 承接；决策覆盖矩阵与 design 决策追踪表的编号一致（无系统性错位）。
3. **计数与路径跨文档一致**：端点/任务/测试槽/决策条数在 requirements/design/tasks 间一致；候选/落盘路径（如 proposed/）在生命周期契约、FR、文件清单中形态一致。
4. **文档自洽**：同一行为在不同 FR/章节的相反结论必须显式裁决；downgrade 与 forward 的关联键/口径对称。

### 问答处理
1. 先自动交叉审查，不要一上来问用户。
2. 没有结构性问题：正常完成，输出"Design Grill passed"，附 cross-check matrix。
3. 发现问题：
   - 对能从代码/文档确定的问题，直接给出推荐修正。
   - 对需要业务判断的问题，每次只问一个最关键问题，然后等待用户。
   - P0/P1 未决项必须进入 Unresolved Blockers，不能带着进入 plan。
4. 用户回答后，更新 design.md 和 decisions.md；如果推翻旧决策，新增版本 D-xxx@v2，而不是覆盖 D-xxx@v1。

### 实现者视角追问（builder check——与上方交叉审查并行执行，不替代它）
交叉审查问「文档自身矛盾吗」；本节问「照这份文档，我能建出它吗」。两问正交，都要做（tier=self 时你依次自问两遍并分节输出）：
- **tier=independent（S2/S3）**：把下列四要素追加进审查子代理的派发 prompt（作为同一子代理的第二项任务，不额外计请求预算）：
  - 你是一位有才华的 [领域] 工程师，被交予本设计文档，要据此制定实现计划，**你联系不到写文档的人**
  - 只报告你「必须被回答、否则得靠猜、而猜错会出事」的问题；每条附「为什么答案会改变产物」，按重要性排序
  - 跳过：文档已显式留给实现者的部分、你自己能合理决定的、措辞挑刺
  - 没有重要问题 → 回答 `nothing important left`
  - 写成 review.json 的 `reviewerNotes` 一节：`## 实现者视角追问` + 逐条问题与理由（**不新增 schema 字段**——去向钉在现有 reviewerNotes，Stage Review Gate 照常读）
- **tier=self（S0/S1）**：以实现者身份快读一遍 design.md，同样三个跳过条件，输出「实现者视角追问」小节（可空 = nothing important left）
- **回收分三堆**（两档都适用）：
  1. **文档/对话已答** → 把答案补进 design.md 对应章节，不改决策
  2. **minor（不改变产物的猜测点）** → 你自己定，按决策记录格式落 decisions.md 并标注「我的判断」
  3. **只有用户能答且会改变产物** → 进「对话式探索」的收尾一轮（一次性问完，不做第二轮）；无法回退到前一步时挂 Unresolved Blockers

### decisions.md 版本规则
```markdown
## D-001@v2: 缓存异常时的 fallback 语义
- type: architecture | compatibility | boundary | definition | process | scope | feasibility | consistency
- priority: P0 | P1 | P2
- status: confirmed | accepted | implemented | rejected | proposed | superseded | draft
- supersedes: D-001@v1
- source: design-grill
- question: §3 数据流与 §7 容错策略冲突时以哪个为准？
- answer: 采用 §7 的重试语义，缓存只作为只读 fallback。
- normalized_requirement: TTL 过期且上游仍异常时返回 stale 标记，不刷新缓存。
- impacts: [FR-02, task-03, verify-02]
- evidence: design.md §3/§7, src/cache/...
- 故障面: <本决策引入的新失败模式>（可选，type=architecture 时建议填写）
- 退役判据: <出现什么信号时简化/删除本机制>（可选，type=architecture 时建议填写）
- 否决理由: <一句话核心劣势>（status=rejected 时必填——distill 入库前置要求，缺失则该条目不进知识库防复潮通道）
- 复潮条件: <何种信号下可重议本方案>（status=rejected 时必填）
```

### 输出格式
```markdown
## Design Grill Result
status: passed | needs-user-input | blocked | skipped

## Cross-Check Matrix
| ID | 层级 | 交叉点 | 证据 A | 证据 B | 结论 | 决策 |
|---|---|---|---|---|---|---|
| X-001 | consistency | 数据流 vs 容错 | design §3 | design §7 | conflict | D-001@v2 |

## Question Distribution
| 分类 | 数量 | 含义 |
|---|---|---|
| immediately_answered | N | 心里清楚但文档缺失 |
| needs_thinking | N | 需要用户判断 |
| unresolved | N | 真正设计漏洞 |

## 实现者视角追问
（四要素口径；无重要问题写 "nothing important left"）
| ID | 问题 | 为什么答案会改变产物 | 分堆（已答/我的判断/需用户） |
|---|---|---|---|
| B-001 | ... | ... | ... |

## 非阻断 gap（三档平铺第三档——禁止折叠进 review.json 不外显）
（checklist note 逐条：文档一致性/计数/口径/命名类发现；无则写「无」）
| ID | 发现 | 位置 | 建议 |
|---|---|---|---|
| G-001 | ... | ... | ... |

## Unresolved Blockers
| ID | priority | 问题 | 阻塞原因 | 下一步 |
|---|---|---|---|---|
```

### 铁律 — 等待用户
- 发现 P0/P1 结构性矛盾且需要用户判断时，暂停等用户（命令由 CLI 在下方注入）
- 「只有用户能答且会改变产物」的问题（本步交叉审查 + 实现者视角追问合计）攒成**一轮**问完即止，不做第二轮
- 用户显式跳过时必须在 decisions.md 记录 accepted risk；P0/P1 skip 仍必须写入 Unresolved Blockers
- 完成前必须确认没有 P0/P1 unresolved blocker，否则不能进入 plan。
````

---

## Step 8/8：生成规范文件

**元数据**
- migratedFrom：用户确认并生成规范文件（去确认门控：设计已在 Step 5 确认过，末步不再暂停等确认）
- outputHint：无（源码 step 对象未定义）
- preflightValidators：`['design-file-list', 'four-piece-rules']`（前置失败清单声明，2026-09-18-preflight-slimming task-04——本步 `--done` 消费 brainstorm.design.* 门禁，事前清单与事后门禁同源；`_extracted.json` 不含该键，以源码步骤定义为准）
- 等待配置：无（可直接 `--done`）

**本步出现的运行时占位符**
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 specRoot
- `<change-name>` → 当前变更名
- `<git-user>` → `git config user.name`（失败为 `unknown`）
- `<now-datetime>` → `YYYY-MM-DD HH:MM:SS`（执行时刻）
- `{FR_INDEX_DIGEST}` → 触达域现行 FR 索引注入（`fr-index.js` readActiveFrDigest，2026-09-18-fr-index-l1）：按变更触达域命中 `knowledge/fr-index/` 的现行 FR 条目清单，供 proposal.md 新 FR 块写承接行；无命中替换为「首批需求」提示，注入失败降级单行说明

**提示词原文**

````markdown
按变更规模生成规范文件并给出实现路径建议（设计已在前置步骤确认过，本步不再暂停等确认，生成后展示摘要即可）。

### 规模评估（展示前先做）
按**复杂度/上下文轴**判断本次变更规模（2026-09-29-brainstorm-exit-thin-default：此前文件数轴「≤2 文件才 small」与选道表第 3 行的复杂度措辞不一致，且模糊需求探索完很少只碰 2 文件——出口几乎必然走完整流程，实测坐实）：
- **small（收编轻量道）**：单上下文可吞吐——预计无需 Wave 并行编排、无需上下文分片（单会话吃得下全部任务）、无多阶段治理/设计期人机对抗需求
  - **small 内重判最小充分档（澄清后重新判断最小充分档，不因经历过 brainstorm 必然进更重流程）**：满足 micro 准入（意图明确且成功标准可从需求或既有事实直接得到、范围局部可确定、无技术方案取舍、非高风险或重要契约变化、有合理验证方式）→ 优先 `sillyspec flow start --micro --change <变更名> --route-basis "<判定依据>"` 收编（adopt --micro：brainstorm 四件套保留不删不覆盖，按 micro 语义收口）；micro 不满足（需 FR 绑定+design 规格约束）→ `sillyspec flow start --change <变更名>` 收编
- **large（完整流程四阶段：brainstorm → plan → execute → archive）**：需要 Wave 并行编排、或单任务规模大需上下文分片、或多阶段治理、或用户显式要求完整流程
  - **反判据（2026-10-14-scale-large-evidence，deploy-release-notes 实证：零建表定稿被早期印象判 large 走了完整流程）**：跨多端/多仓/多文件**不是** large 依据——轻量道支持多文件与跨仓交付；任务间**顺序依赖也不是**（B 等 A 的契约/产物正是轻量道任务循环的天然形态，一波等一波不构成 Wave）。Wave 证据=存在**可真并行**的任务簇（互相不等）**且单会话上下文吃不下**，两条同时成立才够 large
  - **Wave 证据落盘**：判 large 时必须在 design.md（总体方案/Phase-Wave 处）写明——哪些任务簇可真并行、单会话上下文为何吃不下；**写不出 Wave 证据 = 改判 small**
  - **按定稿方案重判**：Step 2 早期筛查只是路由粗判，方案在澄清中缩水（砍建表/砍迁移/砍端点）后必须按**定稿实质**重判——沿用早期筛查印象会把已缩水的方案误判厚（实证：plan 阶段自判单会话执行〔execution_mode=main〕反证 Wave 并非真需求）
- **拿不准 → small**（与 thin-default-flip 同哲学：预判反诱发误升厚——R16 实证；升厚留运行时证据：实测失败自动升厚＋--upgrade-thick 用户决策）
在 design.md frontmatter 写入 `scale: small` 或 `scale: large`（frontmatter 不存在则补 `author`/`created_at`/`scale`）。规模决定下面的产物范围和实现路径。
（注：早期「加载项目上下文」步骤已做过一次粗判并可能建议过走 quick；此处基于 design 方案实质做精判兜底——判据同轴，方案缩水后按定稿重判、早期印象不作数。）

### 操作
1. **按规模生成规范文件**：
   - **scale=large**：在 `{SPEC_ROOT}/changes/<change-name>/` 下生成完整四件套（design.md / decisions.md 可选 / proposal.md / requirements.md / tasks.md），实现路径 → `sillyspec run plan --change <变更名>`
   - **scale=small**：只生成/补全 design.md（proposal/requirements/tasks 由轻量变更机器稿补齐），实现路径 → 满足 micro 准入优先 `sillyspec flow start --micro --change <变更名> --route-basis "<判定依据>"` 收编（micro 极简变更收编头脑风暴产物，2 调用收口；四件套保留不删不覆盖），否则 `sillyspec flow start --change <变更名>`（轻量变更收编头脑风暴产物，2 调用收口）
   - 两种规模都执行 `git add {SPEC_ROOT}/changes/<change-name>/` — 暂存本变更的规范文件（精确到变更目录，勿用 .sillyspec/ 整目录——会裹挟其他活跃变更；不要 commit，由用户通过统一提交工具处理）。**平台模式跳过 git add**（specRoot 不在 sourceRoot 的 git repo 内）

2. 生成完成后展示 design.md 摘要 + **规模评估结果（small/large + 一句依据）** + 实现路径建议，告知用户“如有异议直接说，可修改文件、改 scale 或 --reopen 回退”（不暂停，展示完直接 --done）

所有规范文件头部必须包含 YAML frontmatter：
```yaml
---
author: <git-user>
created_at: <now-datetime>
---
```

### 产物格式模板（出上下文——R16 减负批次 2026-09-24）
proposal.md / requirements.md / tasks.md / decisions.md 四份产物的完整格式模板**不再内嵌本说明书**（每轮全量回放是 brainstorm 段 token 膨胀主源），已由 CLI 落盘：
`{SPEC_ROOT}/.runtime/templates/brainstorm-artifact-templates.md`
**生成任一规范文件前先 Read 该模板文件一次**，严格按模板结构与 frontmatter 产出——缺章节/缺 frontmatter 会被本步 --done 门禁逐条点名（brainstorm.design.* / four-piece 规则），届时重读模板修复即可。
模板要点速览（细则以模板文件为准）：proposal=动机/关键问题/变更范围/不在范围内/成功标准；requirements=角色表 + FR-XX GWT 块（含覆盖决策行与承接行）+ 非功能需求 + 决策覆盖矩阵；tasks=task-NN checkbox 骨架（只列任务名，plan 阶段展开写回）；decisions=D-xxx@vN 九字段 + 可选字段（锚点/模块域/否决理由/复潮条件/故障面/退役判据）。

### 触达域现行 FR（FR 索引注入，2026-09-18-fr-index-l1）
{FR_INDEX_DIGEST}
写作纪律（防重复 FR——L1 索引实验的承接数据源）：改写/取代上列已有行为 → 对应新 FR 块**必须加承接行**引用全局 id（如 `承接: FR-core-engine-003`，多个逗号分隔）；全新行为 → 新 FR 块不加承接。承接行在归档时由 CLI 翻旧条目 superseded 并建取代链。

### 后续变更包处理
**MASTER.md 头部铁律**：本步新建/改写的 MASTER.md **必须在 frontmatter 写 `master_schema: v1`**（无此头的 MASTER.md 被视为历史件只读不接管；历史目录并存新 delivery-proposal.json 会报 `legacy_master_conflict` 阻断）。**拆分必须经 CLI 专属确认（pendingQuestion 受控裁决）后才生效；获批后由 CLI 在完成门固定序自动建包**——存在未决/未批提案时本步 `--done` 会被 CLI 阻断（含 scale=small 收编轻量道）；用户明确「不拆」则不建子包目录、按单变更继续。

如果 MASTER.md 中规划了后续变更包（拆分后的子阶段）：
1. **不要手工 mkdir 建子包目录或手写四件套骨架**（会与 CLI 自动应用双写/改摘要）：由 CLI 在 B 校验迁移之后自动执行 `applyApproved` 生成子包目录、四件套骨架、父回链与独立 `master-ownership.json` 并发布 active；失败保留现场补缺。
2. 纯骨架不豁免设计四节与批准门：子包目录出现后仍须各自进入 `brainstorm`（或独立选轻量）补齐 design 四节/需求/验证方式并完成批准，不得凭文件存在直接执行或计入交付。
3. 父包 plan 完成后下一步指向可启动子包的 `brainstorm`（列出可启动子包、受阻原因、缺件与恢复位置），**不得自动进入父包 execute**，也不代用户启动子包或把目录存在视作交付。
4. 子包可独立选择 small/large 与轻量/完整流程，不因父包是 MASTER 强制所有子包走完整流程；等待/交付时点以真实阶段完成、QA 证据与 `deliveryRoundId` 为准。

### 输出
所有规范文件路径（含后续变更包目录列表；未获批拆分时明确写「无子包创建——待专属确认/由 CLI 自动建包」）

### 注意
- 本步不再等待用户确认，生成完成后直接 --done；用户事后提出修改/推翻时，修改对应文件或用 --reopen 回退重做
- 禁止自动 commit
- 推翻重来回到「对话式探索与需求澄清」步骤
- 表名/字段名/类名必须来自真实代码或标注"新增"
- 如果存在 decisions.md，requirements.md 必须引用全部当前版本 D-xxx@vN；没有覆盖的 D-xxx@vN 必须标注为剩余风险
- 如果 Design Grill 产生 P0/P1 unresolved blocker，必须回到 design 修正，不能进入 plan/quick
- tasks.md 只列任务名，细节在 plan 阶段展开
- **规范 md 文件标题用中文**（sillyhub 平台解析识别用，frontmatter 在标题之前）：tasks.md 标题用 # 任务清单（Tasks）（proposal/requirements/tasks/decisions 见各自模板 + design 见「写设计文档并自审」步；均含 frontmatter + 中文标题）
````
