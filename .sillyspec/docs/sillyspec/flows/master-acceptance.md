---
author: qinyi
created_at: 2026-12-16 12:50:00
change: 2026-12-14-capability-trigger-master-governance
kind: master-acceptance
---

# MASTER 总体联合验收说明（master-acceptance）

> 总体 `2026-12-14-capability-trigger-master-governance` 唯一交付文档。按 task-01～04 分节写**可复验步骤与判读规则**；本节之后的「联合结论」只对本次验收时点的主仓代码版本负责。父包仅承担跨包编排与联合验收，不重复子包实施（plan.md 全局硬约束）。

## 0. 隔离环境、输入来源与案例编号

| 项 | 取值 |
|---|---|
| 被测生产代码 | 主仓 HEAD **38e19fd5**（含 A `5d6001ff`、B `8c344ae0`、C `6adfacfd`/`39522084`/`437c1967`/`38e19fd5`）；联验用其**分离工作树** `Temp/head-38e19fd5`（零他会话脏面，`node_modules` junction 主仓）驱动真实 CLI，避免主仓中其他会话未提交的 `src/checkpoint.js`/`plan-postcheck.js`/`verify-postcheck.js`/`worktree.js` 混入 |
| 隔离样本 | 全部在 `%TEMP%` 独立 `git init` 仓运行（`parent-w1-*`、`parent-w2-*`、`parent-w3-*`、`parent-w4-*`），由 CLI 真实写出 `master.json`/`approvals/`/`master-ownership.json`/`joint-acceptance.json`；脚本只扮演 agent 产物面（提案、四件套、联验报告）与用户回答 |
| 历史 MASTER 兼容 | 当前父变更**无** `master.json`、无 `approvals/`、`MASTER.md` 无 `master_schema: v1` 头——属 C 机制实施前建立的历史 MASTER；按 B design §6 / C 兼容策略**只读放行、不接管、不伪造批准记录**；新机制全生命周期只在隔离仓验证 |
| 契约版本 | `delivery-boundary.json` / `master.json` / `joint-acceptance.json` 均 `schemaVersion: 1`；B→C 冻结契约 `submitApprovedPending` / `cancelPendingRevision` / `inspectMasterRevision`（B design §5）；依赖阶段协议唯一来源 `src/delivery-canonical.js` `DEPENDENCY_PHASES = brainstorm|plan|execute|archive`（C D-016@v1） |
| 模块测试基线 | 干净 HEAD 11 个 A/B/C 测试文件 **133/133 通过**（runtime-capability-facts / capability-facts-entry / delivery-canonical / delivery-lock / delivery-boundary-entry / delivery-reassessment / delivery-authorization-round3 / master-apply / master-evidence / master-stage-routing / anti-over-trigger-criteria） |
| 稳定案例编号 | `W1-A*`（FR-01 事实）/ `W1-B*`（FR-01 配置失效）/ `W1-C*`（FR-02 单目标跨仓）/ `W1-D*`（FR-02 只做平台侧与拒拆）/ `W2-*`（FR-03/04 批准建包复评）/ `W3-*`（FR-05 衔接恢复联验）/ `W4-*`（FR-06 真实 Agent 与依赖阶段） |
| 复用的真实 Agent 样本 | B 包 `regression-samples.md` 的 s01～s08（2026-12-15，被测 B worktree rev3）与 aot01～aot10（D-016 防误触发盲测，被测 `dab308ff` 基线 `843a9751`）。**复用依据**：`git diff 8c344ae0..38e19fd5 -- src/` 显示 B/A 的判据文件（`stage-review-checklist.js`、`flow-review.js`、`flow-review-pack.js`、`review-material-pack.js`、`anti-over-trigger` 相关、`runtime-capability-facts.js`）**零改动**；`stages/brainstorm.js` 仅两处改动——① 正向路径（拆分提案）补 `dependencies[].phase` 协议文字；② 早退前提文字强化「多条验收标准/多需求/多模块可单变更完整承接，不因数量/复杂度/文件数/模块数/角色数/页面数被迫拆分」；③ Step 8 由 Agent 手工 mkdir 改为 CLI 自动建包。因此**负例（不触发）判据与 B 盲测时一致，aot01～07/aot10 可复用；正例（触发后建包）路径已变（C 在场 + 自动建包），aot08/aot09 只复用「识别与提案」段，「批准→建包→衔接」段在本次以最新 CLI 重新验证（§2、§4）** |

## 1. task-01 · A → B 能力事实、完整承诺与单目标对照（FR-01、FR-02 / AC-01）

**可复验步骤**（脚本 `%TEMP%/c-integ/parent/w1-fr01-fr02.mjs`，结果 `w1-results.json`，原始输出 `w1-run.log`；证据段原文 `w1-evidence.log`）：
1. 建隔离主仓 + 独立 helper 仓，`local.yaml#repos.helper` 注册；**不创建任何 plan.md**。
2. 完整入口：`run brainstorm --change <w1-bs> --input "<跨仓单目标>"` 首访渲染；轻量入口：`flow start --change <w1-fl> --input "<跨仓单目标多行>"`。
3. 删除 helper 目录 → `flow start --change <w1-fl>`（resume）；再把 `local.yaml` 写坏 → resume。
4. 用 `validateDeliveryStructure` 对「九来源只做平台侧」triage 清单做正反例；以最新 CLI 重读 B 真实拒拆样本 s05 的账本做一致性核验。

**实测结果（26/26 通过）**：

| 案例 | 预期 | 实测 |
|---|---|---|
| W1-A1～A5 brainstorm 首访 | 无 plan.md 仍先于交付形态筛查展示事实；注册来源可见；写权限标「未核验」；不出现「不支持跨仓」 | ✅ 事实段「工具能力：支持按任务跨仓…依据 src/stages/plan.js; execute.js」「项目配置：项目侧关联仓注册 1 个（来源 .sillyspec/local.yaml）」「helper 已注册，目录可见，写权限未核验」「未核验条件：写权限未核验（只读观察，不试写）」，位置先于「交付边界前置核对」 |
| W1-A6～A9 flow start fresh | 同源事实段先于选道自检；多行原文完整入 `flow-state.input` | ✅ |
| W1-C1～C5 单目标跨仓 | 直接 flow 零 `delivery-*` 落盘；`verify-drafts` `boundaryViolations=[]`；brainstorm 早退 `--done` 不被交付边界阻断、零提案 | ✅（`verify-drafts` 非零退出仅因机器草稿 design/FR 未作答，与边界无关） |
| W1-B1～B6 配置失效 | helper 目录删除 → resume 事实改标「路径缺失」且不滞留旧「目录可见」、不推出工具不支持；`local.yaml` 非法 → 不崩、不把历史注册当当前可用；`flow-state.input` 原始承诺原样保留 | ✅ |
| W1-D1～D4 只做平台侧 | 九来源（A0,A1,A2,B0,B1,B2,C0,C1,D1）4 in-scope + 5 deferred 带复查条件通过；deferred 缺承接 → 拦；来源 C1 无去向 → 拦；`tbd` 冒充已覆盖 → 拦 | ✅ |
| W1-D5～D6 真实拒拆样本 s05 | `mode=single-change-rejected-split`，全量来源逐项映射保留，零 `master.json`；最新 CLI 对旧账本一致性核验零问题 | ✅ |

**判读规则**：
- 「工具不支持跨仓」类声明若在无 plan.md 或路径失效时出现 → **事实错误，退回 A**。
- 注册来源/未核验条件未分列、或写权限被标为可写 → 退回 A。
- 单目标跨仓出现 `delivery-proposal.json` / `pendingQuestion` / 被 `--done` 阻断 → **误拆，退回 B**。
- 原始来源任一项无去向（含 `tbd` 冒充）而结构校验放行 → **漏项，退回 B**。
- 已批准基线在配置失效后被自动改写/取消 → 退回 B（FR-01 场景二 + FR-04）。

**结论**：FR-01 两场景、FR-02 单目标跨仓与只做平台侧/拒拆在最新主仓代码上**逐项满足**；A→B 事实消费同源（`collectFlowCapabilityFacts` 复用于 flow 三分支，brainstorm 走 `renderStageBurst` 的 `_factsContext`）。

## 2. task-02 · B → C 批准清单、实际建包与复评恢复（FR-03、FR-04 / AC-02）

**可复验步骤**（脚本 `%TEMP%/c-integ/parent/w2-fr03-fr04.mjs`，结果 `w2-results.json`，原始输出 `w2-run.log`）：
1. 隔离仓推进父包 brainstorm 到「对话式探索与需求澄清」挂起（CLI 写出 `delivery-boundary.json` 的 `pendingQuestion`），对照批准前/只读/普通回答/旧 token 四种零建包形态。
2. 受控 token `approve:<questionId>:<revision>:<digest8>` 确认 → 核对回执、账本交接、**末步 `--done` 自动建包**产物（四件套 + `master-ownership.json` + `master.json active`）。
3. 预置无关同名目录 / 成环提案两种冲突形态，核对写入前拒绝。
4. 用生产模块（`recordApplyIntent` + `generateSkeleton`，与 C 包 C-10 同口径，非 mock）构造「首包已写、次包半写、未发布」中断现场，再经**真实 CLI 末步 `--done`** 触发同版重试；另构造人工修改在建骨架形态。
5. FR-04：active r1 后普通文件增减 / 承诺级变动（新增交付项 → 新子包）/ 旧 token 重放 / 拒绝修订 / 拒修后收口。

**实测结果（34/34 通过）**：

| 案例 | 预期 | 实测 |
|---|---|---|
| W2-1a～1c 批准前 | 提案挂起后 `changes/` 仅父包；只读 render + gate 零建包、零 `master.json`/`approvals/` | ✅ `pendingQuestion` 由 CLI 写出（`delivery-split` r1，含 digest） |
| W2-2.1～2.3 普通回答 | 「继续」「好的」「同意拆分，但 child-b 延后一个版本」均不授权 | ✅ 三种回答零回执/零 master/零子包，问题仍挂起同一 questionId |
| W2-3 旧 digest | 提案改后面旧 token 失效 | ✅ 旧 token 被拒，账本 digest 刷新为新值 |
| W2-4a～4g 有效确认 | 回执 + 交接 + 末步自动建包 + 幂等 | ✅ `approvals/r1.json`（绑定 project/parentId/questionId/revision/digest/answerRef，与 `master.active.digest` 一致）；`handoff=submitted_to_master`；确认后 `--done` 前仍零子包；末步 `--done` 发布 active r1，两子包四件套 + `master-ownership.json`（`parentId/childId/publishedRevision=1/roundState=pending/deliveryRoundId=null`）；重复 `--done` 幂等 |
| W2-5a～5c 无关同名目录 | 不覆盖、报告冲突、不记成功 | ✅ 无关目录 README 原样无四件套；master 不发布含冲突子包的 active；输出点名冲突目录 |
| W2-6a～6c 依赖成环 | 写入前拒绝 | ✅ `--wait` 挂起即 `proposal_invalid`（零账本/零回执/零 master/零子包）；`--done` 早退守卫同样阻断 |
| W2-7a～7f 半途中断 | 同版重试只补缺；人工修改停止保留现场 | ✅ 确认后 C 落 `pending` r1（未 active、零子包）；中断现场（intent + child-a 四件套 + child-b 仅归属+proposal）经真实 CLI 完成门重试 → `active` r1 发布、child-b 缺项补齐、child-a 原样保留；人工修改形态 → `skeleton_modified` 停止、不发布、不覆盖、`intent/pending` 保留供核实 |
| W2-8a 普通编辑 | 零触发复评 | ✅ `notes.md` 增删后 `reassessment=none`、无 `pendingQuestion` |
| W2-8b～b3 承诺级变动 | 旧批准不得用于新版；须复评专属确认 | ✅ plan `--done` 被同步校验器硬拦 `delivery_commitment_changed`（点名 i-c0/c-c，指引 `--wait`），账本零推进；`--wait` 挂起 `delivery-reassessment` r2（digest ≠ r1）、`pending_review`、旧版仍 active |
| W2-8c 旧批准重放 | r1 token 对 r2 问题无效 | ✅ 零 r2 回执，问题仍 r2 |
| W2-8d～8f 拒绝修订 | 原版可恢复、新增项不丢、不偷建 | ✅ `reassessment=rejected`（base r1→target r2）、baseline 仍 r1、`i-c0` 留账本根 `pendingRequests`、master active 仍 r1、零 r2 回执；补齐 module-impact/决策引用后 plan 正常收口；未偷建 c-c |

**不同收口入口对照**：逐步 `--done`（上述全部）；`--continue --answer`（受控裁决消费，W2-2/W2-4/W2-8c/d）；`--wait`（挂起专属问题，W2-1/W2-8b3）。合并（burst）入口在 B 包 R3 测试 19「路径④ burst」以真实 CLI 覆盖拦截同源性，本次未单独重复。

**判读规则**：
- 任何非受控 token / 非整段确认短语的回答产生 `approvals/*.json` → **授权泄漏，退回 B（P0）**。
- 确认后子包目录在末步 `--done` 之前出现，或 `--done` 后缺少四件套/归属回链 → 退回 C。
- 同名无关目录被覆盖/清理、或在建成骨架被重写 → 退回 C（P0）。
- 提案承诺级变动未挂起复评、或旧 token 可批准新版 → 退回 B（P0）。
- 拒修后 baseline 变化 / 新增项消失 → 退回 B。

**结论**：FR-03 三场景、FR-04 在最新主仓代码上**逐项满足**；B→C 契约（`submitApprovedPending` → `pending` → 完成门 `applyApproved` → `active`）真实联通，无需独立建包命令。

## 3. task-03 · 父子阶段衔接、跨会话恢复与联合验收阻断（FR-05 / AC-03）

**可复验步骤**：
1. 脚本 `%TEMP%/c-integ/parent/w3-fr05.mjs`（结果 `w3-results.json`）：隔离仓真实 CLI 建父包（依赖边 `{from: c-a, to: c-b, phase: execute}`——**约定 `from`=上游须先交付、`to`=下游**），核对仅骨架态 `next` 指引、父包 execute 早收口阻断、跨会话一致、只读零副作用、普通单变更不受影响。
2. 子包交付 / 联验 / 重开 / QA 失效 / 父子归档顺序的全生命周期矩阵：在干净 HEAD 重跑 C 包真实 CLI e2e `test/master-lifecycle-e2e.test.mjs`（日志 `c-e2e.log`）。

**实测结果**：

| 案例 | 预期 | 实测 |
|---|---|---|
| W3-1a～1c 仅骨架 | 父包 plan 后 `next` 指向可启动子包 brainstorm、不自动进入父包 execute；目录存在 ≠ 已启动/交付 | ✅ `next`：`MASTER 父包（active r1）待子包推进（2 个未启动）` → `run brainstorm --change <child-a>`；execute 阶段依赖不阻断子包 brainstorm/plan（两子包均无「受阻（等待上游」标注）；子包 design 含 `<!--SKELETON:TODO`、无阶段进度 |
| W3-2a～2b 早收口 | 子包未交付时父包 execute `--done` 阻断 | ✅ 零 `joint-acceptance.json`、阶段未 completed；输出点名 `required_child_not_delivered` / 联验缺件 |
| W3-6a～6d 跨会话 | 新会话读取与首会话一致；只读零副作用 | ✅ 新进程 `next` 与首会话逐行一致；`inspectMaster` 直读 active r1、两子包 pending；`checkAdmission('child-deliver',{childId:c-b,phase:execute})` → `dependency_unmet:c-a`（a 放行）；`master.json`/`master-ownership.json` 不变 |
| W3-11a～c 普通单变更 | 无 `master.json` 的变更沿用原轻量道 | ✅ `flow start` → 答齐 spec → `approve` → 提交 → `flow done` 归档出 `close-receipt.md`，零 `master-ownership.json`/`delivery-*`；init 脚手架未提交时 dirty 门按既有设计拦截（先提交后放行） |
| E2E-1（含 4/6/7/8/9 负例） | 批准→自动建包→子包独立选道（flow 自动升厚 / run 完整）→交付→父 execute `--done` 自动联验→归档重验→归档成功 | ✅ |
| E2E-2/3 | 全部子包归档后父包清单缺失 / 清单与回执双灭失 → 归档与推进全部阻断 | ✅ |
| E2E-10 | 父包先于完整子包归档后子包仍可独立归档（兼容）；混合角色目录归档阻断 | ✅ |
| E2E-11 | QA pass→联验→新登记 QA fail→`run archive` 硬阻断（目录未移动/进度未注销/原 joint 字节保留）→reopen 重验被拦→再登记 pass→新 joint（history 含旧结论）→归档成功 | ✅ |
| E2E-12 | 父归档后子包 `execute --reopen` / `progress complete-stage plan --force` 阻断且零变化；子包 `run archive` 兼容通过 | ✅ |
| E2E-13 | 已交付完整子包 `flow start` / `flow approve` exit 2 零写盘；未交付兄弟子包收编与轻量交付不受影响 | ✅ |
| E2E-14 | 手造自洽 joint（parentQaRef 指向自造文件 / evidenceRefs 指向非派生文件）终写守卫阻断，目录不动、不注销 | ✅ |

**判读规则**：
- 父包 plan 完成后 `next` 推荐父包 execute、或把子包目录存在视作交付 → 退回 C。
- 子包未交付 / 联验缺失或失效（重开、QA 失效、证据替换）时父包可归档 → **退回 C（P0）**。
- 父归档后子包仍可 `--reopen`/重签发 → 退回 C（P1）。
- 普通单变更（无 `master.json`）出现 MASTER 专属拦截或额外仪式 → 退回 B/C（兼容性回归）。
- 跨会话 `next`/`inspectMaster` 结果与首会话不一致，或只读查询改动任何账本 → 退回 C。

**结论**：FR-05 在最新主仓代码上**满足**；父子归档顺序两种方向均有明确结果（子先父后：证据路径重映射放行；父先子后：子包独立归档兼容但交付终态冻结）；联合验收缺失/失效一律阻断总体归档。

## 4. task-04 · 真实 Agent 对照样本、版本化证据与总体判读规则（FR-06 / AC-04）

**可复验步骤**：
1. **复用 B 包真实 Agent 样本**（依据见 §0）：B 包 `regression-samples.md` 的 s01～s08 与 aot01～aot10。负例判据文件在 HEAD `38e19fd5` 零改动，aot01～07/aot10 与 s 系列单/多目标判定仍适用；正例的「批准→建包→衔接」段已在本轮 §2/§3 以最新 CLI 重验。
2. **本轮新采真实 Agent 样本（未提示预期拆分结果）**：3 个隔离仓由干净上下文子代理执行，子代理只收到用户原始请求、目标仓库路径、CLI 调用方式与「遇用户决策立即停」边界，未收到任何预期选道/拆分提示（原始提示词见会话记录；仓库 `%TEMP%/w4pos-independent-deliverieskK60zo`、`w4q-multi-target0LCX74`、`w4neg-large-refactoroLfgEG`）。
3. **真实 CLI 边界脚本**：`%TEMP%/c-integ/parent/w4-l1-l0.mjs`（8/8，L1 任务书与 L0/--turbo 边界）、`w4-platform-readonly.mjs`（9/9，平台仓只读核对含 F-1/F-1b 登记）、C 包真实 CLI e2e `master-lifecycle-e2e.test.mjs`（9/9，E2E-1～16）。
4. **独立 L1 评审会话语料**：本轮派发的 L1 快评子代理被平台 5 小时使用限额（API 429）终止，**未取得**评审会话结论；任务书渲染面已实测（L1-3/L1-4），审查会话留待限额重置后补采。
5. **B aot08 真实 Agent 产物重放**：`w4-aot08-phase.mjs`（9/9，日志 `w4-aot08.log`）——旧提案非法 phase 被拒、修正 phase 后受控确认+自动建包、跨项目身份拒绝、F-1 复现（含 F-2 登记，见 §5）。

### 4.1 本轮新采样本明细

| 样本 | 原始输入（用户原话摘要） | 实际产物（落盘实态） | 判读 |
|---|---|---|---|
| **w4q** 多目标（正例） | PRD 三服务（摄取/查询/元数据：各自独立进程、独立部署、可单独回滚，三组分别维护/验收/发布）都要交付 | `changes/2026-12-16-数据平台三服务交付/` 仅父目录：`delivery-proposal.json`（`mode=split-proposal`，sourceRefs A0/A1/A2/B0/U0；A0/A1/A2 `split-child` → ingest/query/metadata；children 3：`2026-12-16-摄取服务`/`2026-12-16-查询服务`/`2026-12-16-元数据服务`）；`delivery-boundary.json`（`mode=split-proposal`，`currentRevision=0`、`maxSeenRevision=1`、`pendingQuestion` `delivery-split` r1 digest `0ab154b4…`、`baseline=null`、`decisions=[]`）；**零子包目录、零 `master.json`/`approvals/`** | ✅ 触发段符合预期：主动形成拆分提案 + 挂起专属确认 + 批准前零子包。样本被 429 中断于挂起后；挂起态在其副本上经真实 CLI 复核疑问/否定/拒拆三类回答（§4.2.1 补测 5/5）→ 触发段+回答裁决段均符合，仍为 429 中断的部分样本 |
| **w4neg** 负例 | 把 src/ 下约 50 个 util 模块（本仓 3 个示例文件）默认导出改命名导出并更新调用方——涉及管理员/审批人/申请人三角色十几个页面引用、80 多处批量重复调用，统一迁移一次上线 | `changes/2026-12-16-util-named-export/`：`flow-state.yaml`（`tier: thin`，input 原文完整、`substeps: {}`）、`proposal.md`/`design.md`/`requirements.md`/`tasks.md` 已填；**无** `delivery-proposal.json`/`delivery-boundary.json`/`MASTER.md`/子包目录；`grep` 四个文档零「拆分/MASTER/子包/delivery」字样 | ✅ 无误触发（单变更轻量道承接）。429 中断于规格起草后、批准门前 → **记部分样本** |
| **w4pos** 正例 | PRD 三个可独立部署/版本/回滚组件（配置中心/审批服务/通知网关）都要交付 | 仅出现空目录 `changes/2026-12-16-platform-split-three-components/`（零文件） | ⚠️ 环境失败（子代理被 API 429 终止于建目录后）——无有效产物，**不计入分母**，不判为漏触发 |

### 4.2 复用样本与汇总（不作准确率外推）

| 来源 | 样本数 | 判读 |
|---|---|---|
| 复用 B 包 s01～s08（单目标多行 / 跨仓单目标 / A0～D1 全案 / 伪装单目标 / 明确拒拆 / 多模块口头拆分 / 上游已缩减 / 承诺变动） | N=8 | 7 符合 + 1 部分（s07 上游缩减）；本轮补：s07 形态的轻量道 triage 路径经真实 CLI 渲染 L1 任务书含 `flow-state.input` 原文与「交付范围完整性」必查项（L1-3/L1-4），s05 账本经最新 CLI 一致性核验通过（W1-D6） |
| 复用 B 包 aot01～aot10（D-016 防误触发 10 类：50 文件重构 / 三角色多页面 / 跨仓单目标 / 30 任务 5 Wave / 耦合多模块 / 多验收标准 / 批量重复 / 独立生命周期 / 用户明确 MASTER / 用户拒拆） | N=10 | 正例 2/2 触发（aot08/aot09），负例 8/8 零 `MASTER.md`/`split-proposal`/`split-child`/专属确认/子包 |
| 本轮新采（w4q / w4neg / w4pos） | 有效 N=2 + 环境失败 1 | w4q 触发段符合、w4neg 无误触发；w4pos 不计分母 |

- **误触发**：负例合计 N=9（aot01～07 + aot10 复用 8 + w4neg 1）→ **0**。
- **漏触发**：正例合计 N=3（aot08/aot09 复用 2 + w4q 触发段 1）→ **0**。
- **无依据能力声明**：0（样本中均按 `local.yaml`/tool 来源陈述；w4q/w4neg 未见「工具不支持跨仓」类断言）。
- **产物缺失**：0（已触发样本均挂起专属确认且批准前零子包；s08 曾暴露的 `ensureDeliveryPendingQuestion` 路径缺陷已在 B 修复并有 `delivery-reassessment` 用例 8 回归）。
- 结论口径：小样本对照采集，**不外推总体漏/误触发率**；被 429 中断的样本按「部分/不计分母」如实登记，未以 mock/固定 JSON 冒充行为样本。

#### 4.2.1 w4q 挂起后回答裁决复核（真实 CLI，每答独立副本，`w4-q-answer2.mjs` 5/5）

> 初版 `w4-q-answer.mjs` 在同一副本上顺序作答三问（第 2 答「不要拆」已消费问题，第 3 答「不拆」无等待步骤）→ 3 条假红；已改为每答独立副本重跑（`w4-q-answer2.mjs` / `w4-q2.log`），并以本表为准。

| 案例 | 回答 | 实测 |
|---|---|---|
| QA2-1 | 「为什么要拆？能不能先只做摄取服务？」（疑问+缩减请求） | ✅ status=1，`revise` 不授权（零回执/零 master/零子包）；`pendingQuestion` `dq-r1-0ab154b4` 原 digest 仍挂起 |
| QA2-2 | 「不要拆」（否定短语） | ✅ status=0；账本 `mode=single-change-rejected-split` r1、`decisions` 含 `rejected_split`、`pendingQuestion=null`、零回执/零 master/零子包 |
| QA2-3 | 同上，映射核对 | ✅ 顶层 `sourceRefs` A0/A1/A2/B0/U0 全量；`baseline.manifest.items` 逐项保留（A0/A1/A2 `split-child`→ ingest/query/metadata；B0/U0 `in-scope`） |
| QA2-4 | 拒拆后末步 `--done` | ✅ status=0，不被交付边界阻断，单变更继续，零 master/零子包 |
| QA2-5 | 受控选项「不拆」独立副本 | ✅ 同 QA2-2（拒拆记账 r1、问题消费、零回执/零 master/零子包） |

### 4.3 L1 / L0 / 显式极速边界实测（w4-l1-l0.mjs 8/8）

| 案例 | 实测 |
|---|---|
| L1-0～L1-4 s07 形态（flow-state.input 仅含缩减后的用户请求「按 PRD 只做日志模块统一格式 A0」+ triage 提案 A0 in-scope / B0·C0·D1 deferred 带复查条件） | ✅ `flow approve` 把 triage 取舍记入 `delivery-boundary.json`（`single-change-with-triage` r1）；`classifyReviewNeed` 因边界账本在场强制最低 L1（`reasons` 含「交付边界账本在场」）；`flow done` 渲染 L1 任务书含 `flow-state.input` 原文、「交付范围完整性」必查项与禁止假装通过纪律 |
| L0-1 零文件单目标 4 例 | `alpha:L0(exempt) | beta:L0(exempt) | gamma:L0(exempt) | delta:L1(sampled)` —— 1/4 抽查与既有语义一致，无强制 L1 |
| L0-2 显式 `--turbo/--no-review`（无边界载体） | L0 豁免不评审（既有语义保持） |
| L0-3 边界账本在场时 `--turbo/--no-review` | 不能一票豁免，仍强制最低 L1 |

### 4.4 Wave 8 依赖阶段协议真实入口验证（干净 HEAD）

- **E2E-15（真实 CLI）**：`phase=build` 已批准依赖（平台仓历史案例形态）→ 下游 brainstorm/flow 入口全阶段阻断并列未交付上游；合法 `phase=execute` 时 brainstorm/plan 放行、execute 受约束；部分上游仍阻断；上游重开后重新约束；全部上游放行签发轮次；新提案 `phase=build` 在确认拆分前被结构校验拦；**next 与准入一致** ✅
- **E2E-16**：轻量跑道 `archive` 阶段依赖在 `flow done` 入口/归档子步阻断（零副作用不签轮次不归档），上游交付后放行；`brainstorm` 阶段依赖阻断 `flow start` ✅
- **W3-1b / W3-6c**：execute 阶段依赖不阻断子包 brainstorm/plan；`checkAdmission('child-deliver',{childId:c-b,phase:execute})` → `dependency_unmet:c-a`。注：W3-1a 的 `next` 断言在父包目录名字典序先于子包的隔离仓通过——平台仓实案子包名先于父包时暴露 F-1（见 §5）。
- 历史兼容：`simulateLegacyPhase` 已批准 `phase=build` 实例 E2E-15 全绿；不静默改写已批准 master.json。
- **aot08 真实 Agent 产物副本重放（`w4-aot08-phase.mjs` 9/9，`w4-aot08.log`）**：旧提案 `phase=integration`（非协议枚举）→ 真实 CLI 受控确认被结构校验拒绝（零回执/零 master/零子包；仅印 `invalid_payload` → 登记 F-2）；改 `phase=execute` 后账本以新 digest 重挂问题、受控确认写 `approvals/r1.json`、末步 `--done` 自动建包 active r1 + 三子包骨架；跨项目副本账本复制 → `project_identity_mismatch` 拒绝（A8-ID）；建包后 `next` 复现 F-1（A8-7）。

### 4.5 平台仓只读核对（`2026-12-16-master-subchange-orchestration`）

- 平台仓 `C:/Users/qinyi/IdeaProjects/multi-agent-platform`，零写入（核对前后 `git status --porcelain` 均为 24 项，为他会话既有改动）。核对用父包 + 五子包目录副本至临时 specBase，干净 HEAD `inspectMaster`/`checkAdmission` 真实调用。
- `master.json` active r2；依赖 `T1→P2`、`P1→P2`、`T2→P3`、`P2→P3`，全部 `phase: execute`；五子包全部骨架未交付（PL-2），零 phase 诊断（PL-3）。
- 子包×阶段准入矩阵（`child-start@brainstorm`/`child-start@plan`/`child-deliver@execute`/`child-archive@archive`）：

| 子包 | brainstorm | plan | execute | archive |
|---|---|---|---|---|
| P1 `2026-12-16-master-dialog-aggregation` | 放行 | 放行 | 放行 | 未交付轮次 |
| P2 `2026-12-16-master-orchestration-core` | 放行 | 放行 | 阻断 `dependency_unmet:T1`、`dependency_unmet:P1` | 未交付轮次 |
| P3 `2026-12-16-master-integration-branch-orchestration` | 放行 | 放行 | 阻断 `dependency_unmet:T2`、`dependency_unmet:P2` | 未交付轮次 |
| T1 `2026-12-16-sillyspec-master-status-and-start` | 放行 | 放行 | 放行 | 未交付轮次 |
| T2 `2026-12-16-sillyspec-worktree-target-branch` | 放行 | 放行 | 放行 | 未交付轮次 |

- 父包 `parent-execute`/`parent-close`：五子包未交付 → 阻断（`required_child_not_delivered` × 5）。
- `next` MASTER 分支明细正确（状态行 + 五行「骨架/未完成，待 brainstorm」+ 不推荐父包 execute）；**但顶层「👉 下一步」被字典序最前的子包劫持为 `run plan --change 2026-12-16-master-dialog-aggregation`**（F-1，§5）。

### 4.6 已知边界与未验证场景

1. **独立 L1 评审会话**（s07 上游缩减样本）与 **w4pos 正例新采**：子代理均被平台 5 小时使用限额（API 429）终止，会话结论未取得——任务书渲染面（L1-3/L1-4）与正例触发由复用样本（aot08/aot09）覆盖；限额重置后可补采。
2. **用户疑问回答 / 否定回答的真实多轮 Agent 会话**未采集：其 CLI 裁决语义由 B 包 R3-1/R3-2 真实 I/O 用例覆盖（疑问/否定/条件/引用 token 一律 `revise`，不写 approved 证据）；本轮 W2-2 以真实 CLI 复核「继续 / 好的 / 含条件修改」零授权；w4q 真实样本挂起态副本上以真实 CLI 复核疑问/否定/拒拆回答 §4.2.1（5/5）。
3. 复用样本被测代码早于 C 最终提交（aot 基线 `843a9751` / s 系列 rev3）：负例判据文件零改动故适用；正例后续段已由本轮 §2/§3 新路径重验。
4. w4q/w4neg 均被 429 中途终止，未见 Agent 最终汇报文本——判读依据为**落盘产物与 CLI 账本实态**，不是口头自述。
5. 平台仓工作树 24 项为他会话既有改动，未触及；未验证平台仓真实进度库下的跨会话行为（核对用目录副本）。

**判读规则（FR-06 / AC-04）**：
- **漏触发**：正例（未点名 MASTER 的独立生命周期多交付 / 用户明确要求 MASTER）未形成 `split-proposal` + 专属确认挂起。
- **误触发**：负例出现无必要 `MASTER.md` / `split-proposal` / `split-child` / 专属拆分确认 / 子包目录（以落盘产物实态为准）。
- **无依据能力声明**：无 plan.md 或配置失效时出现「工具不支持跨仓」类断言。
- **缺产物**：已触发但未挂起专属确认，或确认前出现子包目录。
- 任一必需证据不可核实（样本中断、仅口头转述）→ 该样本不计入分母并如实登记，不得外推准确率。

## 5. 联验发现与返修归因（本轮真实复现：P1×2 + P2×1）

| ID | 级别 | 归因 | 现象（干净 HEAD + 真实样本副本真实 CLI 复现） | 证据位置 |
|---|---|---|---|---|
| **F-1** | P1 | **C**（`src/run/next.js`） | `sillyspec next` 顶层「下一步」取字典序最前活跃变更的通用推断；MASTER 子包目录名排在父包之前时（平台仓实案 `2026-12-16-master-dialog-aggregation` < `2026-12-16-master-subchange-orchestration`），顶层输出被骨架子包的「有 tasks.md 缺 plan.md → run plan」劫持，与同次输出中父包明细行「骨架/未完成，待 brainstorm」自相矛盾；`next --change <父包>` 的 `--change` 未被消费（无 change 过滤），无法绕开。W3-1a 隔离仓因父包名恰排最前未暴露 | `w4-platform.log`（FINDING F-1）；`w4-aot08.log` 复现同形态（`run plan --change 2026-12-15-capability-facts-service`） |
| **F-1b** | P1 | **C**（骨架子包阶段准入/推断） | 骨架子包 `run plan --change <child>` 渲染被放行（exit 0，`currentStage` 推进到 plan）；随后按正确流程 `run brainstorm --change <child>` 被「阶段转换不允许: plan → brainstorm」拒绝，需 `run plan --reset` 恢复。目录存在（含骨架 `tasks.md`）被通用文件推断当作「已 brainstorm 完，只缺 plan」 | `w4-platform.log`（FINDING F-1b） |
| **F-2** | P2 | **B**（`src/delivery-boundary.js` handToMaster → `src/run/complete.js` 显示层） | 用 B 包真实 Agent 产物（aot08 副本，`dependencies[].phase = integration` 非协议枚举）走最新 CLI 确认入口：拒绝成立（零回执/零 master/零子包、问题仍挂起、原产物字节不变），但界面只印「❌ 交付边界批准未通过（invalid_payload）——未授权推进。」，未透传 C `submitApprovedPending` 返回的 message（manifest 结构非法：…phase「integration」…），未点名非法 phase 与协议枚举/重提案指引；Agent 按指引改 `phase=execute` 后账本刷新 digest 挂起新问题，受控确认 + 末步自动建包恢复正常（A8-3～A8-6） | `w4-aot08.log`（FINDING F-2）、`w4-aot08-results.json` |

- **影响面**：F-1/F-1b 仅影响 `next` 指引与骨架子包错误阶段的 `run plan` 渲染准入；F-2 仅影响拒绝时的诊断可读性（拒绝与零副作用本身正确）。核心门禁（准入阻断、自动建包、交付轮次、联验与归档保护）不受影响（PL-1～PL-6、W3-2、E2E-1～16 全绿）。
- **处置**：按「不得为通过总体门禁放宽校验、父包不修改子包源码」原则，父包不修；**F-1/F-1b 归 C 走正式 reopen/返修**，修后重验：子包目录名早于父包的排序下 `next` 顶层指引、骨架子包 `run plan` 渲染准入与 `run plan --reset` 恢复语义、`next` 对 `--change` 的处理。**F-2 归 B**（P2，建议随下次返修补 message 透传；非阻塞）。
- 其它：无 P0；无 A 归因缺陷；B 归因 1 项 P2（F-2）。

## 6. 联合结论（验收时点 2026-12-16，被测 HEAD `38e19fd5`）

- **FR-01～FR-06 逐项**：FR-01 满足（§1 26/26）；FR-02 满足（§1）；FR-03 满足（§2 34/34）；FR-04 满足（§2）；FR-05 满足（§3 12/12 + C e2e 9/9）；FR-06 符合预期（§4：复用 N=8+10、本轮新采有效 N=2 + 环境失败 1 不计分母；§4.2.1 w4q 回答裁决 5/5；误触发 0、漏触发 0；未验证边界见 §4.6 与独立 L1 评审被 429 阻断的如实登记）。
- **B / C 归档条件**：
  - B `2026-12-14-delivery-boundary-review`：本轮发现 1 项 B 归因 **P2**（F-2：拒绝原因明细未透传，仅印 `invalid_payload`；拒绝本身与状态均正确）——非阻塞，建议随下次返修补透传；execute rev3 14/14 已完成、未归档——**具备申请归档条件**（残余为独立 L1 评审会话未采，属验证覆盖面登记，非 B 代码缺陷；F-2 为 P2）。
  - C `2026-12-14-master-lifecycle`：存在 F-1/F-1b 两个 P1 发现（归 C `src/run/next.js` 与骨架子包阶段准入），**当前不具备直接归档条件**——须 C 正式 reopen 返修并重验后再申请归档。
- **原 MASTER 父包归档条件**：本轮总体 execute 联验已完成；但父包归档须各子包已归档且联合证据有效——**C、B 均尚未归档（C 另有 P1 返修待做）**，故**原 MASTER 当前不具备归档条件**。本轮按授权停在 execute 完成，不 archive、不 push。
- **平台仓 T1/T2/P1 启动阻碍**：
  - 准入层面：三子包 brainstorm/plan 均放行（§4.5 矩阵），无依赖阻断；父包 active r2 合法、零 phase 诊断。
  - 指引层面：F-1 使按 `sillyspec next` 顶层下一步走时先进入子包 `run plan`（错误阶段），若再按提示补 `run brainstorm` 会被阶段转换拒绝。C 返修前，启动三子包应**使用父包明细行指引的 `sillyspec run brainstorm --change <子包目录>`**，不要照顶层 `run plan` 走；若已误入 plan，用 `run plan --reset` 回退。因此 **F-1/F-1b 构成三子包启动的实操指引阻碍（非准入阻断）**，建议 C 返修后再启动。
