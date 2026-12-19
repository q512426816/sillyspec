# 决策知识 — skills-docs

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-worktree-018@v1 assess 契约增量字段 + apply --json 新错误码（三态 decision 不变）
状态：implemented
变更：2026-12-18-master-worktree-delivery-routing
原编号：D-003@v1
锚点：src/worktree-apply.js:assessApplyRisk
最近确认：81c1ea7c
理由：我的判断（用户 2026-12-19 接受）：`assessApplyRisk` 返回值新增只读字段 `deliveryTarget{ lane, targetBranch, repo, tip, round, roundState, readyForApply, alreadyIntegrated, defects[] }` 与 `scale{ files, additions, deletions, test{files,additions,deletions}, generated{…}, other{…}, unclassified{…}, sources[] }`；`decision` 三态 `SAFE|WARNING|BLOCKED` 不变（受管子包轮次未签发 → BLOCKED，reasons 明确「禁止 apply 与 cleanup，先完成 execute 由父包签发轮次」）。`apply --json` 失败回执新增 error 码 `managed_child_requires_target_branch` / `managed_relation_defect`，沿用既有 `ok:false + error + errors[]` 结构（r4 D-021 契约增量兼容）。
故障面：无（纯增量）。
退役判据：沿用 D-001@v1。
