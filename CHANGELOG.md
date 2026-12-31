# Changelog

本文件记录 sillyspec 各发布版本的变更内容。格式参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。条目源自各已归档变更的提交（Conventional Commits），括号内为来源变更名（`.sillyspec/changes/archive/` 下同名目录）或提交短哈希，可逐条对账。

## [4.0.4] - 2026-12-29

> 上一发布 [4.0.3]（2026-12-28）。本版落地「最小充分流程原则」选道体系——文案阶梯重排、CLI routing 全流程留痕、事后信号（仅留痕提醒不阻断）、brainstorm 收编 `--micro`、CLI 投影字段与平台 parser 单路径投影展示（跨仓 sillyhub）；来源变更 `2026-12-29-minimum-sufficient-routing`。

### Added

- **最小充分流程选道阶梯**（`2026-12-29-minimum-sufficient-routing`）：模板 / flow SKILL / 命令卡 / 平台档案建议稿重排为 micro 优先 → 轻量 → 完整流程 → MASTER 阶梯，补流程充分性判断维度与禁止单独理由清单、D-007@v1 分档理由协议与 frontmatter `routing` 块 YAML 契约；CLAUDE.md / `.claude/CLAUDE.md` 迁移为 `@AGENTS.md` 指针（保留仓特定节）；quick SKILL 补已退役标注。
- **CLI routing 全流程留痕**：`flow start` 全模式（含 adopt）首写者胜写入 `routing{decided_by, selected, basis, authorization, recorded_at}`（resume 不补写）；`--route-basis` / `--route-by user` 全流程化与互斥约束；非 micro 自动选道无 basis 弱提示合并既有常驻行（stdout 同通道）；`--authorized` micro 词表告警收窄到 `--micro`。
- **升档审计落盘**：`escalateToV3` 落 `risk_recheck.escalate_reasons[]` 与 `escalated_to: v3`（越界预检合成 `out_of_scope:<files>`）；失败升厚与 distill 异态升厚写 `escalated_to: thick`；`routing.selected` 保持立项值不改写。
- **事后信号 `thin-but-micro-shaped`**：`flow done` risk-recheck 对「自动选 thin 无依据且交付呈 micro 形态」八条件判定留痕 `route-hindsight.json`（reasons + 一次性 `reminded_at` 提醒、单槽写入保护、乐观并发重读比对）；仅提醒不阻断（exit 0），既有 brainstorm 同意门按 reasons 分流。
- **brainstorm 收编 `--micro`**：adopt 支持 `--micro`——从 proposal/design 产物合成 `micro_anchor`、flow-state 迁 `mode: micro`、draft-ledger 对齐 `schemaVersion: 4`（既有条目保留）、brainstorm 四件套不删不覆盖且按 micro 语义收口；恢复简报按 micro 模式渲染；`--upgrade-thick` 失实指引修正为 `run <stage>` 入口。
- **CLI 投影字段**：`serializeForSync` 与 `flow status --json` 旁读 flow-state 透出 `routing` / `mode` / `escalate_reasons`（只增字段，无块 fail-soft）。
- **平台侧（sillyhub 仓同变更）**：change parser 从 flow-state routing 块与 decisions.md / MASTER.md frontmatter 解析选道投影写入 `changes.stages["routing"]`（parser 文档行单路径、flow-state 优先/冲突告警、行锁 RMW 不抹心跳子键）；详情/列表输出 routing 字段与前端「选道依据」卡（三态展示）；平台纪律段与预置档案阶梯化同步；daemon 心跳白名单有意不扩。
- **Micro 免规格审批直接执行（用户 2026-12-29 正式裁决，D-017@v1）**：Micro 适用于明确实施需求（局部、低风险、成功标准明确可验证）——用户实施意图即授权，`flow start --micro` → 直接实施 → `flow done`（自动验证→风险复核→自动归档→汇报），0 规格审批/flow approve/--user-confirmed/--authorized 前提/平台 token；不写 spec_approved/approval 伪造批准记录，保留 routing 真实记录与 spec_baseline；删除 D-012@v1 审批 token/Ed25519/凭据文件/平台签发端点过设计（含实现 817a3491/9d434e19/efa7c88a 审批部分与平台 884d49494/dd183b933/7fc353684，保留调查纪律/验证计划/scope/收口纪律及 hasMicroSignal）；升档（escalated_from_micro）清空旧审批、显式用户确认后按 v3 审批，风险信号校准区分局部声明与真实公共契约（D-018@v1）；平台不将免审批显示为已批准；保留 Micro 调查/收口纪律、验证计划前置、scope 真实路径过滤（D-013~D-015）。

### Docs & Chore

- 提示词镜像再生（`docs/prompt/_extracted.json` + `docs/prompt/brainstorm.md`）；`docs/sillyspec/file-lifecycle.md` 登记 flow-state 新键 / route-hindsight 新 reason / frontmatter routing 块；模块 changelog 三处（cli-entry / setup / stages）追加本变更条目。

## [4.0.3] - 2026-12-28

> 上一发布 [4.0.2]（2026-12-25）。本版累积 27 个提交（feat 2 / fix 11 / perf 2 / test 3 / docs 1 / chore 1，另有 chore(archive) 流程留痕 7 个不计），涵盖 skip-apply 收口死路修复系列、ownership 快照瘦身与变更命名统一。对账区间 `137dc604..b5cea680`。

### Added

- **progress flow 计算字段**（`2026-12-25-sillyspec-progress-flow-fields`）：`progress show --json` 的 `changes[]` 新增 `flow_kind` / `master_role` / `flow_upgraded` / `ceremony_tier` 四计算字段。
- **patch 子步细分计时**（`2026-12-28-ownership-snapshot-slim`）：patch 子步四段细分计时（sig/resolve/freeze/build）随 mark 落 `substep_timings`——消除 21s 计时盲区。

### Fixed

- **Micro 收敛验收修正**（`2026-12-29-minimum-sufficient-routing`，D-018@v2）：micro 立项验证指引按项目 local.yaml `checks`/`commands` 实际配置渲染可用方式与推荐收口命令（无 checks 时明示勿用 `--check test/lint`，全无配置要求 `--verify`）；升档后未批准态 `next`/`flow status` 相位回 spec 并指向 `flow approve --user-confirmed`（不再误指 `flow done`）；越界预检升档对已提交面补扫内容信号，`escalate_reasons` 并集报出（防「补 scope 可回 micro」误判）。

- **skip-apply 他路集成收口死路**（`2026-12-25-thin-managed-skip-apply`）：轻量受管子包 `flow done --skip-apply` 打通他路集成收口死路；中断恢复系列——搬迁后 cancel 前窄窗口恢复、pend 终裁分支恢复、恢复 fail-closed（cancel 失败不写 done 不 exit 0）、终裁恢复过闸门（resumeFinalize 带 skipApply + 闸门归档侧派生/落点）；补 v3 终裁恢复用例。
- **skip-apply 已取消轮次留痕归档**（`2026-12-25-thin-skip-apply-pre-cancelled`）：对已 cancelled 轮次不重签发轮次直接留痕归档（此前 `child_cancelled_terminal` 中止归档）；归档后按归档侧 ownership 分流——已 cancelled 幂等确认不调 cancel（父包归档冻结形态不误报），终写守卫仅旗标下接受 cancelled。
- **CLI 子进程控制台黑框**（`2026-12-25-cli-windows-hide`）：`execFileSync` / `spawnSync` 子进程补 `windowsHide`，daemon 无控制台调用时不闪黑框。
- **micro approve 通道留痕**（`2026-12-25-micro-approve-channel-attest`）：micro 分支按显式 attest 通道留痕（`--user-confirmed` / `--self-approved` / 无 flag=unattested），修复此前恒记 `user-confirmed` 的失真；档案走偏红旗文案同步修正。
- **命令卡版本锚回写**（`2026-12-25-card-anchor-version-refresh`）：同内容旧版本锚回写当前 version（updated），同版本仍 no-op；测试与 file-lifecycle 同步。
- **ownership 评审 P1 修复**（`2026-12-28-ownership-snapshot-slim`）：`exclusive` / `accept_dirty_gap` 在案保留锚点，首次签收现算同构锚点（T45-T47 + e2e ⑦）。

### Performance

- **ownership 快照体积止血带**（`2026-12-28-ownership-snapshot-slim`）：非声明面 untracked 行锚点省略——声明面 / freeze_dirty / 他侧 claim 在场保留；`ownershipSnapshotSig` 内容分量改逐文件流式哈希——消除全文 hex 巨串（二进制安全，四分量语义不变）。

### Docs & Chore

- **统一变更语义化命名**（`2026-12-28-unify-change-naming`）：统一变更语义化命名规则并降级 `--auto-name` 为兼容参数。
- **指引刷新到 v4.0.2**（`2026-12-25-instruction-refresh-v402`）：AGENTS/CLAUDE 模板节级合并、23 skills 与 7 命令卡锚同步、`.gitignore` 忽略本地残留。
- **测试补强**：ownership 快照省略边界用例 T40-T44 与 T44 省略计数按 `proto/` 前缀精确化（`2026-12-28-ownership-snapshot-slim`）。

## [4.0.2] - 2026-12-25

> 上一发布 [4.0.1]（2026-12-10）。本版累积 154 个提交（feat 42 / fix 46 / test 16 / docs 7 / perf 2 / refactor 1 / chore 40），涵盖 Micro 极简变更、智能选道、轻量道文档协议 v3、Agent 工作流效率专项（MASTER 五子包 + 合并后返修）与 MASTER 治理系列。

### Added

- **Micro 极简变更**（`2026-12-21-micro-flow-protocol`）：轻量道新增 `--micro` 极简档——两次协议调用、只产 tasks.md（无三件规格文档）、`flow done --verify/--check/--scope` 统一验证计划收口、验证通过自动翻格 `auto_ticked`、风险信号/越界自动升档 v3 并继承证据；配套子包 `2026-12-21-micro-spec-core`、`2026-12-21-micro-sillyhub-card`、`24a74fa5`
- **智能选道默认开启**（`2026-12-25-intelligent-change-routing`）：local.yaml 新增 `routing: auto|manual`（缺省 auto），flow start 新增 `--route-basis` / `--route-by` 与 `flow-state.routing` 留痕（auto-default / user-declared / user-instruction），auto 选 micro 仍须 `flow approve` 单击确认；`--authorized` 与 `--route-basis` 互斥 exit 2 + 引文无 micro 信号告警（`2026-12-25-routing-auth-flag-guard`）
- **轻量道文档协议 v3**（`2026-12-18-thin-flow-doc-protocol`）：代别增量演进（draftAll 三轨分派与 v3 生成器、FR 复用成功标准原文、design 风险自判表与按需展开）、risk-recheck 动码后冻结 diff 信号复核、spec_baseline 审批正文基线与补答 supplemented 状态机、评审派发-回收-缓存-归档四环节一致性
- **Agent 工作流效率专项**（MASTER `2026-12-24-agent-workflow-efficiency`）：评估工具 `eval-report`（`2026-12-24-agent-eval-harness`）；黑盒契约——阻断输出结构化 `next_actions` / `resume_command`、`--json` 统一信封（`2026-12-24-agent-blackbox-contract`）；阶段输出精简与业务源码阅读顺序（`2026-12-24-agent-output-slim`）；验证证据复用治理（`2026-12-24-agent-verify-reuse`）；无决策价值问询收敛（`2026-12-24-agent-ask-resume`）；合并后独立复核返修——eval-report 平台导出适配+无输入不 pass、按项复用接入 flow done 实际验证路径等（`2026-12-25-agent-efficiency-review-fix`）
- **MASTER 治理系列**：生命周期治理（`2026-12-14-master-lifecycle`）、交付边界账本与盲测回归（`2026-12-14-delivery-boundary-review`）、总体联验（`2026-12-14-capability-trigger-master-governance`）、集成分支编排（`2026-12-18-master-integration-reliability`）、worktree 交付路由（`2026-12-18-master-worktree-delivery-routing`）、交付边界路由（`2026-12-21-master-delivery-boundary-routing`）、同内容复用与绑定证据（`2026-12-20-master-content-reuse-and-binding-evidence`）、联验门零子包（`2026-12-21-master-joint-gate-zero-children`）、master status / branch create / start-child CLI（`99856f27`）
- **共享仓变更归属**（`2026-12-18-shared-repo-change-ownership`）：归属事实收敛单一模块与快照、own 提交与声明口径、锚点精确三元匹配；批量 git 归属分析（`2026-12-24-change-ownership-batch-git`）
- **Micro 可用性与体验**：Micro 范围声明面单一源与范围外 dirty 自动 advisory（`2026-12-24-micro-scope-delivery-governance`）；升档断言放行收窄与骨架回填（`2026-12-24-micro-escalation-governance`）；micro 补充参数先验旧基线守卫（`2026-12-24-micro-baseline-supplement-guard`）；`flow done --scope` / 恢复简报 / 阻断提示完整命令 / 立项输出精简（`2026-12-24-micro-agent-experience`）
- **引导能力同步**（`2026-12-24-instruction-capability-sync`、`2026-12-24-agent-instructions-refresh`）：受管指引入口清单驱动刷新引擎、`init --refresh-instructions` 节级合并刷新与版本落后发现点
- **工作区引导一致性**（`2026-12-25-workspace-bootstrap-consistency`）：flow 族 local.yaml 解析与 config cat 同候选链、`init --help` 短路零写盘、`config cat` secret 打码
- **测试体验**：测试引导减负与验证口径统一（`2026-12-19-test-guidance-slimming`）、输出静默化与关键路径冒烟档（`2026-12-19-test-silent-smoke`）
- **知识库多机协作**：确定性短哈希 UID 单一源与内置 merge driver（`2026-12-14-sillyspec-c1-c3-knowledge`）

### Fixed

- **autotick 提交归属与任务身份**：跨变更提交归属误勾修复（`2026-12-15-autotick-change-attribution`）、任务身份识别与行定位加固（`2026-12-15-autotick-task-identity-hardening`）、token 左右边界对称（`2026-12-15-autotick-token-right-boundary`）
- **收口测试选择与冒烟**：收口选测漏跑修复（`2026-12-19-test-selection-review-fixes`）、冒烟复跑提示与 FR 绑定纠正（`2026-12-19-smoke-rebind-fixes`）
- **worktree / 依赖门**：deps gate 加固与失败可诊断（`2026-12-24-deps-gate-hardening`）、依赖哈希行尾归一与重供给解 junction（`2026-12-24-deps-gate-hash-unlink`）、worktree target branch（`64561c7b`）、四组未提交修复落库（`2026-12-17-worktree-pitfall-closeout`）
- **flow 收口摩擦**：execute 收口三处摩擦修复（`2026-12-23-execute-closeout-friction-fixes`）、收口验收门与断点二合并为单次问询（`2026-12-24-closeout-single-ask`）、dirty 签收锚点外置（`2026-12-24-dirty-gap-anchors-file`）
- **其他修复**：docs gate 跳过 gitignore 目录文档（`2026-12-17-docs-gate-ignored-head-reader`）、契约对账裸类型名改签名误判（`2026-12-17-contract-rename-bare-type-manual`）、module-impact 矩阵 tsx 与裸路径（`2026-12-17-archive-impact-audit-tsx-paths`）、审查派发 provider_error 自动重派一次（`2026-12-22-review-dispatch-retry-on-provider-error`）、影子审查锚点与披露横幅（`2026-12-20-shadow-review-origin-anchor`、`2026-12-21-shadow-dispatch-disclosure-banner`）、自举绑定 base 字段（`2026-12-20-bootstrap-binding-base-field`）、checkpoint 影子存档忽略目录兼容（`2026-12-11-checkpoint-tracked-ignored`）、跨仓探测归属点名（`2026-12-11-cross-repo-probe-attribution`）、运行时能力事实（`2026-12-14-runtime-capability-facts`）、MASTER E2E 日期断言与夹具漂移（`2026-12-21-master-e2e-fixture-drift`）、内联评审 e2e 夹具 token（`2026-12-21-inline-e2e-fixture-task-token`）

### Performance

- 归属分析批量化：一次 diff 切分 / cat-file --batch / hash-object --stdin-paths，循环内零 git（`2026-12-24-change-ownership-batch-git`）
- 测试输出静默化：通过文件仅一行摘要，失败与 --verbose 全透传（`2026-12-19-test-silent-smoke`）

### Docs & Chore

- 既有基线红清债：夹具提交格式改哨兵配对、过期用例修复、AGENTS 与 skills 同步（`2026-12-24-baseline-red-debt`）
- 补齐 init 生成命令卡入库（`d3e7a92b`）、2026-12-25 归档蒸馏留档与 skills 版本锚同步（`c9a57bf0`）、docs-check-baseline 重锚 207→250（`bf40eefd`）

## [4.0.1] - 2026-12-10

> 上一发布 [4.0.0]（2026-12-01）。本版累积 41 个提交（功能类约 24 条），以缺陷修复与评审/知识库能力增强为主。

### Added

- **评审双视角与三档化**：S3 评审改双视角并联与分歧复核（A 视角=设计机制×现有代码，B 视角=四件套横向对账），两路各写 `review-A/B.json`、合并标 `lens`、verdict 取严（`2026-12-04-s3-dual-lens-review`）；轻量评审 L0/L1/L2 三档化与误报收敛（`2026-12-04-review-pipeline-tiers`）；review.json 契约新增 `reviewScope` 覆盖面字段与增量通过警示（`2026-12-04-review-speed-transparency`）
- **知识库三层分层**：CLI 支持 `--spec-dir` 共享子树与悬空拦截、向量跨层 `layer` 标注、蒸馏 shared/global 守卫（`2026-12-03-knowledge-layering`）
- **收口与勾选面指引防错收敛**：蒸馏落库指引追加核对与释义、task tick 自动填候选交付面、checkpoint git 调用超时重试、验收清单行为类契约折叠（`2026-12-03-closeout-guidance-polish`）
- **flow done 终态行按归档落库实态渲染**：repo 未落库显示「已归档（半态）」不再假成功（`2026-12-01-flow-done-archive-landing-semantics`）
- **flow reject 补平台终态上行**：rejected 目录态补推，平台镜像不再滞留旧阶段（`2026-12-01-flow-reject-platform-sync`）

### Fixed

- **sync：归档目录在场时推断 archived 终态补推**——台账缺失的已归档变更平台状态可补传（`2026-12-10-archive-dir-tombstone-fallback`）
- **overlap：已归档残留目录退出重叠与竞争判定**——两处枚举跳过 archive 正本在场的变更（`2026-12-10-archived-residual-overlap-false-positive`）
- **knowledge：层词面检索与 always 注入根对齐 shared 子树**——去除 `.layers` 临时骨架，目录缺席仍静默跳过（`2026-12-04-knowledge-layer-root-shared`）
- **hooks / quicklog 两坑**：`docs/` 树下数据产物 `.csv/.xlsx/.json` 等放行（代码树仍走阶段门）；文件锁持有者 pid 探测——死锁即时回收、超时文案带 `pid/session/存活态`（`2026-12-04-pitfall-fixes-hook-lock`）
- **CLI 四缺陷**：错误呈现归类、apply 提交指引逐文件化、归档已 apply 判定、wt-commit exit-code 判定（`2026-12-04-cli-defect-fixes`）
- **hooks 乐观锁写前校验收窄到 Write**：Edit/MultiEdit 不再被并行会话的 stale-read 连环误拦，MultiEdit 真实 payload 下 worktree-guard 误拦同修（`2026-12-03-file-guard-write-only`）
- **archive 收尾提示按 doc_tracking 实态分支**：platform/never 改不入库说明，repo 按暂存实态分措辞（`2026-12-01-archive-epilogue-doctracking`）
- contract-reconcile `@path` 捕获遇全角标点截断，不再吞整段误报文件不存在（`4a5d2191`）；change-list design 文件清单自查改 `keepSillyspecDocs`，纯模块文档变更不再恒空集（`1427d54c`）

### Performance

- knowledge-graph 图谱缓存去 TTL，改指纹+版本两闸并在归档后 detached 预构建（`2026-12-02-knowledge-graph-cache-no-ttl`）

### Docs & Chore

- 补平台 git 包装层「工作区状态采集失败」坑档（`4aa0852e`）；module-map 补录 `src/knowledge-graph-warm.js`（`655ada92`）
- 清理本仓知识库跨仓污染（P0 止血）——删平台项目登记/文档/知识文件，graph project 8→1（`2026-12-01-knowledge-decontam`）

### Tests

- closeout 夹具 Windows EPERM 竞态修复（`26a1d5a1`）；design-coverage 用例注册修复（`cf38e755`）；autocheck 回归测试补入库（`d9a9c774`）；land-leftover 入库前置（`2026-12-01-land-leftover-archive-hint-adapt`）

## [4.0.0] - 2026-12-01

> 上一发布 [3.34.11]（2026-11-25）。本版累积 103 个功能类变更（54 fix / 15 perf / 8 feat / 7 test / 6 docs / 12 chore / 1 refactor）。
> **major 升版原因**：verify 阶段退役、lint 门收紧、变更文档默认不入库、CLI 退出码与参数消毒口径变更等不兼容改动。

### ⚠ Breaking Changes

- **verify 阶段退役**：完整流程由五阶段收敛为四阶段 `brainstorm → plan → execute → archive`——`run verify` 入口、verify-probes 模板卡与 verify 门测试全部移除，init 模板 / SKILL / 命令卡同步四阶段口径（`2026-11-26-verify-stage-retire`、`2026-11-29-verify-retire-residual-sweep`、`2026-11-29-verify-retire-template-cards`、`2026-11-30-verify-retire-test-debt`、`2026-11-29-verify-deadcode-cleanup`、`2026-11-30-skills-verify-stage-residual`）
- **lint 门收紧**：`commands.lint` 纳入 ESLint 静态缺陷小集（`no-undef` 等 14 条 error 规则），此前被 fail-soft 吞掉的未声明变量现在阻断收口；工具不可用时 fail-soft 跳过留痕（`2026-11-30-lint-undef-gate`）
- **变更文档默认不入库**：`changes.doc_tracking` 枚举策略化，缺省 `platform`——`.sillyspec/changes/` 不再自动 `git add`，需归档件入库的仓显式声明 `repo`（`2026-11-27-changes-dir-platform-default`、收口修复 `3bbf693f`）
- **CLI 用法错误统一 exit 2**：补八命令拒绝矩阵，此前部分用法错误 exit 0/1（`2026-11-30-cli-rejection-matrix`）
- **`--change` 参数统一消毒**：命令变更名参数注册表单源，非法变更名在分发前拒绝；task / fourpiece-init 补消毒与 gate stage 白名单（`2026-11-30-command-registry`、`2026-11-30-index-arg-sanitize`）
- **代码面判定改反向口径**：Dart / `.m` / `.sql` 等语言不再静默跳过实测门（`2026-11-30-code-face-reverse`）
- **门禁读侧 git 失败不再放行**：`gitRead` 30s 读档包装，apply 脏门 / hunk 门 / flow diff 失败按「不可判定」分档处置（`2026-11-30-git-read-failclosed`）
- **dirty 门按 design 交付面收窄** + 三选一改序 + 交付纪律文案条件化（`2026-11-28-dirty-gate-deliverable-scope`）
- **spec 同步数据安全反转**：下行覆盖加本地优先仲裁（take-platform / pull 保留本地未同步改动）；上行 delete 加基线守卫（基线无该路径不发删，`local.yaml` 例外）（`2026-11-28-spec-downstream-write-arbitration`、`2026-11-30-spec-sync-delete-baseline-guard`）
- **跨仓 worktree 清理 fail-closed**：未落地检测与解链失败不再放行，堵跨仓清理误删未 apply 交付（`2026-11-30-worktree-cross-cleanup-fail-closed`）
- **`setup` 写 mcp.json 解析失败拒写并备份**，不再静默清空既有 MCP 配置（`2026-11-30-setup-mcp-config-guard`）
- **agent-log 后台上报改调用方显式开关**，库默认同步零回归（`2026-11-30-sync-tails-background` `e6a52e5e`）

### Added

- 评审清单补「清单外开放发现项」，brainstorm 与轻量评审双通道（`2026-11-30-review-open-finding`）
- hooks：spec 文档写入层乐观锁——读记基线、写前比对、被改写即阻止重读（`2026-11-28-file-write-optimistic-lock`）
- flow：design 第五节「入口与边界」表解析器 `parseEntryTable`，管道表结构校验与代别判定 fail-closed（`2026-11-29-flow-entry-table-acceptance`）
- file-guard 补逃生阀；跨仓编辑不再被 cwd 项目流程门误拦（`2026-11-28-file-guard-kill-switch`）

### Fixed

**flow / CLI**
- `--runtime-root` 全链同源，complete 产物落 `resolveRuntimeRoot`（`2026-11-30-runtime-root-passthrough`）
- 冻结面声明优先保留工具治理交付，docs 归属过滤剔他侧（`2026-11-30-freeze-declared-governance-face`）
- 绑定自动补全接通 runtimeRoot 并抽可测函数，复活自动绑定（`2026-11-30-flow-autobind-runtime-root`）
- 入口防御加固——归档同名拒收编 + 未知 flag 提示（`1a913cc3`）
- 帮助旗标短路——`flow` 子命令带 `--help/-h`、`flow help` 不再生成临时变更名或走需求清晰度门（`2026-11-26-flow-help-flag-shortcircuit`）
- FR 域词表两侧对齐补下划线——`FR-tool_gateway-001` 等带下划线域不再被拒 / 静默丢节，九处正则单调放宽 + 七例回归（`2026-11-26-fr-anchor-underscore-domain-align`）
- 文件变更清单节兼容 1~6 级标题并提前拦截解析为空（`2026-11-28-design-file-list-h1-heading`）
- prompt 注入值改函数替换，堵 `$&` / `$'` / `` $` `` / `$$` 展开污染（`2026-11-30-prompt-substitute-literal`）

**run / 门禁 / 审计**
- 修复 6 处审计实测确认缺陷——auto `--done` const 回归 + 4 处未声明变量被 fail-soft 吞（`2026-11-30-failsoft-undef-fixes`）
- auto `--done` 尊重 `stageCompleted=false`，堵陈旧推进越过未完成阶段（`2026-11-30-auto-done-stage-completed-guard`）
- 长门写回加版本 CAS，拒绝旧快照覆盖并行推进（`2026-11-30-complete-write-cas`）
- file-guard 写后重记基线，同会话连续编辑不再误拦（`2026-11-30-file-guard-write-rebaseline`）
- checkpoint：临时索引名唯一 + 显式 pathspec 快照替代裸 `add -A`；零依赖唯一名与 NUL 分隔符修正（`2026-11-30-checkpoint-tick-scope`）
- test-ledger 脏指纹纳入文件内容并加 TTL，堵同脏文件假绿复用（`2026-11-30-test-ledger-content-ttl`）
- `buildDepsBatches` 接通 specBase，`runner_flags` 配置真实生效（`2026-11-30-deps-batches-runner-flags-wire`）

**git / worktree**
- `safeGit` 错误面取 stderr fatal 行，复活 `index.lock` 退避重试（`2026-11-30-git-helper-error-surface`）
- worktree-apply 回滚自证接通 patch 文件面，复活残留二次还原（`2026-11-30-worktree-apply-rollback-selfcheck`）
- worktree cleanup 补主仓根硬守卫与 fallback 删除范围守卫（`2026-11-30-worktree-cleanup-main-guard`）

**sync / 平台**
- pull 脏度谓词兼容无同步基线，防本地进度被平台快照覆盖（`2026-11-30-sync-localdirty-null-base`）
- 平台指针三写改原子写，读者不再读到半截 JSON（`2026-11-30-platform-pointer-atomic-write`）
- bg-sync 首轮前 `O_EXCL` 抢锁 + 心跳判活；watcher 按 ref/runs 指纹缓存（`2026-11-30-bgsync-lock-and-watcher-cache`）
- 推送超时按块自适应 + 块超时二分降级 + 缺省块 1MB + 失败计数分键（`2026-11-28-spec-sync-push-adaptive-timeout`）

**hooks**
- thin 放行前置到 stage 判定之前 + execute design 归属护栏（`2026-11-30-thin-passthrough-parallel-execute`）
- 非 SillySpec 项目穿越 + `findSpecRoot` 要求 `.git` 同目录，防家目录遗留 `.sillyspec` 误判子树（`2026-11-28-hook-non-sillyspec-passthrough`）

**knowledge / sentinel / review**
- 域写原子化 + 同步锁 + 条目级幂等；修长门 CAS 自伤（`2026-11-30-knowledge-write-atomic`）
- 完成证据按变更限定，堵跨变更 task 误认；兼容旧式匿名提交（`2026-11-30-sentinel-evidence-scope`）
- 审查产出空窗改为宽限重试，不误判终态不误引导降级（`2026-11-30-review-dispatch-extract-grace`）

**archive / scan / doctor / init**
- 归档提交命令自包含未跟踪归档目录 / 蒸馏文件的前置 `git add`（`2026-11-30-archive-commit-untracked-selfadd`）
- 无 module-impact 声明面时不再目录级 add docs，改精确提示；module-impact 存在但无更新结果表时告警（`2026-11-30-archive-docs-add-precise`、`2026-11-30-archive-impact-table-warning`）
- scan：project 名占位回退、引用符号规则明示、finalize 精确暂存；本地 postcheck 收紧为 `failed_post_check` 并按注册表遍历项目（`2026-11-30-scan-toolchain-fixes`、`2026-11-30-scan-postcheck-hardening`）
- endpoint：Spring 提取器补 `lineAt`（`2026-11-30-endpoint-scan-fixes`）
- doctor `safe_actions` 对象化，`--json` 不再出字符索引垃圾对象（`2026-11-30-doctor-safe-actions`）
- init 运行时残留清理改黑名单语义并兼认新布局 db（`2026-11-30-runtime-cleanup-blacklist`）
- 安全：凭据崩溃备份 `*.local.yaml.bak` 纳入 git / npm 忽略面，用户项目 `.gitignore` 规则集补齐（`2026-11-29-cred-bak-ignore`、`2026-11-29-init-ignore-cred-bak`）

### Performance

- apply 链六处逐文件 git 改批量——`cat-file --batch` / 分块 checkout+回退 / 批量归因；附带修复 `batchStageBlobSha256` 恒空 Map 的 encoding+input 冲突（`2026-11-30-apply-batch-git`）
- lint 语法检查并发池 + 导出扫描 token 集合，124s→29s（`2026-11-30-lint-parallel`）
- docs 引用提取改行/token 锚定线性化、符号锚 docLine 改游标累计、引用正则加长度帽堵二次方回溯（`2026-11-30-docs-refs-linear`、`2026-11-30-docs-symbol-cursor`、`2026-11-30-refs-length-cap`）
- 依赖符号收集改两次批量 diff + ls-files 兜底，spawn 2N→≤3（`2026-11-30-deps-symbol-batch-diff`）
- FR 覆盖面源3 改一次 `git log` 索引 + refs 指纹缓存，源1/2 短路（`2026-11-30-fr-index-history-batch`）
- knowledge 绑定读取改从已读文本切段，digest O(E×D)→O(E)（`2026-11-30-bindings-from-text`）
- sync：agent-log 推送入队、stepStart 后台化，平台黑洞不再拖命令；终态 marker 验证同步加 45s 总预算（`2026-11-30-sync-tails-background`、`2026-11-30-final-sync-budget`）
- scan 链：facade 探测改模块候选集合查找消四重循环、codegraph affected 参数分块、endpoint 行号游标化 + 目录排除收窄、redomain 两面对账共享一次历史索引、design-facts 相近路径建议一次 basename 索引（`2026-11-30-facade-hint-cache`、`2026-11-30-scan-codegraph-chunk`、`2026-11-30-endpoint-scan-fixes`、`2026-11-30-redomain-history-index`、`2026-11-30-design-facts-close-index`）

### Docs & Chore

- npm 发布包瘦身——排除非运行时仓库资产（`2026-11-29-npm-pack-slim`）
- sillyspec 7 份扫描文档全量重扫对齐最新实现（`62d99de5`）；scan 清理死检查与口径漂移、删 perProject 步骤展开死代码（`2026-11-30-scan-p2-cleanup`、`2026-11-30-scan-perproject-expand-retire`）
- hooks 补用户级安装指引与三条实测局限（`20cdd875`）；CLI 往返合并设计四件套 + Grill 评审（`2026-11-27-cli-roundtrip-merge`）；订正 `unavailable` 配置文案（`2026-11-26-unavailable-wording-fix`）
- docs check 批量重锚失效引用 93 处 + 本轮重构后行号重锚（`2026-11-28-docs-anchor-repair`、`2026-11-30-misc-loose-ends-sweep`）
- 死码清理：redlines / green-cache 死接线、spec-sync-guard 私有符号 export、verify `promoteTraceFromMatrix` 与 verify-probes 模板（`2026-11-30-dead-code-sweep`、`2026-11-28-spec-sync-guard-dead-exports`、`2026-11-29-verify-deadcode-cleanup`）
- 治理：未接线标注 + 知识库锁落点回归修复（`2026-11-30-misc-loose-ends-sweep`）；`.gitignore` 活跃侧 spec 路径清理（`a8dc70f6`）

### Tests

- 新增 flow-robustness、thin 轻量变更主仓放行、hook 四阶段与 execute 优先用例；verify 退役测试债清理（孤儿引用归零）；final-four-fixes 证据门 e2e 适配四阶段（`6d14ce6f`、`2026-11-29-hook-thin-flow-passthrough`、`2026-11-29-hook-stage-hint-readstage-fix`、`2026-11-30-verify-retire-test-debt`、`8bd8ccb8`）

## [3.34.11] - 2026-11-25

- 版本面最小升级（3.34.10→3.34.11），无功能变更（`2026-11-25-release-3411`）。

[4.0.1]: https://www.npmjs.com/package/sillyspec/v/4.0.1
[4.0.0]: https://www.npmjs.com/package/sillyspec/v/4.0.0
[3.34.11]: https://www.npmjs.com/package/sillyspec/v/3.34.11
