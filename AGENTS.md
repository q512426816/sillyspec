<!-- SillySpec v4.0.3 — 由 sillyspec init 生成，可自由编辑；重跑 init 同版本不更新 -->

# Agent 指引

## 项目说明
本项目使用 SillySpec 管理变更。Agent 负责理解需求、实施与验证，CLI 负责流程控制、产出校验与状态推进，用户负责关键决策。

## 黑盒使用（原则）
- 不确定命令用法时执行 `sillyspec help <命令>`。
- 遇到阻断按 CLI 返回的下一步处理。禁止读取 SillySpec 实现源码查找命令、门禁或恢复方式。

## 输出精简与读码顺序
- 先理解需求与已有事实，按需查阅知识和代码，依据充分即停止扩读。
- 如实汇报结果、验证情况及遗留风险，输出与任务复杂度匹配。

## 选道（动手前先对号入座）

**最小充分流程原则**：未指定流程时按「最小充分阶梯」判断——满足 Micro 条件**必须优先** micro；不满足再普通轻量；还不够再完整流程；确有多个独立交付单元且需要分别验收/发布/回滚/治理才 MASTER。**更重的流程必须有具体的额外治理需要。**

| 需求形态 | 走法 |
|---|---|
| 用户显式说「micro / 极简 / 不用写三件文档」，或满足 Micro 条件（意图明确且成功标准可从需求或既有事实直接得到、范围局部可确定、无技术方案取舍、非高风险或重要契约变化、有合理验证方式） | **micro 极简变更（第一优先，智能选道默认开启）**：`flow start --micro --change <名> --input "<...>" --route-basis "<判定依据>"` 自动选道（`.sillyspec/local.yaml` `routing: auto` 缺省；写 `routing: manual` 关闭回退仅用户显式授权；用户显式指定流程最高优先）→ 只产 tasks.md（无三件规格文档）→ 规格审批：无需（Micro 免规格审批，直接实施；`--authorized` 仅作 routing 真实记录、非审批前提）→ 干活 → `flow done --change <名> --verify "<验证命令>"`（可带 `--check <name>` / `--scope <a,b>`——**scope 可在收口时补充**：立项时不必预知文件面，声明后范围外 dirty 自动 advisory 免签收；两次调用；验证通过自动翻格 auto_ticked；命中风险信号/越界/patch unavailable 或测试弱化（删除·重命名测试文件、用例净减、加 skip/only/todo/xfail 类标记、测试基础设施或 lint 豁免改动（白名单/抑制注释/lint 配置）自动升档；断言净减（带增删证据交用户判断，decision: user-confirm，禁止 Agent 自证等价）升档但需用户判断；新增测试文件不升档、同步修改既有断言不升档、内部实现不升档）自动升档 v3 并继承证据）；正式验证由 flow done 执行一次，开发期自测不必预跑同款命令；调查纪律：先目标业务文件与直接关联测试、依据足够即停、具体依赖/矛盾/风险才扩读，禁止无关治理/整理/文档建设；收口只交付本次需求相关文件，发现工具缺陷仅汇报不另建文档；Micro 免审批收口自动归档免结束问询（--authorized/autopilot 同）；自动路由须记 `--route-basis` 依据，不得伪装成用户原话授权（`--authorized` 仅用户原话；`--authorized` 与 `--route-basis` 互斥）；`--turbo` 与风险豁免仍需用户明确授权；`task tick` 对 micro 拒绝（由 flow done 自动勾选） |
| micro 不满足时（需 FR 绑定+design 规格约束）：需求已含决策（改什么、成功标准说得清——成功标准须来自**用户原话或既有文档转写**；要靠你推断拟出的标准＝需求不清晰） | **轻量变更**：`flow start` → 补 spec 面（FR 绑定+design 规格：做法概述 + 风险自判）→ 批准（`flow approve` / 用户显式 `--autopilot`）→ 干活 → `flow done`（协议调用仍 2 次，批准由用户运行；操作细节见 `/sillyspec:flow` skill 与 flow start 输出） |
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
sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景

成功标准：
- <可验证标准>"
```

**变更命名统一**：所有变更类型（micro / 普通轻量 / 完整流程 / MASTER）的变更名默认由 AI 根据实际需求生成 `<YYYY-MM-DD>-英文语义短语`（小写英文 kebab-case，简短可检索，如 `2026-12-25-add-project-readme`），流程类型由独立元数据表达、不占变更名；`--auto-name` 仅兼容保留（自动生成 `<YYYY-MM-DD>-micro-<8位hex>`）、不再推荐，禁止作为默认路径。

选道看流程形态需求，不看技术关键词——风险面由收口评审按证据（承诺词/diff 原语/盲维作答）判定。智能选道默认开启（`local.yaml routing: auto`）：满足 Micro 条件的改动**优先**自动走 `--micro` 并须 `--route-basis` 记录依据（依据须含契约维度作答：`…；契约评估：无契约变化 <依据>`——**需求明确与变更风险低是两个独立维度**，数值/参数明确只说明无需讨论数值，不排除外部可观察行为变化；basis 缺契约作答或自认契约变化仍选 micro 会被拒绝立项，有契约变化/错误响应语义变化须改走普通轻量），`routing: manual` 关闭智能选道（manual 仓 `--micro` 无 `--authorized` 直接拒绝立项——D-023@v1 fail-closed）；用户显式指定流程最高优先，且**必须走结构化归因通道**：micro → `--authorized "<用户原话>"`；thin/full/master → `--route-by user --route-basis "<用户原话摘要>"` / frontmatter `authorization: user-declared|user-instruction`（不得只写 basis 文字）；**显式指定但缺归因通道直接立项会被拒绝**（D-025@v1：routing 首写者胜，缺通道会把用户指定记成 auto-default 归因失真——CLI 在落盘前 exit 2 要求带通道重跑，零写入）；`--turbo` 与风险豁免仍需用户明确授权；自动路由不写 user-instruction 审批记录（`--authorized` 仅用户原话且需含 micro 信号）；Micro 正常路径无规格审批、直接实施。轻量→完整转道是用户决策：须征得用户同意后以 `sillyspec run <stage> --change <名> --upgrade-thick` 进入完整流程（同意门留痕，无 flag 拒跑）；轻量变更实测失败自动升厚。

## 验证证据复用
- 复用条件一致的可信验证证据，避免重复测试，保留独立全量检查。

## 问询与恢复

- **真实确认纪律（D-022@v1）**：升档确认、MASTER 拆分/方案批准、规格批准等「需用户确认」的节点，唯一有效依据是**用户真实回复**；执行侧无交互工具（如无人值守 -p 会话）时，把待确认事项输出给用户并结束本轮等待回复——禁止代答、禁止 `--self-approved` 冒充用户确认、禁止 `flow approve --by <他人名>`（CLI 已拒绝 --by；`--user-confirmed` 落盘 `confirmed_via: cli-flag` 如实标注 CLI 旗标不证明用户确认）。**交付边界专属确认（approve/reject 拆分或修订）CLI 硬门（D-024@v2）**：受控 token 只是答案形态，不证明回答来自真实用户——非 TTY 且无平台签发的裁决回执时消费被拒绝（零写入、待确认问题保留）；平台在结构化确认卡片上用户明确选择后签发 Ed25519 裁决回执 → 本地 Daemon 核验（specBase/pendingQuestion/版本/时效/唯一裁决编号）后原样转交 `--decision-receipt` → CLI 用 local.yaml `platform.confirm_pubkey` 验签并消费（confirmed_via=platform-receipt）。平台后端不跨机读写工作区、不扫描聊天关键词。禁止以需求原文推断、复读受控 token、sleep 后重试等方式代答。符合 Micro 条件的正常路径零审批不变。

- 仅需求不明确、方案取舍、设计审批、风险豁免时才询问用户；已批准任务执行完成、已授权归档后是否结束、既定计划中的下一张任务卡、已明确授权的下一阶段操作均无需询问（直接续跑）。
- 跨会话恢复/续跑：`sillyspec next --change <名>`（不看代码不猜进度）。
- 已授权且前提满足的后续步骤直接执行，不重复询问。

## 恢复与查看
- 恢复变更或不确定下一步时执行 `sillyspec next --change <名>`。

## 核心规则
- 所有变更遵循 SillySpec 流程，禁止绕过门禁、伪造审批或验证证据。
- 尊重用户意图。仅要求调查、评审或提供方案时，不擅自实施。
- 优先采用满足需求的简单方案，避免过度设计和无关改动。
- 直接给出结论、依据和建议，不奉承用户，不以猜测代替核验。
- 变更名统一使用 YYYY-MM-DD-英文语义短语，由 Agent 生成。
- 改代码前说明依据，按当前流程完成必要的文档与审批。
- 测试先行要求按 `local.yaml` 的 `tdd` 档位执行（缺省 auto；CLI 渲染提示词时注入当前档位策略）；各档通用判据（风险分档、测试必要性、复用优先、低价值测试不写）见 `templates/prompts/testcase-design.md`。禁止弱化正确的测试来通过检查。
- tasks.md 是任务进度唯一来源，完成一项及时勾选。Micro 由 flow done 自动勾选。
- 会话启动设置唯一的 SILLYSPEC_SESSION_ID。各变更独立管理，禁止重置已有变更。
- 编辑前重新确认文件内容，不覆盖、清理或提交其他会话的改动。
- Git 提交使用显式文件清单，核对暂存范围，禁止跳过 hooks。推送统一使用 `sillyspec push`。
- 推送、发布、部署及破坏性操作须有相应授权。
- 新仓 `sillyspec init` 缺省生成最小可用 `.sillyspec/local.yaml`（已有配置/凭据不覆盖、无凭据占位、重复 init 幂等）；标题 10-30 字为建议非硬门（超长自动提炼、过短不阻断）。
- v3 设计结构缺口可 `sillyspec flow verify-drafts --change <名> --fix` 自动补齐（只插入不改正文、不填答案；已批准拒绝改写）。

## 轻量道文档协议 v3（2026-12-18-thin-flow-doc-protocol）

- 新变更默认 `doc_protocol: v3`；`--doc-protocol v2` 或 local.yaml `doc_protocol: v2` 可回退；v1/v2 存量校验零影响。
- design：做法概述 + 风险自判表（4 维度「相关/不相关 + 依据」；四维全不相关可写单行「全部不相关：<依据>」）；相关维度按需展开，补答仅追加维度节。
- requirements：FR 标题锚 + `- 行为规定：复用成功标准原文`（仅成功标准可判定时允许，含糊标准改写含强度词 MUST/必须/禁止/SHOULD 行为句）；测试绑定必填。
- flow done 在 patch 后 review 前执行 `risk-recheck` 子步：按冻结 diff 信号复核展开集合；遗漏补答登记 `supplemented` 后失效前置子步（ledger 实测不重跑）并立即中止，下轮真正重验后收敛；`--accept-risk-gap "<理由>"` 仅豁免 risk-recheck 缺失并审计，不可越过审批/基线/补答范围/低确定性门；risk-recheck 与归档前置守卫按最新落盘状态判定；基线漂移清空 `spec_approved` 后，`flow approve` 以当前正文建立新基线（旧基线入 `spec_baseline_history`）。
- 多任务引导：一次写全 tasks.md 任务队列、`[blocked-by: ...]`、`--with-tasks`；完成一格立即 `sillyspec task tick --change <名> --task task-NN`；tasks.md 始终是唯一进度源（不新增 JSONL）。
- 引导与回退细节见 `assets/command-cards/flow.md` 与 `.claude/skills/sillyspec-flow/SKILL.md`。
