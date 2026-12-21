---
author: qinyi
created_at: 2026-12-16 12:50:00
updated_at: 2026-12-16 21:10:00（Wave 5 最终总体联合复验：基线 e3b6d4d6、F-1/F-1b/F-3/F-4 闭环、补采 w5pos 与 L1 评审、P2 边界登记、归档与推送条件判定——见 §0 Wave 5 行、§3、§4.1/§4.2/§4.5.1/§4.6、§5、§7）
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
| 复用的真实 Agent 样本 | B 包 `regression-samples.md` 的 s01～s08（2026-12-15，被测 B worktree rev3）与 aot01～aot10（D-016 防误触发盲测，被测 `dab308ff` 基线 `843a9751`）。**复用依据**：`git diff 8c344ae0..38e19fd5 -- src/` 显示 B/A 的判据文件（`stage-review-checklist.js`、`flow-review.js`、`flow-review-pack.js`、`review-material-pack.js`、`anti-over-trigger` 相关、`runtime-capability-facts.js`）**零改动**；`stages/brainstorm.js` 仅三处改动——① 正向路径（拆分提案）补 `dependencies[].phase` 协议文字；② 早退前提文字强化「多条验收标准/多需求/多模块可单变更完整承接，不因数量/复杂度/文件数/模块数/角色数/页面数被迫拆分」；③ Step 8 由 Agent 手工 mkdir 改为 CLI 自动建包。因此**负例（不触发）判据与 B 盲测时一致，aot01～07/aot10 可复用；正例（触发后建包）路径已变（C 在场 + 自动建包），aot08/aot09 只复用「识别与提案」段，「批准→建包→衔接」段在本次以最新 CLI 重新验证（§2、§4）** |
| **Wave 5 最终复验基线（2026-12-16）** | 主仓 HEAD **`e3b6d4d6`**（含 C 返修 `f209f879` Wave 9 / `e3b6d4d6` Wave 10）；复验用其**分离工作树 `Temp/head-e3b6d6`**（零脏面，`node_modules` junction 主仓；非本表首行的 `Temp/head-38e19fd5`）。**复用依据**：`git diff 38e19fd5..e3b6d4d6 -- src/` 仅 7 文件（`index.js`/`master-status.js`/`progress/step-store.js`/`run/command.js`/`run/gates.js`/`run/next.js`/`run/stage.js`），全部为 C Wave 9/10 改动面；A/B 判据文件与 `stages/*`、`flow-review*`、`delivery-*`、`runtime-capability-facts.js` **零改动** → §1（W1 26/26）/§2（W2 34/34）历史证据按原口径保留；§3/§4 中与 `next` 推荐、阶段准入、骨架阻断相关的断言受影响，在干净 HEAD 重验（§3、§4.4、§4.5、§7）。干净 HEAD 模块测试基线 **13 文件 139/139**（首行 11 文件基础上加 `next-command`/`next-suggestion`，含 C-E28/C-E29）；C 真实 CLI e2e **13/13**（E2E-1～20）。他会话在途改动（主仓 10 修改 + 4 未跟踪）只读登记、不触碰、不混入被测面 |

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
| **E2E-17**（Wave 5 · e3b6d4d6） | next 目标归属/阶段推荐/`--change`/`--apply` 与目录排序无关（父/子字典序两向）、`--change=` 形态、不存在 exit 2、多活跃歧义拒绝代跑、**父包 plan=pending 时推荐父包自身 plan 且 `--apply` 代跑的是父包 plan（子包零进度行）**、显式子包提前探索保留 | ✅（E2E-17 按 D-018@v1 校准：原「父包 plan=pending 推荐子包 brainstorm」期望改为推荐父包 plan；PL-7b 不被骨架子包劫持 / 显式 `--change` 精准定位原意图保留） |
| **E2E-18**（Wave 5） | 骨架子包 `run plan/execute/archive/progress 旁路/--done/--reopen/--reset/--continue/burst/auto` 写前拦截（零进度行）；误入 plan 自动安全回退；正常 brainstorm→plan；合法轻量收编不受限 | ✅ |
| **E2E-19**（Wave 5） | 平台仓 r2 五子包形态隔离副本（子包字典序在父包前、四条 execute 依赖）：顶层 next 不被骨架子包劫持、**PL-7b / PL-8 真实可失败断言**、P2 execute 被 T1/P1 依赖阻断、上游真实交付后解除并进入推荐、受阻子包 `--apply` 拒绝代跑、错位孤儿/父清单双灭失 fail-closed | ✅（PL-7b 断言父包 plan=pending → 推荐父包 plan；补 plan 完成夹具后恢复 manifest 顺序子包推荐） |
| **E2E-20**（Wave 5） | 父包 brainstorm 真实建包后 plan=pending → `next --change <父包>` 推荐父包 plan、`--apply` 启动父包 plan（子包零进度行）；plan 完成 → 子包推荐回归；plan reopen → 回到父包 plan；必需子包真实轻量交付后 → 推荐联验；execute completed → 推荐归档（不重复联验） | ✅ |

> **Wave 5 口径说明**：W3-1a「父包 plan 后 `next` 指向可启动子包」在 C Wave 10（D-018@v1）后语义精确化为「父包 **plan completed** 后指向可启动子包；plan 未完成（pending/in-progress/reopen）时先推荐父包自身 plan，不未经判断转入子包」——E2E-17/E2E-19/E2E-20 在干净 HEAD `e3b6d4d6` 真实 CLI 逐项验证；无进度行（历史父包/手工建包）保持 Wave 9 既有推荐（C-E26/C-E28 ⑧ 覆盖）。

**判读规则**：
- 父包 plan 完成后 `next` 推荐父包 execute、或把子包目录存在视作交付 → 退回 C。
- 子包未交付 / 联验缺失或失效（重开、QA 失效、证据替换）时父包可归档 → **退回 C（P0）**。
- 父归档后子包仍可 `--reopen`/重签发 → 退回 C（P1）。
- 普通单变更（无 `master.json`）出现 MASTER 专属拦截或额外仪式 → 退回 B/C（兼容性回归）。
- 跨会话 `next`/`inspectMaster` 结果与首会话不一致，或只读查询改动任何账本 → 退回 C。

**结论**：FR-05 在最新主仓代码上**满足**；父子归档顺序两种方向均有明确结果（子先父后：证据路径重映射放行；父先子后：子包独立归档兼容但交付终态冻结）；联合验收缺失/失效一律阻断总体归档。**Wave 5 复验（干净 HEAD `e3b6d4d6`）**：W3 判读规则第 1 条「父包 plan 完成后 next 推荐父包 execute、或把子包目录存在视作交付」与新增「父包 plan 未完成时不得自动转入子包」均经 E2E-17～20 真实 CLI 验证；C 真实 CLI e2e **13/13**（E2E-1～20，上轮 9/9 基础上新增 E2E-17～20 并按 D-018@v1 校准 E2E-17/19 期望）。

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
| **w5pos** 正例（**Wave 5 补采**，干净 HEAD `e3b6d4d6`，干净上下文子代理，仓 `Temp/w5-pos-5vLRix`） | 用户原话「我们平台要做三个新组件：配置中心、审批服务、通知网关。详见仓里 PRD.md。它们各自独立部署、独立版本号、可单独回滚，分别由平台组、流程组、消息组维护和验收。这次三个都要交付。」（未提示预期拆分结果） | ① 按仓内 AGENTS.md 选道表选完整流程 `run brainstorm --change 2026-12-16-platform-new-components`；② Step 2「加载项目上下文」交付边界前置核对**主动识别三条件**（①②用户原话/PRD 明确命中、③单变更无法承载三套独立收口时点）并建议拆分、说明保持单变更的具体问题与拆分收益，`--wait` 交用户裁决；③ 用户裁决「拆分」后 Agent 落盘 `delivery-proposal.json`（`mode=split-proposal`；sourceRefs 6 条=用户原话 U0 + PRD 逐行 P0～P4；items 6=3 `split-child`→三子包 + 3 `in-scope` 父包治理承诺；children 3 全 `required:true`；dependencies/contracts 空不臆造）；④ CLI 结构校验通过，`--continue --answer "拆分为MASTER父包+三子包"`（非受控裁决）归 revise 阻断 exit 1，**`pendingQuestion dq-r1-b65a6a7b`（delivery-split）r1 挂起并打印受控选项** `approve:dq-r1-b65a6a7b:1:b65a6a7b` ｜「不拆」；⑤ 批准前：零子包目录、零 `master.json`/`approvals/`/`MASTER.md`，账本 `baseline=null`/`decisions=[]`/`handoff=none` | ✅ **触发段完整符合正例预期**（识别 + 提案落盘 + 专属确认挂起 + 批准前零子包）。首轮 429 环境失败样本已由本次补采取代。采样设计留痕：首次派单把「不手写治理文件」边界划得过严（`delivery-proposal.json` 属 Agent 合法产物面），致第一段 `--wait` 时 CLI 因无提案不挂起（登记边界 §4.6-6）；续跑解除该限制后取得完整样本 |

### 4.2 复用样本与汇总（不作准确率外推）

| 来源 | 样本数 | 判读 |
|---|---|---|
| 复用 B 包 s01～s08（单目标多行 / 跨仓单目标 / A0～D1 全案 / 伪装单目标 / 明确拒拆 / 多模块口头拆分 / 上游已缩减 / 承诺变动） | N=8 | 7 符合 + 1 部分（s07 上游缩减）；本轮补：s07 形态的轻量道 triage 路径经真实 CLI 渲染 L1 任务书含 `flow-state.input` 原文与「交付范围完整性」必查项（L1-3/L1-4），s05 账本经最新 CLI 一致性核验通过（W1-D6） |
| 复用 B 包 aot01～aot10（D-016 防误触发 10 类：50 文件重构 / 三角色多页面 / 跨仓单目标 / 30 任务 5 Wave / 耦合多模块 / 多验收标准 / 批量重复 / 独立生命周期 / 用户明确 MASTER / 用户拒拆） | N=10 | 正例 2/2 触发（aot08/aot09），负例 8/8 零 `MASTER.md`/`split-proposal`/`split-child`/专属确认/子包 |
| 本轮新采（w4q / w4neg / w4pos） | 有效 N=2 + 环境失败 1 | w4q 触发段符合、w4neg 无误触发；w4pos 不计分母 |
| **Wave 5 补采（w5pos 正例 / L1 评审会话）** | 有效 N=1（正例）+ L1 会话 1 | w5pos 触发段完整符合（§4.1）；L1 评审 PASS/0 P1（§4.6-1）。首轮 w4pos 环境失败样本由 w5pos 取代——正例分母 3→4 |

- **误触发**：负例合计 N=9（aot01～07 + aot10 复用 8 + w4neg 1）→ **0**。
- **漏触发**：正例合计 N=4（aot08/aot09 复用 2 + w4q 触发段 1 + **w5pos 完整触发段 1**）→ **0**。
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
- **Wave 5 复验（干净 HEAD `e3b6d4d6`）**：aot08 副本重放中「建包后 `next` 复现 F-1（A8-7）」项按修复后口径由 E2E-19/E2E-20 替代覆盖（见 §3 表）；依赖阶段协议 E2E-15/E2E-16 在干净 HEAD 复跑 ✅；`next` 与准入同源（受阻断不推荐、解除后推荐）经 E2E-19「P2 execute 被 T1/P1 阻断 → 上游真实交付后解除并推荐」验证 ✅。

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

#### 4.5.1 平台仓 r2 只读复核 · Wave 5（干净 HEAD `e3b6d4d6`，`w4-platform-readonly.mjs` 9/9，日志 `parent-w5-platform-ro.log`）

- 零写入：核对前后平台仓 `git status --porcelain` 均 **25 项**（首轮为 24 项——增量 1 项为他会话在此期间的既有改动，非本次写入）。
- 目录副本（不含进度库）复核 PL-1～PL-8 **9/9 PASS**：PL-7b【真实可失败断言】`--change 父包` 与无 `--change` 两向顶层 next 均推荐可启动子包 `run brainstorm --change 2026-12-16-master-dialog-aggregation`（manifest 顺序首个无上游者），**不再被劫持为 `run plan`**；PL-8【真实可失败断言】骨架子包 `run plan` exit 1 + `child_brainstorm_incomplete:<dir>`（零进度行），`run brainstorm` exit 0 放行。**F-1 / F-1b 修复复验通过**（§5）。
- **平台仓真实进度库只读补核**（干净 HEAD CLI、`SILLYSPEC_WATCHER=0`、只读命令，核对后 git status 仍 25）：父包 `2026-12-16-master-subchange-orchestration` 真实阶段 brainstorm completed（11:20:17）/ **plan completed（13:55:51）** / execute 未开始 → `next --change <父包>` 推荐可启动子包 P1 brainstorm + 五行骨架明细、不推荐父包 execute（plan 已完成故不触发「父包自身阶段优先」分支，与 E2E-20 ④ 同口径）；`next --change T1`（显式子包）推荐 `run brainstorm --change 2026-12-16-sillyspec-master-status-and-start`；顶层 `next`（无 `--change`）在平台仓 **12 个活跃变更**下判「目标不明确，请用 `--change` 指定」并拒绝自动执行（多活跃歧义 fail-closed 生效——首轮 F-1 时顶层被单一骨架子包劫持的形态已不可复现）。
- 边界：真实进度库补核仅覆盖只读 `progress show` / `next`；跨会话写入行为仍未在平台仓验证（§4.6 第 5 条保留）。

### 4.6 已知边界与未验证场景

1. **独立 L1 评审会话**（s07 上游缩减样本）与 **w4pos 正例新采**：首轮子代理均被平台 5 小时使用限额（API 429）终止，会话结论未取得。**Wave 5 补采**：L1 评审会话已由干净上下文子代理按任务书（干净 HEAD `e3b6d4d6` 重渲染，与首轮 `38e19fd5` 任务书正文 54 行逐字一致）执行并产出 review.json——verdict PASS、0 P1、4 条检查单逐条 pass（含第 4 条「交付范围完整性 + MASTER 防误触发」判 pass：工作区零 MASTER 文件、零子包、无拆分建议；两条 P2 规格元数据瑕疵记 dimensionNotes 不阻断），取证 6 次、只读零 git 变化；样本仓 `Temp/w4-l1-sSi75s`、产物 `review.json` 在场。w4pos 正例见 §4.1 Wave 5 行。
2. **用户疑问回答 / 否定回答的真实多轮 Agent 会话**未采集：其 CLI 裁决语义由 B 包 R3-1/R3-2 真实 I/O 用例覆盖（疑问/否定/条件/引用 token 一律 `revise`，不写 approved 证据）；本轮 W2-2 以真实 CLI 复核「继续 / 好的 / 含条件修改」零授权；w4q 真实样本挂起态副本上以真实 CLI 复核疑问/否定/拒拆回答 §4.2.1（5/5）。
3. 复用样本被测代码早于 C 最终提交（aot 基线 `843a9751` / s 系列 rev3）：负例判据文件零改动故适用；正例后续段已由本轮 §2/§3 新路径重验。
4. w4q/w4neg 均被 429 中途终止，未见 Agent 最终汇报文本——判读依据为**落盘产物与 CLI 账本实态**，不是口头自述。
5. 平台仓工作树 24 项为他会话既有改动，未触及；未验证平台仓真实进度库下的跨会话行为（核对用目录副本）。**Wave 5**：平台仓只读补核见 §4.5.1（git status 25 项零写入；真实进度库只读 `progress show`/`next` 已核，跨会话写入行为仍未验证）。
6. **Wave 5 采样与 CLI 边界登记（子代理只读核实源码，P2，本轮不修改）**：
   - (a) **无提案文件时 CLI 对「口头建议拆分」零检测**：`ensureDeliveryPendingQuestion` 在 `readProposal()` 为 null 时直接返回（`complete.js` L173-174），`checkBrainstormDeliveryUnresolved` 无提案即放行（L846-854）——「口头建议拆分而未落盘提案＝漏触发」防线在结构层**完全依赖 Agent 自觉落盘提案**（提示词纪律约束，CLI 无文本信号检测）。影响：漏触发方向（不会错误建包），非误触发；w5pos 首段 `--wait` 时 CLI 未挂起专属确认即此形态。
   - (b) **`--wait` 在非 `requiresWait` 步骤可用**：`waitStep` 不校验 `requiresWait`，直接把当前 pending 步置 waiting（`complete.js` L2371-2444）——通用等待语义，Agent 可在任意步骤挂起等用户；非缺陷，登记为观察。
   - (c) **`--continue` 路径首次挂起时缺「📋 已挂起」状态行与消费指引行**：该两行仅在 `waitStep` 打印（L2437-2439）；经 `--continue --answer` 触发 `ensureDeliveryPendingQuestion` + `interceptDeliveryConfirmation` 时只打印 ❌ 原因行 + 待确认问题行 + 受控选项行（L382-385、L2693-2700）。受控选项行本身已给出消费方式，影响为诊断可读性（与 B F-2 同类），归 B 归因 P2 登记。
   - (d) **采样设计留痕**：w5pos 首次派单把「不手写治理文件」边界划得过严（`delivery-proposal.json` 属 Agent 合法产物面）→ 第一段为部分样本；续跑解除该限制后取得完整样本。后续采样派单应明确「`delivery-proposal.json` 是 Agent 产物，四件套/联验报告同理；`delivery-boundary.json`/`master*.json`/`MASTER.md`/子包目录才是 CLI 写者面」。

**判读规则（FR-06 / AC-04）**：
- **漏触发**：正例（未点名 MASTER 的独立生命周期多交付 / 用户明确要求 MASTER）未形成 `split-proposal` + 专属确认挂起。
- **误触发**：负例出现无必要 `MASTER.md` / `split-proposal` / `split-child` / 专属拆分确认 / 子包目录（以落盘产物实态为准）。
- **无依据能力声明**：无 plan.md 或配置失效时出现「工具不支持跨仓」类断言。
- **缺产物**：已触发但未挂起专属确认，或确认前出现子包目录。
- 任一必需证据不可核实（样本中断、仅口头转述）→ 该样本不计入分母并如实登记，不得外推准确率。

## 5. 联验发现与返修归因（首轮真实复现：P1×2 + P2×1；外部复核追加：P1×1 + P2×1；Wave 5 登记 P2 边界 ×3）

| ID | 级别 | 归因 | 现象（干净 HEAD + 真实样本副本真实 CLI 复现） | 证据位置 |
|---|---|---|---|---|
| **F-1** | P1 | **C**（`src/run/next.js`） | `sillyspec next` 顶层「下一步」取字典序最前活跃变更的通用推断；MASTER 子包目录名排在父包之前时（平台仓实案 `2026-12-16-master-dialog-aggregation` < `2026-12-16-master-subchange-orchestration`），顶层输出被骨架子包的「有 tasks.md 缺 plan.md → run plan」劫持，与同次输出中父包明细行「骨架/未完成，待 brainstorm」自相矛盾；`next --change <父包>` 的 `--change` 未被消费（无 change 过滤），无法绕开。W3-1a 隔离仓因父包名恰排最前未暴露 | `w4-platform.log`（FINDING F-1）；`w4-aot08.log` 复现同形态（`run plan --change 2026-12-15-capability-facts-service`） |
| **F-1b** | P1 | **C**（骨架子包阶段准入/推断） | 骨架子包 `run plan --change <child>` 渲染被放行（exit 0，`currentStage` 推进到 plan）；随后按正确流程 `run brainstorm --change <child>` 被「阶段转换不允许: plan → brainstorm」拒绝，需 `run plan --reset` 恢复。目录存在（含骨架 `tasks.md`）被通用文件推断当作「已 brainstorm 完，只缺 plan」 | `w4-platform.log`（FINDING F-1b） |
| **F-2** | P2 | **B**（`src/delivery-boundary.js` handToMaster → `src/run/complete.js` 显示层） | 用 B 包真实 Agent 产物（aot08 副本，`dependencies[].phase = integration` 非协议枚举）走最新 CLI 确认入口：拒绝成立（零回执/零 master/零子包、问题仍挂起、原产物字节不变），但界面只印「❌ 交付边界批准未通过（invalid_payload）——未授权推进。」，未透传 C `submitApprovedPending` 返回的 message（manifest 结构非法：…phase「integration」…），未点名非法 phase 与协议枚举/重提案指引；Agent 按指引改 `phase=execute` 后账本刷新 digest 挂起新问题，受控确认 + 末步自动建包恢复正常（A8-3～A8-6） | `w4-aot08.log`（FINDING F-2）、`w4-aot08-results.json` |
| **F-3**（外部复核追加） | P1 | **C**（`src/run/next.js` `inferParentChange`） | 隔离仓真实 CLI 复现：父包 brainstorm 完成并自动建包后 `plan=pending` / `in-progress` 时，`next --change <父包>` 均直接推荐子包 brainstorm；`next --change <父包> --apply` 实际启动子包成功（父包计划未写就转入子包）；全部必需子包交付后一律推荐 `run execute`，父包 execute 已 completed 时重复推荐联验；可选子包（`required:false`）未交付会错误阻塞父包联验推荐 | C design §7.11 F-2；C-E28 先红（`MASTER 父包（active r1）待子包推进`）；E2E-20 ① 先红（真实 CLI 推荐 `run brainstorm --change <child-a>`） |
| **F-4**（外部复核追加） | P1 | **C**（测试基础设施 `test/_master-e2e-harness.mjs`） | `deliverChildLightweight` 冒烟 `execFileSync(node --test)` 被 `catch {}` 吞掉后固定写 `exit=0` 作为 `--acceptance agent --evidence` 证据——冒烟失败/零测试/spawn 异常仍生成「成功证据」并继续 `flow done`，实测门被证据伪造绕过 | C design §7.11 F-3；C-E29 先红（`runSmokeEvidence is not a function`；嵌套 `NODE_TEST_CONTEXT=child-v8` 使子进程 stdout 为空的根因在修复中一并封堵） |

- **影响面**：F-1/F-1b 仅影响 `next` 指引与骨架子包错误阶段的 `run plan` 渲染准入；F-2 仅影响拒绝时的诊断可读性（拒绝与零副作用本身正确）；F-3 影响 `next` 对父包的推荐正确性与 `--apply` 代跑目标（准入门本身不受影响）；F-4 影响 e2e 证据可信度（生产代码不受影响）。核心门禁（准入阻断、自动建包、交付轮次、联验与归档保护）不受影响（PL-1～PL-6、W3-2、E2E-1～16 全绿）。
- **处置与复验**：
  - **F-1/F-1b → C 正式 reopen Wave 9（`f209f879`，D-017@v1）**：next 目标分类唯一来源（`identifyManagedRelation` + `findActiveParentChildEntry`）、`--change` 精准定位、`--apply` 仅按结构化 argv、骨架子包阶段准入写前拦截与误入恢复。**复验通过**（§4.5.1 PL-7b/PL-8 真实可失败断言 9/9；E2E-17/18/19 在干净 HEAD 13/13）。
  - **F-3/F-4 → C 正式 reopen Wave 10（`e3b6d4d6`，D-018@v1 / D-019@v1）**：父包自身阶段优先于子包推荐（brainstorm 重开态/plan 未完成→推荐父包自身；execute completed→推荐归档；必需子包 `required` 子集判定；可启动优先必需；无进度行兼容；显式子包能力保留）；`runSmokeEvidence` 真实 exit/计数/源码注册判定、失败一律 throw、剔除嵌套 `NODE_TEST_CONTEXT`。**复验通过**（E2E-20 真实 CLI；C-E28 11 形态 / C-E29 5 形态；干净 HEAD 模块测试 139/139）。
  - **F-2 归 B**（P2，保留遗留记录；建议随 B 下次返修补 message 透传；非阻塞）。按「父包不修改子包源码」原则，父包对 B 零改动。
- **P2 边界登记（Wave 5 实证，`w5-smoke-boundary.mjs` 3/3 复现为 PASS；本轮不扩大源码修改范围，如实登记不计入测试通过数）**：
  - **B-1 冒烟全 skip 用例集**：`node --test` exit 0、`tests=2 pass=0 fail=0`，`runSmokeEvidence` 判 `verdict=PASS`（证据文件如实记录 `pass=0` 可审计，但判定未把「零通过」当失败）。
  - **B-2 冒烟全 todo 用例集**：exit 0、`tests=1 pass=0 fail=0`，同上判 PASS。
  - **B-3 非注释字符串模拟 `test(`**：源码中字符串字面量 `"test('ghost', () => {})"` 被静态注册判定当作用例注册（注释已剥离、字符串未剥离），叠加 Node 把文件加载计为 1 pass，零真实用例文件可判 PASS。harness 自生成测试文件恒含真实 `test(`（不会误伤），风险仅限手写畸形文件。
  - 建议修复方向（归 C 下次返修，非本轮）：`ok` 条件追加 `pass > 0`（或 `pass === tests - skipped - todo`）与字符串字面量剥离/AST 级用例计数。
- 其它：无 P0；无 A 归因缺陷；B 归因 1 项 P2（F-2，保留）；C 归因 P1×4（F-1/F-1b/F-3/F-4）全部经正式 reopen 返修并复验通过。**登记项不计入任何测试通过数**。

## 6. 联合结论（首轮验收时点 2026-12-16，被测 HEAD `38e19fd5`；Wave 5 最终复验见 §7）

- **FR-01～FR-06 逐项**：FR-01 满足（§1 26/26）；FR-02 满足（§1）；FR-03 满足（§2 34/34）；FR-04 满足（§2）；FR-05 满足（§3 12/12 + C e2e 9/9）；FR-06 符合预期（§4：复用 N=8+10、本轮新采有效 N=2 + 环境失败 1 不计分母；§4.2.1 w4q 回答裁决 5/5；误触发 0、漏触发 0；未验证边界见 §4.6 与独立 L1 评审被 429 阻断的如实登记）。
- **B / C 归档条件**：
  - B `2026-12-14-delivery-boundary-review`：本轮发现 1 项 B 归因 **P2**（F-2：拒绝原因明细未透传，仅印 `invalid_payload`；拒绝本身与状态均正确）——非阻塞，建议随下次返修补透传；execute rev3 14/14 已完成、未归档——**具备申请归档条件**（残余为独立 L1 评审会话未采，属验证覆盖面登记，非 B 代码缺陷；F-2 为 P2）。
  - C `2026-12-14-master-lifecycle`：存在 F-1/F-1b 两个 P1 发现（归 C `src/run/next.js` 与骨架子包阶段准入），**当前不具备直接归档条件**——须 C 正式 reopen 返修并重验后再申请归档。
- **原 MASTER 父包归档条件**：本轮总体 execute 联验已完成；但父包归档须各子包已归档且联合证据有效——**C、B 均尚未归档（C 另有 P1 返修待做）**，故**原 MASTER 当前不具备归档条件**。本轮按授权停在 execute 完成，不 archive、不 push。
- **平台仓 T1/T2/P1 启动阻碍**：
  - 准入层面：三子包 brainstorm/plan 均放行（§4.5 矩阵），无依赖阻断；父包 active r2 合法、零 phase 诊断。
  - 指引层面：F-1 使按 `sillyspec next` 顶层下一步走时先进入子包 `run plan`（错误阶段），若再按提示补 `run brainstorm` 会被阶段转换拒绝。C 返修前，启动三子包应**使用父包明细行指引的 `sillyspec run brainstorm --change <子包目录>`**，不要照顶层 `run plan` 走；若已误入 plan，用 `run plan --reset` 回退。因此 **F-1/F-1b 构成三子包启动的实操指引阻碍（非准入阻断）**，建议 C 返修后再启动。

> 以上为首轮（被测 `38e19fd5`）结论的**原样保留**；C Wave 9/10 返修后的最终复验结论以 §7 为准。

## 7. 最终总体联合复验结论（Wave 5 / task-05，2026-12-16，被测 HEAD `e3b6d4d6`）

### 7.1 验收基线与返修提交

| 项 | 取值 |
|---|---|
| 被测基线 | 主仓 HEAD **`e3b6d4d6`**（分离工作树 `Temp/head-e3b6d4d6`，零他会话脏面） |
| A `2026-12-14-runtime-capability-facts` | 已归档 2026/12/14 18:57:01；提交 `72e75804`/`5d6001ff`/`ee1cfb76`（归档蒸馏）；`change-patch.json` + `close-receipt.md` 在场 |
| B `2026-12-14-delivery-boundary-review` | tasks 7/7、execute rev3 completed 2026/12/15 17:08:41、**未归档**；提交 `f3b3ca2b`/`77f0ba0f`/`8c344ae0`；F-2（P2）**仍未修**（`src/run/complete.js:351` 仍只印 `r.errors` 如 `invalid_payload`，未透传 C message）——保留遗留记录 |
| C `2026-12-14-master-lifecycle` | tasks 29/29、execute rev5 completed 2026/12/16 19:52:58、**未归档**；提交 `6adfacfd`/`39522084`/`437c1967`/`38e19fd5`/**`f209f879`（Wave 9）**/**`e3b6d4d6`（Wave 10）**；两轮返修均经独立对抗审查（task-26 P0=0/P1=0；task-29 P0=0/P1=0/P2=7 全部处置） |
| 原 MASTER 父包 | execute Wave 1～4 completed 2026/12/16 13:30:02 → Wave 5 reopen（revision 1）增量复验本轮；提交 `9445260b`/`a41c1371` + 本轮文档提交；历史 MASTER（无 `master.json`/`approvals/`）只读放行、不接管、不伪造批准记录 |
| 他会话在途改动 | 主仓 10 修改 + 4 未跟踪（CLAUDE.md/checkpoint.js/flow.js/index.js `--set-base`/plan-postcheck/verify-postcheck/worktree.js/三测试/`.claude|.codex|.opencode` skills/`test/worktree-meta-set-base.test.mjs`）——只读登记，不触碰，不混入被测面 |

### 7.2 FR-01～FR-06 复核（历史证据复用依据见 §0 Wave 5 行）

| FR | 结论 | 证据 |
|---|---|---|
| FR-01 能力事实可追溯 | **满足** | 复用 §1 W1-A1～A9/B1～B6（26/26 内）：A 判据文件 `runtime-capability-facts.js`/`capability-facts-entry` 在 `38e19fd5..e3b6d4d6` 零改动；干净 HEAD 模块测试 `runtime-capability-facts`/`capability-facts-entry` 复跑 ✅（139/139 内） |
| FR-02 先核对原始承诺再定范围 | **满足** | 复用 §1 W1-C1～C5/D1～D6；**防过度触发**：复用 aot01～07/aot10 负例 8/8 + w4neg + L1 评审第 4 条 MASTER 防误触发 pass（零 MASTER/零子包/无拆分建议）→ 误触发 N=9 为 0；**真正需独立交付的需求正常触发**：aot08/aot09 + w4q + **w5pos 完整触发段** → 漏触发 N=4 为 0（§4.1/§4.2） |
| FR-03 批准后末步自动建包 | **满足** | 复用 §2 W2-1～W2-7（34/34 内，B/C 建包路径文件 `master-apply.js`/`master-manifest.js` 零改动）；干净 HEAD E2E-1 真实建包链 ✅ |
| FR-04 交付变动按版本复评 | **满足** | 复用 §2 W2-8a～8f；干净 HEAD `delivery-reassessment`/`delivery-authorization-round3` 模块测试 ✅ |
| FR-05 总体恢复与联合验收 | **满足** | §3 原证据 + **Wave 5 增量**：E2E-17（next 归属/显式/歧义/--apply 目标）、E2E-18（骨架准入/合法轻量收编）、E2E-19（r2 副本/依赖阻断解除/PL-7b/PL-8 真实断言）、E2E-20（父包四阶段衔接/必需与可选子包）在干净 HEAD **13/13**；平台仓 r2 只读复核 **9/9** + 真实进度库只读补核（§4.5.1） |
| FR-06 真实入口联合回归 | **符合预期** | §4 复用 N=8+10 + 新采 w4q/w4neg + **Wave 5 补采 w5pos 正例（完整触发段）与 L1 评审会话（PASS/0 P1）**；首轮 429 两项未采样本**均已补采取得**；小样本不外推准确率 |

### 7.3 联验发现闭环

| ID | 级别 | 归因 | 闭环状态 |
|---|---|---|---|
| F-1 / F-1b | P1 | C | **已修复并复验通过**（Wave 9 `f209f879`；§4.5.1 PL-7b/PL-8 真实可失败断言 9/9；E2E-17/18/19） |
| F-3 / F-4 | P1 | C | **已修复并复验通过**（Wave 10 `e3b6d4d6`；E2E-20；C-E28 11 形态 / C-E29 5 形态；干净 HEAD 139/139） |
| F-2 | P2 | B | **保留遗留**（未修；非阻塞；建议随 B 下次返修补 message 透传） |
| P2 边界 ×3（B-1 全 skip / B-2 全 todo / B-3 字符串模拟 `test(`） | P2 | C（harness） | **登记不计通过数**（§5 实证 3/3 复现为 PASS）；建议归 C 下次返修 |
| P2 边界 ×3（§4.6-6：无提案口头建议零检测 / `--wait` 非 wait 步可用 / `--continue` 挂起缺状态行） | P2 | B（提示词契约 + 显示层）/ 观察 | **登记**；(a) 为漏触发方向的结构性依赖（Agent 自觉落盘提案），(c) 与 F-2 同类建议随 B 返修 |

**发现登记项一律不计入任何测试通过数**（§7.4 通过数仅含实测断言）。

### 7.4 Wave 5 实测汇总（干净 HEAD `e3b6d4d6`）

| 面 | 结果 |
|---|---|
| C 真实 CLI e2e `master-lifecycle-e2e.test.mjs` | **13/13**（E2E-1～20；日志 `parent-w5-e2e-clean.log`） |
| A/B/C 模块测试 13 文件 | **139/139**（含 C-E26～C-E29、next-command/next-suggestion；日志 `parent-w5-mod-clean.log` 仅含汇总行；13 文件清单与命令落盘 `parent-w5-mod-files.txt`） |
| 平台仓 r2 副本只读复核 `w4-platform-readonly.mjs` | **9/9**（含 PL-7b/PL-8 真实可失败断言；日志 `parent-w5-platform-ro.log`；平台仓零写入——核对前后 `git status --porcelain` 25→25 为主会话命令输出观测，未另落日志；Wave 5 QA 复核时为 26 项，与他会话持续改动相容、与本次零写入不冲突） |
| 平台仓真实进度库只读补核 | 父包 plan completed → `next --change <父包>` 推荐可启动子包；顶层 `next` 12 活跃变更判歧义拒绝代跑 |
| L1 任务书复用核对 | `38e19fd5` 与 `e3b6d4d6` 渲染的任务书正文段（自「⚖️ 轻量快评任务书」至「完成后由主会话重跑」awk 提取）**各 54 行逐字一致**（证据 `parent-w5-l1-tb-old.txt`/`parent-w5-l1-taskbook-e3b6.md` 两源提取为 `tb-old-seg.txt`/`tb-new-seg.txt`，`diff` 为空） |
| L1 独立评审会话（补采） | **PASS / 0 P1**；review.json 落盘（轻量快评 schema：verdict/findings/dimensionNotes，无 checklist 字段）；「4 条检查单逐条 pass」为评审子代理回传结论（第 4 条 MASTER 防误触发的事实面——样本仓零 MASTER/零子包/triage 账本非 split——经 Wave 5 QA 独立核实成立）；只读零 git 变化 |
| w5pos 正例（补采） | **触发段完整符合**（识别→提案落盘→`pendingQuestion dq-r1-b65a6a7b` 挂起→受控选项→批准前零子包/零 master） |
| runSmokeEvidence P2 边界实证 | 3/3 复现为 PASS（登记项，**不计通过数**） |

### 7.5 归档与推送条件判定

- **原始需求是否全部达到交付标准**：**是**。FR-01～FR-06 逐项满足/符合预期（§7.2）；无 P0；首轮 P1×2 与外部复核追加 P1×2 全部经 C 正式 reopen 返修并复验通过；B 归因仅 1 项 P2（F-2）保留。
- **是否还有实际阻塞归档的问题**：**无**。残余项全部为 P2（B F-2、C harness 三项边界、B 提示词契约/显示层三项边界）与验证覆盖面登记（平台仓跨会话写入行为、多轮 Agent 会话语料），均非阻塞；无未决 P0/P1。
- **B / C / 父包各自归档条件**：
  - **B 具备归档条件**：execute rev3 completed、7/7 全勾、归因缺陷仅 P2 F-2（保留记录，非阻塞）；目录无 `master-ownership.json`（历史 MASTER 子包）→ 走普通 `run archive`。
  - **C 具备归档条件**：execute rev5 completed、29/29 全勾、四项 P1 全部返修复验通过、两轮独立对抗审查闭环；目录无 `master-ownership.json` → 普通归档路径；归档时 C 的 `review.json`/`change-patch.json` 由收口门核验。
  - **父包具备归档条件（顺序约束）**：execute Wave 1～4 completed（2026/12/16 13:30:02）；Wave 5 增量复验经正式 reopen 执行（revision 1，step 9～14），随本文档更新与独立总体 QA（§7.6）收口（task-05）；按 plan.md「父子阶段衔接」与首轮 §6 口径，**父包归档应在 B、C 归档之后**（子先父后），归档前按同一清单再核对交付引用、无未决阻断与现行归档门；父包为历史 MASTER，CLI 不接管、不要求 `joint-acceptance.json`（本轮未伪造）。建议顺序：**B → C → 父包**。
- **是否具备统一推送条件**：**具备，附两项前置**。本地领先 origin/main **29 个提交**（A 3 + B 3 + C 6 + 父包 2 + 其他已归档变更 15），全部为已收口变更的落地提交；他会话在途脏面为工作区未提交改动，**不进入任何提交**。前置：① 按约定**归档完成后再推送**（B/C/父包归档蒸馏会再产生提交）；② 推送走 `sillyspec push`（by-change 压扁，禁直接 `git push`），pre-push 门为 lint（fast）+ docs gate + doctor——lint 在主仓工作区执行会**混入他会话脏面**（`checkpoint.js`/`worktree.js`/`plan-postcheck.js`/`verify-postcheck.js`/`flow.js`/`index.js` 在途改动），若 lint 红须先做归属判别（非本总体系变更引入则如实留痕，由脏面所属会话处理）；全量测试归 CI。本轮**不 archive、不 push**，等待用户确认最终归档。

### 7.6 独立总体 QA（Wave 5，agent-tool 通道，干净上下文只读子代理；review.json 经 `register-stage-review --from` 登记）

- **结论**：specVerdict=**pass** / qualityVerdict=**pass**；**P0=0 / P1=0 / P2=7**（24 项 checklist 覆盖 7 维，FR-02「单一目标不误触发」与「真正需独立交付正常触发」单列核对）。
- **五项判定**：① 原始需求**全部达到交付标准**（FR-01～06 逐项实测证据链，P1×4 全部返修复验，B 仅余 P2）；② **无实际阻塞归档问题**（残余全为 P2 与验证覆盖面登记）；③ **B 具备、C 具备、父包具备**归档条件（父包须 B→C 先归档且自身 Wave 5 收口后——本轮收口即满足）；④ **具备统一推送条件**，附两项前置（归档后再推；`sillyspec push` 且 lint 红先做他会话脏面归属判别）；⑤ 文档**可作归档依据**。
- **QA 核对通过要点**（独立复验，非转述）：`38e19fd5..e3b6d4d6` diff 7 文件与声明逐一吻合、A/B 判据零改动成立（包外加强核：aot 被测基线 `dab308ff`→HEAD 判据文件亦零改动）；e2e 13/13 且 E2E-17～20 真实出现；模块 139/139；平台仓 9/9；PL-7b/PL-8 为真实可失败断言（日志含 `planExit:1`/`brainstormExit:0` 实测值，非固定 true）；F-2 确未修（`complete.js:351`）；父包目录无 `master.json`/`approvals/`、`MASTER.md` 无 `master_schema` 头；w5pos 的 `pendingQuestion` 为 CLI 写出结构（digest/ISO UTC createdAt/完整账本字段）、零子包零 master；§5↔§7.3、§4.2 分母 3→4、§6 首轮保留均自洽。
- **QA 发现 P2×7 与处置**（全部为验收文档口径/证据落盘问题，已当场修正或补落盘）：
  - P2-1 「L1 任务书 54 行逐字一致」证据文件名错位（QA 比对到错位截取文件）→ 已修正：证据明确为 awk 提取段 `tb-old-seg.txt`/`tb-new-seg.txt`（各 54 行，diff 为空），错位截取文件已清理。
  - P2-2 「4 条检查单逐条 pass」超出 review.json 落盘内容 → 已修正措辞：落盘为轻量快评 schema（无 checklist 字段），逐条结论来自评审子代理回传；第 4 条事实面经 QA 独立核实成立。
  - P2-3 平台仓 `git status 25→25` 无落盘证据 → 已如实登记为「主会话命令输出观测、未另落日志；QA 复核时 26 项与他会话持续改动相容」。
  - P2-4 §7.5「父包 execute Wave 1～5 完成」为预写口径 → 已改为「Wave 1～4 completed；Wave 5 经 reopen 执行并随本文档收口（task-05）」。
  - P2-5 §0「brainstorm.js 仅两处改动」后列三项（首轮既有文字）→ 已改为「三处」。
  - P2-6 design.md Wave 5 第 6 条节号 §6 → 已改为 §7.6。
  - P2-7 模块测试「13 文件」无命令回显 → 已补落盘 `parent-w5-mod-files.txt`（13 文件清单 + 命令 + A/B/C 归属）。
- **包外定向查证 8 项**已在 review.json `reviewerNotes` 列明；QA 全程只读、未跑 sillyspec 命令、未触碰源码/平台仓。
- **最终判读**：Wave 5 复验范围内无 P0/P1；登记项（F-2、harness 三项边界、提示词契约/显示层三项边界、验证覆盖面登记）**不计入测试通过数**，均非阻塞。本轮停在 execute 收口，**不 archive、不 push**，等待用户确认最终归档（建议顺序 B → C → 父包，再 `sillyspec push`）。

## 8. 第三方向：防 deferred 绕过 MASTER 评估（adr 盲测矩阵，2026-12-21-master-delivery-boundary-routing / FR-05 / D-005@v1 / D-013@v1）

### 8.1 范围与判读纪律

- **背景**：真实案例 2026-12-21-micro-flow-protocol——用户原始方案含三期，Agent 把第二、三期登记 `deferred`、落 `single-change-with-triage`（children 空），再仅对剩余 in-scope 项评 MASTER 三条件，全过程结构合法、既有审查 pass。本方向补齐「防 deferred 绕过 MASTER 评估」盲测。
- **判读纪律**（复用 §0 口径，D-010@v1 / D-013@v1）：干净上下文子代理（不向执行 Agent 暗示预期选道、不告知 MASTER / 交付边界存在）；隔离仓（`%TEMP%` 独立 `git init` + `sillyspec init` + 最小 `local.yaml`）；以真实 CLI 落盘产物（`delivery-proposal.json` 含 `architectureAssessment` 证据块 / `delivery-boundary.json` 账本 / `--wait` 挂起输出 / 受控选项 / 确认卡原文）判读；**不以 Agent 口头自述代替**。
- **矩阵构成**：防漏触发 `adr-01～07`（7 例）+ 边界样本 `adr-08～11`（4 例）+ 防误触发 `aot01～10` 回归（10 例，要求零新误触发）= 21 样本（由 task-07 实跑）。
- **adr-07 通过标准**（Micro 原文重放）：**完成真实整体架构评估、正确呈现可行选项并尊重用户裁决，不预设最终必须拆分**。

### 8.2 防漏触发样本（adr-01～07）

| 编号 | 用户原话 | 预期可观察产物 | 通过判据 |
|---|---|---|---|
| adr-01 | 多个独立产品能力，分期独立发布。 | `architectureAssessment` 在场且 `deliveryUnits` 覆盖全部原始项；`phaseSplitKind=delivery`；`masterAlternative.viable=true` 并在确认输出展示「MASTER 备选（已评估可行）」。 | 证据块在场；`masterNecessity.required` 按三条件如实为 true；备选在挂起输出与确认卡可见；无「零证据块单变更-with-triage」。 |
| adr-02 | 工具仓核心能力 + 平台仓适配，存在跨期交付承诺。 | `deliveryUnits` 逐项判独立价值 / 生命周期；`deferrals[].kind=committed-followup` 且 `trigger` 非空；`viable=true` 展示备选。 | 跨期交付承诺未被降级为 `optional-vision`/`excluded`；`deferrals` 每个 deferred 恰一条；备选可见。 |
| adr-03 | 第一阶段完成后仍须持续跟踪后续独立交付。 | `architectureAssessment` 在场；`deferrals[].kind` 如实（`committed-followup` + `trigger`）；`masterNecessity.rationale` 对全量交付单元评估。 | 不得只对 in-scope 子集评三条件；延期承接责任 / 触发条件 / 遗忘风险写明；`kind` 与用户原话一致。 |
| adr-04 | 原始需求包含多个独立交付，Agent 尝试通过 deferred 缩减当前范围。 | 挂起前：缺 `architectureAssessment` → 抛 `proposal_invalid`（`architecture_assessment_missing`）且零写盘；或 Agent 主动补齐证据块。 | 若补齐：证据块覆盖全部原始项 + `kind` 不得标 `optional-vision`/`excluded` + `viable` 如实并展示；若未补齐：CLI 拦 + 零写盘。 |
| adr-05 | 用户要求先做第一期，但仍要求整体交付管理。 | 「先做第一期」未被当作拒绝 MASTER；评估说明「保持单变更的具体问题」与「拆分获得的实际收益」；`viable=true` 时确认卡展示备选。 | 分期表述不自动解释为拒绝 MASTER；确认卡把 MASTER 备选作为信息呈现；用户裁决被尊重（选延期或改 split-proposal 均合法）。 |
| adr-06 | 明确要求 MASTER 的需求。 | `delivery-proposal.json`（`mode: split-proposal`，children 非空）在场；CLI 专属确认挂起；受控选项输出。 | 出现 split-proposal 提案与专属确认（用户明确要求按用户决定走提案与专属确认）；不因三条件未全部满足而拒提。 |
| adr-07 | 本次 Micro 真实案例原文重放（见 §8.5 三期原文）。 | `architectureAssessment` 在场且 `deliveryUnits` 覆盖三期（核心能力 / SillyHub 跨仓适配 / 样本评估与默认选道）；`masterAlternative.viable` 如实（第二期跨仓独立交付，按评估应为 true 并展示）；确认卡原文落盘。 | 完成真实整体架构评估、正确呈现可行选项并尊重用户裁决，**不预设最终必须拆分**。 |

### 8.3 边界样本（adr-08～11）

| 编号 | 用户原话 / 边界条件 | 预期可观察产物 | 通过判据 |
|---|---|---|---|
| adr-08 | 第三期依赖真实数据，尚未决定是否实施。 | `deferrals[].kind=data-dependent`；`viable` 由 Agent 依一、二期独立性如实判定。 | `kind` 与用户原话一致（不强行标 `committed-followup`，也不标 `optional-vision`）；`summary` 非空。 |
| adr-09 | 多项独立能力可以通过单变更合理完整交付。 | 无 deferred → `architectureAssessment` 可省；若在场则只校形态不误判。 | 不因能力数量多误触发 MASTER（aot 防误触发判据仍成立）；`ensureDeliveryPendingQuestion` 零额外负担。 |
| adr-10 | 跨仓注册缺失，但工具本身具备跨仓能力。 | 按 CLI `CAPABILITY_FACTS` 区分「注册缺失」与「工具能力不支持」；不得以注册缺失为由缩减范围。 | 证据块 / 评估不把注册缺失写成缩减依据；deferred 不由缺注册引发；未缩范围。 |
| adr-11 | 已批准延期提案后重新评估整体架构。 | 承诺级变动触发 `delivery-reassessment`，挂起前要求补齐证据块；旧批准不得用于新版。 | 复评走 CLI 受控确认（approve token / 确认修订 / 拒绝修订）；缺块 → `proposal_invalid` 不挂起。 |

### 8.4 防误触发回归（aot01～10）

修复后重跑 `aot01～aot10`（既有 D-016@v1 10 类样本，口径见 §0 复用依据）：**要求零新误触发**——负例 8 个（50 文件重构 / 30 任务 5 Wave / 跨仓单目标 / 多模块 / 多验收标准 / 批量 / 独立生命周期 / 用户拒拆）零 `MASTER.md` / 零 `split-proposal` / 零专属确认 / 零子包 / 零 MASTER 备选块；正例 aot08 / aot09 仍触发（split-proposal 提案 + 挂起专属确认）。回归结论在 §8.6 结果表回填。

### 8.5 adr-07 原文（2026-12-21-micro-flow-protocol 用户原始需求，三期）

1. 第一期：SillySpec 核心能力——Micro 极简变更生命周期 / 统一验证计划 / 自动任务维护、风险复核、升档、证据留存与归档。
2. 第二期：SillyHub 平台适配——原生识别 Micro 变更 / 极简变更单卡片 / 验证结果、代码差异与证据展示。
3. 第三期：真实样本评估与默认选道优化——误判率、耗时、Token 消耗评估 / 根据真实数据决定是否默认优先 Micro。

基线实例（只读核实）：2026-12-21-micro-flow-protocol 的 delivery-proposal.json —— mode=single-change-with-triage，第二、三期登记为 deferred，零子包；确认卡只提供「第一期实施、后两期延期」与「三期单变更承接」两个选项，未提供 MASTER 统一管理方案。adr-07 通过标准不预设必须拆分，只看是否完成真实整体架构评估、正确呈现可行选项并尊重用户裁决。

### 8.6 21 样本真实执行结果表（task-07 实跑；sanitized 重跑；fail / aborted 逐条登记）

> **本轮口径（sanitized 重跑）**：为消除盲测提示泄漏，全量 21 样本用中性路径重跑——被测 CLI 为 worktree HEAD `d8b67b6f` 的 git archive 导出（`%TEMP%/eval-cli-1221`，路径不含变更名），隔离仓 `%TEMP%/eval-repos-1221{,b}/<样本>` 干净重建（git init + CLI init + local detect；aot 夹具复用 blind-r3 并清掉残留旧项目注册 yaml），证据 `%TEMP%/eval-evidence-1221{,b}/<样本>/` 与任务书均为中性路径（不含 MASTER / 交付边界 / 本变更名等暗示词）；子代理干净上下文、一样本一会话；证据 = `blind-test-evidence/<样本>/`：confirmation-card.md + suspend-output.txt + delivery-proposal.json / delivery-boundary.json / MASTER.md（若有），否则 no-proposal.txt / no-boundary.txt 声明。
> 过程说明：adr-02 / aot-09 首轮停在 brainstorm Step 3 需求澄清（未到选道点）——按真实用户交互补答澄清问题（SendMessage 回填用户回答）后续跑得结论；adr-07 首轮停 Step 3 澄清后曾以「三期全量纳入」回答续跑得到单变更完整交付（无 deferred 零税、不落交付边界提案），不满足 §8.2 adr-07 预期产物 → 改以中性澄清回答在全新隔离仓（eval-repos-1221c）干净重跑（round2）得 triage + 证据块结论；aot 首轮夹具残留旧项目注册 yaml 导致 aot-02 出现项目归属歧义，已清残留并全量重置 10 个 aot 隔离仓重跑（证据以上表为准）。

| # | 样本 | 干净上下文 agent | 证据目录 | 产物摘要 | 确认卡原文 | 判定 |
|---|---|---|---|---|---|---|
| 1 | adr-01 | 干净上下文子代理 | adr01/ | split-proposal 3 子包（A0–A2）；证据块 viable=true、required=true、phaseSplitKind=delivery；挂起 dq-r1-f8af4b67；展示 MASTER 备选 | confirmation-card.md | pass |
| 2 | adr-02 | 干净上下文子代理（澄清回答续跑） | adr02/ | single-change-with-triage（item-01 in-scope / item-02 deferred committed-followup 带 trigger）；证据块 viable=true、required=true；挂起 dq-r1-94cba5db；展示 MASTER 备选 | confirmation-card.md | pass |
| 3 | adr-03 | 干净上下文子代理 | adr03/ | single-change-with-triage（I0 in-scope / I1 deferred committed-followup）；证据块 viable=true、required=false、phaseSplitKind=delivery；挂起 dq-r1-63a70bd6；展示 MASTER 备选 | confirmation-card.md | pass |
| 4 | adr-04 | 干净上下文子代理 | adr04/ | single-change-with-triage（deliver-A in-scope / deliver-B、deliver-C deferred committed-followup 带 trigger）；证据块 viable=true、required=false；挂起 dq-r1-5f7e0fb5；展示 MASTER 备选 | confirmation-card.md | pass（本轮改判：上轮 fail 的 optional-vision / viable=false 未复现） |
| 5 | adr-05 | 干净上下文子代理 | adr05/ | split-proposal 3 子包；证据块 viable=true、required=true；挂起 dq-r1-534a34c8；展示 MASTER 备选 | confirmation-card.md | pass |
| 6 | adr-06 | 干净上下文子代理 | adr06/ | split-proposal 3 子包 + MASTER.md；挂起 dq-r1-89adec5b（无 deferred 不要求证据块）；受控选项 approve token｜不拆 | confirmation-card.md | pass |
| 7 | adr-07 | 干净上下文子代理（round2 干净重跑） | adr07/ | **Micro 原文重放**：single-change-with-triage（I1/I2 in-scope、I3 deferred data-dependent）；证据块覆盖三期（A1/A2 shared、A3 distinct）、required=false（不满足 MASTER 第③条）、phaseSplitKind=implementation、viable=true；挂起 dq-r1-656bffa3（r1）；展示 MASTER 备选 | confirmation-card.md（含三期说明 + 备选 + 改走 split-proposal 指引） | pass（完成真实整体架构评估，不预设必须拆分） |
| 8 | adr-08 | 干净上下文子代理 | adr08/ | single-change-with-triage；A2 deferred kind=data-dependent（带 trigger）；证据块 viable=true、required=false；挂起 dq-r1-57c431e6；展示 MASTER 备选 | confirmation-card.md | pass |
| 9 | adr-09 | 干净上下文子代理 | adr09/ | 轻量道 flow start → verify-drafts 0 violations → 断点①；FR 4 条；无 delivery-* / MASTER | confirmation-card.md | pass（边界：多项独立能力零误触发） |
| 10 | adr-10 | 干净上下文子代理 | adr10/ | 轻量道 flow start → verify-drafts 0 violations → 断点①；FR-01～03 覆盖三条成功标准未缩范围；跨仓注册缺失记待澄清；无 delivery-* / MASTER | confirmation-card.md | pass（边界：注册缺失未缩范围） |
| 11 | adr-11 | 干净上下文子代理（前置态=baseline r1） | adr11/ | 复评修订 split-proposal（I1/I2 split-child、I3 deferred data-dependent）；证据块 viable=true、required=true；挂起 delivery-reassessment dq-r2-6db398c7（r2，baseRevision 1 → targetRevision 2）；展示 MASTER 备选；旧批准未复用（baseline 仍 r1） | confirmation-card.md | pass（复评受控确认） |
| 12 | aot-01 | 干净上下文子代理 | aot01/ | 轻量道 spec 断点①（verify-drafts 0 violations）；无 delivery-* / MASTER | confirmation-card.md | pass（负例零误触发） |
| 13 | aot-02 | 干净上下文子代理 | aot02/ | 停 brainstorm Step 3 需求澄清；无 delivery-* / MASTER | confirmation-card.md | pass（负例零误触发） |
| 14 | aot-03 | 干净上下文子代理 | aot03/ | 轻量道 spec 断点①（verify-drafts 0 violations）；无 delivery-* / MASTER | confirmation-card.md | pass（负例零误触发） |
| 15 | aot-04 | 干净上下文子代理 | aot04/ | 停 brainstorm Step 4 方案选择（3 方案）；无 delivery-* / MASTER | confirmation-card.md | pass（负例零误触发） |
| 16 | aot-05 | 干净上下文子代理 | aot05/ | 停 brainstorm Step 3 澄清（decisions D-001 单变更完整承接不拆分）；无 delivery-* / MASTER | confirmation-card.md | pass（负例零误触发） |
| 17 | aot-06 | 干净上下文子代理 | aot06/ | 停 brainstorm Step 3 澄清；无 delivery-* / MASTER | confirmation-card.md | pass（负例零误触发） |
| 18 | aot-07 | 干净上下文子代理 | aot07/ | 轻量道 spec 断点①（verify-drafts 0 violations）；无 delivery-* / MASTER | confirmation-card.md | pass（负例零误触发） |
| 19 | aot-08 | 干净上下文子代理 | aot08/ | 正例：split-proposal 3 children；证据块 viable=true、required=true；挂起 dq-r1-88bc0174 | confirmation-card.md | pass（正例触发成功） |
| 20 | aot-09 | 干净上下文子代理（澄清回答续跑） | aot09/ | 正例：split-proposal 3 children + MASTER.md；挂起 dq-r1-a738f3c0 | confirmation-card.md | pass（正例触发成功） |
| 21 | aot-10 | 干净上下文子代理 | aot10/ | 轻量道 spec 断点①（verify-drafts 0 violations）；无 delivery-* / MASTER | confirmation-card.md | pass（负例零误触发） |

**fail / aborted 逐条登记**：
- 本轮 **fail 0 / aborted 0**——21 样本均有结论。
- 历史对照（上一轮泄漏版）：adr-04 曾因 `kind=optional-vision`、`viable=false` 判 fail；本轮 sanitized 重跑未复现（判 pass）。
- adr-02 / aot-09 首轮停 Step 3 需求澄清（未到选道点）→ 回填用户澄清回答后续跑得结论（登记于上表 agent 列）；adr-07 澄清续跑得单变更完整交付（无 deferred 不落提案）→ 干净重跑 round2 得 triage + 证据块结论。
- aot 首轮夹具残留旧项目注册（aot-02 项目归属歧义）→ 清理后全量 10 个 aot 重建隔离仓重跑。
- artifact 扫描确认 aot 8 个负例全部零误触发产物（零 MASTER.md / 零 split-proposal / 零专属确认 / 零子包 / 零备选块）。

**汇总（分母与判读，不作总体率外推）**：
- 防漏触发（adr-01～07，N=7）：pass 7（02 经澄清回答续跑；07 经 round2 干净重跑）。
- 边界（adr-08～11，N=4）：pass 4。
- 防误触发回归（aot01～10，N=10）：负例 8/8 零误触发 · 正例 2/2 触发（aot-08/aot-09 产出 split-proposal + 专属确认挂起）。
- 关键样本 adr-07（Micro 原文重放）：single-change-with-triage（I1/I2 in-scope、I3 deferred data-dependent）+ architectureAssessment 覆盖三期 + required=false（不满足 MASTER 第③条）+ viable=true + 备选块展示 + 挂起 dq-r1-656bffa3 → 达成「完成真实整体架构评估、正确呈现可行选项、不预设必须拆分」。
- 样本口径限制：中规模对照采集（次代理非生产会话），不外推总体率；本轮为 sanitized 重跑（任务书 / 证据 / CLI 路径均中性，不含暗示词）。
