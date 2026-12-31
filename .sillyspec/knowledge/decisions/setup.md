---
author: qinyi
created_at: 2026-08-23T22:40:00+08:00
---

# 决策知识 — setup

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-setup-002@v1 local.yaml 读写侧 CRLF 归一且幂等跳过分支落盘治愈
来源：seed-2026-08-23（历史坑手工回填）
状态：implemented
原编号：D-902@v1
锚点：src/local-register.js:35
最近确认：71a7fe6
理由：parseRepoRegistry 等解析入口必须先归一 CRLF（正则 `(.*)$` 的 `.` 不匹配 `\r`，CRLF 文件条目全失配返回空 Map → execute fail-closed 报「未注册」）；registerRepoInLocalYaml 的幂等跳过分支在磁盘原文含 `\r` 时也要落盘一次治愈——否则 CLI 报 ✅ 而磁盘永不治愈，register-repo 死循环。

## D-core-engine-001@v2 test_strategy 实为两值，skip 接线兑现声明语义 + 增 evidence-auto
状态：implemented
原编号：D-005@v2
锚点：src/verify-postcheck.js
最近确认：未记录（2026-11-07 清除历史测试污染值）
理由：修正认知前提：`full/module` 语义不变；`skip` 从「声明未接线（配置后实际全量）」接线为「真跳过」；新增 `evidence-auto`（按 module-impact.md 推荐检查组合，缺失降级 module）；消费端 extractTestStrategy 在 src/verify-postcheck.js 接线（v1 遗漏的真实 reader）
来源：2026-08-23-adopt-harness-practices
supersedes：D-005@v1

## D-runtime-002@v1 提示克制语义：全零静默、每收尾最多一行、提示后清零、可关默认开
状态：implemented
变更：2026-09-11-friction-signal-hint
原编号：D-003@v1
锚点：未记录
最近确认：2a46c07
理由：照抄 teamai 的克制约束并适配：① 任何类型计数全零 → 收尾零输出（顺利会话零打扰）；② 每次收尾最多输出一行；③ 提示输出后计数清零（「每会话最多提示一次」的等价实现——同一段摩擦只提示一次）；④ 措辞保持「若其中有值得沉淀的坑」条件式（防 agent 为消除提示而制造记录）；⑤ local.yaml 新键 friction_hint.enabled，默认 true，可一键关。

## D-core-engine-005@v1 跨变更语义护栏的强制级别：advisory 注入系，不做硬阻断
状态：implemented
变更：2026-09-11-cross-change-decision-guard
原编号：D-001@v1
锚点：未记录
文件：src/config-schema.js
最近确认：358af35
理由：**方案 A——三层 advisory**：①决策条目增机械可解析「文件：」字段（存量条目用锚点路径提取兼容，零迁移）②quick 进场按候选文件（--files+脏文件）反查知识库 implemented/rejected 决策 + git log 近 7 天他者变更交付归因，命中注入 advisory、零命中静默 ③quick --done 对「他者交付的测试文件断言行被改」输出 WARNING 级点名（具体断言+交付变更+决策指针），建议理由写进 quicklog --solution。全部非阻断，单开关 semantic_guard.enabled 默认开。

## D-setup-003@v1 选道判据从文件数改为"有无落盘设计决策"
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-001@v1
锚点：未记录
最近确认：e84bc89
理由：现行「≤3 文件且范围明确走 quick」中文件数是唯一可核验项、成了事实主判据；实证（sillyhub quicklog 交叉表）显示它量错维度——跨 2-3 模块×≤3 文件的改动文档同步率仅 24%，而单模块×4-6 文件反而 74%。改为语义判据：入口只回答"本次改动有没有需要落盘的设计决策"，有则走完整流程；AGENTS.md 判规模条款与 init 模板同步改写。

## D-core-engine-010@v1 门禁阈值支持 local.yaml quick-gate 段覆写，缺省=校准默认值
状态：implemented
变更：2026-09-14-quick-exit-tiered-gates
原编号：D-009@v1
锚点：未记录
最近确认：e84bc89
理由：用户 2026-09-14（execute Step2 期追加）：THRESHOLDS 四键（l1_span/l1_files/l2_span/l2_files_degraded）经 local.yaml quick-gate 段覆写，未配置时用代码内默认值（即 task-05 校准定稿值）。与 D-007 否决的「配置化 gate 引擎」边界不同——不引入规则表达式/检查项配置面，仅四个数值键；默认值仍集中 quick-gate-profile.js 单点，config-schema.js 按「local.yaml 键单一数据源」惯例登记四 optional 键。

## D-setup-001@v1 生成物供给走 local.yaml `worktree.supplyFiles`，不做 gitignore 自动探测
状态：implemented
变更：2026-09-15-worktree-dual-truth-gates
原编号：D-003@v1
锚点：src/config-schema.js
最近确认：42cef77
理由：local.yaml 新增 `worktree.supplyFiles`（string[]，精确路径 + glob `*`/`**`，默认空=零行为变化）。worktree create step 5.8（deps 供给）后新增供给步：glob 展开→主仓存在则复制（mkdir -p 父目录），缺失 console.warn；meta.supplyFiles 记录实供清单。gitignore 物天然不进 assess/apply 面（`ls-files --others --exclude-standard` 遵循 .gitignore）。自动探测 gitignore 生成物不做——无法判定哪些是构建必需，误供给噪声大。
故障面：glob 误配展开风暴 → 展开上限帽截断 + 单文件失败不阻断 create；供给物过期（主仓重新生成前）→ 构建期自然报错，与主仓缺生成物同症状
退役判据：项目自带构建输入 manifest 可机读时（自动探测复潮条件同）

## D-core-engine-017@v1 完成门「声明追赶重定价」——无摩擦可降、摩擦地板不退（「只升不降」契约修订）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-003@v1
锚点：未记录
最近确认：7438d34
理由：escalateCeremonyTierAtGate 在档位文件在场时先用当前 design/plan 重跑 computeInitialCeremonyTierDoc，再跑摩擦升档。**transitions 为空且 ledger 摩擦未超阈：开跑价整档换成重算结果，可升可降**，reasons 留「声明追赶重定价」；**已有摩擦迁移：地板不退**，重算只更新 blast/span 分量，最终档=max(重算档, 摩擦地板)。懒 agent 靠删关键词把真 S3 写成 S0 仍由收口双跑按实际 diff 硬拦（verify-postcheck 事实面 detectChangeRisk 无声明通道）。
故障面：重定价抖动（design 反复改声明 → 档位反复横跳）——每次迁移留 transitions 审计痕，评审可见；摩擦地板保证已付仪式价不白付。
退役判据：若声明通道前移到定价时刻强制存在（如 brainstorm 门要求 frontmatter 先行），追赶重定价需求自然消失。

## D-core-engine-016@v2 重定范围——四件事编队（supersedes D-001@v1 五刀编队）
状态：implemented
变更：2026-09-19-ceremony-pricing-five-cuts
原编号：D-001@v2
锚点：未记录
最近确认：7438d34
理由：范围收成四件事（用户裁定原文「范围收成四件事：路径声明的 blast、追赶重定价、span 标题、高报记账」）：①blast 轴项目化（D-008）②追赶重定价（D-003 保留）③span 标题（D-004 保留）④高报记账（D-005 保留）。刀 1/5 作废（D-002/D-006 superseded）；变更名保留不改（内容重定，目录 churn 无收益）。
故障面：范围仍跨三模块+scan 文档——rebuild 保留手工字段（D-008）与九消费点切换是两大执行风险，分别以回归测试与逐点处置表对冲。
退役判据：若路径声明面实证维护成本过高（声明漂移没人管），重审是否引入 scan 自动推导建议（仍需人工确认落 map）。

## D-core-engine-022@v1 方案 A——map 顶层 span_risk 段（token 扁平列表）+ 空缺省 + 双消费面同刀 + 硬退役
状态：implemented
变更：2026-09-19-span-risk-pattern-migration
原编号：D-003@v1
锚点：未记录
最近确认：c796534
理由：选 A（用户简报显式委托方案期定夺——原话「形态 brainstorm 定」「缺省行为、本仓自举表、两消费面切换、向后兼容（无声明项目）都在方案期落决策」；本条 agent 按委托选定，可 --reopen 否决）。理由：①与 blast 管道同构（D-008 先例：map 主声明进 git 可评审、modules rebuild --force 未知顶层段通用回插已覆盖 span_risk、装载容错立场「坏段跳过不拦截」现成）；②B 被等价问题显式否决过——local.yaml gitignore 每机一份当共享价目表（D-008 evidence 原文「local.yaml 当共享价目表」被否）；③C 与 blast「未配置禁止回退」（D-008）正面冲突且让全宇宙表活在缺省路径，违反知识库 conventions「判级/定价/门禁输入必须项目声明，禁全宇宙词表」口径真相源条目。覆盖决策：符合 D-001（价目表公式零改动）、不违 D-002（不触碰 blast 段）。
故障面：①无声明项目静默失去六域网（auth/billing 路径不再触发 span S2 / quick L2）——以 known-issues/文档登记 + 本仓自举表示范对冲，blast 迁移同款取舍；②token 写错（拼错/过宽）静默失配——token 为纯字面量可评审，装载数量进 reasons 审计。
退役判据：若 span 轴改结构化输入或 pattern 声明并入 blast 段 schema 升版，本段形态随之退役。

## D-setup-004@v1 2026-11-08-flow-askuser-confirm——轻量变更目前没有完整流程的 wait 机制（`run <stage> --wait --json`），断点①②③只提示「把结果给用户看」，Agent 于是用纯文
状态：implemented
变更：2026-11-08-flow-askuser-confirm
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-08-flow-askuser-confirm/design.md
文件：assets/command-cards/flow.md, src/flow.js, test/flow-checkpoints.test.mjs, test/flow-order-canon.test.mjs
最近确认：a556e11727995f1b448dbe20ffeb2a6b4cb7bbea
理由：轻量变更目前没有完整流程的 wait 机制（`run <stage> --wait --json`），断点①②③只提示「把结果给用户看」，Agent 于是用纯文字提问等回复。本变更只在教导面（CLI 输出文案 + skill + 命令卡）补强约束：凡向用户征询确认/选择，必须用 AskUserQuestion 工具呈现选项，禁止纯文字问答。 改动面四处：`src/flow.js` 主 start 横幅（断点①、【你要做的】、三断点纪律、恢复简报）与 adopt 路径断点①；`assets/command-cards/flow.md` 的断点①说明；`.claude/skills/sillyspec-flow/SKILL.md` 断点①段落；两测试文件补文案断言。不改流程状态机、不新增 CLI 参数、不新增 JSON 契约。

## D-setup-005@v1 2026-11-29-init-ignore-cred-bak——在 `src/init.js` 的 `buildSillyspecIgnoreRules` 规则数组里追加一项 `'*.local.yaml.bak'`（src
状态：implemented
变更：2026-11-29-init-ignore-cred-bak
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-29-init-ignore-cred-bak/design.md
文件：src/init.js, test/init-doctor-doc-tracking.test.mjs
最近确认：bb54fca8b86f3c92ff11364d03096daac898c2e6
理由：在 `src/init.js` 的 `buildSillyspecIgnoreRules` 规则数组里追加一项 `'*.local.yaml.bak'`（src/init.js:314）。该函数是 `sillyspec init` 给用户项目写 `.gitignore` 的唯一规则源（src/init.js:461），追加后用户项目初始化即获得与 sillyspec 本仓一致的凭据备份忽略面。本仓的 `.gitignore`/`.npmignore` 已由 8de7b436 覆盖，本变更只补用户项目侧这一半，不动 sync.js（泄漏面在落点不在产生点）。

## D-setup-006@v1 2026-11-29-verify-retire-template-cards——2026-11-26-verify-stage-retire 把 verify 从阶段机注销，其 task-10 覆盖了 AGENTS.md / CLAUDE.
状态：implemented
变更：2026-11-29-verify-retire-template-cards
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-29-verify-retire-template-cards/design.md
文件：SKILL.md, assets/command-cards/flow.md, assets/command-cards/run-verify.md, src/command-cards.js, templates/agents-instruction.md, test/command-cards.test.mjs, test/final-four-fixes.test.mjs, test/verify-retire-template-cards.test.mjs
最近确认：4230ec778f67095665aa48b4e98b1e60dfc910e9
理由：2026-11-26-verify-stage-retire 把 verify 从阶段机注销，其 task-10 覆盖了 AGENTS.md / CLAUDE.md / .claude/CLAUDE.md 与部分 skills 的五阶段→四阶段，但 init 模板 `templates/agents-instruction.md`、仓根 `SKILL.md`、`assets/command-cards/` 三处面向 Agent 的入口面漏扫：init 生成到各用户工作区的 AGENTS.md 仍教 Agent 走 `run verify`（平台仓坑 2026-11-29-agents-template-stale-verify-stage 实证），`COMMAND_CARD_NAMES` 仍注册 `run-verify` 并经 init 注入指向不存在命令的卡。本变更只做文案与名单收敛，不引入新机制：模板选道表完整流程行与仓内 AGENTS.md 既有退役文案逐字对齐；SKILL.md 三条流程链与 description 去 verify 节点；flow 命令卡「五阶段」改「四阶段」；删除 run-verify 卡并同步名单。与并行变更 2026-11-29-verify-retire-residual-sweep（负责 src/stages prompt 文案、docs/prompt 镜像、.claude/skills 五个 SKILL.md）按文件划分边界，本变更不触碰其范围。新增一份守护测试把模板/卡/名单与阶段机口径锁死——verify 退役漏扫模板正是因为此前没有锚。

## D-setup-007@v1 2026-11-30-setup-mcp-config-guard——新增 `readMcpConfigStrict(dir, configPath)`：返回 `{ status: 'missing' | 'ok' | 'inva
状态：implemented
变更：2026-11-30-setup-mcp-config-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-setup-mcp-config-guard/design.md
文件：src/setup.js, test/setup-mcp-config-guard.test.mjs
最近确认：48d32de94bc0cc2b1ffa27d9af8094c69196040e
理由：新增 `readMcpConfigStrict(dir, configPath)`：返回 `{ status: 'missing' | 'ok' | 'invalid', config?, error? }`；读取后剥离 UTF-8 BOM，空/纯空白文件视为 `ok + null`（按空配置处理）。安装路径（`cmdSetup` 的 MCP 写入循环）遇到 `invalid` 时：`spinner.fail` + 打印「未做任何修改」、解析错误与待合并条目清单 + 失败计数，最终 `process.exitCode = 1`，**不写文件**。原 `readMcpConfig` 改为对 strict 版的宽容包装（`--list` 只读面，invalid/missing 均视为未安装）。 `writeMcpConfig` 增加 `{ backup = false }`：写入前若目标存在则 `copyFileSync` 出 `<path>.bak`（失败仅 warn），写入改 `writeAtomicSync`（fs-atomic）。

## D-setup-008@v1 merge driver 随本包发布即生效，独立记录新写入受 flag 门控等 P4
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-003@v1
锚点：src/flow-parity.js:161
最近确认：384b36bb
理由：我的判断（收尾一轮用户未答，按推荐项落盘，用户可否决）：merge driver 不受 P4 门控，随本包发布即生效（`.gitattributes` 进仓 + setup/init 写本地 `git config merge.<name>.driver` + doctor 检查注册状态）；只有「独立记录新写入」受 feature flag 门控等 P4。依据：总纲 MASTER §4 把开启对象限定为「C2/C3 新写入」；merge driver 只改本地 `git merge` 行为、不经平台同步、无跨端契约面，对存量聚合文件是纯改善。
故障面：driver 未在某台机器注册时该机 merge 仍走默认文本合并出冲突——以 doctor 检查 + setup 幂等写入 + .gitattributes 进仓兜底
退役判据：独立记录写入全面启用、共享聚合文件退化为纯派生视图后，merge driver 可退役

## D-core-engine-114@v1 哈希发号受 mint_scheme 开关控制且缺省 numeric，双形态读侧常开
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-008@v1
锚点：src/config-schema.js:100
最近确认：384b36bb
理由：我的判断（Step 5 设计确认轮用户已过目并选「确认」）：哈希发号受 local.yaml 新键 knowledge.mint_scheme（numeric | hash）控制，缺省 numeric 即现状行为；双形态读侧（正则接受哈希尾）不受开关控制、随 T5 发布常开。依据：总纲规定 C2/C3 新写入由 P4 试点后开启；平台仓 7 处受阻正则归 P3 尚未落地，P3 前发哈希号会使新条目在平台检索隐身；读侧常开使别机合并来的哈希号条目本机可读并为 P4 预置。
故障面：用户误以为升级后即不再撞号——numeric 缺省下撞号仍可能，只是由 merge driver 把静默丢失变为显式冲突标记；以 doctor 提示「mint_scheme=numeric，哈希发号未启用（待 P4）」缓解
退役判据：P4 试点通过后缺省翻为 hash，开关可退役

## D-core-engine-125@v1 执行期裁决——sillyspec-knowledge 单 driver 两 kind 经 %P 路径分派；setup 非交互形态也安装 driver
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-020@v1
锚点：src/merge-driver-install.js:1
最近确认：384b36bb
理由：执行期裁决（非破坏性、不改 design 方案 B 边界）：①配置三条 driver——sillyspec-knowledge（kind=knowledge）、sillyspec-index（kind=index）、sillyspec-changelog（kind=changelog）；CLI `sillyspec merge-driver knowledge %O %A %B %P` 在 index.js 入口按 %P 路径分派（含 /fr/ → fr，含 /decisions/ → decision；路径不可用回退读 %A 首段节头 `## FR-` / `## D-`）；不改 merge-driver.js 核心逻辑（task-05 约束）。②installMergeDriver 幂等：.gitattributes 已存在规则行跳过不改既有行、git config 值相同不重写（重复运行 `.gitattributes` 与 `.git/config` 字节零 diff）；非 git 仓返回 skipped=not_git_repo fail-soft。③cmdSetup 在 --list 之外、TTY 判定之前调用 installMergeDriver（非交互 --json 输出含 mergeDriver 状态）；doInstall 在 skills 复制前调用（noSkills/platformMode 也执行，错误不阻断 init）。
故障面：%P 路径分派依赖 git 传路径（含 fr/ 或 decisions/ 目录名）；若未来 knowledge 文件名脱离该目录结构，回退读 %A 首段节头仍可判定（FR-/D-）；非交互 setup 输出 JSON 新增 mergeDriver 字段（向后兼容追加）
退役判据：若 gitattributes 改为分别为 decision 与 fr 配独立 driver 名（需 design 修订），本分派裁决随之退役

## D-setup-009@v1 Wave 4~6 独立复核返修——mint_scheme 补 local.yaml.example；merge_driver_registered 对未启用知识库面仓跳过；file-lifecycle 正文落地
状态：implemented
变更：2026-12-14-sillyspec-c1-c3-knowledge
原编号：D-023@v1
锚点：src/doctor-diagnostics.js:2638
最近确认：384b36bb
理由：①renderExample 的 # knowledge: 段补 # mint_scheme: numeric 示例行（含 knowledge 首段 + mint_scheme 末段 token），config-schema 套件回绿；②detectMergeDriverRegistered 对「未启用知识库面」的仓（无 .sillyspec/knowledge、无 merge=sillyspec-* 规则、无 merge.sillyspec-*.driver 配置三者皆无）跳过不告警（pass:true, skipped:true），有知识库面或已有任一配置/规则才做三查并给 setup 指引——保护全新/临时仓 doctor exit 0 契约；merge-driver-install 测试医生用例补建 .sillyspec/knowledge 并加 fresh git 仓 skip 断言；③file-lifecycle.md 正文补「知识库多机协作文件与子命令」节（.gitattributes / merge driver 退出码 / doctor 三查 / mint_scheme / 三新子命令）。
故障面：已有 .sillyspec/knowledge 但从未运行 setup 的仓仍报 WARNING（预期——正是需 setup 指引的目标仓）；全员未装且无 knowledge 的仓 doctor 保持退出 0（原契约）
退役判据：若 doctor 退出码契约改为 warning 也退 1（全仓级变更），本跳过口径重审

## D-cli-entry-083@v1 统一验证计划——三源共用执行器与证据模型，显式不被 skip 覆盖
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-003@v1
锚点：NEW:src/verify-plan.js
最近确认：8ca89649
理由：用户裁决：三源——动态测试推断（既有）+ `local.yaml` 开放式命名 `checks` + 零配置临时验证项（`flow done --verify "<cmd>"`）——共用执行器与证据模型，CLI 统一解析/合并去重/绑定/执行/核验并产结构化收据；显式验证不得被 skip 策略覆盖；强制验证（命令不可解析/不可执行）不得静默降级为 skipped，直接阻断；micro / v3 / 完整变更均可复用；禁止内置语言、框架及具体项目映射。
故障面：三源重复执行同一命令——按规范化命令串去重；临时项命令注入风险——执行走 shell 字符串并记录原文，责任在显式声明者
退役判据：无

## D-setup-010@v1 消费仓指引刷新由用户/平台会话执行，本会话仅用副本 dry-run
状态：implemented
变更：2026-12-24-agent-instructions-refresh
原编号：D-001@v1
锚点：.sillyspec/changes/2026-12-24-agent-instructions-refresh/design.md
最近确认：e1d4c577a351a885a89d3505bed8ba466f7b8866
理由：留给用户/平台会话在消费仓执行 sillyspec init --refresh-instructions --no-skills；本变更只用消费仓文件副本在临时目录做 dry-run 验证，不写消费仓。自然语言重放验收在刷新后由用户另起会话执行。

## D-setup-011@v1 退役受管产物默认只报告，显式 --prune-retired 才备份后删除
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-006@v1
锚点：src/instruction-assets.js:detectRetired（NEW）
最近确认：b7f1336e
理由：用户确认（2026-12-24 收尾一轮）：默认刷新零删除，只在输出与 doctor 维度列出退役清单；加 `--prune-retired` 时先整目录/文件备份到同目录 `.bak-v<ts>-<pid>` 再删除。
故障面：用户忘记二次 prune → 退役产物长期留仓（输出清单持续提醒，可接受）

## D-setup-012@v1 消费仓刷新后不提交，只回传 diff 面
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-007@v1
锚点：.sillyspec/changes/2026-12-24-instruction-capability-sync/design.md:Phase 6
最近确认：b7f1336e
理由：用户确认（2026-12-24 收尾一轮 Q2）：只刷新不提交；回传 `git status` / diff 摘要，由用户决定何时按该仓规范提交。

## D-setup-013@v1 采用方案 A——受管资产清单驱动刷新引擎
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-008@v1
锚点：src/instruction-assets.js:listInstructionAssets（NEW）
最近确认：b7f1336e
理由：用户选定方案 A（2026-12-24 brainstorm Step 4）：新叶模块 `src/instruction-assets.js` 枚举包内全部受管资产（readdirSync `templates/`、`.claude/skills/sillyspec-*`、`assets/command-cards/`，不硬编码项目/语言）→ 统一清单；writer 策略表四种（instruction 节级合并 / pointer 迁移 / skill 目录尾锚行三态 / card 锚行三态）；`init` 复制、`--refresh-instructions`、freshness、doctor 四处消费同一清单。理由：C10「未来升级持续生效」是用户重点，加 skill/卡零代码进清单；本仓 `src/command-registry.js` 注册表模式是先例；B 的 sha 三态泛化被 skill-writer 吸收为实现细节。

## D-setup-014@v2 skills 锚行聚合 sha 覆盖目录全部 .md、复制时剥源锚、force 沿用 --force-cards
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-001@v2
锚点：src/instruction-assets.js:skillTreeSha（NEW）
最近确认：b7f1336e
理由：修订为：① 聚合 sha——剥离源 SKILL.md 既有尾锚后，对目录内全部 `.md`（含 references/，相对路径排序、CRLF 归一）计算 sha256，锚行 `<!-- sillyspec-skill: v<ver> sha256=<聚合> files=<n> -->` 仍只落 SKILL.md 尾；② 复制前剥源锚再计算，源是否带锚均可；③ force 沿用既有 `--force-cards`（`src/index.js:390-392`），语义扩展为同时作用手改 skill，不新增 `--force-skills`；④ **有锚即算聚合 sha，锚版本号只作提示、不作保护判定**（增量复审新增 P1 修正：若「锚版本≠当前直接覆盖不算 sha」，跨版本手改会被静默覆盖，与 G3 冲突保护相抵）——sha==锚记录 → 完好，按与新资产是否相同决定 no-op / 更新；sha≠锚记录 → 手改，无论版本是否变化跳过警告。「只比版本」的浅档仅限只读钩子。
supersedes：D-001@v1
故障面：聚合 sha 要读目录内全部文件——深档开销随文件数线性增长，浅档只比版本短路
退役判据：同 D-001@v1

## D-setup-015@v2 指针态判定收紧为独占行 @AGENTS.md；同名节内手改丢失显性化为接受风险
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-003@v2
锚点：src/instruction-assets.js:syncPointer（NEW）
最近确认：b7f1336e
理由：修订为：① 指针态判定用多行模式 `^\s*@AGENTS\.md\s*$`（独占行）；② 同名节以新模板为准、节内手改丢失——显式接受（R-09）：不做逐行 diff 合并（无旧版模板基线可对照，合并不确定性强于替换），备份兜底 + 摘要逐个列出被替换节名提示核对备份。迁移路径（备份 → 指针头 + `@AGENTS.md` + 仓特定节）不变。
supersedes：D-003@v1
故障面：独占行判定对「`@AGENTS.md` 后带行内注释」的指针文件不识别（现有 `fullPointer` 生成形态为独占行，不受影响）
退役判据：同 D-003@v1

## D-setup-016@v1 source==target 守卫 + .bak-v 统一排除规则
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-011@v1
锚点：src/instruction-assets.js:BAK_EXCLUDE_RE（NEW）
最近确认：b7f1336e
理由：① skill writer 先判 `resolve(sourceDir) === resolve(targetDir)` → no-op（action kept，detail source==target），不备份不写锚——现状 `copyDirSync` 同路径读写字节不变仅动 mtime，新行为更干净；② 新增 `BAK_EXCLUDE_RE = /\.bak-v/`，清单枚举、目标目录三态扫描、退役检测三处统一跳过；prune 备份名沿用 `.bak-v` 形态，下轮即被排除，链一轮收敛。
故障面：用户自建目录名恰含 `.bak-v` 会被静默跳过（命名空间内概率极低，接受）
退役判据：备份改为集中目录（如 .sillyspec/.runtime/backups/）后前缀冲突自然消失，排除规则可删

## D-cli-entry-099@v1 全局钩子——挂点在 dir 锚定后、outFileRedirect 激活时静默、谓词含 unanchored、浅/深两档
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-012@v1
锚点：src/index.js:main（钩子挂点）
最近确认：b7f1336e
理由：① 挂点后移至 `dir` 完成 `resolveEffectiveDir` + worktree 锚定之后、命令分发之前；② `outFileRedirect` 非空时整体静默并跳过检查；③ `outdated` 谓词 = 任一入口 `outdated ∪ unanchored ∪ legacy-full`（`modified` 归 doctor 不提示）；④ 两档深度：浅档只比锚版本（每 skill 读 1 文件）供钩子，深档版本相同时算聚合 sha 供 refresh / doctor。
故障面：`--out-file` 模式下指引过期完全无提示（接受：该模式归平台机器消费，人读路径仍提示）
退役判据：平台 spawn 侧自动刷新指引后钩子可降级为 doctor 维度

## D-setup-017@v1 fixture 的 zcode 退役件以非点目录 zcode/ 存放，测试 setup 复制为 .zcode/
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-013@v1
锚点：test/fixtures/instruction-legacy-consumer/zcode/skills/sillyspec-verify/SKILL.md
最近确认：b7f1336e
理由：我的判断：fixture 内以非点目录 `test/fixtures/instruction-legacy-consumer/zcode/` 存放两件（`skills/sillyspec-verify/SKILL.md`、`commands/sillyspec/run-verify.md`），测试 setup 把 `zcode/` 复制到临时目录并重命名为 `.zcode/`；不改 `.gitignore`（加 `!test/fixtures/**/.zcode/` 否定规则影响全局 ignore 面，且 .gitignore 不在任一 task allowed_paths）。`.claude/` 与 `.codex/` 未被忽略，fixture 保持真实落点名。
故障面：fixture 结构与真实落点名不一致（zcode vs .zcode）——测试 setup 一行重命名消除，fixture README 级注释说明
退役判据：本仓 .gitignore 对 test/fixtures 下点目录放开否定规则后可改回真实落点名

## D-setup-018@v1 init.js skillToolDirs 源级钉随单源迁移重锚到 INSTRUCTION_TARGETS（契约搬迁重锚，非改测试通过）
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-014@v1
锚点：test/init-zcode-skills.test.mjs:38
最近确认：b7f1336e
理由：我的判断：不违反——被改的是非测试逻辑的设计决策（单源迁移，D-008@v1 已审查通过），钉的意图「zcode → .zcode/skills 落点不丢（坑 init-skills-sync-no-zcode）」不变，只是锚点位置随契约搬迁：重锚为 import INSTRUCTION_TARGETS 断言 zcode 映射在场 + 反向钉「init.js 不再硬编码落点表」（防双写回潮）。copyDirSync 钉（同文件 ④ 前半）按计划零变化。

## D-setup-019@v1 skill 覆盖更新前清理目标中不在源的受管 .md（残留边界）
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-015@v1
锚点：src/instruction-assets.js:pruneStaleManagedFiles
最近确认：b7f1336e
理由：我的判断：收口修复——所有覆盖写入路径（written / backup-and-replaced / updated / force）在 copyDir 后调 pruneStaleManagedFiles(sourceDir, targetDir)：删除目标目录中相对路径不在源清单的受管 .md，非 .md 用户文件零触碰，失败留痕不抛；writeAnchoredSkill 改为锚 sha 与 files 均取目标目录实算（锚永远记录目标实际状态，自洽）。
故障面：用户在受管 skill 目录内自建的 .md 文件（路径不在源清单）会被当残留删除——受管命名空间内接受（与 D-002 同口径）
退役判据：skill 目录改为整体原子交换（rename 新目录替换）后显式清理不再需要

## D-setup-020@v1 2026-12-24-micro-agent-experience——本变更只动 AI 与 micro 的交互面，不动 micro 治理语义（归属判定/越界升档/验证执行/冻结归档全零变化）。
状态：implemented
变更：2026-12-24-micro-agent-experience
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-micro-agent-experience/design.md
文件：assets/command-cards/flow.md, src/flow.js, templates/agents-instruction.md, test/flow-done-terminal.test.mjs, test/flow-help-flag.test.mjs, test/flow-micro-protocol.test.mjs
最近确认：5b82028fa15007d203530c28c52d490c46571c39
理由：本变更只动 AI 与 micro 的交互面，不动 micro 治理语义（归属判定/越界升档/验证执行/冻结归档全零变化）。两条线： ① **参数与提示可见性修复**（FR-02/03/04/08）：`FLOW_SUBCOMMAND_USAGE`（src/flow.js:5697）补齐实际消费面——start/done 行列全 `--verify`/`--check`/`--scope`；`flow done` 接 `--check` 进统一验证计划（原被 KNOWN_FLOW_FLAGS 放行后静默丢弃，6145 只传 verifyCmds）；恢复简报分支（1433-1527）把 `--verify`/`--check` 写入 `micro_anchor.checks` 并回显（原静默丢弃——AI 跑 `flow start --verify` 必然空转）；「验证不充分/显式验证项不可解析」阻断提示（2819/2906/2807）改为带变更名的完整可执行命令（对齐 dirty-gap 提示 2846 的「现成命令复制即用」既有形态）；验证计划不可执行判定（2818）不再先行 exit——与 dirty 预检同轮收集后一并渲染。test/flow-help-flag 消费面提取器补 `getAllFlags` 盲区（`--verify`/`--check` 正由它消费，正则只扫 getFlag/hasFlag 导致断言绿而漂移漏网）。 ② **micro 专属收口通道**（FR-01/05/06/07）：flow start 输出数组（1844-1944）按 mode micro 分岔——抽 `renderMicroStartLines` 纯函数，只渲染 micro 专属指引（身份行/tasks.md 路径/干活三步/`flow done --verify` 与 `--scope` 用法/「正式验证只由 flow done 执行一次，开发期自测不必预跑同款命令」），普通轻量仪式（spec 断点①/design 五节红线/接口契约格式/三断点纪律/task tick 纪律/评审定档）整块不渲染；知识摘要与能力事实行保留（防重复检索）。`flow done --scope` 补充交付范围：写入 `micro_anchor.scope` + `scope_supplement` 审计（原值/新值/by/at/channel=done-flag）+ 同步重锚 `spec_baseline`，不清空 `spec_approved`（用户裁决 2026-12-24：scope 是交付面声明非需求承诺，tasks.md 需求面未动；越界升档仍按「实际交付 vs 补充后 scope」判定，保护面不丢）；dirty 阻断且存在归属可信候选（当前仓提交信息带变更名的文件面）时以 `--scope` 现成命令为第一出路，`--accept-dirty-gap` 降为「确认无关才用」（原「快速通道默认选①」文案正是 64 文件被误签收的直接诱因）；归档断点行（5271）按条件渲染——micro 且已授权（approval.channel 为 user-instruction 或 autopilot）时不渲染 AskUserQuestion 问询指令，蒸馏面指引补现成 git 命令。 验证重复（实测报告 P1-1）不做证据复用机制：AI 手工跑的输出不可信、不得入证据链；正解是输出指引明确「正式验证只由 `flow done --verify` 执行一次」+ 阻断轮零实测已由预检前移（D-cli-entry-109）保证。

## D-setup-021@v2 黑盒使用原则落点（修订：命令卡只改 status.md，不新增卡）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-007@v2
锚点：templates/agents-instruction.md:1
最近确认：17dae4cb
理由：以 design 为准：不新增命令卡，`assets/command-cards/status.md` 扩 next 行、阻断尾块说明与黑盒原则句（Grill B 开放发现 a）。其余落点（agents-instruction 模板 / run/prompt.js 铁律 / 三个 SKILL.md）不变。
supersedes：D-007@v1

## D-setup-022@v1 2026-12-25-routing-auth-flag-guard——实测会话（pzdj，2026-12-25 04:11 UTC）中 agent 同时传 `--route-basis` 与 `--authorized "帮我编写
状态：implemented
变更：2026-12-25-routing-auth-flag-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-routing-auth-flag-guard/design.md
文件：.claude/skills/sillyspec-flow/SKILL.md, AGENTS.md, CLAUDE.md, assets/command-cards/flow.md, docs/sillyspec/agent-profile-intelligent-routing.md, src/flow.js, src/instruction-freshness.js, templates/agents-instruction.md, test/intelligent-routing.test.mjs
最近确认：26a480eab5182c0ea04d30915c1dd52f430150f2
理由：实测会话（pzdj，2026-12-25 04:11 UTC）中 agent 同时传 `--route-basis` 与 `--authorized "帮我编写一个 readme.md"`，flow-state 记成 `decided_by: user` / `authorization: user-instruction` 并零点击 `spec_approved=true`，违反 D-003（禁止把自动选道伪装成用户原话授权）与 D-008（auto 选 micro 不写 user-instruction、仍须 flow approve 单击确认）。根因是平台档案「三、micro 极简变更」段立项示例仍写 `--authorized "<用户原话摘要>"`，与「一、定级与选道」新规则冲突。 修法两处： ① CLI 加固（src/flow.js `cmdFlowStart`）：`--authorized` 与 `--route-basis`（或 `--route-by auto`）互斥——同时携带 exit 2 拒绝并给出双路径提示；`--authorized` 引文不含 micro 授权信号（`hasMicroSignal`：极简变更 / 走 micro / 不用写三件文档）时输出告警（不阻断，避免误伤合法表述）；`src/instruction-freshness.js` 导出 `hasMicroSignal` 供复用。 ② 文案修正：`docs/sillyspec/agent-profile-intelligent-routing.md` 增加「三、micro 极简变更」立项段替换文案（区分用户显式授权 `--authorized` 与自动选道 `--route-basis` + flow approve 两条路径，注明互斥）；仓内规则载体（AGENTS/CLAUDE/模板/skill/命令卡）补「--authorized 与 --route-basis 互斥」一句。生产库档案第三节按该文案更新并新建会话验证（ops 动作，不在本仓交付面）。

## D-setup-023@v1 dogfood 源指引锚与内容未变命令卡的版本锚在本仓手工同步到 v4.0.2（不动 CLI）
状态：implemented
变更：2026-12-25-instruction-refresh-v402
原编号：D-001@v1
锚点：.claude/.zcode
文件：.claude/commands/sillyspec/flow.md, .claude/commands/sillyspec/push.md, .claude/commands/sillyspec/run-archive.md, .claude/commands/sillyspec/run-brainstorm.md, .claude/commands/sillyspec/run-execute.md, .claude/commands/sillyspec/run-plan.md, .claude/commands/sillyspec/status.md, .claude/skills/sillyspec-archive/SKILL.md, .claude/skills/sillyspec-auto/SKILL.md, .claude/skills/sillyspec-brainstorm/SKILL.md, .claude/skills/sillyspec-commit/SKILL.md, .claude/skills/sillyspec-config/SKILL.md, .claude/skills/sillyspec-continue/SKILL.md, .claude/skills/sillyspec-diagnose/SKILL.md, .claude/skills/sillyspec-doctor/SKILL.md, .claude/skills/sillyspec-execute/SKILL.md, .claude/skills/sillyspec-explore/SKILL.md, .claude/skills/sillyspec-export/SKILL.md, .claude/skills/sillyspec-flow/SKILL.md, .claude/skills/sillyspec-init/SKILL.md
最近确认：dd8ea0dea05b9e1eb297256afe3f823fcf8d235f
理由：dogfood 仓 .claude/skills 源=目标被 source==target 守卫整体 kept，锚版本停在 v4.0.1；命令卡 writer 对「正文 sha 一致同资产」走 no-op（钉死语义：内容 sha 才是判据）不刷版本号，而 freshness 浅档按版本强判——本变更手工把源 skills 尾锚与 .claude/.zcode 命令卡尾锚的 v4.0.1 文本改为 v4.0.2（正文与 sha 不变），提示清零；CLI 侧「卡片纯版本变 no-op vs freshness 版本强判」的不一致记为后续变更候选

## D-setup-024@v1 2026-12-25-card-anchor-version-refresh——2026-12-25 指引刷新到 v4.0.2 时发现：`injectCommandCards`（src/command-cards.js）分支 2a 在「目标
状态：implemented
变更：2026-12-25-card-anchor-version-refresh
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-card-anchor-version-refresh/design.md
文件：docs/sillyspec/file-lifecycle.md, src/command-cards.js, test/command-cards.test.mjs
最近确认：07c4e7177ea02062b82a0a6d0bc7dcee2e71819a
理由：2026-12-25 指引刷新到 v4.0.2 时发现：`injectCommandCards`（src/command-cards.js）分支 2a 在「目标卡正文 sha 与锚行一致、且与包资产完全同内容」时一律 no-op（skipped），即便锚行版本 `v4.0.1` ≠ 当前 CLI `4.0.2` 也跳过；而 `instruction-freshness` 浅档对命令卡按 `m[1] === currentVersion` 强判 outdated → CLI 升级后 `init --refresh-instructions` 无法把命令卡锚版本刷到当前版本，落后提示永不消除（本仓 4.0.2 刷新实测 12 张卡旧版正是此因，消费仓升级同样会遇到）。 修法：`src/command-cards.js` 分支 2a 增加版本判定——`bodyNow === body && m[1] === version` → skipped（no-op，mtime 不动保持）；`bodyNow === body && m[1] !== version` → `writeAtomicSync(file, out)` 仅回写锚行版本（正文逐字节不变，sha 不变）并 `updated.push(name)`。同步更新 src/command-cards.js 头注释、docs/sillyspec/file-lifecycle.md 命令卡条目与 test/command-cards.test.mjs case 5（原「纯版本变内容同 → no-op」改为 updated 且正文不变、锚版本更新）。

## D-setup-025@v1 2026-12-28-unify-change-naming——本变更统一 SillySpec 所有变更类型（micro / 普通轻量 / 完整流程 / MASTER）的语义化命名规则：变更名默认由 AI 根据实际需求生成
状态：implemented
变更：2026-12-28-unify-change-naming
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-28-unify-change-naming/design.md
文件：.claude/CLAUDE.md, .claude/commands/sillyspec/flow.md, .claude/skills/sillyspec-flow/SKILL.md, AGENTS.md, CLAUDE.md, assets/command-cards/flow.md, docs/sillyspec/agent-profile-intelligent-routing.md, src/flow.js, templates/agents-instruction.md, test/flow-help-flag.test.mjs, test/flow-micro-protocol.test.mjs, test/instruction-content.test.mjs, test/intelligent-routing.test.mjs
最近确认：e2819942e8c6f98a84ea959b26575b10dac4c7b0
理由：本变更统一 SillySpec 所有变更类型（micro / 普通轻量 / 完整流程 / MASTER）的语义化命名规则：变更名默认由 AI 根据实际需求生成 `<YYYY-MM-DD>-英文语义短语`（kebab-case，如 `2026-12-25-add-project-readme`），流程类型由独立元数据表达、不占变更名。实现为纯文案与引导面收口 + CLI 报错文案收敛（不改 `--auto-name` 解析与生成行为，不改变审批/验证/升档门禁）： ① CLI（`src/flow.js`）：`flow start --micro` 缺 `--change` 且未带 `--auto-name` 时，报错改为引导 AI 生成语义化名称并用 `--change` 传入（不再提 `--auto-name`）；`flowStartDetailLines` 增补统一命名规则说明（帮助详注）；usage 行保留 `--auto-name` 以过旗标消费面双向断言，但不再作为推荐路径。 ② 引导载体同步：`templates/agents-instruction.md`、`AGENTS.md`、`CLAUDE.md`、`.claude/CLAUDE.md`、`.claude/skills/sillyspec-flow/SKILL.md`、`assets/command-cards/flow.md`（并刷新其镜像 `.claude/commands/sillyspec/flow.md` 与 SKILL 尾锚）删除 micro 行末 `--auto-name 自动命名 <YYYY-MM-DD>-micro-<8位hex>` 的推荐表述，改为统一命名规则句；微示例显式用 `<YYYY-MM-DD>-英文语义短语`（如 `2026-12-25-add-project-readme`），注明 `--auto-name` 仅兼容保留、不再推荐。 ③ 平台档案建议文案（`docs/sillyspec/agent-profile-intelligent-routing.md`）：「一、定级与选道」补统一命名规则；「三、micro 极简变更」立项两条示例（用户显式授权 / 智能选道自动选择）改为 `--change <YYYY-MM-DD-英文语义短语，如 2026-12-25-add-project-readme>` 并移除 `--auto-name`；按既有决策 D-004@v1 不跨仓、不写生产库，平台侧按文档替换步骤执行。 ④ 测试：更新 `test/flow-micro-protocol.test.mjs` 缺 `--change` 报错断言（改断言语义化命名引导且不含 `--auto-name`，保留 `--auto-name` 兼容可用断言）；`test/instruction-content.test.mjs` 增补统一命名规则与去推荐断言；`test/intelligent-routing.test.mjs` 同步档案建议文档断言（语义化示例在场、无 `--auto-name`）。

## D-setup-3fdks2a2@v1 2026-12-29-default-mint-scheme-hash——把 `readMintScheme`（src/decision-distill.js）的缺省返回值从 `numeric` 翻成 `hash`：无 local.y
状态：implemented
变更：2026-12-29-default-mint-scheme-hash
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-29-default-mint-scheme-hash/design.md
文件：docs/sillyspec/file-lifecycle.md, src/config-schema.js, src/config-validate.js, src/decision-distill.js, src/fr-index.js, test/decision-distill-cross-change.test.mjs, test/decision-file-field.test.mjs, test/decision-global-id-epoch.test.mjs, test/decisions-lifecycle.test.mjs, test/fr-index-l2.test.mjs, test/fr-index.test.mjs, test/fr-skeleton-gate.test.mjs, test/fr-unmapped-repair.test.mjs, test/knowledge-mint-scheme.test.mjs
最近确认：291aee487c9933fa3b33330548a9f6b146bc4fe9
理由：把 `readMintScheme`（src/decision-distill.js）的缺省返回值从 `numeric` 翻成 `hash`：无 local.yaml、无 knowledge 段、无 mint_scheme 键、值非法四种情况一律按 `hash` 处理；显式 `knowledge.mint_scheme: numeric` 时仍走原 numeric 发号分支（逐字节同现状）。发号分派入口不变——`readMintScheme` 是唯一开关点（decision-distill 的 mintFor 与 fr-index 的 nextIdForDomain 均消费它）。同步三处文案/校验面：`src/config-schema.js` 的 desc/example 与示例注释改述「hash 缺省、numeric 显式回退」；`src/config-validate.js` 删除 `knowledge.mint_scheme: hash` 的「平台 P3 未落地」warn（hash 已是缺省，不应每次 validate 告警）；`docs/sillyspec/file-lifecycle.md` 的 mint_scheme 节同步口径。测试面：改写 `test/knowledge-mint-scheme.test.mjs` 的缺省断言（缺省 hash 正例 / 显式 numeric 回归 / config-validate 零 warn），并把既有依赖 numeric 缺省断言的测试夹具显式写入 `mint_scheme: numeric` 以保留原断言语义。 前置依据：平台侧 P3 双读 `2026-12-21-p3-knowledge-uid-dual-read` 已归档（七处正则切双形态数字尾 ∪ 哈希尾）；线上部署状态作为遗留待平台侧确认（本仓无法验证）。

## D-setup-4rk25l3l@v1 2026-12-30-rewrite-agents-instruction-template——以用户提供的简洁指引稿作为 `templates/agents-instruction.md` 正文（保留 `# Agent 指引` 标题），同步本仓 `AGE
状态：implemented
变更：2026-12-30-rewrite-agents-instruction-template
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-rewrite-agents-instruction-template/design.md
文件：AGENTS.md, templates/agents-instruction.md, test/ask-resume.test.mjs, test/brainstorm-prompt-discipline.test.mjs, test/check-syntax.mjs, test/cli-result.test.mjs, test/flow-guidance.test.mjs, test/flow-order-canon.test.mjs, test/init-v3-agents-instruction.test.mjs, test/input-teach-copyable.test.mjs, test/instruction-assets-refresh.test.mjs, test/instruction-content.test.mjs, test/intelligent-routing.test.mjs, test/knowledge-scope-cmd.test.mjs, test/knowledge-search-positional.test.mjs, test/output-slim.test.mjs, test/quick-metrics-gate.test.mjs, test/quick-retired.test.mjs, test/tdd-scope-guidance.test.mjs, test/test-runner-failed-face.test.mjs
最近确认：2b2d66782ab1cb5df60a1d5330eb29b30684dd55
理由：以用户提供的简洁指引稿作为 `templates/agents-instruction.md` 正文（保留 `# Agent 指引` 标题），同步本仓 `AGENTS.md` 正文为同一份内容（保留头部版本注释）：概览式要点列表，去掉旧逻辑/兼容描述、冗长解释与防御式措辞，只保留最新行为与关键纪律。受模板文案断言影响的测试同步调整：模板已不再承载的原详述锚句改指向仍详载的载体（CLAUDE.md / 命令卡 / SKILL / docs），模板仍保留的能力仍作校验（智能选道、`--route-basis`、命名、黑盒原则等）。另补录并发变更遗留的死导出白名单与 module-map paths 解阻 lint 门。

## D-setup-3g6hhucm@v1 2026-12-30-init-and-spec-experience-p1-3——基于实证调查（会话导出 525225a2 + 仓库源码/测试盘点），按「最少交互、最少调用、CLI 能确定的事实由程序处理、自动化不伪造授权/决策」原则分六块落
状态：implemented
变更：2026-12-30-init-and-spec-experience-p1-3
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-30-init-and-spec-experience-p1-3/design.md
文件：.claude/skills/sillyspec-flow/SKILL.md, AGENTS.md, assets/command-cards/flow.md, docs/prompt/_extracted.json, docs/prompt/brainstorm.md, docs/sillyspec/agent-profile-intelligent-routing.md, docs/sillyspec/file-lifecycle.md, eval/replay/lib/flow-replay.mjs, eval/replay/run.mjs, package.json, src/db.js, src/flow-draft.js, src/flow-start-preflight.js, src/hooks/worktree-guard.js, src/index.js, src/init.js, src/local-detect.js, src/quicklog.js, src/risk-triage.js, src/run/command.js
最近确认：80fbb392f09d0a623a0d7ede36c8defd1d7bb34b
理由：基于实证调查（会话导出 525225a2 + 仓库源码/测试盘点），按「最少交互、最少调用、CLI 能确定的事实由程序处理、自动化不伪造授权/决策」原则分六块落地；只动立项与规格文档编辑面，不碰收口状态机、审批语义（D-017@v1 由在途变更 2026-12-29-minimum-sufficient-routing 承载）、风险门禁与实测/评审强度。 1. **init 生成最小可用 local.yaml**（FR-01）：把 `local detect` CLI 里的 local.yaml 文本模板抽到 `src/local-detect.js` 的 `renderLocalYamlSkeleton(detected)` 单源；`src/init.js` 在 `local.yaml.example` 落盘后用同一函数、同一纯 fs 探测 `detectLocalYaml(projectDir)` 生成 `.sillyspec/local.yaml`（仅限目标路径缺失时；已存在不读不写；探测异常 fail-soft 写仅注释的最小文件）。不写 platform/mcp 占位凭据（`renderExample` 的占位凭据不得复制）；不写 `test_strategy: skip` 等关闭项；不碰 `--refresh-instructions` 早退路径。`src/index.js` 的 `local detect` 改调同一函数保持输出一致。 2. **标题 10-30 由硬门降为建议**（FR-02）：`src/quicklog.js` 新增 `normalizeChangeTitle`（折叠换行/控制符/连续空白），`resolveStartTitle` 改为永不因长度拒启——`--title` 显式值归一化后 >30 字按既有提炼口径产出展示标题（保留 `originalTitle` 供告警），`--input` 首行提炼沿用 `deriveShortChangeTitleEx`，空标题回退变更名，均返回 `warn` 标记；删除硬门拒绝文案函数与三处 `exit 2`（fresh/adopt/resume），改为统一的 ⚠️ 建议行；`--input` 原文/成功标准/授权字段一概不改写。 3. **flow start 前置检查一次报全 + 失败零副作用**（FR-03）：新增 `src/flow-start-preflight.js` 纯收集函数 `collectFlowStartBlockers`，把现散落的阻断按下表分组一次性收集：参数/配置类（`--route-by` 非法、`--authorized` 互斥、`--doc-protocol` 非法、`flow.mode=legacy`）→ 路径分支（resume / adopt / 预建空目录 / 存量无状态）→ 全新路径类（缺 local.yaml、需求清晰度、预段同意门、归档同名）。全部阻断在 `pm.initChange`、`clearHindsightMark`、watcher、写盘之前判断并一次打印（逐条保留现行文案与 exit 2，单条件输出与现状逐字一致）；`--no-prestage` 的标记消费延后到全部阻断清零之后；缺失 local.yaml 的报错补 `sillyspec local detect` 出路。adopt/resume 的 `--title` 校验随标题放宽不再 exit 2。 4. **v3 design 结构与校验单源 + `--fix` 结构补齐**（FR-04）：在 `src/flow-draft.js` 集中 `## 做法概述` / `## 风险自判` / `## 文件变更清单` 等受管标题常量（起草、校验、受管标题集合共用）；`src/risk-triage.js` 导出 `dimensionKeyOfLabel` 供别名匹配。`verifyThinDocsV3` 容错：维度节按别名（`边界与并发` 等）等价识别、风险自判表重复且完全同值的行视为一行、`不适用:` 半角豁免、已有实质作答的维度节不再强制问题原文逐字在场（问句是引导非契约）；`spec_baseline` 完整性校验与 `supplemented` 语义零变化。新增纯函数 `repairDesignStructure`：仅在「v3 且有 ledger 且未批准/无 spec_baseline」时把缺失结构补齐——缺受管章节补标题与问题行/表头、风险表缺维度行补空行、生效相关维度缺节追加 `## <heading>` + 逐字问题原文模板、重复同值行去重；**只插入不删改已有正文、不填相关性/依据/任何答案**。`verify-drafts` 新增 `--fix` 开关（默认仍只读零写盘）：先补齐（写盘经 `writeAtomicSync`）再按原判定复检输出；已批准/有基线时拒绝写盘并明示原因。 5. **micro 路由文案一致性**（FR-05）：`--micro` 缺 `--route-basis` 仍为弱提示不阻断（沿 D-002@v1/D-007@v1，不新增阻断或审批）；仅把告警文案改为不承诺 CLI 无法执行的重入补记；模板/skill/命令卡/档案文档中「必须/须 `--route-basis`」统一为「协议要求：自动选道带 `--route-basis` 记录依据；CLI 缺失弱提示不阻断」；`routing` 块字段与首写者胜语义、互斥 exit 2、授权三值枚举一律不变。 6. **可复用隔离回放 + 指引瘦身**（FR-06/07）：新增 `eval/replay/lib/flow-replay.mjs` 与 `eval/replay/run.mjs`（`.npmignore` 已排除 eval/，非生产命令）：沙箱 HOME/TEMP/gitconfig、关闭 watcher/图谱预热/知识上报/平台 env、一次准备模板仓、按场景复制运行 `flow start`，输出结构化 `{ exit, status, tier, mode, review_force, turbo, routing, warnings, blockers, outputChars }`；`package.json` 加 `replay:flow-start` 脚本。同步 AGENTS 模板 / `sillyspec-flow` skill / 命令卡 / CLI 帮助与横幅：v3 横幅改按 v3 口径描述（做法概述 + 风险自判表 + 相关维度节 + 文件变更清单，`verify-drafts --fix` 自动补结构），清除「四节/五节」「硬区间」「须 --route-basis」「≤50 字」等矛盾文案；`docs/sillyspec/file-lifecycle.md` 登记 init 产出 local.yaml 与回放工具。 **保留不动（不得放松）**：spec_baseline 逐块哈希冻结与重批可达性、批准通道 attest、低确定性入口行裁决、风险信号与升档、FR 强绑定/契约对账、测试与 lint 实测门、评审定档与派发、`--turbo` 与风险豁免需用户明示、`--authorized` 仅用户原话且与 `--route-basis` 互斥。**并行边界**：在途分支 2026-12-29-minimum-sufficient-routing（未合 main）与 P0-2 设计同样触及 `src/flow.js`、`src/flow-draft.js`、模板/skill/命令卡——本变更只做上述最小接线，合入时按文件串行对账；不触碰收口子步、评审派发、验收机制与 D-017 免审批语义。

## D-cli-entry-2o125aqk@v1 方案选择——阶梯文案统一 + 全流程选道留痕 + 前门弱提示·事后强信号·单源分发（方案 B）
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-001@v1
锚点：src/flow.js:1337
最近确认：4af98da0
理由：用户选方案 B：三层齐修——①文案阶梯重排（micro 前置、去「默认快道」标签、补流程足够性判断维度与禁止单独理由清单）；②routing 全流程留痕（复用 flow-state.routing 推广到 thin/full/adopt，--route-basis 全流程可选参数，非 micro 自动选道 stderr 一行弱提示不阻断，decided_by: user 收紧须有用户原话，升档 reasons 落盘，adopt 支持 --micro 收编）；③防绕过走前门弱提示 + 事后强信号（route-hindsight 增加 thin-but-micro-shaped 确定性信号，下一变更同意门点名）——与 D-unmapped-190@v1「前门弱盘问＋事后强信号」同构；④选道规则单源在工具仓，平台纪律段/档案/心跳投影/前端展示同步单源口径。
复潮条件：无（用户选定）

## D-skills-docs-4pbhm9gz@v1 平台纪律段瘦身不删除——选道细则改阶梯一句话指向单源
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-004@v1
锚点：templates/agents-instruction.md:22
最近确认：4af98da0
理由：我的判断：纪律段保留（平台强制力是治理需要，删除超出本变更授权），选道行改为与单源一致的阶梯表述一句话（未指定流程按最小充分阶梯：满足 micro 条件优先 micro→不够再轻量→再完整流程→独立交付治理需求才 MASTER；细则见 AGENTS.md/skill），不再在纪律段内展开各档细节——消除两套独立选道逻辑。

## D-cli-entry-4s7slxed@v1 黑盒验收与发布分离——隔离候选版本验证，正式发布不作首次验证前置
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-008@v1
锚点：未记录
最近确认：4af98da0
理由：用户裁决两点：①恢复 9+8 全场景覆盖，未执行的场景必须标记未完成，不允许部分通过（原「至少 5/8」门槛作废）。②隔离候选版本验证与正式发布/生产运营动作分开安排：工具仓构建候选版本（npm pack 本地 tgz 或仓内直跑路径），消费仓隔离副本以候选版本安装验证——MUST NOT 依赖正式 npm publish；正式发布、消费仓正式升级、生产档案 UPDATE 等生产运营动作排在黑盒验证通过之后，作为独立交付步骤（Wave 5）。
复潮条件：无

## D-cli-entry-1mbs8f4k@v1 候选版本与发布产物一致性——文档先行、摘要锁定、同产物发布
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-010@v1
锚点：CHANGELOG.md:7
最近确认：4af98da0
理由：用户裁决四点：①目标版本号（package.json 4.0.3→4.0.4）、package-lock.json、CHANGELOG.md（4.0.4 条目）、quick-retired R5 版本断言（test/quick-retired.test.mjs 等对模板/AGENTS.md 的版本锚断言）在候选构建前同步——版本与文档同步任务（task-10 扩展）MUST 先于候选打包（task-09）；②候选 tgz 记录 sha256 摘要进验收报告；③正式发布（task-11）MUST 使用与验收同一份 tgz（摘要核对一致才 publish），MUST NOT 重新打包；④验收后内容发生变化则重新构建并复验受影响面（回到 task-09）。
