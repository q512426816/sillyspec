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
