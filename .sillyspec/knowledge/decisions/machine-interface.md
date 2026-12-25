# 决策知识 — machine-interface

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-machine-interface-001@v1 2026-11-30-dead-code-sweep——按「先核引用、再删」：`grep from '.*X.js'` 会漏动态 import——复核发现 classify-change（run/command.js
状态：implemented
变更：2026-11-30-dead-code-sweep
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-dead-code-sweep/design.md
文件：src/machine-interface.js, src/redlines.js, src/run/gates.js, test/dead-code-sweep.test.mjs, test/redlines.test.mjs
最近确认：84b455713fc775108d5c155ef51ba8f87176a427
理由：按「先核引用、再删」：`grep from '.*X.js'` 会漏动态 import——复核发现 classify-change（run/command.js 动态 import）与 quick-recommend（quick-audit 动态 import）并非死码，已回滚恢复；真死只有 redlines（零 src 引用，仅 verify 退役残留测试）。green-cache 模块被 code-face-key 测试引用，保留模块，仅移除其「零调用接线」：machine-interface 的 `greenCachedCheck` 函数与两文件的无用导入。清理后用 lint（并发化后已能全量秒级）作为死导出/语法门。 「命令注册表统一参数解析」与「`.runtime` 家族单源」属架构级重构，本切片不纳入；命令参数消毒/退出码已在 2026-11-30-cli-rejection-matrix 收口，`.runtime` 家族已在 2026-11-30-runtime-cleanup-blacklist 单源（runtime-paths + 黑名单）。

## D-cli-entry-113@v2 reason_code 码表治理（修订：族清单以 design 为准；复用含 verify_lint_failed / unknown_facet；applyBlockedReason 映射）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-008@v2
锚点：src/cli-result.js:REASON_CODES
最近确认：17dae4cb
理由：我的判断（采纳 Grill A 一致性层与 B P1-2）：族清单以 design 接口定义为准（approval_ 族含 baseline_drift，新增 interaction_ 族）；复用 DIAGNOSTIC 同名码时含 verify_lint_failed（不用自造 lint_failed）与 unknown_facet，DIAGNOSTIC_CODES 表本身不动；next.js applyBlockedReason 词表（archived / target_missing / ownership_missing 等）映射到 change_archived / change_not_found / ownership_invalid，原字段保留；parity 增第三条「每个 blocked|needs_user 码在命令骨架 Map 有条目」。
supersedes：D-008@v1
故障面：两表并存期映射遗漏——接线点发射表外码；parity 测试与 docs-check 兜底。

## D-machine-interface-002@v1 评估器无有效输入不得判 pass，必须支持真实平台导出结构
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-003@v1
锚点：C:\Users\qinyi\IdeaProjects\multi-agent-platform\backend\app\modules\daemon\session\service\export.py:433-515（_render_full_json 结构）；实测 .sillyspec/.runtime/temp/eval-p0/export 与 empty 目录复现 verdict=pass
最近确认：80fe94ec
理由：用户原话：必须支持真实平台导出结构，无有效输入不得判 pass。实现：解析 SillyHub 会话导出 full.json（export_version/logs[].channel=tool_call|stdout|user_input/runs[] token）为通用条目；零有效条目（空目录/无 .jsonl 无 full.json/全部不可解析）→ verdict=fail + blockReason no_valid_input，CLI exit 2（我的判断：用法错口径与既有缺 --input 同为 exit 2）。

## D-machine-interface-003@v2 评估器分类查 REASON_CODES 真实码表 + 项目自声明派生 + 同款判定 + 不确定进人工复核
状态：implemented
变更：2026-12-25-agent-efficiency-review-fix
原编号：D-004@v2
锚点：src/cli-result.js:46-88（REASON_CODES 真实码表）;src/cli-result.js:268-272（所有非 OK 统一「⛔ 阻断 [code]」渲染）;src/run/test-ledger.js:279-301
最近确认：80fe94ec
理由：我的判断（Grill A P1-1/B-002、Grill B B-002/开放(b) 修订，用户可否决）：① 阻断码分类 import REASON_CODES/reasonMeta 按真实码表 family/status 分族，不手抄子集——usage/参数族→badParams，gate/verify/test 族（含 test_failed、verify_lint_failed）→verificationFailures 披露；② isError=true 无标记且非 exit 2→unknown（人工复核）；平台导出 is_error 缺席∧命令属 sillyspec/派生验证族∧无标记→unknown，其余→ok；③ 同款判定：规范化全等→同款；同工具族且计划目标文件集 ⊇ 手工目标集→同款；同族参数不含→人工复核；④ 验证命令派生只认项目自声明源：local.yaml commands/checks ∪ package.json 生命周期脚本（test、test:*、lint*、check*）∪ SillySpec verify_plan 记录——不内置任何工具名；⑤ verdict：anomaly>0→fail，否则人工复核项>0→needs_human_review（既不 pass 也不 fail）；⑥ 导出 truncated/dropped_rows>0→人工复核；agent_event.usage 非零和≠runs 和→人工复核（全零不比对）。
supersedes：D-004@v1
