# 决策知识 — skills-docs

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-worktree-018@v1 assess 契约增量字段 + apply --json 新错误码（三态 decision 不变）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-003@v1
锚点：src/worktree-apply.js:assessApplyRisk
最近确认：81c1ea7c
理由：我的判断（用户 2026-12-19 接受）：`assessApplyRisk` 返回值新增只读字段 `deliveryTarget{ lane, targetBranch, repo, tip, round, roundState, readyForApply, alreadyIntegrated, defects[] }` 与 `scale{ files, additions, deletions, test{files,additions,deletions}, generated{…}, other{…}, unclassified{…}, sources[] }`；`decision` 三态 `SAFE|WARNING|BLOCKED` 不变（受管子包轮次未签发 → BLOCKED，reasons 明确「禁止 apply 与 cleanup，先完成 execute 由父包签发轮次」）。`apply --json` 失败回执新增 error 码 `managed_child_requires_target_branch` / `managed_relation_defect`，沿用既有 `ok:false + error + errors[]` 结构（r4 D-021 契约增量兼容）。
故障面：无（纯增量）。
退役判据：沿用 D-001@v1。

## D-skills-docs-001@v1 sillyspec-execute SKILL.md 按 references/ 拆分而非校准阈值
状态：implemented
变更：2026-12-24-baseline-red-debt
原编号：D-001@v1
锚点：.sillyspec/changes/2026-12-24-baseline-red-debt/design.md
最近确认：3c578a24b39ff15610b75ba7af1d0c8d9897bf9b
理由：拆分：Task Review Gate + Stage Review Gate → references/review-gates.md；跨仓 task → references/cross-repo-tasks.md；worktree 子命令 → references/worktree-commands.md；SKILL.md 对应步留「到步现读」一行指引。init copyDirSync 递归复制 .md，references/ 随技能到消费仓。阈值不校准。

## D-skills-docs-002@v1 2026-12-24-baseline-red-debt——2026-12-24 Micro 可用性专项（A/D/B/C）四轮收口反复做基线 worktree 归属判别（本会话 7 次），累积 6 项既有基线红无人认领，
状态：implemented
变更：2026-12-24-baseline-red-debt
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-baseline-red-debt/design.md
文件：.claude/skills/sillyspec-execute/SKILL.md, .claude/skills/sillyspec-execute/references/cross-repo-tasks.md, .claude/skills/sillyspec-execute/references/review-gates.md, .claude/skills/sillyspec-execute/references/worktree-commands.md, src/flow.js, test/closeout-noise-fix.test.mjs, test/flow-draft.test.mjs, test/flow-parity.test.mjs, test/flow-route.test.mjs, test/init-zcode-skills.test.mjs, test/spec-dir.test.mjs
最近确认：3c578a24b39ff15610b75ba7af1d0c8d9897bf9b
理由：2026-12-24 Micro 可用性专项（A/D/B/C）四轮收口反复做基线 worktree 归属判别（本会话 7 次），累积 6 项既有基线红无人认领，每轮收口都要重新证明"非本变更引入"。本变更一次清债，只修测试夹具、过期用例、help 文本与 SKILL 体积，不改产品判定逻辑。 **基线复跑结论（修改前已做）**：closeout-noise-fix 5 e2e 与 flow-parity ④ 在基线 worktree@09c12285 复跑同红（1 过 5 败 / 4 过 1 败）；flow-route ②③④ 与 spec-dir 在基线@8ca89649 同红；flow-draft ⑥/⑥b 在基线@e1d4c577 同红；flow-help-flag「用法内容」在基线@8ca89649 同红；doctor-injection-budget 本仓护栏——`.claude/skills/sillyspec-execute/SKILL.md` 是 tracked 文件（`git ls-files` 命中、工作区零改动），HEAD 版本即 21,133 字节 > 20,000 字节线，基线必然同红（体积事实即证据）。 **根因 A（夹具提交格式）**：哨兵证据配对规则要求提交标题带 `(<变更名> task-NN)` **同一括号段**，四个测试文件的夹具用两段或无变更名：`work (${cn}) (task-01)`（closeout-noise-fix:64）、`feat: core 变更（task-01）（task-02）` 全角两段（flow-parity:174）、`work (task-01)` 无变更名（flow-route:102/134）、`work (task-01) (task-02)` 无变更名（flow-draft:346/383）→ 自动勾选"归属不明不代勾"→ 任务未全勾 0/N → flow done 中断。修法：五处改为同段配对（`work (${change} task-01)`、`work (${change} task-01/task-02)`）。夹具修好后流程会走到此前被拦的后半段，若暴露后续过期断言逐个处理并在本节留痕（不改与根因无关的断言语义）。随后移除 `.sillyspec/local.yaml` known_failures 中 2026-12-24-dirty-gap-anchors-file 归因的 5 条豁免（复核条件即"夹具修复后移除"），移除后 closeout-noise-fix 必须全绿。 **根因 B-1（spec-dir 过期用例）**：`stages = ['scan','brainstorm','plan','verify']` 遍历跑 `run <stage>` 验证 spec-dir 注入，`verify` 已退役直接报错。execute 因 worktree 在非 git 环境失败已跳过、archive 无变更不可渲染，改为 `['scan','brainstorm','plan']`（最小改动，三阶段已覆盖"run 子命令在 spec-dir 下渲染 specDir 路径"的测试意图）。 **根因 B-2（help 文本漂移）**：`flowHelpLines` 用法表与 `cmdFlow` 实际消费旗标双向不等——差集实测：代码消费但未列 8 个 `--accept-risk-gap --approach --authorized --auto-name --doc-protocol --micro --risk --scope`（micro 系列与 doc-protocol / accept-risk-gap）；help 列出但 `consumedFlags()` 未计入 `--help`（由 `isFlowHelpInvocation` 消费，不走 getFlag/hasFlag）。修法：`FLOW_SUBCOMMAND_USAGE.start` 补 `[--micro [--auto-name] [--authorized "<原话摘要>"] [--scope <a,b>] [--approach "<…>"] [--risk "<…>"]] [--doc-protocol v2|v3]`、`done` 补 `[--accept-risk-gap "<理由>"]`（精确只补这 8 个——多列会反向破坏双向相等；`--verify`/`--upgrade-thick` 走 getAllFlags 不在消费集合，不列）；测试辅助函数 `consumedFlags()` 显式计入 `--help`（辅助提取修正，非断言语义变化）。 **根因 B-3（SKILL.md 超线）**：`.claude/skills/sillyspec-execute/SKILL.md` 21,133 字节 > 20,000 字节压缩截断线（Claude Code 系 harness 压缩后技能超线部分对 agent 不可见）。该目录是发布源（`init.js:544 skillsSource = .claude/skills`，`.npmignore` 明确保留；`copyDirSync` 递归且只复制 `.md`，references/ 子目录可达消费仓）。修法二选一（spec 断点裁决）： - (a) **references/ 拆分（推荐）**：把「Task Review Gate + Stage Review Gate」（约 6KB）、「跨仓 task」全段（约 4KB）、「worktree 子命令」（约 3KB）拆到 `references/review-gates.md` / `references/cross-repo-tasks.md` / `references/worktree-commands.md`，SKILL.md 对应位置留"到步现读 references/<文件>"一行指引；SKILL.md 降到约 8KB，超线内容重新对 agent 可见。 - (b) 阈值校准：`INJECTION_BUDGET_BYTES` 20KB → 22KB——最小改动，但截断线是 harness 硬约束，校准等于关闭护栏。 验收口径：不替他会话提交蒸馏面；不推送（用户裁决）。

## D-skills-docs-003@v1 2026-12-24-closeout-single-ask——收口阶段原有两次连续 AskUserQuestion：断点② 执行断点（测试结果 + 确认收口/继续修/有问题）随后验收门（首次 flow done 预检拦截后
状态：implemented
变更：2026-12-24-closeout-single-ask
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-24-closeout-single-ask/design.md
文件：.claude/skills/sillyspec-flow/SKILL.md, assets/command-cards/flow.md, src/flow.js, test/flow-checkpoints.test.mjs, test/flow-done-acceptance-gate.test.mjs, test/flow-guidance.test.mjs
最近确认：b7f1336e9745f654b0037f708963049c80e393c1
理由：收口阶段原有两次连续 AskUserQuestion：断点② 执行断点（测试结果 + 确认收口/继续修/有问题）随后验收门（首次 flow done 预检拦截后呈验收清单三选一 self/agent/skip）。按用户裁决（2026-12-24 AskUserQuestion「合并为一次」），验收门适用时把两者合并为同一次 AskUserQuestion：写完代码跑完测试后先 `flow status --change <名>` 预呈现验收清单（只读预呈现面既有），一次问清「测试结果 + 验收清单 + 选项（照单自验 self / 让 agent 冒烟 agent / 跳过验收 skip / 继续修）」，选定后首轮直接 `flow done --acceptance <态>`（agent 模式附 --evidence），不再另起第二次问询。 改动只落在 agent 引导文案与测试断言面：src/flow.js 的 flow start 横幅（断点② 与验收门预告）、flow done 验收门预检阻断文案、acceptance 权威子步文案、双阻断处置序列、flow status 未记录提示；assets/command-cards/flow.md 与 .claude/skills/sillyspec-flow/SKILL.md 同步同一口径。验收门判定逻辑（acceptanceRequired）、`--acceptance` 三态语义、flow-state 字段与既有 D-001@v1 / D-010@v1 决策均不变——合并只是问询合并，不是门禁放宽。

## D-skills-docs-004@v1 aadbefd7 恢复被 daemon 回滚的包源 execute/push 属修复回滚态，非越界新改动
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-016@v1
锚点：.claude/skills/sillyspec-execute/references/review-gates.md
最近确认：b7f1336e
理由：我的判断：保留提交——理由成立（baseline overlay 固化了主仓工作区被外部 spawn 覆盖的 D 态；本变更刷新引擎以包源发往消费仓，发回滚版会致 SKILL 指引断链）；核验 `git diff <主仓 HEAD> -- .claude/skills/sillyspec-execute .claude/skills/sillyspec-push` 为空——内容与主仓 HEAD 树一致，合回 main 净 diff 零，属「修复回滚态」而非引入新改动；init-zcode-skills ④ 在 worktree 内 4/4 实跑绿。为对账干净，5 路径补录 design 清单与 task-06 allowed_paths（指引内容面——包源 skills 完整性）。

## D-setup-021@v2 黑盒使用原则落点（修订：命令卡只改 status.md，不新增卡）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-007@v2
锚点：templates/agents-instruction.md:1
最近确认：17dae4cb
理由：以 design 为准：不新增命令卡，`assets/command-cards/status.md` 扩 next 行、阻断尾块说明与黑盒原则句（Grill B 开放发现 a）。其余落点（agents-instruction 模板 / run/prompt.js 铁律 / 三个 SKILL.md）不变。
supersedes：D-007@v1

## D-skills-docs-005@v1 2026-12-25-instruction-refresh-v402——4.0.2 发版后（package.json 4.0.2），CLI 的新鲜度发现点提示：本仓 AGENTS.md v4.0.1、skills 92 个旧版、命令
状态：implemented
变更：2026-12-25-instruction-refresh-v402
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-instruction-refresh-v402/design.md
文件：.claude/commands/sillyspec/flow.md, .claude/commands/sillyspec/push.md, .claude/commands/sillyspec/run-archive.md, .claude/commands/sillyspec/run-brainstorm.md, .claude/commands/sillyspec/run-execute.md, .claude/commands/sillyspec/run-plan.md, .claude/commands/sillyspec/status.md, .claude/skills/sillyspec-archive/SKILL.md, .claude/skills/sillyspec-auto/SKILL.md, .claude/skills/sillyspec-brainstorm/SKILL.md, .claude/skills/sillyspec-commit/SKILL.md, .claude/skills/sillyspec-config/SKILL.md, .claude/skills/sillyspec-continue/SKILL.md, .claude/skills/sillyspec-diagnose/SKILL.md, .claude/skills/sillyspec-doctor/SKILL.md, .claude/skills/sillyspec-execute/SKILL.md, .claude/skills/sillyspec-explore/SKILL.md, .claude/skills/sillyspec-export/SKILL.md, .claude/skills/sillyspec-flow/SKILL.md, .claude/skills/sillyspec-init/SKILL.md
最近确认：dd8ea0dea05b9e1eb297256afe3f823fcf8d235f
理由：4.0.2 发版后（package.json 4.0.2），CLI 的新鲜度发现点提示：本仓 AGENTS.md v4.0.1、skills 92 个旧版、命令卡 13 个旧版，并给出刷新命令。本变更按提示执行 `sillyspec init --refresh-instructions`：AGENTS.md 走向量节级合并（模板同名节取新版、仓特定节保留、刷新前同目录备份 `AGENTS.md.bak-v4.0.1-<stamp>-<pid>`），CLAUDE.md 指针头版本照常刷新，skills 与命令卡走三态 writer 更新尾锚/卡锚到 4.0.2；所有落点由 CLI 的 `listInstructionAssets` 单源枚举。 同时核对本地残留归属：`.codex/`、`.opencode/`（其他 Agent runtime 的受管指引副本，本仓入库面为 `.claude/skills`）、`.scratch/`（会话导出分析，含敏感信息）、`AGENTS.md.bak-*` / `CLAUDE.md.bak-*`（刷新备份）——均为本地生成物/本地材料，不入库，写入 `.gitignore` 使 `git status` 回到干净态。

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

## D-cli-entry-4hpa2fm2@v1 全流程选道可解释性——协议层必带理由 + CLI 非阻断 + 决策台账结构化
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-007@v1
锚点：templates/agents-instruction.md:22
最近确认：4af98da0
理由：用户裁决三点落地：①协议层要求 Agent 自动选择更重流程（thin/full/master）时必须提供一句真实理由（走既有 --route-basis 参数，不新增独立文档或模型调用）；CLI 保持兼容非阻断（缺失仅弱提示，exit 0）。②完整流程与 MASTER 的结构化载体：decisions.md frontmatter 加 routing 块 {decided_by, selected, basis, authorization, recorded_at}（既有文件既有机制，不新增台账）——完整流程在 brainstorm Step 8 落值（selected: full）、MASTER 在 MASTER.md frontmatter 同构落值（selected: master，master_schema: v1 既有头的扩展键）；五问明细仍由 decisions.md 方案选择条目 + proposal.md 淘汰方案（更轻为何不满足）+ design.md scale 回答。③平台读取展示：backend parser 对变更目录 decisions.md/MASTER.md frontmatter 的 routing 块做结构化读取（既有扫目录能力扩展一个 frontmatter 解析），详情卡与 thin 同卡展示。
