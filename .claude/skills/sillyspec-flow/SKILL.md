---
name: sillyspec:flow
description: 轻量变更（默认快道）与 micro 极简变更——需求明确的小/中改动。适合用户说"直接改、快速修、顺手调整、改个文案、修个小 bug、更新一个文件、需求很明确、开干吧、把这个改了"；用户显式授权「极简变更 / 走 micro / 不用写三件文档」或智能选道判定满足 Micro 条件（默认开启，local.yaml routing: manual 可关）时走 micro 档。协议链：flow start → 补 spec 面（FR 验证方式+design 作答）→ 批准（flow approve / 用户显式 --autopilot）→ 干活（改代码按需写测试）→ flow done（实测门+验证方式+patch 留档）。顺序纪律：先答 spec 面、批准后才动码（读代码探究不算动码）。
---

## 交互规范

**当需要用户从多个选项中做出选择时，必须使用 Claude Code 内置的 AskUserQuestion 工具，将选项以参数传入。** 不要用编号列表让用户手动输入数字。

## 何时使用

- 需求已含决策：改什么、成功标准说得清（能列 1-3 条可验证标准）
- 用户说"直接改 / 快速修 / 顺手调整 / 修个小 bug / 需求很明确 / 开干"
- 代码已先写好需要收尾（倒推 B 模式）：`--input` 如实登记已做改动＋成功标准，不回头补流程装样子
- 需求不清晰 → CLI 会在 flow start 处拦下给两选一（头脑风暴预段 / 确认输入已含决策）；或直接先走 `/sillyspec:brainstorm`，完成后 `flow start` 收编续跑（design 以头脑风暴版为准）
- 大改动（跨模块取舍 / 需要 Wave 计划编排 / 设计期人机对抗）→ 不走本 skill，走完整流程（四阶段 brainstorm → plan → execute → archive）
- 多子包独立交付（多个可独立验收交付结果 + 分别交付/验收/发布/归档/回滚/独立治理的真实需要 + 单变更与 Wave/批量/跨仓无法合理满足）→ MASTER 编排（按独立交付与依赖关系选择；仅因工作量/复杂度/文件数/模块数/上下文压力不得建议拆分）

## micro 极简变更选道（智能选道默认开启，可关闭）

**触发判据**：需求明确（改什么、成功标准说得清），且满足 Micro 自动候选条件——意图明确且成功标准可从需求或既有事实直接得到、修改范围局部可确定、不需要技术方案取舍、不涉及高风险行为或重要契约变化、有充分且成本合理的验证方式（交付仍经风险复核与自动升档）。**默认开启智能选道**：`.sillyspec/local.yaml` `routing: auto`（缺省）时可直接带 `--micro`，并应带 `--route-basis "<判定依据>"` 记录依据（协议要求；CLI 缺失仅弱提示不阻断，落盘 `routing.basis: null`）；`routing: manual` 关闭自动选道，回退为仅用户显式授权（用户原话含「极简变更 / 走 micro / 不用写三件文档 / 不用写规格文档」类信号）。用户显式指定流程最高优先级；`--turbo` 与风险豁免仍需用户明确授权。**auto 选道不得写 user-instruction**：`--authorized "<用户原话>"` 仅在用户真的说过原话时才用；auto 选道须经 `flow approve` 用户单击确认（`--authorized` 与 `--route-basis` 互斥）。不写死开发语言、框架、文件数量或需求关键词。

```bash
sillyspec flow start --micro --change <YYYY-MM-DD-英文语义短语> --route-basis "<判定依据>" --input "<一句 10-30 字中文概括>；动机

成功标准：
- <可验证标准>"
```

两次调用收口：`flow start --micro` →（`--authorized "<用户原话摘要>"` 零点击；否则 `flow approve --user-confirmed` 单击确认）→ 干活 → `flow done --change <名>`。只产 tasks.md（无三件规格文档），验证通过自动翻格（auto_ticked，`task tick` 对 micro 拒绝）。

**自动升档 v3 并继承证据的判据**（前置判定：`flow done` 在 ledger 实测与 patch 冻结前以低成本可信变更面命中即升档，零验证执行；升档后补 design 作答——缺失结构可 `verify-drafts --fix` 补齐——再 `flow approve --user-confirmed` 收口）：命中风险信号 / 越界 / patch unavailable，或**测试弱化**——删除·重命名测试文件、用例净减、加 skip/only/todo/xfail、断言净减（升档但带增删证据交用户判断，禁止 Agent 自证等价）；测试基础设施或 lint 豁免改动（白名单/抑制注释/lint 配置）也升档；**新增测试文件、同步修改既有断言、内部实现不升档**。升档汇总给出命中文件、证据、风险类型、规则原因、拟升档位、新增工作量、可复用证据、用户待决事项与恢复路径（`verify-drafts` → `flow approve --user-confirmed` → `flow done --acceptance <self|agent|skip>`）；升档后 `--scope` 自动转 design 文件变更清单（重试不报仅 micro 死路）、`--verify` 继续可用、已有有效证据按五条件复用不重跑。可用 `--scope <a,b>` 声明范围、`--check <name>` / `--verify "<cmd>"` 显式验证项。**变更命名统一（所有变更类型 micro / 轻量 / 完整流程 / MASTER）**：变更名默认由 AI 根据实际需求生成 `<YYYY-MM-DD>-英文语义短语`（kebab-case，简短可检索，如 `2026-12-25-add-project-readme`），流程类型由独立元数据表达、不占变更名；`--auto-name` 仅兼容保留、不再推荐，禁止作为默认路径。

## 协议链与顺序纪律

顺序正典：flow start 后**先答 spec 面 → 断点① 批准 → 才动码**（读代码探究不算动码）。批准是动码前置义务，不是收口补救动作。

### ① flow start（立项 + 锁基线）

```bash
sillyspec flow start --change <变更名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景

成功标准：
- <可验证标准>"
```

`--input` 过门格式（清晰度门按此提取，缺「成功标准」条目会被拦下）：引号内换行合法，上方命令即完整可照抄实例。`sillyspec init` 会在缺 `.sillyspec/local.yaml` 时生成最小可用配置（不覆盖已有配置/凭据）——新仓离线可直接 flow start。

变更标题（面板显示用）：总结一句中文概括，建议 10-30 字、~20 字（**建议非硬门**：8 字短句照常立项只打 ⚠️；超 30 字自动提炼 ≤30 展示标题；空标题回退变更名；不改写 `--input` 原文）——`--input` 首行写这句即成标题（缺省取首行推导），或显式 `--title "<标题>"` 指定（重入 start 可改）。

示例：

```
登录限流计数在窗口翻转时被误清，触发误封
成功标准：
- INCR 计数在窗口边界不再误清
- 新增单测覆盖窗口翻转边界，npm test 全绿
```

### ② 补 spec 面（动码前）

- requirements：每条 FR 行为句（带强度词 必须/禁止/SHOULD）+ 验证方式行（`## 验证方式`，每条 FR 至少一行；低风险可写一行 `统一：<验证方式>`；可选手段：自动化测试 / 复用已有测试 / 命令验证 / 行为实测 / 人工验收 / 共享验证 / 无需独立验证；规格阶段不要求测试路径与用例名）
- design（v3）**动码前完成**：`## 做法概述` 实质作答 + `## 风险自判` 四维表（`| 维度 | 相关性 | 依据 |`；四维全不相关可写单行「全部不相关：<依据>」，表格与简写不得混用）+ 判「相关」的维度展开同名维度节并实质作答 + 独立「## 文件变更清单」节（勿写进其他节）
- 结构缺口（缺相关维度节/表行/章节标题）可 `sillyspec flow verify-drafts --change <名> --fix` 自动补齐骨架——只插入不改写已有正文、**不填相关性/依据/答案**（实质作答仍须自己写）；已批准（有 spec_baseline）拒绝结构改写
- 「入口与边界」维度节五列表（`| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |`，判相关时展开）：逐行列出功能全部操作入口×改动后预期行为；确定性「高」须在依据列注明既有 FR/文档/代码，「低」须 approve 前用 AskUserQuestion 问用户落 decisions.md D-xxx 并在依据列引用（approve 对未裁决低行拒批并渲染待裁决问题块）；无行为入口写「不适用：理由」
- 「接口契约」维度节动词前缀格式（done 按行 git grep 对账，偏离阻断可 --accept-contract-drift 签收）：`- 新增 \`sym\` @src/path.js`、`- 删除 \`sym\` @src/path.js`、`- 改签名 \`old\` → \`new\` @src/path.js`、`- 行为：<自由文本>`；无契约变更写「无接口变更」
- 变更目录若已有收割生成的 decisions.md（frontmatter `author: flow-machine-draft`），它是底稿不是终稿：槽4 作答含「放弃方案」的，收口前把每个放弃方案拆成独立 rejected 条目（问题=决策专属问句、否决理由=放弃理由、复潮条件=重提前提），风险与对策留在主条目——rejected 条目才走蒸馏防复潮通道，埋在散文里的否决理由进不了通道；无实质放弃方案则不动
- tasks.md 改写为真实工作分解（机器种子按实现路径改写，保持 `- [ ] task-NN:` 行形态）

### ③ 断点①：批准后才动码

用 AskUserQuestion 把 FR 条目+design 作答摘要与选项（批准开始实现 / 需要调整 / 否决）呈现给用户——不要用纯文字提问等回复 → 用户批准后运行 `sillyspec flow approve --change <名>`（agent 代跑如实声明通道 `--user-confirmed` / `--self-approved`，无 flag 按 unattested 留痕）；用户明确说「直接跑完/不用问我」→ 重跑 `flow start --autopilot` 声明豁免（用户显式授权，非 agent 自选补救）。未批准且未声明 --autopilot 时 flow done 拒收。

### ④ 干活（已批准）

写测试、改代码（测试先行要求按当前 TDD 档位——local.yaml `tdd`，缺省 auto，CLI 渲染时注入当前档位策略行；各档通用判据见 `templates/prompts/testcase-design.md`）。以 tasks.md 为进度源：做一件 → 勾一格（`- [ ]` → `- [x]`）→ 继续下一条，勿攒一把勾（勾选是收口哨兵的证据面——逐 task 核提交 token/review.json）；`flow status --change <名>` 为自愿查看/恢复面（②阶段给下一任务指针与进度，非协议必需——D-007）；交付代码用显式 pathspec 提交（`git commit -m "..." -- 文件1 文件2`；patch 冻结面=baseline..HEAD 提交面，未提交的代码不进审计件）

### ⑤ flow done（收口）

```bash
sillyspec flow done --change <变更名>
```

CLI 亲自实测（测试面按变更动态推断——本变更测试 ∪ FR 关联回归 ∪ import 依赖，runner 自项目结构推断；lint 走 `local.yaml` 的 `commands.lint`；实测失败中断于对应子步、断点续，修好重跑即可）；独立评审为按需能力——默认不要求（危险证据信号仅非阻断风险提示，1/4 抽查已关闭），`flow start --review` 显式要求才走独立评审（PASS 归档/FAIL 阻断保持）；patch 留档变更级归档。

**验收门（首次 done 会拦）**：渲染「验收清单」（入口表逐行 ☐ 入口 → 预期行为，契约需人判行并入）后阻断——**与断点②收口确认合并为同一次 AskUserQuestion（不连续问两次）**：先 `flow status --change <名>` 预呈现清单，一次把测试结果+清单+选项呈给用户：① 用户照单自验 self → `--acceptance self`；② 用户选让 agent 冒烟 → agent 真跑链路留证据 → `--acceptance agent --evidence <日志/截图路径>`（evidence 空零写盘 exit 2）；③ 用户选跳过 → `--acceptance skip`（flow-state.acceptance 留痕可审计）；④ 继续修（暂不收口）；选定后首轮直接 `flow done --acceptance <态>`。turbo 变更自动留痕 mode=skip by=turbo 不拦。存量在途变更（anchor 无 entries）零影响。

## 边界

- 中断恢复：进度已落盘，`sillyspec flow status --change <名>` 随时查看，重跑续接（自愿查看/恢复面——②阶段给下一个未勾任务与进度）
- 轻量→完整转道是用户决策：征得用户同意后带 `--upgrade-thick` 重启；轻量变更实测失败自动升厚
- 收口漂移与派发幂等（v4.0.3+）：`flow status`/`next`/`flow done` 共用只读有效性判定（status 分列历史批准/当前有效性/变化原因；漂移时 done 只读阻断，不提前清 acceptance/review_dispatch）；执行期新增的合格测试文件自动对账记 `execution_supplements`，**不要为夹带提醒编辑已批准 design「文件变更清单」**；验收历史 `acceptance_history` 只追加、仍适用的 skip/self 重批后保留（carried_over）；评审同材料等待期间重入复用同一派发 ID，`--redispatch-review` / `--cancel-review` / 材料变化 / 过期才换新 ID（独立评审按需：默认不要求，风险信号仅提示；`--review` 显式要求才进入评审链路）
- 流程状态、断点要求、收尾动作以 CLI 输出为准，不要自行编造或跳过

## 用户指令
$ARGUMENTS

## 黑盒使用（原则）

禁止读取 SillySpec 实现源码（node_modules/sillyspec/src 或工具仓 src/）查命令、门禁或恢复方式；依据只有 CLI 输出、`sillyspec help <命令>`、`sillyspec next --change <名>`；阻断按 `next_actions` / `resume_command` 执行；`--json` 下看 stderr 尾行 `sillyspec_result`。
<!-- sillyspec-skill: v4.0.2 sha256=a6536df1fe259d6ea68516c200f0873699eb5207d340f59bd9337ecf3271d8cd files=1 -->
