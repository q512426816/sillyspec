---
name: sillyspec:flow
description: 轻量变更（默认快道）——需求明确的小/中改动。适合用户说"直接改、快速修、顺手调整、改个文案、修个小 bug、更新一个文件、需求很明确、开干吧、把这个改了"。协议链：flow start → 补 spec 面（FR 绑定+design 五节）→ 批准（flow approve / 用户显式 --autopilot）→ 干活（改代码写测试）→ flow done（实测门+测试绑定+patch 留档）。顺序纪律：先答 spec 面、批准后才动码（读代码探究不算动码）。
---

## 交互规范

**当需要用户从多个选项中做出选择时，必须使用 Claude Code 内置的 AskUserQuestion 工具，将选项以参数传入。** 不要用编号列表让用户手动输入数字。

## 何时使用

- 需求已含决策：改什么、成功标准说得清（能列 1-3 条可验证标准）
- 用户说"直接改 / 快速修 / 顺手调整 / 修个小 bug / 需求很明确 / 开干"
- 代码已先写好需要收尾（倒推 B 模式）：`--input` 如实登记已做改动＋成功标准，不回头补流程装样子
- 需求不清晰 → CLI 会在 flow start 处拦下给两选一（头脑风暴预段 / 确认输入已含决策）；或直接先走 `/sillyspec:brainstorm`，完成后 `flow start` 收编续跑（design 以头脑风暴版为准）
- 大改动（跨模块取舍 / 需要 Wave 计划编排 / 设计期人机对抗）→ 不走本 skill，走完整流程（四阶段 brainstorm → plan → execute → archive）

## 协议链与顺序纪律

顺序正典：flow start 后**先答 spec 面 → 断点① 批准 → 才动码**（读代码探究不算动码）。批准是动码前置义务，不是收口补救动作。

### ① flow start（立项 + 锁基线）

```bash
sillyspec flow start --change <变更名> --input "<一句 10-30 字中文概括（首行即变更标题，硬区间 10-30 必须、建议 ~20 字）；随后动机与背景

成功标准：
- <可验证标准>"
```

`--input` 过门格式（清晰度门按此提取，缺「成功标准」条目会被拦下）：引号内换行合法，上方命令即完整可照抄实例。

变更标题（面板显示用）：总结一句中文概括，≤50 字、建议 ~20 字——`--input` 首行写这句即成标题（缺省取首行推导），或显式 `--title "<标题>"` 指定（重入 start 可改）。

示例：

```
登录限流计数在窗口翻转时被误清，触发误封
成功标准：
- INCR 计数在窗口边界不再误清
- 新增单测覆盖窗口翻转边界，npm test 全绿
```

### ② 补 spec 面（动码前）

- requirements：每条 FR 行为句（带强度词 必须/禁止/SHOULD）+ 测试绑定行（无测试面写「不适用：理由」）
- design.md 五节作答（做法概述/接口契约/边界并发四问/风险与死路/入口与边界）——**动码前完成**，每节至少一行，写「不适用：<理由>」也算答，空节 flow done 拒收；列改动文件用独立「## 文件变更清单」节
- 第五节「入口与边界」五列表（`| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |`）：逐行列出功能全部操作入口×改动后预期行为；确定性「高」须在依据列注明既有 FR/文档/代码，「低」须 approve 前用 AskUserQuestion 问用户落 decisions.md D-xxx 并在依据列引用（approve 对未裁决低行拒批并渲染待裁决问题块）
- 接口契约节动词前缀格式（done 按行 git grep 对账，偏离阻断可 --accept-contract-drift 签收）：`- 新增 \`sym\` @src/path.js`、`- 删除 \`sym\` @src/path.js`、`- 改签名 \`old\` → \`new\` @src/path.js`、`- 行为：<自由文本>`；无契约变更写「无接口变更」
- 变更目录若已有收割生成的 decisions.md（frontmatter `author: flow-machine-draft`），它是底稿不是终稿：槽4 作答含「放弃方案」的，收口前把每个放弃方案拆成独立 rejected 条目（问题=决策专属问句、否决理由=放弃理由、复潮条件=重提前提），风险与对策留在主条目——rejected 条目才走蒸馏防复潮通道，埋在散文里的否决理由进不了通道；无实质放弃方案则不动
- tasks.md 改写为真实工作分解（机器种子按实现路径改写，保持 `- [ ] task-NN:` 行形态）

### ③ 断点①：批准后才动码

用 AskUserQuestion 把 FR 条目+design 五节摘要与选项（批准开始实现 / 需要调整 / 否决）呈现给用户——不要用纯文字提问等回复 → 用户批准后运行 `sillyspec flow approve --change <名>`（agent 代跑如实声明通道 `--user-confirmed` / `--self-approved`，无 flag 按 unattested 留痕）；用户明确说「直接跑完/不用问我」→ 重跑 `flow start --autopilot` 声明豁免（用户显式授权，非 agent 自选补救）。未批准且未声明 --autopilot 时 flow done 拒收。

### ④ 干活（已批准）

写测试、改代码（按层适用——纯逻辑先写测试、行为契约断言用户可见行为、视觉样式与纯配置不写测试）。以 tasks.md 为进度源：做一件 → 勾一格（`- [ ]` → `- [x]`）→ 继续下一条，勿攒一把勾（勾选是收口哨兵的证据面——逐 task 核提交 token/review.json）；`flow status --change <名>` 为自愿查看/恢复面（②阶段给下一任务指针与进度，非协议必需——D-007）；交付代码用显式 pathspec 提交（`git commit -m "..." -- 文件1 文件2`；patch 冻结面=baseline..HEAD 提交面，未提交的代码不进审计件）

### ⑤ flow done（收口）

```bash
sillyspec flow done --change <变更名>
```

CLI 亲自实测（测试面按变更动态推断——本变更测试 ∪ FR 关联回归 ∪ import 依赖，runner 自项目结构推断；lint 走 `local.yaml` 的 `commands.lint`；实测失败中断于对应子步、断点续，修好重跑即可）；按危险证据定档独立评审；patch 留档变更级归档。

**验收门（首次 done 会拦）**：渲染「验收清单」（入口表逐行 ☐ 入口 → 预期行为，契约需人判行并入）后阻断——**与断点②收口确认合并为同一次 AskUserQuestion（不连续问两次）**：先 `flow status --change <名>` 预呈现清单，一次把测试结果+清单+选项呈给用户：① 用户照单自验 self → `--acceptance self`；② 用户选让 agent 冒烟 → agent 真跑链路留证据 → `--acceptance agent --evidence <日志/截图路径>`（evidence 空零写盘 exit 2）；③ 用户选跳过 → `--acceptance skip`（flow-state.acceptance 留痕可审计）；④ 继续修（暂不收口）；选定后首轮直接 `flow done --acceptance <态>`。turbo 变更自动留痕 mode=skip by=turbo 不拦。存量在途变更（anchor 无 entries）零影响。

## 边界

- 中断恢复：进度已落盘，`sillyspec flow status --change <名>` 随时查看，重跑续接（自愿查看/恢复面——②阶段给下一个未勾任务与进度）
- 轻量→完整转道是用户决策：征得用户同意后带 `--upgrade-thick` 重启；轻量变更实测失败自动升厚
- 流程状态、断点要求、收尾动作以 CLI 输出为准，不要自行编造或跳过

## micro 极简变更（`--micro`，2026-12-21-micro-spec-core）

用户显式授权 `--micro` 时走极简模式（仅用户显式授权可用，同 `--turbo` 纪律，禁止 agent 自行启用）：
- `sillyspec flow start --micro --change <名> --input "<标题；动机；成功标准…>"`（可选 `--scope <a,b>` / `--approach` / `--risk` / `--check <name>` / `--verify "<cmd>"` / `--authorized "<用户原话摘要>"` / `--auto-name`）——只产 tasks.md（无 proposal/requirements/design）；`--authorized` 零点击（approval.channel=user-instruction），否则 `flow approve --user-confirmed` 单击确认（channel=confirm）。
- 干活 → `sillyspec flow done --change <名>`（第二次调用）：统一验证计划三源执行；通过后自动翻格 tasks.md（auto_ticked；`task tick` 对 micro 拒绝）；close-receipt 五节 + 验证证据表。
- 冻结 diff 命中风险信号 / 测试文件 / 越界声明范围 / patch unavailable → 自动升档 v3（escalated_from_micro，继承证据）；补 design 四节后 `flow approve` 再收口。

## 用户指令
$ARGUMENTS

## 轻量道文档协议 v3（2026-12-18-thin-flow-doc-protocol）

- 新变更默认 `doc_protocol: v3`；`--doc-protocol v2` 或 local.yaml `doc_protocol: v2` 可回退；v1/v2 存量校验零影响。
- design：做法概述 + 风险自判表（4 维度「相关/不相关 + 依据」；四维全不相关可写单行「全部不相关：<依据>」）；相关维度按需展开，补答仅追加维度节。
- requirements：FR 标题锚 + `- 行为规定：复用成功标准原文`（仅成功标准可判定时允许，含糊标准改写含强度词 MUST/必须/禁止/SHOULD 行为句）；测试绑定必填。
- flow done 在 patch 后 review 前执行 `risk-recheck` 子步：按冻结 diff 信号复核展开集合；遗漏补答登记 `supplemented` 后失效前置子步（ledger 实测不重跑）并立即中止，下轮真正重验后收敛；`--accept-risk-gap "<理由>"` 仅豁免 risk-recheck 缺失并审计，不可越过审批/基线/补答范围/低确定性门；risk-recheck 与归档前置守卫按最新落盘状态判定；基线漂移清空 `spec_approved` 后，`flow approve` 以当前正文建立新基线（旧基线入 `spec_baseline_history`）。
- 多任务引导：一次写全 tasks.md 任务队列、`[blocked-by: ...]`、`--with-tasks`；完成一格立即 `sillyspec task tick --change <名> --task task-NN`；tasks.md 始终是唯一进度源（不新增 JSONL）。
- 引导与回退细节见 `assets/command-cards/flow.md` 与 `.claude/skills/sillyspec-flow/SKILL.md`。
