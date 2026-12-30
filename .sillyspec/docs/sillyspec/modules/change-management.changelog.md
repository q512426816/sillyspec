---
schema_version: 1
doc_type: module-changelog
module_id: change-management
author: qinyi
created_at: 2026-08-24T00:40:00+08:00
updated_at: 2026-08-24T00:40:00+08:00
---

# change-management 变更索引（changelog sidecar）

> 模块卡的变更索引历史条目迁出至此（卡正文保持精简，降低子代理读取税）；新条目追加到表尾，勿堆回卡正文。卡内既有「变更索引」表为迁出前历史，保留不动。

| 日期 | 变更名 | 摘要 |
|------|--------|------|
| 2026-08-23 | 2026-08-23-adopt-harness-practices | quicklog 根因块嵌套四子字段（D-004@v1 / task-07）：根因块内 - 现象：/- 根因：/- 护栏：/- 证据： 列表行为合法 postmortem 形态（顶层标签白名单 ^ 行首锚定，「- 」前缀不构成顶层标签、顶层四字段边界不动，旧条目回退不受影响）；buildPushPayloadFromRaw 字段块复位修复（进入 需求/根因/方案/结果 字段块关闭 inFiles/inLinked 续行模式，防嵌套子字段列表行被「文件 bullet」分支劫进 payload.files）；单行四字段切分声明只作用于单行压缩归一路径。新增回归测试 quicklog-postmortem-fields.test.mjs。 |
| 2026-09-10 | ql-20260910-001-7ae6（quick） | quick --done 软归属：matchSameModuleTestFiles（run/shared.js）stem 匹配窗口内未声明同模块测试文件 → review.softTestFiles → flipEntryInContent（quicklog.js）补入文件行 bullet 带「软归属·同模块测试，未声明」括注；complete-handlers 审计行拆 ⚖️（真未知）/🔍（软归属单列，可追溯剔除）。硬归属口径不变（声明即归属，softTestFiles 不进 attributedFiles）。新增 test/quicklog-soft-attribution.test.mjs。 |
- ql-20260912-001-ca16 | 平台推送移出 withFileLock 临界区（allocate/appendWithId/complete 三函数：锁内只留本地写+tasks 挂载，推送+sidecar 锁外 best-effort）——临界区不再可破 30s stale 偷锁阈值，根治双写者并发丢更新复潮面
- ql-20260912-002-57c4 | withFileLock 偷锁分支补超时/退避（rename 持续失败不再忙等自旋）+释放前校验 myId 持有者（不误删他人新锁）
- ql-20260914-003-4d6c | ql-ID 分配竞态根治（坑 ql-id-double-occupancy，实证 2026-09-13 007-1351 双占用）：allocateQuicklogEntry 分配查重（maxSeq 并入他者活跃会话 guard 预留——collectGuardReservedQuicklogIds 新导出，7 天僵尸不钉号 + 盘上容错扫描畸形头；全 ID 末检 200 次兜底；sessionsDir 参数经 resolveQuickSessionsDir 传入）；新导出 countQuicklogEntries（--done 占用校验：盘上同 ID ≥2 硬拦）；complete-handlers --done 他者 guard 占用同 ID 换新号完成 + 最终 ID 回写 guard.json + 条目丢失原硬拦改原 ID 补建自愈。详见 docs/sillyspec/quick-sync-block-filenotes-and-quicklog-mixed-commit.md；回归 test/quicklog-ql-id-race.test.mjs。
| 2026-10-13 | 2026-10-13-h2-repo-heading-parse | 动机：上一变更（2026-10-13-thin-empty-face-crosscheck）收尾探针实证：跨仓告警文案推 |
| 2026-10-13 | 2026-10-13-declared-paren-strip | 动机：平台仓消费方冒烟实证（multi-agent-platform 仓 docs/sillyspec/flow-dif |
| 2026-10-15 | 2026-10-15-title-label-skip | 标题/摘要提取对段头行免疫：标签行跳过取次行+复合词白名单+模块索引摘要同源+模板首行改概括句+存量… |
| 2026-10-16 | 2026-10-16-short-change-title | 变更标题提炼为 30 字内自然断点短句 |
| 2026-10-16 | 2026-10-16-title-range-gate | 变更标题强制 10 到 30 字命名 |
| 2026-11-28 | 2026-11-28-design-file-list-h1-heading | design 文件清单节兼容任意标题层级 |
| 2026-12-01 | 2026-12-02-land-two-pitfall-fixes | 落库两处坑修与漏交回归测试 |
| 2026-12-04 | 2026-12-04-pitfall-fixes-hook-lock | 收编两处已落盘坑修复（倒推 B 模式）：brainstorm 期 docs/ 树下数据产物被 wor… |
| 2026-12-30 | 2026-12-30-init-and-spec-experience-p1-3 | 立项与规格文档体验优化 |
