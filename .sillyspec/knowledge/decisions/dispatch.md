# 决策知识 — dispatch

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-dispatch-001@v1 2026-11-21-shadow-dispatch-form-respect——痛点实证（2026-11-21）：`2026-11-21-verify-gate-scope-speed` 按 `--no-review` 形态收口时，主会话如
状态：implemented
变更：2026-11-21-shadow-dispatch-form-respect
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-21-shadow-dispatch-form-respect/design.md
文件：src/review-dispatch.js, src/run/gates.js, test/shadow-dispatch-form.test.mjs
最近确认：f10e34e41a046fda1314158458da029968c1bd80
理由：痛点实证（2026-11-21）：`2026-11-21-verify-gate-scope-speed` 按 `--no-review` 形态收口时，主会话如实报告「不派平台评审」，但 `src/run/gates.js:1744` 的影子旁路在 brainstorm 收口自动向平台派发独立审查会话（pi 会话 23:29:21 被建、12s failed），且 fire-and-forget 使 `ℹ️ 影子审查已后台派发` 披露行落在主会话读不到的时机——形态选择被旁路穿透 + 披露缺口。用户裁决：**形态压过旁路、影子机制保留但派发必须可见**。 两处小改（方案内聚优先）： 1. **形态门（`src/review-dispatch.js`，dispatchShadowReview 内聚）**：create 模式既有前置校验链（tier-missing → tier-not-light → shadow-off → 幂等闸 → client → probe）**最前**插入形态免评审检查——`readFlowState(join(specBase,'changes',changeName))`（`src/flow-state.js` 既有 fail-soft 读取器，缺文件/损坏 → null → 不命中），`st.review_force === false || st.turbo === true` → 走既有 skip 通道留痕 `form-review-exempt（变更声明免评审形态：<形态表述>——形态压过旁路，不派影子对照）`。放函数内而非 gates 挂点层：所有前置校验内聚一处、单测直调无需拉起 gates、gates 挂点保持零条件逻辑。 2. **披露同步（`src/run/gates.js:1744-1771`）**：fire-and-forget Promise 链改 `await`——`dispatchShadowReview` 自身 catch-all 永不抛、skip 路径全本地快速返回、网络面有界（`SillyHubMcpClient` 缺省 timeoutMs=10000，probe 失败快速 skip），await 安全；ℹ️ 披露行保证在收口命令退出前打出。

## D-dispatch-002@v1 2026-11-30-review-dispatch-extract-grace——在 `src/review-dispatch.js` 的 status 分支引入「completed 提取宽限窗」：当平台侧 worker 已 `complet
状态：implemented
变更：2026-11-30-review-dispatch-extract-grace
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-review-dispatch-extract-grace/design.md
文件：src/review-dispatch.js, test/review-dispatch-extract-grace.test.mjs, test/review-dispatch-origin-session.test.mjs, test/review-dispatch.test.mjs
最近确认：b94397b1347187bb788d32c71f647a8938f51065
理由：在 `src/review-dispatch.js` 的 status 分支引入「completed 提取宽限窗」：当平台侧 worker 已 `completed` 但 `get_worker_result` 的 artifacts/answer 暂时为空时，不立即判 `completed-no-artifact` 并引导降级，而是在宽限窗（默认 180s，`SILLYSPEC_REVIEW_EXTRACT_GRACE_MS` 可调）内返回 `ok: true, state: 'completed-extracting'` 提示稍后重试；超窗才落回现有终态出口。同时在 dispatch record 首次观察到 completed 且提取失败时写入 `completedAt` 时间戳作为窗口基准。 inline 派发分支（`waitMs` 内轮询）同病：completed 但提取失败且未到 deadline 时改为继续轮询（`continue`），不立即返回失败。salvage 的空产出文案补一句「若 worker 刚转为 completed，请稍后重试——平台产出异步可见」。 依据：2026-11-30 实证（mission cbe5044f / worker 95a371d1，multi-agent-platform 2026-11-30-session-skills-mcp-visibility 的 plan 审查）：14:41 `--status` 判 completed-no-artifact 且 salvage 报「answer 与 artifacts 均空」；15:07 同一 worker 回收成功并拿到完整 summary JSON。平台侧读侧补采（`backend/app/modules/agent/mcp_tools.py:1565-1577 collect_run_artifacts_if_missing`）已存在，只能缩小窗口；CLI 侧宽限重试才是根治各类时序抖动的收敛点。

## D-dispatch-003@v1 2026-11-13-review-dispatch-origin-session——派发侧把「发起会话锚点」传给平台，让平台会话页（主仓 2026-11-12-review-dispatch-session-display 已交付的审查/执行任
状态：implemented
变更：2026-11-13-review-dispatch-origin-session
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-13-review-dispatch-origin-session/design.md
文件：src/dispatch/backends/sillyhub-mcp.js, src/review-dispatch.js, src/sillyhub-mcp/client.js, test/review-dispatch-origin-session.test.mjs
最近确认：faab0f2ebf51b898ed2193eb9de7970e6c7ea3e7
理由：派发侧把「发起会话锚点」传给平台，让平台会话页（主仓 2026-11-12-review-dispatch-session-display 已交付的审查/执行任务卡）能回查本会话发起的外派任务。三处改动：① src/sillyhub-mcp/client.js——createMission 增 originSessionId/originKind 可选参（成对透传为 snake_case 两键；单值不传——平台参数对约束缺一即 400），新增 convergeMission 封装（best-effort 纯置位，失败仅告警）；② src/review-dispatch.js——originAnchorFromEnv(kind) 读 env SILLYHUB_SESSION_ID（daemon 托管会话内注入），厚道 create 与薄道 inline 的 createMission 调用展开透传（kind 恒 review）；两链路回收成功（厚道 persistStageReview ok / 薄道 validateReviewJson ok 落盘）后 convergeMissionBestEffort 收口；③ src/dispatch/backends/sillyhub-mcp.js——execute 路径A指令模板的 create_mission 参数段在 env 非空时附 origin_session_id+origin_kind='execute' 指引行。 选 env 透传而非 local.yaml 配置：锚点是「本次会话」的运行时事实（每次会话不同），配置是仓级静态——env 由 daemon 注入（spawn-env.ts:244，agent-session-log.js:1130 同源先例），手工终端天然缺失即静默降级，零配置零回归。

## D-dispatch-004@v1 影子审查派发同样携带会话展示锚点（推翻 2026-11-13-review-dispatch-origin-session FR-06）
状态：implemented
变更：2026-12-20-shadow-review-origin-anchor
原编号：D-001@v1
锚点：src/review-dispatch.js dispatchShadowReview; src/run/gates.js runStageCompletionGates; 主仓 frontend/src/components/daemon/review-tool-anchor.ts DISPATCH_MISSION_RE; backend/app/modules/daemon/router/session_review.py _origin_session_filter
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242
理由：否。dispatchShadowReview create 复用 originAnchorFromEnv('review')：env SILLYHUB_SESSION_ID 非空即向 createMission 传 originSessionId/originKind='review'，objective 加「[影子审查] 」前缀；两处披露行（gates.js 影子行 / 薄道 inline 行）改成主仓 review-tool-anchor.ts 锚定正则可匹配的「已派发：mission <uuid>」形态。平台仓零改动（kind 复用 review）。用户 2026-12-20 裁决。
supersedes：2026-11-13-review-dispatch-origin-session FR-06
复潮条件：若影子审查对照期结束（local.yaml ceremony.shadow 关闭为默认）或平台新增 shadow-review kind 需要打标签区分，重审本决策的 objective 前缀方案。

## D-dispatch-005@v1 2026-12-20-shadow-review-origin-anchor——只改 `src/review-dispatch.js` 三处 + `src/run/gates.js` 一处 + 三个既有测试文件，平台仓零改动。
状态：implemented
变更：2026-12-20-shadow-review-origin-anchor
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-20-shadow-review-origin-anchor/design.md
文件：src/review-dispatch.js, src/run/gates.js, test/review-dispatch-origin-session.test.mjs, test/review-inline-dispatch.test.mjs, test/shadow-dispatch-form.test.mjs
最近确认：c7b9d8bd253440ce73dc03e6055c367595c78242
理由：只改 `src/review-dispatch.js` 三处 + `src/run/gates.js` 一处 + 三个既有测试文件，平台仓零改动。① `dispatchShadowReview` create 路径的 `createMission` 复用既有 `originAnchorFromEnv('review')`（env `SILLYHUB_SESSION_ID` 非空才传两键），使平台 `GET /sessions/{sid}/review-missions` 能按 `constraints.origin_session_id` 回查到影子 mission；② 影子 `objective` 加「[影子审查] 」前缀——会话页卡片名称取 objective、类型标签取 kind，前缀让影子卡与正式评审卡可区分而无需平台新增 kind 枚举；③ 两处披露行（gates.js 影子行 / review-dispatch.js 薄道 inline 行）改成主仓 `review-tool-anchor.ts` 锚定正则 `已派发[：:]\s*mission <uuid>` 可精确匹配的形态——卡片靠 tool result 文本里的 mission uuid 与列表 join 后内嵌到触发工具段下方，格式不对即完全不显示（尾部兜底区已被主仓 2026-11-30 变更移除）。 选这个方案而不是改主仓正则兼容括号形态：正则放宽会误配 `review-dispatch --status` 等输出里的裸 `mission <uuid>`（主仓注释明示防误配），且跨仓改动面更大。不新增平台 `shadow-review` kind 打标签：需两仓改动 + 前端 KIND_META，objective 前缀已足够区分，留后续按需。

## D-dispatch-006@v1 ⑤ 第 3 条断言兼容 thin L1/L2 两档任务书标题（偏离「断言零改动」承诺面，用户裁决）
状态：implemented
变更：2026-12-21-inline-e2e-fixture-task-token
原编号：D-001@v1
锚点：test/review-inline-dispatch.test.mjs ⑤ 第 157 行; src/flow-review.js:436 / :679 renderQuickReviewTaskbook
最近确认：5b18aae2acf12cc439cf576d03f0a8a8e605779c
理由：改断言（用户 2026-12-21 裁决）：/独立评审任务书/ → /轻量快评任务书（L1）|独立评审任务书/，兼容 L1/L2 两档标题；断言意图「任务书在场」不变，其余三条逐字不动。定性为「修过时断言」而非「改断言凑绿」：被测行为（停评审出任务书 + exit 1）未变，只是产品侧 12-04 有意改名。
复潮条件：thin 评审档位/任务书标题再改版时同步断言；或 ⑤ 改为不依赖具体标题、按 exit code + 派发纪律横幅判定的更鲁棒形态。

## D-dispatch-007@v1 2026-12-22-review-dispatch-retry-on-provider-error——`src/review-dispatch.js` 的 `runReviewDispatch` `mode==='status'` 分支在 `st === 'fa
状态：implemented
变更：2026-12-22-review-dispatch-retry-on-provider-error
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-22-review-dispatch-retry-on-provider-error/design.md
文件：src/review-dispatch.js, test/review-dispatch.test.mjs
最近确认：0b6f0fff5eb09bfa5c01571ba01cb90b95dfe6fb
理由：`src/review-dispatch.js` 的 `runReviewDispatch` `mode==='status'` 分支在 `st === 'failed' || st === 'killed'` 时目前直接 `clearDispatchRecord` 并返回降级指引。改为进该分支先判重试：`st === 'failed' && w.error_type === 'provider_error' && (rec.retryCount||0) < 1` 时自动重派一次——同 stage/change 用 `buildReviewerTaskBook` 重建任务书（同 create 参数口径）、`originAnchorFromEnv('review')` 重算展示锚、`client.createMission({ objective, orchestrationMode:'external', budgetUsd, ...origin })` + `client.dispatchWorker({ missionId, objective, readOnly:true, worktreePath: cwd, workerPrompt })`（**新 mission**，避免同 mission 多 run 污染成败统计）；成功则 `updateDispatchRecord` 写新 missionId/workerId + `retryCount: tried+1` + `retriedFrom` + state in-flight/lastState queued，返回 `{ ok:true, state:'retrying', statusLine, nextStep }` 让调用方继续 `--status`。重派抛错/缺 id 则回落原 failed 分支（clear + 既有降级指引）。`error_type` 来自平台 list_workers 返回项（另一变更 2026-12-22-external-worker-stats-and-error-type 新增）；缺失则按非 provider_error 不重派（对旧平台零回归）。重派成功后可再次失败：`retryCount>=1` 不进重试分支 → 既有降级。 不选「同一 mission 再 dispatchWorker」：会让该 mission 同时含 failed 旧 run 与新 run，`workers_all_terminal_with_stats` 会统计成「成功 1 个、失败 1 个」，污染通知文案与 mission 状态派生；新 mission 语义干净。不选「后端自动恢复 worker」：触面大（`_apply_session_terminal_status`/`maybe_auto_recover_failed_turn` 的 G0/G1 与 worker 收口耦合）。
