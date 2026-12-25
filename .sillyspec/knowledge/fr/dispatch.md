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

## FR-dispatch-008 client.createMission 支持 originSessionId/originKind 透传（create_mission args 含 origin_session_id/origin_kind 两键）；新增 convergeMission 封装（best-effort 纯置位，失败仅告警不阻断）
变更：2026-11-13-review-dispatch-origin-session
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-13-review-dispatch-origin-session/requirements.md#FR-01
最近确认：faab0f2ebf51b898ed2193eb9de7970e6c7ea3e7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-review-dispatch-origin-session:flow:测试绑定FR-01
  tests: test/review-dispatch-origin-session.test.mjs「⑦ client：origin 成对透传 snake_case / 单值不传 / convergeMission 封装」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-review-dispatch-origin-session
  status: active

## FR-dispatch-009 runReviewDispatch create 模式：env SILLYHUB_SESSION_ID 非空时 createMission 收到该值与 originKind=review；env 缺失静默不传
变更：2026-11-13-review-dispatch-origin-session
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-13-review-dispatch-origin-session/requirements.md#FR-02
最近确认：faab0f2ebf51b898ed2193eb9de7970e6c7ea3e7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-review-dispatch-origin-session:flow:测试绑定FR-02
  tests: test/review-dispatch-origin-session.test.mjs「① 厚道 create：env 非空 → originSessionId/originKind=review 透传」 | test/review-dispatch-origin-session.test.mjs「② 厚道 create：env 缺失 → 不传两键（零回归）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-review-dispatch-origin-session
  status: active

## FR-dispatch-010 runReviewDispatch status 回收成功（completed 且 persistStageReview ok）后调用 convergeMission（mock 断言调用）
变更：2026-11-13-review-dispatch-origin-session
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-13-review-dispatch-origin-session/requirements.md#FR-03
最近确认：faab0f2ebf51b898ed2193eb9de7970e6c7ea3e7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-review-dispatch-origin-session:flow:测试绑定FR-03
  tests: test/review-dispatch-origin-session.test.mjs「③ 厚道 status 回收成功 → convergeMission 收口一次」 | test/review-dispatch-origin-session.test.mjs「④ 厚道 status 提取失败 → 不调 converge」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-review-dispatch-origin-session
  status: active

## FR-dispatch-011 runThinReviewInline：同样传参 + 校验通过落盘后调 convergeMission
变更：2026-11-13-review-dispatch-origin-session
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-13-review-dispatch-origin-session/requirements.md#FR-04
最近确认：faab0f2ebf51b898ed2193eb9de7970e6c7ea3e7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-review-dispatch-origin-session:flow:测试绑定FR-04
  tests: test/review-dispatch-origin-session.test.mjs「⑤ 薄道 inline：传参 + 校验通过落盘后 converge」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-review-dispatch-origin-session
  status: active

## FR-dispatch-012 renderSillyHubInstruction（execute 路径A指令模板）create_mission 调用指引含 origin_session_id/origin_kind（kind=execute，读 env SILLYHUB_SESSION_ID）；不加 converge 调用（维持 D-004 execute 边界）
变更：2026-11-13-review-dispatch-origin-session
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-13-review-dispatch-origin-session/requirements.md#FR-05
最近确认：faab0f2ebf51b898ed2193eb9de7970e6c7ea3e7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-review-dispatch-origin-session:flow:测试绑定FR-05
  tests: test/review-dispatch-origin-session.test.mjs「⑥ execute 路径A指令模板：env 非空含 origin 行 / env 空无该行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-review-dispatch-origin-session
  status: active

## FR-dispatch-013 dispatchShadowReview 链路不读 env 不传 origin 键（现状保持，测试断言）
变更：2026-11-13-review-dispatch-origin-session
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-13-review-dispatch-origin-session/requirements.md#FR-06
最近确认：faab0f2ebf51b898ed2193eb9de7970e6c7ea3e7

## FR-dispatch-014 既有触及面测试回归绿（node test/run-tests.mjs 定向跑）
变更：2026-11-13-review-dispatch-origin-session
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-13-review-dispatch-origin-session/requirements.md#FR-07
最近确认：faab0f2ebf51b898ed2193eb9de7970e6c7ea3e7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-review-dispatch-origin-session:flow:测试绑定FR-07
  tests: test/execute-testcase-design-include.test.mjs | test/review-dispatch.test.mjs | test/review-inline-dispatch.test.mjs | test/sillyhub-mcp-platform-fixes.test.mjs | test/tdd-scope-guidance.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-review-dispatch-origin-session
  status: active

## FR-dispatch-015 dispatchShadowReview create 路径：env SILLYHUB_SESSION_ID 非空时 createMission 收到 originSessionId + originKind='review'；env 缺失时不传两键（零回归）——新增单测覆盖两分支
变更：2026-12-20-shadow-review-origin-anchor
状态：active
摘要：影子派发在平台托管会话内收口；影子派发在手工终端（无 env）
全文：.sillyspec/changes/archive/2026-12-20-shadow-review-origin-anchor/requirements.md#FR-01
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-20-shadow-review-origin-anchor:flow:测试绑定FR-01
  tests: test/review-dispatch-origin-session.test.mjs「⑧ 影子 create：env 非空 → originSessionId/originKind=review 透传」 | test/review-dispatch-origin-session.test.mjs「⑨ 影子 create：env 缺失 → 不传两键（零回归）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-20-shadow-review-origin-anchor
  status: active

## FR-dispatch-016 影子 mission 的 objective 以「[影子审查] 」前缀开头（workerPrompt 不变），会话页卡片可与正式评审卡区分
变更：2026-12-20-shadow-review-origin-anchor
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-shadow-review-origin-anchor/requirements.md#FR-02
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-20-shadow-review-origin-anchor:flow:测试绑定FR-02
  tests: test/review-dispatch-origin-session.test.mjs「⑧ 影子 create：env 非空 → originSessionId/originKind=review 透传」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-20-shadow-review-origin-anchor
  status: active

## FR-dispatch-017 src/run/gates.js 影子披露行改为「ℹ️ 影子审查已派发：mission <uuid> / worker <uuid>」形态，主仓 review-tool-anchor.ts DISPATCH_MISSION_RE 正则可精确匹配完整 uuid
变更：2026-12-20-shadow-review-origin-anchor
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-shadow-review-origin-anchor/requirements.md#FR-03
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-20-shadow-review-origin-anchor:flow:测试绑定FR-03
  tests: test/shadow-dispatch-form.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-20-shadow-review-origin-anchor
  status: active

## FR-dispatch-018 薄道 inline 披露行（review-dispatch.js say 调用）同步改为「已派发：mission <完整 uuid>」形态，不再截 8 位
变更：2026-12-20-shadow-review-origin-anchor
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-shadow-review-origin-anchor/requirements.md#FR-04
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-20-shadow-review-origin-anchor:flow:测试绑定FR-04
  tests: test/review-inline-dispatch.test.mjs「派发披露行含完整 missionId 并匹配主仓锚定正则」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-20-shadow-review-origin-anchor
  status: active

## FR-dispatch-019 originAnchorFromEnv 注释与 test/review-dispatch-origin-session.test.mjs 头注释更新为「影子链路同样传 origin」，不再写「刻意不调用」
变更：2026-12-20-shadow-review-origin-anchor
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-shadow-review-origin-anchor/requirements.md#FR-05
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-20-shadow-review-origin-anchor:flow:测试绑定FR-05
  tests: test/review-dispatch-origin-session.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-20-shadow-review-origin-anchor
  status: active

## FR-dispatch-020 既有测试 test/shadow-dispatch-form.test.mjs、test/review-dispatch-origin-session.test.mjs、test/review-dispatch.test.mjs、test/review-inline-dispatch.test.mjs 全绿
变更：2026-12-20-shadow-review-origin-anchor
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-shadow-review-origin-anchor/requirements.md#FR-06
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-20-shadow-review-origin-anchor:flow:测试绑定FR-06
  tests: test/review-dispatch-origin-session.test.mjs「全文件回归」 | test/review-dispatch.test.mjs「全文件回归」 | test/review-inline-dispatch.test.mjs「全文件回归」 | test/shadow-dispatch-form.test.mjs「全文件回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-20-shadow-review-origin-anchor
  status: active

## FR-dispatch-021 decisions.md 记录 D-001：推翻 2026-11-13-review-dispatch-origin-session FR-06（用户 2026-12-20 裁决，理由：影子审查是真实消耗 token 的平台会话，用户须在主会话可见）
变更：2026-12-20-shadow-review-origin-anchor
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-shadow-review-origin-anchor/requirements.md#FR-07
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242

## FR-dispatch-022 sillyspec review-dispatch --status 遇 worker failed 且 error_type=provider_error 且 retryCount<1 → 自动 createMission + dispatchWorker 重派 1 次（同 stage/change 重建任务书，写回 record：新 missionId/workerId、retryCount=1、state in-flight），返回 ok:true state:'retrying' 与继续 --status 指引
变更：2026-12-22-review-dispatch-retry-on-provider-error
状态：active
摘要：worker 因 provider_error 失败
全文：.sillyspec/changes/archive/2026-12-22-review-dispatch-retry-on-provider-error/requirements.md#FR-01
最近确认：0b6f0fff5eb09bfa5c01571ba01cb90b95dfe6fb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-22-review-dispatch-retry-on-provider-error:flow:测试绑定FR-01
  tests: test/review-dispatch.test.mjs「provider_error 失败 → 自动重派 1 次（新 mission/worker，retryCount=1，state retrying）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-22-review-dispatch-retry-on-provider-error
  status: active

## FR-dispatch-023 重派后仍失败（retryCount>=1）或非 provider_error 失败或 killed → 清记录走既有降级指引（行为逐字不变）
变更：2026-12-22-review-dispatch-retry-on-provider-error
状态：active
摘要：重试耗尽；非 provider_error 失败
全文：.sillyspec/changes/archive/2026-12-22-review-dispatch-retry-on-provider-error/requirements.md#FR-02
最近确认：0b6f0fff5eb09bfa5c01571ba01cb90b95dfe6fb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-22-review-dispatch-retry-on-provider-error:flow:测试绑定FR-02
  tests: test/review-dispatch.test.mjs「重试耗尽 / 非 provider_error 失败 → 不重派，走既有降级指引」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-22-review-dispatch-retry-on-provider-error
  status: active

## FR-dispatch-024 重派自身抛错或未返回 workerId → 不抛穿，回落既有 failed + 降级指引
变更：2026-12-22-review-dispatch-retry-on-provider-error
状态：active
摘要：重派 dispatchWorker 抛错
全文：.sillyspec/changes/archive/2026-12-22-review-dispatch-retry-on-provider-error/requirements.md#FR-03
最近确认：0b6f0fff5eb09bfa5c01571ba01cb90b95dfe6fb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-22-review-dispatch-retry-on-provider-error:flow:测试绑定FR-03
  tests: test/review-dispatch.test.mjs「重派 dispatchWorker 抛错 → 不抛穿，回落 failed + 降级指引且记录已清」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-22-review-dispatch-retry-on-provider-error
  status: active

## FR-dispatch-025 相关单测新增（重派成功 / 重试耗尽 / 非 provider_error 不重派 / 重派异常），既有 review-dispatch 用例全绿
变更：2026-12-22-review-dispatch-retry-on-provider-error
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-22-review-dispatch-retry-on-provider-error/requirements.md#FR-04
最近确认：0b6f0fff5eb09bfa5c01571ba01cb90b95dfe6fb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-22-review-dispatch-retry-on-provider-error:flow:测试绑定FR-04
  tests: test/review-dispatch.test.mjs「全文件回归（既有 create-status-kill 等用例全绿）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-22-review-dispatch-retry-on-provider-error
  status: active
