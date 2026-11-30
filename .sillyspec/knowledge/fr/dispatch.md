---
author: sillyspec-fr-index
created_at: 2026-11-21T18:58:34.350Z
---

# FR 索引 — dispatch

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/dispatch.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-dispatch-001 声明 --no-review 或 --turbo 形态的变更，其 brainstorm/plan/execute 收口不再派发影子审查，对照账 skips 留痕理由含形态表述
变更：2026-11-21-shadow-dispatch-form-respect
状态：active
摘要：no-review 形态收口跳派留痕；turbo 形态收口同跳；run 跑道变更不命中（flow-state 缺失放行）
全文：.sillyspec/changes/archive/2026-11-21-shadow-dispatch-form-respect/requirements.md#FR-01
最近确认：f10e34e41a046fda1314158458da029968c1bd80

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-shadow-dispatch-form-respect:flow:测试绑定FR-01
  tests: test/shadow-dispatch-form.test.mjs「形态免评审 skip：review_force=false / turbo=true 各 skip+ledger 留痕，flow-state 缺失放行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-shadow-dispatch-form-respect
  status: active

## FR-dispatch-002 未声明免评审形态的轻档变更影子照派，且「影子审查已后台派发」披露行在收口命令退出前同步打出（不再 fire-and-forget 丢输出）
变更：2026-11-21-shadow-dispatch-form-respect
状态：active
摘要：派发成功披露行同步可见；平台不可用不 hang 收口
全文：.sillyspec/changes/archive/2026-11-21-shadow-dispatch-form-respect/requirements.md#FR-02
最近确认：f10e34e41a046fda1314158458da029968c1bd80

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-shadow-dispatch-form-respect:flow:测试绑定FR-02
  tests: test/shadow-dispatch-form.test.mjs「gates 影子挂点同步化：源码结构断言 await 语义（孤儿 .catch fire-and-forget 形态不存在）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-shadow-dispatch-form-respect
  status: active

## FR-dispatch-003 档位判定、ceremony.shadow 开关、幂等闸、probe 前置等既有影子链路逻辑零改动，缺省行为对非免评审形态变更不变
变更：2026-11-21-shadow-dispatch-form-respect
状态：active
摘要：既有 skip 理由不漂移；强制评审档不豁免
全文：.sillyspec/changes/archive/2026-11-21-shadow-dispatch-form-respect/requirements.md#FR-03
最近确认：f10e34e41a046fda1314158458da029968c1bd80

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-shadow-dispatch-form-respect:flow:测试绑定FR-03
  tests: test/shadow-dispatch-form.test.mjs「既有链零改动：非免评审形态走既有链 + tier-not-light 既有文案逐字 + review_force=true 不豁免」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-shadow-dispatch-form-respect
  status: active

## FR-dispatch-004 status 分支宽限窗
变更：2026-11-30-review-dispatch-extract-grace
状态：active
摘要：产出未就绪首查；宽限窗内重复轮询；超窗仍空
场景正文：
- 场景：产出未就绪首查 — Given 派发记录存在、worker 状态 completed、`get_worker_result` 返回空 artifacts 且 answer 为 null；When 调用 `review-dispatch --status`；Then 返回 ok=true / state=completed-extracting，nextStep 含「稍后重试」，guidance 不含降级序列，记录写入 co
- 场景：宽限窗内重复轮询 — Given 记录已带 completedAt 且距今小于宽限窗；When 再次 `--status` 且产出仍空；Then 仍返回 completed-extracting，completedAt 不被重置
- 场景：超窗仍空 — Given completedAt 距今超过宽限窗且产出仍空；When 调用 `--status`；Then 返回 ok=false / state=completed-no-artifact，保留两步出口（salvage / 降级指引）
全文：.sillyspec/changes/archive/2026-11-30-review-dispatch-extract-grace/requirements.md#FR-01
最近确认：b94397b1347187bb788d32c71f647a8938f51065

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-review-dispatch-extract-grace:flow:测试绑定FR-01
  tests: test/review-dispatch-extract-grace.test.mjs「completed 空产出窗口内返回 completed-extracting / 超窗返回 completed-no-artifact」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-review-dispatch-extract-grace
  status: active

## FR-dispatch-005 inline 派发分支宽限
变更：2026-11-30-review-dispatch-extract-grace
状态：active
摘要：窗口内产出延迟
场景正文：
- 场景：窗口内产出延迟 — Given inline waitMs=60s、worker 第 10s completed 但产出 30s 后才可读；When 轮询至完成；Then 不提前失败，产出可读后提取成功并落 review.json
全文：.sillyspec/changes/archive/2026-11-30-review-dispatch-extract-grace/requirements.md#FR-02
最近确认：b94397b1347187bb788d32c71f647a8938f51065

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-review-dispatch-extract-grace:flow:测试绑定FR-02
  tests: test/review-dispatch-extract-grace.test.mjs「inline 轮询产出延迟不提前失败」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-review-dispatch-extract-grace
  status: active

## FR-dispatch-006 salvage 文案
变更：2026-11-30-review-dispatch-extract-grace
状态：active
摘要：salvage 遇空窗
场景正文：
- 场景：salvage 遇空窗 — Given worker completed、产出一时为空；When `--status --salvage`；Then 指引含「稍后重试」提示，且不改变原文落盘行为
全文：.sillyspec/changes/archive/2026-11-30-review-dispatch-extract-grace/requirements.md#FR-03
最近确认：b94397b1347187bb788d32c71f647a8938f51065

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-review-dispatch-extract-grace:flow:测试绑定FR-03
  tests: test/review-dispatch-extract-grace.test.mjs「salvage 空产出指引含稍后重试」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-review-dispatch-extract-grace
  status: active

## FR-dispatch-007 测试覆盖
变更：2026-11-30-review-dispatch-extract-grace
状态：active
摘要：用例入仓
场景正文：
- 场景：用例入仓 — Given 新增测试文件；When 运行 `node --test <文件>`；Then 全部用例通过且覆盖 completed-extracting / 超窗终态 / 就绪成功三路径
全文：.sillyspec/changes/archive/2026-11-30-review-dispatch-extract-grace/requirements.md#FR-04
最近确认：b94397b1347187bb788d32c71f647a8938f51065

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-review-dispatch-extract-grace:flow:测试绑定FR-04
  tests: test/review-dispatch-extract-grace.test.mjs「全部用例通过（node --test）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-review-dispatch-extract-grace
  status: active
