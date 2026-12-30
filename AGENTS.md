<!-- SillySpec v4.0.3 — 由 sillyspec init 生成，可自由编辑；重跑 init 同版本不更新 -->

# Agent 指引

## 项目说明
本项目使用 **SillySpec** 管理变更，采用文档驱动开发。SillySpec 是给 Agent 调用的 CLI 流程控制器：你通过 CLI 告诉它"我在哪"，它告诉你"下一步做什么"；你执行步骤，它校验产出、推进状态，人类只在关键决策点介入审批。要考虑多 agent 同时操作代码，代码随时可能变化。所有变更以稳定、可用、可维护为目标，按生产级标准处理。

## 子代理豁免
被派发/派生的子代理（subagent）不执行本流程：不运行 sillyspec 流程命令（立项/批准/收口/归档/推送等），只完成派单任务并回传结果——变更状态所有权归派单的主会话。子代理发现流程前提不满足时在回传中报告，由主会话处理。

## 黑盒使用（原则）

禁止读取 SillySpec 实现源码（node_modules/sillyspec/src 或工具仓 src/）查命令、门禁或恢复方式；依据只有 CLI 输出、`sillyspec help <命令>`、`sillyspec next --change <名>`；阻断按 `next_actions` / `resume_command` 执行；`--json` 下看 stderr 尾行 `sillyspec_result`。

- 不确定命令用法：`sillyspec help <命令>`（无参列全部顶层命令）；不确定下一步：`sillyspec next --change <名>`。
- 阻断输出：stderr 七段（当前阶段 / 当前任务 / 阻断原因 / 缺失条件 / 下一步 / 完成后 / 是否需要用户决策）或 `--json` 的 `next_actions` / `resume_command`；照抄执行下一步，不要自行编造命令。
## 输出精简与读码顺序
- 按当前阶段给该给的信息（7 形态：micro / 普通轻量 v3 / brainstorm / plan / execute / archive / master），其他详细规则按需展开（`sillyspec help <命令>` / 提示词全文可查）。
- 业务源码阅读顺序：任务卡/用户需求 → 模块知识与已有事实 → 相关符号/接口/调用关系 → 目标代码片段 → 必要时扩大；禁止无目的全仓扫读（先列范围再读）。

## 选道（动手前先对号入座）

**最小充分流程原则**：未指定流程时按「最小充分阶梯」判断——满足 Micro 条件**必须优先** micro；不满足再普通轻量；还不够再完整流程；确有多个独立交付单元且需要分别验收/发布/回滚/治理才 MASTER。**更重的流程必须有具体的额外治理需要。**

| 需求形态 | 走法 |
|---|---|
| 用户显式说「micro / 极简 / 不用写三件文档」，或满足 Micro 条件（意图明确且成功标准可从需求或既有事实直接得到、范围局部可确定、无技术方案取舍、非高风险或重要契约变化、有合理验证方式） | **micro 极简变更（第一优先，智能选道默认开启）**：`flow start --micro --change <名> --input "<...>" --route-basis "<判定依据>"` 自动选道（`.sillyspec/local.yaml` `routing: auto` 缺省；写 `routing: manual` 关闭回退仅用户显式授权；用户显式指定流程最高优先）→ 只产 tasks.md（无三件规格文档）→ 规格审批：无需（Micro 免规格审批，直接实施；`--authorized` 仅作 routing 真实记录、非审批前提）→ 干活 → `flow done --change <名> --verify "<验证命令>"`（可带 `--check <name>` / `--scope <a,b>`——**scope 可在收口时补充**：立项时不必预知文件面，声明后范围外 dirty 自动 advisory 免签收；两次调用；验证通过自动翻格 auto_ticked；命中风险信号/越界/patch unavailable 或测试弱化（新增·删除·重命名测试文件、用例或断言净减少、加 skip/only 类标记；同步修改既有断言不升档）自动升档 v3 并继承证据）；正式验证由 flow done 执行一次，开发期自测不必预跑同款命令；调查纪律：先目标业务文件与直接关联测试、依据足够即停、具体依赖/矛盾/风险才扩读，禁止无关治理/整理/文档建设；收口只交付本次需求相关文件，发现工具缺陷仅汇报不另建文档；Micro 免审批收口自动归档免结束问询（--authorized/autopilot 同）；自动路由须记 `--route-basis` 依据，不得伪装成用户原话授权（`--authorized` 仅用户原话；`--authorized` 与 `--route-basis` 互斥）；`--turbo` 与风险豁免仍需用户明确授权；`task tick` 对 micro 拒绝（由 flow done 自动勾选） |
| micro 不满足时（需 FR 绑定+design 规格约束）：需求已含决策（改什么、成功标准说得清——成功标准须来自**用户原话或既有文档转写**；要靠你推断拟出的标准＝需求不清晰） | **轻量变更**：`flow start` → 补 spec 面（FR 绑定+design 四节）→ 批准（`flow approve` / 用户显式 `--autopilot`）→ 干活 → `flow done`（协议调用仍 2 次，批准由用户运行；操作细节见 `/sillyspec:flow` skill 与 flow start 输出） |
| 用户显式要求极速（「极速/别验证/只要 spec 和代码」类原话）且需求已含决策 | **轻量变更极速版**：同上行加 `--turbo`（`flow start --change <名> --input "<...>" --turbo`）——**仅用户显式触发，禁止你自行启用**；收口跳过实测与重仪式门（hunk/dirty/ui 探针/评审），spec 结构校验/tasks 全勾/ledger/patch 冻结/distill/归档照常（跳的是验证不是证据）；升厚即失效恢复全量仪式；收口输出显式标注「不含测试客观核验」。预段组合极速：头脑风暴预段走轻量跑判定+单轮合并问询+burst 一次 --done，收编时按用户要求带 --turbo |
| 需求不清晰 / 需要方案探索（含「成功标准要你替用户拟」的形态——自己拟标准再自答是把默认共识伪装成共识） | 头脑风暴预段：`run brainstorm --change <名>` → 完成后 `flow start --change <名>` 收编续跑（design 以头脑风暴版为准）；**澄清后重新判断最小充分档，不因经历过 brainstorm 必然进更重流程**（满足 Micro 准入可 `flow start --micro --route-basis ...` 收编）。上个轻量变更被 route-hindsight 标记时全新 start 会被同意门拦下要求显式选道：确认已含决策带 `--no-prestage` 声明留痕，否则先走本行预段 |
| 大改动：跨模块取舍 / Wave 计划编排 / 多阶段治理 / 设计期人机对抗 | 完整流程四阶段：`run brainstorm → plan → execute → archive`（verify 已退役）（每阶段一次渲染 + 一次 --done 收口；细节见各阶段 skill 与 CLI 输出） |
| 多子包独立交付（多个可独立验收的交付结果 + 分别交付/验收/发布/归档/回滚/独立治理的真实需要 + 单变更与 Wave/批量/跨仓无法合理满足） | MASTER 编排（按独立交付与依赖关系选择；仅因工作量/复杂度/文件数/模块数/角色数/页面数/上下文压力/并行开发不得建议拆分） |
| 代码已先写好（倒推收尾） | 不回头补流程装样子：`flow start --change <YYYY-MM-DD-名> --input` 按下方过门格式写（动机=已做改动的描述，成功标准=已验证达标的行为）→ `flow done` 一步收口 |

### 如何判断流程是否足够

按最小充分原则逐项判断——**需求是否真的需要更重流程提供的额外治理**：
- 需求确定性与成功标准：成功标准能否从需求直接判定
- 范围可确定性：修改范围能否局部确定
- 未决技术方案取舍：是否存在需要比较取舍的未决方案
- 重要行为或契约变化：是否改变对外契约或关键行为
- 风险可控：是否高风险或不可逆
- 验证方式成本合理：是否有成本合理的验证方式
- 任务依赖编排：是否需要 Wave / 多任务依赖编排
- 独立交付单元：是否需要分别交付/验收/发布/回滚/治理

以下**不得单独**作为选更重流程的理由（它们只描述技术形态，不构成额外治理需要）：
- 文件数、语言/框架、技术关键词
- 需要写测试
- 普通边界情况
- 多文件、多模块
- AI 主观觉得复杂
- 担心之后可能升档
- 上下文压力

**选道是一次逻辑判断，不得逐级创建变更试错**（不许先建一个轻量变更试试再决定升不升）。

### 自动选重的理由协议（D-007@v1）

- 自动选 thin：`flow start` 带 `--route-basis "<一句真实理由>"`（CLI 非阻断——缺失仅 stdout 一行弱提示 exit 0）
- 自动选完整流程 / MASTER：理由写进 `decisions.md` / `MASTER.md` frontmatter `routing` 块的 `basis` 字段（完整流程 / MASTER 不经 flow start，无 flag 可带）
- 不新增独立文档或模型调用

完整流程 / MASTER 的 decisions.md / MASTER.md frontmatter 结构化 routing 块（与平台解析同形，逐字 YAML 样例）：

```yaml
routing:
  decided_by: auto        # user 仅经用户确认方案选择轮；agent 自选一律 auto
  selected: full          # 完整流程固定 full；MASTER.md 用 master
  basis: "<一句真实理由>"
  authorization: auto-default   # user-instruction | user-declared | auto-default
  recorded_at: "<ISO 时间>"
```

`--input` 过门格式（轻量道首次调用即过，勿靠报错学；引号内换行合法，下例可照抄）：

```bash
sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，必须落在 10-30 字硬区间、建议 ~20 字——不合区间 flow start 拒启）；随后动机与背景

成功标准：
- <可验证标准>"
```

**变更命名统一**：所有变更类型（micro / 普通轻量 / 完整流程 / MASTER）的变更名默认由 AI 根据实际需求生成 `<YYYY-MM-DD>-英文语义短语`（小写英文 kebab-case，简短可检索，如 `2026-12-25-add-project-readme`），流程类型由独立元数据表达、不占变更名；`--auto-name` 仅兼容保留（自动生成 `<YYYY-MM-DD>-micro-<8位hex>`）、不再推荐，禁止作为默认路径。

选道看流程形态需求，不看技术关键词——风险面由收口评审按证据（承诺词/diff 原语/盲维作答）判定。智能选道默认开启（`local.yaml routing: auto`）：满足 Micro 条件的改动**优先**自动走 `--micro` 并须 `--route-basis` 记录依据（依据须含契约维度作答：`…；契约评估：无契约变化 <依据>`——**需求明确与变更风险低是两个独立维度**，数值/参数明确只说明无需讨论数值，不排除外部可观察行为变化；basis 缺契约作答或自认契约变化仍选 micro 会被拒绝立项，有契约变化/错误响应语义变化须改走普通轻量），`routing: manual` 关闭智能选道（manual 仓 `--micro` 无 `--authorized` 直接拒绝立项——D-023@v1 fail-closed）；用户显式指定流程最高优先，且**必须走结构化归因通道**：micro → `--authorized "<用户原话>"`；thin/full/master → `--route-by user --route-basis "<用户原话摘要>"` / frontmatter `authorization: user-declared|user-instruction`（不得只写 basis 文字）；**显式指定但缺归因通道直接立项会被拒绝**（D-025@v1：routing 首写者胜，缺通道会把用户指定记成 auto-default 归因失真——CLI 在落盘前 exit 2 要求带通道重跑，零写入）；`--turbo` 与风险豁免仍需用户明确授权；自动路由不写 user-instruction 审批记录（`--authorized` 仅用户原话且需含 micro 信号）；Micro 正常路径无规格审批、直接实施。轻量→完整转道是用户决策：须征得用户同意后以 `sillyspec run <stage> --change <名> --upgrade-thick` 进入完整流程（同意门留痕，无 flag 拒跑）；轻量变更实测失败自动升厚。

## 验证证据复用

- 验证证据复用：相同代码内容 / 相同验证命令及运行环境 / 相同验证输入与覆盖范围 / 已有可信成功证据 / 未发生影响结果的依赖变化 五条件全部成立时才复用已有成功证据；发生漂移只重跑受影响项；独立全量门（pre-push / CI）始终保留。

## 问询与恢复

- **真实确认纪律（D-022@v1）**：升档确认、MASTER 拆分/方案批准、规格批准等「需用户确认」的节点，唯一有效依据是**用户真实回复**；执行侧无交互工具（如无人值守 -p 会话）时，把待确认事项输出给用户并结束本轮等待回复——禁止代答、禁止 `--self-approved` 冒充用户确认、禁止 `flow approve --by <他人名>`（CLI 已拒绝 --by；`--user-confirmed` 落盘 `confirmed_via: cli-flag` 如实标注 CLI 旗标不证明用户确认）。**交付边界专属确认（approve/reject 拆分或修订）CLI 硬门（D-024@v2）**：受控 token 只是答案形态，不证明回答来自真实用户——非 TTY 且无平台签发的裁决回执时消费被拒绝（零写入、待确认问题保留）；平台在结构化确认卡片上用户明确选择后签发 Ed25519 裁决回执 → 本地 Daemon 核验（specBase/pendingQuestion/版本/时效/唯一裁决编号）后原样转交 `--decision-receipt` → CLI 用 local.yaml `platform.confirm_pubkey` 验签并消费（confirmed_via=platform-receipt）。平台后端不跨机读写工作区、不扫描聊天关键词。禁止以需求原文推断、复读受控 token、sleep 后重试等方式代答。符合 Micro 条件的正常路径零审批不变。

- 仅需求不明确、方案取舍、设计审批、风险豁免时才询问用户；已批准任务执行完成、已授权归档后是否结束、既定计划中的下一张任务卡、已明确授权的下一阶段操作均无需询问（直接续跑）。
- 跨会话恢复/续跑：`sillyspec next --change <名>`（不看代码不猜进度）。

## 恢复与查看
- 轻量变更恢复：重跑 `sillyspec flow start --change <名>`（输出恢复简报）或 `flow status --change <名>`；完整流程恢复：`run <stage> --change <名>` 续跑。不直接 commit 半成品
- 跨会话交接：`sillyspec handoff --change <名>`；变更列表：`sillyspec status`；自检修复：`sillyspec doctor`
- 知识库：`sillyspec knowledge search "<关键词>"`（命中知识 CLI 会自动注入 prompt，勿自行重复检索）；知识条目可声明注入作用域（`<!-- scope: always|repo|module:<域> -->`，无标记=关键词档）——现状与语法：`sillyspec knowledge scope`

## 核心规则
1. **禁止绕过本文件规则和 SillySpec 流程**。所有变更走 sillyspec 流程，不裸改裸提交。
2. **改代码前必须先说明依据**——依据的文档路径（design.md / 模块文档 / file-lifecycle.md（如有））或现有代码依据，无依据不改。
3. **执行顺序**：文档 → 读代码 → 写测试 → 写实现 → 跑测试 → 验收 → 更新文档（轻量道即：FR 绑定+design 四节+用户批准先于动码，读代码探究不算动码）。测试按层适用：纯逻辑先写测试，行为契约断言用户可见行为，视觉样式与纯配置/文档不写测试（记「不适用：理由」，验收靠规范与人工）。
4. **实证核验再收口**：触及 `src`/`test` 的改动，CLI 会在收口时亲自实测（实测失败阻断收口；纯 doc/配置自动跳过）。测试面按变更动态推断（本变更测试 ∪ FR 关联回归 ∪ import 依赖，runner 自项目结构推断——无需配置）；lint 走 `.sillyspec/local.yaml` 的 `commands.lint`（未配置/标 `unavailable` → 收口跳过并留痕理由，归 pre-push/CI 门——pre-push 已跑同款 lint 的仓可标 unavailable 免重复）；指标门同款可选：`commands.metrics` 配置后收口实测该命令（非零退出阻断；未配置/`unavailable` 跳过留痕）——适合复杂度/重复率/死代码/覆盖率阈值类秒级检查（命令开放不绑定工具，`npx` 工具或 mvn/gradle 检查目标均可；执行时注入 `SILLYSPEC_CHANGE_FILES` 变更文件清单，大仓可只扫变更面），变异测试等慢工具建议 pre-push/CI；多语言/monorepo 仓可用 `metrics_routes` 路由门按路径集合配多个 gate（仅跑变更命中的 gate，gate 子进程注入 `SILLYSPEC_CHANGE_FILES`=该 gate 命中子集）。以落盘文件与测试结果为准，不信口头"已完成"。自验口径＝变更测试面（新增测试+受影响既有面）即收口证据（lint 已配置时一并实测；标 `unavailable` 的仓归 git 钩子/CI 门）——全量套件归 pre-push 门，勿每变更重复手跑（共享仓全量红先做归属判别，非本变更引入如实留痕不阻断）；跑批输出落 `.sillyspec/.runtime/logs/` 日志回看尾部，勿整段吞掉。
5. **非测试逻辑本身有误时，禁止改测试来"通过"**——修逻辑，不修测试。
6. **git hook 拦截提交时禁止跳过**（如 `.husky/pre-push`），修复问题后再提交。
7. **代码必须兼容 Windows / Linux / macOS**（路径 / 换行 / 并发都要顾）。
8. **任务记录隔离**：永不重置 / reset / 清零已存在的 change；多个活跃 change 各自 `--change <名>` 隔离不重叠。
9. **代码可能随时在修改**（多 agent 并行），Edit 前重跑 + 查最新态；破坏性 git op 前先备份。
10. **会话启动先立身份**：`export SILLYSPEC_SESSION_ID=<唯一标识>`（如 agent 名+任务名）——多会话并行时 change 所有权判定（apply / cleanup / 归档对他会话活跃变更的接管拒绝）依赖此标识；缺省降级为 `anon@<主机名>` 机器级标识（只拦他机，同机并行不设防）。部分 harness 的 shell 状态不持久（env 随命令丢失），此时接管类命令每条显式带 flag：`sillyspec worktree apply <change> --session <唯一标识>`（`--session` 优先级高于 env）。
11. **禁止目录级 git add / git add -A**（多会话共享仓）：目录级暂存会夹带并行会话的进行中文件甚至误删已提交文件。提交一律用显式 pathspec，且 **add 与 commit 用同一份清单**：`git commit -m "..." -- 文件1 文件2`——带 pathspec 的 commit 只提交这些路径，他侧已 staged 的条目既不被带走、也原样留给对方；裸 `git commit` 提交的是整个共享暂存区，他会话 add 过的文件会被一并扫入。核对暂存面固定用 `git diff --cached --name-only` 全量读取，禁用过滤式核对（过滤正是致盲原因）；核对与提交分开两条命令执行，不得链在同一命令里（链行没有拦截点）。安装了 commit-guard hook 的仓会对超声明面的 staged 文件警告（只警告不阻断）。
12. **不奉承用户**，禁止"你说得对"类话术，直接给结论、依据、方案。
13. **边干边勾（任务进度唯一源=变更的 tasks.md）**：完成一个任务单元（实现到位 + 相关测试跑绿）当场勾对应格——`sillyspec task tick --change <名> --task task-NN`（即时回显进度与下一任务）或直接 Edit 翻格 `- [ ]`→`- [x]`，勿攒到收口一把勾。harness 自带的 TodoWrite 类工具是会话内便利面，不替代 tasks.md——平台进度投影、收口哨兵、断点恢复只读 tasks.md。
14. **推送前压扁**：本地未推送提交统一走 `sillyspec push`（默认 by-change；`--mode one` 需明确归属），禁止直接 `git push`、`git push --force` 或手工 `git reset --soft` 压扁；已推送历史不改写，并行会话的 staged 文件/Dirty 文件不替人提交或清理。

## 轻量道文档协议 v3（2026-12-18-thin-flow-doc-protocol）

- 新变更默认 `doc_protocol: v3`；`--doc-protocol v2` 或 local.yaml `doc_protocol: v2` 可回退；v1/v2 存量校验零影响。
- design：做法概述 + 风险自判表（4 维度「相关/不相关 + 依据」；四维全不相关可写单行「全部不相关：<依据>」）；相关维度按需展开，补答仅追加维度节。
- requirements：FR 标题锚 + `- 行为规定：复用成功标准原文`（仅成功标准可判定时允许，含糊标准改写含强度词 MUST/必须/禁止/SHOULD 行为句）；测试绑定必填。
- flow done 在 patch 后 review 前执行 `risk-recheck` 子步：按冻结 diff 信号复核展开集合；遗漏补答登记 `supplemented` 后失效前置子步（ledger 实测不重跑）并立即中止，下轮真正重验后收敛；`--accept-risk-gap "<理由>"` 仅豁免 risk-recheck 缺失并审计，不可越过审批/基线/补答范围/低确定性门；risk-recheck 与归档前置守卫按最新落盘状态判定；基线漂移清空 `spec_approved` 后，`flow approve` 以当前正文建立新基线（旧基线入 `spec_baseline_history`）。
- 多任务引导：一次写全 tasks.md 任务队列、`[blocked-by: ...]`、`--with-tasks`；完成一格立即 `sillyspec task tick --change <名> --task task-NN`；tasks.md 始终是唯一进度源（不新增 JSONL）。
- 引导与回退细节见 `assets/command-cards/flow.md` 与 `.claude/skills/sillyspec-flow/SKILL.md`。
