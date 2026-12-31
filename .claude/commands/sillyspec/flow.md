---
name: sillyspec:flow
description: 最小充分流程选道——micro 极简变更优先（满足 Micro 条件或用户显式 micro）→ 轻量变更（micro 不满足时，需 FR 绑定+design 规格约束）：flow start → 补 spec 面 → 批准 → 干活 → flow done
---
# 何时用

按**最小充分流程阶梯**判断（一次逻辑判断，不得逐级创建变更试错）：满足 Micro 条件**必须优先** micro；不满足再普通轻量；还不够再完整流程；确有多个独立交付单元才 MASTER。更重的流程必须有具体的额外治理需要。
判断维度：需求确定性与成功标准 / 范围可确定性 / 未决技术方案取舍 / 重要行为或契约变化 / 风险可控 / 验证方式成本合理 / 任务依赖编排 / 独立交付单元。
不得单独作为选更重流程的理由：文件数、语言/框架、技术关键词、需要写测试、普通边界情况、多文件/多模块、AI 主观觉得复杂、担心之后可能升档、上下文压力。

micro 不满足时（需 FR 绑定+design 规格约束），需求已含决策的改动（改什么、成功标准说得清，且成功标准来自用户原话/既有文档转写——要靠你替用户拟标准＝需求不清晰，先走 brainstorm 完成后 flow start 收编续跑）走本卡轻量协议链；跨模块取舍/Wave 编排/设计期人机对抗走完整四阶段（run-brainstorm 等卡；verify 已退役）。

# 生命周期速查

```bash
export SILLYSPEC_SESSION_ID=<agent名+任务名>   # 每条命令都带（shell 状态不持久；多会话并行的所有权判定依赖它）
# ① 立项 + 锁基线（--input 引号内换行合法，可照抄；缺「成功标准」条目会被清晰度门拦下）：
sillyspec flow start --change <变更名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景

成功标准：
- <可验证标准>"
#    极速变体：用户显式说「极速/别验证/只要 spec 和代码」类原话时才加 --turbo（仅用户显式触发，
#    禁止你自行启用）——flow-state 留痕，收口跳过实测与重仪式门（hunk/dirty/ui 探针/评审），
#    spec 结构校验、tasks 全勾、ledger、patch 冻结、distill、归档照常；升厚即失效恢复全量仪式。
#    micro 变体：智能选道默认开启（local.yaml routing: auto；写 routing: manual 关闭智能选道——manual 仓 --micro 无 --authorized 拒绝立项，D-023@v1）——
#    满足 Micro 条件（意图明确/范围局部可确定/无方案取舍/非高风险契约变化/有合理验证）时 flow start 带
#    --micro --route-basis "<判定依据>" 自动选道（协议要求带 --route-basis；CLI 缺失弱提示不阻断）、用户显式指定流程最高优先（可加 --scope <a,b> / --approach /
#    --risk / --check <name> / --verify "<cmd>" / --authorized "<用户原话摘要>"）——变更名由 AI 按需求生成 <YYYY-MM-DD>-英文语义短语（kebab-case，简短可检索，如 2026-12-25-add-project-readme），所有变更类型（micro / 轻量 / 完整流程 / MASTER）一致，流程类型由元数据表达不占名称；--auto-name 仅兼容保留不再推荐——只产
#    tasks.md，flow done 验证通过自动翻格（auto_ticked）；命中风险信号/越界/patch unavailable 或测试弱化（删除·重命名测试文件、用例净减、加 skip/only/todo/xfail 类标记、测试基础设施或 lint 豁免改动（白名单/抑制注释/lint 配置）自动升档；断言净减（带增删证据交用户判断，decision: user-confirm，禁止 Agent 自证等价）升档但需用户判断；新增测试文件不升档、同步修改既有断言不升档、内部实现不升档）自动升档 v3。
#    Micro 规格审批：无需（直接实施；升档/强风险才请求用户确认）；--turbo 与风险豁免仍需用户明确授权；task tick 对 micro 拒绝。
#    收口：flow done 可带 --verify "<cmd>"（可多次）/ --check <name>（named 进统一验证计划）/
#    --scope <a,b>（收口时补充交付范围——立项时不必预知文件面；写 micro_anchor.scope + 审计留痕 +
#    重锚 baseline，免审批/基线重锚；声明后范围外 dirty 自动 advisory 免签收）。正式验证由 flow done 执行
#    一次——开发期自测跑最小相关测试即可，不必预跑同款命令；验证失败修复后重跑同一条命令断点续。
#    调查纪律：先目标业务文件与直接关联测试、依据足够即停、具体依赖/矛盾/风险才扩读，禁止无关治理/整理/文档建设；
#    收口只交付本次需求相关文件，发现工具缺陷仅汇报不另建文档。
#    dirty 阻断且存在归属可信候选时首选提示 --scope 现成命令；--accept-dirty-gap 仅确认 dirty 全部
#    与本变更无关时用。Micro 免审批自动归档免结束问询，直接汇报收口结果。
# ② 补 spec 面（动码前）：requirements FR 行为句（强度词）+ 验证方式行（`## 验证方式`；每条 FR 至少一行，低风险可统一一行）、design（v3）作答——
#    `## 做法概述` 实质作答 + `## 风险自判` 四维表（相关/不相关 + 依据；四维全不相关可写单行
#    「全部不相关：<依据>」）+ 判「相关」的维度展开同名维度节并实质作答（空节 flow done 拒收）+
#    独立「## 文件变更清单」节。结构缺口可用 `flow verify-drafts --change <名> --fix` 自动补齐骨架
#    （只插入不改正文、不填相关性/依据/答案）。「入口与边界」维度节五列表：
#    逐行列出功能全部入口×预期行为×确定性（高=依据列注明既有依据；低=approve 前 AskUserQuestion
#    问用户落 D-xxx 后依据列引用，未裁决低行 approve 拒批）；「接口契约」维度节动词前缀格式（done 对账）：
#    - 新增 `sym` @src/path.js / - 删除 `sym` @src/path.js / - 改签名 `old` → `new` @src/path.js /
#    - 行为：<自由文本>，无契约变更写「无接口变更」；tasks.md 改写为工作队列
#    ——机器种子改写为实现步骤（每行做什么+怎么验证，保持 `- [ ] task-NN:` 行形态）。
#    然后过断点①：用 AskUserQuestion 把摘要与选项（批准开始实现/需要调整/否决）呈现给用户
#    ——不要用纯文字提问等回复；用户批准后运行 sillyspec flow approve --change <名>（批准留痕；
#    用户显式说「直接跑完」→ 重跑 start --autopilot 豁免）。批准是动码前置义务，不是收口补救。
# ③ 干活（已批准）：写测试、改代码（测试先行要求按当前 TDD 档位——local.yaml `tdd`，缺省 auto，CLI 渲染时注入策略行；各档通用判据见 testcase-design）；
#    执行循环：Working on task N/M → 做一件 → 测试绿后当场勾一格（sillyspec task tick --change <名> --task task-NN
#    即时回显进度与下一任务）→ 下一行；每格勾选要有对应提交（消息带 task-NN），一把勾收口被拒。
#    交付代码显式 pathspec 提交（patch 冻结面=baseline..HEAD 提交面，未提交不进审计件）
# ④ 收口（CLI 亲自实测 test/lint + 契约对账 + 验收门 + patch 留档；独立评审为按需能力——默认不要求，风险信号仅非阻断提示，flow start --review 显式要求才评审；--turbo 自动跳过实测与重仪式门）：
sillyspec flow done --change <变更名>
#    收口问询单次化：断点②执行断点（测试结果+确认收口/继续修/有问题）与验收门三选一合并为同一次
#    AskUserQuestion（不连续问两次）——验收门适用时先 flow status 预呈现验收清单，一次问清：
#    测试结果+清单+选项（self=用户照单自验 / agent=agent 冒烟带 --evidence <路径>（空则零写盘 exit 2）/
#    skip=留痕跳过 / 继续修），选定后首轮直接 flow done --acceptance <态> 续接；
#    契约偏离阻断时按提示 --accept-contract-drift 签收（flow-state 留痕可审计）
# 断点恢复 / 随时查进度：
sillyspec flow status --change <变更名>
```

# 防坑清单

- 自动选重的理由协议（D-007@v1）：自动选 thin 时 `flow start` 带 `--route-basis "<一句真实理由>"`（CLI 非阻断——缺失仅一行弱提示 exit 0）；自动选完整流程 / MASTER 时理由写进 decisions.md / MASTER.md frontmatter `routing` 块的 `basis` 字段（完整流程 / MASTER 不经 flow start，无 flag 可带）。
- --input 的「成功标准：」必须独立成行，其后每行一条 `- <可验证标准>`——格式不对 CLI 会拦下给两选一（头脑风暴预段 / 确认输入已含决策），照提示走即可。
- 新仓 `sillyspec init` 会在缺 `.sillyspec/local.yaml` 时生成最小可用配置（离线探测 project.type/commands；已有配置/凭据不覆盖、重复 init 幂等）——初始化后可直接 flow start，无需手抄 example。
- 标题 10-30 字是建议不是硬门：8 字短句、英文/中英混合照常立项（打 ⚠️ 建议行）；超 30 字自动提炼展示标题并告警；空标题回退变更名；CLI 不改写 --input 原文。
- 立项多条件缺失（缺 local.yaml / 需求不够清晰 / 预审同意门 / 归档同名 / 参数冲突）会一次全列并给修复路径——按列出的全部修完重跑同一命令即可（失败零落盘、零标记消费）。
- 预段同意门：上个轻量变更被 route-hindsight 标记「疑似该走预段未走」时，全新 start 会被拦下要求显式选道——确认需求已含决策（成功标准来自用户原话/文档转写）加 `--no-prestage` 声明留痕；要靠你拟标准就走 brainstorm 预段，完成后收编（标记自动消费）。
- 触及 src/test 的改动 flow done 会亲自实测 local.yaml 的 test/lint（实测失败阻断收口，修好重跑即可）——想省一轮就先自跑。
- 轻量→完整转道是用户决策：征得同意后以 `sillyspec run <stage> --change <名> --upgrade-thick` 进入完整流程（同意门留痕，无 flag 拒跑）；实测失败自动升厚。
- 极速模式（--turbo）触发判据：仅用户显式极速原话（「极速/别验证/只要 spec 和代码」类）才携带——你不得自行启用（实证核验是默认价值，fast 是用户让渡的例外）；跳过面只覆盖验证仪式，spec 面与证据面（patch/distill）全保留；收口输出会显式标注「本次收口不含测试客观核验」。预段组合极速：头脑风暴预段走轻量跑判定（需求已收敛直书结论）+ 单轮合并问询 + burst 一次 --done，收编时若用户要求极速则 start 带 --turbo。
- micro 极简变更（--micro）触发判据：智能选道默认开启（local.yaml `routing: auto` 缺省）——需求明确且满足 Micro 条件可自动携带，须以 `--route-basis` 记录判定依据（含契约维度作答「契约评估：无契约变化 <依据>」——需求明确≠风险低，basis 缺契约作答或自认契约变化仍选 micro 被拒立项，D-025@v2；cov9 教训：数值明确不排除分页默认值/上限/错误响应等外部可观察行为变化，有则改走 thin），auto 不写 user-instruction（Micro 免规格审批直接实施；--authorized 与 --route-basis 互斥）；`routing: manual` 关闭智能选道（无 --authorized 拒绝立项，D-023@v1）；用户显式指定流程最高优先且必须走结构化归因通道（micro→--authorized；thin/full/master→--route-by user --route-basis "<用户原话摘要>"；显式指定缺通道直接立项被拒 exit 2 零写入——D-025@v1 防归因失真）；验证命令写错的官方纠错路径（D-026@v1）：`flow start --change <名> --verify "<修正后命令>" --replace-verify` 留痕整体替换 ad-hoc 验证项（named 项目强制检查不可删、基线守卫照旧、旧证据失效重实测；flow done 实测 FAIL 输出会给出同款指引）——禁止手改 flow-state.yaml、换命令不得绕过测试失败；真实确认纪律（D-022/D-024@v1）：需用户确认的节点唯一依据是用户真实回复，无交互工具时输出待确认事项并结束本轮——禁代答、禁 --self-approved 冒充、CLI 已拒 --by；交付边界专属确认（approve/reject 拆分/修订）有 CLI 硬门（D-024@v2）：非 TTY 且无平台签发的 Ed25519 裁决回执时消费被拒、零写入、待确认问题保留——用户在结构化确认卡片上明确选择 → 平台签发回执 → Daemon 本地核验后原样转交 `--decision-receipt` → CLI 以 `platform.confirm_pubkey` 验签消费；平台后端不跨机读写工作区、不扫描聊天关键词（自然语言聊天不具备批准效力）；禁以需求原文推断/复读 token/sleep 重试代答；`--turbo` 与风险豁免仍需用户明确授权。零手写三件、flow done 验证通过自动勾选、命中风险信号/越界/patch unavailable 或测试弱化（删除·重命名测试文件、用例净减、加 skip/only/todo/xfail 类标记、测试基础设施或 lint 豁免改动（白名单/抑制注释/lint 配置）自动升档；断言净减（带增删证据交用户判断，decision: user-confirm，禁止 Agent 自证等价）升档但需用户判断；新增测试文件不升档、同步修改既有断言不升档、内部实现不升档）自动升档 v3 并继承证据。不写死开发语言、框架、文件数量或需求关键词。
- 多子包独立交付（满足三条件：多个可独立验收交付结果 + 分别交付/验收/发布/归档/回滚/独立治理的真实需要 + 单变更与 Wave/批量/跨仓无法合理满足）→ MASTER 编排（按独立交付与依赖关系选择）；仅因工作量/复杂度/文件数/模块数/上下文压力不得建议拆分。
- 显式 pathspec 提交（`git commit -m "..." -- 文件…`），禁 git add -A。
- 漂移与对账：`flow status` / `next` / `flow done` 共用只读有效性判定——status 分开显示「历史批准 / 当前有效性 / 变化原因」（`--json` 含 `specValidity`）；漂移时 done 只读阻断并给唯一恢复动作 `flow approve`，不提前清空 `acceptance`/`review_dispatch`。执行期新增的合格测试文件（归属证据 + 新增/无弱化 + 契约/清单/范围/风险未变）自动对账记入 `execution_supplements`，**不要为夹带提醒去编辑已批准的 design「文件变更清单」**（改删该块仍使审批失效）；夹带非测试文件只出非阻断提醒。
- 验收复用：`acceptance_history` 只追加保留历史；行为/清单/授权范围未变的 `skip`/`self` 在重新批准后保留适用（carried_over），`agent` 证据须内容一致；不适用时失效原因一次列出并需重新确认验收。
- 独立评审按需：默认不要求独立评审——危险证据信号（承诺词/盲维实质作答/不可逆面/diff 原语/决策密度/交付边界载体）只作非阻断风险提示（1/4 抽查采样已关闭）；需要时重启 `flow start --change <名> --review`（显式要求，PASS 归档/FAIL 阻断保持）。厚道 stage review 门默认不强制（风险档仅提示），显式要求走 `local.yaml ceremony.force_tier: S2/S3` 或 MASTER 子包；确定性检查（实测门/验证证据一致性/交付归属对账/risk-recheck）不变。
- 评审派发幂等：同材料（HEAD/design/补丁/评审要求）等待期间重入复用同一派发 ID；显式重派 `--redispatch-review`、显式取消 `--cancel-review`、材料变化或过期（`review_dispatch_ttl_hours` 缺省 24h）才换新 ID，旧派发迟到结果拒收；并发重入只建一次有效派发，通过后派发标 consumed 不重复消费。

# 边界声明

本卡不含步骤内容——干活与收口的具体指令由 `flow start` / `flow done` 按当前状态与相位实时渲染（首进横幅给 spec 相：断点①/红线/任务面；执行相规则（断点②/交付纪律/验收门/评审定档/冻结面）在 `flow approve` 输出、首次 `task tick` 回显与首次 `flow done` 入口渲染；归档断点行按授权态分岔）。本卡只管入口与防坑。

## 轻量道文档协议 v3（2026-12-18-thin-flow-doc-protocol）

- 新变更默认 `doc_protocol: v3`；`--doc-protocol v2` 或 local.yaml `doc_protocol: v2` 可回退；v1/v2 存量校验零影响。
- design：做法概述 + 风险自判表（4 维度「相关/不相关 + 依据」；四维全不相关可写单行「全部不相关：<依据>」）；相关维度按需展开，补答仅追加维度节。
- requirements：FR 标题锚 + `- 行为规定：复用成功标准原文`（仅成功标准可判定时允许，含糊标准改写含强度词 MUST/必须/禁止/SHOULD 行为句）；验证方式必填（`## 验证方式`：每条 FR 至少一行，低风险可写一行 `统一：<验证方式>`）。
- flow done 在 patch 后 review 前执行 `risk-recheck` 子步：按冻结 diff 信号复核展开集合；遗漏补答登记 `supplemented` 后失效前置子步（ledger 实测不重跑）并立即中止，下轮真正重验后收敛；`--accept-risk-gap "<理由>"` 仅豁免 risk-recheck 缺失并审计，不可越过审批/基线/补答范围/低确定性门；risk-recheck 与归档前置守卫按最新落盘状态判定；基线漂移清空 `spec_approved` 后，`flow approve` 以当前正文建立新基线（旧基线入 `spec_baseline_history`）。
- 多任务引导：一次写全 tasks.md 任务队列、`[blocked-by: ...]`、`--with-tasks`；完成一格立即 `sillyspec task tick --change <名> --task task-NN`；tasks.md 始终是唯一进度源（不新增 JSONL）。
- 引导与回退细节见 `assets/command-cards/flow.md` 与 `.claude/skills/sillyspec-flow/SKILL.md`。
