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
