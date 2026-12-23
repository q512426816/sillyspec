---
author: qinyi
created_at: 2026-06-04 16:25:42
updated_at: 2026-12-22T10:00:00+08:00
---

# 阶段与变更产物

## 变更注册

变更状态由 `ProgressManager.initChange()` 写入 SQLite：

- 确保 `.sillyspec/changes/<change>/` 存在
- `changes` 表插入或激活 change
- 为所有有效阶段写入 `stages` 行
- 默认 `current_stage = 'brainstorm'`

`run.js` 在执行阶段时会调用 `pm.registerChange()`，确保 effective change 是 active。

## 阶段步骤来源

阶段定义来自 `src/stages/*.js`，由 `src/stages/index.js` 注册。`scan`、`quick`、`explore`、`archive`、`status`、`doctor` 被标记为辅助阶段；辅助阶段完成后，`run.js` 会把该阶段步骤重置为 pending，并清空当前辅助阶段的 gate 状态。

当前运行时步骤数：

| 阶段 | 步骤数 | 产物口径 |
|---|---:|---|
| scan | 11 | 生成 `.sillyspec/docs/<project>/...`；quick 档运行时裁剪为 3 步；不按项目展开步骤表（多项目由 step prompt 循环承载） |
| brainstorm | 8 | 第 6 步写 `design.md` 并自审，第 7 步 Design Grill 交叉审查，第 8 步确认后按 `scale` 分叉（large→四件套 / small→仅 design.md）；第 2 步含早期规模筛查（明显小变更建议走 quick），第 3 步合并对话探索+原型分析+范围评估+需求澄清Grill；可选生成 `MASTER.md`、prototype、后续包骨架 |
| propose | 7 | 第 5 步生成四件套，第 6 步自检门控 |
| plan | 8+ | 生成 `plan.md`；如解析到任务，会动态插入任务蓝图协调器 |
| execute | 12+ | 生成/使用 worktree，按 Wave 执行；最终 apply/cleanup；完成时 `validateExecuteOutputs` 核验真实代码变更 + Task Review Gate 做 review.json git 交叉校验 |
| archive | 5 | 写 `module-impact.md`，同步模块文档，归档目录 |
| quick | 3 | quicklog 由 CLI 写入（启动分配 ql-ID + 「进行中」，完成翻「已完成」）；关联变更时 CLI 在各 change tasks.md 追加/勾选 task；直接改主工作区 |

## 变更四件套

目标路径：`.sillyspec/changes/<change>/`

| 文件 | 当前创建方式 | 后续消费者 |
|---|---|---|
| `proposal.md` | brainstorm 第 8 步（仅 large）；propose 第 5 步 | propose/plan/verify/archive prompt |
| `design.md` | brainstorm 第 6 步（frontmatter 含 `scale`）；propose 第 5 步 | plan、execute、worktree apply、quick 的文件清单 |
| `requirements.md` | brainstorm 第 8 步（仅 large）；propose 第 5 步 | plan |
| `tasks.md` | brainstorm 第 8 步（仅 large）；propose 第 5 步；quick 关联变更时可追加 task | plan、execute、archive |

`run.js validateFileLocations()` 在阶段完成时会检查：

| 阶段 | 预期文件 |
|---|---|
| propose | `proposal.md`、`design.md`、`requirements.md`、`tasks.md` |
| plan | `plan.md` |
| archive | `module-impact.md` |

这个检查只打印警告，不会阻止流程。

## 轻量道（flow）产物（2026-11-29-flow-entry-table-acceptance 起五节+验收三态）

轻量变更由 `src/flow.js` + `src/flow-draft.js` 驱动（v2 纯 markdown 代，`draft-ledger-<change>.json` 锚定），不走 run 阶段机。

### design.md 五节骨架（flow start 机器起草）

`DESIGN_QUESTIONS.sections`（`src/flow-draft.js`）单一源：做法概述 / 接口契约（动词前缀格式指引——`isContractFormatGeneration` 代别锚）/ 边界与并发（盲维四问）/ 风险与死路 / **入口与边界**（第五节，2026-11-29 起——五列管道表 `| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |`，`draftDesignRecordV2` 预填表头不预填数据行）。问题/指引文本随 `ledger.anchor.designQuestions.sections` 立项快照钉死，`verifyThinDocsV2` 文档↔锚对比：改写回填、删节拒收。第五节作答判定走 `parseEntryTable`（`src/entry-table.js`）有效行（表头/分隔行不算作答）；「确定性=低」行 approve 拒批直到依据列引用 decisions.md 实际存在的 D-xxx 或改高填依据（`isEntryTableGeneration` 无 anchor 恒 false——存量变更零影响）。

### flow done 子步序列与 flow-state 新字段

子步：`artifacts → contract → acceptance → ledger（实测门） → patch → review → probes → distill → archive → events`。

- **contract**（2026-11-29 起）：`reconcileContract`（`src/contract-reconcile.js`）对接口契约节动词前缀行做 `git grep --untracked -F -e` 对账（做了/偏离/需人判；`.md` 命中归人判；git grep 异常行级 fail-closed 归 manual 不折叠 0 命中）；偏离>0 未签收阻断，`--accept-contract-drift` 签收留痕 `flow-state.accept_contract_drift: {at, by}`；turbo 降 advisory。
- **acceptance**（验收门，self 闸门）：同源谓词 `acceptanceRequired`（`src/flow-preflight.js` 导出，含 `isAdoptedBrainstormDesign` 镜像 skipDesign）供预检层与权威子步双面消费——预检渲染验收清单（☐ 入口 → 预期行为，契约需人判行并入；全豁免时「验收面=成功标准 N 条」）并写 `acceptance_rendered_at` 后拦；预检 fail-safe 时子步兜底。三态记录 `flow-state.acceptance: {mode: self|agent|skip, at, by, evidence?}`（`--acceptance` + `--evidence`；agent 模式 evidence 空 exit 2 零写盘）；turbo 自动留痕 `mode: skip, by: turbo`；首轮带 flag 且无 rendered_at 出诚实 advisory（`flow status` 预呈现为只读，审计只见预检留痕）。
- **评审证据（v3，2026-12-18-thin-flow-doc-protocol）**：`review.json` 为评审者投递面；`review-evidence.json` 为已确认评审证据（**CLI 唯一写入者**，登记校验通过时以同一次读取的 raw 固化；评审失效——重批/基线漂移/补答变化/豁免切换/turbo/缓存不可复用/冻结面漂移重评/重新派发——同步删除快照并隔离已冻结收据、清除冻结标记；存量无快照的真实评审校验通过后自愈补写）。`close-receipt.md` 落盘即证据冻结点并写 `review_evidence_frozen {at, sha256, dispatch_id, patch_sha256}` 冻结标记：冻结前守卫/缓存门快照优先校验且活动投递文件必须与快照一致（分叉阻断）；冻结后投递面被覆盖 → 归档链搬迁后 `enforceArchiveReviewEvidence`（`src/run/complete-handlers.js`）终裁——归档 `review.json` 与快照 digest 一致不动，不一致/缺失则隔离为 `review.json.late-<ts>` 留痕后原子重放（`review-evidence.json` 本体被篡改同源重放）；豁免/turbo/v2 无快照零行为。**终裁失败必须阻断**（不注销/不标 archive done；受管锁内同样终裁先于注销——终裁失败 change 保持 active）；「已搬迁但终裁未完成」为可恢复态——重入 `flow done` 校验归档目录快照 digest 匹配 binding 后自动续终裁，不要求人工搬回；恢复补标完成态后 repo 模式重暂存归档目录（暂存与完成态一致）。收据写失败（v3 真实评审）阻断归档；已冻结收据重用前验证轮次身份三要素（评审摘要/dispatch_id/patch_sha256 一致才不重写，不一致隔离旧收据重新冻结）。
- 断点续：子步 mark 后幂等跳过；`flow status` 渲染验收清单块（未记录预呈现 / 已记录显示 mode/by/evidence / 存量不渲染）。

### 存量兼容

anchor 无 entries 节 / 契约节无动词前缀（存量在途变更与 v1 指纹轨）：第五节校验、低行门、contract 对账、acceptance 门全部不生效（各出一行 advisory）；adopted brainstorm 变更（`adopted_from: brainstorm` 且 design.md 在场）与 skipDesign 同向豁免。

## `design.md` 文件变更清单

解析方：`src/change-list.js`

规则：

- 查找 `## 文件变更清单` 或 `### 文件变更清单`
- 截取到下一个 `##` 标题
- 解析 Markdown 表格
- 取第二列作为文件路径
- 忽略空路径、`—`、`-`、`.sillyspec/` 开头路径

消费者：

- `worktree-apply.js` 用它作为 allow list
- verify/archive prompt 要求人工对照

如果清单为空，`applyWorktree()` 不做 allow list 限制。

## `plan.md` 和 `tasks/task-NN.md`

`plan.md` 创建方式：plan 阶段“展开任务并分组”prompt 写入。

`run.js completeStep()` 在该步骤完成后读取 `plan.md`。如果能解析到 `- [ ] task-XX:` 格式的任务，会通过 `buildPlanSteps(changeDir, planContent)` 动态插入“生成任务蓝图（子代理并行）”步骤。

`tasks/task-NN.md` 创建方式：动态任务蓝图协调器 prompt 要求子代理写入。

当前 `tasks/task-NN.md` frontmatter 模板包含：

- `id`
- `title`
- `priority`
- `estimated_hours`
- `depends_on`
- `blocks`
- `allowed_paths`
- `provides`（可选，跨任务字段契约：provider 声明产出的 contract + fields）
- `expects_from`（可选，跨任务字段契约：consumer 声明依赖某 provider 的 contract + needs，plan-postcheck 会与 provider 的 `provides` 对账）
- `low_risk`（可选，type-only / 机械迁移等低逻辑风险 task 声明 `true`：execute task review gate 在该 task 缺 review.json 时豁免，只发 warning 不阻断）

## `verify-result.md`

路径：`.sillyspec/changes/<change>/verify-result.md`

verify 阶段的探针骨架（`verify-probes --init`）、`run.js` 完成链（slot-backfill / `validateVerifyOutputs` / 实测对账 / cannot_verify 硬门 / facts 基线对比）与 `verify-facts.json` 均已于 2026-11-26（verify-stage-retire）随阶段退役删除。同名 `verify-result.md` 现由**轻量道 `flow done`** 收口时合成（人类可读收口结论，随归档留档），不再有骨架/探针/facts 配套。

## `module-impact.md`

路径：`.sillyspec/changes/<change>/module-impact.md`

创建方式：archive 阶段 `extract-module-impact` prompt。

`run.js` 在该步骤完成后会尝试加载 `.sillyspec/workflows/archive-impact.yaml` 并执行 workflow post-check，然后把检查结果保存到 `.sillyspec/.runtime/workflow-runs/`。

## scan 文档

目标目录：`.sillyspec/docs/<project>/scan/`

当前 scan 定义要求 7 份核心扫描文档：

- `ARCHITECTURE.md`
- `CONVENTIONS.md`
- `STRUCTURE.md`
- `INTEGRATIONS.md`
- `TESTING.md`
- `CONCERNS.md`
- `PROJECT.md`

`scan` 不按项目展开步骤表：多项目语义由后续各 step prompt「对扫描列表中的每个项目分别执行」循环承载（2026-11-30-scan-perproject-expand-retire 移除旧展开机制与 `scan-projects.json` 状态文件）。

## 模块文档

目标目录：`.sillyspec/docs/<project>/modules/`

| 文件 | 当前创建/维护方 |
|---|---|
| `_module-map.yaml` | scan 可选步骤；`sillyspec modules rebuild` 会按模块卡片重建骨架 |
| `<module>.md` | scan 可选步骤；archive `sync-module-docs` prompt；quick prompt |
| `dependencies.md` | `generateDependenciesMd()` 可生成，但当前 CLI 没有直接暴露该函数 |

`sillyspec modules rebuild` 不是全量源码重扫。它会保留/合并模块卡片并生成骨架，输出也明确提示 tags、entrypoints、main_symbols、depends_on、used_by 需要重新 scan 或手动补充。

## quicklog

路径：`.sillyspec/quicklog/QUICKLOG-<git-user>.md`

创建方式：**CLI 接管**（`src/quicklog.js`，O_EXCL lockfile 串行化，无新 npm 依赖）。quick 启动（`runStage` guard 首次写入）时，CLI 持锁分配 ql-ID 并写「进行中」条目（描述取任务位置参数/`--input`），同时向每个关联变更的 tasks.md 追加未勾选 task；step 3 完成（`completeStep` quick 收尾）时，CLI 强校验条目存在 + 校验 step3 `--output` 结构（需求/根因/方案/结果）后翻「已完成」+ 追加结果块 + 勾选 task。Agent 全程不手写 QUICKLOG / tasks.md。

格式规则（`allocateQuicklogEntry`）：

- ID 为 `ql-YYYYMMDD-NNN-XXXX`
- `NNN` 每天从 001 递增（锁内扫描所有 `QUICKLOG-*.md` 当天最大序号 +1，并发安全）
- `XXXX` 是 4 位随机十六进制后缀（`crypto.randomBytes`，当天查重）
- 启动写「进行中」，step 3 完成改「已完成」+ 追加结果块
- step 3 的 `--done --output` 是「结果：」归档的唯一来源，须按 **需求/根因/方案/结果** 模板给全（见 `src/stages/quick.js` step 3 prompt）；`completeStep` 对该 output 做结构校验（`validateQuickResult`，只查必填字段齐全、不判内容质量），缺字段则本次不完成（回滚 step + exit 1），补全后重跑 `--done`。多行结果写成字段化块（每字段一行）；单行结果仍写 `结果：<一句话>`
- 超过 500 行时 CLI 轮转为 `QUICKLOG-<USER>-YYYY-MM-DD.md`（日期取最后记录日期）

幂等：分配判据是 session guard.json 的 `quicklogId` 字段（跨进程可靠），同 sessionId 重入不重复分配/写条目。收尾强校验：条目被删或缺失时 `completeStep` 阻断 `--done`（治「报 SAFE 但漏写」缺陷）；guard 缺失（brownfield）不阻断，兜底补写一条记录。这些写入、轮转、状态机、锁由 `src/quicklog.js` 的 JS 函数完成，不再由 AI 按 prompt 执行。

并发与原子写（`writeAtomic`）：锁只保证**写者互斥**（多 quick 会话串行），但 **reader 不持锁**（agent `cat`、dashboard 轮询、commit 收集），锁挡不住 reader。故所有「读-改-写」路径（`completeQuicklogEntry` 翻状态、`rotateIfNeeded` 同日已轮转分支、`checkTaskCheckbox` 勾选）经 `writeAtomic` —— 同目录临时文件 + `rename` 原子覆盖，reader 永远读到完整旧版或完整新版，绝不读半截/空。Windows 差异：`rename` 覆盖正被读取的目标会抛 `EPERM/EBUSY`，故 `writeAtomic` 为 async，对占用类错误做退避重试；这也让上述三个函数为 async。追加路径（`allocateQuicklogEntry` 的条目 append、`appendTaskCheckbox`）走 `appendFileSync`（O_APPEND 单次追加原子），无需原子包装。

## 归档目录

目标目录：`.sillyspec/changes/archive/<change>/`

当前移动目录由 `run.js` 执行：

- archive 第 4 步是“确认归档”。
- 执行 `sillyspec run archive --done --confirm --output "确认归档"` 时，`run.js` 会把 `.sillyspec/changes/<change>/` 移动到 `.sillyspec/changes/archive/<change>/`。
- 移动后会调用 `ProgressManager.unregisterChange()`，注销 active change。
- 如果没有带 `--confirm`，`run.js` 会把第 4 步回退为 pending，清除该步输出，并提示补上 `--confirm`。

第 5 步“更新路线图和提交”只负责后续人工收尾，不再移动目录。

## 轻量道文档协议 v3（2026-12-18-thin-flow-doc-protocol）

- 新变更默认 `doc_protocol: v3`；`--doc-protocol v2` 或 local.yaml `doc_protocol: v2` 可回退；v1/v2 存量校验零影响。
- design：做法概述 + 风险自判表（4 维度「相关/不相关 + 依据」；四维全不相关可写单行「全部不相关：<依据>」）；相关维度按需展开，补答仅追加维度节。
- requirements：FR 标题锚 + `- 行为规定：复用成功标准原文`（仅成功标准可判定时允许，含糊标准改写含强度词 MUST/必须/禁止/SHOULD 行为句）；测试绑定必填。
- flow done 在 patch 后 review 前执行 `risk-recheck` 子步：按冻结 diff 信号复核展开集合；遗漏补答登记 `supplemented` 后失效前置子步（ledger 实测不重跑）并立即中止，下轮真正重验后收敛；`--accept-risk-gap "<理由>"` 仅豁免 risk-recheck 缺失并审计，不可越过审批/基线/补答范围/低确定性门；risk-recheck 与归档前置守卫按最新落盘状态判定；基线漂移清空 `spec_approved` 后，`flow approve` 以当前正文建立新基线（旧基线入 `spec_baseline_history`）。
- 多任务引导：一次写全 tasks.md 任务队列、`[blocked-by: ...]`、`--with-tasks`；完成一格立即 `sillyspec task tick --change <名> --task task-NN`；tasks.md 始终是唯一进度源（不新增 JSONL）。
- 引导与回退细节见 `assets/command-cards/flow.md` 与 `.claude/skills/sillyspec-flow/SKILL.md`。

## micro 极简变更产物（2026-12-21-micro-spec-core）

- 工作文档仅 `tasks.md`（标题 / 范围 / 做法 / 风险 / 验收 / 任务行；生成后不手写三件规格文档）；归档件 = `tasks.md` + `close-receipt.md`（五节：需求 / 变更 / 验证 / 风险 / 交付 + 验证证据表 + 子步计时）+ `change-patch.json` + `flow-state.yaml`。
- `flow-state.yaml` micro 新字段：`mode: micro`、`micro_anchor{title,input,criteria[],scope[],approach,risk,checks[]}`、`approval{channel: user-instruction|confirm, by, at, quote}`、`spec_baseline`（对象 kind: micro，无 blocks）、`auto_ticked: true`、`autopilot_ticked: N`、`verify_plan{items,meta,sufficiency}`、`risk_recheck{status: done|escalated, mode: micro}`、`escalated_from_micro`（升档后）、`probes{skipped:true, reason:'micro-exempt'}`。
- 升档后：flow-state 删 `mode`、draft-ledger `schemaVersion` 4→3 并删 `mode`，`redraftMissingArtifacts` 补 proposal.md / requirements.md / design.md v3 骨架；重新 `flow approve` 后按 v3 收口。
- `redraftMissingArtifacts` 对 draft-ledger `schemaVersion: 4` 恒 no-op（不补三件）；`verifyFlowDrafts` 对 schemaVersion 4 分派 `verifyMicro`（仅结构校验）。
