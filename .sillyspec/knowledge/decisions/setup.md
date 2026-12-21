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
