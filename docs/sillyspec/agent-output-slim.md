# 全阶段输出精简与业务源码阅读顺序（C3，2026-12-24-agent-output-slim）

> 父包 MASTER `2026-12-24-agent-workflow-efficiency` C3 子包；承接 I4（7 形态按当前阶段精简输出）与 I5（业务源码阅读范围）。
> 唯一代码单源：`src/output-slim.js`（`STAGE_OUTPUT_RULES` / `stageOutputHint` / `readOrderHint`；2026-12-25 返修新增 `HARD_RULE_ANCHORS` / `hardRuleLines` / `stageRuleLines` / `inquiryRuleLine` / `estimateTokens`）。
> 2026-12-25 合并后复核返修（`2026-12-25-agent-efficiency-review-fix` FR-04，D-006@v2，复潮 C3 D-002@v1）：精简从提示词文案落到真实渲染——铁律分栏 + v3 横幅相位化 + execute 相块三落点 + 七形态硬规则恒在。

## 一、7 形态输出精简（按当前阶段给该给的信息）

| 形态 | 精简规则 |
|---|---|
| micro | 只给本次极简的当前操作与验证结果，不展开规格文档四节 |
| v3（普通轻量） | 只给当前阶段/子步所需的 FR 绑定、design 风险槽与收口动作 |
| brainstorm | 只给澄清问题、方案对比与设计产物槽位；其余规则按需展开 |
| plan | 只给 Wave 编排、TaskCard 与依赖契约；不重述需求全文 |
| execute | 只给当前任务卡与验证命令；不重述设计全文与已读上下文 |
| archive | 只给完成度、模块影响与归档动作；不重述实现细节 |
| master | 只给子包状态、下一可启动子包与联合验收事实；不重述单子包内容 |

未知形态回落 `default`（只给当前阶段该给的信息，其他规则按需展开），不抛错。

## 二、业务源码阅读顺序（父包 I5）

**业务源码阅读顺序**：任务卡/用户需求 → 模块知识与已有事实 → 相关符号/接口/调用关系 → 目标代码片段 → 必要时扩大；**禁止无目的全仓扫读**（先列范围再读）。

## 三、落点

- `src/output-slim.js`：规则单源（测试 `test/output-slim.test.mjs` 断言）。
- `src/run/prompt.js` 铁律段（step 0 注入）：追加一行引用单源。
- `templates/agents-instruction.md`「输出精简与读码顺序」节（刷新后进 AGENTS.md）。
- 不改既有阶段输出渲染（零回归）。

## 四、铁律分栏（2026-12-25 返修：九条硬规则全形态恒在，阶段栏按阶段给）

- **九条硬规则**（`HARD_RULE_ANCHORS`，`hardRuleLines()` 单源，micro / v3 / brainstorm / plan / execute / archive / master 七形态全在场）：文档优先 / 聚焦本步骤 / 已完成步骤视为只读 / CLI 子命令以 prompt 字面为准 / 产物落盘后立即 --done / change-rename / 黑盒使用 / 问询与恢复 / 路径规则。问询行（含 `needsUserQuestion('approved-task-done')` 运行时判定）、输出精简行（`stageOutputHint(<真键>)`）、路径行由各渲染点注入。
- **阶段栏**（`stageRuleLines(stage)`，未知阶段回落全集保守）：brainstorm=骨架命令；plan=骨架命令+输出纪律；execute/archive=local.yaml 构建+验证证据复用+输出纪律。
- **v3 首进横幅相位化**：spec 相只给 断点① + 红线 + 书写面 + 入口表/契约格式 + FR 格式 + 任务面（tasks.md 在 spec 相起草）+ 材料清单；执行相规则移到 **三落点**按相位渲染——`flow approve` 成功输出 ∪ 该变更首次 `task tick`（勾选 0→1）回显交付纪律三行 + 指针 ∪ 首次 `flow done`（substeps 全空）入口渲染完整执行相块（重入不重印）；`flow status` 执行/归档相位给指针行。
- `src/run/prompt.js` 铁律块：`hardRuleLines` ∪ `stageRuleLines(stageName)`，`stageOutputHint(stageName)` 收真实阶段键（修复前恒 `null` → 通用句）。

## 五、实测对照（2026-12-25，before=main `fa0d67d7` / after=本返修 worktree；同夹具同输入）

采样口径：micro/v3/master 为真实 CLI 输出（临时夹具仓，`SILLYSPEC_STEP_GUIDE=0`），brainstorm/plan/execute/archive 为 `outputStep` 首步真实渲染；字符数按码点计，Token 为**估算**（`estimateTokens`：CJK 字符≈1 token、其余每 4 字符≈1 token，非实测计费）。

| 形态 | 字符 before | 字符 after | 字符 Δ | Token(估) before | Token(估) after | Token Δ |
|---|---|---|---|---|---|---|
| micro（flow start --micro） | 1684 | 2781 | +1097 (+65%) | 903 | 1576 | +673 (+75%) |
| v3（flow start 首进横幅） | 6596 | 6078 | -518 (-8%) | 3989 | 3726 | -263 (-7%) |
| brainstorm（outputStep 首步） | 5127 | 4725 | -402 (-8%) | 2697 | 2433 | -264 (-10%) |
| plan | 4679 | 4537 | -142 (-3%) | 2514 | 2386 | -128 (-5%) |
| execute | 2592 | 2465 | -127 (-5%) | 1507 | 1466 | -41 (-3%) |
| archive | 2820 | 2690 | -130 (-5%) | 1574 | 1530 | -44 (-3%) |
| master（master status） | 140 | 1164 | +1024 (+731%) | 57 | 744 | +687 (+1205%) |

解读（如实）：run 四阶段与 v3 首进横幅按分栏/相位化下降 3–10%；micro 与 master 此前**完全不含硬规则**（安全约束缺位），按 FR-04 九条硬规则恒在支付 ≈1.0–1.1K 字符的一次性成本——精简的对象是「与当前阶段无关的仪式规则」，不是安全规则。v3 首进横幅移出的执行相规则（≈2.0K 字符）改在批准后/首次收口时点渲染，不再在 spec 相重复。

## 六、横幅行 → 目标相位映射（v3 首进横幅相位化逐行去向，只移位不改写）

| 原横幅行（关键词） | 目标相位 / 落点 | agent 可见性 |
|---|---|---|
| 🚫 收口拒收红线三面 / ⚠️ design 五节动码前 / 🧭 入口表 / 🧾 接口契约格式 / 📜 FR 格式 | spec 相（首进横幅，原位） | flow start |
| ✅ 任务面归你 / 任务拟法 / blocked-by / TodoWrite 不替代 / 勾选证据面 | spec 相（原位——tasks.md 在 spec 相起草） | flow start |
| 🛑 三断点纪律头 + ① spec 断点展开 + autopilot 豁免说明 + 随时可查进度 | spec 相（原位；autopilot 声明态头改「①②③人审全免」） | flow start |
| ② 执行断点（含验收门合并口径） | 执行相块 | flow approve 输出 / 首次 flow done 入口 |
| 🫸 验收门预告 | 执行相块 | 同上 |
| ⚠️ 交付纪律（按仓形态三选一） | 执行相块；**首次 task tick 回显三行 + 指针** | task tick / approve / 首次 flow done |
| 📦 冻结面时点 / ⚖️ 独立评审定档 / 💡 执行期决策 decisions add | 执行相块 | approve / 首次 flow done |
| ③ 归档断点 | flow done 归档断点行（按授权态分岔，见 agent-ask-resume.md） | flow done 尾部 |
| 【协议调用 2/2】+ 测试对账 | 执行相块（spec 相保留一行指针） | 同上 |
