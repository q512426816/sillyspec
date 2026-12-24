---
author: sillyspec-fr-index
created_at: 2026-09-27T13:23:17.271Z
---

# FR 索引 — change-management

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/change-management.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-change-management-001 变更出生阶段 brainstorm
变更：2026-09-27-change-birth-stage-brainstorm
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 一个 SillySpec 项目库；When 任意路径新建变更行（progress.js initChange / _readOrInit 兜底建行 / db.js DDL 默认值）；Then changes.current_stage 出生值为 'brainstorm'（起步就是头脑风暴——scan 是 auxiliary 从不是主流程起点；disp
全文：.sillyspec/changes/archive/2026-09-27-change-birth-stage-brainstorm/requirements.md#FR-01
最近确认：a419b37670355b1bec7891eb34c3cb1850e5aace

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-change-birth-stage-brainstorm:flow:FR-01
  tests: test/change-birth-stage-brainstorm.test.mjs「--- 1. 出生阶段 = brainstorm ---」 | test/progress-get-change-stage.test.mjs「getChangeStage：未注册 → null；注册 → scan/active…」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-change-birth-stage-brainstorm
  status: active

## FR-change-management-002 存量出生默认行迁移
变更：2026-09-27-change-birth-stage-brainstorm
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 存量库存在旧出生默认行（active + current_stage='scan'，且 stages.scan='pending' 或根本没有 stages.s；When DB_SCHEMA_VERSION 7→8 戳失效触发 _createSchema 重跑；Then 该类行 current_stage 改写为 'brainstorm' 且 last_local_modified_ts 刷新（防平台 pull 静默导回旧值）
全文：.sillyspec/changes/archive/2026-09-27-change-birth-stage-brainstorm/requirements.md#FR-02
最近确认：a419b37670355b1bec7891eb34c3cb1850e5aace

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-change-birth-stage-brainstorm:flow:FR-02
  tests: test/change-birth-stage-brainstorm.test.mjs「--- 3. 存量迁移：三类行各得其所 ---」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-change-birth-stage-brainstorm
  status: active

## FR-change-management-003 真在跑 scan 的行不动
变更：2026-09-27-change-birth-stage-brainstorm
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 存量行的 scan 阶段状态为 in-progress（setStage('scan') 置位，真在跑项目扫描）；When v8 迁移执行；Then 该类行 current_stage 保持 'scan' 不被改写
全文：.sillyspec/changes/archive/2026-09-27-change-birth-stage-brainstorm/requirements.md#FR-03
最近确认：a419b37670355b1bec7891eb34c3cb1850e5aace

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-change-birth-stage-brainstorm:flow:FR-03
  tests: test/change-birth-stage-brainstorm.test.mjs「--- 3. 存量迁移」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-change-birth-stage-brainstorm
  status: active

## FR-change-management-004 已跑完/已归档/主流程行不动
变更：2026-09-27-change-birth-stage-brainstorm
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 存量行 stages.scan='completed'（已跑完的辅助容器）、status='archived'（历史行）、或 current_stage 非 s；When v8 迁移执行；Then 该类行一律不受迁移影响
全文：.sillyspec/changes/archive/2026-09-27-change-birth-stage-brainstorm/requirements.md#FR-04
最近确认：a419b37670355b1bec7891eb34c3cb1850e5aace

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-change-birth-stage-brainstorm:flow:FR-04
  tests: test/change-birth-stage-brainstorm.test.mjs「--- 3. 存量迁移」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-change-birth-stage-brainstorm
  status: active

## FR-change-management-005 迁移幂等可重入 + 版本四处一致
变更：2026-09-27-change-birth-stage-brainstorm
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 迁移已执行过的库；When 再次触发 _createSchema（删戳/再失配）；Then 改写值与脏度戳均不变（条件不再命中）；DB_SCHEMA_VERSION / project DDL DEFAULT / shared.js CURRENT_V
全文：.sillyspec/changes/archive/2026-09-27-change-birth-stage-brainstorm/requirements.md#FR-05
最近确认：a419b37670355b1bec7891eb34c3cb1850e5aace

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-change-birth-stage-brainstorm:flow:FR-05
  tests: test/change-birth-stage-brainstorm.test.mjs「--- 4. 幂等：迁移重跑零效果 ---」 | test/platform-sync-schema.test.mjs「--- 1. 版本号四处一致（v8 bump）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-change-birth-stage-brainstorm
  status: active

## FR-change-management-006 阶段转换契约出生未入门态
变更：2026-09-27-change-birth-stage-brainstorm
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 变更 current_stage='brainstorm' 且 brainstorm 阶段 pending/无 stages 行（出生未入门态）；When run 任意主流程阶段或 archive（thin/quick 归档、backfill、complete-step 直 run 路径）；Then 转换放行（等价旧 scan auxiliary 出生语义）；真在 brainstorm 中（in-progress/completed）→ archive 仍拒
全文：.sillyspec/changes/archive/2026-09-27-change-birth-stage-brainstorm/requirements.md#FR-06
最近确认：a419b37670355b1bec7891eb34c3cb1850e5aace

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-change-birth-stage-brainstorm:flow:FR-06
  tests: test/archive-delta.test.mjs | test/change-birth-stage-brainstorm.test.mjs「--- 5. checkTransition：出生未入门态」 | test/run-complete-step-archive.test.mjs | test/run-complete-step-execute-batch.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-change-birth-stage-brainstorm
  status: active

## FR-change-management-007 design 清单用段头「## <注册key> 仓变更」（可含编号前缀与括号备注后缀）时 parseFileChangeListDetailed 解析出该段条目且带 repo 标注——节不再被 h2 段头截断，段头前主仓条目照常解析
变更：2026-10-13-h2-repo-heading-parse
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-h2-repo-heading-parse/requirements.md#FR-01
最近确认：726c3a45aca84000a79a93cf66a68d4500b7d363

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-h2-repo-heading-parse:flow:测试绑定FR-01
  tests: test/change-list-repo-heading.test.mjs「h2 段头解析出条目带 repo（含编号前缀/括号备注）+ 段头前主仓条目照常」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-h2-repo-heading-parse
  status: active

## FR-change-management-008 段头 key 未注册（含 main）时条目归主仓（repo=null，fail-closed 同既有口径）；非段头的 ## 章节标题仍截断「文件变更清单」节（既有行为零回归）
变更：2026-10-13-h2-repo-heading-parse
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-h2-repo-heading-parse/requirements.md#FR-02
最近确认：726c3a45aca84000a79a93cf66a68d4500b7d363

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-h2-repo-heading-parse:flow:测试绑定FR-02
  tests: test/change-list-repo-heading.test.mjs「未注册 key（含 main）归主仓 + 非段头 ## 章节仍截断节」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-h2-repo-heading-parse
  status: active

## FR-change-management-009 「### <key> 子段」与「cross-repo:<key>: 前缀」两既有形态行为不变（cross-repo-patch-freeze 既有断言全绿）
变更：2026-10-13-h2-repo-heading-parse
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-h2-repo-heading-parse/requirements.md#FR-03
最近确认：726c3a45aca84000a79a93cf66a68d4500b7d363

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-h2-repo-heading-parse:flow:测试绑定FR-03
  tests: test/cross-repo-patch-freeze.test.mjs「既有 ### 子段/cross-repo: 前缀断言全绿（零改动回归锚）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-h2-repo-heading-parse
  status: active

## FR-change-management-010 REPO_SECTION_HEADER_RE 单一源：定义上移 change-list.js 导出、plan-postcheck 改 import 同一符号（design-coverage/design-facts 既有断言零改动全绿）
变更：2026-10-13-h2-repo-heading-parse
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-h2-repo-heading-parse/requirements.md#FR-04
最近确认：726c3a45aca84000a79a93cf66a68d4500b7d363

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-h2-repo-heading-parse:flow:测试绑定FR-04
  tests: test/change-list-repo-heading.test.mjs「FR-04 单一源守卫：定义唯一在 change-list，plan-postcheck 仅 import」 | test/design-coverage.test.mjs | test/design-facts.test.mjs「RE 上移后 plan-postcheck 消费面零改动全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-h2-repo-heading-parse
  status: active

## FR-change-management-011 thin 空面 e2e：空冻结面 + 清单用「## libx 仓变更」段头 → 走纯跨仓规范标注路径（advisory 不阻断），不再误触未标注阻断
变更：2026-10-13-h2-repo-heading-parse
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-h2-repo-heading-parse/requirements.md#FR-05
最近确认：726c3a45aca84000a79a93cf66a68d4500b7d363

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-h2-repo-heading-parse:flow:测试绑定FR-05
  tests: test/thin-empty-face-crosscheck.test.mjs「空面 + ## libx 仓变更 段头 → 纯跨仓标注 advisory 不阻断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-h2-repo-heading-parse
  status: active

## FR-change-management-012 design 清单行「路径加括号注记」全半角形态剥除：列表项与表格 cell 双形态解析出干净路径，含角色前缀与未闭合残片形态
变更：2026-10-13-declared-paren-strip
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-declared-paren-strip/requirements.md#FR-01
最近确认：badabe76c76ed3ab4005d51310ea8fcc122e952f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-declared-paren-strip:flow:测试绑定FR-01
  tests: test/change-list-paren-strip.test.mjs「括号注记剥除三层用例组（解析/兜底/合并/e2e）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-declared-paren-strip
  status: active

## FR-change-management-013 normalizePath 兜底剥未闭合尾括号残片，闭合剥既有行为零回归，既有 change-list 测试零改动全绿
变更：2026-10-13-declared-paren-strip
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-declared-paren-strip/requirements.md#FR-02
最近确认：badabe76c76ed3ab4005d51310ea8fcc122e952f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-declared-paren-strip:flow:测试绑定FR-02
  tests: test/change-list-paren-strip.test.mjs「括号注记剥除三层用例组（解析/兜底/合并/e2e）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-declared-paren-strip
  status: active

## FR-change-management-014 快照对账兜底合并：declared 污染行剥残片后与实际行同路径时合并单行、verdict 为 planned、totals.files 按唯一路径计
变更：2026-10-13-declared-paren-strip
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-declared-paren-strip/requirements.md#FR-03
最近确认：badabe76c76ed3ab4005d51310ea8fcc122e952f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-declared-paren-strip:flow:测试绑定FR-03
  tests: test/change-list-paren-strip.test.mjs「括号注记剥除三层用例组（解析/兜底/合并/e2e）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-declared-paren-strip
  status: active

## FR-change-management-015 incidental 顺带修复嗅探不回归；冒号描述与双尾注两既有剥除形态不回归
变更：2026-10-13-declared-paren-strip
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-declared-paren-strip/requirements.md#FR-04
最近确认：badabe76c76ed3ab4005d51310ea8fcc122e952f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-declared-paren-strip:flow:测试绑定FR-04
  tests: test/change-list-paren-strip.test.mjs「括号注记剥除三层用例组（解析/兜底/合并/e2e）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-declared-paren-strip
  status: active

## FR-change-management-016 存量归档件零回填；e2e：污染写法清单的变更收口后 scopeAudit 出单行干净路径
变更：2026-10-13-declared-paren-strip
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-declared-paren-strip/requirements.md#FR-05
最近确认：badabe76c76ed3ab4005d51310ea8fcc122e952f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-declared-paren-strip:flow:测试绑定FR-05
  tests: test/change-list-paren-strip.test.mjs「括号注记剥除三层用例组（解析/兜底/合并/e2e）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-declared-paren-strip
  status: active

## FR-change-management-017 design.md 用一级标题「# 文件变更清单」时 parseFileChangeList 能解析出表格路径
变更：2026-11-28-design-file-list-h1-heading
状态：active
摘要：一级标题；四级及以下标题
场景正文：
- 场景：一级标题 — Given design.md 含 `# 文件变更清单` 与合法三列表格；；When 调用 `parseFileChangeList`；；Then 返回表格中的全部路径（与写成 `##` 时结果相同）。
- 场景：四级及以下标题 — Given design.md 含 `#### 文件变更清单`；；When 调用 `parseFileChangeList`；；Then 同样解析出路径（标题层级不再影响识别）。
全文：.sillyspec/changes/archive/2026-11-28-design-file-list-h1-heading/requirements.md#FR-01
最近确认：661d2194f31bbcdc7f9b0b4fdd1dc7591af0a1f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-design-file-list-h1-heading:flow:测试绑定FR-01
  tests: test/change-list-heading-level.test.mjs「一级标题解析」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-design-file-list-h1-heading
  status: active

## FR-change-management-018 清单节存在但解析为空时 flow verify-drafts 报错并提示标题层级与表头要求
变更：2026-11-28-design-file-list-h1-heading
状态：active
摘要：节在但表格非法；未写清单节
场景正文：
- 场景：节在但表格非法 — Given design.md 有 `## 文件变更清单` 但表格只有一列或没有路径列；；When 运行 `flow verify-drafts`；；Then 输出含清单节格式要求的 violation，按未通过处理。
- 场景：未写清单节 — Given design.md 完全没有清单节；；When 运行 `flow verify-drafts`；；Then 不新增任何与清单相关的 violation（存量变更零回归）。
全文：.sillyspec/changes/archive/2026-11-28-design-file-list-h1-heading/requirements.md#FR-02
最近确认：661d2194f31bbcdc7f9b0b4fdd1dc7591af0a1f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-design-file-list-h1-heading:flow:测试绑定FR-02
  tests: test/change-list-heading-level.test.mjs「verify-drafts 兜底：节在但表格非法」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-design-file-list-h1-heading
  status: active

## FR-change-management-019 2~6 级标题解析结果与现有一致
变更：2026-11-28-design-file-list-h1-heading
状态：active
摘要：既有形态零回归
场景正文：
- 场景：既有形态零回归 — Given 既有 change-list 测试覆盖的全部 design 形态；；When 运行既有测试套件；；Then 全部通过，无新增失败。
全文：.sillyspec/changes/archive/2026-11-28-design-file-list-h1-heading/requirements.md#FR-03
最近确认：661d2194f31bbcdc7f9b0b4fdd1dc7591af0a1f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-design-file-list-h1-heading:flow:测试绑定FR-03
  tests: test/change-list-operation.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-design-file-list-h1-heading
  status: active

## FR-change-management-020 新增单测通过且既有 change-list/flow-draft 测试不回归
变更：2026-11-28-design-file-list-h1-heading
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 实现完成；；When 运行上述测试文件；；Then 全部通过。
全文：.sillyspec/changes/archive/2026-11-28-design-file-list-h1-heading/requirements.md#FR-04
最近确认：661d2194f31bbcdc7f9b0b4fdd1dc7591af0a1f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-design-file-list-h1-heading:flow:测试绑定FR-04
  tests: test/change-list-heading-level.test.mjs | test/flow-draft.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-design-file-list-h1-heading
  status: active

## FR-change-management-021 语法检查改并发池（cpu-1，上限 8），失败码聚合
变更：2026-11-30-lint-parallel
状态：active
摘要：并发
场景正文：
- 场景：并发 — Given 1153 个 JS 文件；When 运行 lint；Then 并发完成、任一语法失败 exit 1 并列出全部失败文件
全文：.sillyspec/changes/archive/2026-11-30-lint-parallel/requirements.md#FR-01
最近确认：51ad4997a860e82817943c77689006353705fe3c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-lint-parallel:flow:测试绑定FR-01
  tests: test/lint-parallel.test.mjs「源码契约：并发池 spawn + tokenSets 判定（无串行 loop / 无逐符号正则）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-lint-parallel
  status: active

## FR-change-management-022 导出扫描改一次 token 集合判定（替代逐符号新建正则）
变更：2026-11-30-lint-parallel
状态：active
摘要：死码检测
场景正文：
- 场景：死码检测 — Given src 符号导出；When 扫描引用；Then 语义不变（其余文件零引用即报），复杂度 O(符号×文件)
全文：.sillyspec/changes/archive/2026-11-30-lint-parallel/requirements.md#FR-02
最近确认：51ad4997a860e82817943c77689006353705fe3c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-lint-parallel:flow:测试绑定FR-02
  tests: test/lint-parallel.test.mjs「源码契约：并发池 spawn + tokenSets 判定（无串行 loop / 无逐符号正则）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-lint-parallel
  status: active

## FR-change-management-023 本机单次 <120s，退出语义不变；新增回归并跑绿
变更：2026-11-30-lint-parallel
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/lint-parallel.test.mjs；When 运行；Then 契约通过且 lint exit 0、<120s
全文：.sillyspec/changes/archive/2026-11-30-lint-parallel/requirements.md#FR-03
最近确认：51ad4997a860e82817943c77689006353705fe3c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-lint-parallel:flow:测试绑定FR-03
  tests: test/lint-parallel.test.mjs「实际运行：lint 全绿且单次 <120s（旧串行 124s）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-lint-parallel
  status: active

## FR-change-management-024 task-review-retire 测试的 verify 分支删除
变更：2026-11-30-verify-retire-test-debt
状态：active
摘要：verify 分支删除后跑绿
全文：.sillyspec/changes/archive/2026-11-30-verify-retire-test-debt/requirements.md#FR-01
最近确认：6568a3cf5ace86b37c5c3137378f81ff9e0962e7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-verify-retire-test-debt:flow:测试绑定FR-01
  tests: test/task-review-retire.test.mjs「③ 勾选迁移文案钉（手动勾选语义在场，旧自动勾选条款退役）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-verify-retire-test-debt
  status: active

## FR-change-management-025 task-truth-unify 测试的 verifyDef 依赖删除
变更：2026-11-30-verify-retire-test-debt
状态：active
摘要：verifyDef 依赖删除后跑绿
全文：.sillyspec/changes/archive/2026-11-30-verify-retire-test-debt/requirements.md#FR-02
最近确认：6568a3cf5ace86b37c5c3137378f81ff9e0962e7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-verify-retire-test-debt:flow:测试绑定FR-02
  tests: test/task-truth-unify.test.mjs「prompt 契约：勾选回归 agent 手动（2026-09-26 Task Review 退役），旧 CLI 单写者声明退役」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-verify-retire-test-debt
  status: active

## FR-change-management-026 verify-gate-restrictfiles 孤儿测试文件删除
变更：2026-11-30-verify-retire-test-debt
状态：active
摘要：删除孤儿文件
全文：.sillyspec/changes/archive/2026-11-30-verify-retire-test-debt/requirements.md#FR-03
最近确认：6568a3cf5ace86b37c5c3137378f81ff9e0962e7

## FR-change-management-027 test/ 下 stages/verify 引用零命中
变更：2026-11-30-verify-retire-test-debt
状态：active
摘要：grep 零命中验证
全文：.sillyspec/changes/archive/2026-11-30-verify-retire-test-debt/requirements.md#FR-04
最近确认：6568a3cf5ace86b37c5c3137378f81ff9e0962e7

## FR-change-management-028 .sillyspec/projects/ 仅剩 sillyspec.yaml
变更：2026-12-01-knowledge-decontam
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-knowledge-decontam/requirements.md#FR-01
最近确认：e41413e87f24f707211aff48330c8353c8861981

## FR-change-management-029 .sillyspec/docs/ 仅剩 sillyspec/ 目录，文件数与清理前一致（63）
变更：2026-12-01-knowledge-decontam
状态：active
摘要：主路径；M 状态文件
全文：.sillyspec/changes/archive/2026-12-01-knowledge-decontam/requirements.md#FR-02
最近确认：e41413e87f24f707211aff48330c8353c8861981

## FR-change-management-030 knowledge/decisions 不再含 backend/frontend/sillyhub-daemon/admin/auth/workspace 等平台域文件，knowledge/fr 同理（36 份平台域文件清零）
变更：2026-12-01-knowledge-decontam
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-knowledge-decontam/requirements.md#FR-03
最近确认：e41413e87f24f707211aff48330c8353c8861981

## FR-change-management-031 knowledge validate 零 error；knowledge graph summary 的 project 节点 = 1
变更：2026-12-01-knowledge-decontam
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-knowledge-decontam/requirements.md#FR-04
最近确认：e41413e87f24f707211aff48330c8353c8861981

## FR-change-management-032 local.yaml 不含 test_knowledge_search.py / page.test.tsx 等平台仓 known_failures
变更：2026-12-01-knowledge-decontam
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-knowledge-decontam/requirements.md#FR-05
最近确认：e41413e87f24f707211aff48330c8353c8861981

## FR-change-management-033 删除前散落在平台域文件中的本仓条目（deploy-skill / change-events-r11 等）已迁出到本仓域，不随文件丢失
变更：2026-12-01-knowledge-decontam
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-knowledge-decontam/requirements.md#FR-06
最近确认：e41413e87f24f707211aff48330c8353c8861981

## FR-change-management-034 knowledge/conventions.md 与 knowledge/patterns.md 替换为空骨架（用户裁决 2026-12-01）
变更：2026-12-01-knowledge-decontam
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-01-knowledge-decontam/requirements.md#FR-07
最近确认：e41413e87f24f707211aff48330c8353c8861981

## FR-change-management-035 test/design-coverage.test.mjs 全绿，含纯模块文档清单自查通过与无合法路径仍报两臂新测
变更：2026-12-02-land-two-pitfall-fixes
状态：active
摘要：纯模块文档变更自查
全文：.sillyspec/changes/archive/2026-12-02-land-two-pitfall-fixes/requirements.md#FR-01
最近确认：e18122d2e178fd2bfb9d50450cceb8698b236258

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-land-two-pitfall-fixes:flow:测试绑定FR-01
  tests: test/design-coverage.test.mjs「纯模块文档清单自查通过与无合法路径仍报两臂」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-land-two-pitfall-fixes
  status: active

## FR-change-management-036 test/contract-reconcile.test.mjs 全绿，含路径截断与全签名逐字命中两形态及真不存在路径负例
变更：2026-12-02-land-two-pitfall-fixes
状态：active
摘要：@path 后紧跟中文注记
全文：.sillyspec/changes/archive/2026-12-02-land-two-pitfall-fixes/requirements.md#FR-02
最近确认：e18122d2e178fd2bfb9d50450cceb8698b236258

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-land-two-pitfall-fixes:flow:测试绑定FR-02
  tests: test/contract-reconcile.test.mjs「@path 全角注记截断与负例」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-land-two-pitfall-fixes
  status: active

## FR-change-management-037 test/autocheck-review-change-stamp.test.mjs 四例全绿
变更：2026-12-02-land-two-pitfall-fixes
状态：active
摘要：四例回归
全文：.sillyspec/changes/archive/2026-12-02-land-two-pitfall-fixes/requirements.md#FR-03
最近确认：e18122d2e178fd2bfb9d50450cceb8698b236258

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-land-two-pitfall-fixes:flow:测试绑定FR-03
  tests: test/autocheck-review-change-stamp.test.mjs「marker fail-closed／change 戳拒用／存量兼容／非 execute no-op」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-land-two-pitfall-fixes
  status: active

## FR-change-management-038 node test/check-syntax.mjs 检查通过，未引用导出零新增
变更：2026-12-02-land-two-pitfall-fixes
状态：active
摘要：语法与导出面
全文：.sillyspec/changes/archive/2026-12-02-land-two-pitfall-fixes/requirements.md#FR-04
最近确认：e18122d2e178fd2bfb9d50450cceb8698b236258

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-land-two-pitfall-fixes:flow:测试绑定FR-04
  tests: test/autocheck-review-change-stamp.test.mjs「套件运行即覆盖语法与导出面（node --test exit 0）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-land-two-pitfall-fixes
  status: active

## FR-change-management-039 既有测试零回归
变更：2026-12-02-land-two-pitfall-fixes
状态：active
摘要：相关面复跑
全文：.sillyspec/changes/archive/2026-12-02-land-two-pitfall-fixes/requirements.md#FR-05
最近确认：e18122d2e178fd2bfb9d50450cceb8698b236258

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-land-two-pitfall-fixes:flow:测试绑定FR-05
  tests: test/design-coverage.test.mjs「套件复跑零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-land-two-pitfall-fixes
  status: active

## FR-change-management-040 `micro_anchor.scope` 成为 Micro 的有效声明范围——预检、冻结、dirty 门、漂移检测、交付锚定、夹带 advisory、own/foreign 声明集消费同一解析函数 `resolveDeclaredDeliveryFace`（design 清单 ∪ micro scope）；非 micro 变更输出与原 design 清单解析逐字相等；无 scope 时声明面仍为空、fail-closed 保守策略逐字不变
变更：2026-12-24-micro-scope-delivery-governance
状态：active
摘要：（无场景名）
依据决策：D-001@v1、D-004@v2、D-008@v1、D-011@v1
全文：.sillyspec/changes/archive/2026-12-24-micro-scope-delivery-governance/requirements.md#FR-01
最近确认：d19804b2

## FR-change-management-041 范围外 dirty 自动 advisory——scope 非空且交付 dirty 文件不在 scope 内时进 `dirtyOutsideFace`，不进 `dirtyWarned`、不触发阻断、不写 `accept_dirty_gap` / `dirty-gap-anchors.json`，归档目录不含范围外文件名清单；2 文件交付 + 115 范围外 dirty 一次 `flow done` 归档且保持 `mode: micro`
变更：2026-12-24-micro-scope-delivery-governance
状态：active
摘要：（无场景名）
依据决策：D-002@v1、D-006@v1、D-008@v1
全文：.sillyspec/changes/archive/2026-12-24-micro-scope-delivery-governance/requirements.md#FR-02
最近确认：d19804b2

## FR-change-management-042 声明面匹配语义收敛为 pathMatches 去 glob——精确相等 ∪ 尾斜杠目录前缀 ∪ 双向无尾斜杠目录前缀（`src` 匹配 `src/a.js`），glob 字符不参与 dirty 门与升档 `out_of_scope` 判定；`collectFreezeFiles.inFace` 与 `evaluateMicroEscalation` 共用 `scopeEntryMatches`；micro 目录 scope 升档回填 design 清单（`src/` 经 normalizePath 剥成 `src`）后目录语义保留，Micro→v3 贯通重新解析范围内 dirty 仍判面内；`pathMatches` 不改（其目录条目匹配为既有行为，追加钉测试防退化）
变更：2026-12-24-micro-scope-delivery-governance
状态：active
摘要：（无场景名）
依据决策：D-004@v2、D-008@v1
全文：.sillyspec/changes/archive/2026-12-24-micro-scope-delivery-governance/requirements.md#FR-03
最近确认：d19804b2

## FR-change-management-043 实际交付越界在实测前自动升档——micro ledger 分支内（`runVerifyPlan` 之前）的专属预检对 scope 非空的变更计算 `freeze.files` 中不匹配 scope 的文件集，非空 → 渲染层调用 `escalateToV3` 并 exit 1；验证脚本零执行（独立计数器）、flow-state 含 `escalated_from_micro` 且无 `mode`、不归档、stderr 不含普通轻量验收门渲染；越界文件不静默丢弃；出路文案仅「升档不可逆，范围修正在 v3 design 清单进行」，不含编辑 micro_anchor.scope 的无效指引
变更：2026-12-24-micro-scope-delivery-governance
状态：active
摘要：（无场景名）
依据决策：D-003@v1、D-012@v1、D-008@v1
全文：.sillyspec/changes/archive/2026-12-24-micro-scope-delivery-governance/requirements.md#FR-04
最近确认：d19804b2

## FR-change-management-044 保护面不变——scope 内 dirty 未提交修改照拦且 finding 只列面内文件；同文件他侧未提交 hunk 不混入冻结补丁（显式 `--accept-dirty-gap` 处置后补丁重放 == 已提交内容）；ownership foreign/ambiguous 分流、`--accept-dirty-gap` / `--freeze-dirty` 默认值与语义零变化
变更：2026-12-24-micro-scope-delivery-governance
状态：active
摘要：（无场景名）
依据决策：D-006@v1、D-008@v1、D-011@v1
全文：.sillyspec/changes/archive/2026-12-24-micro-scope-delivery-governance/requirements.md#FR-05
最近确认：d19804b2

## FR-change-management-045 归属快照单次解析与四分量漂移失效——`collectCloseoutPreflight` 接收顶部快照不再自解析；冻结计算前比对 `{ head（实时 rev-parse）, statusSha, contentSha（交付 dirty 文件 worktree 内容 + index blob）, claimsSig（归属证据文件） }`，全部一致复用、任一漂移重解析 1 次并留痕；重解析后的新快照供签收覆盖判定——已签收文件在实测窗口内再改须重新进缺口而非被历史签收免拦；同一次 flow done 内确定性注入（改已签收文件 / 改 staged / 新增提交保持 clean）三变体均触发重解析；有预检签名的路径无漂移恰 1 次归属解析；无预检签名（预检异常/签名不可得）时冻结前保守重解析 1 次并留痕（防御分支；head 漂移在现实链路先触发验证证据 meta_drift 失效重跑，D-016）；patch 已 done 且未重冻结的幂等跳过路径不重解析
变更：2026-12-24-micro-scope-delivery-governance
状态：active
摘要：（无场景名）
依据决策：D-005@v2、D-012@v1、D-008@v1
全文：.sillyspec/changes/archive/2026-12-24-micro-scope-delivery-governance/requirements.md#FR-06
最近确认：d19804b2

## FR-change-management-046 真实 CLI 回归与度量——场景：115 范围外 dirty 一次归档 / 范围内冲突（含 UU）零实测阻断 / 越界零实测升档 / 同文件他侧 hunk 不混入 / 目录 scope own 优先 / 干净基线重放一致 / 无 scope 保守 / 同进程注入漂移三变体 / 断点续跑漂移 / Micro→v3 贯通；关联仓两案例真实 `-U0` 补丁在隔离临时仓重放（完整两文件 scope 成功路径 + 原始声明范围对照：案例一原始单文件 scope → 零实测升档不归档，案例二历史 v3 形态 + 115 范围外 → 一次归档）；四项度量（墙钟耗时 / `GIT_TRACE2_EVENT` start 事件数 / 验证脚本独立 hits 计数 / 归档目录字节，验证执行次数以独立计数器为准）；正式测试自包含不依赖关联仓；独立实测证据落 `replay-evidence.md`；`cli-entry.md` 与 `core-engine.md` 消费面接线段同步
变更：2026-12-24-micro-scope-delivery-governance
状态：active
摘要：（无场景名）
依据决策：D-013@v1、D-007@v1、D-008@v1
全文：.sillyspec/changes/archive/2026-12-24-micro-scope-delivery-governance/requirements.md#FR-07
最近确认：d19804b2
