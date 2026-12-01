# 决策知识 — sillyspec

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-sillyspec-001@v1
状态：implemented
变更：2026-09-11-agent-log-attribution-refactor
原编号：D-001@v1
锚点：sillyspec 仓 src/agent-session-log.js（detectZcode/detectAgentLogEntries/recordAgentLogInvocation）
最近确认：353eb11b0
理由：会话身份锚定——只给「本 run 所属 agent 会话及其子代理（zcode parent_id 链）」打 ctx；识别不出不打标（宁缺毋滥）
