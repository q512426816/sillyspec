---
author: sillyspec-fr-index
created_at: 2026-10-13T16:20:31.476Z
---

# FR 索引 — progress

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/progress.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-progress-001 initChangeIfNoActive（progress.js）：INSERT..SELECT 带 NOT EXISTS(status='active') 与 NOT EXISTS(name=?) 双守卫，单语句原子抢占；抢到→建行+种 stages+建目录，返回 created:true；已有活跃→created:false 附 activeChanges 清单；同名行已存在（任意 status）→created:false
变更：2026-10-13-autocreate-atomic-claim
状态：active
摘要：零活跃抢占成功；已有活跃拒绝；同名行已存在拒绝
全文：.sillyspec/changes/archive/2026-10-13-autocreate-atomic-claim/requirements.md#FR-01
最近确认：567661aa06918db579ea7e0f2d25e9effa4462f8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-autocreate-atomic-claim:flow:测试绑定FR-01
  tests: test/init-change-if-no-active.test.mjs「零活跃抢占/已有活跃拒绝/同名拒绝」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-autocreate-atomic-claim
  status: active

## FR-progress-002 run/command.js 两处自动建名调用点（brainstorm 无 --change / run auto）改用原子抢占，抢占失败走既有 exit 2 多活跃引导文案
变更：2026-10-13-autocreate-atomic-claim
状态：active
摘要：有活跃时裸 run brainstorm
全文：.sillyspec/changes/archive/2026-10-13-autocreate-atomic-claim/requirements.md#FR-02
最近确认：567661aa06918db579ea7e0f2d25e9effa4462f8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-autocreate-atomic-claim:flow:测试绑定FR-02
  tests: test/init-change-if-no-active.test.mjs「run brainstorm 裸跑 exit 2 引导」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-autocreate-atomic-claim
  status: active

## FR-progress-003 抢占失败的进程不得留下 changes/<自动名>/ 空目录或 DB 行（败者零残留）
变更：2026-10-13-autocreate-atomic-claim
状态：active
摘要：败者零残留
全文：.sillyspec/changes/archive/2026-10-13-autocreate-atomic-claim/requirements.md#FR-03
最近确认：567661aa06918db579ea7e0f2d25e9effa4462f8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-autocreate-atomic-claim:flow:测试绑定FR-03
  tests: test/init-change-if-no-active.test.mjs「败者零残留（目录与 DB 行）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-autocreate-atomic-claim
  status: active

## FR-progress-004 显式 --change 路径（initChange）语义不变，既有测试全绿
变更：2026-10-13-autocreate-atomic-claim
状态：active
摘要：显式路径回归
全文：.sillyspec/changes/archive/2026-10-13-autocreate-atomic-claim/requirements.md#FR-04
最近确认：567661aa06918db579ea7e0f2d25e9effa4462f8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-autocreate-atomic-claim:flow:测试绑定FR-04
  tests: test/init-change-if-no-active.test.mjs「initChange 显式路径语义不变（重名跳过/目录先建）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-autocreate-atomic-claim
  status: active

## FR-progress-005 progress show --json 对 tier=thin 且活跃变更报 current_stage='thin'、stage_label='◈ 轻量变更'
变更：2026-10-21-overview-thin-stage
状态：active
摘要：thin 活跃变更投影覆写
场景正文：
- 场景：thin 活跃变更投影覆写 — Given 本地进度库存在活跃变更 chg 且 `changes/chg/flow-state.yaml` 含 `tier: thin`；When 执行 `runStatusOverview`（`progress show --json` 数据源）；Then `data.changes` 中 chg 条目 `current_stage === 'thin'` 且 `stage_label === '◈ 轻量变更'`，
全文：.sillyspec/changes/archive/2026-10-21-overview-thin-stage/requirements.md#FR-01
最近确认：48da565007c0b7ca56622299ee1f0feadf769380

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-overview-thin-stage:flow:测试绑定FR-01
  tests: test/overview-thin-stage.test.mjs「thin 活跃变更 overview 投影 thin + DB 行不动」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-overview-thin-stage
  status: active

## FR-progress-006 tier=thick、无 flow-state、flow-state 损坏三种形态不覆写，维持行值 brainstorm（fail-open 同 sync 口径）
变更：2026-10-21-overview-thin-stage
状态：active
摘要：三形态回归
场景正文：
- 场景：三形态回归 — Given 同一 fixture 形态分别改写 flow-state 为 `tier: thick` / 删除 flow-state / 写入损坏 YAML；When 分别执行 overview；Then 三者 `current_stage` 均 === 'brainstorm'、`stage_label` 均 === '🧠 需求探索'。
全文：.sillyspec/changes/archive/2026-10-21-overview-thin-stage/requirements.md#FR-02
最近确认：48da565007c0b7ca56622299ee1f0feadf769380

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-overview-thin-stage:flow:测试绑定FR-02
  tests: test/overview-thin-stage.test.mjs「thick/无 flow-state/损坏三形态不覆写」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-overview-thin-stage
  status: active

## FR-progress-007 归档行不出现在 overview（listChanges 活跃口径不变）
变更：2026-10-21-overview-thin-stage
状态：active
摘要：归档行被排除
场景正文：
- 场景：归档行被排除 — Given thin 活跃变更 chg 经 DB 直改 `status='archived'`；When 执行 overview；Then `data.changes` 不含 chg（active_changes 相应减一）。
全文：.sillyspec/changes/archive/2026-10-21-overview-thin-stage/requirements.md#FR-03
最近确认：48da565007c0b7ca56622299ee1f0feadf769380

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-overview-thin-stage:flow:测试绑定FR-03
  tests: test/overview-thin-stage.test.mjs「归档行不出现在 overview」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-overview-thin-stage
  status: active

## FR-progress-008 既有 platform-sync-thin-stage / change-birth-stage-brainstorm / quick-ghost-exclusion 测试零回归
变更：2026-10-21-overview-thin-stage
状态：active
摘要：回归护栏
场景正文：
- 场景：回归护栏 — Given 本变更三文件改动落盘；When 运行上述三个既有测试文件；Then 全部通过、零失败。
全文：.sillyspec/changes/archive/2026-10-21-overview-thin-stage/requirements.md#FR-04
最近确认：48da565007c0b7ca56622299ee1f0feadf769380

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-overview-thin-stage:flow:测试绑定FR-04
  tests: test/platform-sync-thin-stage.test.mjs「thin 活跃变更上行阶段投影」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-overview-thin-stage
  status: active

## FR-progress-009 resolvePlatformSpecDir 解析结果与 cwd 分属不同 git 仓时大声告警（含指针路径与修复指引）；同仓/无 git 仓/显式 --spec-dir 覆盖三种形态零告警
变更：2026-11-04-junction-guard-rename-content
状态：active
摘要：junction 错绑（事故形态复现）；三零告警形态
全文：.sillyspec/changes/archive/2026-11-04-junction-guard-rename-content/requirements.md#FR-01
最近确认：14e690991ecfdedc8f66c3bfc3590a296f57863f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-junction-guard-rename-content:flow:测试绑定FR-01
  tests: test/junction-guard-rename-content.test.mjs「T1 跨仓告警/T1b 同仓·无git·显式specDir 三零告警」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-junction-guard-rename-content
  status: active

## FR-progress-010 computeSpecOps 的 rename op 携带 content（base64，与 add/update 同款），服务端源行缺失可物化目标不再 422
变更：2026-11-04-junction-guard-rename-content
状态：active
摘要：归档 rename（源行缺失形态）；常规归档 rename 零回归
全文：.sillyspec/changes/archive/2026-11-04-junction-guard-rename-content/requirements.md#FR-02
最近确认：14e690991ecfdedc8f66c3bfc3590a296f57863f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-junction-guard-rename-content:flow:测试绑定FR-02
  tests: test/junction-guard-rename-content.test.mjs「T2 rename 携带 base64 content/常规 rename 零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-junction-guard-rename-content
  status: active

## FR-progress-011 progress 新增 readChangeModifiedTs 与 _writeOptimistic，completeStep 各写点改乐观写，锚变化即拒绝并 exit 1
变更：2026-11-30-complete-write-cas
状态：active
摘要：长门窗口内并行推进
场景正文：
- 场景：长门窗口内并行推进 — Given 会话 A 持有旧快照，会话 B 在 A 的实测窗口内推进了另一步；When A 写回；Then 写回被拒（exit 1），B 的推进保持不变
全文：.sillyspec/changes/archive/2026-11-30-complete-write-cas/requirements.md#FR-01
最近确认：848c7c33c46afce4129ed91f988d2b28513ebd4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-complete-write-cas:flow:测试绑定FR-01
  tests: test/progress-write-cas.test.mjs「锚变化拒绝写入且保留并行推进」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-complete-write-cas
  status: active

## FR-progress-012 并发复现：A 持旧快照、B 推进后 A 写回被拒且 B 的推进保留
变更：2026-11-30-complete-write-cas
状态：active
摘要：CAS 拒绝
场景正文：
- 场景：CAS 拒绝 — Given A anchor=T0 快照未含 B 的推进；When B 写回后 A 以 T0 调用 _writeOptimistic；Then ok:false 且 DB 保留 B 的推进
全文：.sillyspec/changes/archive/2026-11-30-complete-write-cas/requirements.md#FR-02
最近确认：848c7c33c46afce4129ed91f988d2b28513ebd4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-complete-write-cas:flow:测试绑定FR-02
  tests: test/progress-write-cas.test.mjs「A 旧锚写入被拒」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-complete-write-cas
  status: active

## FR-progress-013 新增回归测试并跑绿，既有 complete/progress 测试面全绿
变更：2026-11-30-complete-write-cas
状态：active
摘要：回归面
场景正文：
- 场景：回归面 — Given 本变更改动 src/progress.js 与 src/run/complete.js 的写入面；When 运行相关测试；Then 零失败
全文：.sillyspec/changes/archive/2026-11-30-complete-write-cas/requirements.md#FR-03
最近确认：848c7c33c46afce4129ed91f988d2b28513ebd4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-complete-write-cas:flow:测试绑定FR-03
  tests: test/db-concurrency.test.mjs「DB 并发既有面」 | test/preview-progress.test.mjs「progress 既有面」 | test/progress-write-cas.test.mjs「同命令新锚续用」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-complete-write-cas
  status: active

## FR-progress-014 定位流入通道（哪个命令/配置/后台任务在把平台仓变更写进本仓 changes/ 与 sillyspec.db），给出证据（日志/代码路径）
变更：2026-12-01-knowledge-backflow-guard
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-knowledge-backflow-guard/requirements.md#FR-01
最近确认：3e92b574cf5e08fa451080235bb5e8428e1a7f6a

## FR-progress-015 该通道在本仓被关闭或加仓归属过滤，且不影响本仓自身变更的正常同步
变更：2026-12-01-knowledge-backflow-guard
状态：active
摘要：跨仓错绑默认阻断；逃生阀降告警；三零形态不变；runCommand 恢复链（真 CLI）
全文：.sillyspec/changes/archive/2026-12-01-knowledge-backflow-guard/requirements.md#FR-02
最近确认：3e92b574cf5e08fa451080235bb5e8428e1a7f6a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-01-knowledge-backflow-guard:flow:测试绑定FR-02
  tests: test/junction-guard-rename-content.test.mjs「T1 跨仓错绑默认阻断（抛 PointerUnreachableError 子类）/T1a 逃生阀 env 降 warn 返回值不变/T1b 同仓·无git·显式specDir 三零形态/T1c junction 路径形态 guard 内 realpath/T1d 真 CLI runCommand 恢复链级 E2E」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-01-knowledge-backflow-guard
  status: active

## FR-progress-016 闭后复跑 sillyspec status 不再出现「本地无目录」的平台变更
变更：2026-12-01-knowledge-backflow-guard
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-knowledge-backflow-guard/requirements.md#FR-03
最近确认：3e92b574cf5e08fa451080235bb5e8428e1a7f6a
