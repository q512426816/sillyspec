---
schema_version: 1
doc_type: module-card
module_id: stages
author: qinyi
created_at: 2026-06-04T16:55:00+08:00
updated_at: 2026-12-30T23:24:00+08:00
---

# stages

## 职责

阶段定义库——scan/brainstorm/plan/execute/verify/quick 等各阶段的入口契约、产物文件名与门禁清单，供阶段引擎（run/）按状态机消费。

> R7 注记（2026-09-22）：2026-09-22-r7-protocol-surgery：plan.js 拆分粒度纪律注入（D-006/FR-11——实现+单测同卡默认；禁纯接线/纯 module-map/纯全绿仪式卡；同 Wave 文件不相交语义澄清）

## 定位

定义 SillySpec 所有工作流阶段的步骤和 prompt，是 CLI 状态引擎的核心配置层。

## 契约摘要

| 接口 | 说明 | 调用方 |
|------|------|--------|
| `definition.steps` | 阶段步骤定义数组 | run.js（getStageSteps） |
| `definition.name` | 阶段名 | stages/index.js（registry） |
| `buildExecuteSteps(planFile)` | 动态生成 execute 步骤 | run.js |
| `buildPlanSteps(changeDir)` | 动态生成 plan 步骤 | run.js |

**preflightValidators 声明**（2026-09-18-preflight-slimming 批2）：产出型步骤可选键（数组，值 ∈ prompt.js PREFLIGHT_VALIDATORS 已收录键 design-file-list/four-piece-rules）——brainstorm 写设计文档/生成规范两步已声明，plan 生成计划步声明 four-piece-rules，execute 任务步键位就位留 v2（allowed-paths-scan 收录归期 D-006@v1）；另有「中间验证定向优先」引导行（execute 任务步+taskcard-rules）。

**Wave 拓扑守卫**（ql-20260920-011-c0d4 修复二，对撞三轮 execute 108 分钟串行收口）：`assessWaveStructure`（plan-postcheck.js，纯函数）按**可合并相邻波对**判定显式 Wave 排布质量——相邻 (W_i, W_{i+1}) 间无 depends_on 依赖边且两波 allowed_paths 并集无交集 = 合并不破坏任何约束的纯手工串行化；≥2 可合并对 → planPostcheck ERROR 硬拦（伪并行串行链：三轮形态 13 任务 6 波全串行被旧「方向合法静默放行」洞口放过）；显式波数=拓扑最小且 ≥5 → advisory 深链提示核 depends_on 过声明（真串行合法放行，阻断归阻断提示归提示）。刻意不用「波数≥5 且平均<2.5」启发式（误伤真依赖链）；同波共享文件分离合法不算可合并（与 validateWaveProposal 同口径，卡片缺失按空面）；topoSortWaves 本身是 Kahn 最早可行层分配不保守，只加拦截不动排序。

**frontmatter YAML 硬校验（2026-09-20-taskcard-yaml-hardgate）**：validatePlanFeasibility 步骤 0b（紧随重复键检测）对 task 卡 frontmatter 整体 jsYaml 解析，失败即 ERROR 带 文件:行:列（js-yaml mark.line+2 换算文件 1 基行；双报豁免——message 含 duplicated mapping key 且 dupKeys 非空时让位重复键检测的键名+行号精确文案，嵌套重复键仍由 0b 兜底）。解析单一源 src/taskcard-frontmatter.js（stages/verify 双侧消费，除 js-yaml 零依赖防环）；parseTaskContracts 坏 YAML 返回 yamlError 显式降级键——契约对账不再以空对象冒充「无契约字段」空真过门。

**R5 效率第 1 批三行为（2026-09-21-r5-efficiency-batch1）**：①**plan 并批默认**——plan「生成计划/TaskCard」步 prompt 注入 batch 三条件话术（文件正交/无契约链/≤3），plan-postcheck 纯增量 advisory 提醒正交未并批（N≥4 阈值消相邻 advisory nag 环；blockquote 批注行防 parseWavesFromPlan 静默丢任务），advisory 只走 warning 通道 fail-open 不阻断；②**execute 材料包**——buildWavePrompt 注入任务材料包引用行（assembleExecuteTaskMaterials 预装配，稳定段先行、只摘不译，冲突以源文件为准），无映射零注入；③**派发契约**——轮数纪律三行（同文件改动合并单次 Edit/TodoWrite 只在阶段边界/测试合并单次 Bash）+ 返回契约（子代理返回 ≤25 行结构化摘要：verdict/触碰文件数/测试一行/偏差说明）+ 审查回收瘦身行（回收输出=verdict+blockers+review.json 路径，git diff 对账仍是真相源）无条件常驻注入，编号单调（全局硬约束恒 9→材料包顺延 10→契约再顺延，缺位前移）。文本钉 test/dispatch-contract.test.mjs 四组合编号覆盖。

**R5 效率第 2 批两行为（2026-09-21-r5-efficiency-batch2）**：①**M3 PLAN 粒度派发默认化（D-003@v1）**——plan-postcheck.js 导出 `recommendWaveGroups` 纯函数（三条件贪心：allowed_paths/target_files 两两正交 / 组内无 provides-expects_from 契约链（含 depends_on，双向）/ 组 ≤3；**内建批数护栏预算 n−min(3,n)**——推荐不得自触判定② wave_inflight_below_floor，n≤3 恒全单例、files=null 恒单例宁缺勿假；`collectCardBatchFacts` 转导出供 execute.js 复用=单一实现无二源）；execute.js buildWavePrompt 派发段注入「推荐分组」行+偏离须披露+按组一次回收话术（facts 逐卡 memoMap 跨 Wave 共享）；checkBatchAdvisory 判定①文案 append-only 附推荐分组清单；SillyHub 一 Wave 一 mission 互斥零注入、无 ≥2 组零注入（输出与改前逐字节一致，B2 钉）。②**M4 execution_mode 通道（D-004@v1）**——plan.js light/full 模板 frontmatter `execution_mode: main | dispatch` 注释键+「执行模式声明」判据话术（输入已含决策 × 任务边界清晰才 main，缺省不写=dispatch）；execute.js 读 plan.md frontmatter 严格小写 main 判定（YAML 行内注释容忍；缺省/非法/大小写漂移回退 dispatch，memo('plan') 共享槽），main 时执行方式段换主代理直写指引（逐任务：读卡→worktree 内实现→verify→wt-commit→锚点/review write→下一任务+防线全保留声明）、单仓工作目录段换直写变体（注意尾段 worktreeNoticeSingle 与派发变体逐字共享防漂移）、派发段/SillyHub 互斥行/M3 分组段/并发帽段全抑制、任务要点换 main 五条；跨仓+main 保留 per-task workdir 表（本批不扩面）；缺省 dispatch 输出与改前逐字节一致（黄金快照 6 形态 diff 实证 + test/execution-mode-render.test.mjs 钉）。

## 关键逻辑

每个阶段由 `export const definition = { name, title, description, steps: [...] }` 导出。steps 数组中每个 step 包含 name、prompt、outputHint、optional 字段。CLI 通过 `ProgressManager` 写入 SQLite，并以兼容旧 progress JSON 的对象跟踪每个 step 的执行状态。

**核心阶段**（按流程顺序）：brainstorm → plan → execute → verify → archive
**辅助阶段**：scan、quick、explore、status、doctor

**brainstorm-auto.js** — auto/full 模式使用的 brainstorm 步骤定义（artifact-first 直接写文件对话只出摘要、按 AC-001~AC-011 checklist 自动决策、产出 next-action.json 驱动下游推进、步骤从 ~13 步精简为 4 步）；与 brainstorm.js 同为 name: 'brainstorm' 阶段，由 run 层按模式选择定义。

**knowledge.js** — agent-safe knowledge 管理命令（search / inspect / validate / refresh / 新知识提案 / classify / stats 七个子命令）：全部输出 JSON、不打开编辑器、不直接覆盖人工区、失败带明确错误码；`sillyspec knowledge` 顶层命令的实现，配套 skill sillyspec-knowledge。classify（归类 uncategorized 条目到目标知识文件，src/knowledge-classify.js）与 stats（命中矩阵聚合与死重对照，src/knowledge-stats.js）经 tryImportSubcommandImpl 动态 import 注册——实现文件缺席时输出 not_implemented 友好错误，不断链既有子命令。

**knowledge 闭环 prompt 注入段**（2026-09-14-knowledge-loop-close）：quick step1 / execute「确认执行范围」step / execute buildWavePrompt 的 prompt 含 CLI 预注入的「📚 命中知识」段（matchKnowledge 机械匹配 top-3 文件限额 + 单文件截断，注入本体在 run 层 prompt.js，归 runtime 卡）——stage prompt 只说明该段来源，agent 勿自行重跑匹配；quick step3 收尾 prompt 留归类提议与 `knowledge classify` 指引（渲染本体在 run 层 complete-handlers，同归 runtime 卡）。归类/命中审计与 stats 聚合同消费 `.runtime/knowledge-hits.jsonl` 事件流（底座 src/knowledge-hits.js 归 core-engine 卡）。

**execute prompt 路径约定**（2026-07-11 占位符化，坑 2）：execute stage prompt 中 review.json / endpoints.json 路径用 `{SPEC_ROOT}/.runtime/` 占位符（非裸 `.sillyspec/.runtime/` 硬编码）。`{SPEC_ROOT}` 由 run 层平台路径重写消费（W6 后在 `src/run/prompt.js`）——仓库内模式→`.sillyspec`，平台模式（specDir 指向外部目录）→specDir。修复平台模式下 review.json 落盘路径错位（如 `src/stages/execute.js:908/937`）。。模块文档主仓写入铁律（坑 module-docs-worktree-copy-leak，2026-09-10 驾驭小结第四批①，task-13 子代理实证写 worktree 副本归档被迫 checkout 补救）：Wave prompt「模块文档欠账」段与派发 prompt「注意」段原地重申——模块卡/sidecar/module-impact/knowledge 一律写主仓 {SPEC_ROOT} 绝对路径、绝不写 worktree checkout 副本（随 cleanup 蒸发），子代理 prompt 须透传主仓绝对路径（execute-prompt-mainrepo-docs.test.mjs 扫描锁定）

**plan 完成校验**（2026-08-05，`plan-postcheck.js`）：`validateTaskCommands` 扫每个 TaskCard 的 `verify`/`implementation` 字段里 `npm/pnpm/yarn run <script>` 命令，按 `cd <subdir> &&` 前缀或 local.yaml `modules` 块定位子包 package.json 查脚本是否存在（monorepo 感知），不存在 → error 硬阻断 plan 完成（共享 helper `validateScriptCommands` 在 `src/stages/cmd-existence.js`，scan-postcheck 复用时维持 warning）。`validatePlanFeasibility` 另加 acceptance best-effort 字段 grep——从 acceptance 文本提 snake_case/camelCase 标识符 grep `allowed_paths` 源文件，未命中 → warning（不阻断，给 LLM 审查提线索）；`plan.js` `stepReviewPlan` 审查清单加「acceptance 对照实际 schema/类型源核验存在性与形态」条。

**verify detectChangeRisk 早期 warning**（坑2，2026-08-06，`stage-contract.js:405`）：`detectChangeRisk` 判定高危（design/plan 含 session/lease/daemon 等关键词）且 design.md frontmatter 未显式声明 `risk_level`（!explicit）时，在 verify evidence gate 前发 warning——引导在 design.md frontmatter 加 `risk_level:` 显式覆盖关键词判级（防「不改动 daemon」类否定语境被误判高危）。加了 frontmatter 显式等级后不发 warning（explicit 覆盖）；FAIL 结论照常透出不拦。遵 6417a27：只做关键词级 early-warning 引导，不扩成 design body 语义扫描。

**决策知识库闭环**（2026-08-23-adopt-harness-practices）：archive 六步化——新第 4 步「decision-distill 决策提炼」位于 sync-module-docs 之后、确认归档之前（`src/stages/archive.js:96`），把变更 decisions.md 中有实现影响的决策提炼进 `.sillyspec/knowledge/decisions/<模块域>.md` 并幂等维护 INDEX 路由行（提炼/幂等/域兜底本体在 CLI 纯函数 src/decision-distill.js，归 docs-consistency 卡，本步只接线勿手工改写条目格式）；`conditionalWait`（同 sync-module-docs 先例）——常规提炼直接 --done，仅 rejected 条目缺否决理由/复潮条件（`distillIntoKnowledge` 返回 `needsWait` 非空）才 --wait 请用户裁决（`waitOptions` 补录后继续/跳过该条，repeatableWait 上限 3 轮），勿引入 requiresWait 硬门——与下一步「确认归档 --confirm」重复确认（坑 archive-subconfirm-redundant）。
归档完成时 CLI 自动暂存三路径（archive/、模块文档、`.sillyspec/knowledge/decisions/`——见 git-helper `stageArchiveArtifacts`）——精确到 decisions 子目录、勿 add 整个 .sillyspec/knowledge/，不 commit（由用户统一提交工具处理）。P0-4 并步后该声明随末步职责落在「确认归档」prompt（原「更新路线图和提交」步已并入语义收尾步）。

**brainstorm 决策防复潮路由**（2026-08-23-adopt-harness-practices）：Step2「加载项目上下文」加 decisions 库路由（`src/stages/brainstorm.js:49`）——INDEX.md `## Decisions` 段路由行命中时读取对应决策文件，rejected 条目须见否决理由：复潮条件不满足不得重新提出该方案（防复潮），确要复潮在本变更 decisions.md 记 D-xxx@vN+1 新条目说明依据；CLI 预注入 `{DECISION_HITS}` 占位符（runtime 层消费，无命中替换空串零输出）。Step6 决策条目模板加四个可选字段（`src/stages/brainstorm.js:344-347`）：锚点（status=confirmed 时必填）、模块域（取 _module-map.yaml 模块 ID，可多个逗号分隔）、否决理由/复潮条件（status=rejected 时必填）——供归档时 decision-distill 提炼消费。

**verify 检查选择指引与纪律**（2026-08-23-adopt-harness-practices）：新增「检查选择与重复执行纪律」两条（`src/stages/verify.js:37`）——不为凑检查重复执行已通过的检查 + 本地验证聚焦本次变更范围（全量留给 CI/用户明确要求）；新增「检查选择指引（按变更影响面收窄，本地聚焦）」节（`src/stages/verify.js:189`）与 `{EVIDENCE_AUTO_RECOMMENDATION}` 占位符（`src/stages/verify.js:197`，runtime 层注入 evidence-auto 推荐组合供用户否决）；探针/postcheck 检出实现偏差时建议补轻量 postmortem 记录进 QUICKLOG（`src/stages/verify.js:148`，根因块内按列表行写四子字段）。

**quick 嵌套子字段说明**（2026-08-23-adopt-harness-practices）：step2 单行旧形式警告补「嵌套列表行合法」说明（`src/stages/quick.js:103`）——根因块内以列表行形态出现的 `- 现象：`/`- 根因：`/`- 护栏：`/`- 证据：` 嵌套子字段是合法形态（「- 」前缀不构成顶层标签、不参与拆分判定，顶层四字段边界不受影响）；step3 加可选提示（`src/stages/quick.js:105`）——postmortem 场景可改用多行 --output 在根因块内按列表行补四子字段，常规场景仍推荐四参数形式。

**doctor 决策待复核检查**（2026-08-23-adopt-harness-practices，5→6 步）：新第 5 步「决策待复核检查」（`src/stages/doctor.js（决策待复核——已并入 2026-09-09-doctor-noai 折叠后的 step1 诊断维度 decision_drift）`）——调 docs-check 决策规则族（runDecisionRules，本体归 docs-consistency 卡）扫 knowledge/decisions/ 的 implemented 条目：锚点存在性 + 锚定模块源码 behind 超阈值复核（decisions.behind_threshold 缺省 10），advisory 不阻断、无信号零输出；无法定位 sillyspec 源码时跳过。汇总报告步（`同上（折叠后见 detectDecisionDrift）`）加「决策待复核（advisory）」段 + 状态错乱修复后补轻量 postmortem 提示（`同上（决策待复核语义部分归 step2 修复决策）`）。

当前固定阶段步骤数：

| 阶段 | 步骤数 | 说明 |
|---|---:|---|
| scan | 10 | step 2 后按项目动态展开 perProject 步骤 |
| brainstorm | 13 | 含可选的需求澄清 Grill 和默认执行的 Design Grill 交叉审查 |
| verify | 7 | 只读验证并写 `verify-result.md` |
| archive | 6 | 第 4 步 decision-distill 决策提炼（conditionalWait）；第 5 步必须带 `--confirm` 才移动归档目录 |
| quick | 3 | 直接在主工作区实现，完成后重置辅助阶段 gate |

## 注意事项

- 修改阶段步骤数量时，ensureStageSteps 会自动同步到 progress.json（检测 steps.length 不匹配）
- archive 步骤顺序不能乱：extract-module-impact 必须在 sync-module-docs 之前；decision-distill 决策提炼在 sync-module-docs 之后、确认归档之前（提炼本体 src/decision-distill.js 归 docs-consistency 卡，stages 卡只管步骤接线与 wait 语义）
- archive `确认归档` 未带 `--confirm` 时会回退为 pending；带 `--confirm` 时由 run.js 移动目录并注销 active change
- quick 的模块同步逻辑与 archive 一致，但跳过用户确认

## 人工备注

<!-- MANUAL_NOTES_START -->
<!-- MANUAL_NOTES 区已迁出至 stages.changelog.md（手工批次，2026-09-07）——新条目追加到 sidecar，勿写回本卡 -->
<!-- MANUAL_NOTES_END -->

## verify 阶段槽位指引（2026-09-08-ir-verify-facts）

verify.js step2（Execute Evidence 传递检查）改 v2 硬门口径：结论写「## 证据账（cannot_verify 任务）」槽段（三选一状态 + verifiedFiles 精确路径 + 豁免后缀）；step7 报告结构章节序列增证据账/集成验证回执两槽段 + 回执四字段说明（绿判据四条件，literals 仅存量回退）。docs/prompt/verify.md 镜像经 _extract/_sync 同步。

## Wave 派生化与 plan_level 复核（2026-09-09-plan-derived）
plan-postcheck section 2 三类分流：依赖方向违规 → 提案-验证-落盘自动修复（adoptPlanWaves proposal 档 + validateWaveProposal：蓝图一致性 opts.waves 注入 + 逐 Wave allowed_paths 交集；干净才写，脏/异常保原文照旧拦）；合法保守串行 → 静默（旧 ⚠️ 提示噪音消）；一致 → ✅。plan_level 客观复核（PLAN_LEVEL_SIGNALS：>8 文件或 >2 模块）warning 不阻断。plan.js 审查清单补自动修复/合法串行说明。

## doctor 阶段折叠（2026-09-09-doctor-noai）
doctor 阶段 6 步 → 3 步：step1 noAI `_cliAction doctorRunDiagnostics`（runDoctorDiagnostics 全量诊断 + renderDoctorSummary 渲染 + doctor-diagnosis.json 落盘）替换三大 bash 教学步；step2 agent 修复决策与执行（消费报告按 safe_actions 决策，--confirm 写操作独立 flag）；step3 汇总。doctor 移出 READONLY_AUXILIARY_STAGES（constants——只读短路使 _cliAction 不可达的历史误设）；顶层 sillyspec doctor 非 --json 改道直跑诊断渲染（只读零副作用保真）。

## 方案硬约束准入与禁凑数（2026-11-13-brainstorm-solution-constraint-gate）
brainstorm「提出 2-3 种方案」步 prompt 新增操作 0：生成方案前把 `[用户]` 需求点 / `decisions.md` 中 `status: accepted` 的 `normalized_requirement` / 用户硬边界汇总为编号硬约束清单 C1..Cn；每个候选方案必须逐条满足才可进入对比表（不满足者禁止当候选），仅 1 个合格时如实只报 1 个并列出淘汰方案违反编号（禁止凑数补 2-3 个），约束真实互斥先停下提冲突与取舍（禁止构造故意违约的假选项）；新增提交前自检表（逐方案×逐约束打勾 + 取舍轴差异同位置合并）。文本钉 `test/brainstorm-solution-constraint-gate.test.mjs`；`docs/prompt/brainstorm.md` 镜像由 `node docs/prompt/_extract.mjs` 再生同步。验收：本卡注记与源码文案逐条对照，测试锁点全绿。

（2026-11-14-wait-ask-tool-and-selfcheck-output 增补）「### 输出」契约补自检结果产物：四行检查逐行打勾、有 ✗ 回到对应处理重新输出不得跳过——自检从过程动作升级为可审计产物（2026-11-13 版上线实测自检表被整体跳过的根因修复）。

## archive 三重核对机械化（2026-09-09 ql-20260909-004）
archive extract-module-impact 步的三重核对（module-impact × diff × module-map）由 CLI 代算：archive-delta 新增 auditModuleImpactAgainstDiff（resolveVerifyChangedFiles 三源取真实 diff × 矩阵反引号路径集合比对，输出一致/两类不一致清单）；run/prompt.js 经 {ARCHIVE_IMPACT_AUDIT} 注入报告——agent 只裁决不一致项（删「重跑 git diff 手工比对」教学）。


## 受管会话评审指引宿主能力分流（2026-12-30-master-status-consistency）

- `src/stages/brainstorm.js` Design Grill 评审步骤：新增 `{REVIEW_HOST_GUIDANCE}` 占位符（由 `src/run/prompt.js` 注入，`src/stage-review.js` 的 `renderReviewHostGuidance(env)` 渲染）+ 四支分流：① `SILLYSPEC_MANAGED_CHILD=1` 受管会话 → 必须同步等待（禁止 run_in_background）；② `SILLYSPEC_BG_TASK_AWARE=1`（daemon 按 hasLiveBackgroundTasks 门面真值探测注入）→ 可用后台；③ 宿主自识别（CLAUDECODE / CLAUDE_CODE_ENTRYPOINT 环境标志在场）→ 保留既有后台能力；④ 无信号 → 缺省同步等待（fail-safe）。
- 「Grill 并行化（fire-and-forget）」条目条件化（仅宿主能力允许后台时）+ S3 双视角并行派发条件化；同步等待分支明确禁止 run_in_background、会话结束≠阶段完成。
- `docs/prompt/brainstorm.md` 与 `docs/prompt/_extracted.json` 镜像随再生同步。

## 按需独立评审模板口径（2026-12-30-review-on-demand-simplification）

- `src/stages/brainstorm.js`（Design Grill）、`plan.js`（review_plan）、`execute.js`（对照设计检查/直写模式）prompt 的 tier 文案改为按需口径：`tier=self` 为默认（不强制独立评审，S2/S3 风险档仅非阻断提示）；`tier=independent` 仅用户显式要求（local.yaml ceremony.force_tier S2/S3 或 MASTER 子包）时走独立子代理评审。
- `src/run/prompt.js` `{REVIEW_TIER}` 注入：默认 self；`ceremony.force_tier` S2/S3 时 independent（显式要求）；`docs/prompt` brainstorm/plan/execute 镜像同步。
