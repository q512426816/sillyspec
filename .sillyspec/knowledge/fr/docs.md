---
author: sillyspec-fr-index
created_at: 2026-10-15T09:21:13.934Z
---

# FR 索引 — docs

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/docs.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-docs-001 需求确认清单逐条带来源标记（用户原话/agent 推断两态），未确认过的推断点不得混入已确认清单
变更：2026-10-15-brainstorm-interaction-refine
状态：active
摘要：清单标注两态；旧口径已替换
全文：.sillyspec/changes/archive/2026-10-15-brainstorm-interaction-refine/requirements.md#FR-01
最近确认：8a79c702fefe2eb25c222e6c7155d7e8cc7ff90f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-brainstorm-interaction-refine:flow:测试绑定FR-01
  tests: test/brainstorm-interaction-refine.test.mjs「FR-01 来源标记两态」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-brainstorm-interaction-refine
  status: active

## FR-docs-002 对话式探索支持分块回放：每轮输出含 200-300 字回放块（猜测标为猜测）+ 一句「哪里不对或漏了什么」，步骤保持 repeatableWait 语义
变更：2026-10-15-brainstorm-interaction-refine
状态：active
摘要：分块回放交替；重复进入仍带回放
全文：.sillyspec/changes/archive/2026-10-15-brainstorm-interaction-refine/requirements.md#FR-02
最近确认：8a79c702fefe2eb25c222e6c7155d7e8cc7ff90f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-brainstorm-interaction-refine:flow:测试绑定FR-02
  tests: test/brainstorm-interaction-refine.test.mjs「FR-02 分块回放」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-brainstorm-interaction-refine
  status: active

## FR-docs-003 进入「提出 2-3 种方案」前：P1/P2 未决项为 0 或已记录为「我的判断」落 decisions.md
变更：2026-10-15-brainstorm-interaction-refine
状态：active
摘要：三分规则在场；收尾不再追问
全文：.sillyspec/changes/archive/2026-10-15-brainstorm-interaction-refine/requirements.md#FR-03
最近确认：8a79c702fefe2eb25c222e6c7155d7e8cc7ff90f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-brainstorm-interaction-refine:flow:测试绑定FR-03
  tests: test/brainstorm-interaction-refine.test.mjs「FR-03 Grill 出口三分」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-brainstorm-interaction-refine
  status: active

## FR-docs-004 分段展示设计输出含「我替你做的决定」节，条目来源为 decisions.md 中 source≠user 的条目
变更：2026-10-15-brainstorm-interaction-refine
状态：active
摘要：决策节在场；不冲销既有必填项
全文：.sillyspec/changes/archive/2026-10-15-brainstorm-interaction-refine/requirements.md#FR-04
最近确认：8a79c702fefe2eb25c222e6c7155d7e8cc7ff90f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-brainstorm-interaction-refine:flow:测试绑定FR-04
  tests: test/brainstorm-interaction-refine.test.mjs「FR-04 我替你做的决定」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-brainstorm-interaction-refine
  status: active

## FR-docs-005 Design Grill 子代理派发 prompt 含实现者视角四要素（真身份/联系不到作者/只报猜错会出事的必须被回答项/显式跳过项与 nothing important left 出口），主代理回收后分三堆处理
变更：2026-10-15-brainstorm-interaction-refine
状态：active
摘要：子代理四要素在场；三堆分拣与指出口；gate 契约不变
全文：.sillyspec/changes/archive/2026-10-15-brainstorm-interaction-refine/requirements.md#FR-05
最近确认：8a79c702fefe2eb25c222e6c7155d7e8cc7ff90f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-brainstorm-interaction-refine:flow:测试绑定FR-05
  tests: test/brainstorm-interaction-refine.test.mjs「FR-05 实现者视角四要素与三堆分拣」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-brainstorm-interaction-refine
  status: active

## FR-docs-006 brainstorm 阶段 prompt 含自欺逃逸口对照表（三条：够清晰、太简单、用户说听起来不错）
变更：2026-10-15-brainstorm-interaction-refine
状态：active
摘要：三条对照在场
全文：.sillyspec/changes/archive/2026-10-15-brainstorm-interaction-refine/requirements.md#FR-06
最近确认：8a79c702fefe2eb25c222e6c7155d7e8cc7ff90f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-brainstorm-interaction-refine:flow:测试绑定FR-06
  tests: test/brainstorm-interaction-refine.test.mjs「FR-06 自欺逃逸口表」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-brainstorm-interaction-refine
  status: active

## FR-docs-007 发现规模超出当前档位时当场说明并给出升级建议（不改客观定价机制）
变更：2026-10-15-brainstorm-interaction-refine
状态：active
摘要：主动说明约束在场；定价机制不被绕过
全文：.sillyspec/changes/archive/2026-10-15-brainstorm-interaction-refine/requirements.md#FR-07
最近确认：8a79c702fefe2eb25c222e6c7155d7e8cc7ff90f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-brainstorm-interaction-refine:flow:测试绑定FR-07
  tests: test/brainstorm-interaction-refine.test.mjs「FR-07 规模超档说明」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-brainstorm-interaction-refine
  status: active

## FR-docs-008 变更自身测试面跑绿（node --test 相关用例），lint 通过
变更：2026-10-15-brainstorm-interaction-refine
状态：active
摘要：新测试覆盖七条 FR；既有面零回归
全文：.sillyspec/changes/archive/2026-10-15-brainstorm-interaction-refine/requirements.md#FR-08
最近确认：8a79c702fefe2eb25c222e6c7155d7e8cc7ff90f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-brainstorm-interaction-refine:flow:测试绑定FR-08
  tests: test/brainstorm-interaction-refine.test.mjs「FR-01~07 全部用例 + 既有 brainstorm 测试绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-brainstorm-interaction-refine
  status: active

## FR-docs-009 local.yaml ui_prototype 段解析（必须）
变更：2026-10-15-ui-proto-form-config
状态：active
摘要：主路径——豁免登记；边界——豁免缺裁决字段
场景正文：
- 场景：主路径——豁免登记 — Given local.yaml 含 `ui_prototype: { form: single-html, ruling: { by, at, reason } }`；When readUiPrototypeForm(specBase)；Then registered=true、form='single-html'、rulingComplete=true。
- 场景：边界——豁免缺裁决字段 — Given form=single-html 而 ruling 缺 reason；Then rulingComplete=false（消费方须响警告——静默漂移禁止）。
全文：.sillyspec/changes/archive/2026-10-15-ui-proto-form-config/requirements.md#FR-01
最近确认：e5c97358455a9a91d268be95d4d7c48ef4c75e52

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-ui-proto-form-config:flow:测试绑定FR-01
  tests: test/ui-prototype-form.test.mjs「readUiPrototypeForm 五态解析」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-ui-proto-form-config
  status: active

## FR-docs-010 多仓 override 按触达路径优先（必须）
变更：2026-10-15-ui-proto-form-config
状态：active
摘要：主路径——三仓变更
场景正文：
- 场景：主路径——三仓变更 — Given repos 注册 subgrid/spdemo 两子仓且各有 override，触达路径落在 spdemo 下；Then spdemo 的 override 生效，未触达 subgrid 不并列。
全文：.sillyspec/changes/archive/2026-10-15-ui-proto-form-config/requirements.md#FR-02
最近确认：e5c97358455a9a91d268be95d4d7c48ef4c75e52

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-ui-proto-form-config:flow:测试绑定FR-02
  tests: test/ui-prototype-form.test.mjs「多仓 override 按触达路径优先」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-ui-proto-form-config
  status: active

## FR-docs-011 buildUiGuidanceLines 四态注入（必须）
变更：2026-10-15-ui-proto-form-config
状态：active
摘要：主路径——未登记仓
场景正文：
- 场景：主路径——未登记仓 — Given local.yaml 无 ui_prototype 段且 flow start 检测 UI 触达；When 须知注入；Then 含「未登记」「阶梯」「收口前补登记」关键词的强提醒块。
全文：.sillyspec/changes/archive/2026-10-15-ui-proto-form-config/requirements.md#FR-03
最近确认：e5c97358455a9a91d268be95d4d7c48ef4c75e52

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-ui-proto-form-config:flow:测试绑定FR-03
  tests: test/ui-prototype-form.test.mjs「四态注入 + 无参兼容零新增」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-ui-proto-form-config
  status: active

## FR-docs-012 生成要求四句修正与声明面同步（必须）
变更：2026-10-15-ui-proto-form-config
状态：active
摘要：主路径——文本锚
场景正文：
- 场景：主路径——文本锚 — Given 改动落盘；When grep brainstorm 生成要求；Then 四句锚与 ui_prototype 引用在场；design-facts/gates 同步。
全文：.sillyspec/changes/archive/2026-10-15-ui-proto-form-config/requirements.md#FR-04
最近确认：e5c97358455a9a91d268be95d4d7c48ef4c75e52

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-ui-proto-form-config:flow:测试绑定FR-04
  tests: test/ui-prototype-form.test.mjs「生成要求四句锚 + 声明面同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-ui-proto-form-config
  status: active

## FR-docs-013 测试覆盖与全绿（必须）
变更：2026-10-15-ui-proto-form-config
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 改动落盘；When 跑新增测试与全量；Then 全过、零回归、lint 零错误。
全文：.sillyspec/changes/archive/2026-10-15-ui-proto-form-config/requirements.md#FR-05
最近确认：e5c97358455a9a91d268be95d4d7c48ef4c75e52

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-ui-proto-form-config:flow:测试绑定FR-05
  tests: test/ui-prototype-form.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-ui-proto-form-config
  status: active

## FR-docs-014 plan_level=light 与 full 的 plan.md 模板均含「Review Focus 盲区清单」节要求（≤5 条、按最可能坑到人排序、每条=输入/条件+合理人预期行为+承接 task 的 acceptance/测试落点；写不出显式写「已检查，无」而非留空）；plan_level=none 不含（轻量占位不加厚）
变更：2026-10-15-plan-review-focus
状态：active
摘要：light/full 模板含盲区清单节；none 模板不加厚
全文：.sillyspec/changes/archive/2026-10-15-plan-review-focus/requirements.md#FR-01
最近确认：043fd74722d930016ae6bba68062bcb16f8b940c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-plan-review-focus:flow:测试绑定FR-01
  tests: test/plan-review-focus.test.mjs「FR-01 盲区清单节」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-plan-review-focus
  status: active

## FR-docs-015 生成分级计划步的约束含比例自检（计划产物与 spec/design 相称；implementation 塞整段可粘贴代码=转录不是计划，签名+测试断言+规格精确值承载决策）
变更：2026-10-15-plan-review-focus
状态：active
摘要：比例自检条在场；既有约束不冲销
全文：.sillyspec/changes/archive/2026-10-15-plan-review-focus/requirements.md#FR-02
最近确认：043fd74722d930016ae6bba68062bcb16f8b940c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-plan-review-focus:flow:测试绑定FR-02
  tests: test/plan-review-focus.test.mjs「FR-02 比例自检」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-plan-review-focus
  status: active

## FR-docs-016 审查计划步 prompt 含补充复查三项：Review Focus 每行有承接测试、比例自检、共享面预扫留表（每对共享文件/契约链/依赖边的任务逐对核产出vs消费、每卡自洽；核验表进审查输出，无行的 clean 不算扫过）
变更：2026-10-15-plan-review-focus
状态：active
摘要：补充复查三项在场；清单单一来源不被触碰
全文：.sillyspec/changes/archive/2026-10-15-plan-review-focus/requirements.md#FR-03
最近确认：043fd74722d930016ae6bba68062bcb16f8b940c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-plan-review-focus:flow:测试绑定FR-03
  tests: test/plan-review-focus.test.mjs「FR-03 补充复查三项」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-plan-review-focus
  status: active

## FR-docs-017 docs/prompt/plan.md 派生件经提取管线同步（_extract→_sync→_verify 无新增 miss）
变更：2026-10-15-plan-review-focus
状态：active
摘要：派生件一致
全文：.sillyspec/changes/archive/2026-10-15-plan-review-focus/requirements.md#FR-04
最近确认：043fd74722d930016ae6bba68062bcb16f8b940c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-plan-review-focus:flow:测试绑定FR-04
  tests: test/plan-review-focus.test.mjs「FR-04 派生件一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-plan-review-focus
  status: active

## FR-docs-018 变更自身测试面跑绿，lint 通过
变更：2026-10-15-plan-review-focus
状态：active
摘要：新测试覆盖四条 FR；既有面零回归
全文：.sillyspec/changes/archive/2026-10-15-plan-review-focus/requirements.md#FR-05
最近确认：043fd74722d930016ae6bba68062bcb16f8b940c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-plan-review-focus:flow:测试绑定FR-05
  tests: test/plan-review-focus.test.mjs「FR-01~04 全部用例 + 既有 plan 测试绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-plan-review-focus
  status: active

## FR-docs-019 新命令 sillyspec diagnose --change <名>（只读零状态写入）：装配并输出证据包——变更身份（flow-state/tier）、按变更名过滤的 agent 会话日志路径、摩擦账本条目、verify-runs 测试结果文件、评审轮次文件（含 superseded）、取证据任务书
变更：2026-10-15-session-forensics
状态：active
摘要：六面证据包；零写入；缺数据源降级
全文：.sillyspec/changes/archive/2026-10-15-session-forensics/requirements.md#FR-01
最近确认：8862c672f137a6875d1d62af263a65ba8ededbb6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-session-forensics:flow:测试绑定FR-01
  tests: test/forensics.test.mjs「六面证据包」 | test/forensics.test.mjs「缺数据源降级」 | test/forensics.test.mjs「零写入」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-session-forensics
  status: active

## FR-docs-020 取证任务书含结构维度骨架与取证纪律（path:line 铁律、报告唯一可写产物、维度数据驱动）
变更：2026-10-15-session-forensics
状态：active
摘要：任务书必需节
全文：.sillyspec/changes/archive/2026-10-15-session-forensics/requirements.md#FR-02
最近确认：8862c672f137a6875d1d62af263a65ba8ededbb6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-session-forensics:flow:测试绑定FR-02
  tests: test/forensics.test.mjs「任务书维度与纪律」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-session-forensics
  status: active

## FR-docs-021 命令装配面在 index.js 接线（case 'diagnose'，动态 import，--help 帮助行更新）
变更：2026-10-15-session-forensics
状态：active
摘要：命令可达
全文：.sillyspec/changes/archive/2026-10-15-session-forensics/requirements.md#FR-03
最近确认：8862c672f137a6875d1d62af263a65ba8ededbb6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-session-forensics:flow:测试绑定FR-03
  tests: test/forensics.test.mjs「任务书维度与纪律」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-session-forensics
  status: active

## FR-docs-022 变更自身测试面与 lint
变更：2026-10-15-session-forensics
状态：active
摘要：新测试全绿
全文：.sillyspec/changes/archive/2026-10-15-session-forensics/requirements.md#FR-04
最近确认：8862c672f137a6875d1d62af263a65ba8ededbb6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-session-forensics:flow:测试绑定FR-04
  tests: test/forensics.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-session-forensics
  status: active

## FR-docs-023 spec-sync POST/GET 清单失败时告警行含平台响应体的 code/message（有则带 details.path），不再只有状态码
变更：2026-10-16-spec-sync-fail-alarm
状态：active
摘要：主路径；非 JSON 响应体
全文：.sillyspec/changes/archive/2026-10-16-spec-sync-fail-alarm/requirements.md#FR-01
最近确认：fe09540bcda6e0ea2282ab7603293e2fd4b51e38

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-spec-sync-fail-alarm:flow:测试绑定FR-01
  tests: test/spec-sync-fail-streak.test.mjs「A. describeErrorBody 响应体摘要」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-spec-sync-fail-alarm
  status: active

## FR-docs-024 同一 label 连续失败 ≥3 次后告警行升级为显式 🚨 提示；任一次成功后计数清零
变更：2026-10-16-spec-sync-fail-alarm
状态：active
摘要：主路径；成功清零
全文：.sillyspec/changes/archive/2026-10-16-spec-sync-fail-alarm/requirements.md#FR-02
最近确认：fe09540bcda6e0ea2282ab7603293e2fd4b51e38

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-spec-sync-fail-alarm:flow:测试绑定FR-02
  tests: test/spec-sync-fail-streak.test.mjs「B1. 连续 422 三轮：第 3 轮升级 🚨」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-spec-sync-fail-alarm
  status: active

## FR-docs-025 npm test + npm run lint 实测通过（flow done 门禁）
变更：2026-10-16-spec-sync-fail-alarm
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-16-spec-sync-fail-alarm/requirements.md#FR-03
最近确认：fe09540bcda6e0ea2282ab7603293e2fd4b51e38

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-spec-sync-fail-alarm:flow:测试绑定FR-03
  tests: test/run-tests.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-spec-sync-fail-alarm
  status: active

## FR-docs-026 回归用例红→绿：progress 冲突/熔断窗口内本地删除 spec 文件后，后续 pullSpecBundle / resolve --take-platform 不把服务器旧文件写回本地（活跃变更内单文件粒度；基线有、盘面无=本地删除的抑制判定，且随删除成功上行自然衰减；全新空环境无基线时全量回放行为不变）
变更：2026-10-16-fix-downstream-tool-defects
状态：active
摘要：防复活主路径；全新空环境零行为变化；显式恢复通道；删除上行成功后自然衰减
全文：.sillyspec/changes/archive/2026-10-16-fix-downstream-tool-defects/requirements.md#FR-01
最近确认：a83f1df472d8dce375b3a5796cef77d9f92183f5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-fix-downstream-tool-defects:flow:测试绑定FR-01
  tests: test/pull-spec-bundle-resurrect-guard.test.mjs「防复活：基线有盘面无不写回（红→绿）/无基线全量回放/restoreDeleted 显式恢复/非抑制文件正常回放」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-fix-downstream-tool-defects
  status: active

## FR-docs-027 回归用例红→绿：progress 409/熔断不再阻断 spec 树 delete op 上行（spec 树与 progress 六表是独立通道，冲突分流不互相封锁）
变更：2026-10-16-fix-downstream-tool-defects
状态：active
摘要：冲突抑制期间删除 op 照常上行；补跑失败不改抑制语义
全文：.sillyspec/changes/archive/2026-10-16-fix-downstream-tool-defects/requirements.md#FR-02
最近确认：a83f1df472d8dce375b3a5796cef77d9f92183f5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-fix-downstream-tool-defects:flow:测试绑定FR-02
  tests: test/spec-tree-sync-conflict-decouple.test.mjs「冲突抑制分支仍上行 spec 树删除 op（红→绿）/补跑异常不改抑制语义」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-fix-downstream-tool-defects
  status: active

## FR-docs-028 回归用例红→绿：mergeProbeSection 不再携载 :---/—/待填 等占位与分隔形态行（合法键漂移已填行仍携载且带归属注释）；extractAcceptanceMatrixSlots 对无表头归属的孤行不再栽给最近 task 锚行，改为独立「孤行」报错要求裁决删除或补归属
变更：2026-10-16-fix-downstream-tool-defects
状态：active
摘要：占位与分隔行不携载；键漂移已填行仍携载；门禁孤行独立桶不栽锚行；正常渲染零行为变化
全文：.sillyspec/changes/archive/2026-10-16-fix-downstream-tool-defects/requirements.md#FR-03
最近确认：a83f1df472d8dce375b3a5796cef77d9f92183f5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-fix-downstream-tool-defects:flow:测试绑定FR-03
  tests: test/verify-carry-orphan-guard.test.mjs「占位与分隔行不携载（红→绿）/键漂移已填行携载/门禁孤行独立桶不栽锚行（红→绿）/正常渲染零行为变化」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-fix-downstream-tool-defects
  status: active

## FR-docs-029 回归用例红→绿：快照失败分支带出结构化原因（pnpm 布局/变更文件集为空三分成因/junction 失败/worktree 异常详情），两处调用方文案替换硬编码；--done 路径把 usedSnapshot 降级事实落进结果记录
变更：2026-10-16-fix-downstream-tool-defects
状态：active
摘要：pnpm 布局拒建原因可见；文件集为空成因区分；--done 降级事实落盘；不传 failRef 零行为变化
全文：.sillyspec/changes/archive/2026-10-16-fix-downstream-tool-defects/requirements.md#FR-04
最近确认：a83f1df472d8dce375b3a5796cef77d9f92183f5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-fix-downstream-tool-defects:flow:测试绑定FR-04
  tests: test/gate-snapshot-reason.test.mjs「pnpm 拒建原因（红→绿）/文件集为空成因区分/--done 降级事实落盘（红→绿）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-fix-downstream-tool-defects
  status: active

## FR-docs-030 三端兼容 Windows/Linux/macOS；既有相关测试全绿（sync/spec-sync/pull-spec-bundle/verify-papercuts/acceptance-matrix-gate/verify-gate-snapshot 族）
变更：2026-10-16-fix-downstream-tool-defects
状态：active
摘要：回归族全绿
全文：.sillyspec/changes/archive/2026-10-16-fix-downstream-tool-defects/requirements.md#FR-05
最近确认：a83f1df472d8dce375b3a5796cef77d9f92183f5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-fix-downstream-tool-defects:flow:测试绑定FR-05
  tests: test/run-tests.mjs「既有相关测试族全量回归（pull-spec-bundle、platform-sync 族、spec-sync 族、verify-papercuts、acceptance-matrix-gate、gate-snapshot 族、verify-quality-scan）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-fix-downstream-tool-defects
  status: active

## FR-docs-031 新增提炼函数：目标 20 字上限 30 字，优先在自然标点（。！？；：、，—等）处截断并剥尾部标点，无标点才硬切加 …，ASCII 小数点/千分位不误切
变更：2026-10-16-short-change-title
状态：active
摘要：实证坏标题——50 字硬切残句；实证坏标题——动机首句（无需提炼）；无自然截点
场景正文：
- 场景：实证坏标题——50 字硬切残句 — Given --input 首行「change 文件树「刷新」同步链路三层静默失败——后端 RPC 预算 3s 短于实测 6~13.5s 触发整树重拉」（50+ 字，含全角；When 过提炼函数；Then 必须返回「change 文件树「刷新」同步链路三层静默失败」（破折号前自然截断，≤30 字，无尾部 — 残留）
- 场景：实证坏标题——动机首句（无需提炼） — Given 动机段首句「用户报告登录的账户有时候莫名其妙被退出登录。」（21 字）；When 过提炼函数；Then 必须返回去尾句号原句，禁止截断或改写句中文字
- 场景：无自然截点 — Given 40+ 字无任何全角标点的连续中文句；When 过提炼函数；Then 必须返回前 30 字加「…」且 hardCut=true
全文：.sillyspec/changes/archive/2026-10-16-short-change-title/requirements.md#FR-01
最近确认：c33843bc117de51b00a2a6a18a111e1f00d13b8e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-short-change-title:flow:测试绑定FR-01
  tests: test/short-change-title.test.mjs「distillShortTitle：实证样本/截点选择/硬切/小数保护」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-short-change-title
  status: active

## FR-docs-032 轻量道 flow start/resume/adopt 与完整流程 run initChange 的标题推导改走提炼（≤30 字），motiveFromInput 模块摘要 ≤50 口径不变
变更：2026-10-16-short-change-title
状态：active
摘要：标题入口切换
场景正文：
- 场景：标题入口切换 — Given --input 首行为 50+ 字含破折号长句；When flow start / run initChange 推导标题；Then 落库 title 必须为提炼后 ≤30 字短句（非 50 字硬切残句）
全文：.sillyspec/changes/archive/2026-10-16-short-change-title/requirements.md#FR-02
最近确认：c33843bc117de51b00a2a6a18a111e1f00d13b8e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-short-change-title:flow:测试绑定FR-02
  tests: test/short-change-title.test.mjs「deriveShortChangeTitle 与 deriveChangeTitle 口径分治」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-short-change-title
  status: active

## FR-docs-033 deriveTitleFromLinkedChange 遇纯模板 H1 回退读 proposal「## 动机」首句过提炼；既有「无 H1 无动机 → 空串」契约不变
变更：2026-10-16-short-change-title
状态：active
摘要：纯模板 H1 动机回退；无动机节保底
场景正文：
- 场景：纯模板 H1 动机回退 — Given proposal.md 首行「# 提案书（Proposal）」，「## 动机」节首行为「用户报告登录的账户有时候莫名其妙被退出登录，怀疑会话过期策略误伤」；When deriveTitleFromLinkedChange 提取；Then 必须返回动机首句的自然断点提炼（非空、≤30 字、非变更名兜底）
- 场景：无动机节保底 — Given proposal.md 无 H1 亦无「## 动机」节；When deriveTitleFromLinkedChange 提取；Then 必须返回空串（调用方不刷新 title）
全文：.sillyspec/changes/archive/2026-10-16-short-change-title/requirements.md#FR-03
最近确认：c33843bc117de51b00a2a6a18a111e1f00d13b8e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-short-change-title:flow:测试绑定FR-03
  tests: test/short-change-title.test.mjs「deriveTitleFromLinkedChange：动机回退/空串保底/dash 封顶」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-short-change-title
  status: active

## FR-docs-034 提炼被硬切时 flow 启动打一行软提示建议 --title，不阻断
变更：2026-10-16-short-change-title
状态：active
摘要：软提示触发与静默
场景正文：
- 场景：软提示触发与静默 — Given hardCut=true 的推导结果（非 --title）；When flow start 落标题；Then 必须输出含 --title 建议的一行提示且流程继续；Given 短句/--title 场景 Then 必须无此提示
全文：.sillyspec/changes/archive/2026-10-16-short-change-title/requirements.md#FR-04
最近确认：c33843bc117de51b00a2a6a18a111e1f00d13b8e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-short-change-title:flow:测试绑定FR-04
  tests: test/short-change-title.test.mjs「deriveShortChangeTitleEx：hardCut 标记判定（软提示触发面）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-short-change-title
  status: active

## FR-docs-035 既有测试 change-title-flow / motive-from-input / change-title-backfill 全绿，新增提炼函数测试含本次实证坏标题样本
变更：2026-10-16-short-change-title
状态：active
摘要：回归与新增同绿
场景正文：
- 场景：回归与新增同绿 — When 全量测试跑毕；Then 既有标题测试零失败，新增提炼测试零失败
全文：.sillyspec/changes/archive/2026-10-16-short-change-title/requirements.md#FR-05
最近确认：c33843bc117de51b00a2a6a18a111e1f00d13b8e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-short-change-title:flow:测试绑定FR-05
  tests: test/short-change-title.test.mjs「deriveChangeTitle ≤50 既有契约回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-short-change-title
  status: active

## FR-docs-036 .runtime 根目录不再新增按 change 命名的散文件：8 类产品写入点全部改写入 state/ 子目录（文件名保持不变，仅加目录前缀）
变更：2026-10-18-runtime-relayout
状态：active
摘要：新写入落 state/
全文：.sillyspec/changes/archive/2026-10-18-runtime-relayout/requirements.md#FR-01
最近确认：446d93fe321a1cf7366bbc00bdf269e640a97d00

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-18-runtime-relayout:flow:测试绑定FR-01
  tests: test/runtime-relayout.test.mjs「写入点产物落 state/ 子目录」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-18-runtime-relayout
  status: active

## FR-docs-037 可随时删除的产物（日志、db 备份、锁残留 tmp）统一写入 temp/ 子目录，删除 temp/ 内容后各流程功能不受影响
变更：2026-10-18-runtime-relayout
状态：active
摘要：删除 temp/ 后功能不受影响
全文：.sillyspec/changes/archive/2026-10-18-runtime-relayout/requirements.md#FR-02
最近确认：446d93fe321a1cf7366bbc00bdf269e640a97d00

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-18-runtime-relayout:flow:测试绑定FR-02
  tests: test/runtime-relayout.test.mjs「日志与备份产物落 temp/ 子目录且删除不阻断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-18-runtime-relayout
  status: active

## FR-docs-038 变更归档/删除时同步回收该变更在 state/ 下的全部散文件（pruneArchivedChangeRuntime 扩名单），不再随归档数累积
变更：2026-10-18-runtime-relayout
状态：active
摘要：归档回收 state/ 散文件
全文：.sillyspec/changes/archive/2026-10-18-runtime-relayout/requirements.md#FR-03
最近确认：446d93fe321a1cf7366bbc00bdf269e640a97d00

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-18-runtime-relayout:flow:测试绑定FR-03
  tests: test/runtime-relayout.test.mjs「pruneArchivedChangeRuntime 回收 state/ 全家族并保留根路径兜底」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-18-runtime-relayout
  status: active

## FR-docs-039 旧布局兼容：升级后旧位置文件自动迁移到新位置（幂等、fail-open），既有仓库不丢状态
变更：2026-10-18-runtime-relayout
状态：active
摘要：旧仓升级自动迁移
全文：.sillyspec/changes/archive/2026-10-18-runtime-relayout/requirements.md#FR-04
最近确认：446d93fe321a1cf7366bbc00bdf269e640a97d00

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-18-runtime-relayout:flow:测试绑定FR-04
  tests: test/runtime-relayout.test.mjs「旧布局迁移幂等且 fail-open」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-18-runtime-relayout
  status: active

## FR-docs-040 本仓 .sillyspec/.runtime 完成迁移：根目录只剩核心单例与子目录，条目数从 1649 降至 30 以内
变更：2026-10-18-runtime-relayout
状态：active
摘要：本仓清理验收
全文：.sillyspec/changes/archive/2026-10-18-runtime-relayout/requirements.md#FR-05
最近确认：446d93fe321a1cf7366bbc00bdf269e640a97d00

## FR-docs-041 init 不再生成/注入 GEMINI.md 与 INSTRUCTIONS.md
变更：2026-10-19-init-drop-gemini-opencode
状态：active
摘要：选中 gemini/opencode 跑 init
全文：.sillyspec/changes/archive/2026-10-19-init-drop-gemini-opencode/requirements.md#FR-01
最近确认：9a01342aa41bd725098f810dcf742c0d64562846

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-init-drop-gemini-opencode:flow:测试绑定FR-01
  tests: test/init-tool-multi.test.mjs「Test 5: --tool gemini,opencode → 不产 GEMINI.md/INSTRUCTIONS.md」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-init-drop-gemini-opencode
  status: active

## FR-docs-042 gemini/opencode 的指引落点统一并到 AGENTS.md
变更：2026-10-19-init-drop-gemini-opencode
状态：active
摘要：--tool gemini 单选
全文：.sillyspec/changes/archive/2026-10-19-init-drop-gemini-opencode/requirements.md#FR-02
最近确认：9a01342aa41bd725098f810dcf742c0d64562846

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-init-drop-gemini-opencode:flow:测试绑定FR-02
  tests: test/init-tool-multi.test.mjs「Test 5 同场景断言 AGENTS.md 生成」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-init-drop-gemini-opencode
  status: active

## FR-docs-043 相关测试与文档（README/file-lifecycle/scan）同步，测试面跑绿
变更：2026-10-19-init-drop-gemini-opencode
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-10-19-init-drop-gemini-opencode/requirements.md#FR-03
最近确认：9a01342aa41bd725098f810dcf742c0d64562846

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-init-drop-gemini-opencode:flow:测试绑定FR-03
  tests: test/doc-ref-check.test.mjs「platform-interface-map 锚全绿」 | test/init-agents-injection.test.mjs「Cases 12-14 删除后全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-init-drop-gemini-opencode
  status: active

## FR-docs-044 边界：工具类型与检测面不动
变更：2026-10-19-init-drop-gemini-opencode
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-10-19-init-drop-gemini-opencode/requirements.md#FR-04
最近确认：9a01342aa41bd725098f810dcf742c0d64562846

## FR-docs-045 CLI 入口对 worktree cwd（cwd 或 --dir 命中 worktree 段）：不再 exit 2，改为⚠️警告（变更名/原 cwd/锚定主仓根/逃生门整行）+ 自动把执行目录重锚定到主仓根——命令按主仓口径执行（进度库/变更状态单源）
变更：2026-10-20-cli-worktree-cwd-anchor
状态：active
摘要：主路径（status 在 worktree 内）；--dir 显式指进 worktree
场景正文：
- 场景：主路径（status 在 worktree 内） — Given cwd 位于 `.sillyspec/.runtime/worktrees/<change>` 内，主仓根已初始化；When 跑 `sillyspec status`；Then stderr 含锚定警告（变更名+主仓根路径），命令以主仓根为执行目录完成（exit 非 2，输出主仓口径）
- 场景：--dir 显式指进 worktree — Given `--dir <worktree 内路径>`；When 守卫命中；Then 同款警告+锚定主仓根（显式 --dir 进 worktree 同属误入面；刻意独立实例跑走逃生门）
全文：.sillyspec/changes/archive/2026-10-20-cli-worktree-cwd-anchor/requirements.md#FR-01
最近确认：4e1a9d8b27367df8463445297e52dfc39e5dd5c6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-cli-worktree-cwd-anchor:flow:测试绑定FR-01
  tests: test/worktree-cwd-guard.test.mjs「cwd 在 worktree 内跑 status → 锚定警告+主仓口径（第一次静默事故的回归改钉）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-cli-worktree-cwd-anchor
  status: active

## FR-docs-046 --allow-worktree-cwd 显式放行语义不变（跳过守卫零警告零锚定）；wt-commit 豁免不变；--dir 显式主仓根不经守卫（本来就命中不了 worktree 段）
变更：2026-10-20-cli-worktree-cwd-anchor
状态：active
摘要：逃生门零打扰
场景正文：
- 场景：逃生门零打扰 — Given cwd 在 worktree 内且带 `--allow-worktree-cwd`；Then 无锚定警告、无重锚定（命令按 worktree 本地口径跑）
全文：.sillyspec/changes/archive/2026-10-20-cli-worktree-cwd-anchor/requirements.md#FR-02
最近确认：4e1a9d8b27367df8463445297e52dfc39e5dd5c6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-cli-worktree-cwd-anchor:flow:测试绑定FR-02
  tests: test/worktree-cwd-guard.test.mjs「逃生门 --allow-worktree-cwd → 零警告零锚定」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-cli-worktree-cwd-anchor
  status: active

## FR-docs-047 主仓根 .sillyspec 存在性由后续未初始化门自然判定（锚定后主仓未 init 的极端态走既有出口，不在守卫内重复判）
变更：2026-10-20-cli-worktree-cwd-anchor
状态：active
摘要：主仓未 init 的极端态
场景正文：
- 场景：主仓未 init 的极端态 — Given worktree 存在但主仓根无 .sillyspec；When 跑 `status`（查询类豁免）；Then 锚定警告照常输出，status 按主仓未初始化口径输出（不因守卫新增失败面）
全文：.sillyspec/changes/archive/2026-10-20-cli-worktree-cwd-anchor/requirements.md#FR-03
最近确认：4e1a9d8b27367df8463445297e52dfc39e5dd5c6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-cli-worktree-cwd-anchor:flow:测试绑定FR-03
  tests: test/worktree-cwd-guard.test.mjs「主仓未 init 极端态（路径结构不可达注记——同态回归钉）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-cli-worktree-cwd-anchor
  status: active

## FR-docs-048 detectCwdInsideWorktree 单元行为不变；既有 worktree-cwd-guard e2e 断言改钉（exit 2 → 锚定警告 + 主仓口径执行）；守卫相关回归全绿
变更：2026-10-20-cli-worktree-cwd-anchor
状态：active
摘要：改钉五形态
场景正文：
- 场景：改钉五形态 — Given worktree-cwd-guard e2e 套件；When 改钉后复跑；Then 单元 2 例 + e2e 5 例全绿（断言语义=锚定而非硬拦）
全文：.sillyspec/changes/archive/2026-10-20-cli-worktree-cwd-anchor/requirements.md#FR-04
最近确认：4e1a9d8b27367df8463445297e52dfc39e5dd5c6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-cli-worktree-cwd-anchor:flow:测试绑定FR-04
  tests: test/worktree-cwd-guard.test.mjs「detectCwdInsideWorktree（判定单元）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-cli-worktree-cwd-anchor
  status: active

## FR-docs-049 本仓 AGENTS/CLAUDE 若述及硬拦行为则同步（查无则记不适用）
变更：2026-10-20-cli-worktree-cwd-anchor
状态：active
摘要：查无即不适用
场景正文：
- 场景：查无即不适用 — Given grep 零命中；Then 文档面零改动，本 FR 以不适用记录收口
全文：.sillyspec/changes/archive/2026-10-20-cli-worktree-cwd-anchor/requirements.md#FR-05
最近确认：4e1a9d8b27367df8463445297e52dfc39e5dd5c6

## FR-docs-050 type/status 值集单一源：decisions-io 导出正典集，decision-distill 入选集自其派生（类型=正典去 scope），零独立字面集
变更：2026-10-20-decision-caliber-unify
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given src/decision-values.js 导出正典集；When decisions-io 校验与 decision-distill 裁决引用值集；Then 两处零字面重复定义（导入派生），scope 在写入面合法、在蒸馏入选面恒排除
全文：.sillyspec/changes/archive/2026-10-20-decision-caliber-unify/requirements.md#FR-01
最近确认：8227bd0a861f8d1e52aa56ce90ae7626b84c6a71

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-decision-caliber-unify:flow:测试绑定FR-01
  tests: test/decision-caliber-unify.test.mjs「① 单一源派生」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-decision-caliber-unify
  status: active

## FR-docs-051 decisions add 可写 feasibility/consistency（写入白名单对齐蒸馏入选面）
变更：2026-10-20-decision-caliber-unify
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given renderDecisionEntry 入参 type=feasibility / type=consistency；When 渲染条目；Then 零抛错正常产出；type=term / type=risk 等正典外值仍抛「type 白名单外」
全文：.sillyspec/changes/archive/2026-10-20-decision-caliber-unify/requirements.md#FR-02
最近确认：8227bd0a861f8d1e52aa56ce90ae7626b84c6a71

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-decision-caliber-unify:flow:测试绑定FR-02
  tests: test/decision-caliber-unify.test.mjs「② 写入白名单对齐」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-decision-caliber-unify
  status: active

## FR-docs-052 status=implemented 条目蒸馏入选（IMPLEMENTED_STATUSES 加 implemented）
变更：2026-10-20-decision-caliber-unify
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given decisions.md 含 status=implemented、type=architecture 条目；When distillIntoKnowledge 执行；Then 该条目写盘入选；status=draft 同 type 条目不入选
全文：.sillyspec/changes/archive/2026-10-20-decision-caliber-unify/requirements.md#FR-03
最近确认：8227bd0a861f8d1e52aa56ce90ae7626b84c6a71

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-decision-caliber-unify:flow:测试绑定FR-03
  tests: test/decision-caliber-unify.test.mjs「③ implemented 入选」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-decision-caliber-unify
  status: active

## FR-docs-053 brainstorm 两处 type 提示清单与正典集一致（term/premise/risk 等散值从提示面清除）
变更：2026-10-20-decision-caliber-unify
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given brainstorm.js 两处模板清单；When 提取清单值与正典集对比；Then 集合相等（零多值零缺值）；渲染产物含同样清单
全文：.sillyspec/changes/archive/2026-10-20-decision-caliber-unify/requirements.md#FR-04
最近确认：8227bd0a861f8d1e52aa56ce90ae7626b84c6a71

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-decision-caliber-unify:flow:测试绑定FR-04
  tests: test/decision-caliber-unify.test.mjs「④ brainstorm 提示清单同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-decision-caliber-unify
  status: active

## FR-docs-054 手写开放世界兼容不变：解析宽容保留、存量散值条目行为零变化
变更：2026-10-20-decision-caliber-unify
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 含 type=term 条目的 decisions.md（存量形态）；When parseDecisions + distillIntoKnowledge；Then 解析零报错，该条目不入选不写盘（与改动前行为逐字节一致）
全文：.sillyspec/changes/archive/2026-10-20-decision-caliber-unify/requirements.md#FR-05
最近确认：8227bd0a861f8d1e52aa56ce90ae7626b84c6a71

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-decision-caliber-unify:flow:测试绑定FR-05
  tests: test/decision-caliber-unify.test.mjs「⑤ 开放世界兼容」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-decision-caliber-unify
  status: active

## FR-docs-055 新增/更新测试全绿，decisions-io/decision-distill 相关既有套件零回归
变更：2026-10-20-decision-caliber-unify
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本变更交付完成；When node --test 跑新套件与四既有套件；Then 全部 pass、零 fail
全文：.sillyspec/changes/archive/2026-10-20-decision-caliber-unify/requirements.md#FR-06
最近确认：8227bd0a861f8d1e52aa56ce90ae7626b84c6a71

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-decision-caliber-unify:flow:测试绑定FR-06
  tests: test/decision-caliber-unify.test.mjs「⑥ 既有套件零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-decision-caliber-unify
  status: active

## FR-docs-056 生成要求溯源硬边界（必须）
变更：2026-10-20-proto-provenance-hardline
状态：active
摘要：主路径——页面级原型管线撑不起；排除——手写视觉稿
场景正文：
- 场景：主路径——页面级原型管线撑不起 — Given 本仓原型管线只支持组件级（如仅相对导入 primer），页面级原型需要完整依赖树（antd/状态库/别名导入）；When agent 需产页面级定稿原型；Then 按通道②用项目真实运行面渲染（dev 路由渲染真实组件）后离线化捕获交付——而不是自创旁门或退回手写 HTML。
- 场景：排除——手写视觉稿 — Given agent 想手写单文件 HTML 作为现状 vs 改进对比稿供用户决策；Then 禁令生效：供用户决策即定稿，必须走三通道之一。
全文：.sillyspec/changes/archive/2026-10-20-proto-provenance-hardline/requirements.md#FR-01
最近确认：f31822445273a384b80ed6f5d5c4189176a86f43

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-proto-provenance-hardline:flow:测试绑定FR-01
  tests: test/proto-provenance-hardline.test.mjs「生成要求四要素锚」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-proto-provenance-hardline
  status: active

## FR-docs-057 声明面同步（必须）
变更：2026-10-20-proto-provenance-hardline
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 改动落盘；When grep 四处文本面；Then 溯源口径在场且措辞同源。
全文：.sillyspec/changes/archive/2026-10-20-proto-provenance-hardline/requirements.md#FR-02
最近确认：f31822445273a384b80ed6f5d5c4189176a86f43

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-proto-provenance-hardline:flow:测试绑定FR-02
  tests: test/proto-provenance-hardline.test.mjs「三处声明面同步锚」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-proto-provenance-hardline
  status: active

## FR-docs-058 测试覆盖与全绿（必须）
变更：2026-10-20-proto-provenance-hardline
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 改动落盘；When 跑新增测试与全量；Then 全过、零回归、lint 零错误。
全文：.sillyspec/changes/archive/2026-10-20-proto-provenance-hardline/requirements.md#FR-03
最近确认：f31822445273a384b80ed6f5d5c4189176a86f43

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-proto-provenance-hardline:flow:测试绑定FR-03
  tests: test/proto-provenance-hardline.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-proto-provenance-hardline
  status: active

## FR-docs-059 reviewedAgainst 注记容忍与归一化（必须）
变更：2026-10-20-closeout-roundtrip-slim
状态：active
摘要：主路径——sha+注记；边界——纯垃圾
场景正文：
- 场景：主路径——sha+注记 — Given reviewedAgainst = "e5c97358...52（git rev-parse HEAD 实测；区间零交集）"；When validateReviewJson；Then ok=true 且 v.review.reviewedAfter…… reviewedAgainst 归一化为 "e5c97358...52" 纯 sha。
- 场景：边界——纯垃圾 — Given reviewedAgainst = "就是随便写的"；Then ok=false，错误文案仍为 7-40 位 hex 提示。
全文：.sillyspec/changes/archive/2026-10-20-closeout-roundtrip-slim/requirements.md#FR-01
最近确认：b9465ed66e9234973861e4ee6f3ce6ea1b2f3c1c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-closeout-roundtrip-slim:flow:测试绑定FR-01
  tests: test/review-anchor-annotation-tolerance.test.mjs「注记容忍矩阵+归一化+纯垃圾拒收」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-closeout-roundtrip-slim
  status: active

## FR-docs-060 dirty-gap 阻断文案快速通道（必须）
变更：2026-10-20-closeout-roundtrip-slim
状态：active
摘要：主路径——共享仓常态
场景正文：
- 场景：主路径——共享仓常态 — Given 共享仓有并行会话在途文件，agent 收到阻断；When 读文案；Then 知道非己面脏文件可直接带 --accept-dirty-gap 重跑，省一轮试探。
全文：.sillyspec/changes/archive/2026-10-20-closeout-roundtrip-slim/requirements.md#FR-02
最近确认：b9465ed66e9234973861e4ee6f3ce6ea1b2f3c1c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-closeout-roundtrip-slim:flow:测试绑定FR-02
  tests: test/review-anchor-annotation-tolerance.test.mjs「dirty-gap 文案快速通道锚（源读）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-closeout-roundtrip-slim
  status: active

## FR-docs-061 测试覆盖与新口径自验（必须）
变更：2026-10-20-closeout-roundtrip-slim
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 改动落盘；When node --test 新测试 + lint；Then 全过零失败。
全文：.sillyspec/changes/archive/2026-10-20-closeout-roundtrip-slim/requirements.md#FR-03
最近确认：b9465ed66e9234973861e4ee6f3ce6ea1b2f3c1c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-closeout-roundtrip-slim:flow:测试绑定FR-03
  tests: test/review-anchor-annotation-tolerance.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-closeout-roundtrip-slim
  status: active

## FR-docs-062 getWorkerResult 返回体含 worker 回答正文（向后兼容）；review-dispatch 提取器在 artifacts 缺失时从回答正文提取平衡 JSON；worker 终态原文落盘；失败文案先给 salvage/--from 救回路径再谈降级；派发任务书注明宿主不支持 artifacts 时 JSON 放回答正文代码块
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：回归锚
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-01
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-p0-p1-hardening:flow:测试绑定FR-01
  tests: test/review-dispatch.test.mjs | test/sillyhub-mcp-platform-fixes.test.mjs「回收链五项能力回归锚——既有用例全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-p0-p1-hardening
  status: active

## FR-docs-063 worktree apply 恢复步后机械扫描变更面冲突标记（<<<<<<< / ======= / >>>>>>>），命中即 exit 非零并列出文件
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：恢复留冲突标记（dsh z2 实证事故）；干净恢复零扰动
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-02
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-p0-p1-hardening:flow:测试绑定FR-02
  tests: test/apply-stash-conflict-scan.test.mjs「恢复后冲突标记扫描命中保留 stash+进 errors；干净恢复行为不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-p0-p1-hardening
  status: active

## FR-docs-064 run verify --done 输出进度心跳，同步类 IO 移出关键路径后台化，不再静默挂起
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：慢收口可见；常规速度零噪音
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-03
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-p0-p1-hardening:flow:测试绑定FR-03
  tests: test/done-heartbeat.test.mjs「慢收口心跳行（stderr）+结束清理；常规路径零输出」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-p0-p1-hardening
  status: active

## FR-docs-065 stage-review-hint 探测覆盖 brainstorm/plan/execute 与 gates.js 拦截范围对齐；Stage Review 门输出含可粘贴的评审子代理 prompt 模板与 register-stage-review 骨架指引
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：brainstorm/plan 预警在场；verify 维持排除
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-04
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-p0-p1-hardening:flow:测试绑定FR-04
  tests: test/gate-stage-review-hint.test.mjs「brainstorm/plan 默认档+--full 档 hint 在场且文案按 stage 参数化；verify 维持无 hint」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-p0-p1-hardening
  status: active

## FR-docs-066 handoff 交接块原子转移所有权到新 SESSION_ID（或显式预告首个写操作需 --takeover）；写操作命令支持 --session flag；匿名占位所有权+同主机显式身份自动升级免 --takeover
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：匿名自锁消除（dsh z1 实证）；他人显式持有仍拦；跨机匿名仍拦；交接块预告
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-05
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-p0-p1-hardening:flow:测试绑定FR-05
  tests: test/change-ownership-guards.test.mjs「匿名同机自动升级/他人显式仍拦/跨机匿名仍拦」 | test/handoff-takeover-hint.test.mjs「交接块含 --takeover 预告行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-p0-p1-hardening
  status: active

## FR-docs-067 worktree gitignore 探测区分探测失败（EPERM 等）与确实未忽略两种文案并内置一次重试
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：探测失败 fail-open；真未忽略照旧拦；重试成功
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-06
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-p0-p1-hardening:flow:测试绑定FR-06
  tests: test/worktree-gitignore-probe.test.mjs「EPERM fail-open+重试；真未忽略照旧拦；重试后按真实判定」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-p0-p1-hardening
  status: active

## FR-docs-068 doctor 新增 local.yaml 可解析性检查项；新增 config known-failures add/remove 管理子命令
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：增删查 roundtrip；坏 YAML 拒改；doctor 发现坏配置
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-07
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-p0-p1-hardening:flow:测试绑定FR-07
  tests: test/config-known-failures.test.mjs「增删查 roundtrip+注释保留+坏 YAML 拒改」 | test/doctor-local-yaml.test.mjs「坏 YAML/BOM finding+好文件零 finding」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-p0-p1-hardening
  status: active

## FR-docs-069 后台 spec-sync 子进程退出前显式清理句柄，缓解 libuv 退出断言崩溃
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：spawn 稳定化
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-08
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-p0-p1-hardening:flow:测试绑定FR-08
  tests: test/spawn-settle.test.mjs「spawn/error 事件即 resolve；上限兜底；已退出立即返回」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-p0-p1-hardening
  status: active

## FR-docs-070 以上各项均有对应测试，变更测试面全绿
变更：2026-10-21-p0-p1-hardening
状态：active
摘要：聚合口径
全文：.sillyspec/changes/archive/2026-10-21-p0-p1-hardening/requirements.md#FR-09
最近确认：4421027e5b776be0f12c38d88517d66275034a9c

## FR-docs-071 DEBUG_SILLYSPEC_TIMING=1 时 run/flow 命令尾部输出分段耗时（sync/gates/render/state-write 至少四段），不开时零输出变化
变更：2026-10-21-protocol-tax
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 临时仓存在活跃 change；When 以 `DEBUG_SILLYSPEC_TIMING=1` 运行任一 run 渲染/推进命令；Then 输出含 `[tim
全文：.sillyspec/changes/archive/2026-10-21-protocol-tax/requirements.md#FR-01
最近确认：2990664d57f71d2f041fa7b92ae6112d21a41504

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-protocol-tax:flow:测试绑定FR-01
  tests: test/timing-segments.test.mjs「timing 四段输出与默认零变化」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-protocol-tax
  status: active

## FR-docs-072 同一步骤重复进入时不再全量重放固定模板：重复渲染首屏 <60 行，固定规则收敛为 step-guide 锚文件一行引用
变更：2026-10-21-protocol-tax
状态：active
摘要：重复进入
场景正文：
- 场景：重复进入 — Given 活跃 change 处于 stage 的 step N；When 第二次运行同步骤渲染命令；Then 首屏 <60 行且含锚文件引用行、不含路径铁律全文；Whe
全文：.sillyspec/changes/archive/2026-10-21-protocol-tax/requirements.md#FR-02
最近确认：2990664d57f71d2f041fa7b92ae6112d21a41504

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-protocol-tax:flow:测试绑定FR-02
  tests: test/output-repeat-delta.test.mjs「重复渲染<60行+锚引用/换步恢复全量」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-protocol-tax
  status: active

## FR-docs-073 新增全局 --out-file <路径> 与 --tail N：全文写文件、stdout 只出尾 N 行，退出码与不用 flag 完全一致
变更：2026-10-21-protocol-tax
状态：active
摘要：成功与失败命令
场景正文：
- 场景：成功与失败命令 — Given 任一命令成功路径；When 加 `--out-file f --tail 5`；Then stdout ≤7 行（提示行+5 尾行）、f 含全文、退出码与裸跑一
全文：.sillyspec/changes/archive/2026-10-21-protocol-tax/requirements.md#FR-03
最近确认：2990664d57f71d2f041fa7b92ae6112d21a41504

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-protocol-tax:flow:测试绑定FR-03
  tests: test/out-file-tail.test.mjs「全文件+尾行+退出码一致（含失败命令）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-protocol-tax
  status: active

## FR-docs-074 run <stage> --wait --json：问询+选项结构化 JSON 输出；--continue --answers k1=v1,k2=v2 一次携带多问多答
变更：2026-10-21-protocol-tax
状态：active
摘要：一次三答与键无匹配
场景正文：
- 场景：一次三答与键无匹配 — Given 阶段存在 3 个 waiting 步骤；When `--continue --answers "2=答案A,3=答案B,4=答案C"`；Then 三步全部回填且
全文：.sillyspec/changes/archive/2026-10-21-protocol-tax/requirements.md#FR-04
最近确认：2990664d57f71d2f041fa7b92ae6112d21a41504

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-protocol-tax:flow:测试绑定FR-04
  tests: test/wait-json-answers.test.mjs「wait --json 可解析/answers 一次多答/键无匹配整单拒绝」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-protocol-tax
  status: active

## FR-docs-075 --continue 在无等待步骤时改为幂等 no-op（exit 0 + 提示行），不再 exit=1
变更：2026-10-21-protocol-tax
状态：active
摘要：幂等与保留语义
场景正文：
- 场景：幂等与保留语义 — Given 阶段无 waiting 步骤；When `--continue`；Then exit 0 且输出含 progress show 指引；Given 阶段有 1 个
全文：.sillyspec/changes/archive/2026-10-21-protocol-tax/requirements.md#FR-05
最近确认：2990664d57f71d2f041fa7b92ae6112d21a41504

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-protocol-tax:flow:测试绑定FR-05
  tests: test/continue-idempotent.test.mjs「无 waiting 时 exit 0+指引/有 waiting 语义不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-protocol-tax
  status: active

## FR-docs-076 status/progress show/handoff 查看等只读命令不再触发平台同步（消费仓 status --change 6.3s → <1.5s），同步仍由写命令与 bg-sync 承担
变更：2026-10-21-protocol-tax
状态：active
摘要：只读不同步、写路径不变
场景正文：
- 场景：只读不同步、写路径不变 — Given 已配置平台连接的仓；When `status --change <名>`；Then 输出无 [sync] 行且命令 <1.5s；When 任一写命令成功执行；T
全文：.sillyspec/changes/archive/2026-10-21-protocol-tax/requirements.md#FR-06
最近确认：2990664d57f71d2f041fa7b92ae6112d21a41504

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-protocol-tax:flow:测试绑定FR-06
  tests: test/status-nosync.test.mjs「status 无 [sync] 行且不触发同步/写命令同步不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-protocol-tax
  status: active

## FR-docs-077 doctor 归档锚点校验批量化（单次 git cat-file --batch-check），实测 41.8s → <5s 且 findings 输出与改前逐条等价
变更：2026-10-21-protocol-tax
状态：active
摘要：等价与批量
场景正文：
- 场景：等价与批量 — Given fixture 含多个归档（change-patch.json 含有效与悬空 SHA 混合）；When 运行 detectArchiveIntegrity；Th
全文：.sillyspec/changes/archive/2026-10-21-protocol-tax/requirements.md#FR-07
最近确认：2990664d57f71d2f041fa7b92ae6112d21a41504

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-protocol-tax:flow:测试绑定FR-07
  tests: test/doctor-anchor-batch.test.mjs「悬空判定与逐 SHA 版等价/批量单进程」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-protocol-tax
  status: active

## FR-docs-078 平台接口图 checkApproval 锚重锚（必须）
变更：2026-10-21-docref-checkapproval-reanchor
状态：active
摘要：重锚后校验
全文：.sillyspec/changes/archive/2026-10-21-docref-checkapproval-reanchor/requirements.md#FR-01
最近确认：5929f3da4ddea89580e4741cca1f8d749230e053

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-docref-checkapproval-reanchor:flow:测试绑定FR-01
  tests: test/doc-ref-check.test.mjs「doc-ref-check: 引用校验全绿（含 L84 checkApproval 锚）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-docref-checkapproval-reanchor
  status: active

## FR-docs-079 知识检索三路核心对 unmapped 停车场文件零返回
变更：2026-10-21-knowledge-tier-denoise
状态：active
摘要：路由命中停车场行不注入；词片回退跳过停车场；向量召回候选被丢弃；search 披露行
全文：.sillyspec/changes/archive/2026-10-21-knowledge-tier-denoise/requirements.md#FR-01
最近确认：413f7cf7ed6ed66c97550d272e795b04f92c10b1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-knowledge-tier-denoise:flow:测试绑定FR-01
  tests: test/knowledge-tier-denoise.test.mjs「unmapped 停车场三路零返回（路由命中/词片回退/向量候选）+ search 披露行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-knowledge-tier-denoise
  status: active

## FR-docs-080 INDEX 路由行根除全体域共享泛词
变更：2026-10-21-knowledge-tier-denoise
状态：active
摘要：新域行零泛词；存量行幂等剥离；泛词查询不再全池命中
全文：.sillyspec/changes/archive/2026-10-21-knowledge-tier-denoise/requirements.md#FR-02
最近确认：413f7cf7ed6ed66c97550d272e795b04f92c10b1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-knowledge-tier-denoise:flow:测试绑定FR-02
  tests: test/knowledge-tier-denoise.test.mjs「路由行共享泛词剥离：新行零泛词/存量幂等剥离/人工关键词保留/泛词查询不再全池命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-knowledge-tier-denoise
  status: active

## FR-docs-081 热路径扫描跨进程缓存（quicklog 伪条目 + knowledge-graph）
变更：2026-10-21-knowledge-tier-denoise
状态：active
摘要：二次调用命中缓存；归档新增触发失效；坏缓存 fail-open
全文：.sillyspec/changes/archive/2026-10-21-knowledge-tier-denoise/requirements.md#FR-03
最近确认：413f7cf7ed6ed66c97550d272e795b04f92c10b1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-knowledge-tier-denoise:flow:测试绑定FR-03
  tests: test/knowledge-hotpath-cache.test.mjs「quicklog 伪条目与 graph 构建缓存：命中等价/归档新增失效/坏缓存 fail-open」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-knowledge-tier-denoise
  status: active

## FR-docs-082 unmapped 存量机器清偿（复用 redomain 原语的批量通道 + 本仓执行）
变更：2026-10-21-knowledge-tier-denoise
状态：active
摘要：可推断条目迁移；迁不动留痕；幂等重跑
全文：.sillyspec/changes/archive/2026-10-21-knowledge-tier-denoise/requirements.md#FR-04
最近确认：413f7cf7ed6ed66c97550d272e795b04f92c10b1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-knowledge-tier-denoise:flow:测试绑定FR-04
  tests: test/redomain-unmapped-bulk.test.mjs「unmapped 批量清偿：文件锚推断迁移/无锚留痕/冲突跳过/幂等重跑」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-knowledge-tier-denoise
  status: active

## FR-docs-083 归档面 staged（A/R）但 HEAD 树无本变更 archive 路径时，提示走 stderr 🚨 并附幂等命令与不执行后果；已落库时走 stdout 语义不变
变更：2026-10-23-flow-done-shared-repo-multi-session-frictions
状态：active
摘要：未落库半态；已落库
全文：.sillyspec/changes/archive/2026-10-23-flow-done-shared-repo-multi-session-frictions/requirements.md#FR-01
最近确认：ec173b13d125d63acc8ed5b2f71c1ac7e5b43cd6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-flow-done-shared-repo-multi-session-frictions:flow:测试绑定FR-01
  tests: test/archive-commit-suggest-race.test.mjs「runArchiveChain 真链：未落库态 stderr 升级与幂等命令」 | test/archive-commit-suggest-race.test.mjs「已落库态 stdout 语义不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-flow-done-shared-repo-multi-session-frictions
  status: active

## FR-docs-084 archiveLandedInHeadTree 纯函数三态有测试锚（落地/未落地/-changeName 后缀兼容形态）
变更：2026-10-23-flow-done-shared-repo-multi-session-frictions
状态：active
摘要：三态
全文：.sillyspec/changes/archive/2026-10-23-flow-done-shared-repo-multi-session-frictions/requirements.md#FR-02
最近确认：ec173b13d125d63acc8ed5b2f71c1ac7e5b43cd6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-flow-done-shared-repo-multi-session-frictions:flow:测试绑定FR-02
  tests: test/archive-commit-suggest-race.test.mjs「archiveLandedInHeadTree 三态判定」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-flow-done-shared-repo-multi-session-frictions
  status: active

## FR-docs-085 既有 archive-commit-suggest-race 套件绿；doc-ref-check 行号引用绿
变更：2026-10-23-flow-done-shared-repo-multi-session-frictions
状态：active
摘要：验收
全文：.sillyspec/changes/archive/2026-10-23-flow-done-shared-repo-multi-session-frictions/requirements.md#FR-03
最近确认：ec173b13d125d63acc8ed5b2f71c1ac7e5b43cd6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-flow-done-shared-repo-multi-session-frictions:flow:测试绑定FR-03
  tests: test/archive-commit-suggest-race.test.mjs | test/doc-ref-check.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-flow-done-shared-repo-multi-session-frictions
  status: active

## FR-docs-086 底稿资格门：knowledge-match.js 的 deathPath 判定跳过模板标题条目（设计期风险与放弃方案/风险与死路/底稿特征词——它们是 process 级流程取舍非真否决，标 deathPath 会占防复潮席位且使 4D 模板清零条件永不可满足）；测试锁「模板标题不获 deathPath，真否决仍正常获得」
变更：2026-11-02-series-final-cleanup
状态：active
摘要：模板不占席位；真否决不受影响
场景正文：
- 场景：模板不占席位 — Given 条目标题为「设计期风险与放弃方案（底稿）」且理由含「死路：」；When parseDecisionEntries；Then deathPath 为 false（不占防复潮席位）
- 场景：真否决不受影响 — Given 条目标题为「方案 B 否决」且理由含「死路：某工具不兼容」；When parseDecisionEntries；Then deathPath 为 true（正常进入防复潮可达集）
全文：.sillyspec/changes/archive/2026-11-02-series-final-cleanup/requirements.md#FR-01
最近确认：119c587fd0169ceb4a0604f5375c51fa1e25f28b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-series-final-cleanup:flow:测试绑定FR-01
  tests: test/knowledge-rank-denoise.test.mjs「底稿资格门（模板标题不获 deathPath）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-series-final-cleanup
  status: active

## FR-docs-087 存量红修复入库：AGENTS.md 规则4 与模板逐字一致 + brainstorm-auto-retire maxBuffer 8MB
变更：2026-11-02-series-final-cleanup
状态：active
摘要：两文件逐字一致
场景正文：
- 场景：两文件逐字一致 — Given test-runner-failed-face ③ 断言规则 4 两文件逐字一致；When 跑测试；Then 全绿
全文：.sillyspec/changes/archive/2026-11-02-series-final-cleanup/requirements.md#FR-02
最近确认：119c587fd0169ceb4a0604f5375c51fa1e25f28b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-series-final-cleanup:flow:测试绑定FR-02
  tests: test/brainstorm-auto-retire.test.mjs「③ 现行文件零悬挂引用」 | test/test-runner-failed-face.test.mjs「③ AGENTS 双文件自验口径句逐字一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-series-final-cleanup
  status: active

## FR-docs-088 4D 推迟决策补录：decisions add D-001 记「unmapped 降权参与推迟——模板底稿不清零不解禁；复潮条件：底稿资格门落地且停车场真实残量 ≤5/条」
变更：2026-11-02-series-final-cleanup
状态：active
摘要：决策在场
场景正文：
- 场景：决策在场 — Given 变更完成；When 读 decisions.md；Then D-001 含推迟理由与复潮条件
全文：.sillyspec/changes/archive/2026-11-02-series-final-cleanup/requirements.md#FR-03
最近确认：119c587fd0169ceb4a0604f5375c51fa1e25f28b

## FR-docs-089 parseFlowArchiveEntries 注记：文件头注记「归档检索源已由 scope 两跳（knowledge-graph）替代——本函数仅缓存测试消费，非活检索面接线点」
变更：2026-11-02-series-final-cleanup
状态：active
摘要：注记在场
场景正文：
- 场景：注记在场 — Given 变更完成；When 读 knowledge-quicklog.js parseFlowArchiveEntries JSDoc；Then 含替代注记
全文：.sillyspec/changes/archive/2026-11-02-series-final-cleanup/requirements.md#FR-04
最近确认：119c587fd0169ceb4a0604f5375c51fa1e25f28b

## FR-docs-090 验收：全量 npm test 零红（含两个存量红修复）+ eval 六探针 GREEN + lint 绿
变更：2026-11-02-series-final-cleanup
状态：active
摘要：全量零红
场景正文：
- 场景：全量零红 — Given 两个存量红已修；When npm test；Then 零 fail
全文：.sillyspec/changes/archive/2026-11-02-series-final-cleanup/requirements.md#FR-05
最近确认：119c587fd0169ceb4a0604f5375c51fa1e25f28b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-series-final-cleanup:flow:测试绑定FR-05
  tests: test/brainstorm-auto-retire.test.mjs | test/test-runner-failed-face.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-series-final-cleanup
  status: active

## FR-docs-091 docs/troubleshooting.md 新增条目「意图查询无法召回历史裁决」，含症状、根因、诊断、处置四段
变更：2026-11-12-knowledge-recall-gap-observe
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 打开 `docs/troubleshooting.md`；When 扫描一级标题并定位到该条目；Then 条目存在，且包含症状、根因、诊断、处置四个二级段落
全文：.sillyspec/changes/archive/2026-11-12-knowledge-recall-gap-observe/requirements.md#FR-01
最近确认：5da372df2670ba19a5e7b05fc3274fe198251a1c

## FR-docs-092 条目以本次 L3 裁决未被召回为实证，指明召回机制（knowledge-scope / 注入面）的缺口位置
变更：2026-11-12-knowledge-recall-gap-observe
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 读该条目的症状与根因段；When 核对实证与缺口定位；Then 能定位到 `2026-10-15-fr-chain-l3-adjudication` 的 D-001@v1，且缺口描述指向「意图查询 → 历史裁决」的召回缺口而
全文：.sillyspec/changes/archive/2026-11-12-knowledge-recall-gap-observe/requirements.md#FR-02
最近确认：5da372df2670ba19a5e7b05fc3274fe198251a1c

## FR-docs-093 文档头部 updated_at 更新为 2026-11-12
变更：2026-11-12-knowledge-recall-gap-observe
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 打开 `docs/troubleshooting.md`；When 读取 frontmatter；Then `updated_at` 字段值为 `2026-11-12`
全文：.sillyspec/changes/archive/2026-11-12-knowledge-recall-gap-observe/requirements.md#FR-03
最近确认：5da372df2670ba19a5e7b05fc3274fe198251a1c

## FR-docs-094 src/stages/brainstorm.js「提出 2-3 种方案」步骤 prompt 新增硬约束准入门槛：每个候选方案必须逐条满足已确认需求点（[用户]）、decisions.md 中 status=accepted 的 normalized_requirement 与用户硬边界，不满足者不得列入对比表
变更：2026-11-13-brainstorm-solution-constraint-gate
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-13-brainstorm-solution-constraint-gate/requirements.md#FR-01
最近确认：6150f50df9edc022c835b2fa0a70f5064c5684f7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-brainstorm-solution-constraint-gate:flow:测试绑定FR-01
  tests: test/brainstorm-solution-constraint-gate.test.mjs「硬约束准入门槛文案存在」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-brainstorm-solution-constraint-gate
  status: active

## FR-docs-095 仅 1 个方案满足全部硬约束时，如实只报 1 个并列出淘汰方案各自违反的约束编号，禁止凑数补到 2-3 个
变更：2026-11-13-brainstorm-solution-constraint-gate
状态：active
摘要：单方案边界
全文：.sillyspec/changes/archive/2026-11-13-brainstorm-solution-constraint-gate/requirements.md#FR-02
最近确认：6150f50df9edc022c835b2fa0a70f5064c5684f7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-brainstorm-solution-constraint-gate:flow:测试绑定FR-02
  tests: test/brainstorm-solution-constraint-gate.test.mjs「单方案如实上报与禁凑数文案存在」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-brainstorm-solution-constraint-gate
  status: active

## FR-docs-096 约束间真实冲突时先提出冲突与取舍建议，禁止构造故意违反约束的假选项
变更：2026-11-13-brainstorm-solution-constraint-gate
状态：active
摘要：约束冲突
全文：.sillyspec/changes/archive/2026-11-13-brainstorm-solution-constraint-gate/requirements.md#FR-03
最近确认：6150f50df9edc022c835b2fa0a70f5064c5684f7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-brainstorm-solution-constraint-gate:flow:测试绑定FR-03
  tests: test/brainstorm-solution-constraint-gate.test.mjs「约束冲突处理文案存在」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-brainstorm-solution-constraint-gate
  status: active

## FR-docs-097 新增提交前自检表（逐方案×逐约束打勾、取舍轴差异检查）
变更：2026-11-13-brainstorm-solution-constraint-gate
状态：active
摘要：凑数方案自检
全文：.sillyspec/changes/archive/2026-11-13-brainstorm-solution-constraint-gate/requirements.md#FR-04
最近确认：6150f50df9edc022c835b2fa0a70f5064c5684f7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-brainstorm-solution-constraint-gate:flow:测试绑定FR-04
  tests: test/brainstorm-solution-constraint-gate.test.mjs「提交前自检表文案存在」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-brainstorm-solution-constraint-gate
  status: active

## FR-docs-098 node docs/prompt/_extract.mjs 刷新 _extracted.json，docs/prompt/brainstorm.md 镜像逐字同步
变更：2026-11-13-brainstorm-solution-constraint-gate
状态：active
摘要：镜像同步
全文：.sillyspec/changes/archive/2026-11-13-brainstorm-solution-constraint-gate/requirements.md#FR-05
最近确认：6150f50df9edc022c835b2fa0a70f5064c5684f7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-brainstorm-solution-constraint-gate:flow:测试绑定FR-05
  tests: test/brainstorm-solution-constraint-gate.test.mjs「镜像与提取产物同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-brainstorm-solution-constraint-gate
  status: active

## FR-docs-099 相关测试用例跑绿且覆盖上述新规则文案
变更：2026-11-13-brainstorm-solution-constraint-gate
状态：active
摘要：回归
全文：.sillyspec/changes/archive/2026-11-13-brainstorm-solution-constraint-gate/requirements.md#FR-06
最近确认：6150f50df9edc022c835b2fa0a70f5064c5684f7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-brainstorm-solution-constraint-gate:flow:测试绑定FR-06
  tests: test/brainstorm-solution-constraint-gate.test.mjs「相关测试全部通过」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-brainstorm-solution-constraint-gate
  status: active

## FR-docs-100 src/stages/brainstorm.js 方案步「### 输出」行补自检结果产物（四行检查逐行打勾，有 ✗ 回到对应处理），使自检可审计
变更：2026-11-14-wait-ask-tool-and-selfcheck-output
状态：active
摘要：自检可审计
全文：.sillyspec/changes/archive/2026-11-14-wait-ask-tool-and-selfcheck-output/requirements.md#FR-01
最近确认：0af491509194727609f0123bb9157859f570de0d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-14-wait-ask-tool-and-selfcheck-output:flow:测试绑定FR-01
  tests: test/brainstorm-solution-constraint-gate.test.mjs「输出契约含自检结果产物」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-14-wait-ask-tool-and-selfcheck-output
  status: active

## FR-docs-101 src/run/prompt.js 完成后执行段的 requiresWait 分支与 mayNeedWait 分支注入提问方式指引：优先用 harness 交互询问工具（Claude Code 即 AskUserQuestion）呈现问题与候选项，拿到回答逐字带入 --answer 收口；harness 无该工具才退纯文字提问
变更：2026-11-14-wait-ask-tool-and-selfcheck-output
状态：active
摘要：wait 步触发询问卡
全文：.sillyspec/changes/archive/2026-11-14-wait-ask-tool-and-selfcheck-output/requirements.md#FR-02
最近确认：0af491509194727609f0123bb9157859f570de0d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-14-wait-ask-tool-and-selfcheck-output:flow:测试绑定FR-02
  tests: test/output-step-render.test.mjs「requiresWait/mayNeedWait 注入含 AskUserQuestion 指引」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-14-wait-ask-tool-and-selfcheck-output
  status: active

## FR-docs-102 auto 模式不注入该指引（脚本驱动无交互 UI）
变更：2026-11-14-wait-ask-tool-and-selfcheck-output
状态：active
摘要：auto 模式零变化
全文：.sillyspec/changes/archive/2026-11-14-wait-ask-tool-and-selfcheck-output/requirements.md#FR-03
最近确认：0af491509194727609f0123bb9157859f570de0d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-14-wait-ask-tool-and-selfcheck-output:flow:测试绑定FR-03
  tests: test/output-step-render.test.mjs「auto 模式不注入询问指引」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-14-wait-ask-tool-and-selfcheck-output
  status: active

## FR-docs-103 docs/prompt/_extracted.json 与 docs/prompt/brainstorm.md 镜像逐字同步，README 注入框架节同步新指引
变更：2026-11-14-wait-ask-tool-and-selfcheck-output
状态：active
摘要：三面一致
全文：.sillyspec/changes/archive/2026-11-14-wait-ask-tool-and-selfcheck-output/requirements.md#FR-04
最近确认：0af491509194727609f0123bb9157859f570de0d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-14-wait-ask-tool-and-selfcheck-output:flow:测试绑定FR-04
  tests: test/brainstorm-solution-constraint-gate.test.mjs「三面一致（源码==提取产物==镜像）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-14-wait-ask-tool-and-selfcheck-output
  status: active

## FR-docs-104 test/brainstorm-solution-constraint-gate.test.mjs 与 test/output-step-render.test.mjs 补断言并全绿
变更：2026-11-14-wait-ask-tool-and-selfcheck-output
状态：active
摘要：回归
全文：.sillyspec/changes/archive/2026-11-14-wait-ask-tool-and-selfcheck-output/requirements.md#FR-05
最近确认：0af491509194727609f0123bb9157859f570de0d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-14-wait-ask-tool-and-selfcheck-output:flow:测试绑定FR-05
  tests: test/output-step-render.test.mjs「相关测试全部通过」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-14-wait-ask-tool-and-selfcheck-output
  status: active

## FR-docs-105 子项目对账只统计本项目责任域内的未归属文件（backend 项目不再把 frontend 等其他项目文件算进 uncovered）
变更：2026-11-15-scan-audit-domain
状态：active
摘要：多项目仓子项目对账
场景正文：
- 场景：多项目仓子项目对账 — Given projects/ 注册 2 个项目，本项目 map paths=[backend/**]，索引清单含 backend/orphan.py（域内未归属）、fro；When computeIncrementalPlan 计算对账；Then uncoveredFiles=[backend/orphan.py]（域外 frontend 文件不计入），totalIndexed=2（域内 2 个），报告正
全文：.sillyspec/changes/archive/2026-11-15-scan-audit-domain/requirements.md#FR-01
最近确认：8f76681fb6d3515737e5b11a9c6da44838180d75

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-15-scan-audit-domain:flow:测试绑定FR-01
  tests: test/scan-incremental.test.mjs「对账域过滤：多项目仓子项目只统计域内未归属」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-15-scan-audit-domain
  status: active

## FR-docs-106 单项目仓对账行为不变（multi-agent-platform 根项目仍报 1 未归属）
变更：2026-11-15-scan-audit-domain
状态：active
摘要：单项目仓根级散文件仍是盲区
场景正文：
- 场景：单项目仓根级散文件仍是盲区 — Given 单项目仓（projects/ 仅 1 个 yaml 或缺失），map paths=[src/**]，索引清单含 src/a.js、sync_tool.py（根级；When computeIncrementalPlan 计算对账；Then uncoveredFiles=[sync_tool.py]（不因域过滤被藏掉）
全文：.sillyspec/changes/archive/2026-11-15-scan-audit-domain/requirements.md#FR-02
最近确认：8f76681fb6d3515737e5b11a9c6da44838180d75

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-15-scan-audit-domain:flow:测试绑定FR-02
  tests: test/scan-incremental.test.mjs「对账域过滤：单项目仓不启用（根级散文件仍报）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-15-scan-audit-domain
  status: active

## FR-docs-107 既有 scan-incremental 单测零回归+新增域过滤用例
变更：2026-11-15-scan-audit-domain
状态：active
摘要：回归与新增
场景正文：
- 场景：回归与新增 — Given 上游 test/scan-incremental.test.mjs 12 用例全绿；When 新增域过滤用例并入该文件后全量跑；Then 全部用例通过（既有用例断言值不变——单项目 fixture 不受影响）
全文：.sillyspec/changes/archive/2026-11-15-scan-audit-domain/requirements.md#FR-03
最近确认：8f76681fb6d3515737e5b11a9c6da44838180d75

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-15-scan-audit-domain:flow:测试绑定FR-03
  tests: test/scan-incremental.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-15-scan-audit-domain
  status: active

## FR-docs-108 归档幂等自愈——runArchiveChain 撞已存在归档目录时必须读其 flow-state 判完备性：子步全 done 即自愈收口（注销+清理+残留提示），不完备必须维持硬错并附处置指引；cmdFlowDone 无 flow-state 分支必须补「归档已完成直接提交归档件」恢复指引
变更：2026-11-19-pitfall-trio-closeout
状态：active
摘要：超时中断重入；不完备归档（同名冲突/半写）
场景正文：
- 场景：超时中断重入 — Given flow done 在 archive 子步中途被杀（归档目录已写全 flow-state 子步全 done、源目录残留未跟踪件）／When 重跑 flow d
- 场景：不完备归档（同名冲突/半写） — Given 归档目录存在但 flow-state 子步未全 done（或缺 flow-state）／When runArchiveChain／Then 维持「目标目录已存在
全文：.sillyspec/changes/archive/2026-11-19-pitfall-trio-closeout/requirements.md#FR-01
最近确认：b12b67e5ba9f96bcf2793a443c34f58941f76238

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-19-pitfall-trio-closeout:flow:测试绑定FR-01
  tests: test/archive-idempotent-selfheal.test.mjs「Case4 双臂：归档目录已存在且子步全 done 自愈收口／不完备维持硬错」
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: bd17aa57ee6d815871101246ac5a87f4742d6ffc
  source_change: 2026-11-19-pitfall-trio-closeout
  status: active

## FR-docs-109 漂移归因口径对齐——detectPatchDrift 与 deliveryFaceAnchoredAfter 的 own 判定必须与 buildCommitAttribution 同口径：具名变更或带 task-NN token 的裸提交均算本变更提交（token 返工提交触发重冻结）；纯裸提交（无名无 token）必须仍不触发
变更：2026-11-19-pitfall-trio-closeout
状态：active
摘要：token 返工提交；纯裸提交
场景正文：
- 场景：token 返工提交 — Given patch 已冻结（head 锚定旧 HEAD）且其后出现带 task-NN 无变更名的返工提交触及交付面／When 重跑 flow done 走漂移检测／Th
- 场景：纯裸提交 — Given 冻结后出现的提交既无变更名也无 task-NN token／When 漂移检测／Then 不算 own，不触发重冻结（共享主仓他侧提交不误吞）。
全文：.sillyspec/changes/archive/2026-11-19-pitfall-trio-closeout/requirements.md#FR-02
最近确认：b12b67e5ba9f96bcf2793a443c34f58941f76238

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-19-pitfall-trio-closeout:flow:测试绑定FR-02
  tests: test/flowdone-disposition-drift.test.mjs「⑦ token 裸提交（无名有 task-NN）触发漂移；纯裸提交仍不触发；交付面锚定同口径」
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: bd17aa57ee6d815871101246ac5a87f4742d6ffc
  source_change: 2026-11-19-pitfall-trio-closeout
  status: active

## FR-docs-110 patch 幂等跳过时点披露——patch 子步 skip 且冻结 head ≠ 当前 HEAD 时必须输出显式警告行（两 sha 差异+人工留档指引）；未触发重冻结的形态（他侧提交/治理面）审计时点必须一目了然
变更：2026-11-19-pitfall-trio-closeout
状态：active
摘要：skip 时点落后
场景正文：
- 场景：skip 时点落后 — Given patch 子步幂等跳过且 change-patch.json.head 落后当前 HEAD／When 渲染输出／Then 输出 ⚠️ 行披露两 sha 与「审
全文：.sillyspec/changes/archive/2026-11-19-pitfall-trio-closeout/requirements.md#FR-03
最近确认：b12b67e5ba9f96bcf2793a443c34f58941f76238

## FR-docs-111 docs-check 模板占位形改写——生成源模板的教学引用示例必须改为不可解析形态（`src/foo.js:<行号>`／`foo.js:<行号>`／`src/foo.js::<符号名>` 占位符不是数字/标识符，不触发 REF_RE/SYMBOL_REF_RE）；collectDocRefs 扫描器必须零豁免（foo.js 真名引用语义完整保留——带行号/符号锚的 foo.js 照常提取）
变更：2026-11-19-pitfall-trio-closeout
状态：active
摘要：模板教学注释（改形后）；foo.js 真名引用（语义保留）
场景正文：
- 场景：模板教学注释（改形后） — Given 生成模板教学注释写「形如 src/foo.js:<行号>——行号写实际数字」／When collectDocRefs 扫描生成的变更文档／Then 占位文本不入
- 场景：foo.js 真名引用（语义保留） — Given 文档含真实夹具引用「foo.js:12」或符号锚「src/foo.js::runStage」／When collectDocRefs 扫描／Then 照常提取（
全文：.sillyspec/changes/archive/2026-11-19-pitfall-trio-closeout/requirements.md#FR-04
最近确认：b12b67e5ba9f96bcf2793a443c34f58941f76238

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-19-pitfall-trio-closeout:flow:测试绑定FR-04
  tests: test/docs-check-symbol-anchor.test.mjs | test/docs-check.test.mjs「collectDocRefs 模板占位形零提取（<行号>/<符号> 不可解析）」 | test/docs-fix-capability.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-19-pitfall-trio-closeout
  status: active

## FR-docs-112 docs/ROADMAP.md 新增吸收路线章节，含批次表（批0-批5：内容/立项形态/依赖）与搁置区（wayfinder/retro/triage 及触发条件）
变更：2026-11-21-mattpocock-absorb-roadmap
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-mattpocock-absorb-roadmap/requirements.md#FR-01
最近确认：9167bc28a3ae954abccba36f68dda69a716e7e23

## FR-docs-113 含明确不抄清单（frontier 整轮齐发/spec 禁路径/双轴并行评审/triage 状态机等）及各条理由
变更：2026-11-21-mattpocock-absorb-roadmap
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-mattpocock-absorb-roadmap/requirements.md#FR-02
最近确认：9167bc28a3ae954abccba36f68dda69a716e7e23

## FR-docs-114 每个批次条目可直接按行引用立项（含建议变更名与立项形态）
变更：2026-11-21-mattpocock-absorb-roadmap
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-mattpocock-absorb-roadmap/requirements.md#FR-03
最近确认：9167bc28a3ae954abccba36f68dda69a716e7e23

## FR-docs-115 纯文档变更，不触及 src/test
变更：2026-11-21-mattpocock-absorb-roadmap
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-mattpocock-absorb-roadmap/requirements.md#FR-04
最近确认：9167bc28a3ae954abccba36f68dda69a716e7e23

## FR-docs-116 brainstorm.js 的 design.md 模板新增「测试 seam 约定」节：列出本变更测试落点，每个 seam 附一行「能查出什么/查不出什么」
变更：2026-11-21-prompt-microdesign-pack
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-prompt-microdesign-pack/requirements.md#FR-01
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-prompt-microdesign-pack:flow:测试绑定FR-01
  tests: test/design-facts.test.mjs「十四章节标题契约（含 8.5 测试 seam 约定，字面、有序、无多无漏）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-prompt-microdesign-pack
  status: active

## FR-docs-117 brainstorm.js 提问纪律补「问题措辞让『是』即接受推荐答案」
变更：2026-11-21-prompt-microdesign-pack
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-prompt-microdesign-pack/requirements.md#FR-02
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-prompt-microdesign-pack:flow:测试绑定FR-02
  tests: test/prompt-golden.test.mjs「brainstorm 阶段金档哈希锁（随变更再生成后全过）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-prompt-microdesign-pack
  status: active

## FR-docs-118 execute.js 代码审查步骤补三层优先级：CONVENTIONS 覆盖 smell 基线、基线仅 judgement call、工具已拦不人工报
变更：2026-11-21-prompt-microdesign-pack
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-prompt-microdesign-pack/requirements.md#FR-03
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-prompt-microdesign-pack:flow:测试绑定FR-03
  tests: test/prompt-golden.test.mjs「execute 阶段金档哈希锁（随变更再生成后全过）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-prompt-microdesign-pack
  status: active

## FR-docs-119 execute.js 测试纪律补 [DEBUG-<id>] 前缀约定与「变异造红后 diff 干净副本自证」
变更：2026-11-21-prompt-microdesign-pack
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-prompt-microdesign-pack/requirements.md#FR-04
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-prompt-microdesign-pack:flow:测试绑定FR-04
  tests: test/prompt-golden.test.mjs「execute 阶段金档哈希锁（随变更再生成后全过）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-prompt-microdesign-pack
  status: active

## FR-docs-120 verify.js 的 verify-result 风险节补「单向门/双向门+一词爆炸半径」字段
变更：2026-11-21-prompt-microdesign-pack
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-prompt-microdesign-pack/requirements.md#FR-05
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-prompt-microdesign-pack:flow:测试绑定FR-05
  tests: test/prompt-golden.test.mjs「verify 阶段金档哈希锁（随变更再生成后全过）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-prompt-microdesign-pack
  status: active

## FR-docs-121 新建 docs/sillyspec/out-of-scope/（README 说明用途+首个被拒概念文件）
变更：2026-11-21-prompt-microdesign-pack
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-prompt-microdesign-pack/requirements.md#FR-06
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64

## FR-docs-122 改动后运行 node docs/prompt/_extract.mjs 同步 docs/prompt/ 镜像
变更：2026-11-21-prompt-microdesign-pack
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-prompt-microdesign-pack/requirements.md#FR-07
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64

## FR-docs-123 相关既有测试零回归
变更：2026-11-21-prompt-microdesign-pack
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-21-prompt-microdesign-pack/requirements.md#FR-08
最近确认：29480fa39967e39dc9ec21c718ff9c9991660f64

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-prompt-microdesign-pack:flow:测试绑定FR-08
  tests: test/design-facts.test.mjs「全量零回归（十四章节新契约+六章 readiness+literal-any 门禁）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-prompt-microdesign-pack
  status: active

## FR-docs-124 docs/sillyspec/prompt-primitives-survey.md 落盘：纪律原语候选清单，每条含原语定位（文件+行号区间）、复用点清单（哪些阶段/步骤出现）、逐字或改写重复度、抽取优先级
变更：2026-11-22-prompt-primitive-survey
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-prompt-primitive-survey/requirements.md#FR-01
最近确认：dddf86ff2fd0b1b145ea6c50af6439b5f05e65ef

## FR-docs-125 清单区分「已由 templates/prompts/ 的 {{include:}} 机制承载」与「散文级重复待抽取」两类
变更：2026-11-22-prompt-primitive-survey
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-prompt-primitive-survey/requirements.md#FR-02
最近确认：dddf86ff2fd0b1b145ea6c50af6439b5f05e65ef

## FR-docs-126 含 include 参数化需求建议：哪些原语需要 focus/收窄参数（同一原语不同侧重形态），给出 {{include:name|focus=x}} 用法场景示例
变更：2026-11-22-prompt-primitive-survey
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-prompt-primitive-survey/requirements.md#FR-03
最近确认：dddf86ff2fd0b1b145ea6c50af6439b5f05e65ef

## FR-docs-127 纯调研文档，不修改 src/ 与 test/
变更：2026-11-22-prompt-primitive-survey
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-prompt-primitive-survey/requirements.md#FR-04
最近确认：dddf86ff2fd0b1b145ea6c50af6439b5f05e65ef

## FR-docs-128 不抄清单与拒绝概念沉淀为 knowledge 可检索条目（decision/gotcha 域，INDEX 路由行齐），sillyspec knowledge search "<关键词>" 可命中
变更：2026-11-22-roadmap-loop-closure
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-roadmap-loop-closure/requirements.md#FR-01
最近确认：1bfcebf873204a5256a8c83cf495de4ca999186d

## FR-docs-129 ROADMAP 迁移至 .sillyspec/docs/sillyspec/ROADMAP.md 并新增「状态」列，批 0-3a 如实回写「已归档（提交号）」
变更：2026-11-22-roadmap-loop-closure
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-roadmap-loop-closure/requirements.md#FR-02
最近确认：1bfcebf873204a5256a8c83cf495de4ca999186d

## FR-docs-130 删除 docs/ROADMAP.md 与 docs/sillyspec/out-of-scope/（内容已 knowledge 化，不留死文档）
变更：2026-11-22-roadmap-loop-closure
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-roadmap-loop-closure/requirements.md#FR-03
最近确认：1bfcebf873204a5256a8c83cf495de4ca999186d

## FR-docs-131 CLAUDE.md 中「记录到 docs/（troubleshooting.md / ROADMAP / quicklog）」指引句修正为工作区路径与 knowledge 通道
变更：2026-11-22-roadmap-loop-closure
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-roadmap-loop-closure/requirements.md#FR-04
最近确认：1bfcebf873204a5256a8c83cf495de4ca999186d

## FR-docs-132 归档件（审计事实）不追改
变更：2026-11-22-roadmap-loop-closure
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-22-roadmap-loop-closure/requirements.md#FR-05
最近确认：1bfcebf873204a5256a8c83cf495de4ca999186d

## FR-docs-133 词汇文件存在时阶段级与 Wave 级注入均恒带词汇基准段（旁路：不进三层匹配/不占 top-3 名额/不进命中分母）
变更：2026-11-22-knowledge-vocab-channel
状态：active
摘要：主路径（词汇在场恒注入）；旁路不占名额
场景正文：
- 场景：主路径（词汇在场恒注入） — Given knowledge/glossary.md 存在且含 ≥1 条术语 / When 分别调用阶段级与 Wave 级注入（query 零命中词汇的任意串） / Th
- 场景：旁路不占名额 — Given 词汇文件存在且既有匹配命中 top-3 / When 注入 / Then 命中文件清单与无词汇文件时逐字一致（词汇段为纯新增，不改写命中面）。
全文：.sillyspec/changes/archive/2026-11-22-knowledge-vocab-channel/requirements.md#FR-01
最近确认：56c2c33f73b6ed5aef36ab9da21b1c5b6e7306f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-knowledge-vocab-channel:flow:测试绑定FR-01
  tests: test/knowledge-vocab-channel.test.mjs「词汇在场恒注入（阶段级+Wave 级）+不挤占 top-3」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-knowledge-vocab-channel
  status: active

## FR-docs-134 词汇文件缺失静默跳过（零告警零注入），既有注入行为零回归（既有测试零修改即绿）
变更：2026-11-22-knowledge-vocab-channel
状态：active
摘要：缺失静默
场景正文：
- 场景：缺失静默 — Given knowledge 目录无 glossary.md / When 阶段级/Wave 级注入 / Then 输出与基线（本次改动前）逐字一致，无 console.
全文：.sillyspec/changes/archive/2026-11-22-knowledge-vocab-channel/requirements.md#FR-02
最近确认：56c2c33f73b6ed5aef36ab9da21b1c5b6e7306f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-knowledge-vocab-channel:flow:测试绑定FR-02
  tests: test/knowledge-inject.test.mjs | test/knowledge-vocab-channel.test.mjs「缺失静默零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-knowledge-vocab-channel
  status: active

## FR-docs-135 词汇段行数上限截断+超限一次留痕；遥测词汇注入独立 type 与检索命中可区分
变更：2026-11-22-knowledge-vocab-channel
状态：active
摘要：截断与留痕
场景正文：
- 场景：截断与留痕 — Given 词汇文件超出上限行数 / When 注入 / Then 词汇段恰为上限行数，console.warn 出现一次且含「截断」提示。
全文：.sillyspec/changes/archive/2026-11-22-knowledge-vocab-channel/requirements.md#FR-03
最近确认：56c2c33f73b6ed5aef36ab9da21b1c5b6e7306f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-knowledge-vocab-channel:flow:测试绑定FR-03
  tests: test/knowledge-vocab-channel.test.mjs「行数上限截断+一次留痕+遥测独立 type」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-knowledge-vocab-channel
  status: active

## FR-docs-136 决策记录提示面含 ADR 三条件（难逆+无上下文会惊讶+真权衡，缺一跳过）
变更：2026-11-22-knowledge-vocab-channel
状态：active
摘要：提示在场
场景正文：
- 场景：提示在场 — Given 渲染决策指引段 / When prompt 组装 / Then 段内含三条件关键措辞（难逆/惊讶/权衡），金档再生后 docs/prompt 镜像一致。
全文：.sillyspec/changes/archive/2026-11-22-knowledge-vocab-channel/requirements.md#FR-04
最近确认：56c2c33f73b6ed5aef36ab9da21b1c5b6e7306f6

## FR-docs-137 新增单测覆盖旁路行为（在场/缺失/截断/不挤占 top-3）跑绿
变更：2026-11-22-knowledge-vocab-channel
状态：active
摘要：单测全绿
场景正文：
- 场景：单测全绿 — Given 全部新用例 / When 运行测试 / Then 全部通过 exit 0；既有 knowledge 注入相关测试零修改即绿。
全文：.sillyspec/changes/archive/2026-11-22-knowledge-vocab-channel/requirements.md#FR-05
最近确认：56c2c33f73b6ed5aef36ab9da21b1c5b6e7306f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-knowledge-vocab-channel:flow:测试绑定FR-05
  tests: test/knowledge-vocab-channel.test.mjs「全量用例跑绿 exit 0」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-knowledge-vocab-channel
  status: active

## FR-docs-138 brainstorm 提问分型协议（brainstorm.js:114 段）新增纪律：决策类问题的推荐必须附一手依据锚（file:line/文档路径/盘点产出），无依据时不给推荐降级为开放问
变更：2026-11-22-recommend-anchor-recorrect
状态：active
摘要：主路径（推荐带锚）；无依据降级
场景正文：
- 场景：主路径（推荐带锚） — Given 决策类问题存在仓内一手依据 / When agent 按分型协议提问 / Then 选项+代价+推荐+「依据：file:line 或文档路径」齐备。
- 场景：无依据降级 — Given 决策类问题无一手依据（仅有推理/直觉） / When agent 提问 / Then 不出现推荐句式，改开放问并声明依据不足。
全文：.sillyspec/changes/archive/2026-11-22-recommend-anchor-recorrect/requirements.md#FR-01
最近确认：1751c740c8609053d7f274fa5dc782ab61cbfb86

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-recommend-anchor-recorrect:flow:测试绑定FR-01
  tests: test/brainstorm-prompt-discipline.test.mjs「提问分型段含依据锚纪律行（新增断言）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-recommend-anchor-recorrect
  status: active

## FR-docs-139 全局交互询问指引段（run/prompt.js waitOptions 注入处）新增中途纠正协议：用户表达没听懂/纠正方向时，停当前动作，用词汇基准与简化语言复述理解的目标，确认后再继续
变更：2026-11-22-recommend-anchor-recorrect
状态：active
摘要：纠正触发；无纠正零回归
场景正文：
- 场景：纠正触发 — Given wait 步用户回复为纠正/否定理解语义 / When agent 处理 / Then 先复述理解的目标并等确认，确认后才执行原动作。
- 场景：无纠正零回归 — Given 用户正常作答 / When agent 处理 / Then 行为与现状一致。
全文：.sillyspec/changes/archive/2026-11-22-recommend-anchor-recorrect/requirements.md#FR-02
最近确认：1751c740c8609053d7f274fa5dc782ab61cbfb86

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-recommend-anchor-recorrect:flow:测试绑定FR-02
  tests: test/output-step-render.test.mjs「交互指引含中途纠正协议行（requiresWait/mayNeedWait 两处新增断言，76/0 绿）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-recommend-anchor-recorrect
  status: active

## FR-docs-140 _extract.mjs demo 变更目录路径锚定为仓相对路径，任意目录再生产出零路径噪音 diff
变更：2026-11-22-recommend-anchor-recorrect
状态：active
摘要：worktree 再生；归一函数直测
场景正文：
- 场景：worktree 再生 — Given 在 worktree（root 解析为 worktree 绝对路径）运行 _extract.mjs / When 与主仓产物对比 / Then 逐字节一致，输出
- 场景：归一函数直测 — Given 含绝对路径（正/反斜杠两种）的样例串 / When 调用归一函数 / Then 均替换为仓相对形，无绝对路径残留。
全文：.sillyspec/changes/archive/2026-11-22-recommend-anchor-recorrect/requirements.md#FR-03
最近确认：1751c740c8609053d7f274fa5dc782ab61cbfb86

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-recommend-anchor-recorrect:flow:测试绑定FR-03
  tests: test/prompt-extract-portable.test.mjs「归一函数直测+金档现状无绝对路径（新文件）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-recommend-anchor-recorrect
  status: active

## FR-docs-141 金档再生一致（brainstorm.md/_extracted.json 同步），prompt-golden 与既有提示词测试零回归
变更：2026-11-22-recommend-anchor-recorrect
状态：active
摘要：金档一致
场景正文：
- 场景：金档一致 — Given 三处源码改动落盘 / When 再生金档并跑提示词测试族 / Then 金档反映新增纪律行，全部测试绿。
全文：.sillyspec/changes/archive/2026-11-22-recommend-anchor-recorrect/requirements.md#FR-04
最近确认：1751c740c8609053d7f274fa5dc782ab61cbfb86

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-recommend-anchor-recorrect:flow:测试绑定FR-04
  tests: test/prompt-golden.test.mjs「金档哈希锁绿（SILLYSPEC_REGEN_PROMPT_GOLDEN 合法通道再生基线）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-recommend-anchor-recorrect
  status: active

## FR-docs-142 resolvePromptIncludes 支持 {{include:name|key=value}} 参数化语法，模板内参数占位被实参替换；无参写法向后兼容，模板缺失仍保留占位符并 warn
变更：2026-11-22-include-param-primitives
状态：active
摘要：主路径（带参解析）；向后兼容；缺参与模板缺失
场景正文：
- 场景：主路径（带参解析） — 
- 场景：向后兼容 — Given 既有无参引用 `{{include: testcase-design}}` / When resolvePromptIncludes 处理 / Then 渲染结
- 场景：缺参与模板缺失 — Given 带参引用缺某实参，或模板文件不存在 / When resolvePromptIncludes 处理 / Then 对应占位符原样保留且 console.warn
全文：.sillyspec/changes/archive/2026-11-22-include-param-primitives/requirements.md#FR-01
最近确认：97c2b0a153618ea8a6f4e16a4ef4dadab9e00d9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-include-param-primitives:flow:测试绑定FR-01
  tests: test/prompt-include-params.test.mjs「带参解析/无参向后兼容/缺参与模板缺失/值字符集」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-include-param-primitives
  status: active

## FR-docs-143 高 2「前台同步执行禁后台」与高 5「评审豁免声明」抽为 templates/prompts/ 模板，原 6 处引用位改 include 引用，渲染文本语义不变
变更：2026-11-22-include-param-primitives
状态：active
摘要：直抽后渲染对照
场景正文：
- 场景：直抽后渲染对照 — Given 抽取前三阶段渲染文本快照 / When 引用位改 include 后重新渲染 / Then 高 2/5 对应纪律句逐字在场（含禁令枚举与产物路径 review-
全文：.sillyspec/changes/archive/2026-11-22-include-param-primitives/requirements.md#FR-02
最近确认：97c2b0a153618ea8a6f4e16a4ef4dadab9e00d9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-include-param-primitives:flow:测试绑定FR-02
  tests: test/prompt-include-params.test.mjs「高 2/5 模板存在与渲染语义句在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-include-param-primitives
  status: active

## FR-docs-144 高 4「审查子代理纪律包」与高 9「材料包基准面四句」以参数化模板抽取，budget/pack 等侧重差异以参数传入
变更：2026-11-22-include-param-primitives
状态：active
摘要：参数化渲染对照
场景正文：
- 场景：参数化渲染对照 — Given 三阶段抽取前渲染文本 / When 改带参 include 后渲染 / Then 各阶段 budget 数字（12/10/15）、pack 名、特有段（既往勿重
全文：.sillyspec/changes/archive/2026-11-22-include-param-primitives/requirements.md#FR-03
最近确认：97c2b0a153618ea8a6f4e16a4ef4dadab9e00d9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-include-param-primitives:flow:测试绑定FR-03
  tests: test/prompt-include-params.test.mjs「高 4/9 带参渲染：budget/pack 落位与特有段在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-include-param-primitives
  status: active

## FR-docs-145 docs/prompt/ 金档经 _extract.mjs 再生与改动一致；include 计数测试核对更新跑绿；知识注入段仍禁 include
变更：2026-11-22-include-param-primitives
状态：active
摘要：金档与禁令一致
场景正文：
- 场景：金档与禁令一致 — Given stages 引用位改写完成 / When 跑 _extract.mjs 再生并跑既有 include 计数测试 / Then 金档反映新引用形态且全部测试绿，
全文：.sillyspec/changes/archive/2026-11-22-include-param-primitives/requirements.md#FR-04
最近确认：97c2b0a153618ea8a6f4e16a4ef4dadab9e00d9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-include-param-primitives:flow:测试绑定FR-04
  tests: test/execute-testcase-design-include.test.mjs「既有按名计数不回归」 | test/knowledge-inject.test.mjs「知识注入段禁 include 维持」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-include-param-primitives
  status: active

## FR-docs-146 新增单测覆盖参数化解析/渲染/缺参行为并跑绿
变更：2026-11-22-include-param-primitives
状态：active
摘要：单测全绿
场景正文：
- 场景：单测全绿 — Given 全部新用例 / When 运行测试 / Then 全部通过，exit 0。
全文：.sillyspec/changes/archive/2026-11-22-include-param-primitives/requirements.md#FR-05
最近确认：97c2b0a153618ea8a6f4e16a4ef4dadab9e00d9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-22-include-param-primitives:flow:测试绑定FR-05
  tests: test/prompt-include-params.test.mjs「全量用例跑绿 exit 0」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-22-include-param-primitives
  status: active

## FR-docs-147 .sillyspec/local.yaml 的 commands 段注释改为如实描述（unavailable=不显式指定，执行层回退结构推断仍会跑）
变更：2026-11-26-unavailable-wording-fix
状态：active
摘要：读配置的人看到真话
全文：.sillyspec/changes/archive/2026-11-26-unavailable-wording-fix/requirements.md#FR-01
最近确认：fe8f2eb82f23077004fbe816502adc814bcb7c15

## FR-docs-148 src/stages/archive.js 首步注释与 docs/sillyspec/file-lifecycle.md 的「D-008 关闭亲跑」表述改为如实语义
变更：2026-11-26-unavailable-wording-fix
状态：active
摘要：文档与代码一致
全文：.sillyspec/changes/archive/2026-11-26-unavailable-wording-fix/requirements.md#FR-02
最近确认：fe8f2eb82f23077004fbe816502adc814bcb7c15

## FR-docs-149 全仓不再出现失真表述
变更：2026-11-26-unavailable-wording-fix
状态：active
摘要：护栏清零
全文：.sillyspec/changes/archive/2026-11-26-unavailable-wording-fix/requirements.md#FR-03
最近确认：fe8f2eb82f23077004fbe816502adc814bcb7c15

## FR-docs-150 行为零变化
变更：2026-11-26-unavailable-wording-fix
状态：active
摘要：只动文字
全文：.sillyspec/changes/archive/2026-11-26-unavailable-wording-fix/requirements.md#FR-04
最近确认：fe8f2eb82f23077004fbe816502adc814bcb7c15

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-26-unavailable-wording-fix:flow:测试绑定FR-04
  tests: test/check-syntax.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-26-unavailable-wording-fix
  status: active

## FR-docs-151 Read 后按会话记录目标文件内容 sha256 基线（仅 .sillyspec 前缀，路径可配置）
变更：2026-11-28-file-write-optimistic-lock
状态：active
摘要：读取后记录基线；重读刷新基线；前缀外文件不记录
场景正文：
- 场景：读取后记录基线 — Given 会话 S 读取 `.sillyspec/changes/x/decisions.md`，When PostToolUse(Read) 触发，Then 基线文件出
- 场景：重读刷新基线 — Given 该路径已有旧 hash 记录，When 再次读取（内容已变），Then 记录被更新为最新 hash。
- 场景：前缀外文件不记录 — Given 读取 `src/sync.js`（不在 .sillyspec/ 下），When PostToolUse(Read) 触发，Then 基线文件无该条目。
全文：.sillyspec/changes/archive/2026-11-28-file-write-optimistic-lock/requirements.md#FR-01
最近确认：2c560803290281d6ba139bb1750f3df7aa594059

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-file-write-optimistic-lock:flow:测试绑定FR-01
  tests: test/file-guard.test.mjs「读取记录基线 / 重读刷新 / 前缀外不记录 / 过期清理」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-file-write-optimistic-lock
  status: active

## FR-docs-152 Write/Edit/MultiEdit 前比对基线，hash 不一致时阻止写入并输出「文件已被他人改写，请重读后再写」
变更：2026-11-28-file-write-optimistic-lock
状态：active
摘要：读后被他人改写 → 阻止；读后未被改写 → 放行
场景正文：
- 场景：读后被他人改写 → 阻止 — Given 会话 S 读取 decisions.md（基线 hash A），随后另一进程把内容改成 B，When S 执行 Write 覆盖该文件，Then 写入被阻止，s
- 场景：读后未被改写 → 放行 — Given 基线 hash 与当前盘面一致，When 执行 Edit，Then 放行（exit 0）。
全文：.sillyspec/changes/archive/2026-11-28-file-write-optimistic-lock/requirements.md#FR-02
最近确认：2c560803290281d6ba139bb1750f3df7aa594059

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-file-write-optimistic-lock:flow:测试绑定FR-02
  tests: test/file-guard.test.mjs「读后被改写阻止 / 未改写放行 / MultiEdit 逐一比对」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-file-write-optimistic-lock
  status: active

## FR-docs-153 无读取基线（新文件/未读）时放行，不阻断正常创建
变更：2026-11-28-file-write-optimistic-lock
状态：active
摘要：新建文件放行；基线损坏放行
场景正文：
- 场景：新建文件放行 — Given 会话从未读取 `new-file.md`，When Write 创建它，Then 放行。
- 场景：基线损坏放行 — Given 基线文件是坏 JSON，When 执行任何写操作，Then 全部放行且 stderr 留痕。
全文：.sillyspec/changes/archive/2026-11-28-file-write-optimistic-lock/requirements.md#FR-03
最近确认：2c560803290281d6ba139bb1750f3df7aa594059

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-file-write-optimistic-lock:flow:测试绑定FR-03
  tests: test/file-guard.test.mjs「新文件放行 / 基线缺失或损坏放行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-file-write-optimistic-lock
  status: active

## FR-docs-154 既有 worktree-guard 拦截行为零回归，hook 异常一律放行（fail-open）并留痕
变更：2026-11-28-file-write-optimistic-lock
状态：active
摘要：worktree-guard 拦截优先；file-guard 异常不阻断
场景正文：
- 场景：worktree-guard 拦截优先 — Given 在 worktree 限制场景下执行违法写操作，When PreToolUse 触发，Then 仍按 worktree-guard 原因为由阻止，文案与现状一致
- 场景：file-guard 异常不阻断 — Given file-guard 抛异常，When 任意写操作，Then 放行且 stderr 有 `[sillyspec-hook]` 留痕。
全文：.sillyspec/changes/archive/2026-11-28-file-write-optimistic-lock/requirements.md#FR-04
最近确认：2c560803290281d6ba139bb1750f3df7aa594059

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-file-write-optimistic-lock:flow:测试绑定FR-04
  tests: test/file-guard.test.mjs「worktree-guard 优先级与文案不变（hook 集成断言）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-file-write-optimistic-lock
  status: active

## FR-docs-155 无 hook 引擎降级路径有明确文档说明；daemon mtime→hash 评估结论落文档
变更：2026-11-28-file-write-optimistic-lock
状态：active
摘要：文档齐备
场景正文：
- 场景：文档齐备 — Given 本变更落地，When 打开该文档，Then 能看到 hook 配置样例、降级说明、局限与 daemon 评估结论四节。
全文：.sillyspec/changes/archive/2026-11-28-file-write-optimistic-lock/requirements.md#FR-05
最近确认：2c560803290281d6ba139bb1750f3df7aa594059

## FR-docs-156 docs check --fix 后工作区失效数由 155 降至 62
变更：2026-11-28-docs-anchor-repair
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 工作区当前失效 155 处；；When 运行 `docs check --fix`；；Then 修复回执显示「修复前 155 → 重锚 93 → 修复后 62」。
全文：.sillyspec/changes/archive/2026-11-28-docs-anchor-repair/requirements.md#FR-01
最近确认：3790c73790f0fafd315e9435cc9254fa62c3b255

## FR-docs-157 修复提交后 docs gate --against HEAD 计数不高于基线 110
变更：2026-11-28-docs-anchor-repair
状态：active
摘要：推送门放行
场景正文：
- 场景：推送门放行 — Given 修复提交已落库；；When 运行 `docs gate --against HEAD`；；Then 退出码为 0 且文案不含「真增量」。
全文：.sillyspec/changes/archive/2026-11-28-docs-anchor-repair/requirements.md#FR-02
最近确认：3790c73790f0fafd315e9435cc9254fa62c3b255

## FR-docs-158 修复面仅文档（不改 src/test 代码）
变更：2026-11-28-docs-anchor-repair
状态：active
摘要：提交面核对
场景正文：
- 场景：提交面核对 — Given 工作区同时存在并行会话的代码改动；；When 执行本变更提交；；Then `git show --stat` 的文件清单仅含文档路径。
全文：.sillyspec/changes/archive/2026-11-28-docs-anchor-repair/requirements.md#FR-03
最近确认：3790c73790f0fafd315e9435cc9254fa62c3b255

## FR-docs-159 已批准 thin 变更在主仓写源码放行：DB 该变更 status=active、变更目录 flow-state.yaml 的 tier=thin 且 spec_approved=true 三者同时成立时，shouldBlockWrite 返回 blocked=false
变更：2026-11-29-hook-thin-flow-passthrough
状态：active
摘要：主路径；autopilot 等价批准；多变更并存任一命中即放行
全文：.sillyspec/changes/archive/2026-11-29-hook-thin-flow-passthrough/requirements.md#FR-01
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-thin-flow-passthrough:flow:测试绑定FR-01
  tests: test/worktree-guard-thin-flow.test.mjs「[1] thin 已批准主仓写源码放行／autopilot 等价／多变更任一命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-thin-flow-passthrough
  status: active

## FR-docs-160 thin 变更存在但未批准：主仓写源码仍拦截，提示指向 flow approve --change 该变更名，且不再出现「没有检测到活跃的 SillySpec 流程」
变更：2026-11-29-hook-thin-flow-passthrough
状态：active
摘要：主路径；tier 不是 thin 不触发新提示
全文：.sillyspec/changes/archive/2026-11-29-hook-thin-flow-passthrough/requirements.md#FR-02
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-thin-flow-passthrough:flow:测试绑定FR-02
  tests: test/worktree-guard-thin-flow.test.mjs「[2] thin 未批准拦截且提示指向 flow approve／tier=thick 走原提示」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-thin-flow-passthrough
  status: active

## FR-docs-161 无 thin 变更的仓：拦截行为与提示原文与改前逐字一致（既有六个 worktree-guard 测试文件零改动全绿）
变更：2026-11-29-hook-thin-flow-passthrough
状态：active
摘要：主路径；完整流程阶段提示不变
全文：.sillyspec/changes/archive/2026-11-29-hook-thin-flow-passthrough/requirements.md#FR-03
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-thin-flow-passthrough:flow:测试绑定FR-03
  tests: test/worktree-guard-thin-flow.test.mjs「[3] 无 thin 零回归」 | test/worktree-guard.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-thin-flow-passthrough
  status: active

## FR-docs-162 完整流程不受影响：execute 期主仓写源码仍拦截、brainstorm 期仍拦截、quick 期行为不变、fail-closed（DB 缺失或损坏时仍拦截）不变
变更：2026-11-29-hook-thin-flow-passthrough
状态：active
摘要：execute 与已批准 thin 并存；DB 损坏时 fail-closed；archived 变更不参与
全文：.sillyspec/changes/archive/2026-11-29-hook-thin-flow-passthrough/requirements.md#FR-04
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-thin-flow-passthrough:flow:测试绑定FR-04
  tests: test/worktree-guard-thin-flow.test.mjs「[4] execute 并存仍拦／DB 损坏 fail-closed／archived 不参与」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-thin-flow-passthrough
  status: active

## FR-docs-163 thin 已批准时主仓 Bash 非危险命令（跑测试类）放行，危险黑名单命令（git commit、git push 等）仍拦截
变更：2026-11-29-hook-thin-flow-passthrough
状态：active
摘要：跑测试放行；显式 pathspec 提交放行；破坏性命令仍拦；未批准维持原行为
全文：.sillyspec/changes/archive/2026-11-29-hook-thin-flow-passthrough/requirements.md#FR-05
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-thin-flow-passthrough:flow:测试绑定FR-05
  tests: test/worktree-guard-thin-flow.test.mjs「[5] Bash：测试放行／pathspec 提交放行／破坏性仍拦／未批准原行为」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-thin-flow-passthrough
  status: active

## FR-docs-164 文档同步：worktree-and-guard.md 阶段门禁节描述新规则并更新 updated_at，troubleshooting.md 登记本坑
变更：2026-11-29-hook-thin-flow-passthrough
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-hook-thin-flow-passthrough/requirements.md#FR-06
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262

## FR-docs-165 活跃变更处于 brainstorm/plan/archive/scan 阶段时，主仓写源码与 Bash 非只读命令的拦截提示为该阶段的 STAGE_HINTS 提示，不再是「没有检测到活跃的 SillySpec 流程」
变更：2026-11-29-hook-stage-hint-readstage-fix
状态：active
摘要：brainstorm 阶段；Bash 同理；plan / archive / scan 各自命中
全文：.sillyspec/changes/archive/2026-11-29-hook-stage-hint-readstage-fix/requirements.md#FR-01
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-stage-hint-readstage-fix:flow:测试绑定FR-01
  tests: test/worktree-guard-thin-flow.test.mjs「[6] brainstorm/plan/archive/scan 阶段提示命中（不再是 (none)）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-stage-hint-readstage-fix
  status: active

## FR-docs-166 有 execute 或 quick 活跃变更时，readCurrentStage 仍优先返回 execute/quick，主仓写源码的拦截路径与提示与改前逐字一致
变更：2026-11-29-hook-stage-hint-readstage-fix
状态：active
摘要：execute 优先于更新的 brainstorm
全文：.sillyspec/changes/archive/2026-11-29-hook-stage-hint-readstage-fix/requirements.md#FR-02
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-stage-hint-readstage-fix:flow:测试绑定FR-02
  tests: test/worktree-guard-thin-flow.test.mjs「[7] execute 优先于更新的 brainstorm 活跃变更」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-stage-hint-readstage-fix
  status: active

## FR-docs-167 无任何 active 变更时仍返回 null、提示为既有 (none) 条目原文
变更：2026-11-29-hook-stage-hint-readstage-fix
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-hook-stage-hint-readstage-fix/requirements.md#FR-03
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-stage-hint-readstage-fix:flow:测试绑定FR-03
  tests: test/worktree-guard-thin-flow.test.mjs「3a 无 active 变更：原 (none) 提示不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-stage-hint-readstage-fix
  status: active

## FR-docs-168 thin 变更判定行为完全不变：已批准 thin 主仓写源码放行、未批准提示指向 flow approve，tier=thick 不触发 thin 新提示
变更：2026-11-29-hook-stage-hint-readstage-fix
状态：active
摘要：thin 已批准放行 / 未批准新提示；tier=thick 不触发 thin 新提示
全文：.sillyspec/changes/archive/2026-11-29-hook-stage-hint-readstage-fix/requirements.md#FR-04
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-stage-hint-readstage-fix:flow:测试绑定FR-04
  tests: test/worktree-guard-thin-flow.test.mjs「[1] 已批准放行／[2] 未批准新提示／2c2 tier=thick 不触发 thin 新提示」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-stage-hint-readstage-fix
  status: active

## FR-docs-169 fail-closed 不变：sillyspec.db 缺失或损坏时读阶段为 null，源码写拦截不误放行
变更：2026-11-29-hook-stage-hint-readstage-fix
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-hook-stage-hint-readstage-fix/requirements.md#FR-05
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-stage-hint-readstage-fix:flow:测试绑定FR-05
  tests: test/worktree-guard-thin-flow.test.mjs「4c DB 损坏：已批准 flow-state 不生效，拦截（fail-closed）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-stage-hint-readstage-fix
  status: active

## FR-docs-170 STAGE_HINTS 补齐 db 真实存在但缺条目的 scan 与 thin 两个键，避免这两类活跃变更仍落到 (none)
变更：2026-11-29-hook-stage-hint-readstage-fix
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-hook-stage-hint-readstage-fix/requirements.md#FR-06
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-stage-hint-readstage-fix:flow:测试绑定FR-06
  tests: test/worktree-guard-thin-flow.test.mjs「[6] scan/thin 条目存在且非 (none) 内容」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-stage-hint-readstage-fix
  status: active

## FR-docs-171 文档同步：worktree-and-guard.md 阶段门禁节说明阶段读取改为 execute/quick 优先否则 newest 真实阶段，并更新 updated_at
变更：2026-11-29-hook-stage-hint-readstage-fix
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-hook-stage-hint-readstage-fix/requirements.md#FR-07
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9

## FR-docs-172 测试：既有六个 worktree-guard 测试零改动全绿；worktree-guard-thin-flow.test.mjs 的 3b/3c/2c2 三条按新行为更新（它们此前刻意钉死了改前 (none) 行为）
变更：2026-11-29-hook-stage-hint-readstage-fix
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-hook-stage-hint-readstage-fix/requirements.md#FR-08
最近确认：e940fa98f34930a33b6b105ca026ded5845dcfc9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-hook-stage-hint-readstage-fix:flow:测试绑定FR-08
  tests: test/worktree-guard-thin-flow.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-hook-stage-hint-readstage-fix
  status: active

## FR-docs-173 清理只删确定可再生的缓存子项（artifacts/scan-runs/scan-projects.json/postcheck-result.json/step-guides/step-guide-state/logs/tmp），未知子项一律保留
变更：2026-11-30-runtime-cleanup-blacklist
状态：active
摘要：未知子项与缓存并存
场景正文：
- 场景：未知子项与缓存并存 — Given `.runtime/` 下同时存在 `artifacts/`（缓存）与 `unknown-dir/`（未知）；When 执行 cleanupRuntimeResidue；Then `artifacts/` 被删除，`unknown-dir/` 原样保留
全文：.sillyspec/changes/archive/2026-11-30-runtime-cleanup-blacklist/requirements.md#FR-01
最近确认：3b79a05cb8f9a7638b6fba116a03f9296cb91a76

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-runtime-cleanup-blacklist:flow:测试绑定FR-01
  tests: test/runtime-cleanup-blacklist-guard.test.mjs「可重建缓存删除且未知子项保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-runtime-cleanup-blacklist
  status: active

## FR-docs-174 state/ temp/ stage-reviews/ stage-reviews-shadow/ merge-backups/ user-inputs.md 保留
变更：2026-11-30-runtime-cleanup-blacklist
状态：active
摘要：平台接管首次 run 的清理
场景正文：
- 场景：平台接管首次 run 的清理 — Given `.runtime/` 含 state/（sync-conflict 文件）、temp/（sillyspec.db.bak）、stage-reviews/、us；When 执行 cleanupRuntimeResidue；Then 五者全部原样保留
全文：.sillyspec/changes/archive/2026-11-30-runtime-cleanup-blacklist/requirements.md#FR-02
最近确认：3b79a05cb8f9a7638b6fba116a03f9296cb91a76

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-runtime-cleanup-blacklist:flow:测试绑定FR-02
  tests: test/runtime-cleanup-blacklist-guard.test.mjs「状态与证据面保留」 | test/runtime-cleanup-keeps-worktree.test.mjs「user-inputs.md 应保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-runtime-cleanup-blacklist
  status: active

## FR-docs-175 真实资产判定兼认 .runtime/sillyspec.db（新布局）
变更：2026-11-30-runtime-cleanup-blacklist
状态：active
摘要：纯新布局库
场景正文：
- 场景：纯新布局库 — Given `legacyDir` 仅有 `.runtime/sillyspec.db`（无 changes/ 与 projects/）；When 调用 hasRealLocalAssets(legacyDir)；Then 返回 true（走保留清理分支，不整删目录含 local.yaml）
全文：.sillyspec/changes/archive/2026-11-30-runtime-cleanup-blacklist/requirements.md#FR-03
最近确认：3b79a05cb8f9a7638b6fba116a03f9296cb91a76

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-runtime-cleanup-blacklist:flow:测试绑定FR-03
  tests: test/runtime-cleanup-blacklist-guard.test.mjs「hasRealLocalAssets 兼认 .runtime/sillyspec.db」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-runtime-cleanup-blacklist
  status: active

## FR-docs-176 新增回归测试覆盖保留/删除两侧并跑绿，同步 file-lifecycle.md
变更：2026-11-30-runtime-cleanup-blacklist
状态：active
摘要：回归与文档同步
场景正文：
- 场景：回归与文档同步 — Given 新测试文件 runtime-cleanup-blacklist-guard.test.mjs；When 运行该文件与既有 runtime-cleanup-keeps-worktree.test.mjs；Then 全绿；file-lifecycle.md 描述与新实现一致
全文：.sillyspec/changes/archive/2026-11-30-runtime-cleanup-blacklist/requirements.md#FR-04
最近确认：3b79a05cb8f9a7638b6fba116a03f9296cb91a76

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-runtime-cleanup-blacklist:flow:测试绑定FR-04
  tests: test/runtime-cleanup-blacklist-guard.test.mjs「保留/删除两侧全绿」 | test/runtime-cleanup-keeps-worktree.test.mjs「Bug A 回归全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-runtime-cleanup-blacklist
  status: active

## FR-docs-177 新增 recordWrite 并在 PostToolUse(Write|Edit|MultiEdit) 时重记基线，同会话连续编辑不被误拦
变更：2026-11-30-file-guard-write-rebaseline
状态：active
摘要：连续两次编辑
场景正文：
- 场景：连续两次编辑 — Given 同一会话已 Read 监控面文件，PreToolUse 放行第一次 Edit 并写后重记基线；When 第二次 Edit 前的 PreToolUse 校验；Then 不被拦截（基线已推进到写后内容）
全文：.sillyspec/changes/archive/2026-11-30-file-guard-write-rebaseline/requirements.md#FR-01
最近确认：084b7bb8f0d28e6220c602921e0b8b2a6a0376ff

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-file-guard-write-rebaseline:flow:测试绑定FR-01
  tests: test/file-guard-write-rebaseline.test.mjs「写后重记：连续两次编辑不被拦」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-file-guard-write-rebaseline
  status: active

## FR-docs-178 外部改写仍被 stale-read 拦截（保护不降级）
变更：2026-11-30-file-guard-write-rebaseline
状态：active
摘要：读后被他人改写
场景正文：
- 场景：读后被他人改写 — Given 会话 Read 文件后（未写），文件被其他进程改写；When 本会话写前校验；Then 拦截（stale-read）
全文：.sillyspec/changes/archive/2026-11-30-file-guard-write-rebaseline/requirements.md#FR-02
最近确认：084b7bb8f0d28e6220c602921e0b8b2a6a0376ff

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-file-guard-write-rebaseline:flow:测试绑定FR-02
  tests: test/file-guard-write-rebaseline.test.mjs「读后被外部改写仍被拦」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-file-guard-write-rebaseline
  status: active

## FR-docs-179 新增回归测试覆盖两态，hook 脚本与文档 matcher 同步
变更：2026-11-30-file-guard-write-rebaseline
状态：active
摘要：两态回归与文档
场景正文：
- 场景：两态回归与文档 — Given 新测试文件 file-guard-write-rebaseline.test.mjs；When 运行该测试；Then 全绿；文档 matcher 为 `Read|Write|Edit|MultiEdit`
全文：.sillyspec/changes/archive/2026-11-30-file-guard-write-rebaseline/requirements.md#FR-03
最近确认：084b7bb8f0d28e6220c602921e0b8b2a6a0376ff

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-file-guard-write-rebaseline:flow:测试绑定FR-03
  tests: test/file-guard-write-rebaseline.test.mjs「两态回归全绿」 | test/file-guard.test.mjs「file-guard 既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-file-guard-write-rebaseline
  status: active

## FR-docs-180 brainstorm 评审清单新增清单外开放发现项
变更：2026-11-30-review-open-finding
状态：active
摘要：Design Grill 渲染
全文：.sillyspec/changes/archive/2026-11-30-review-open-finding/requirements.md#FR-01
最近确认：b103b74b319120c515c98942e8e1a337b03df1fb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-review-open-finding:flow:测试绑定FR-01
  tests: test/stage-review-checklist.test.mjs「内嵌迁移前快照逐条比对」 | test/stage-review-checklist.test.mjs「四 stage prompt 渲染产物含全部条目字面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-review-open-finding
  status: active

## FR-docs-181 轻量评审检查单新增同口径开放发现项
变更：2026-11-30-review-open-finding
状态：active
摘要：轻量变更收口评审任务书
全文：.sillyspec/changes/archive/2026-11-30-review-open-finding/requirements.md#FR-02
最近确认：b103b74b319120c515c98942e8e1a337b03df1fb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-review-open-finding:flow:测试绑定FR-02
  tests: test/flow-review.test.mjs「任务书检查单含开放发现项」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-review-open-finding
  status: active

## FR-docs-182 测试同步且全绿
变更：2026-11-30-review-open-finding
状态：active
摘要：快照与渲染断言
全文：.sillyspec/changes/archive/2026-11-30-review-open-finding/requirements.md#FR-03
最近确认：b103b74b319120c515c98942e8e1a337b03df1fb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-review-open-finding:flow:测试绑定FR-03
  tests: test/flow-review.test.mjs「任务书检查单含开放发现项」 | test/stage-review-checklist.test.mjs「内嵌迁移前快照逐条比对」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-review-open-finding
  status: active

## FR-docs-183 step 2 --done 带 scan_projects 后 DB 步骤表仍为 11 步，无 [项目名] 后缀步骤
变更：2026-11-30-scan-perproject-expand-retire
状态：active
摘要：主路径；多项目
全文：.sillyspec/changes/archive/2026-11-30-scan-perproject-expand-retire/requirements.md#FR-01
最近确认：9908842625a9f92dd54273a5eeeaf7f7b1911dd5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-perproject-expand-retire:flow:测试绑定FR-01
  tests: test/run-complete-step-scan.test.mjs「scan step2 完成后步骤表仍为 11 步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-perproject-expand-retire
  status: active

## FR-docs-184 后续 run scan 不再出现「步骤表与当前定义漂移」警告
变更：2026-11-30-scan-perproject-expand-retire
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-perproject-expand-retire/requirements.md#FR-02
最近确认：9908842625a9f92dd54273a5eeeaf7f7b1911dd5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-perproject-expand-retire:flow:测试绑定FR-02
  tests: test/run-complete-step-scan.test.mjs「后续 run scan 无步骤表漂移警告」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-perproject-expand-retire
  status: active

## FR-docs-185 自动注册 projects/<id>.yaml 改写相对路径（与仓内现存 yaml 口径一致）
变更：2026-11-30-scan-perproject-expand-retire
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-perproject-expand-retire/requirements.md#FR-03
最近确认：9908842625a9f92dd54273a5eeeaf7f7b1911dd5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-perproject-expand-retire:flow:测试绑定FR-03
  tests: test/run-complete-step-scan.test.mjs「自动注册 projects/<id>.yaml 写相对路径」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-perproject-expand-retire
  status: active

## FR-docs-186 test/run-complete-step-scan.test.mjs 改为断言上述两点，跑绿
变更：2026-11-30-scan-perproject-expand-retire
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-perproject-expand-retire/requirements.md#FR-04
最近确认：9908842625a9f92dd54273a5eeeaf7f7b1911dd5

## FR-docs-187 docs/sillyspec/file-lifecycle.md:284 改为 11 步并删「动态展开项目级步骤」描述
变更：2026-11-30-scan-perproject-expand-retire
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-perproject-expand-retire/requirements.md#FR-05
最近确认：9908842625a9f92dd54273a5eeeaf7f7b1911dd5

## FR-docs-188 他变更处于 execute 时，已批准 thin 变更在主仓写源码不再被拦（单测覆盖）
变更：2026-11-30-thin-passthrough-parallel-execute
状态：active
摘要：并行 execute 存在时 thin 主仓写源码；并行 execute 存在时 thin 主仓 Bash 交付命令
全文：.sillyspec/changes/archive/2026-11-30-thin-passthrough-parallel-execute/requirements.md#FR-01
最近确认：47902713dfe7ea66fd10b5f946fdc96d672e8978

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-thin-passthrough-parallel-execute:flow:测试绑定FR-01
  tests: test/worktree-guard-thin-flow.test.mjs「并行 execute 存在时已批准 thin Bash 交付命令放行」 | test/worktree-guard-thin-flow.test.mjs「并行 execute 存在时已批准 thin 主仓 Write/Edit 放行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-thin-passthrough-parallel-execute
  status: active

## FR-docs-189 目标文件命中活跃 execute 变更 design 交付清单时 thin 放行不生效、仍拦（单测覆盖）
变更：2026-11-30-thin-passthrough-parallel-execute
状态：active
摘要：目标文件属于 execute 变更交付面
全文：.sillyspec/changes/archive/2026-11-30-thin-passthrough-parallel-execute/requirements.md#FR-02
最近确认：47902713dfe7ea66fd10b5f946fdc96d672e8978

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-thin-passthrough-parallel-execute:flow:测试绑定FR-02
  tests: test/worktree-guard-thin-flow.test.mjs「目标文件命中 execute 变更 design 清单仍拦并指名归属」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-thin-passthrough-parallel-execute
  status: active

## FR-docs-190 无 thin / thin 未批准 / 全项目无 execute 时，原拦截与放行行为逐字不变（回归单测）
变更：2026-11-30-thin-passthrough-parallel-execute
状态：active
摘要：已批准 thin 无并行 execute（原路径零回归）；无 thin 变更
全文：.sillyspec/changes/archive/2026-11-30-thin-passthrough-parallel-execute/requirements.md#FR-03
最近确认：47902713dfe7ea66fd10b5f946fdc96d672e8978

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-thin-passthrough-parallel-execute:flow:测试绑定FR-03
  tests: test/worktree-guard-thin-flow.test.mjs「已批准 thin 无并行 execute 原路径零回归」 | test/worktree-guard-thin-flow.test.mjs「无 thin / 未批准 / thick / archived / DB 损坏 fail-closed 回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-thin-passthrough-parallel-execute
  status: active

## FR-docs-191 变更相关测试与 lint 实测通过（flow done 实测门）
变更：2026-11-30-thin-passthrough-parallel-execute
状态：active
摘要：收口实测
全文：.sillyspec/changes/archive/2026-11-30-thin-passthrough-parallel-execute/requirements.md#FR-04
最近确认：47902713dfe7ea66fd10b5f946fdc96d672e8978

## FR-docs-192 本地模式缺必需文档时 runScanPostCheck 返回 failed_post_check（与平台同款），handleScanStageCompleted 本地分支落 stageData.status 并阻断完成
变更：2026-11-30-scan-postcheck-hardening
状态：active
摘要：主路径；文档齐全
全文：.sillyspec/changes/archive/2026-11-30-scan-postcheck-hardening/requirements.md#FR-01
最近确认：ca4f77022a7317a6f85a0a0cd6e2d524fcea6712

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-postcheck-hardening:flow:测试绑定FR-01
  tests: test/scan-postcheck-local-hardening.test.mjs「本地缺文档 → failed_post_check」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-postcheck-hardening
  status: active

## FR-docs-193 failed_post_check 后 run brainstorm 被 stage-contract 门控拒绝（既有 :872 链路生效）
变更：2026-11-30-scan-postcheck-hardening
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-postcheck-hardening/requirements.md#FR-02
最近确认：ca4f77022a7317a6f85a0a0cd6e2d524fcea6712

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-postcheck-hardening:flow:测试绑定FR-02
  tests: test/scan-postcheck-local-hardening.test.mjs「scan failed_post_check 时 checkTransition 拒绝 brainstorm」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-postcheck-hardening
  status: active

## FR-docs-194 runScanPostCheck 按 projects/*.yaml 注册表遍历所有项目；无注册时回退 basename(cwd)（存量兼容）
变更：2026-11-30-scan-postcheck-hardening
状态：active
摘要：多项目部分缺失；无注册回退
全文：.sillyspec/changes/archive/2026-11-30-scan-postcheck-hardening/requirements.md#FR-03
最近确认：ca4f77022a7317a6f85a0a0cd6e2d524fcea6712

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-postcheck-hardening:flow:测试绑定FR-03
  tests: test/scan-postcheck-registry.test.mjs「按注册表遍历：多项目部分缺失 failed / 无注册回退 basename」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-postcheck-hardening
  status: active

## FR-docs-195 docs/prompt/scan.md 的 Step 1/4/11 与 _extracted.json 逐字一致（noAI 空 prompt + 新 outputHint）
变更：2026-11-30-scan-postcheck-hardening
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-postcheck-hardening/requirements.md#FR-04
最近确认：ca4f77022a7317a6f85a0a0cd6e2d524fcea6712

## FR-docs-196 scan-profile.js 注释与 maxDocs 同 SCAN_REQUIRED_DOCS_QUICK 4 份一致；scanFinalize 注释去掉「throw」措辞
变更：2026-11-30-scan-postcheck-hardening
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-postcheck-hardening/requirements.md#FR-05
最近确认：ca4f77022a7317a6f85a0a0cd6e2d524fcea6712

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-postcheck-hardening:flow:测试绑定FR-05
  tests: test/scan-profile.test.mjs「quick profile maxDocs 与 SCAN_REQUIRED_DOCS_QUICK 一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-postcheck-hardening
  status: active

## FR-docs-197 runScanPostCheck 不再产生 api_error_529 / rate_limit_exhausted check；outputText 参数保留并注释已不使用
变更：2026-11-30-scan-p2-cleanup
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-p2-cleanup/requirements.md#FR-01
最近确认：4651edd68af64ed5341d5afd4790444c3fc1c3f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-p2-cleanup:flow:测试绑定FR-01
  tests: test/scan-postcheck.test.mjs「outputText 含 API 529 不再产生 warning」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-p2-cleanup
  status: active

## FR-docs-198 standard 档步骤表中「断点续扫检测」不再被 skipped（仅「生成业务流程和术语表（可选）」跳过）
变更：2026-11-30-scan-p2-cleanup
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-p2-cleanup/requirements.md#FR-02
最近确认：4651edd68af64ed5341d5afd4790444c3fc1c3f6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-p2-cleanup:flow:测试绑定FR-02
  tests: test/scan-profile.test.mjs「standard 档不跳过断点续扫检测」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-p2-cleanup
  status: active

## FR-docs-199 frontmatter header 窗口统一为 FRONTMATTER_HEADER_WINDOW=600，postcheck/backfill/stamp 三处共用
变更：2026-11-30-scan-p2-cleanup
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-p2-cleanup/requirements.md#FR-03
最近确认：4651edd68af64ed5341d5afd4790444c3fc1c3f6

## FR-docs-200 .sillyspec/docs/sillyspec/scan/ARCHITECTURE.md 不再出现「perProject 步骤按项目展开」描述，引用行号有效
变更：2026-11-30-scan-p2-cleanup
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-p2-cleanup/requirements.md#FR-04
最近确认：4651edd68af64ed5341d5afd4790444c3fc1c3f6

## FR-docs-201 相关测试改/增后跑绿（scan-postcheck、scan-profile）
变更：2026-11-30-scan-p2-cleanup
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-p2-cleanup/requirements.md#FR-05
最近确认：4651edd68af64ed5341d5afd4790444c3fc1c3f6

## FR-docs-202 runDecisionRules 未接线状态显式标注（含接线热点）
变更：2026-11-30-misc-loose-ends-sweep
状态：active
摘要：标注
场景正文：
- 场景：标注 — Given src/docs-check.js；When 检查；Then 含「未接线」与热点说明；函数仍可导出调用且缺库返回 empty
全文：.sillyspec/changes/archive/2026-11-30-misc-loose-ends-sweep/requirements.md#FR-01
最近确认：71e3815752a2073bb846b22bd9cfa8afbecb252a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-misc-loose-ends-sweep:flow:测试绑定FR-01
  tests: test/misc-loose-ends-sweep.test.mjs「未接线函数行为不变：缺库零信号返回 empty」 | test/misc-loose-ends-sweep.test.mjs「未接线状态与接线注意有显式标注」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-misc-loose-ends-sweep
  status: active

## FR-docs-203 知识库同步锁落点回归修复（knowledgeRoot 根，不凭空建子目录）
变更：2026-11-30-misc-loose-ends-sweep
状态：active
摘要：零输出不建子目录
场景正文：
- 场景：零输出不建子目录 — Given needsWait 条目不写盘；When distillIntoKnowledge；Then knowledge/decisions 目录不存在
全文：.sillyspec/changes/archive/2026-11-30-misc-loose-ends-sweep/requirements.md#FR-02
最近确认：71e3815752a2073bb846b22bd9cfa8afbecb252a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-misc-loose-ends-sweep:flow:测试绑定FR-02
  tests: test/decisions-lifecycle.test.mjs「缺否决理由/复潮条件 → needsWait 非空且未写盘（无目录零输出）」 | test/knowledge-write-atomic.test.mjs「原子写源码契约：两模块域文件写入走 writeAtomicSync 且用同步锁」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-misc-loose-ends-sweep
  status: active

## FR-docs-204 文档重锚与相关面全绿
变更：2026-11-30-misc-loose-ends-sweep
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given 相关测试面；When 运行；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-misc-loose-ends-sweep/requirements.md#FR-03
最近确认：71e3815752a2073bb846b22bd9cfa8afbecb252a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-misc-loose-ends-sweep:flow:测试绑定FR-03
  tests: test/decisions-lifecycle.test.mjs「提炼幂等与版本前进」 | test/doc-ref-check.test.mjs「docs 引用既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-misc-loose-ends-sweep
  status: active

## FR-docs-205 prompt.js/gates.js 等渲染点在 dbProjectName 为占位 "project" 时回退 basename(cwd)，scan DOCS_ROOT 不再渲染 docs/project/
变更：2026-11-30-scan-toolchain-fixes
状态：active
摘要：主路径；正常项目名
全文：.sillyspec/changes/archive/2026-11-30-scan-toolchain-fixes/requirements.md#FR-01
最近确认：f05103f4d58e9db124003913857c4e866180600c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-toolchain-fixes:flow:测试绑定FR-01
  tests: test/project-name-fallback.test.mjs「占位 project 回退 basename / 正常名不回退」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-toolchain-fixes
  status: active

## FR-docs-206 src/stages/scan.js step 5 的引用纪律段明示「符号与引用同行 + 含大写/_/.$」规则；docs/prompt/scan.md 同步
变更：2026-11-30-scan-toolchain-fixes
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-toolchain-fixes/requirements.md#FR-02
最近确认：f05103f4d58e9db124003913857c4e866180600c

## FR-docs-207 executeScanFinalize 的 git add 精确到本次扫描项目 docs/<p>/scan 与 knowledge 5 个已知文件，不夹带 dashboard/SillyHub
变更：2026-11-30-scan-toolchain-fixes
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-toolchain-fixes/requirements.md#FR-03
最近确认：f05103f4d58e9db124003913857c4e866180600c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-scan-toolchain-fixes:flow:测试绑定FR-03
  tests: test/scan-finalize-add-scope.test.mjs「finalize 只暂存本次项目 scan 与 knowledge 已知文件」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-scan-toolchain-fixes
  status: active

## FR-docs-208 相关测试（scan 相关 + 新增 project 回退用例）跑绿
变更：2026-11-30-scan-toolchain-fixes
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-30-scan-toolchain-fixes/requirements.md#FR-04
最近确认：f05103f4d58e9db124003913857c4e866180600c

## FR-docs-209 §6 样例 PostToolUse matcher 改为 Read|Write|Edit|MultiEdit
变更：2026-12-01-file-guard-doc-matcher-sync
状态：active
摘要：照 §6 样例装用户级 hook
全文：.sillyspec/changes/archive/2026-12-01-file-guard-doc-matcher-sync/requirements.md#FR-01
最近确认：e8979134ae61f570e4f234981c4aef561104c5b6

## FR-docs-210 §1 机制补写后重记基线条目，与 recordWrite 实现一致
变更：2026-12-01-file-guard-doc-matcher-sync
状态：active
摘要：读者按 §1 理解连续编辑为何不误拦
全文：.sillyspec/changes/archive/2026-12-01-file-guard-doc-matcher-sync/requirements.md#FR-02
最近确认：e8979134ae61f570e4f234981c4aef561104c5b6

## FR-docs-211 全文无残留 Read-only matcher 样例
变更：2026-12-01-file-guard-doc-matcher-sync
状态：active
摘要：全文检索只读 matcher
全文：.sillyspec/changes/archive/2026-12-01-file-guard-doc-matcher-sync/requirements.md#FR-03
最近确认：e8979134ae61f570e4f234981c4aef561104c5b6

## FR-docs-212 multi-agent-platform 的 .claude/settings.json PostToolUse matcher 同步为写类全量
变更：2026-12-01-file-guard-doc-matcher-sync
状态：active
摘要：该仓会话连续编辑 spec 文档
全文：.sillyspec/changes/archive/2026-12-01-file-guard-doc-matcher-sync/requirements.md#FR-04
最近确认：e8979134ae61f570e4f234981c4aef561104c5b6
