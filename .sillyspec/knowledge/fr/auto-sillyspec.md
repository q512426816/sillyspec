---
author: sillyspec-fr-index
created_at: 2026-10-20T01:19:37.412Z
---

# FR 索引 — auto-sillyspec

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 伪域（auto- 前缀）：由文件路径段投票派生，无模块卡——为该域补模块卡后，新变更将自动落回真域

## FR-auto-sillyspec-028 known-failures.yaml 删除 node:test banner/结果行组与 fixture token 组及待审计组
变更：2026-10-20-known-failures-c-recycle
状态：active
摘要：删后全绿套件照常通过
场景正文：
- 场景：删后全绿套件照常通过 — Given 套件 exitCode===0（全绿）；When 门禁判定；Then 直接 passed（不扫行，豁免清单不参与）——删除零影响
全文：.sillyspec/changes/archive/2026-10-20-known-failures-c-recycle/requirements.md#FR-01
最近确认：5f38ad905c44fb86a4d82dff3897c57093014793

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-known-failures-c-recycle:flow:测试绑定FR-01
  tests: test/verify-postcheck-known-failures.test.mjs「合并装载: 入库文件解析 3 条」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-known-failures-c-recycle
  status: active

## FR-auto-sillyspec-029 保留非 node:test 家族：D 组门内嵌套与 task-done 用例 CLI 预期错误文案同族
变更：2026-10-20-known-failures-c-recycle
状态：active
摘要：保留面逐字节不变
场景正文：
- 场景：保留面逐字节不变 — Given 上述保留条目；When 本变更落盘；Then 三条条目与注释原样保留
全文：.sillyspec/changes/archive/2026-10-20-known-failures-c-recycle/requirements.md#FR-02
最近确认：5f38ad905c44fb86a4d82dff3897c57093014793

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-known-failures-c-recycle:flow:测试绑定FR-02
  tests: test/verify-postcheck-known-failures.test.mjs「合并装载: 入库文件解析 3 条」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-known-failures-c-recycle
  status: active

## FR-auto-sillyspec-030 既有判定相关测试套件零回归
变更：2026-10-20-known-failures-c-recycle
状态：active
摘要：回归面
场景正文：
- 场景：回归面 — Given known-failures.yaml 变更后；When 复跑判定相关套件；Then 全绿（纯配置变更，源码零改动）
全文：.sillyspec/changes/archive/2026-10-20-known-failures-c-recycle/requirements.md#FR-03
最近确认：5f38ad905c44fb86a4d82dff3897c57093014793

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-known-failures-c-recycle:flow:测试绑定FR-03
  tests: test/cross-repo-tap-summary.test.mjs | test/verify-failure-ledger-noise.test.mjs「判定面回归全绿」 | test/verify-postcheck-known-failures.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-known-failures-c-recycle
  status: active

## FR-auto-sillyspec-031 本变更 design.md 必须引用交付提交 8227bd0a 完整 sha 与交付内容描述（stage-templates.js decisions 模板清单插值正典）
变更：2026-10-20-stage-templates-retrofit
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本变更归档件；When 审计者读 design.md；Then 能取到完整 sha 并用 git show 8227bd0a 复核交付 diff
全文：.sillyspec/changes/archive/2026-10-20-stage-templates-retrofit/requirements.md#FR-01
最近确认：f5b89b761f7b562048b80f057db96b4d59275c71

## FR-auto-sillyspec-032 test/decision-caliber-unify.test.mjs 用例④的 stage-templates 插值断言在场且全绿（已验证达标的行为）
变更：2026-10-20-stage-templates-retrofit
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 交付已在库（8227bd0a）；When 收口实测跑该套件；Then 6/6 pass 零 fail
全文：.sillyspec/changes/archive/2026-10-20-stage-templates-retrofit/requirements.md#FR-02
最近确认：f5b89b761f7b562048b80f057db96b4d59275c71

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-stage-templates-retrofit:flow:测试绑定FR-02
  tests: test/decision-caliber-unify.test.mjs「④ brainstorm 提示清单同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-stage-templates-retrofit
  status: active

## FR-auto-sillyspec-033 归档完成后审计链可从本变更档案追溯到交付提交 8227bd0a
变更：2026-10-20-stage-templates-retrofit
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given flow done 完成；When 查归档目录；Then design.md 含 sha 引用、归档提交消息含 (2026-10-20-stage-templates-retrofit) 尾缀
全文：.sillyspec/changes/archive/2026-10-20-stage-templates-retrofit/requirements.md#FR-03
最近确认：f5b89b761f7b562048b80f057db96b4d59275c71

## FR-auto-sillyspec-034 provenance ledger：两仓 decisions/unmapped 与 fr/unmapped 逐条记录（id、来源仓、所在文件、内容 hash、是否在另一仓存在、同仓重复数），落变更目录 JSON
变更：2026-11-02-knowledge-provenance
状态：active
摘要：条目守恒
场景正文：
- 场景：条目守恒 — Given 本仓 decisions/unmapped 74 条、fr/unmapped 210 条、平台 decisions/unmapped 308 条（按 `## D；When 生成 ledger；Then JSON 条目数与头计数一致（守恒断言随脚本执行）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-provenance/requirements.md#FR-01
最近确认：3f2421bd96c16584248c661b27e790c3ee948f5b

## FR-auto-sillyspec-035 分类：decisions 分 template-draft / real / duplicate-of-platform / unique；fr 分 duplicate-of-platform / unique，模板判定基于标题/理由的底稿模板特征
变更：2026-11-02-knowledge-provenance
状态：active
摘要：模板分层
场景正文：
- 场景：模板分层 — Given 本仓 74 条中 46 条为模板底稿；When 分类；Then template-draft 计数与实测对齐（差异如实记录在报告）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-provenance/requirements.md#FR-02
最近确认：3f2421bd96c16584248c661b27e790c3ee948f5b

## FR-auto-sillyspec-036 处置表：每条给出建议动作（draft 标记、归档裁剪、人工域映射候选）+ 理由，覆盖全部条目无遗漏
变更：2026-11-02-knowledge-provenance
状态：active
摘要：无遗漏
场景正文：
- 场景：无遗漏 — Given ledger 共 N 条；When 读报告处置表；Then 处置表条目数 = N（脚本断言）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-provenance/requirements.md#FR-03
最近确认：3f2421bd96c16584248c661b27e790c3ee948f5b

## FR-auto-sillyspec-037 零写入：不改任何知识文件；平台仓只读分析
变更：2026-11-02-knowledge-provenance
状态：active
摘要：执行前后 hash 一致
场景正文：
- 场景：执行前后 hash 一致 — Given 脚本执行；When 比较两仓 knowledge 目录前后 hash；Then 必须一致（零写入断言）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-provenance/requirements.md#FR-04
最近确认：3f2421bd96c16584248c661b27e790c3ee948f5b

## FR-auto-sillyspec-038 报告可审计：统计数字与审查实测对齐（或如实记录差异），落 4A-REPORT.md 随变更归档
变更：2026-11-02-knowledge-provenance
状态：active
摘要：数字对照
场景正文：
- 场景：数字对照 — Given 报告生成；When 人工对照审查实测；Then 关键计数一致或差异有解释（如实记录）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-provenance/requirements.md#FR-05
最近确认：3f2421bd96c16584248c661b27e790c3ee948f5b

## FR-auto-sillyspec-039 状态行：本仓 known-issues.md 53 条 heading 全部标注一行「- 状态：现行|已修复|已解决|已退役|观察|债务」（固定六值词表），放首段说明之后；heading/标题词/INDEX 全不动；判据=emoji+标题词+正文语义启发式，先出建议清单再落盘
变更：2026-11-02-knowledge-status-lines
状态：active
摘要：词表约束
场景正文：
- 场景：词表约束 — Given 某条建议状态不在六值词表；When 落盘；Then 拒绝写入（词表外值必须人工改判）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-status-lines/requirements.md#FR-01
最近确认：6c523fa826089a414853e8e4d5fe1d4deae08d5a

## FR-auto-sillyspec-040 平台 48 条：只出建议清单（heading→建议状态→判据）不写入
变更：2026-11-02-knowledge-status-lines
状态：active
摘要：跨仓零写
场景正文：
- 场景：跨仓零写 — Given 平台 known-issues.md；When 生成建议 输出清单文件；平台仓文件 hash 前后一致
全文：.sillyspec/changes/archive/2026-11-02-knowledge-status-lines/requirements.md#FR-02
最近确认：6c523fa826089a414853e8e4d5fe1d4deae08d5a

## FR-auto-sillyspec-041 decisions/unmapped 头注加一行「本池条目为检索面-only 停车场（语义等价 draft/exclude）」自描述（不加字段行）
变更：2026-11-02-knowledge-status-lines
状态：active
摘要：字段行不动
场景正文：
- 场景：字段行不动 — Given 条目已有「状态：implemented」字段行；When 本变更；Then 该行原样保留（仅头注加行）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-status-lines/requirements.md#FR-03
最近确认：6c523fa826089a414853e8e4d5fe1d4deae08d5a

## FR-auto-sillyspec-042 fr/unmapped 头注「残余 625 条」修正为实际（2 条）并更新治理注记
变更：2026-11-02-knowledge-status-lines
状态：active
摘要：数字与实测一致
场景正文：
- 场景：数字与实测一致 — Given fr/unmapped.md 当前段头数为 2；When 修正头注；Then 注记数字 = 2
全文：.sillyspec/changes/archive/2026-11-02-knowledge-status-lines/requirements.md#FR-04
最近确认：6c523fa826089a414853e8e4d5fe1d4deae08d5a

## FR-auto-sillyspec-043 验收：knowledge validate 零新增告警 + docs-check 零回归 + eval 六探针五面零回归 + 既有 knowledge-rank-denoise 测试绿（isResolvedRoute 不变性）
变更：2026-11-02-knowledge-status-lines
状态：active
摘要：isResolvedRoute 不变
场景正文：
- 场景：isResolvedRoute 不变 — Given 状态行落盘后；When 跑 test/knowledge-rank-denoise.test.mjs 与 eval；Then 全绿零回归（读取逻辑只看 INDEX，正文状态行零行为影响）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-status-lines/requirements.md#FR-05
最近确认：6c523fa826089a414853e8e4d5fe1d4deae08d5a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-knowledge-status-lines:flow:测试绑定FR-05
  tests: test/knowledge-rank-denoise.test.mjs「isResolvedRoute 不变性」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-knowledge-status-lines
  status: active

## FR-auto-sillyspec-044 测试：不适用——纯数据标注（验收靠 validate/docs-check/eval 零回归）
变更：2026-11-02-knowledge-status-lines
状态：active
摘要：不适用留痕
场景正文：
- 场景：不适用留痕 — Given AGENTS.md 规则「纯配置/文档不写测试」；When spec 填写；Then 测试绑定记「不适用：理由」
全文：.sillyspec/changes/archive/2026-11-02-knowledge-status-lines/requirements.md#FR-06
最近确认：6c523fa826089a414853e8e4d5fe1d4deae08d5a

## FR-auto-sillyspec-045 新增测试保证 templates/ 与 .claude/skills/ 无开发物料文件（CREATION-LOG/压力场景/测试脚本类命名）
变更：2026-11-04-shipped-hygiene-prompt-golden
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-shipped-hygiene-prompt-golden/requirements.md#FR-01
最近确认：06006e608647b6358658904dc77d4fc2d1b032e5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-shipped-hygiene-prompt-golden:flow:测试绑定FR-01
  tests: test/shipped-hygiene.test.mjs「交付面无开发物料（含负例夹具）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-shipped-hygiene-prompt-golden
  status: active

## FR-auto-sillyspec-046 新增测试对 10 个 stage definition 的步骤提示词序列做 sha256 金档比对，意外漂移红、显式再生成通道留痕
变更：2026-11-04-shipped-hygiene-prompt-golden
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-shipped-hygiene-prompt-golden/requirements.md#FR-02
最近确认：06006e608647b6358658904dc77d4fc2d1b032e5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-shipped-hygiene-prompt-golden:flow:测试绑定FR-02
  tests: test/prompt-golden.test.mjs「stage 提示词金档哈希比对（含篡改负例与再生成通道）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-shipped-hygiene-prompt-golden
  status: active

## FR-auto-sillyspec-047 新增测试全绿，既有回归面零破坏
变更：2026-11-04-shipped-hygiene-prompt-golden
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-shipped-hygiene-prompt-golden/requirements.md#FR-03
最近确认：06006e608647b6358658904dc77d4fc2d1b032e5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-shipped-hygiene-prompt-golden:flow:测试绑定FR-03
  tests: test/prompt-golden.test.mjs | test/shipped-hygiene.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-shipped-hygiene-prompt-golden
  status: active

## FR-auto-sillyspec-048 两个失败用例改为平台无关后，Windows 本地复跑全绿（fr-regress-cap 3/3、eval-knowledge-runner 39/39）
变更：2026-11-10-ci-platform-test-fixes
状态：active
摘要：主路径；边界——CI checkout 态
全文：.sillyspec/changes/archive/2026-11-10-ci-platform-test-fixes/requirements.md#FR-01
最近确认：df1e4108c26ce320b9764736b43125d1cda37c27

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-10-ci-platform-test-fixes:flow:测试绑定FR-01
  tests: test/eval-knowledge-runner.test.mjs「重复标签抛错（不静默覆盖）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-10-ci-platform-test-fixes
  status: active

## FR-auto-sillyspec-049 POSIX 形态输入行为正确——GitHub Actions test job 转绿
变更：2026-11-10-ci-platform-test-fixes
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-10-ci-platform-test-fixes/requirements.md#FR-02
最近确认：df1e4108c26ce320b9764736b43125d1cda37c27

## FR-auto-sillyspec-050 跨域迁移用例按域稳定语义重写——「@v2 声明新模块域」用例必须断言存量域优先（v2 仍在存量域就地升级：written 恰为 [{core.md, D-core-001@v2, supersede}]、目标新域文件不创建、core.md 无 v1 段且含 supersedes 注记），禁止再断言 2026-11-12 前的「蒸馏时跨域迁移」旧语义
变更：2026-11-20-decisions-lifecycle-stale-assertion
状态：active
摘要：v2 声明新模块域
场景正文：
- 场景：v2 声明新模块域 — 
全文：.sillyspec/changes/archive/2026-11-20-decisions-lifecycle-stale-assertion/requirements.md#FR-01
最近确认：172fdd866ee3cbf844456cddb5d8e0f4760fd4b7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-20-decisions-lifecycle-stale-assertion:flow:测试绑定FR-01
  tests: test/decisions-lifecycle.test.mjs「@v2 声明新模块域 → 域稳定优先：存量域就地升级不迁移（2026-11-12 R-03 语义）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-20-decisions-lifecycle-stale-assertion
  status: active

## FR-auto-sillyspec-051 存量域优先语义显式锁定——必须新增断言覆盖 redomain 治理场景形态（存量段在 unmapped 域、v2 声明业务域，蒸馏后仍落 unmapped 域），防止未来把域稳定语义反向改动而无人察觉
变更：2026-11-20-decisions-lifecycle-stale-assertion
状态：active
摘要：redomain 治理成果不被拉回
场景正文：
- 场景：redomain 治理成果不被拉回 — Given D-007@v1 存量段位于 decisions/unmapped.md（模拟已 redomain 治理的条目）、v2 声明「模块域：core」／When di
全文：.sillyspec/changes/archive/2026-11-20-decisions-lifecycle-stale-assertion/requirements.md#FR-02
最近确认：172fdd866ee3cbf844456cddb5d8e0f4760fd4b7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-20-decisions-lifecycle-stale-assertion:flow:测试绑定FR-02
  tests: test/decisions-lifecycle.test.mjs「存量段在 unmapped 域 + v2 声明业务域 → 仍落 unmapped（redomain 治理成果不被拉回）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-20-decisions-lifecycle-stale-assertion
  status: active

## FR-auto-sillyspec-052 回归面全绿与豁免清偿——test/decisions-lifecycle.test.mjs 必须 30 用例全绿；.sillyspec/local.yaml known_failures 中该用例的临时豁免行必须移除（豁免失配即暴露残留红）
变更：2026-11-20-decisions-lifecycle-stale-assertion
状态：active
摘要：全绿与豁免清理
场景正文：
- 场景：全绿与豁免清理 — Given 用例断言已对齐域稳定语义／When node --test test/decisions-lifecycle.test.mjs 与 收口实测门／Then 30/
全文：.sillyspec/changes/archive/2026-11-20-decisions-lifecycle-stale-assertion/requirements.md#FR-03
最近确认：172fdd866ee3cbf844456cddb5d8e0f4760fd4b7

## FR-auto-sillyspec-053 5 个漏交文件全部显式 pathspec 入库
变更：2026-12-01-land-leftover-archive-hint-adapt
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-land-leftover-archive-hint-adapt/requirements.md#FR-01
最近确认：e72b20b636fd3931ffa083dfa09897c91771f73a

## FR-auto-sillyspec-054 archive-commit-suggest-race ②②b③ 存量红 fixture 适配清偿
变更：2026-12-01-land-leftover-archive-hint-adapt
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-land-leftover-archive-hint-adapt/requirements.md#FR-02
最近确认：e72b20b636fd3931ffa083dfa09897c91771f73a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-01-land-leftover-archive-hint-adapt:flow:测试绑定FR-02
  tests: test/archive-commit-suggest-race.test.mjs「② runArchiveChain 真链正常形态：未落库态 🚨 + 命令原样执行 exit 0，rename 两侧都落地」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-01-land-leftover-archive-hint-adapt
  status: active

## FR-auto-sillyspec-055 三套件测试绿保持
变更：2026-12-01-land-leftover-archive-hint-adapt
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-land-leftover-archive-hint-adapt/requirements.md#FR-03
最近确认：e72b20b636fd3931ffa083dfa09897c91771f73a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-01-land-leftover-archive-hint-adapt:flow:测试绑定FR-03
  tests: test/flowdone-disposition-drift.test.mjs | test/input-teach-copyable.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-01-land-leftover-archive-hint-adapt
  status: active

## FR-auto-sillyspec-056 变更按 flow done 收口归档
变更：2026-12-01-land-leftover-archive-hint-adapt
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-land-leftover-archive-hint-adapt/requirements.md#FR-04
最近确认：e72b20b636fd3931ffa083dfa09897c91771f73a

## FR-auto-sillyspec-432cj4u1 P0-15 遗留测试断言与夹具按现行按需评审契约对齐且不弱化
变更：2026-12-31-fix-p0-15-legacy-tests-batch2
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-fix-p0-15-legacy-tests-batch2/requirements.md#FR-01
最近确认：a1f9e8e3b043b9cffcaae82ce848fdd01168476d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-fix-p0-15-legacy-tests-batch2:flow:测试绑定FR-01
  tests: test/master-lifecycle-e2e.test.mjs「E2E-11 真实 CLI（D-013@v1）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-fix-p0-15-legacy-tests-batch2
  status: active

## FR-auto-sillyspec-35e75qbm 四个目标测试文件相关用例全绿且 lint 通过
变更：2026-12-31-fix-p0-15-legacy-tests-batch2
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-31-fix-p0-15-legacy-tests-batch2/requirements.md#FR-02
最近确认：a1f9e8e3b043b9cffcaae82ce848fdd01168476d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-31-fix-p0-15-legacy-tests-batch2:flow:测试绑定FR-02
  tests: test/thin-empty-face-crosscheck.test.mjs「增量复审：resolved P1 + verdict PASS → 收口通过；open P1（显式 status）仍拦」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-31-fix-p0-15-legacy-tests-batch2
  status: active
