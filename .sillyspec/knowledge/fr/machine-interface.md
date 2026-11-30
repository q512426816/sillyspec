---
author: sillyspec-fr-index
created_at: 2026-10-14T06:33:52.447Z
---

# FR 索引 — machine-interface

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/machine-interface.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-machine-interface-001 facts 无 apiFace（--init 后形态）时，gate 口径校验 design接口表# 锚点不再恒空指：经实况解析注入后命中 design.md 表格端点（与 backfill 产物同形同源：同一 parseDesignApiTable 单一产物源）
变更：2026-10-14-gate-verify-apiface-preflight
状态：active
摘要：主路径（--init 后首次 gate 预检）
场景正文：
- 场景：主路径（--init 后首次 gate 预检） — Given verify-facts.json 为 --init 后形态（无 apiFace 键）且 design.md 接口段表格含 GET /api/x，verify-；When 走 validateApiCoverageMatrix（注入实况解析面）；Then 零空指错误且判定 ok=true
全文：.sillyspec/changes/archive/2026-10-14-gate-verify-apiface-preflight/requirements.md#FR-01
最近确认：30cdee45ba5f3c1a0ebc4c2d4672108a31282057

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-gate-verify-apiface-preflight:flow:测试绑定FR-01
  tests: test/api-coverage-matrix.test.mjs「9. gate 预检注入：facts 无 apiFace（--init 后形态）→ 实况面命中锚点不再恒空指」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-gate-verify-apiface-preflight
  status: active

## FR-machine-interface-002 facts.apiFace 过期（design.md 已改）时，注入的实况解析面优先生效，预检与 --done backfill 后判定一致（预检过=必过）
变更：2026-10-14-gate-verify-apiface-preflight
状态：active
摘要：主路径（design.md 改后、facts 未回填）
场景正文：
- 场景：主路径（design.md 改后、facts 未回填） — Given facts.apiFace 为旧端点集、design.md 已新增端点、矩阵锚点指向新端点；When 注入实况解析面 不注入（现状对照）；Then 新端点锚点命中放行 空指打回
全文：.sillyspec/changes/archive/2026-10-14-gate-verify-apiface-preflight/requirements.md#FR-02
最近确认：30cdee45ba5f3c1a0ebc4c2d4672108a31282057

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-gate-verify-apiface-preflight:flow:测试绑定FR-02
  tests: test/api-coverage-matrix.test.mjs「9b. 注入优先于过期 facts.apiFace（预检过=必过）；不注入保持现状空指对照」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-gate-verify-apiface-preflight
  status: active

## FR-machine-interface-003 gate 保持零落盘（D-002 只读契约不破）；解析异常 fail-soft 退回 facts 口径
变更：2026-10-14-gate-verify-apiface-preflight
状态：active
摘要：主路径（design.md 缺失/异常）
场景正文：
- 场景：主路径（design.md 缺失/异常） — Given changeDir/design.md 缺失（或读取解析抛异常）；When 实况解析面计算；Then 返回空面/不注入且不抛出、零文件写入，校验按 facts 口径继续
全文：.sillyspec/changes/archive/2026-10-14-gate-verify-apiface-preflight/requirements.md#FR-03
最近确认：30cdee45ba5f3c1a0ebc4c2d4672108a31282057

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-gate-verify-apiface-preflight:flow:测试绑定FR-03
  tests: test/api-coverage-matrix.test.mjs「9d. design.md 缺失 → helper 返 null 不注入，facts 口径继续（含 backfill 基线空面锁）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-gate-verify-apiface-preflight
  status: active

## FR-machine-interface-004 既有回归全绿（api-coverage-matrix / pass-eligibility 等）
变更：2026-10-14-gate-verify-apiface-preflight
状态：active
摘要：主路径（收口实测对账）
场景正文：
- 场景：主路径（收口实测对账） — Given 三处 src 改动与新测试落盘；When 跑项目测试命令与 lint；Then 零失败零新增告警
全文：.sillyspec/changes/archive/2026-10-14-gate-verify-apiface-preflight/requirements.md#FR-04
最近确认：30cdee45ba5f3c1a0ebc4c2d4672108a31282057

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-gate-verify-apiface-preflight:flow:测试绑定FR-04
  tests: test/api-coverage-matrix.test.mjs「既有 1~8 组全量重跑零失败（含 8d backfill 复用同源 helper 的结构性证据）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-gate-verify-apiface-preflight
  status: active

## FR-machine-interface-005 大仓代码树键非空——safeGit 显式 maxBuffer（必须）
变更：2026-10-21-verify-reuse-large-repo
状态：active
摘要：ls-tree 输出 >1MB 的仓；非 git 目录（语义保持）
全文：.sillyspec/changes/archive/2026-10-21-verify-reuse-large-repo/requirements.md#FR-01
最近确认：3c165eb38e5dcccdb611cdabcd8f8c477d258acc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-verify-reuse-large-repo:flow:测试绑定FR-01
  tests: test/verify-reuse-large-repo.test.mjs「大仓（ls-tree>1MB）computeCodeTreeKey 非 null——maxBuffer 回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-verify-reuse-large-repo
  status: active

## FR-machine-interface-006 verify 中间步 --done 批量资格先行——批量不会触发不预跑亲测（必须）
变更：2026-10-21-verify-reuse-large-repo
状态：active
摘要：报告未就绪的中间步 --done；报告就绪的 --done（批量会触发）
全文：.sillyspec/changes/archive/2026-10-21-verify-reuse-large-repo/requirements.md#FR-02
最近确认：3c165eb38e5dcccdb611cdabcd8f8c477d258acc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-verify-reuse-large-repo:flow:测试绑定FR-02
  tests: test/verify-reuse-large-repo.test.mjs「isVerifyBatchEligible 纯资格判定矩阵（不 mutating）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-verify-reuse-large-repo
  status: active

## FR-machine-interface-007 收口门与 gate verify 对同签名失败记录复用阻断（必须）
变更：2026-10-21-verify-reuse-large-repo
状态：active
摘要：同签名失败复用命中；豁免/代码/配置变化后回退真跑
全文：.sillyspec/changes/archive/2026-10-21-verify-reuse-large-repo/requirements.md#FR-03
最近确认：3c165eb38e5dcccdb611cdabcd8f8c477d258acc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-verify-reuse-large-repo:flow:测试绑定FR-03
  tests: test/verify-reuse-large-repo.test.mjs「consultFailedScanReuse 命中/键失配/TTL 过期/RERUN 旁路矩阵」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-verify-reuse-large-repo
  status: active

## FR-machine-interface-008 回归测试与既有测试面全绿（必须）
变更：2026-10-21-verify-reuse-large-repo
状态：active
摘要：测试面
全文：.sillyspec/changes/archive/2026-10-21-verify-reuse-large-repo/requirements.md#FR-04
最近确认：3c165eb38e5dcccdb611cdabcd8f8c477d258acc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-verify-reuse-large-repo:flow:测试绑定FR-04
  tests: test/verify-reuse-large-repo.test.mjs「回归面：既有五文件复跑 0 失败」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-verify-reuse-large-repo
  status: active

## FR-machine-interface-009 删除 redlines 死码及其死代码测试
变更：2026-11-30-dead-code-sweep
状态：active
摘要：残留检查
场景正文：
- 场景：残留检查 — Given 删除后全仓源码；When 扫描 `redlines\.js`；Then 零命中
全文：.sillyspec/changes/archive/2026-11-30-dead-code-sweep/requirements.md#FR-01
最近确认：84b455713fc775108d5c155ef51ba8f87176a427

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-dead-code-sweep:flow:测试绑定FR-01
  tests: test/dead-code-sweep.test.mjs「redlines 已删除且全仓无残留引用」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-dead-code-sweep
  status: active

## FR-machine-interface-010 移除 green-cache 死接线；保留模块与动态 import 消费方
变更：2026-11-30-dead-code-sweep
状态：active
摘要：边界钉
场景正文：
- 场景：边界钉 — Given 清理后源码；When 检查两文件导入与动态消费方；Then 无 green-cache 引用且 classify-change/quick-recommend 仍在
全文：.sillyspec/changes/archive/2026-11-30-dead-code-sweep/requirements.md#FR-02
最近确认：84b455713fc775108d5c155ef51ba8f87176a427

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-dead-code-sweep:flow:测试绑定FR-02
  tests: test/dead-code-sweep.test.mjs「green-cache 死接线已移除；模块与动态 import 消费方保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-dead-code-sweep
  status: active

## FR-machine-interface-011 lint 仍全绿；新增回归并跑绿相关测试面
变更：2026-11-30-dead-code-sweep
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/dead-code-sweep.test.mjs；When 运行该测试与 lint/相关既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-dead-code-sweep/requirements.md#FR-03
最近确认：84b455713fc775108d5c155ef51ba8f87176a427

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-dead-code-sweep:flow:测试绑定FR-03
  tests: test/gate-last-reader.test.mjs「gates 既有面」 | test/mcp-server.test.mjs「machine-interface 既有面」 | test/quick-recommend-filter.test.mjs「动态消费方既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-dead-code-sweep
  status: active
