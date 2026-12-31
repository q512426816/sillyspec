---
author: sillyspec-fr-index
created_at: 2026-10-15T01:21:44.811Z
---

# FR 索引 — skills-docs

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/skills-docs.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-skills-docs-001 矩阵锚点正则对称化：design接口表# 锚点路径字符类同时排除中文左右括号与半角括号，锚点后紧跟中文左括号注记不再吞字空指（测试断言捕获路径=声明路径）
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：中文左括号注记；既有分隔形态不回归
场景正文：
- 场景：中文左括号注记 — Given design.md 接口段解析面含 `GET /api/system-status`，矩阵证据列写 `design接口表#GET /api/system-sta
- 场景：既有分隔形态不回归 — Given 注记使用右括号收尾、中文逗号/句号/分号或空格分隔的既有写法 When 校验 Then 行为与现状一致（仍正常终止/命中）。
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-01
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-01
  tests: test/pitfall-anchor-paren.test.mjs「中文左括号注记不再吞字空指／既有分隔形态不回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-002 空指报错附诊断：锚点未命中解析面时文案附 facts 实际解析到的端点集
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：空指诊断
场景正文：
- 场景：空指诊断 — Given 解析面含 2 个端点、锚点吞字不命中 When 校验 Then 报错文案含这两个端点字样。
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-02
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-02
  tests: test/pitfall-anchor-paren.test.mjs「空指报错附解析面端点集」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-003 verify 收口纯文档门一次性全列：探针一致性/draft 篡改/ceremony 双跑三门并入 docGateFailures 收集汇总，不再逐门 fail-fast 连撞
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：三门同时不满足
场景正文：
- 场景：三门同时不满足 — Given 三门各自触发条件同时不满足 When verify --done Then 三门问题同轮全部列出后统一回滚（一轮往返见全部文档面问题，且不先跑实测门）。
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-03
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-03
  tests: test/pitfall-gate-collect.test.mjs「三门同轮收集一次性全列」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-004 verify-probes --init 落 apiFace 键（与 --done backfill 同源同形），re-init 保留已回填固化键不再抹除
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：init 即含解析面；re-init 保回填
场景正文：
- 场景：init 即含解析面 — Given design.md 接口段已表格化 When verify-probes --init Then 落盘 facts 含 apiFace.endpoints。
- 场景：re-init 保回填 — Given facts 已含回填的 apiFace When 重跑 --init Then apiFace 键保留（值随本次结果刷新）。
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-04
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-04
  tests: test/pitfall-facts-apiface.test.mjs「init 落 apiFace 键／re-init 保留回填键」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-005 对账零内容 diff 忽略：纯行尾差异文件（--ignore-cr-at-eol 对照判定）剔出 undeclared 面，软警告留痕
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：gen 重写行尾
场景正文：
- 场景：gen 重写行尾 — Given tracked 文件仅行尾被改写（porcelain M 但不在 --ignore-cr-at-eol 变更集）When 收口对账 Then 该文件不进 und
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-05
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-05
  tests: test/pitfall-reconcile-eol.test.mjs「纯行尾差异文件剔出对账面并留痕」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-006 stage-review 目录归一：裸 runId 目录与双前缀目录读侧容错命中，refresh-hash 对错位文件可用；三份 SKILL.md 口径统一
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：错位目录命中；refresh-hash 可用
场景正文：
- 场景：错位目录命中 — 
- 场景：refresh-hash 可用 — Given 同上错位 When register-stage-review --refresh-hash Then 定位到既有 review.json 完成重算，不再报「无
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-06
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-06
  tests: test/pitfall-stage-review-dir.test.mjs「错位目录容错命中／refresh-hash 对错位文件可用」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-007 execute 批量完成自动补 per-task review 草稿（机械生成幂等），批量完成复核循环与 archive 完成度判定不再全量缺失
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：批量完成不再全缺
场景正文：
- 场景：批量完成不再全缺 — Given tasks 全勾、代码证据非零、4 个 task 均无 review.json When execute --done 批量完成 Then 草稿自动补齐、复核循
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-07
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-07
  tests: test/pitfall-batch-review-backfill.test.mjs「批量完成前自动补 per-task 草稿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-008 自动勾选加实现事实锚：代勾改为提交 subject 含 task-NN 且 diff 与该卡 allowed_paths 交叠（无卡面时仅 subject token）才勾，正文散文提及不勾
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：正文提及不勾；subject 亦不交叠不勾
场景正文：
- 场景：正文提及不勾 — 
- 场景：subject 亦不交叠不勾 — 
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-08
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-08
  tests: test/pitfall-autotick-anchor.test.mjs「正文提及不勾／subject+allowed_paths 交叠才勾」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-009 决策模板骨架含 否决理由/复潮条件 字段行（标注 rejected 必填），distill needsWait 报错附可复制补丁样例
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：模板含字段；报错附样例
场景正文：
- 场景：模板含字段 — Given 渲染 brainstorm 注入模板/读取四件套模板 Then 骨架含两字段行且带 rejected 必填标注。
- 场景：报错附样例 — Given rejected 条目缺两字段 When distill Then 报错文案含「否决理由：」「复潮条件：」可粘贴补丁样例行。
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-09
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-09
  tests: test/pitfall-rejected-fields.test.mjs「模板骨架含两字段行／distill 报错附补丁样例」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-010 探针矩阵归属测试文件列截断前 5+共 N 个折叠，单元格转义
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：82 文件截断
场景正文：
- 场景：82 文件截断 — Given 归属测试文件 82 个 When 渲染骨架 Then 单元格 ≤5 项 + 「共 82 个」计数，不再单格数千字符。
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-10
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-10
  tests: test/pitfall-probe7-noise.test.mjs「82 文件截断为 5+计数」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-011 commit 建议 type 加权：QUICKLOG 在场不再硬推 fix，subject 已列条目不进 body 重复
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：归档提交不再误判 fix
场景正文：
- 场景：归档提交不再误判 fix — Given 暂存面含归档产物（含已勾 tasks.md）+ 并行会话 QUICKLOG 新条目（其文件不在变更集）When sillyspec commit 建议 Then
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-11
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-11
  tests: test/pitfall-commit-suggest.test.mjs「QUICKLOG 不在变更集不计入／归档 task 面 feat／body 去重」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-012 平台 409 回显折叠为一行摘要
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：409 单行
场景正文：
- 场景：409 单行 — Given 平台返回 409 + conflict JSON（含 platform_progress 大对象）When sync Then 输出单行 `→ 409 conf
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-12
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-pitfall-batch-clearance:flow:测试绑定FR-12
  tests: test/pitfall-sync-409.test.mjs「409 冲突折叠单行摘要」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-pitfall-batch-clearance
  status: active

## FR-skills-docs-013 全量测试与 lint 绿
变更：2026-10-15-pitfall-batch-clearance
状态：active
摘要：收口实测
场景正文：
- 场景：收口实测 — Given 全部实现落地 When 跑 `npm test` 与 lint Then 全绿退出码 0。
全文：.sillyspec/changes/archive/2026-10-15-pitfall-batch-clearance/requirements.md#FR-13
最近确认：8340ef2f5ad081dc5f209a0295901da123ad60d7

## FR-auto-claude-008 .claude/skills/sillyspec-brainstorm/SKILL.md 含变更标题指引：一句中文概括、≤50 字、建议 ~20 字，并说明标题提取自 proposal/design 首行 H1
变更：2026-10-10-brainstorm-skill-title
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given brainstorm skill 存在于 `.claude/skills/sillyspec-brainstorm/SKILL.md` / When agent
全文：.sillyspec/changes/archive/2026-10-10-brainstorm-skill-title/requirements.md#FR-01
最近确认：730426594a32383ad7ab53f6d4f8e7e7c542f3ca

## FR-auto-claude-009 纯文档改动，不触 src/test
变更：2026-10-10-brainstorm-skill-title
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本变更提交面 / When `git show --name-only` 核对 / Then 仅含 skill 文档与变更目录路径，无 src/test 路径。
全文：.sillyspec/changes/archive/2026-10-10-brainstorm-skill-title/requirements.md#FR-02
最近确认：730426594a32383ad7ab53f6d4f8e7e7c542f3ca

## FR-auto-assets-001 CLAUDE.md、assets/command-cards/flow.md、run-quick.md 三处逐字可照抄分号形态清零，给出含「成功标准：」独立行与「- <可验证标准>」条目行的多行实例
变更：2026-10-05-input-teach-non-src
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-input-teach-non-src/requirements.md#FR-01
最近确认：c38dacd49ea5676df369b24cc1078a477cfa5f25

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-input-teach-non-src:flow:测试绑定FR-01
  tests: test/input-teach-copyable.test.mjs「①b 非 src 教学面分号形态零残留（逐字三处）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-input-teach-non-src
  status: active

## FR-auto-assets-002 AGENTS.md 与 SKILL.md 两处描述式教学升级为可照抄实例；AGENTS.md 与模板源倒推行引号内联模糊形态改为引用过门格式的表述
变更：2026-10-05-input-teach-non-src
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-input-teach-non-src/requirements.md#FR-02
最近确认：c38dacd49ea5676df369b24cc1078a477cfa5f25

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-input-teach-non-src:flow:测试绑定FR-02
  tests: test/input-teach-copyable.test.mjs「②b 非 src 教学面实例在场与模糊形态清零」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-input-teach-non-src
  status: active

## FR-auto-assets-003 零残留断言升级为 src 目录递归遍历，新增非 src 教学面零残留与实例在场断言
变更：2026-10-05-input-teach-non-src
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-input-teach-non-src/requirements.md#FR-03
最近确认：c38dacd49ea5676df369b24cc1078a477cfa5f25

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-input-teach-non-src:flow:测试绑定FR-03
  tests: test/input-teach-copyable.test.mjs「① 分号内联教学形态零残留（src 递归遍历升级）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-input-teach-non-src
  status: active

## FR-auto-assets-004 相关测试全部通过
变更：2026-10-05-input-teach-non-src
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-input-teach-non-src/requirements.md#FR-04
最近确认：c38dacd49ea5676df369b24cc1078a477cfa5f25

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-input-teach-non-src:flow:测试绑定FR-04
  tests: test/input-format-copy.test.mjs「② 教学点均带可照抄多行实例」 | test/input-teach-copyable.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-input-teach-non-src
  status: active

## FR-skills-docs-014 deriveChangeTitle 对「动机与背景：」独立段头行返回次行内容；「动机与背景：xxx」同行形态剥标签取 xxx；既有白名单剥离与成功标准截断行为不变
变更：2026-10-15-title-label-skip
状态：active
摘要：段头行跳过；既有行为回归
全文：.sillyspec/changes/archive/2026-10-15-title-label-skip/requirements.md#FR-01
最近确认：e182ccdba1e2b6a1ac4dbc45d3ead159e63a25f1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-title-label-skip:flow:测试绑定FR-01
  tests: test/change-title-flow.test.mjs「⑤ 段头行跳过与复合词剥离（动机与背景形态免疫）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-title-label-skip
  status: active

## FR-skills-docs-015 flow done 模块变更索引回写摘要与标题同源（复用 deriveChangeTitle 提取链），段头行不再入摘要
变更：2026-10-15-title-label-skip
状态：active
摘要：段头免疫回写
全文：.sillyspec/changes/archive/2026-10-15-title-label-skip/requirements.md#FR-02
最近确认：e182ccdba1e2b6a1ac4dbc45d3ead159e63a25f1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-title-label-skip:flow:测试绑定FR-02
  tests: test/motive-from-input.test.mjs「motiveFromInput：段头行免疫取次行/空提取回退变更名/与 deriveChangeTitle 同源」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-title-label-skip
  status: active

## FR-skills-docs-016 AGENTS.md/templates/SKILL/CLI 用法串的 --input 示例首行改为一句概括（消除段头诱导）
变更：2026-10-15-title-label-skip
状态：active
摘要：模板对齐
全文：.sillyspec/changes/archive/2026-10-15-title-label-skip/requirements.md#FR-03
最近确认：e182ccdba1e2b6a1ac4dbc45d3ead159e63a25f1

## FR-skills-docs-017 进度库 6 个「动机与背景：」title 与 stages.changelog.md 1 行摘要修复为真实概括
变更：2026-10-15-title-label-skip
状态：active
摘要：存量清偿
全文：.sillyspec/changes/archive/2026-10-15-title-label-skip/requirements.md#FR-04
最近确认：e182ccdba1e2b6a1ac4dbc45d3ead159e63a25f1

## FR-skills-docs-018 flow start 全新启动（非平台 writer 空目录）标题不在 10-30 字或变更名兜底时必须拒绝启动并给修复指引（--title 或首行 10-30 字概括）
变更：2026-10-16-title-range-gate
状态：active
摘要：首行过短被拒；合规则原样放行
场景正文：
- 场景：首行过短被拒 — Given --input 首行「任务」（2 字）；When flow start 全新启动；Then 必须 exit 2 且报错含当前值、字数、10-30 要求与 --title/首行两条修复路径；changes 表不得新增该变更行
- 场景：合规则原样放行 — Given --input 首行 10-30 字（如 18 字概括）；When flow start 全新启动；Then 必须正常启动，标题=提炼值，行为与改动前逐字一致（除标题行措辞更新外）
全文：.sillyspec/changes/archive/2026-10-16-title-range-gate/requirements.md#FR-01
最近确认：8889da0f7a38a5a133b103592fb6cb29f9acb99f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-title-range-gate:flow:测试绑定FR-01
  tests: test/title-range-gate.test.mjs「isTitleInRange 区间判定 + fresh 拒绝判定面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-title-range-gate
  status: active

## FR-skills-docs-019 显式 --title 在 fresh/resume 超出 10-30 必须拒绝；平台 writer 豁免硬门仅警告
变更：2026-10-16-title-range-gate
状态：active
摘要：--title 超长被拒；平台 writer 豁免
场景正文：
- 场景：--title 超长被拒 — Given --title 31 字；When flow start / resume；Then 必须 exit 2 且报错含字数与修复路径
- 场景：平台 writer 豁免 — Given 预建空变更目录（平台派发形态）且无 --input；When flow start；Then 必须照旧启动（exit 0），标题=变更名兜底且打 ⚠️ 警告行
全文：.sillyspec/changes/archive/2026-10-16-title-range-gate/requirements.md#FR-02
最近确认：8889da0f7a38a5a133b103592fb6cb29f9acb99f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-title-range-gate:flow:测试绑定FR-02
  tests: test/title-range-gate.test.mjs「显式 --title 校验与平台 writer 豁免判定」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-title-range-gate
  status: active

## FR-skills-docs-020 adopt 收编与 resume 补写不阻断但超界必须打强提示
变更：2026-10-16-title-range-gate
状态：active
摘要：adopt 超界强提示
场景正文：
- 场景：adopt 超界强提示 — Given 头脑风暴 proposal 语义标题 5 字；When flow start 收编；Then 必须正常收编（exit 0）且输出含 ⚠️ 与 --title 修复指引的提示行
全文：.sillyspec/changes/archive/2026-10-16-title-range-gate/requirements.md#FR-03
最近确认：8889da0f7a38a5a133b103592fb6cb29f9acb99f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-title-range-gate:flow:测试绑定FR-03
  tests: test/title-range-gate.test.mjs「adopt/resume 超界强提示判定面（不阻断）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-title-range-gate
  status: active

## FR-skills-docs-021 hardCut 软提示文案精度修正（评审 P3：判定是 6..30 内无可用截点）
变更：2026-10-16-title-range-gate
状态：active
摘要：文案与判定一致
场景正文：
- 场景：文案与判定一致 — Given hardCut=true（标点存在但全落在 6..30 区间外）；When flow start 落标题；Then 提示行措辞必须体现「6..30 字内无可用截点」口径
全文：.sillyspec/changes/archive/2026-10-16-title-range-gate/requirements.md#FR-04
最近确认：8889da0f7a38a5a133b103592fb6cb29f9acb99f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-title-range-gate:flow:测试绑定FR-04
  tests: test/title-range-gate.test.mjs「hardCut 软提示文案口径」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-title-range-gate
  status: active

## FR-skills-docs-022 过门格式指引（AGENTS.md/templates）同步 10-30 要求；受影响 e2e 夹具按新契约修输入（断言不动）
变更：2026-10-16-title-range-gate
状态：active
摘要：夹具契约同步
场景正文：
- 场景：夹具契约同步 — Given 硬门落地后全量测试；When 全量跑毕；Then 零失败（夹具首行 <10 字的用例已延长至合区间，断言未弱化）
全文：.sillyspec/changes/archive/2026-10-16-title-range-gate/requirements.md#FR-05
最近确认：8889da0f7a38a5a133b103592fb6cb29f9acb99f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-title-range-gate:flow:测试绑定FR-05
  tests: test/title-range-gate.test.mjs「夹具契约回归（标题族测试全绿）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-title-range-gate
  status: active

## FR-skills-docs-023 正典顺序句在 flow start 横幅（【你要做的】与三断点纪律）、adopt 收编横幅、flow done 未批准拦截、flow approve 输出面一致落位；全仓「动码前后顺手作答」「写码前后顺手填」「干活时作答」类许可后补的措辞清零
变更：2026-10-19-thin-order-canon
状态：active
摘要：主路径（横幅顺序句）；未批准收口拦截；恢复简报带批准状态
场景正文：
- 场景：主路径（横幅顺序句） — Given 全新轻量变更 flow start，When 读取横幅，Then「【你要做的】」首句含「先答 spec 面」且顺序为 spec → 批准 → 动码；grep s
- 场景：未批准收口拦截 — Given 未批准变更运行 flow done，When 拦截输出，Then 文案含「批准是动码前置」语义并给出补批通道，autopilot 出口标注须用户显式授权。
- 场景：恢复简报带批准状态 — Given 未批准变更重跑 flow start 恢复，When 读取恢复简报，Then 含批准状态行；未批准时「下一步」指向补批而非「继续干活」。
全文：.sillyspec/changes/archive/2026-10-19-thin-order-canon/requirements.md#FR-01
最近确认：d8ff8bc2b9fda1b3e8d062c8f329c260b772edf5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-thin-order-canon:flow:测试绑定FR-01
  tests: test/flow-order-canon.test.mjs「横幅/adopt/done/approve/恢复简报五面正典句一致与顺手措辞清零」
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: 95031f4ca3d205a666d89d55723cfc35a77424b3
  source_change: 2026-10-19-thin-order-canon
  status: active

## FR-skills-docs-024 assets/command-cards/flow.md 与 .claude/skills/sillyspec-flow/SKILL.md 的生命周期改为「flow start → 补 spec 面 → 批准 → 干活 → flow done」，含 approve 环节
变更：2026-10-19-thin-order-canon
状态：active
摘要：生命周期一致
场景正文：
- 场景：生命周期一致 — Given 本变更合入后的两文件，When 读取步骤/生命周期段，Then 均含「批准」环节且顺序为 spec → 批准 → 干活；描述行不再以「直接干活（改代码写测试）」
全文：.sillyspec/changes/archive/2026-10-19-thin-order-canon/requirements.md#FR-02
最近确认：d8ff8bc2b9fda1b3e8d062c8f329c260b772edf5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-thin-order-canon:flow:测试绑定FR-02
  tests: test/flow-order-canon.test.mjs「命令卡与 skill 生命周期含批准环节」
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: 95031f4ca3d205a666d89d55723cfc35a77424b3
  source_change: 2026-10-19-thin-order-canon
  status: active

## FR-skills-docs-025 flow status：未批准且非 autopilot 时相位停在「① spec（→ 待用户批准）」并给提示，--json 增 specApproved 字段
变更：2026-10-19-thin-order-canon
状态：active
摘要：未批准；已批准
场景正文：
- 场景：未批准 — Given 未批准且非 autopilot 的变更，When flow status，Then 相位文本含「待用户批准」提示，JSON specApproved=false
- 场景：已批准 — Given flow approve 已运行的变更，When flow status，Then 相位进入执行段且含「已批准」标注，JSON specApproved=tru
全文：.sillyspec/changes/archive/2026-10-19-thin-order-canon/requirements.md#FR-03
最近确认：d8ff8bc2b9fda1b3e8d062c8f329c260b772edf5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-thin-order-canon:flow:测试绑定FR-03
  tests: test/flow-order-canon.test.mjs「status 未批准相位停在 spec 与 specApproved 字段」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-thin-order-canon
  status: active

## FR-skills-docs-026 templates/agents-instruction.md 选道行与规则 3 补轻量道顺序句，本仓 AGENTS.md/CLAUDE.md 同步，package.json 版本号提升使消费仓重跑 init 可取新资产
变更：2026-10-19-thin-order-canon
状态：active
摘要：模板与仓内一致
场景正文：
- 场景：模板与仓内一致 — Given 本变更合入后，When 比对模板与 AGENTS.md/CLAUDE.md 轻量道行，Then 三者顺序表述同义且均含批准环节；package.json ver
全文：.sillyspec/changes/archive/2026-10-19-thin-order-canon/requirements.md#FR-04
最近确认：d8ff8bc2b9fda1b3e8d062c8f329c260b772edf5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-thin-order-canon:flow:测试绑定FR-04
  tests: test/flow-order-canon.test.mjs「模板与本仓 AGENTS/CLAUDE 同步及版本提升」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-thin-order-canon
  status: active

## FR-skills-docs-027 既有测试锚（flow-checkpoints/flow-redline-frontload/flow-clarity-probe/governance-autopilot/tdd-scope-guidance 等）同步更新，全量测试绿
变更：2026-10-19-thin-order-canon
状态：active
摘要：全量回归
场景正文：
- 场景：全量回归 — Given 本变更全部合入，When 跑全量测试，Then 零失败。
全文：.sillyspec/changes/archive/2026-10-19-thin-order-canon/requirements.md#FR-05
最近确认：d8ff8bc2b9fda1b3e8d062c8f329c260b772edf5

## FR-skills-docs-028 .claude/skills/sillyspec-flow/SKILL.md 出现「交互规范」节，含 AskUserQuestion 强制句与禁编号列表句，语义与 sillyspec-brainstorm 同版
变更：2026-10-21-flow-skill-askuser
状态：active
摘要：多选项决策走问询工具
全文：.sillyspec/changes/archive/2026-10-21-flow-skill-askuser/requirements.md#FR-01
最近确认：b9dfb18de4292ba64e383d6ab8b8d7fdaeb578f2

## FR-skills-docs-029 纯 markdown 指令文档变更，无代码行为——测试不适用：无逻辑可断言，验收靠文档审阅
变更：2026-10-21-flow-skill-askuser
状态：active
摘要：单文件追加零代码面
全文：.sillyspec/changes/archive/2026-10-21-flow-skill-askuser/requirements.md#FR-02
最近确认：b9dfb18de4292ba64e383d6ab8b8d7fdaeb578f2

## FR-skills-docs-030 sillyspec config validate 逐键校验命令
变更：2026-10-23-config-validate-skill
状态：active
摘要：坏类型错误；段内缺凭据；缺文件零配置
场景正文：
- 场景：坏类型错误 — Given local.yaml 含 commands.test_timeout_sec: "abc"（string 而非 number）；When validate；Th
- 场景：段内缺凭据 — Given mcp 段有 url 无 token；When validate；Then 错误 exit 1 点名缺键。
- 场景：缺文件零配置 — Given local.yaml 不存在；When validate；Then info 提示零配置可用 exit 0。
全文：.sillyspec/changes/archive/2026-10-23-config-validate-skill/requirements.md#FR-01
最近确认：0622e2e3bb5fdbd7971b514e837d709150b354ab

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-config-validate-skill:flow:测试绑定FR-01
  tests: test/config-validate.test.mjs「①校验函数 unit 八态」 | test/config-validate.test.mjs「②CLI e2e --json 双态与退出码」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-config-validate-skill
  status: active

## FR-skills-docs-031 sillyspec-config 引导技能（末步硬门=validate）
变更：2026-10-23-config-validate-skill
状态：active
摘要：技能硬门锚
场景正文：
- 场景：技能硬门锚 — Given 技能文件在场；Then 含「config validate」与「必须通过/exit 0 才算完成」硬门表述与决策表。
全文：.sillyspec/changes/archive/2026-10-23-config-validate-skill/requirements.md#FR-02
最近确认：0622e2e3bb5fdbd7971b514e837d709150b354ab

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-config-validate-skill:flow:测试绑定FR-02
  tests: test/config-validate.test.mjs「③技能文件存在性与硬门文案锚」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-config-validate-skill
  status: active

## FR-skills-docs-032 帮助面与数据源消费原则（执行期扩展：补登未注册键）
变更：2026-10-23-config-validate-skill
状态：active
摘要：help 列新命令；本仓 dogfood
场景正文：
- 场景：help 列新命令 — Given sillyspec config help；Then 输出含 validate 行。
- 场景：本仓 dogfood — Given 本仓真实 local.yaml（含 review_probes 列表/repos/fr_unmapped_baseline）；When validate；The
全文：.sillyspec/changes/archive/2026-10-23-config-validate-skill/requirements.md#FR-03
最近确认：0622e2e3bb5fdbd7971b514e837d709150b354ab

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-config-validate-skill:flow:测试绑定FR-03
  tests: test/config-validate.test.mjs「④config help 列 validate 行（源码锚）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-config-validate-skill
  status: active

## FR-skills-docs-033 测试矩阵
变更：2026-10-23-config-validate-skill
状态：active
摘要：矩阵
场景正文：
- 场景：矩阵 — Given 直调与 CLI 各形态；When 分别执行；Then 断言各自成立。
全文：.sillyspec/changes/archive/2026-10-23-config-validate-skill/requirements.md#FR-04
最近确认：0622e2e3bb5fdbd7971b514e837d709150b354ab

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-config-validate-skill:flow:测试绑定FR-04
  tests: test/config-validate.test.mjs「①-④」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-config-validate-skill
  status: active

## FR-skills-docs-034 sillyspec knowledge scope [--json]：扫描 knowledge/*.md 作用域标记并输出四档现状（always/repo 条目清单、module 域分布、关键词档说明）；无任何 scoped 条目时明示「当前仅关键词档在用」+marker 三形态语法与放置位置（top-level knowledge/*.md section heading 下）；--json 单对象 {always,repo,modules,guide}；纯读零写盘
变更：2026-10-23-knowledge-scope-discoverability
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-knowledge-scope-discoverability/requirements.md#FR-01
最近确认：e2af70a75bb952c1962feda5dd3957a903073eca

## FR-skills-docs-035 knowledge help/子命令清单列 scope；templates/agents-instruction.md 知识库行含作用域指引一句（含 knowledge scope 命令指针）；sillyspec-config 技能含标记语法+命令+「无标记=关键词」说明
变更：2026-10-23-knowledge-scope-discoverability
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-knowledge-scope-discoverability/requirements.md#FR-02
最近确认：e2af70a75bb952c1962feda5dd3957a903073eca

## FR-skills-docs-036 测试：CLI e2e（有空态文案/有条目清单/--json 形态）+ 模板与技能文案锚；既有 knowledge 套件零改动回归绿
变更：2026-10-23-knowledge-scope-discoverability
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-knowledge-scope-discoverability/requirements.md#FR-03
最近确认：e2af70a75bb952c1962feda5dd3957a903073eca

## FR-skills-docs-037 sillyspec push --dry-run 只输出计划，不改写 ref/index/工作区/远端
变更：2026-10-23-push-squash
状态：active
摘要：有未推送提交；没有未推送提交
全文：.sillyspec/changes/archive/2026-10-23-push-squash/requirements.md#FR-01
最近确认：f16711d3dedeb6741dc32a08881305b68eb4b60d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-push-squash:flow:测试绑定FR-01
  tests: test/push-cli.test.mjs「--dry-run 零写盘」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-push-squash
  status: active

## FR-skills-docs-038 默认 by-change 将连续同变更提交压成一笔，保留变更名与全部 task-NN 证据 token
变更：2026-10-23-push-squash
状态：active
摘要：连续同变更段；证据 token 保留
全文：.sillyspec/changes/archive/2026-10-23-push-squash/requirements.md#FR-02
最近确认：f16711d3dedeb6741dc32a08881305b68eb4b60d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-push-squash:flow:测试绑定FR-02
  tests: test/push-plan.test.mjs「by-change 连续段与 task token 保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-push-squash
  status: active

## FR-skills-docs-039 执行后 index/工作区逐字节不变，远端快进推送成功
变更：2026-10-23-push-squash
状态：active
摘要：暂存区与工作区有在途改动；快进推送
全文：.sillyspec/changes/archive/2026-10-23-push-squash/requirements.md#FR-03
最近确认：f16711d3dedeb6741dc32a08881305b68eb4b60d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-push-squash:flow:测试绑定FR-03
  tests: test/push-cli.test.mjs「压扁后 index/工作区不变且远端快进」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-push-squash
  status: active

## FR-skills-docs-040 base 非 HEAD 祖先、区间含已推送提交、活跃 worktree、merge commit、staged 改动等场景被拒绝并给出可执行指引
变更：2026-10-23-push-squash
状态：active
摘要：base 分叉；活跃 worktree；区间含已推送提交
全文：.sillyspec/changes/archive/2026-10-23-push-squash/requirements.md#FR-04
最近确认：f16711d3dedeb6741dc32a08881305b68eb4b60d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-push-squash:flow:测试绑定FR-04
  tests: test/push-cli.test.mjs「真实仓守卫拒绝」 | test/push-plan.test.mjs「守卫拒绝矩阵」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-push-squash
  status: active

## FR-skills-docs-041 压扁前自动建备份 ref，--undo 可在推送前恢复
变更：2026-10-23-push-squash
状态：active
摘要：压扁后撤销；已推送后撤销
全文：.sillyspec/changes/archive/2026-10-23-push-squash/requirements.md#FR-05
最近确认：f16711d3dedeb6741dc32a08881305b68eb4b60d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-push-squash:flow:测试绑定FR-05
  tests: test/push-cli.test.mjs「备份 ref 与 --undo」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-push-squash
  status: active

## FR-skills-docs-042 新增 sillyspec:push skill 与 push 命令卡，flow done 不再提示 reset --soft
变更：2026-10-23-push-squash
状态：active
摘要：init 分发；收口指引
全文：.sillyspec/changes/archive/2026-10-23-push-squash/requirements.md#FR-06
最近确认：f16711d3dedeb6741dc32a08881305b68eb4b60d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-push-squash:flow:测试绑定FR-06
  tests: test/flow-guidance.test.mjs「flow done 不再提示 reset --soft」 | test/push-skill.test.mjs「push skill 与命令卡一致性」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-push-squash
  status: active

## FR-skills-docs-043 knowledge propose --title X --body-file <路径> 从指定文件读全文作正文写入 proposed/ 条目，落盘内容与源文件一致
变更：2026-11-06-knowledge-propose-body-file
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-06-knowledge-propose-body-file/requirements.md#FR-01
最近确认：f1acc9d4f35f45560109db808cbebb5ae5a603e8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-06-knowledge-propose-body-file:flow:测试绑定FR-01
  tests: test/knowledge-propose-body-file.test.mjs「T1: --body-file 主路径落盘与源文件一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-06-knowledge-propose-body-file
  status: active

## FR-skills-docs-044 --body 与 --body-file 同给时显式报错（互斥冲突），不静默择一
变更：2026-11-06-knowledge-propose-body-file
状态：active
摘要：互斥冲突
全文：.sillyspec/changes/archive/2026-11-06-knowledge-propose-body-file/requirements.md#FR-02
最近确认：f1acc9d4f35f45560109db808cbebb5ae5a603e8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-06-knowledge-propose-body-file:flow:测试绑定FR-02
  tests: test/knowledge-propose-body-file.test.mjs「T2: --body 与 --body-file 互斥报错且零落盘」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-06-knowledge-propose-body-file
  status: active

## FR-skills-docs-045 --body-file 指向不存在或不可读文件时输出结构化错误（body_file_missing/body_file_read_failed），不落半成品文件
变更：2026-11-06-knowledge-propose-body-file
状态：active
摘要：文件缺失；文件不可读
全文：.sillyspec/changes/archive/2026-11-06-knowledge-propose-body-file/requirements.md#FR-03
最近确认：f1acc9d4f35f45560109db808cbebb5ae5a603e8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-06-knowledge-propose-body-file:flow:测试绑定FR-03
  tests: test/knowledge-propose-body-file.test.mjs「T3: 缺失/不可读结构化错误码且零落盘」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-06-knowledge-propose-body-file
  status: active

## FR-skills-docs-046 既有 --body 命令行传参路径行为零变化（既有测试全绿）
变更：2026-11-06-knowledge-propose-body-file
状态：active
摘要：既有形态对照
全文：.sillyspec/changes/archive/2026-11-06-knowledge-propose-body-file/requirements.md#FR-04
最近确认：f1acc9d4f35f45560109db808cbebb5ae5a603e8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-06-knowledge-propose-body-file:flow:测试绑定FR-04
  tests: test/knowledge-propose-body-file.test.mjs「T4: 既有 --body 形态零回归对照」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-06-knowledge-propose-body-file
  status: active

## FR-skills-docs-047 帮助文案（cmdKnowledge --help）与 src/index.js 顶部 usage 同步列出 --body-file
变更：2026-11-06-knowledge-propose-body-file
状态：active
摘要：文案同步
全文：.sillyspec/changes/archive/2026-11-06-knowledge-propose-body-file/requirements.md#FR-05
最近确认：f1acc9d4f35f45560109db808cbebb5ae5a603e8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-06-knowledge-propose-body-file:flow:测试绑定FR-05
  tests: test/knowledge-propose-body-file.test.mjs「T5: help 与 usage 文案同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-06-knowledge-propose-body-file
  status: active

## FR-skills-docs-048 knowledge accept --id proposed/<slug> --file <目标> 完成：目标知识文件追加 ## 条目 + INDEX.md 对应分类段补路由行 + 源 proposed 文件删除，输出 JSON 含 anchor/keywords
变更：2026-11-07-knowledge-accept-channel
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-07-knowledge-accept-channel/requirements.md#FR-01
最近确认：26e955214b2179a03f78992127ef72a125a97d31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-accept-channel:flow:测试绑定FR-01
  tests: test/knowledge-accept-channel.test.mjs「T1: 主路径迁移+INDEX 注册+删源」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-accept-channel
  status: active

## FR-skills-docs-049 category frontmatter 为有效目标（known-issues/patterns/conventions）时可省 --file 自动路由；category 无效或缺失时必须显式 --file，否则结构化报错不落盘
变更：2026-11-07-knowledge-accept-channel
状态：active
摘要：category 自动路由；category 无效且未传 --file
全文：.sillyspec/changes/archive/2026-11-07-knowledge-accept-channel/requirements.md#FR-02
最近确认：26e955214b2179a03f78992127ef72a125a97d31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-accept-channel:flow:测试绑定FR-02
  tests: test/knowledge-accept-channel.test.mjs「T2: category 自动路由与 target_file_required」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-accept-channel
  status: active

## FR-skills-docs-050 同标题条目已存在于目标文件时幂等（跳过追加只做源文件清理收尾，skippedReason=duplicate-title）
变更：2026-11-07-knowledge-accept-channel
状态：active
摘要：重复合并
全文：.sillyspec/changes/archive/2026-11-07-knowledge-accept-channel/requirements.md#FR-03
最近确认：26e955214b2179a03f78992127ef72a125a97d31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-accept-channel:flow:测试绑定FR-03
  tests: test/knowledge-accept-channel.test.mjs「T3: duplicate-title 幂等」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-accept-channel
  status: active

## FR-skills-docs-051 --dry-run 只渲染计划零写盘
变更：2026-11-07-knowledge-accept-channel
状态：active
摘要：dry-run
全文：.sillyspec/changes/archive/2026-11-07-knowledge-accept-channel/requirements.md#FR-04
最近确认：26e955214b2179a03f78992127ef72a125a97d31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-accept-channel:flow:测试绑定FR-04
  tests: test/knowledge-accept-channel.test.mjs「T4: dry-run 零写盘」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-accept-channel
  status: active

## FR-skills-docs-052 knowledge inbox 列出 proposed/ 待审清单（slug+标题+积压天数）；digest 含 proposed 积压信号（>0 可见）
变更：2026-11-07-knowledge-accept-channel
状态：active
摘要：inbox 待审清单
全文：.sillyspec/changes/archive/2026-11-07-knowledge-accept-channel/requirements.md#FR-05
最近确认：26e955214b2179a03f78992127ef72a125a97d31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-accept-channel:flow:测试绑定FR-05
  tests: test/knowledge-accept-channel.test.mjs「T5: inbox 待审清单 + digest 信号」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-accept-channel
  status: active

## FR-skills-docs-053 SKILL.md proposed 规则更新为指向 accept 命令（用户确认后 agent 可代跑）
变更：2026-11-07-knowledge-accept-channel
状态：active
摘要：规则落地
全文：.sillyspec/changes/archive/2026-11-07-knowledge-accept-channel/requirements.md#FR-06
最近确认：26e955214b2179a03f78992127ef72a125a97d31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-accept-channel:flow:测试绑定FR-06
  tests: test/knowledge-accept-channel.test.mjs「T6: SKILL.md 文案同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-accept-channel
  status: active

## FR-skills-docs-054 既有 classify/inbox/digest 测试面全绿 + 新增用例覆盖上述分支
变更：2026-11-07-knowledge-accept-channel
状态：active
摘要：回归与边界
全文：.sillyspec/changes/archive/2026-11-07-knowledge-accept-channel/requirements.md#FR-07
最近确认：26e955214b2179a03f78992127ef72a125a97d31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-accept-channel:flow:测试绑定FR-07
  tests: test/knowledge-accept-channel.test.mjs「T7: 病态 proposed 文件报错不落盘」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-accept-channel
  status: active

## FR-skills-docs-055 knowledge refresh 子命令改为废弃提示（输出说明切块已退役与 scan 本体位置），不再写任何文件
变更：2026-11-07-knowledge-generated-retire
状态：active
摘要：废弃提示
全文：.sillyspec/changes/archive/2026-11-07-knowledge-generated-retire/requirements.md#FR-01
最近确认：a319d6d38ad27e63073b8777c0c771ca9eda69fa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-generated-retire:flow:测试绑定FR-01
  tests: test/knowledge-generated-retire.test.mjs「T1: refresh 废弃提示零写盘」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-generated-retire
  status: active

## FR-skills-docs-056 本仓 knowledge/generated/ 存量目录删除（34 文件）
变更：2026-11-07-knowledge-generated-retire
状态：active
摘要：存量清理
全文：.sillyspec/changes/archive/2026-11-07-knowledge-generated-retire/requirements.md#FR-02
最近确认：a319d6d38ad27e63073b8777c0c771ca9eda69fa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-generated-retire:flow:测试绑定FR-02
  tests: test/knowledge-generated-retire.test.mjs「T2: validate/search 零回归（无 generated 前提）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-generated-retire
  status: active

## FR-skills-docs-057 既有 knowledge 测试面全绿 + 新增用例锁 refresh 废弃行为（零写盘）+ help/SKILL 文案同步
变更：2026-11-07-knowledge-generated-retire
状态：active
摘要：文案一致
全文：.sillyspec/changes/archive/2026-11-07-knowledge-generated-retire/requirements.md#FR-03
最近确认：a319d6d38ad27e63073b8777c0c771ca9eda69fa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-generated-retire:flow:测试绑定FR-03
  tests: test/knowledge-generated-retire.test.mjs「T3: help 与 SKILL 废弃文案同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-generated-retire
  status: active

## FR-skills-docs-058 accept 与 classify 的目标文件白名单扩展：known-issues/patterns/conventions/sillyspec-gotchas/testing-gotchas 五目标（INDEX 段自动追加兼容）
变更：2026-11-07-knowledge-k-shape-minimal
状态：active
摘要：gotcha 归位
全文：.sillyspec/changes/archive/2026-11-07-knowledge-k-shape-minimal/requirements.md#FR-01
最近确认：67ac73e82c0edf8c458673836c358f07472426a1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-k-shape-minimal:flow:测试绑定FR-01
  tests: test/knowledge-k-shape-minimal.test.mjs「T1: 五目标路由（含 gotchas 双目标）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-k-shape-minimal
  status: active

## FR-skills-docs-059 accept 输出新增结构完整度 advisory 键（检测正文含 问题 与 解法或规则 段标题，缺失列 structuralWarnings 不阻断合并）
变更：2026-11-07-knowledge-k-shape-minimal
状态：active
摘要：advisory 两分支
全文：.sillyspec/changes/archive/2026-11-07-knowledge-k-shape-minimal/requirements.md#FR-02
最近确认：67ac73e82c0edf8c458673836c358f07472426a1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-k-shape-minimal:flow:测试绑定FR-02
  tests: test/knowledge-k-shape-minimal.test.mjs「T2: advisory 两分支」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-k-shape-minimal
  status: active

## FR-skills-docs-060 SKILL.md 补 K 形态四段模板指引（问题/解法规则/证据/适用边界——供 propose 撰写参照）
变更：2026-11-07-knowledge-k-shape-minimal
状态：active
摘要：指引可见
全文：.sillyspec/changes/archive/2026-11-07-knowledge-k-shape-minimal/requirements.md#FR-03
最近确认：67ac73e82c0edf8c458673836c358f07472426a1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-k-shape-minimal:flow:测试绑定FR-03
  tests: test/knowledge-k-shape-minimal.test.mjs「T3: SKILL 四段指引」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-k-shape-minimal
  status: active

## FR-skills-docs-061 既有 accept/classify/inbox/digest 测试面全绿 + 新增用例覆盖五目标路由与 advisory 两分支
变更：2026-11-07-knowledge-k-shape-minimal
状态：active
摘要：回归
全文：.sillyspec/changes/archive/2026-11-07-knowledge-k-shape-minimal/requirements.md#FR-04
最近确认：67ac73e82c0edf8c458673836c358f07472426a1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-knowledge-k-shape-minimal:flow:测试绑定FR-04
  tests: test/knowledge-k-shape-minimal.test.mjs「T4: 既有面回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-knowledge-k-shape-minimal
  status: active

## FR-skills-docs-062 explore prompt 触发面含「状态机/流程/时序类歧义文字问答装不下」形态
变更：2026-11-07-explore-logic-prototype
状态：active
摘要：状态机歧义触发提议
全文：.sillyspec/changes/archive/2026-11-07-explore-logic-prototype/requirements.md#FR-01
最近确认：7098403292e3eb3b9f6fd925a3209d8f7ac451c3

## FR-skills-docs-063 逻辑形含三要素（纯逻辑模块/状态面板每步重渲染/领域语言标注）+ 非 JS 项目复刻失真声明 + 不进变更目录（UI 契约件专属）
变更：2026-11-07-explore-logic-prototype
状态：active
摘要：非 JS 项目生成逻辑原型
全文：.sillyspec/changes/archive/2026-11-07-explore-logic-prototype/requirements.md#FR-02
最近确认：7098403292e3eb3b9f6fd925a3209d8f7ac451c3

## FR-skills-docs-064 对比判据含结构性分歧要求（布局/信息层级/流转结构）与真实数据密度要求
变更：2026-11-07-explore-logic-prototype
状态：active
摘要：多方案对比粗选
全文：.sillyspec/changes/archive/2026-11-07-explore-logic-prototype/requirements.md#FR-03
最近确认：7098403292e3eb3b9f6fd925a3209d8f7ac451c3

## FR-skills-docs-065 粗选件定位不变：手绘合法、不进变更目录、仅用户明确要求触发
变更：2026-11-07-explore-logic-prototype
状态：active
摘要：定位回归
全文：.sillyspec/changes/archive/2026-11-07-explore-logic-prototype/requirements.md#FR-04
最近确认：7098403292e3eb3b9f6fd925a3209d8f7ac451c3

## FR-skills-docs-066 brainstorm.js 零改动；docs/prompt 提取与 explore.md 同步一致
变更：2026-11-07-explore-logic-prototype
状态：active
摘要：提取一致性
全文：.sillyspec/changes/archive/2026-11-07-explore-logic-prototype/requirements.md#FR-05
最近确认：7098403292e3eb3b9f6fd925a3209d8f7ac451c3

## FR-skills-docs-067 .claude/skills/sillyspec-explore/SKILL.md 同步（含 description 触发词）
变更：2026-11-07-explore-logic-prototype
状态：active
摘要：skill 触发词命中
全文：.sillyspec/changes/archive/2026-11-07-explore-logic-prototype/requirements.md#FR-06
最近确认：7098403292e3eb3b9f6fd925a3209d8f7ac451c3

## FR-skills-docs-068 explore 相关既有测试面跑绿（change-exists-validation / cli-top-level-aliases / default-no-dir-and-affinity）
变更：2026-11-07-explore-logic-prototype
状态：active
摘要：行为回归
全文：.sillyspec/changes/archive/2026-11-07-explore-logic-prototype/requirements.md#FR-07
最近确认：7098403292e3eb3b9f6fd925a3209d8f7ac451c3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-explore-logic-prototype:flow:测试绑定FR-07
  tests: test/change-exists-validation.test.mjs「explore 阶段豁免变更存在校验」 | test/cli-top-level-aliases.test.mjs「explore 顶层别名转发」 | test/default-no-dir-and-affinity.test.mjs「default 键不物化 + explore 亲和与完成重置」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-explore-logic-prototype
  status: active

## FR-skills-docs-069 flow start 输出的断点①（批准）提示明确要求用 AskUserQuestion 呈现摘要与选项，而非纯文字等回复
变更：2026-11-08-flow-askuser-confirm
状态：active
摘要：主路径；恢复简报
场景正文：
- 场景：主路径 — Given 用户完成 flow start 立项，When 读取 flow start 输出中的断点①提示，Then 文案含「AskUserQuestion」且给出选项示例
- 场景：恢复简报 — Given 变更未批准且重入 flow start，When 读取恢复简报的「下一步」，Then 补批指引同样指向 AskUserQuestion 征询用户。
全文：.sillyspec/changes/archive/2026-11-08-flow-askuser-confirm/requirements.md#FR-01
最近确认：a556e11727995f1b448dbe20ffeb2a6b4cb7bbea

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-flow-askuser-confirm:flow:测试绑定FR-01
  tests: test/flow-order-canon.test.mjs「① flow start 横幅：【你要做的】正典顺序句 + 断点纪律顺序语义」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-flow-askuser-confirm
  status: active

## FR-skills-docs-070 三断点纪律（①批准 / ②执行 / ③归档）均写明用 AskUserQuestion 征询用户
变更：2026-11-08-flow-askuser-confirm
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 用户运行 flow start，When 读取三断点纪律段，Then ① ② ③ 三条均出现 AskUserQuestion 字样。
全文：.sillyspec/changes/archive/2026-11-08-flow-askuser-confirm/requirements.md#FR-02
最近确认：a556e11727995f1b448dbe20ffeb2a6b4cb7bbea

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-flow-askuser-confirm:flow:测试绑定FR-02
  tests: test/flow-checkpoints.test.mjs「① 简报含三断点纪律」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-flow-askuser-confirm
  status: active

## FR-skills-docs-071 sillyspec-flow SKILL.md 断点①段落写明 AskUserQuestion 用法（批准/需要调整/否决选项）
变更：2026-11-08-flow-askuser-confirm
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given Agent 加载 sillyspec-flow skill，When 阅读断点①段落，Then 能看到 AskUserQuestion 与三个选项的明确用法。
全文：.sillyspec/changes/archive/2026-11-08-flow-askuser-confirm/requirements.md#FR-03
最近确认：a556e11727995f1b448dbe20ffeb2a6b4cb7bbea

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-flow-askuser-confirm:flow:测试绑定FR-03
  tests: test/flow-order-canon.test.mjs「⑤ 命令卡与 SKILL.md：生命周期含补 spec 面 → 批准 → 干活」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-flow-askuser-confirm
  status: active

## FR-skills-docs-072 test/flow-order-canon.test.mjs 与 test/flow-checkpoints.test.mjs 全绿
变更：2026-11-08-flow-askuser-confirm
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given 文案与 skill 改动落盘，When 运行两测试文件，Then 全部用例通过。
全文：.sillyspec/changes/archive/2026-11-08-flow-askuser-confirm/requirements.md#FR-04
最近确认：a556e11727995f1b448dbe20ffeb2a6b4cb7bbea

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-flow-askuser-confirm:flow:测试绑定FR-04
  tests: test/flow-checkpoints.test.mjs「①」 | test/flow-order-canon.test.mjs「①⑤」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-flow-askuser-confirm
  status: active

## FR-skills-docs-073 knowledge SKILL 恢复 2b1fd2fb^ 版本,3 测试 5 断言绿
变更：2026-11-09-legacy-red-fixes
状态：active
摘要：误回退恢复
场景正文：
- 场景：误回退恢复 — Given SKILL.md 处于 2b1fd2fb^ 版本，When 跑三个 knowledge 测试，Then SKILL 文案断言全过。
全文：.sillyspec/changes/archive/2026-11-09-legacy-red-fixes/requirements.md#FR-01
最近确认：2fb976f8fef83434e51e49b6bb206579f8672b5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-legacy-red-fixes:flow:测试绑定FR-01
  tests: test/knowledge-accept-channel.test.mjs「T6 SKILL 文案」 | test/knowledge-generated-retire.test.mjs | test/knowledge-k-shape-minimal.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-legacy-red-fixes
  status: active

## FR-skills-docs-074 test/.sillyspec 残渣清除+产生源头修复,home-guard 与 relayout 绿
变更：2026-11-09-legacy-red-fixes
状态：active
摘要：残渣不再复发
场景正文：
- 场景：残渣不再复发 — Given 全量套件顺序跑，When 跑完后检查 test/ 目录，Then 无 `.sillyspec` 残渣产生，且 spec-dir-home-guard 与 run
全文：.sillyspec/changes/archive/2026-11-09-legacy-red-fixes/requirements.md#FR-02
最近确认：2fb976f8fef83434e51e49b6bb206579f8672b5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-legacy-red-fixes:flow:测试绑定FR-02
  tests: test/runtime-relayout.test.mjs | test/spec-dir-home-guard.test.mjs「Test 5 非 home 祖先链正常向上命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-legacy-red-fixes
  status: active

## FR-skills-docs-075 platform-interface-map.md 行号锚对齐当前源码,doc-ref-check 绿
变更：2026-11-09-legacy-red-fixes
状态：active
摘要：行号锚全对齐
场景正文：
- 场景：行号锚全对齐 — Given 文档行号更新后，When 跑 doc-ref-check，Then 零断言失败。
全文：.sillyspec/changes/archive/2026-11-09-legacy-red-fixes/requirements.md#FR-03
最近确认：2fb976f8fef83434e51e49b6bb206579f8672b5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-legacy-red-fixes:flow:测试绑定FR-03
  tests: test/doc-ref-check.test.mjs「文档引用行号校验」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-legacy-red-fixes
  status: active

## FR-skills-docs-076 prompt-golden 金档按现行提示词再生
变更：2026-11-09-legacy-red-fixes
状态：active
摘要：金档对齐现行提示词
场景正文：
- 场景：金档对齐现行提示词 — Given 再生成执行后，When 跑 prompt-golden，Then 哈希比对通过。
全文：.sillyspec/changes/archive/2026-11-09-legacy-red-fixes/requirements.md#FR-04
最近确认：2fb976f8fef83434e51e49b6bb206579f8672b5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-legacy-red-fixes:flow:测试绑定FR-04
  tests: test/prompt-golden.test.mjs「stage 提示词金档哈希比对」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-legacy-red-fixes
  status: active

## FR-skills-docs-077 thin-user-decision-record 断言对齐现行断点②文案
变更：2026-11-09-legacy-red-fixes
状态：active
摘要：文案锚对齐
场景正文：
- 场景：文案锚对齐 — Given 断言更新后，When 跑 thin-user-decision-record，Then 三断言全过。
全文：.sillyspec/changes/archive/2026-11-09-legacy-red-fixes/requirements.md#FR-05
最近确认：2fb976f8fef83434e51e49b6bb206579f8672b5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-legacy-red-fixes:flow:测试绑定FR-05
  tests: test/thin-user-decision-record.test.mjs「② 断点②对账半句」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-legacy-red-fixes
  status: active

## FR-skills-docs-078 sillyspec 全量测试绿
变更：2026-11-09-legacy-red-fixes
状态：active
摘要：全量回归门
场景正文：
- 场景：全量回归门 — Given 全部修复合入后，When 跑全量套件，Then 退出码 0。
全文：.sillyspec/changes/archive/2026-11-09-legacy-red-fixes/requirements.md#FR-06
最近确认：2fb976f8fef83434e51e49b6bb206579f8672b5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-legacy-red-fixes:flow:测试绑定FR-06
  tests: test/run-tests.mjs「全量 0 失败」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-legacy-red-fixes
  status: active

## FR-skills-docs-079 新增 .claude/skills/sillyspec-diagnose/SKILL.md：五阶段 gated 诊断环（复现回路先行/最小化/可证伪假设排序/tagged 插桩/修复+回归锚定），frontmatter 含触发场景描述
变更：2026-11-22-diagnose-skill
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-diagnose-skill/requirements.md#FR-01
最近确认：20a95b611a3f05b5f9dd965992be7f82de0d57dc

## FR-skills-docs-080 skill 内含 SillySpec 流程衔接指引：bug 类轻量变更把复现命令写进成功标准、收口实测优先跑它、根因一句话 distill 进 knowledge
变更：2026-11-22-diagnose-skill
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-diagnose-skill/requirements.md#FR-02
最近确认：20a95b611a3f05b5f9dd965992be7f82de0d57dc

## FR-skills-docs-081 纯 skill 层新增，不修改 src/ 与任何状态机代码
变更：2026-11-22-diagnose-skill
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-diagnose-skill/requirements.md#FR-03
最近确认：20a95b611a3f05b5f9dd965992be7f82de0d57dc

## FR-skills-docs-082 插桩前缀等纪律引用 execute 既有铁律口径，不双写正文
变更：2026-11-22-diagnose-skill
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-diagnose-skill/requirements.md#FR-04
最近确认：20a95b611a3f05b5f9dd965992be7f82de0d57dc

## FR-skills-docs-083 init skill（.claude/skills/sillyspec-init/SKILL.md）问询改三段式：先探测（能自查的不问——工作区模式/已有配置/用户输入中已给的答案）→ 意图问开放+决策问带推荐与依据（与 brainstorm 分型同源）→ 已定项跳过并回放确认
变更：2026-11-22-init-config-three-phase
状态：active
摘要：主路径；决策问带依据
场景正文：
- 场景：主路径 — Given 用户输入已含技术栈偏好 / When Step 3 提问 / Then 技术偏好问跳过，回放清单标「[已定] 用户输入」，后续步骤直接采用。
- 场景：决策问带依据 — Given 触发技术选型（Step 4）/ When 推荐 / Then 推荐附「依据：」（版本事实/生态状态/仓内探测结果），无依据时降级开放问并声明。
全文：.sillyspec/changes/archive/2026-11-22-init-config-three-phase/requirements.md#FR-01
最近确认：7cadccfd7c7cad7b486168061a81cc94cc93b4d9

## FR-skills-docs-084 config skill（.claude/skills/sillyspec-config/SKILL.md）同款三段式：先探测 local.yaml 既有键与仓现状，已配置项跳过问，决策问带推荐与依据
变更：2026-11-22-init-config-three-phase
状态：active
摘要：已配置跳过；决策问带依据
场景正文：
- 场景：已配置跳过 — Given local.yaml 已有 commands.test / When config 引导 / Then 不重问该键；用户未提及变更则整段跳过。
- 场景：决策问带依据 — Given 决策表触发 lint 键且仓内探测到 lint 脚本 / When 询问 / Then 推荐「取 package.json 的 lint 脚本」并附依据（探测事
全文：.sillyspec/changes/archive/2026-11-22-init-config-three-phase/requirements.md#FR-02
最近确认：7cadccfd7c7cad7b486168061a81cc94cc93b4d9

## FR-skills-docs-085 既有「一次只问一个」与 AskUserQuestion 交互规范保留不变
变更：2026-11-22-init-config-three-phase
状态：active
摘要：规范保留
场景正文：
- 场景：规范保留 — Given 改后两份 SKILL.md / When 审读 / Then「一次只问一个」「AskUserQuestion」「绝对规则」段全部在场。
全文：.sillyspec/changes/archive/2026-11-22-init-config-three-phase/requirements.md#FR-03
最近确认：7cadccfd7c7cad7b486168061a81cc94cc93b4d9

## FR-skills-docs-086 纯 skill 文本改动（不触 src/test），文本规范审读验收
变更：2026-11-22-init-config-three-phase
状态：active
摘要：审读验收
场景正文：
- 场景：审读验收 — Given 两份 SKILL.md 改后文本 / When 逐条对照 FR-01/02/03 审读 / Then 探测三查/分型问询/已定跳过/规范保留全部在场。
全文：.sillyspec/changes/archive/2026-11-22-init-config-three-phase/requirements.md#FR-04
最近确认：7cadccfd7c7cad7b486168061a81cc94cc93b4d9

## FR-skills-docs-087 local.yaml 配置 verify.mode: skip 时，run verify 不渲染 7 步提示词、不产出 verify-result.md 与 verify-facts.json，并打印跳过留痕
变更：2026-11-26-verify-skip-switch
状态：active
摘要：skip 档进入 verify；skip 档重复进入
全文：.sillyspec/changes/archive/2026-11-26-verify-skip-switch/requirements.md#FR-01
最近确认：9401af1412ef9864ca05e6ddcd87792b98015b84

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-26-verify-skip-switch:flow:测试绑定FR-01
  tests: test/verify-skip-mode.test.mjs「shouldSkipVerify skip 档为 true 并渲染留痕」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-26-verify-skip-switch
  status: active

## FR-skills-docs-088 缺省未配置时，run verify 行为与现状逐字一致
变更：2026-11-26-verify-skip-switch
状态：active
摘要：缺省 full
全文：.sillyspec/changes/archive/2026-11-26-verify-skip-switch/requirements.md#FR-02
最近确认：9401af1412ef9864ca05e6ddcd87792b98015b84

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-26-verify-skip-switch:flow:测试绑定FR-02
  tests: test/verify-skip-mode.test.mjs「缺省/非 skip 值为 false」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-26-verify-skip-switch
  status: active

## FR-skills-docs-089 skip 模式下 archive 不因 verify-facts.json 缺失被 fail-closed 拦下
变更：2026-11-26-verify-skip-switch
状态：active
摘要：skip 后归档
全文：.sillyspec/changes/archive/2026-11-26-verify-skip-switch/requirements.md#FR-03
最近确认：9401af1412ef9864ca05e6ddcd87792b98015b84

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-26-verify-skip-switch:flow:测试绑定FR-03
  tests: test/verify-skip-mode.test.mjs「resolveFactsExpected skip 档为 false」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-26-verify-skip-switch
  status: active

## FR-skills-docs-090 新增开关的单元测试覆盖 skip/full 两态
变更：2026-11-26-verify-skip-switch
状态：active
摘要：两态测试
全文：.sillyspec/changes/archive/2026-11-26-verify-skip-switch/requirements.md#FR-04
最近确认：9401af1412ef9864ca05e6ddcd87792b98015b84

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-26-verify-skip-switch:flow:测试绑定FR-04
  tests: test/verify-skip-mode.test.mjs「skip/full 两态与 next 推断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-26-verify-skip-switch
  status: active

## FR-skills-docs-091 doc_tracking 枚举配置与缺省回退
变更：2026-11-27-changes-dir-platform-default
状态：active
摘要：默认场景
依据决策：D-003@v2、D-005@v1
场景正文：
- 场景：默认场景 — Given 任一 sillyspec 仓的 local.yaml；When 声明 `changes.doc_tracking` ∈ {platform, never, repo} 或缺省或解析失败；Then 缺省与解析失败一律回退 `platform` 并留痕警告；非法值被 config validate 拦截报错；枚举的行为差异面=收口 epilogue 输出形态
全文：.sillyspec/changes/archive/2026-11-27-changes-dir-platform-default/requirements.md#FR-01
最近确认：f9086f027c622b68172f5961ce3a5f6930412512

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-27-changes-dir-platform-default:flow:测试绑定FR-01
  tests: test/doc-tracking-config.test.mjs「changes.doc_tracking 枚举校验与缺省/失败回退」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-27-changes-dir-platform-default
  status: active

## FR-skills-docs-092 收口 epilogue 与归档链暂存按 doc_tracking 分支
变更：2026-11-27-changes-dir-platform-default
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow done 收口终态输出与归档链执行；When doc_tracking=repo；Then 输出与归档链暂存行为逐字不变（✅ 已落库单行 或 🚨 未落库尾块+幂等 commit 命令，computeArchiveLanding 照跑，changes/
全文：.sillyspec/changes/archive/2026-11-27-changes-dir-platform-default/requirements.md#FR-02
最近确认：f9086f027c622b68172f5961ce3a5f6930412512

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-27-changes-dir-platform-default:flow:测试绑定FR-02
  tests: test/flow-epilogue-doc-tracking.test.mjs「归档链 changes/ 面暂存短路（:648/:704 不触 git add、knowledge 面照常）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-27-changes-dir-platform-default
  status: active

## FR-skills-docs-093 init 条件写 .gitignore
变更：2026-11-27-changes-dir-platform-default
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given sillyspec init 建仓（specDir 内嵌项目）；When 生效 doc_tracking ≠ repo；Then 项目 .gitignore 幂等追加 `.sillyspec/changes/` 行；When = repo 不写该行；local.yaml.example 增
全文：.sillyspec/changes/archive/2026-11-27-changes-dir-platform-default/requirements.md#FR-03
最近确认：f9086f027c622b68172f5961ce3a5f6930412512

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-27-changes-dir-platform-default:flow:测试绑定FR-03
  tests: test/init-doctor-doc-tracking.test.mjs「init ignoreRules 条件写入（≠repo 幂等写 / repo 不写 / 重入不重复）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-27-changes-dir-platform-default
  status: active

## FR-skills-docs-094 doctor 存量迁移指引与残留检测语义
变更：2026-11-27-changes-dir-platform-default
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given doctor 全量扫描；When HEAD 树含 `.sillyspec/changes/` 存量且 doc_tracking 未显式声明；Then 输出 INFO 建议显式声明 `changes.doc_tracking: repo`；显式声明或无存量不触发；detectArchiveCommitResid
全文：.sillyspec/changes/archive/2026-11-27-changes-dir-platform-default/requirements.md#FR-04
最近确认：f9086f027c622b68172f5961ce3a5f6930412512

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-27-changes-dir-platform-default:flow:测试绑定FR-04
  tests: test/init-doctor-doc-tracking.test.mjs「doctor 存量迁移 INFO 触发条件与残留检测语义回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-27-changes-dir-platform-default
  status: active

## FR-skills-docs-095 本仓切换到新默认（吃狗粮）
变更：2026-11-27-changes-dir-platform-default
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given 本仓 .gitignore 加 `.sillyspec/changes/` 行、local.yaml 显式 platform；When 新建变更目录或归档
全文：.sillyspec/changes/archive/2026-11-27-changes-dir-platform-default/requirements.md#FR-05
最近确认：f9086f027c622b68172f5961ce3a5f6930412512

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-27-changes-dir-platform-default:flow:测试绑定FR-05
  tests: test/flow-epilogue-doc-tracking.test.mjs「platform 值收口两段式形态（本仓切换后的实际形态断言）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-27-changes-dir-platform-default
  status: active

## FR-skills-docs-096 文档族措辞同步
变更：2026-11-27-changes-dir-platform-default
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given CLAUDE.md、AGENTS.md、.claude/skills/（sillyspec-archive/flow/commit 等）、docs/sillys；When 涉及「变更文档随提交入库/归档件提交」的惯例措辞与动作指引；Then 改写为按 doc_tracking 条件执行（repo 值才入库/提交归档件），与 CLI 实际行为一致
全文：.sillyspec/changes/archive/2026-11-27-changes-dir-platform-default/requirements.md#FR-06
最近确认：f9086f027c622b68172f5961ce3a5f6930412512

## FR-skills-docs-097 git check-ignore .sillyspec.local.yaml.bak 退出码为 0（被忽略）
变更：2026-11-29-cred-bak-ignore
状态：active
摘要：主路径；恢复失败残留备份不被暂存
场景正文：
- 场景：主路径 — Given .gitignore 已含 `*.local.yaml.bak` 规则；When 执行 `git check-ignore -v .sillyspec.local.yaml.bak`；Then 退出码 0，输出命中 `.gitignore:<行号>:*.local.yaml.bak`
- 场景：恢复失败残留备份不被暂存 — Given `platform pull --spec --force` 在 sync.js:2081 兜底也失败，含 token 的 `.sillyspec.local.；When 任意会话执行目录级 `git add .`（即便违反仓纪律）；Then 该文件不进入暂存区，`git status --short` 不列出它
全文：.sillyspec/changes/archive/2026-11-29-cred-bak-ignore/requirements.md#FR-01
最近确认：8de7b4369617ab6b2f42a6605da25ea78cca7ff4

## FR-skills-docs-098 临时创建 .sillyspec.local.yaml.bak 后 npm pack --dry-run 清单不含该文件（验证后删除临时文件）
变更：2026-11-29-cred-bak-ignore
状态：active
摘要：发布打包排除残留备份
场景正文：
- 场景：发布打包排除残留备份 — Given 仓根存在临时文件 `.sillyspec.local.yaml.bak`；When 执行 `npm pack --dry-run`；Then 清单不含 `.sillyspec.local.yaml.bak`，验证后删除该临时文件
全文：.sillyspec/changes/archive/2026-11-29-cred-bak-ignore/requirements.md#FR-02
最近确认：8de7b4369617ab6b2f42a6605da25ea78cca7ff4

## FR-skills-docs-099 .gitignore/.npmignore 规则用 glob *.local.yaml.bak，覆盖 --spec-dir 自定义命名的备份文件
变更：2026-11-29-cred-bak-ignore
状态：active
摘要：自定义 spec-dir 的备份同样被忽略
场景正文：
- 场景：自定义 spec-dir 的备份同样被忽略 — Given 用户以 `--spec-dir foo/spec` 运行，备份落为 `foo/spec.local.yaml.bak`；When 执行 `git check-ignore -v foo/spec.local.yaml.bak`；Then 退出码 0
全文：.sillyspec/changes/archive/2026-11-29-cred-bak-ignore/requirements.md#FR-03
最近确认：8de7b4369617ab6b2f42a6605da25ea78cca7ff4

## FR-skills-docs-100 npm pack --dry-run 解压体积从 17.54 MB 降至约 8 MB（排除约 9.7 MB 非运行时资产）
变更：2026-11-29-npm-pack-slim
状态：active
摘要：打包实测
全文：.sillyspec/changes/archive/2026-11-29-npm-pack-slim/requirements.md#FR-01
最近确认：06797423cbb891c885582f06ba9b057e6a1ff99b

## FR-skills-docs-101 清单不含 eval/ round4/ attachments/ asset-audit-2026-09-20/ r7-test-env/ .scratch/ quicklog/ .husky/ .agents/ .github/ 及上述杂项文件
变更：2026-11-29-npm-pack-slim
状态：active
摘要：清单核对
全文：.sillyspec/changes/archive/2026-11-29-npm-pack-slim/requirements.md#FR-02
最近确认：06797423cbb891c885582f06ba9b057e6a1ff99b

## FR-skills-docs-102 运行时必需面仍在包内：src/ bin/ templates/ assets/ packages/ .claude/skills/ package.json README.md logo.jpg
变更：2026-11-29-npm-pack-slim
状态：active
摘要：必需面在场
全文：.sillyspec/changes/archive/2026-11-29-npm-pack-slim/requirements.md#FR-03
最近确认：06797423cbb891c885582f06ba9b057e6a1ff99b

## FR-skills-docs-103 用户项目 init 依赖面（templates/、.claude/skills/、assets/command-cards/）不受影响
变更：2026-11-29-npm-pack-slim
状态：active
摘要：init 依赖面仍在
全文：.sillyspec/changes/archive/2026-11-29-npm-pack-slim/requirements.md#FR-04
最近确认：06797423cbb891c885582f06ba9b057e6a1ff99b

## FR-skills-docs-104 src 中 STAGE_BURST_STAGES / STAGE_WALL_STAGES / STAGE_WALL_PREDECESSOR 不含 verify；watcher.js 产物映射与 scan/gate-run 事件的 stage 字段不再产出 verify；run/stage.js 不再有 stageName===verify 分支
变更：2026-11-29-verify-retire-residual-sweep
状态：active
摘要：枚举四阶段口径；watcher 事件不再落 verify 桶；run/stage.js 死分支清除（回归）
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-residual-sweep/requirements.md#FR-01
最近确认：55e964786f03de811efb9307f35e332ee29aec1b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-residual-sweep:flow:测试绑定FR-01
  tests: test/stage-machine-verify-retired.test.mjs「burst/wall 白名单不含 verify」 | test/stage-wall.test.mjs「STAGE_WALL_STAGES = execute」 | test/watcher.test.mjs「inferEvents: 产物与门实测事件归 archive/execute 不落 verify」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-residual-sweep
  status: active

## FR-skills-docs-105 src/stages/*.js 的 prompt 原文与 CLI 用户可见文案中，不再出现「完整五阶段」「verify 阶段会硬拦/收口/兜底」「run verify」「verify --done」「由 verify 阶段写入/消费」类指路（「verify 阶段已退役」指路语、TaskCard verify: 字段、历史实验数据引用除外）
变更：2026-11-29-verify-retire-residual-sweep
状态：active
摘要：plan prompt 验收指路；brainstorm 规模档位描述；execute 收尾死信提示执法点；退役指路语保留（回归）
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-residual-sweep/requirements.md#FR-02
最近确认：55e964786f03de811efb9307f35e332ee29aec1b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-residual-sweep:flow:测试绑定FR-02
  tests: test/verify-retire-residual-sweep.test.mjs「FR-02 阶段 prompt 与 CLI 文案无 verify 现行指路」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-residual-sweep
  status: active

## FR-skills-docs-106 README.md / docs/revision-mode.md / docs/sillyspec/file-lifecycle.md 及 file-lifecycle/*.md / interface-contract.md / architecture-4a.md / platform-interface-map.md / noai-ir-roadmap.md / docs/prompt/README.md 的阶段序列与阶段表均为四阶段，不再把 verify 列为现行阶段；docs/prompt/*.md 镜像由 _extract.mjs 重新生成与源码一致
变更：2026-11-29-verify-retire-residual-sweep
状态：active
摘要：文档阶段序列四阶段；镜像与源码一致
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-residual-sweep/requirements.md#FR-03
最近确认：55e964786f03de811efb9307f35e332ee29aec1b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-residual-sweep:flow:测试绑定FR-03
  tests: test/verify-retire-residual-sweep.test.mjs「FR-03 现行文档阶段序列无 verify」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-residual-sweep
  status: active

## FR-skills-docs-107 .claude/skills/sillyspec-auto / continue / flow / execute / doctor 的 SKILL.md 不再指路 verify 阶段 / run verify / 五阶段
变更：2026-11-29-verify-retire-residual-sweep
状态：active
摘要：skill 指路四阶段
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-residual-sweep/requirements.md#FR-04
最近确认：55e964786f03de811efb9307f35e332ee29aec1b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-residual-sweep:flow:测试绑定FR-04
  tests: test/verify-retire-residual-sweep.test.mjs「FR-04 skills 无 verify 阶段指路」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-residual-sweep
  status: active

## FR-skills-docs-108 test/stage-wall.test.mjs、test/watcher.test.mjs 断言同步更新并通过；test/stage-machine-verify-retired.test.mjs 新增 STAGE_BURST_STAGES / STAGE_WALL_STAGES 不含 verify 的断言并通过
变更：2026-11-29-verify-retire-residual-sweep
状态：active
摘要：测试跑绿
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-residual-sweep/requirements.md#FR-05
最近确认：55e964786f03de811efb9307f35e332ee29aec1b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-residual-sweep:flow:测试绑定FR-05
  tests: test/stage-machine-verify-retired.test.mjs「全文件」 | test/stage-wall.test.mjs「全文件」 | test/verify-retire-residual-sweep.test.mjs「全文件」 | test/watcher.test.mjs「全文件」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-residual-sweep
  status: active

## FR-skills-docs-109 收口 grep 护栏：src 内「五阶段」仅剩历史实验数据引用；「verify 阶段」仅剩退役指路语与 legacy 盖戳注释
变更：2026-11-29-verify-retire-residual-sweep
状态：active
摘要：护栏断言
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-residual-sweep/requirements.md#FR-06
最近确认：55e964786f03de811efb9307f35e332ee29aec1b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-residual-sweep:flow:测试绑定FR-06
  tests: test/verify-retire-residual-sweep.test.mjs「FR-06 src 护栏：五阶段仅历史引用 / verify 阶段仅退役指路」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-residual-sweep
  status: active

## FR-skills-docs-110 sillyspec-archive/SKILL.md 不再出现「verify 已通过」等阶段主语，改用「收口完成」
变更：2026-11-30-skills-verify-stage-residual
状态：active
摘要：归档入口描述
场景正文：
- 场景：归档入口描述 — Given 用户询问归档 / 收尾变更；When 读取 `sillyspec-archive/SKILL.md` 的 description 与「何时使用」；Then 只看到「收口完成 / 归档沉淀」表述，不出现「verify 已通过」
全文：.sillyspec/changes/archive/2026-11-30-skills-verify-stage-residual/requirements.md#FR-01
最近确认：0f82519ec461d382c0621acfa7e3a5627e7e05d9

## FR-skills-docs-111 sillyspec-quick/SKILL.md 阶段列表为 plan/execute/archive（去 verify）
变更：2026-11-30-skills-verify-stage-residual
状态：active
摘要：quick 关联变更收尾判定
场景正文：
- 场景：quick 关联变更收尾判定 — Given 关联变更已勾完 tasks.md 且已进入完整流程；When 读取 quick 收尾顺序说明；Then 阶段列表不包含 verify
全文：.sillyspec/changes/archive/2026-11-30-skills-verify-stage-residual/requirements.md#FR-02
最近确认：0f82519ec461d382c0621acfa7e3a5627e7e05d9

## FR-skills-docs-112 两文件 grep verify 仅剩合法用法（cannot_verify / git rev-parse --verify / 退役说明）
变更：2026-11-30-skills-verify-stage-residual
状态：active
摘要：残留引用检查
场景正文：
- 场景：残留引用检查 — Given 完成两份技能文档改写；When 对两份文件执行 `grep -n verify`；Then 全部命中均为合法用法，无阶段主语残留
全文：.sillyspec/changes/archive/2026-11-30-skills-verify-stage-residual/requirements.md#FR-03
最近确认：0f82519ec461d382c0621acfa7e3a5627e7e05d9

## FR-skills-docs-113 knowledge 子命令支持 --spec-dir 指向共享层子树，propose 落 proposed 且 frontmatter 完整含 from=layer-promote，悬空 --spec-dir 报错不建孤儿目录
变更：2026-12-03-knowledge-layering
状态：active
摘要：propose 落共享层待审区；悬空 spec-dir 拒绝建孤儿树
场景正文：
- 场景：propose 落共享层待审区 — Given 存在目录 `<spec_dir>/shared/project`；When 执行 `sillyspec knowledge propose --title "测试规范" --category conventions --from "la；Then 在 `<spec_dir>/shared/project/knowledge/proposed/` 下生成 markdown 文件，frontmatter 包含
- 场景：悬空 spec-dir 拒绝建孤儿树 — Given `--spec-dir` 指向不存在的路径 `<tmp>/nonexistent/shared/project`；When 执行 `knowledge propose / validate / refresh / digest / scope`；Then 命令返回 `ok: false` 且 `error.code === 'spec_dir_missing'`，磁盘上不创建任何孤儿目录
全文：.sillyspec/changes/archive/2026-12-03-knowledge-layering/requirements.md#FR-01
最近确认：a4f992e618ec5a5cb0779566ef611c69a020e056

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-knowledge-layering:flow:测试绑定FR-01
  tests: test/knowledge-layering.test.mjs「FR-01: --spec-dir 指向 shared 子树 propose/validate/eval 排除与悬空 fail-loud」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-knowledge-layering
  status: active

## FR-skills-docs-114 buildResultFromPlatform 放宽前缀过滤，向量端点返回带 layer 的结果时 CLI 输出来源层标注，无 layer 时零回归
变更：2026-12-03-knowledge-layering
状态：active
摘要：带 layer 标注的跨层向量结果；无 layer 字段零回归
场景正文：
- 场景：带 layer 标注的跨层向量结果 — When 调用 `buildResultFromPlatform` 并经 `buildSearchMatches` 渲染；Then 结果保留 `layer: "global"` 且 `display`/`title` 带来源层标注（如 `[通用层]`）
- 场景：无 layer 字段零回归 — Given 平台向量端点返回不含 `layer` 字段的 `knowledge/decisions/<域>.md` 结果；When 调用 `buildResultFromPlatform`；Then 仍按现状执行停车场过滤、本地条目解析与分数排序，输出不含多余 `layer` 字段
全文：.sillyspec/changes/archive/2026-12-03-knowledge-layering/requirements.md#FR-02
最近确认：a4f992e618ec5a5cb0779566ef611c69a020e056

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-knowledge-layering:flow:测试绑定FR-02
  tests: test/knowledge-layering.test.mjs「FR-02: buildResultFromPlatform 跨层 layer 标注与无 layer 零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-knowledge-layering
  status: active

## FR-skills-docs-115 knowledge-scope.js、sillyspec-config skill 与 knowledge scope 自查输出的 repo 与 always 语义同步更新
变更：2026-12-03-knowledge-layering
状态：active
摘要：knowledge scope 自查输出新语义
场景正文：
- 场景：knowledge scope 自查输出新语义 — Given 运行 `sillyspec knowledge scope`（文本与 `--json` 形态）；When 检查引导文案与分组标题；Then `repo` 解释为「本节点所在树恒注入」，`always` 解释为「所在树对所有叠加它的仓恒注入」
全文：.sillyspec/changes/archive/2026-12-03-knowledge-layering/requirements.md#FR-03
最近确认：a4f992e618ec5a5cb0779566ef611c69a020e056

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-knowledge-layering:flow:测试绑定FR-03
  tests: test/knowledge-layering.test.mjs「FR-03: knowledge scope 自查输出与 skill 文档 repo/always 语义同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-knowledge-layering
  status: active

## FR-skills-docs-116 归档蒸馏与默认路径永不写入共享通用层，对落点路径加守卫断言并有测试覆盖
变更：2026-12-03-knowledge-layering
状态：active
摘要：蒸馏落点指向 shared/global 被拒
场景正文：
- 场景：蒸馏落点指向 shared/global 被拒 — Given 调用 `distillIntoKnowledge(changeDir, '<spec>/shared/global/knowledge', headHash)`；When 触发蒸馏入口校验；Then 立即抛出错误拒绝写入，磁盘无任何写入副作用
全文：.sillyspec/changes/archive/2026-12-03-knowledge-layering/requirements.md#FR-04
最近确认：a4f992e618ec5a5cb0779566ef611c69a020e056

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-knowledge-layering:flow:测试绑定FR-04
  tests: test/knowledge-layering.test.mjs「FR-04: distillIntoKnowledge 拒绝写入 shared/global 守卫断言」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-knowledge-layering
  status: active

## FR-skills-docs-117 knowledge search 本地词面层容错读取 .layers 目录，flow start always 注入链按通用到项目到本仓顺序拼接且缺席跳过
变更：2026-12-03-knowledge-layering
状态：active
摘要：.layers 目录在场时叠加检索与按序注入；.layers 目录缺席时零回归
场景正文：
- 场景：.layers 目录在场时叠加检索与按序注入 — Given `<specBase>/.layers/global/knowledge` 与 `.layers/project/knowledge` 存在知识条目与 `alw；When 执行本地词面检索或 `flow start` 作用域注入；Then 词面检索叠加返回带 `layer` 标注的层命中，`flow start` 的 `always` 列表按通用 → 项目 → 本仓顺序排列
- 场景：.layers 目录缺席时零回归 — Given `<specBase>/.layers` 目录不存在；When 执行 `knowledge search` 或 `flow start`；Then 静默跳过层读取，输出与变更前完全一致
全文：.sillyspec/changes/archive/2026-12-03-knowledge-layering/requirements.md#FR-05
最近确认：a4f992e618ec5a5cb0779566ef611c69a020e056

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-knowledge-layering:flow:测试绑定FR-05
  tests: test/knowledge-layering.test.mjs「FR-05: .layers 本地词面检索叠加与 flow start always 通用→项目→本仓注入链」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-knowledge-layering
  status: active

## FR-skills-docs-118 E2E-11 的 review runId 断言改为通用日期正则 /review-\d{4}-\d{2}-\d{2}-\d{6}/，任意日期运行通过
变更：2026-12-21-master-e2e-fixture-drift
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-master-e2e-fixture-drift/requirements.md#FR-01
最近确认：b13ab73b23016d1d05e67b8f563a6cc1a4e44430

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-master-e2e-fixture-drift:flow:测试绑定FR-01
  tests: test/master-lifecycle-e2e.test.mjs「E2E-11 真实 CLI（D-013@v1）：QA pass→联验→新登记 QA fail→run archive 硬阻断（目录未移动/进度未注销/原 joint 字节保留）→reopen 重验被拦→再登记 pass→新 joint（history 含旧结论）→归档成功」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-master-e2e-fixture-drift
  status: active

## FR-skills-docs-119 E2E-20 的初始提交清单包含 .gitattributes（存在时），子包 flow done 不再被 dirty-gap 门误拦
变更：2026-12-21-master-e2e-fixture-drift
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-master-e2e-fixture-drift/requirements.md#FR-02
最近确认：b13ab73b23016d1d05e67b8f563a6cc1a4e44430

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-master-e2e-fixture-drift:flow:测试绑定FR-02
  tests: test/master-lifecycle-e2e.test.mjs「E2E-20 Wave 10 真实 CLI：父包自身阶段优先——brainstorm 真实建包后 plan=pending 时 next --change 父包推荐父包 plan（--apply 启动父包 plan 零子包进度）、plan 完成后子包推荐回归、plan reopen 回到父包 plan、必需子包全交付推荐联验、execute 完成推荐归档、显式子包提前探索保留（D-018@v1）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-master-e2e-fixture-drift
  status: active

## FR-skills-docs-120 复跑 master-lifecycle-e2e.test.mjs 全绿（含 E2E-11 / E2E-20），其余相关套件无回归
变更：2026-12-21-master-e2e-fixture-drift
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-master-e2e-fixture-drift/requirements.md#FR-03
最近确认：b13ab73b23016d1d05e67b8f563a6cc1a4e44430

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-master-e2e-fixture-drift:flow:测试绑定FR-03
  tests: test/master-lifecycle-e2e.test.mjs「全文件回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-master-e2e-fixture-drift
  status: active

## FR-skills-docs-121 评估方案文档包含四类指标口径、样本标准、数据源映射表、报告模板、默认选道门槛与复评触发条件
变更：2026-12-21-micro-sample-eval
状态：active
摘要：（无场景名）
依据决策：D-001@v1、D-002@v2、D-003@v1、D-004@v1、D-005@v1、D-006@v1、D-007@v1
全文：.sillyspec/changes/archive/2026-12-21-micro-sample-eval/requirements.md#FR-01
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a

## FR-skills-docs-122 首轮条件性报告记录样本盘点结论 n=0 并给出维持默认选道现状与复评触发条件
变更：2026-12-21-micro-sample-eval
状态：active
摘要：（无场景名）
依据决策：D-001@v1、D-006@v1
全文：.sillyspec/changes/archive/2026-12-21-micro-sample-eval/requirements.md#FR-02
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a

## FR-skills-docs-123 默认选道决策记录为条件式且可随归档蒸馏入知识库
变更：2026-12-21-micro-sample-eval
状态：active
摘要：（无场景名）
依据决策：D-006@v1、D-008@v1、D-009@v1
全文：.sillyspec/changes/archive/2026-12-21-micro-sample-eval/requirements.md#FR-03
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a

## FR-skills-docs-124 本变更无源码测试配置改动（仅新增 1 个文档）
变更：2026-12-21-micro-sample-eval
状态：active
摘要：（无场景名）
依据决策：D-007@v1
全文：.sillyspec/changes/archive/2026-12-21-micro-sample-eval/requirements.md#FR-04
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a

## FR-skills-docs-125 根因 A：四个测试文件的夹具提交格式改为「(<变更名> task-NN)」同段配对，closeout-noise-fix 5 e2e / flow-parity ④ / flow-route ②③④ / flow-draft ⑥⑥b 全部转绿；随后移除 .sillyspec/local.yaml known_failures 中 2026-12-24-dirty-gap-anchors-file 归因的 5 条豁免，移除后 closeout-noise-fix 全绿
变更：2026-12-24-baseline-red-debt
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-baseline-red-debt/requirements.md#FR-01
最近确认：3c578a24b39ff15610b75ba7af1d0c8d9897bf9b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-baseline-red-debt:flow:测试绑定FR-01
  tests: test/flow-draft.test.mjs「⑥ 轻量跑道 e2e（v2）：spec 断点机器门——未批准拒收 / flow approve 后放行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-baseline-red-debt
  status: active

## FR-skills-docs-126 根因 B：test/spec-dir.test.mjs 不再调用已退役的 run verify（改为现行四阶段命令）并转绿；test/flow-help-flag「用法内容：八个子命令与代码内实际消费旗标齐备，含 --input 照抄形态」通过（help 文本与代码消费旗标对齐）；test/doctor-injection-budget 本仓护栏通过（.claude/skills/sillyspec-execute/SKILL.md 按 references/ 拆分或阈值校准，spec 断点裁决）
变更：2026-12-24-baseline-red-debt
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-baseline-red-debt/requirements.md#FR-02
最近确认：3c578a24b39ff15610b75ba7af1d0c8d9897bf9b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-baseline-red-debt:flow:测试绑定FR-02
  tests: test/doctor-injection-budget.test.mjs「本仓实跑：全部注入面在预算内（当前实态护栏）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-baseline-red-debt
  status: active

## FR-skills-docs-127 每项修改前在基线 worktree 复跑确认红因并记入 design；除根因修复必需的改动外不改既有断言语义；修改后相关测试文件全部通过且 lint 通过
变更：2026-12-24-baseline-red-debt
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-baseline-red-debt/requirements.md#FR-03
最近确认：3c578a24b39ff15610b75ba7af1d0c8d9897bf9b

## FR-skills-docs-128 不替他会话提交蒸馏面；不推送
变更：2026-12-24-baseline-red-debt
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-baseline-red-debt/requirements.md#FR-04
最近确认：3c578a24b39ff15610b75ba7af1d0c8d9897bf9b

## FR-skills-docs-129 flow start 横幅断点②与验收门预告明确两者合并为同一次 AskUserQuestion，选项覆盖自验 self / agent 冒烟 / 跳过 skip / 继续修
变更：2026-12-24-closeout-single-ask
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-closeout-single-ask/requirements.md#FR-01
最近确认：b7f1336e9745f654b0037f708963049c80e393c1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-closeout-single-ask:flow:测试绑定FR-01
  tests: test/flow-guidance.test.mjs「收口单次问询口径（2026-12-24-closeout-single-ask FR-01/FR-03）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-closeout-single-ask
  status: active

## FR-skills-docs-130 flow done 验收门阻断文案与 flow status 未记录提示均提示与断点②合并为一次问询，并用 flow status 预呈现清单
变更：2026-12-24-closeout-single-ask
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-closeout-single-ask/requirements.md#FR-02
最近确认：b7f1336e9745f654b0037f708963049c80e393c1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-closeout-single-ask:flow:测试绑定FR-02
  tests: test/flow-done-acceptance-gate.test.mjs「⑧a status 渲染验收清单零写盘；⑧b 已记录态显示记录行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-closeout-single-ask
  status: active

## FR-skills-docs-131 命令卡与 sillyspec-flow SKILL.md 同步单次问询口径，不再出现要求连续两次 AskUserQuestion 的表述
变更：2026-12-24-closeout-single-ask
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-closeout-single-ask/requirements.md#FR-03
最近确认：b7f1336e9745f654b0037f708963049c80e393c1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-closeout-single-ask:flow:测试绑定FR-03
  tests: test/flow-guidance.test.mjs「收口单次问询口径（2026-12-24-closeout-single-ask FR-01/FR-03）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-closeout-single-ask
  status: active

## FR-skills-docs-132 相关测试用例全绿
变更：2026-12-24-closeout-single-ask
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-closeout-single-ask/requirements.md#FR-04
最近确认：b7f1336e9745f654b0037f708963049c80e393c1

## FR-skills-docs-133 授权开关与默认行为
变更：2026-12-25-intelligent-change-routing
状态：active
摘要：默认场景
依据决策：D-001@v1、D-006@v1
场景正文：
- 场景：默认场景 — Given 目标仓 `.sillyspec/local.yaml` 未配置 `routing` 或配置 `routing: auto` 配置 `routing: manua；When 执行 `flow start --micro ...` 命令执行；Then 允许自动选 Micro 并记录 `routing.decided_by=auto`、`authorization=auto-default`； stderr 输
全文：.sillyspec/changes/archive/2026-12-25-intelligent-change-routing/requirements.md#FR-01
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-intelligent-change-routing:flow:测试绑定FR-01
  tests: test/intelligent-routing.test.mjs「flow start --micro（auto）写入 routing 且 manual 无授权信号告警不阻断」 | test/intelligent-routing.test.mjs「routing 配置三态与 readFlowConfig.routingMode」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-intelligent-change-routing
  status: active

## FR-skills-docs-134 路由留痕与授权来源不可伪装
变更：2026-12-25-intelligent-change-routing
状态：active
摘要：默认场景
依据决策：D-003@v1
场景正文：
- 场景：默认场景 — Given 执行 `flow start` 时带 `--micro` 或 `--route-basis` / `--route-by`；When flow-state 落盘；Then 写 `routing: { decided_by, basis, authorization, recorded_at }`；
全文：.sillyspec/changes/archive/2026-12-25-intelligent-change-routing/requirements.md#FR-02
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-intelligent-change-routing:flow:测试绑定FR-02
  tests: test/intelligent-routing.test.mjs「--authorized 保持 user-instruction 零点击路径」 | test/intelligent-routing.test.mjs「--route-by user 无 --authorized 记 user-declared」 | test/intelligent-routing.test.mjs「flow start --micro --route-basis 写 routing 且无 user-instruction」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-intelligent-change-routing
  status: active

## FR-skills-docs-135 审批门不变
变更：2026-12-25-intelligent-change-routing
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given auto 选 Micro（无 `--authorized`）；When 未执行 `flow approve` 时检查 `spec_approved`；Then `spec_approved` 仍为假、未批准门照旧阻断动码/收口；用户执行 `flow approve` 单击确认后 `spec_approved=true`
全文：.sillyspec/changes/archive/2026-12-25-intelligent-change-routing/requirements.md#FR-03
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-intelligent-change-routing:flow:测试绑定FR-03
  tests: test/intelligent-routing.test.mjs「auto micro 未 approve 时 spec_approved 为假且 flow approve 后为真」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-intelligent-change-routing
  status: active

## FR-skills-docs-136 规则文案与平台档案新文案建议
变更：2026-12-25-intelligent-change-routing
状态：active
摘要：默认场景
依据决策：D-004@v1
场景正文：
- 场景：默认场景 — Given 变更交付；When 核对规则载体；Then `AGENTS.md`、`CLAUDE.md`、`templates/agents-instruction.md`、`.claude/skills/sillys
全文：.sillyspec/changes/archive/2026-12-25-intelligent-change-routing/requirements.md#FR-04
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-intelligent-change-routing:flow:测试绑定FR-04
  tests: test/instruction-content.test.mjs「sillyspec-flow SKILL.md：description 含 micro 触发词，正文含 micro 选道段且钉智能选道新规则，体积在压缩截断线内」 | test/intelligent-routing.test.mjs「规则文案载体同步含新规则」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-intelligent-change-routing
  status: active

## FR-skills-docs-137 配置 schema 与示例
变更：2026-12-25-intelligent-change-routing
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given config-schema 与 renderExample；When 执行 `sillyspec config schema` 或生成示例；Then `routing` 键登记为枚举 `auto|manual`（缺省 auto）且示例模板包含该键；读取遇到坏值/缺省回退 `auto`。
全文：.sillyspec/changes/archive/2026-12-25-intelligent-change-routing/requirements.md#FR-05
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-intelligent-change-routing:flow:测试绑定FR-05
  tests: test/intelligent-routing.test.mjs「config schema 与 renderExample 含 routing 键」 | test/intelligent-routing.test.mjs「routing 配置三态与 readFlowConfig.routingMode」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-intelligent-change-routing
  status: active

## FR-skills-docs-138 flow start 同时带 --authorized 与 --route-basis（或 --route-by auto）时 exit 2 拒绝并给出清晰提示
变更：2026-12-25-routing-auth-flag-guard
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-routing-auth-flag-guard/requirements.md#FR-01
最近确认：26a480eab5182c0ea04d30915c1dd52f430150f2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-routing-auth-flag-guard:flow:测试绑定FR-01
  tests: test/intelligent-routing.test.mjs「--authorized 与 --route-basis 互斥 exit 2」 | test/intelligent-routing.test.mjs「--authorized 与 --route-by auto 互斥 exit 2」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-routing-auth-flag-guard
  status: active

## FR-skills-docs-139 --authorized 引文不含 micro 授权信号时输出告警（不阻断）
变更：2026-12-25-routing-auth-flag-guard
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-routing-auth-flag-guard/requirements.md#FR-02
最近确认：26a480eab5182c0ea04d30915c1dd52f430150f2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-routing-auth-flag-guard:flow:测试绑定FR-02
  tests: test/intelligent-routing.test.mjs「--authorized 引文不含 micro 信号时告警不阻断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-routing-auth-flag-guard
  status: active

## FR-skills-docs-140 平台档案「三、micro 极简变更」段与 docs/sillyspec/agent-profile-intelligent-routing.md 区分用户显式授权（--authorized）与自动选道（--route-basis + flow approve）两条路径
变更：2026-12-25-routing-auth-flag-guard
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-routing-auth-flag-guard/requirements.md#FR-03
最近确认：26a480eab5182c0ea04d30915c1dd52f430150f2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-routing-auth-flag-guard:flow:测试绑定FR-03
  tests: test/intelligent-routing.test.mjs「档案建议文档含第三节双路径替换文案」 | test/intelligent-routing.test.mjs「规则文案载体同步含新规则」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-routing-auth-flag-guard
  status: active

## FR-skills-docs-141 新增/更新测试覆盖上述守卫并通过
变更：2026-12-25-routing-auth-flag-guard
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-routing-auth-flag-guard/requirements.md#FR-04
最近确认：26a480eab5182c0ea04d30915c1dd52f430150f2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-routing-auth-flag-guard:flow:测试绑定FR-04
  tests: test/intelligent-routing.test.mjs「--authorized 与 --route-basis 互斥 exit 2」 | test/intelligent-routing.test.mjs「--authorized 引文不含 micro 信号时告警不阻断」 | test/intelligent-routing.test.mjs「档案建议文档含第三节双路径替换文案」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-routing-auth-flag-guard
  status: active

## FR-skills-docs-142 sillyspec init --refresh-instructions 执行完成，AGENTS.md / skills / 命令卡版本头刷新到 v4.0.2，后续命令不再提示指引落后
变更：2026-12-25-instruction-refresh-v402
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-instruction-refresh-v402/requirements.md#FR-01
最近确认：dd8ea0dea05b9e1eb297256afe3f823fcf8d235f

## FR-skills-docs-143 .gitignore 增加 .codex/、.opencode/、.scratch/ 与指引刷新备份（AGENTS.md.bak-* / CLAUDE.md.bak-*）条目，git status 不再列出这些残留
变更：2026-12-25-instruction-refresh-v402
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-instruction-refresh-v402/requirements.md#FR-02
最近确认：dd8ea0dea05b9e1eb297256afe3f823fcf8d235f

## FR-skills-docs-144 刷新后相关既有测试通过，变更经 flow done 收口归档并推送
变更：2026-12-25-instruction-refresh-v402
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-instruction-refresh-v402/requirements.md#FR-03
最近确认：dd8ea0dea05b9e1eb297256afe3f823fcf8d235f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-instruction-refresh-v402:flow:测试绑定FR-03
  tests: test/instruction-assets-refresh.test.mjs「真实副本首次刷新：AGENTS.md 节级合并含 micro 行且仓特定节逐字保留 + 备份；CLAUDE.md legacy-full 迁移为指针 + 备份；两落点 skills 带当前版本锚且 flow 含 micro；退役件只报告未删」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-instruction-refresh-v402
  status: active

## FR-skills-docs-145 平台档案建议文案、AGENTS/CLAUDE 模板、SKILL、命令卡、CLI 引导不再推荐 --auto-name，统一说明 AI 生成 YYYY-MM-DD-英文语义短语的命名规则
变更：2026-12-28-unify-change-naming
状态：active
摘要：语义化命名规则在场
场景正文：
- 场景：语义化命名规则在场 — Given 查阅模板、AGENTS/CLAUDE、flow SKILL、命令卡、平台档案建议文案或 `flow start` 帮助；When 核对变更命名说明；Then 明确 `YYYY-MM-DD-英文语义短语`（AI 按需求生成）为所有变更类型的默认命名规则，`--auto-name` 不再被推荐。
全文：.sillyspec/changes/archive/2026-12-28-unify-change-naming/requirements.md#FR-01
最近确认：e2819942e8c6f98a84ea959b26575b10dac4c7b0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-unify-change-naming:flow:测试绑定FR-01
  tests: test/instruction-content.test.mjs「变更命名统一：载体说明 AI 生成 YYYY-MM-DD-英文语义短语且不再推荐 --auto-name」 | test/intelligent-routing.test.mjs「规则文案载体同步含新规则」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-unify-change-naming
  status: active

## FR-skills-docs-146 flow start --micro 未传 --change 且未带 --auto-name 时报错引导 AI 生成语义化名称，不再提示推荐 --auto-name
变更：2026-12-28-unify-change-naming
状态：active
摘要：缺 --change 报错引导
场景正文：
- 场景：缺 --change 报错引导 — Given 执行 `flow start --micro --input "<...>"` 且未传 `--change`、未带 `--auto-name`；When 参数校验失败；Then exit 2；stderr 提示生成 `<YYYY-MM-DD>-英文语义短语` 语义化名称后用 `--change` 传入，且不含 `--auto-name`
全文：.sillyspec/changes/archive/2026-12-28-unify-change-naming/requirements.md#FR-02
最近确认：e2819942e8c6f98a84ea959b26575b10dac4c7b0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-unify-change-naming:flow:测试绑定FR-02
  tests: test/flow-help-flag.test.mjs「用法内容：八个子命令与代码内实际消费旗标齐备，含 --input 照抄形态」 | test/flow-micro-protocol.test.mjs「flow start --micro --auto-name：兼容自动命名 YYYY-MM-DD-micro-<8位hex>；缺 --change 报错引导语义化命名且不推荐 --auto-name」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-unify-change-naming
  status: active

## FR-skills-docs-147 --auto-name 参数保持向后兼容（flow start --micro --auto-name 仍可立项），现有审批、验证与升档规则不变
变更：2026-12-28-unify-change-naming
状态：active
摘要：兼容路径仍可用
场景正文：
- 场景：兼容路径仍可用 — Given 执行 `flow start --micro --auto-name --input "<...>"`；When 立项；Then 创建 `<YYYY-MM-DD>-micro-<8位hex>` 目录并落盘 flow-state.yaml，后续审批/验证/升档流程与改动前一致。
全文：.sillyspec/changes/archive/2026-12-28-unify-change-naming/requirements.md#FR-03
最近确认：e2819942e8c6f98a84ea959b26575b10dac4c7b0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-unify-change-naming:flow:测试绑定FR-03
  tests: test/flow-micro-protocol.test.mjs「flow start --micro --auto-name：兼容自动命名 YYYY-MM-DD-micro-<8位hex>；缺 --change 报错引导语义化命名且不推荐 --auto-name」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-unify-change-naming
  status: active

## FR-skills-docs-148 回归口径：用户仅输入「帮我编写一个 readme.md」时按规则自动选择 micro 并生成类似 2026-12-25-add-project-readme 的语义化名称，不生成 micro-随机字符串，不增加用户交互及 CLI 调用次数
变更：2026-12-28-unify-change-naming
状态：active
摘要：仅输入需求时的默认路径
场景正文：
- 场景：仅输入需求时的默认路径 — Given 用户仅输入「帮我编写一个 readme.md」；When AI 按平台档案与 SKILL 选道立项；Then 选择 micro，以 AI 生成的语义化名称（形如 `2026-12-25-add-project-readme`）作为 `--change`，不询问命名、不额
全文：.sillyspec/changes/archive/2026-12-28-unify-change-naming/requirements.md#FR-04
最近确认：e2819942e8c6f98a84ea959b26575b10dac4c7b0

## FR-skills-docs-149 相关定向测试通过（flow-micro-protocol、flow-help-flag、instruction-content、flow-order-canon 等）
变更：2026-12-28-unify-change-naming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-unify-change-naming/requirements.md#FR-05
最近确认：e2819942e8c6f98a84ea959b26575b10dac4c7b0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-unify-change-naming:flow:测试绑定FR-05
  tests: test/flow-help-flag.test.mjs「用法内容：八个子命令与代码内实际消费旗标齐备，含 --input 照抄形态」 | test/flow-micro-protocol.test.mjs「flow start --micro --auto-name：兼容自动命名 YYYY-MM-DD-micro-<8位hex>；缺 --change 报错引导语义化命名且不推荐 --auto-name」 | test/flow-order-canon.test.mjs「⑥ 模板与本仓指令文件同步 + 版本提升」 | test/instruction-content.test.mjs「变更命名统一：载体说明 AI 生成 YYYY-MM-DD-英文语义短语且不再推荐 --auto-name」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-unify-change-naming
  status: active

## FR-skills-docs-1418uw4i local.yaml tdd 三态配置的读取与缺省
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-01
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-test-strategy-slimming:flow:测试绑定FR-01
  tests: test/tdd-policy.test.mjs「readTddMode 三态读取与 fail-soft 回落 auto」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-test-strategy-slimming
  status: active

## FR-skills-docs-44i2ir1d 三档语义边界
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-02
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-test-strategy-slimming:flow:测试绑定FR-02
  tests: test/tdd-policy.test.mjs「renderTddPolicyLine 三档策略文案」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-test-strategy-slimming
  status: active

## FR-skills-docs-2dtwwgyf auto 模式风险分档判定
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-03
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

## FR-skills-docs-53gu55vb 测试策略单一来源与默认零新增
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-04
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

## FR-skills-docs-65123qk1 FR 验证方式（替代测试绑定）
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-05
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-test-strategy-slimming:flow:测试绑定FR-05
  tests: test/flow-verify-methods.test.mjs「验证方式七类解析 + 统一行覆盖低风险 FR」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-test-strategy-slimming
  status: active

## FR-skills-docs-2fv5stae 校验轻量化与历史兼容
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-06
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-test-strategy-slimming:flow:测试绑定FR-06
  tests: test/flow-verify-methods.test.mjs「旧测试绑定兼容 + 不适用等价 + 空槽拒收」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-test-strategy-slimming
  status: active

## FR-skills-docs-4z3qfnh2 传播链彻底统一
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-07
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

## FR-skills-docs-48yv01nf 修复 tdd-scope-guidance 失效断言
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-08
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-test-strategy-slimming:flow:测试绑定FR-08
  tests: test/tdd-scope-guidance.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-test-strategy-slimming
  status: active

## FR-skills-docs-1u5aeg7f 存量测试治理清单
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-09
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

## FR-skills-docs-0kpk3wjb 本次改造自身的最小充分验证
变更：2026-12-31-test-strategy-slimming
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-strategy-slimming/requirements.md#FR-10
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08

## FR-skills-docs-3ect8bha off/auto/strict 三档经 outputStep、dispatch 双后端、flow 横幅最终渲染的完整提示词只含当前档位的测试先行规则，静态模板仅保留各档通用的风险判断/测试必要性/复用优先/质量要求
变更：2026-12-31-test-policy-consistency-fixes
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-policy-consistency-fixes/requirements.md#FR-01
最近确认：56c389ad8ffb5ee343d81ed8441f8d79fbb8715d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-test-policy-consistency-fixes:flow:测试绑定FR-01
  tests: test/tdd-policy.test.mjs「三档完整渲染：outputStep execute 步 + dispatch 双后端 + flow start 横幅，只含当前档位规则、无静态冲突措辞」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-test-policy-consistency-fixes
  status: active

## FR-skills-docs-1cp3c1xs 统一：自动化测试 与 复用 FR-NN 的测试锚传播进 test-trace；引用不存在的 FR、变更级缺失、循环引用在校验门拒收
变更：2026-12-31-test-policy-consistency-fixes
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-policy-consistency-fixes/requirements.md#FR-02
最近确认：56c389ad8ffb5ee343d81ed8441f8d79fbb8715d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-test-policy-consistency-fixes:flow:测试绑定FR-02
  tests: test/flow-verify-methods.test.mjs「统一行/复用引用传播 + 引用缺失/变更级缺失/循环引用拒收」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-test-policy-consistency-fixes
  status: active

## FR-skills-docs-1palghu4 init --refresh-instructions 后 .codex/.opencode/.zcode skills 与 .claude/skills 源口径一致且手改受保护
变更：2026-12-31-test-policy-consistency-fixes
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-test-policy-consistency-fixes/requirements.md#FR-03
最近确认：56c389ad8ffb5ee343d81ed8441f8d79fbb8715d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-test-policy-consistency-fixes:flow:测试绑定FR-03
  tests: test/tdd-policy.test.mjs「skills 源与在场副本口径守卫」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-test-policy-consistency-fixes
  status: active
