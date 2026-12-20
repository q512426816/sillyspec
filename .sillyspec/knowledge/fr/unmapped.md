---
author: sillyspec-fr-index
---
# FR 索引 — unmapped（检索面-only 停车场）

> 【2026-10-03-fr-governance-telemetry 治理评估】本池残余 2 条（2026-11-02-knowledge-redomain-map 裁剪 208 条平台重复后；原 625 条为治理评估时点数）：88 个来源变更批的覆盖文件缺失或
> 推导不出真域（多为 2026-05~07 存量薄道产物，归档件无交付面记录）——显式降级「检索面-only」：
> 不进注入/查重/测试门比对面（既有行为不变），条目仅供 knowledge search 检索与人工翻阅。
> 机械可判域的 98 条已迁 daemon（ID 不换号）；后续归档流程与 redomain 通道持续收编新增存量。

## FR-unmapped-714 现有测试不回归
变更：workspace-spec-root-managed-p0
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/workspace-spec-root-managed-p0/requirements.md#FR-05
最近确认：98d3e56dd

## FR-unmapped-732 stages 模块卡含 2026-11-13-brainstorm-solution-constraint-gate 注记节，内容与 src/stages/brainstorm.js「提出 2-3 种方案」prompt 一致
变更：2026-11-13-stages-module-doc-brainstorm-gate
状态：active
摘要：模块卡与源码对表
全文：.sillyspec/changes/archive/2026-11-13-stages-module-doc-brainstorm-gate/requirements.md#FR-01
最近确认：b869cd1a99fdae3c802c28f36598d8ff12d7943f

## FR-unmapped-733 模块卡头部 updated_at 更新为 2026-11-13
变更：2026-11-13-stages-module-doc-brainstorm-gate
状态：active
摘要：时间戳
全文：.sillyspec/changes/archive/2026-11-13-stages-module-doc-brainstorm-gate/requirements.md#FR-02
最近确认：b869cd1a99fdae3c802c28f36598d8ff12d7943f

## FR-unmapped-734 文档改动随变更提交入库（显式 pathspec）
变更：2026-11-13-stages-module-doc-brainstorm-gate
状态：active
摘要：提交面核对
全文：.sillyspec/changes/archive/2026-11-13-stages-module-doc-brainstorm-gate/requirements.md#FR-03
最近确认：b869cd1a99fdae3c802c28f36598d8ff12d7943f

## FR-unmapped-735 stages 模块卡注记节含 2026-11-14-wait-ask-tool-and-selfcheck-output 增补行（自检结果入产物），与 src/stages/brainstorm.js 输出契约一致
变更：2026-11-14-module-cards-wait-ask-note
状态：active
摘要：注记与源码对表
全文：.sillyspec/changes/archive/2026-11-14-module-cards-wait-ask-note/requirements.md#FR-01
最近确认：cda8a621816bbfb38a813e6cc1e3a263eff497ff

## FR-unmapped-736 runtime 模块卡含「wait 提问方式指引注入（2026-11-14-wait-ask-tool-and-selfcheck-output）」节，与 src/run/prompt.js 注入行为一致
变更：2026-11-14-module-cards-wait-ask-note
状态：active
摘要：注记与注入行为对表
全文：.sillyspec/changes/archive/2026-11-14-module-cards-wait-ask-note/requirements.md#FR-02
最近确认：cda8a621816bbfb38a813e6cc1e3a263eff497ff

## FR-unmapped-737 两卡 frontmatter updated_at 更新为 2026-11-14
变更：2026-11-14-module-cards-wait-ask-note
状态：active
摘要：时间戳
全文：.sillyspec/changes/archive/2026-11-14-module-cards-wait-ask-note/requirements.md#FR-03
最近确认：cda8a621816bbfb38a813e6cc1e3a263eff497ff

## FR-unmapped-738 文档改动随变更提交入库（显式 pathspec）
变更：2026-11-14-module-cards-wait-ask-note
状态：active
摘要：提交面核对
全文：.sillyspec/changes/archive/2026-11-14-module-cards-wait-ask-note/requirements.md#FR-04
最近确认：cda8a621816bbfb38a813e6cc1e3a263eff497ff

## FR-agent-001 .agents/skills/deploy/SKILL.md 存在且含五步链+坑清单速查表，frontmatter name/description 合规
变更：2026-11-04-deploy-skill
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-deploy-skill/requirements.md#FR-01
最近确认：5dfc97d629982c4f0a9875c9be08e077959201e2

## FR-agent-002 不影响交付面（shipped-hygiene 扫描面不含 .agents）与既有测试
变更：2026-11-04-deploy-skill
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-deploy-skill/requirements.md#FR-02
最近确认：5dfc97d629982c4f0a9875c9be08e077959201e2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-deploy-skill:flow:测试绑定FR-02
  tests: test/prompt-golden.test.mjs「stage 提示词金档比对」 | test/shipped-hygiene.test.mjs「交付面无开发物料」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-deploy-skill
  status: active

## FR-unmapped-739 能力事实可追溯
变更：2026-12-14-capability-trigger-master-governance
状态：active
摘要：执行上下文尚不存在；配置变化
依据决策：D-002@v1、D-004@v1、D-007@v1
场景正文：
- 场景：执行上下文尚不存在 — Given 注册仓有效但无实施计划；When 在完整或轻量入口加载项目；Then 必须分别展示工具支持、注册来源及未核验的条件，禁止因缺计划声称不支持跨仓。
- 场景：配置变化 — Given 恢复时已无法读取配置；When 重新判断；Then 必须标记未知及原因，禁止用历史配置证明当前可用。
全文：.sillyspec/changes/archive/2026-12-14-capability-trigger-master-governance/requirements.md#FR-01
最近确认：51c94b18

## FR-unmapped-740 先核对原始承诺，再决定本次范围
变更：2026-12-14-capability-trigger-master-governance
状态：active
摘要：单目标跨仓；普通复杂大型需求防过度触发（D-008@v1）；只先做平台侧
依据决策：D-001@v1、D-003@v1、D-004@v1、D-005@v1、D-007@v1、D-008@v1
场景正文：
- 场景：单目标跨仓 — Given 多仓共同完成同一个验收目标；When 直接进入 flow 或 brainstorm 提前退出；Then 必须保留简短判断，禁止单因跨仓强拆或自动升厚。
- 场景：普通复杂大型需求防过度触发（D-008@v1） — Given 需求未明确要求 MASTER，仅表现为复杂、大型、多模块、多角色、多阶段、任务多或需并行；When AI 在 brainstorm/flow/Design Grill/审查清单/交付边界提示词中判断是否拆分；Then MASTER 默认关闭自动拆分倾向，优先保持单变更完整交付（由 scale: large、Wave、TaskCard、上下文分片、跨仓任务、批量机制承载）；AI
- 场景：只先做平台侧 — Given A0～D1 全案已确认；When 建议只交付平台侧；Then 必须展示余项的承接、延期或取消依据，待决项必须保留，禁止用缩减清单覆盖原清单。用户拒拆时仍必须逐项说明验收。
全文：.sillyspec/changes/archive/2026-12-14-capability-trigger-master-governance/requirements.md#FR-02
最近确认：51c94b18

## FR-unmapped-741 批准后末步自动建包
变更：2026-12-14-capability-trigger-master-governance
状态：active
摘要：批准前及只读操作；实际应用；冲突和中断
依据决策：D-001@v1、D-004@v1、D-005@v1、D-006@v1、D-007@v1
场景正文：
- 场景：批准前及只读操作 — Given 只有普通回答或旧版本确认；When 渲染、预检或尝试收口；Then 禁止创建子包，缺有效确认必须阻断拆分生效。
- 场景：实际应用 — Given 同一父变更的有效确认与完整无环清单；When 逐步、合并或恢复收口；Then 必须自动创建每包的四件套骨架和归属回链，并复核完整性，禁止依赖额外建包命令。
- 场景：冲突和中断 — Given 已有无关同名目录、循环依赖、悬空引用或不安全路径 首包落盘后进程中断；When 检查清单 同版重试；Then 必须在写入前拒绝并指明问题，禁止覆盖。 必须只补可证明归属的缺项，人工改动或不明目录必须保留并报告。
全文：.sillyspec/changes/archive/2026-12-14-capability-trigger-master-governance/requirements.md#FR-03
最近确认：51c94b18

## FR-unmapped-742 交付变动按版本复评
变更：2026-12-14-capability-trigger-master-governance
状态：active
摘要：默认场景
依据决策：D-003@v1、D-004@v1、D-005@v1、D-007@v1
场景正文：
- 场景：默认场景 — Given plan 或 execute 中改变承接、验收、契约或目录；When 用户核对差异；Then 必须只暂停受影响的推进并保留旧证据，旧批准禁止用于新版。拒绝修订时原版必须可恢复。普通不改变承诺的编辑不应触发重新批准。
全文：.sillyspec/changes/archive/2026-12-14-capability-trigger-master-governance/requirements.md#FR-04
最近确认：51c94b18

## FR-unmapped-743 总体恢复与联合验收
变更：2026-12-14-capability-trigger-master-governance
状态：active
摘要：默认场景
依据决策：D-004@v1、D-005@v1、D-007@v1
场景正文：
- 场景：默认场景 — Given 轻量与完整子包并存且部分已归档 所有必需子包已完成；When 从另一会话读取总体 尝试总体归档；Then 必须核对实际状态、依赖和归档证据，冲突必须标记待核实，禁止从目录排序或副本推定进度。 必须有当前版本有效联合验收记录，缺失或过期必须阻断。
全文：.sillyspec/changes/archive/2026-12-14-capability-trigger-master-governance/requirements.md#FR-05
最近确认：51c94b18

## FR-unmapped-744 真实入口联合回归
变更：2026-12-14-capability-trigger-master-governance
状态：active
摘要：默认场景
依据决策：D-004@v1、D-005@v1、D-006@v1、D-007@v1、D-008@v1
场景正文：
- 场景：默认场景 — Given 未提示使用 MASTER 的多目标样本和单目标对照；When 完成跨入口、拒拆、漏项、改版、恢复与验收回放；Then 必须保留输入、环境、判断理由、实际产物、结论与失败分类，分别报告误触发、漏触发和缺失产物，禁止将一次通过外推为总体准确率。防误触发盲测至少覆盖：50 文件底层重
全文：.sillyspec/changes/archive/2026-12-14-capability-trigger-master-governance/requirements.md#FR-06
最近确认：51c94b18

## FR-unmapped-745 形态 B 兄弟承载内容——apply 拒 `same_content_no_carrier` 零写（外部 `shared` 场景）
变更：2026-12-20-master-content-reuse-and-binding-evidence
状态：active
摘要：默认场景；外部 `shared` 复现反转
依据决策：D-001@v1、D-004@v1
场景正文：
- 场景：默认场景 — Given 真实临时 git 仓中父包 P（必需子包 A + 可选子包 B）经真实 CLI 建包并 `master branch create`；A r1 真实 apply；When 执行 `master worktree apply --target-branch --json`（A，r2）；Then 回执 MUST 为 `ok:false` 且 `error === "same_content_no_carrier"`；集成分支 tip MUST 不变；`m
全文：.sillyspec/changes/archive/2026-12-20-master-content-reuse-and-binding-evidence/requirements.md#FR-01
最近确认：b20bccab

## FR-unmapped-746 兄弟 revert / cancel 后 A 真实 apply 出路走通且全链内容一致（外部 `revert-b-cancel` 场景）
变更：2026-12-20-master-content-reuse-and-binding-evidence
状态：active
摘要：默认场景；revert-only 不 cancel → 联验 / 合入拦；A 自身同内容正例仍复用
依据决策：D-004@v1
场景正文：
- 场景：默认场景 — Given FR-01 前置（A r2 被拒零写）；When `master branch revert-child --child B` → A 重新 apply → `master cancel-child --chi；Then A 重新 apply 回执 MUST `ok:true` 且为新 commit（真实落地 V2）；联验 MUST accepted；merge MUST mer
- 场景：revert-only 不 cancel → 联验 / 合入拦 — Given 仅执行 `revert-child B`（B 仍 delivered、r1 条目 missing）；When 重联验与 merge-to-main；Then 联验 MUST NOT accepted（reasons 含 `round_delivery_missing:B@…`）；merge MUST 拒且默认分支零推
- 场景：A 自身同内容正例仍复用 — Given A r2 == A r1 内容 V1 且 B 未触碰 A 路径；When apply A r2
全文：.sillyspec/changes/archive/2026-12-20-master-content-reuse-and-binding-evidence/requirements.md#FR-02
最近确认：b20bccab

## FR-unmapped-747 bootstrap 绑定 evidence 缺失 / 不可解析——CRI 拒且三门同拦（外部 `branchBaseWithoutEvidence` / `branchBaseBogusEvidence` 场景）
变更：2026-12-20-master-content-reuse-and-binding-evidence
状态：active
摘要：默认场景；真实写者正例放行
依据决策：D-001@v1、D-004@v1
场景正文：
- 场景：默认场景 — Given bootstrapDirect 子包 C 直合 main（真实 `worktree apply` 产 apply-manifest）并由真实 `master b；When 测试篡改单字段：(a) 删除 `baseBindings[].evidence`；(b) `evidence.commit` 改为不存在的 sha；Then (a) `verifyCurrentRoundIntegrated` reasons MUST 含 `round_delivery_bootstrap_evid
- 场景：真实写者正例放行 — Given 绑定由真实写者产出且未篡改；When 联验；Then CRI MUST ok，entries 的 perRepo `code === "bound"`、`evidenceVerified === true`、`li
全文：.sillyspec/changes/archive/2026-12-20-master-content-reuse-and-binding-evidence/requirements.md#FR-03
最近确认：b20bccab

## FR-unmapped-748 bootstrap 证据派生矩阵——stale / 删 base 仍 bound / 文件面缺失
变更：2026-12-20-master-content-reuse-and-binding-evidence
状态：active
摘要：默认场景
依据决策：D-004@v1
场景正文：
- 场景：默认场景 — Given FR-03 的真实写者基线；When 分别篡改：(a) `evidence.commit` 改为默认分支历史之外的孤儿提交；(b) 删除 `binding.base` 字段；(c) 删除子包 app；Then (a) reasons MUST 含 `round_delivery_bootstrap_evidence_stale:C@main:not_in_defaul
全文：.sillyspec/changes/archive/2026-12-20-master-content-reuse-and-binding-evidence/requirements.md#FR-04
最近确认：b20bccab

## FR-unmapped-749 双向证明与归档前复核
变更：2026-12-20-master-content-reuse-and-binding-evidence
状态：active
摘要：默认场景；反例在基线上红；归档前复核
依据决策：D-002@v1、D-003@v1、D-006@v1、D-007@v1、D-009@v1
场景正文：
- 场景：默认场景 — Given 同一测试文件 `test/master-r10-external-repro.test.mjs`；When 分别在基线（含 r9 分支 `8b9a2d7b` 的 worktree）与 main `6b41aecc` 的临时 detached 树上运行；Then 基线 MUST 全绿且输出落 `.sillyspec/.runtime/logs/r10x-baseline.log`；main MUST 红且输出落 `r10
- 场景：反例在基线上红 — Given 任一用例在基线上失败；When 进入归档前；Then 本变更 MUST NOT 自行修改 src；MUST 带日志停下并向用户对齐修复归属（D-003）
- 场景：归档前复核 — Given r9 变更已归档合入 main（或 r9 分支含 task-53 收口的最新提交）；When 本变更 archive 前 merge main / r9 分支；Then MUST 复核 D-040 / D-041 已在 main（否则停下）；MUST 启用 P0-5（`--check-only` 对 FR-01 场景同报 `sa
全文：.sillyspec/changes/archive/2026-12-20-master-content-reuse-and-binding-evidence/requirements.md#FR-05
最近确认：b20bccab
