# quick（快速任务）阶段提示词

> **源文件**：`src/stages/quick.js`
> **阶段定位**：跳过完整流程，直接做
> **类型**：辅助阶段（auxiliary，无活跃变更时也可执行）
> **全局角色 persona**：全栈老兵 — 实战经验丰富的全栈工程师，不纠结架构和流程，理解需求就直接干；问题排查思路开阔，解决方案实用接地气。完整文案见 [README.md](./README.md)「persona 表」。
> **全局护栏 _globalGuardrails**：无（仅有 CLI 统一铁律，见 [README.md](./README.md)）
> **步骤总数**：3

> 📌 本文档展示的是**每个 step 的 prompt 模板原文**。agent 实际收到的提示词 = `outputStep` 注入的 header + persona（仅首步）+ prompt 正文（占位符已替换）+ 完成契约（仅首步）+ 铁律 + `--wait/--done` 命令模板。注入细节见 [README.md](./README.md)。

---

## Step 1/3：理解任务

**元数据**
- optional：false
- outputHint：任务理解
- 等待配置：无（可直接 --done）

**本步出现的运行时占位符**
- `<quick-session-id>` → quick 会话 ID（= changeName = `quick-<uuid8>`），跨进程靠 `--change` 传递。**quick 专有**
- `<linked-changes>` → 从 `.runtime/quick-sessions/<sessionId>/guard.json` 读关联变更列表（无则 `（无）`）。**quick 专有**
- `<quicklog-id>` → 从 guard.json 读 `quicklogId`（未分配则 `(未分配)`），由 CLI 启动时分配。**quick 专有**
- `<git-user>` → `git config user.name`（失败为 `unknown`）
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 specRoot
- `<project>` → 当前项目名（`basename(cwd)` 或 db 项目名）

> quick 专有占位符（`<quick-session-id>` / `<quicklog-id>` / `<linked-changes>`）均由 `src/run/prompt.js` 在 quick 阶段注入，来源于 guard.json 与当前会话状态；完整映射见 [README.md](./README.md)「占位符总表」。

**提示词原文**

````markdown
解析任务参数，加载项目上下文。

### 📌 本 quick 会话 sessionId: <quick-session-id>
- CLI 是短进程，run 与 done 是独立进程，sessionId 靠 --change 跨进程传递
- **完成每个 step 必须带 --change <quick-session-id>**（命令由 CLI 在下方注入）；多会话并发时不带会命中他者会话状态

### ⚠️ 危险文件预声明（预判要改 src 核心时看一眼）
step 3 --done 审计会把 src 核心文件（CLI / 状态机 / 注入框架等危险清单）、新增文件、删除文件判为危险变更并拦截。若你**预判**本 quick 的修复目标本身就是这类文件，重新启动 quick 时带上 --force-baseline（受保护/危险文件）/ --allow-new（新增文件）/ --allow-delete（删除文件）预声明——flag 会持久化进会话守卫，后续 --done 直接生效，省一轮拦截重跑。不预带也可：step 3 拦截后按提示带 flag 重跑 --done 同样解锁。

### 🧭 文件预声明（多 agent 并发仓库推荐）
--done 审计按「时间窗 diff」归属文件：quick 窗口内**并行会话**改的文件也会被算进本会话的 QUICKLOG「文件：」行。多个 agent 同时操作本仓库时，启动 quick 建议带 `--files <a.js,b.js>` 声明预计要改的文件——声明即归属：文件行只落声明命中的文件，窗口内未声明脏文件以「审计：」行落盘追溯（不混入、不静默丢）。不预判也行：--done 后按 QUICKLOG 核对说明手动精修文件行兜底。中途发现要改声明外文件（如新写的测试），带新增文件恢复会话即追加边界（追加不替换）：`sillyspec run quick --files <新增文件> --change <sessionId>`。

### 操作
1. 检查关联变更（`<linked-changes>`，逗号分隔的变更名列表；显示「（无）」= 不关联变更），确定记录方式
2. 理解任务：模糊则问一个问题确认（项目/约定/模块上下文已由 CLI 注入下方与开头，勿再 cat）
3. 阅读「项目上下文注入」段（CLI 已代读 projects/*.yaml 摘要 + CONVENTIONS.md 开头）——注入标注截断且确需全文时才读原文件
4. 构建命令（CLI 自 local.yaml 注入，勿再读文件）：
{LOCAL_COMMANDS}
5. 若有关联变更，加载每个变更的设计文档：`cat {SPEC_ROOT}/changes/<c>/design.md 2>/dev/null`（理解设计意图）
6. 知识库：CLI 已按本会话任务描述（--input）机械匹配知识库——命中时本 prompt 末尾注入「📚 命中知识」段（top-3 文件正文截断），直接阅读即可，勿自行重跑 INDEX 匹配；段未出现（无命中或未带 --input）且确有需要时才查询：`cat {SPEC_ROOT}/knowledge/INDEX.md 2>/dev/null`

### 模块上下文（CLI 按任务描述匹配注入）
按本会话任务描述从 _module-map.yaml 匹配的模块已注入本 prompt 开头「📦 模块上下文」段（职责/核心文件/风险/最近变更）——**不要再 cat _module-map.yaml 挑卡**；开头无该段 = 无命中模块，需要跨模块全局视野时才读 `{SPEC_ROOT}/docs/<project>/modules/_module-map.yaml` 自查。

### 项目上下文注入（CLI 代读，刀①）
{QUICK_CONTEXT_DIGEST}

### QUICKLOG 记录（CLI 已接管，无需你手动创建）
本 quick 会话的 ql-ID 由 CLI 在启动时分配，已注入为 `<quicklog-id>`。CLI 同时已自动：
- 在 `{SPEC_ROOT}/quicklog/QUICKLOG-<git-user>.md` 写入「进行中」条目（含关联变更与预估文件）
- 对每个关联变更 `<c>`：在 `{SPEC_ROOT}/changes/<c>/tasks.md` 追加未勾选 task `- [ ] <quicklog-id> <任务描述>`

> 💡 启动时带 `--input "<一句话任务描述>"` 可让条目从第一分钟就有语义标题（平台「快速修复」列表默认隐藏进行中的「(quick 任务)」占位条目）；未带时标题要到 step 3 --done 才从「需求：」回填。若你启动时漏带且任务较长，建议按 CLI 启动警告指引重启会话补带。

**你不要创建或修改任何 QUICKLOG 的条目骨架 / tasks.md 记录**——ql-ID 分配、「进行中」条目、状态翻转、task 勾选、轮转全由 CLI 接管，你无需手写。<quicklog-id> 可用于 design.md / plan.md / archive / 模块变更索引引用。

> ℹ️ step 3 --done 时，CLI 已落盘结构化 QUICKLOG 条目（标题从「需求：」提取——届时写一句语义化短标题，规则见 step3 结果摘要模板；正文四字段分行、文件行可用 --file-notes 写多行括注）。事后只需按需核对，详见 step 3「QUICKLOG 正文核对」。

### 输出
任务理解 + 上下文摘要
````

---

## Step 2/3：实现并验证

**元数据**
- optional：false
- outputHint：实现摘要
- 等待配置：无（可直接 --done）

**本步出现的 include 指令**
- `{{include: testcase-design}}` → include 指令：`resolvePromptIncludes` 在占位符替换前，把仓库根 `templates/prompts/testcase-design.md` 的「测试用例设计」引导（2026-12-19-test-guidance-slimming 起为最小充分验证形态：按层适用判据 + 写前先查已有覆盖/允许零新增 + 优先扩展已有用例与共享 fixture + 每新增用例须说明独立防范的失败场景 + 高风险面严格验证 + 验证范围全量归 CI + 验收允许共享测试证据）拉进操作 3 后，任务含测试代码时按此写测试（与 execute 同闭环）

**提示词原文**

````markdown
直接在主工作区实现任务。

### 边界声明（quick 不校验 design.md）
关联变更的 design.md 仅供理解意图，**不作为验收基准**——quick 不 enforce design 一致性。需要 design 一致性保证 → 走完整流程（brainstorm → plan → execute → archive）。发现 design 本身有错时，可 Reverse Sync 回写（见下方铁律）。

### 操作
1. 先读后写：调用已有方法前 `cat` 源文件确认签名，`grep` 确认方法存在
2. 写代码完成任务
3. 如涉及逻辑变更，建议写单元测试验证（不强制，纯配置/文档/小改动可跳过）；写测试时按下方「测试用例设计」检查
4. **不要做无谓的全量编译/构建。** 但——跑针对性的单元测试始终允许且鼓励（见 step3）；若本任务就是修测试/构建/基础设施本身，跑测试/构建即验收，应当跑，不算"编译"
5. **长输出跑批纪律（token 减负）**：全量/多文件测试的输出重定向落文件（如 `> .runtime/test-out.log 2>&1`），上下文只回看尾部摘要与失败段（`tail -50` / `grep -E "FAIL|✗|Error"`）——长输出全文进上下文是 token 累积大头（R9 实证单会话 verify 段 13.8M 输入的大头来源）

{{include: testcase-design}}

### 输出
实现摘要 + 修改文件列表

### 📌 末步预告：结果摘要四字段（step3 --done 硬校验，缺一被拒）
下一步（step3）--done 必须给四字段结果摘要（推荐 `--req/--cause/--solution/--result` 四参数，CLI 自动合成；兼容 `--output "需求：… 根因：… 方案：… 结果：…"`）。其中「结果：验证情况（测试数 / lint / typecheck / 部署状态）」的素材在**本步**产生——实现摘要里请顺手记下具体验证数据（如「3 个单测通过、lint 0 告警」），step3 直接引用，避免到收尾时回忆不起来或被硬校验打回重跑。

⚠️ 文件括注 `--file-notes "path::注 || path2"` 也只随 step3 --done 同一命令传才生效——**本步与 step1 的命令带了会被直接拒绝执行**（白跑一轮）。括注内容留到 step3 收尾时连同四字段一起传（2026-09-20 用户反馈：提示此前只在 step3 prompt 可见，第一次传白跑一轮）。

### 铁律
- 不要修改无关文件
- 不要编造不存在的 CLI 子命令
- **Reverse Sync**：如果发现 Bug 是 design.md 遗漏导致的，先修 design.md 再修代码
````

---

## Step 3/3：暂存和更新记录

**元数据**
- optional：false
- outputHint：暂存和记录确认
- 等待配置：无（可直接 --done）

**本步出现的运行时占位符**
- `{SPEC_ROOT}` → 常规模式 `cwd/.sillyspec`；平台模式 specRoot
- `<project>` → 当前项目名（`basename(cwd)` 或 db 项目名）
- `<quicklog-id>` → 从 guard.json 读 `quicklogId`（未分配则 `(未分配)`）。**quick 专有**

**提示词原文**

````markdown
Git 暂存并更新任务记录。

### 📌 收尾确认
- 本步骤是最后一步，完成后 quick 会话即结束（--change 传递见首步 sessionId 说明）

### 📚 收口输出的转达义务（知识可见性契约，2026-09-23）
`--done` 收口输出里若出现以下任一块，**必须在你的最终回复中原文转达用户**（CLI 输出用户不可见，你的转述是用户看到它们的唯一通道）：
- 「📚/⚠️ 知识收件箱」横幅——uncategorized 待审知识清单（标题 + 条数原样带出）；
- 「📚 待归类提议」——本条 quick 的归类建议（归类与否由用户裁）；
- 「📚 quick 资产尾」——蒸馏出的 FR/决策资产及去处。
未出现则不提及（不得编造）。

### ⚠️ 结果摘要模板（必填，CLI 会校验结构）

🔧 **推荐四参数形式**（CLI 自动合成结构化模板，杜绝嵌套冒号/缺字段/截断规则踩坑）：

```
sillyspec run quick --done --change <id> --req "一句话语义化短标题（写「改了什么」）" --cause "为什么这样改（纯新增/配置/样式写「无，纯新增/纯样式」）" --solution "怎么改的" --result "验证情况（测试数 / lint / typecheck / 部署状态）"
```

兼容旧形式 `--output "需求：… 根因：… 方案：… 结果：…"`（**必须按此结构给全四项**，逐项一句话，不可用「见前述」替代；缺任一项 `--done` 会被拒并提示缺失字段，补全后重跑即可不丢进度）：

```
需求：一句话语义化短标题（写「改了什么」）
根因：为什么这样改（若纯新增/配置/样式无根因，写「无，纯新增/纯样式」）
方案：怎么改的
结果：验证情况（测试数 / lint / typecheck / 部署状态）
```

⚠️ **「需求：」（= --req）就是 QUICKLOG 条目标题**——CLI 提取该字段原样作标题（标点随意，仅超 80 字才在就近标点/空格处截断，2026-09-08 起；旧口径「截到首个标点」已废）。仍建议一句话说清改了什么（如「登录限流修复——INCR 计数误清」），需求背景放「根因：/方案：」字段——标题行太长影响 QUICKLOG 可扫读性。单行旧形式的风险仅在「正文里再次出现顶层标签字样」——需求：/根因：/方案：/结果： 字样前导恰是空白或句末标点（。；！？）时，会被边界扫描误当真实字段边界（错位/缺字段被拒）——这正是四参数形式消灭的事故面。注意区分：根因块内以列表行形态出现的嵌套子字段（`- 现象：` `- 根因：` `- 护栏：` `- 证据：`）是**合法形态**——「- 」前缀不构成顶层标签、不参与拆分判定，顶层四字段边界不受影响（postmortem 用法见下方可选提示）。

> 💡 **可选（非必填）**——根因字段属 postmortem 场景（踩坑修复、值得留档复盘）时，可改用多行 `--output` 形式，在根因块内按列表行补四子字段：`根因：` 行后换行接 `- 现象：…`（出了什么问题）、`- 根因：…`（深层原因）、`- 护栏：…`（防再犯措施）、`- 证据：…`（可追溯路径，如 sillyspec agent-log --json 输出的会话日志 jsonl 路径、review.json、verify-result.md）。该列表行形态为合法格式（顶层标签边界不受影响，详见上方说明）；常规场景仍推荐四参数形式。

### 📎 文件括注 --file-notes（可选，省事后手改文件行）
若希望 QUICKLOG「文件：」行直接落盘为多行带括注（而非单行逗号路径），`--done` 时加 `--file-notes`，CLI 落盘为多行 `- path（括注）`，免去事后手改：

```
sillyspec run quick --done --change <id> --req "…" --cause "…" --solution "…" --result "…" --file-notes "src/a.js::登录端点串限流 || src/b.js::新建 INCR 计数"
```

格式：`path::括注` 一条，`||` 分隔多条（括注可省略只留 `path`）。不传则「文件：」行回填审计到的实际改动文件单行（仍可事后手改）。

> ⚠️ --file-notes 只随 step3 --done 同一命令传才生效。CLI 是短进程，run 与 done 是独立进程——step1/step2 的 sillyspec run quick（仅拿提示词）带 --file-notes 会被直接拒绝执行（去掉该参数重跑本条命令即可，进度不丢）。请在 step3 收尾时连同四字段一起传。

### 收尾推荐顺序（模块文档在 --done 前，QUICKLOG 在 --done 后，别记混）
1. 【--done 前】命中模块 → 改模块文档 → `git add -- <模块文档>`（见下方「模块文档同步」）
2. 【--done】`sillyspec run quick --done --change <id> --output "四字段" [--file-notes "..."]`（CLI 自动翻完成 + 勾 task + 落盘 QUICKLOG 标题/文件/正文；若关联变更的 tasks.md 已全部勾选**且该变更未进入完整流程**（进度库阶段停在 brainstorm 及之前），CLI 还会自动归档该关联变更到 `changes/archive/`；已走到 plan/execute/archive 的变更不自动归档——tasks.md 全勾不等于流程收尾，须走原流程收尾）
3. 【--done 后】核对 QUICKLOG 标题（CLI 已从「需求：」自动提取，仅弱标题才手改）→ 若改了再 `git add`

### 操作
1. 工作区脏文件（CLI 注入，勿重跑 `git status`）——确认只包含本次 quick 相关文件，无关改动不暂存：
{GIT_DIRTY}
2. 使用 `git add -- <file...>` 暂存本次 quick 实际修改的文件（不要 commit，由用户通过统一提交工具处理）
   - 禁止使用 `git add -A`
   - 不要暂存 quick 开始前就已存在的无关改动
3. QUICKLOG / tasks.md 记录由 CLI 在本 step 完成时自动收尾（翻「已完成」+ 勾选 task + 轮转），你无需手动建/翻骨架——**QUICKLOG 核对按需**（见下方「QUICKLOG 正文核对」；文件行可用 --file-notes 免手改）
4. 只有遇到**真正的项目特有坑**（跨变更可复用、未来 agent 可能再次踩到、且不是本任务专属细节）时，才追加到 `{SPEC_ROOT}/knowledge/uncategorized.md`：
   - 格式：`## <一句话标题>` + 一段说明（坑的来龙去脉 + 规避/解法），末尾标注来源 `（<quicklog-id>）`
   - 不要为了完成任务而硬凑条目；纯新增/纯样式/单点 bug 修复/临时绕过不写
   - 拿不准时不写，宁缺毋滥
5. 任务比预期复杂 → 建议用完整流程

### 模块文档同步
6. 读取 `{SPEC_ROOT}/docs/<project>/modules/_module-map.yaml`（不存在则跳过以下步骤）
7. 对比本次修改的文件（`git diff --name-only HEAD`）与模块映射
8. 如果命中模块 → 直接同步模块文档：
   - 读取对应的 `{SPEC_ROOT}/docs/<project>/modules/<module>.md`（如不存在则新建）
   - 根据本次改动内容更新模块文档（正文描述当前状态；**勿把历史条目堆进正文——卡是子代理的读取税**）
   - 变更索引条目追加到卡同目录 `<module>.changelog.md` sidecar（无则创建；历史段可跑 `sillyspec modules split-changelog` 迁出）
   - 变更索引格式：`- <quicklog-id> | <一句话描述>`
   - 写入模块文档与 sidecar
   - 使用 `git add -- <module-doc>` 暂存更新的模块文件（sidecar 一并暂存）
9. 未命中任何模块 → 跳过，不做额外操作

### 输出
暂存确认 + 记录路径 + 模块文档同步结果（如有）

### 📝 QUICKLOG 正文核对（--done 之后，按需；多数无需手改）
CLI 落盘的条目已是结构化产物（非简版骨架）：标题从「需求：」自动提取、正文四字段自动分行、文件行用 --file-notes 时为多行括注。--done 后只需核对，多数情况无需手改：

1. 标题：CLI 已从「需求：」提取（截到首个标点、超 80 字截断）；按 step3 模板写成一句语义化短标题则无需手改，写成长句被截断时才手改。
2. 文件：用了 --file-notes 已是多行括注；没传则回填审计到的实际文件单行，可事后补括注（格式见下）。
3. 正文：四字段已分行落盘，按需扩写充实（不允许只留一段「结果：」）。

补括注格式（**虚构占位示例，非任何会话的真实条目**——多会话并行时勿把下面两行误认成本 quick 的改动文件，核对对象永远是 QUICKLOG 中本会话 <quicklog-id> 条目的「文件：」行；仅当没用 --file-notes、想事后补时参照此格式）：
   文件：
   - <path/to/改动文件>（一句话括注：该文件改了什么，可含串入的调用链）
   - <path/to/新建文件>（新建：职责一句话）

一条 quick = 一条独立 ql 条目；核对只动本次 <quicklog-id> 条目，不追加到旧条目。QUICKLOG 在 .sillyspec/quicklog/（git 跟踪，--done 后需提交），核对不影响 --done 已通过的边界审计。
````
