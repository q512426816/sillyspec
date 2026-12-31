---
author: sillyspec-fr-index
created_at: 2026-09-22T09:42:59.537Z
---

# FR 索引 — sync

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/sync.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-sync-001 watcher 事件三源解耦（承接 FR-core-engine-003 观察指标事件流的独立事件面）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-001@v1
场景正文：
- 场景：默认场景 — Given 活跃 change 且 watcher 拉起（detached+单飞锁+心跳租约）；When change 子树文件签名变化/git 新提交/工件出现或翻格；Then watcher-events-<change>.jsonl 追加事件（ts/kind/stage/detail/**provisional:true**），
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-01
最近确认：2bd35703

## FR-sync-002 阶段推断与墙钟拆账
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-001@v1
场景正文：
- 场景：默认场景 — Given 产物 mtime 序列（proposal.md→requirements.md→design.md→tasks.md→checkbox 翻格→；When watcher 聚合执行；Then 每事件带推断 stage 字段；watcher-stage-timing-<change>.json 落阶段耗时拆账
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-02
最近确认：2bd35703

## FR-sync-003 协议必需交互=2（协议形状属性，机械 harness 可验）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given flow:thin（缺省）且新任务；When harness 无 agent 走薄跑道；Then CLI 必需调用恰为 flow start 与 flow done 两次；中间零协议必需交互
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-03
最近确认：2bd35703

## FR-sync-004 flow start 一次下发（含显式档入口）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given flow start --change <名> --input "<任务原话>" [--thick|--with-tasks]；When 执行；Then 建 change（initChange 语义：目录+stages 行；ghost 免疫）+机器起草四件+输出
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-04
最近确认：2bd35703

## FR-sync-005 flow done 唯一裁决点（幂等原子，fail-closed 三句钉死）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-003@v1
场景正文：
- 场景：默认场景 — Given flow done --change <名>；When 执行六子步（工件校验/账本对账/探针/distill/归档/事件收口）；Then 每子步查自身完成标记（幂等跳过）；中段失败精确报告已完成子步；重入断点续；
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-05
最近确认：2bd35703

## FR-sync-006 thin|legacy 开关
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given local.yaml flow 键（config-schema 注册）；When flow:legacy（或一行改回）；Then 既有 run <stage> 全族行为逐字不变；thin change 上跑 run <stage>=该 change 回 legacy
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-06
最近确认：2bd35703

## FR-sync-007 全件机器起草（工件回填轮=0，任务卡分岔）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-004@v1
场景正文：
- 场景：默认场景 — Given flow start 起草 proposal（--input 转写）/requirements（机械摘成功标准）/tasks（机械推导）/；When 薄跑道会话进行；Then agent 会话内 .sillyspec 写入仅例外裁决（AGENT 槽填充/amend-draft 留痕）——harness 验
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-07
最近确认：2bd35703

## FR-sync-008 机器稿指纹与篡改门禁（verify-draft 三件套泛化）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-004@v1
场景正文：
- 场景：默认场景 — Given 机器段以 MACHINE-DRAFT sha256 标记对包裹+draft-ledger 台账（首版原文永存）；When flow done 验收；Then 三态拒收：标记删除/内容哈希失配/手工重锚未审计；AGENT 槽合法放行；
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-08
最近确认：2bd35703

## FR-sync-009 编辑距离路由信号（advisory 定案）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-005@v1
场景正文：
- 场景：默认场景 — Given agent 经 flow amend-draft 改写机器段（唯一合法通道）；When CLI 计算 ledger 首版原文 vs 当前内容的行级 editRatio；Then editRatio>阈值（flow.edit_ratio_threshold 缺省 0.5）→ **测绿可薄档过**（advisory
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-09
最近确认：2bd35703

## FR-sync-010 失败触发升级（不靠 agent 主动）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-005@v1
场景正文：
- 场景：默认场景 — Given flow done 的 verify 失败/审查否决/distill rejected|needsWait；When 升级判定执行；Then flow-state tier:thick+upgrade_reason，剩余流程按厚档走（完整仪式）；
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-10
最近确认：2bd35703

## FR-sync-011 plan 提示词反细拆（协议税源头修正）
变更：2026-09-22-r7-protocol-surgery
状态：active
摘要：默认场景
依据决策：D-006@v1
场景正文：
- 场景：默认场景 — Given plan 阶段步骤指引文本（src/stages/plan.js）；When agent 按指引分解任务；Then 默认「实现+单测同卡」；不出现「纯接线/纯 module-map 录入/纯全量回归绿」独立成卡的
全文：.sillyspec/changes/archive/2026-09-22-r7-protocol-surgery/requirements.md#FR-11
最近确认：2bd35703

## FR-sync-012 哨兵规则引擎（四规则，恒 advisory）
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-01
最近确认：dd7efa44

## FR-sync-013 假勾选规则（fake-check）
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-02
最近确认：dd7efa44

## FR-sync-014 改测试凑绿规则（test-tamper）
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-03
最近确认：dd7efa44

## FR-sync-015 范围漂移规则（scope-drift）
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-04
最近确认：dd7efa44

## FR-sync-016 停滞规则（stall，分相位阈值）
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-05
最近确认：dd7efa44

## FR-sync-017 事件模型扩展（advisory 面与真相库隔离）
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-06
最近确认：dd7efa44

## FR-sync-018 L0 纯函数（detectFakeCheckCompletion，本批不接线）
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-07
最近确认：dd7efa44

## FR-sync-019 水位回补（幂等，修面板连续性）
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-08
最近确认：dd7efa44

## FR-sync-020 run 族最小挂点
变更：2026-09-23-sentinel-rules
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-23-sentinel-rules/requirements.md#FR-09
最近确认：dd7efa44

## FR-sync-021 断裂语义收窄
变更：2026-09-26-watcher-timeline-p2
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 事件流翻格计数中段不衔接（某拍 from 不等于游标）；When inferFlipTimes 判定；Then 标 broken 且该拍起不再赋值；计数链完整但未覆盖全部任务（尾部未勾）不标 broken
全文：.sillyspec/changes/archive/2026-09-26-watcher-timeline-p2/requirements.md#FR-01
最近确认：6328ddda2229a76c82273efe7743b8efd9ca92cc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-watcher-timeline-p2:flow:FR-01
  tests: test/watcher-timeline.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-watcher-timeline-p2
  status: active

## FR-sync-022 已勾缺时刻的渲染层标注
变更：2026-09-26-watcher-timeline-p2
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given tasks.md 某任务已勾但推断时刻为 null（观测盲窗/水位丢失）；When renderTimeline 渲染任务面；Then 该任务行时刻列显示 ?，表下注记「已勾任务缺推断时刻」；不再以笼统断裂注覆盖此形态
全文：.sillyspec/changes/archive/2026-09-26-watcher-timeline-p2/requirements.md#FR-02
最近确认：6328ddda2229a76c82273efe7743b8efd9ca92cc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-watcher-timeline-p2:flow:FR-02
  tests: test/watcher-timeline.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-watcher-timeline-p2
  status: active

## FR-sync-023 逐阶段墙钟输出
变更：2026-09-26-watcher-timeline-p2
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 事件流含带 stage 的事件；When renderTimeline 渲染统计段；Then 输出「阶段墙钟」行——复用 watcher 的 aggregateStageTiming 聚合，每阶段 first→last 差按时/分格式化
全文：.sillyspec/changes/archive/2026-09-26-watcher-timeline-p2/requirements.md#FR-03
最近确认：6328ddda2229a76c82273efe7743b8efd9ca92cc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-watcher-timeline-p2:flow:FR-03
  tests: test/watcher-timeline.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-watcher-timeline-p2
  status: active

## FR-sync-024 双路径探测用例
变更：2026-09-26-watcher-timeline-p2
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given loadChangeTasks 为活跃>归档双路径探测函数；When tmpdir 下构造活跃/归档/双缺失三种盘面；Then 活跃优先、归档回退、双缺失返回 null——由 test/watcher-timeline.test.mjs 新用例钉住（修正主变更 FR-02 豁免理由失实）
全文：.sillyspec/changes/archive/2026-09-26-watcher-timeline-p2/requirements.md#FR-04
最近确认：6328ddda2229a76c82273efe7743b8efd9ca92cc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-watcher-timeline-p2:flow:FR-04
  tests: test/watcher-timeline.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-watcher-timeline-p2
  status: active

## FR-sync-025 套件实测全绿
变更：2026-09-26-watcher-timeline-p2
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 本变更触及 src/ 与 test/；When 运行 npm run test:core 与 npm run lint；Then 全部通过
全文：.sillyspec/changes/archive/2026-09-26-watcher-timeline-p2/requirements.md#FR-05
最近确认：6328ddda2229a76c82273efe7743b8efd9ca92cc

## FR-sync-026 ruleFakeCheck 与 fake-check-cleared 消解机制从 watcher.j
变更：2026-09-29-watcher-fakecheck-retire
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When ruleFakeCheck 与 fake-check-cleared 消解机制从 watcher.js 移除（含 state.fakeCheckPending；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-watcher-fakecheck-retire/requirements.md#FR-01
最近确认：0972a16c61f70b38c27ee28798adea489f6920e9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-29-watcher-fakecheck-retire:flow:FR-01
  tests: test/sentinel-rules.test.mjs「R1 已退役…」 | test/sentinel-rules.test.mjs「R1 退役钉…」 | test/watcher.test.mjs「fake-check 生成器已退役…」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-29-watcher-fakecheck-retire
  status: active

## FR-sync-027 其余 watcher 规则零改动
变更：2026-09-29-watcher-fakecheck-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 其余 watcher 规；Then 零改动
全文：.sillyspec/changes/archive/2026-09-29-watcher-fakecheck-retire/requirements.md#FR-02
最近确认：0972a16c61f70b38c27ee28798adea489f6920e9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-29-watcher-fakecheck-retire:flow:FR-02
  tests: test/sentinel-rules.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-29-watcher-fakecheck-retire
  status: active

## FR-sync-028 watcher-alerts/watcher-timeline/watcher 测试中 fake-c
变更：2026-09-29-watcher-fakecheck-retire
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When watcher-alerts/watcher-timeline/watcher 测试中 fake-check 相关 fixture 与断言适配，全量 npm t；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-watcher-fakecheck-retire/requirements.md#FR-03
最近确认：0972a16c61f70b38c27ee28798adea489f6920e9

## FR-sync-029 纯勾选翻格（任务行文本零改动）的 tasksRewriteRatio 必须为 0 且不触发标记
变更：2026-10-05-hindsight-checkbox-noise
状态：active
摘要：全勾零改写
全文：.sillyspec/changes/archive/2026-10-05-hindsight-checkbox-noise/requirements.md#FR-01
最近确认：f689d82f93ee0c0978221d01ff84703090e1946f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-hindsight-checkbox-noise:flow:测试绑定FR-01
  tests: test/route-hindsight.test.mjs「⑤ 勾选翻格零信号：全勾零改写 ratio=0 且不标记」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-hindsight-checkbox-noise
  status: active

## FR-sync-030 勾选翻格叠加真实任务文本改写时，改写比只按文本改写行计（翻格不稀释不虚增）
变更：2026-10-05-hindsight-checkbox-noise
状态：active
摘要：翻格+单行文本改写
全文：.sillyspec/changes/archive/2026-10-05-hindsight-checkbox-noise/requirements.md#FR-02
最近确认：f689d82f93ee0c0978221d01ff84703090e1946f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-hindsight-checkbox-noise:flow:测试绑定FR-02
  tests: test/route-hindsight.test.mjs「⑤ 翻格+真实改写只计文本行（ratio=0.25）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-hindsight-checkbox-noise
  status: active

## FR-sync-031 design 比对面不做勾选归一（design 文本含 checkbox 形态差异仍计改写）；单测覆盖上述三情形
变更：2026-10-05-hindsight-checkbox-noise
状态：active
摘要：design 面口径不变
全文：.sillyspec/changes/archive/2026-10-05-hindsight-checkbox-noise/requirements.md#FR-03
最近确认：f689d82f93ee0c0978221d01ff84703090e1946f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-hindsight-checkbox-noise:flow:测试绑定FR-03
  tests: test/route-hindsight.test.mjs「⑤ design 面不归一：checkbox 形态差异仍计改写」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-hindsight-checkbox-noise
  status: active

## FR-sync-032 watcher.inferEvents：非 tasks 阶段文件（design.md 形态）首现带预勾框不再发 task-done；tasks.md 首现带已勾格仍发（保住「tasks.md 整卡预勾创建」的真实捕捉面）
变更：2026-10-08-batch-tick-false-positive
状态：active
摘要：design.md 整体写盘；tasks.md 整卡预勾创建
全文：.sillyspec/changes/archive/2026-10-08-batch-tick-false-positive/requirements.md#FR-01
最近确认：b125a8940021463953eae7f26d8a24e083acba31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-batch-tick-false-positive:flow:测试绑定FR-01
  tests: test/watcher.test.mjs「inferEvents: 非任务面首现预勾不发 task-done；tasks.md 首现带勾仍发（2026-10-08-batch-tick-false-positive）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-batch-tick-false-positive
  status: active

## FR-sync-033 detectBatchCheckCadence 只消费 stage='tasks' 事件（纵深防御）；混流（design 0→8 + 六次独立 tick）判无单拍跳；tasks 段无 CLI 覆盖的单拍大跳仍可检出
变更：2026-10-08-batch-tick-false-positive
状态：active
摘要：误伤回归（真实事故流）；真实单拍仍可检出
全文：.sillyspec/changes/archive/2026-10-08-batch-tick-false-positive/requirements.md#FR-02
最近确认：b125a8940021463953eae7f26d8a24e083acba31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-batch-tick-false-positive:flow:测试绑定FR-02
  tests: test/sentinel-rules.test.mjs「节奏 单任务变更 0→1 不判；design 阶段出域（契约刷新 2026-10-08-batch-tick-false-positive）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-batch-tick-false-positive
  status: active

## FR-sync-034 既有 watcher/sentinel 相关测试全绿 + 新增误伤场景回归测试
变更：2026-10-08-batch-tick-false-positive
状态：active
摘要：回归面
全文：.sillyspec/changes/archive/2026-10-08-batch-tick-false-positive/requirements.md#FR-03
最近确认：b125a8940021463953eae7f26d8a24e083acba31

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-batch-tick-false-positive:flow:测试绑定FR-03
  tests: test/task-tick.test.mjs「（CLI 精确事件生成面回归——detectBatchCheckCadence 消费契约不变）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-batch-tick-false-positive
  status: active

## FR-sync-035 pathspec 提交且某路径临时索引与真实暂存区 blob 不一致时，S3 警告点名路径与机理，写 write-audit 留痕，exit 恒 0 不阻断提交
变更：2026-10-13-commit-guard-s3
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-commit-guard-s3/requirements.md#FR-01
最近确认：3367ea65d8625a1f0db9d78ee53ac004629e5f70

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-commit-guard-s3:flow:测试绑定FR-01
  tests: test/commit-guard.test.mjs「S3 集成：055080e4 形态必告警且放行（真实 git 钩子路径）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-commit-guard-s3
  status: active

## FR-sync-036 规则 11 正常流转（add 净版后不再改文件+同清单 pathspec 提交）与普通全量提交两形态零 S3 警告（GIT_INDEX_FILE 未设或等于真索引即跳过）
变更：2026-10-13-commit-guard-s3
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-commit-guard-s3/requirements.md#FR-02
最近确认：3367ea65d8625a1f0db9d78ee53ac004629e5f70

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-commit-guard-s3:flow:测试绑定FR-02
  tests: test/commit-guard.test.mjs「S3 集成：干净 pathspec 流转与全量提交零告警」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-commit-guard-s3
  status: active

## FR-sync-037 纯函数四态可直测：同 sha 零告、异 sha 点名、仅临时索引（未 add 的新文件随 pathspec 提交）点名、仅真实索引（staged 但不在本次 pathspec）不点名；冲突态 stage 大于 0 条目忽略
变更：2026-10-13-commit-guard-s3
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-commit-guard-s3/requirements.md#FR-03
最近确认：3367ea65d8625a1f0db9d78ee53ac004629e5f70

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-commit-guard-s3:flow:测试绑定FR-03
  tests: test/commit-guard.test.mjs「analyzeIndexDivergence 四态纯函数用例」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-commit-guard-s3
  status: active

## FR-sync-038 真仓集成测试：真实 git 钩子复现 055080e4 形态必告警且提交放行；干净流转与全量提交零误报
变更：2026-10-13-commit-guard-s3
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-commit-guard-s3/requirements.md#FR-04
最近确认：3367ea65d8625a1f0db9d78ee53ac004629e5f70

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-commit-guard-s3:flow:测试绑定FR-04
  tests: test/commit-guard.test.mjs「S3 集成（同 FR-01 场景断言 write-audit 与 exit 0）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-commit-guard-s3
  status: active

## FR-sync-039 既有 S1/S2 行为零回归（test/commit-guard.test.mjs 既有断言零改动全绿）
变更：2026-10-13-commit-guard-s3
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-commit-guard-s3/requirements.md#FR-05
最近确认：3367ea65d8625a1f0db9d78ee53ac004629e5f70

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-commit-guard-s3:flow:测试绑定FR-05
  tests: test/commit-guard.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-commit-guard-s3
  status: active

## FR-sync-040 change-delete（status=deleted）与归档 unregisterChange（status=archived）在 .sillyspec/.runtime/deleted-changes.jsonl 追加台账（name/status/at），写入 fail-open 不阻断主流程
变更：2026-10-13-sync-ledger-tombstone
状态：active
摘要：deleteChange 落账；unregisterChange 落账；台账写入失败不阻断
全文：.sillyspec/changes/archive/2026-10-13-sync-ledger-tombstone/requirements.md#FR-01
最近确认：89f30febe3343e13d7832e540367648c5529eea4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-sync-ledger-tombstone:flow:测试绑定FR-01
  tests: test/deleted-ledger.test.mjs「deleteChange/unregisterChange 落台账 + fail-open」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-sync-ledger-tombstone
  status: active

## FR-sync-041 platform sync --change X 在 DB 无行且台账有终态时，合成最小载荷补推墓碑（deleted→平台 location=deleted、archived→location=archive），返回零 errors
变更：2026-10-13-sync-ledger-tombstone
状态：active
摘要：行被外部清除后补推 deleted 墓碑；台账 archived 终态
全文：.sillyspec/changes/archive/2026-10-13-sync-ledger-tombstone/requirements.md#FR-02
最近确认：89f30febe3343e13d7832e540367648c5529eea4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-sync-ledger-tombstone:flow:测试绑定FR-02
  tests: test/deleted-ledger.test.mjs「行清除后 sync 补推墓碑（deleted/archived）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-sync-ledger-tombstone
  status: active

## FR-sync-042 platform sync --change X 失败路径（未连接平台/变更不存在且无台账）退出码非 0，错误信息可见
变更：2026-10-13-sync-ledger-tombstone
状态：active
摘要：变更不存在且无台账
全文：.sillyspec/changes/archive/2026-10-13-sync-ledger-tombstone/requirements.md#FR-03
最近确认：89f30febe3343e13d7832e540367648c5529eea4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-sync-ledger-tombstone:flow:测试绑定FR-03
  tests: test/deleted-ledger.test.mjs「platform sync --change CLI 退出码」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-sync-ledger-tombstone
  status: active

## FR-sync-043 台账缺失/损坏行容错读取，quick-* 会话名豁免台账墓碑分支
变更：2026-10-13-sync-ledger-tombstone
状态：active
摘要：损坏行容错；quick 会话豁免
全文：.sillyspec/changes/archive/2026-10-13-sync-ledger-tombstone/requirements.md#FR-04
最近确认：89f30febe3343e13d7832e540367648c5529eea4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-sync-ledger-tombstone:flow:测试绑定FR-04
  tests: test/deleted-ledger.test.mjs「损坏行容错 + quick 豁免」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-sync-ledger-tombstone
  status: active

## FR-unmapped-721 watcher 推送改走 POST {base}/api/changes/{name}/events
变更：2026-09-27-watcher-push-endpoint
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given api 相关模块就绪；When watcher 推送改走 POST {base}/api/changes/{name}/events 单条契约（kind/rule/severity/provi；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-watcher-push-endpoint/requirements.md#FR-01
最近确认：206278f5f9a71352bff93bdd9857447e6648aaaf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-watcher-push-endpoint:flow:FR-01
  tests: test/watcher.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-watcher-push-endpoint
  status: active

## FR-unmapped-722 推送失败语义保持 best-effort（失败即弃本地 jsonl 兜底），去重回退 ts+rule
变更：2026-09-27-watcher-push-endpoint
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 推送失败语义保持 best-effort（失败即弃本地 jsonl 兜底），去重回退 ts+rule 语义不变；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-watcher-push-endpoint/requirements.md#FR-02
最近确认：206278f5f9a71352bff93bdd9857447e6648aaaf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-watcher-push-endpoint:flow:FR-02
  tests: test/watcher.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-watcher-push-endpoint
  status: active

## FR-unmapped-723 watcher 测试套件同步更新并通过
变更：2026-09-27-watcher-push-endpoint
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When watcher 测试套件同步更新并通过；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-watcher-push-endpoint/requirements.md#FR-03
最近确认：206278f5f9a71352bff93bdd9857447e6648aaaf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-watcher-push-endpoint:flow:FR-03
  tests: test/watcher.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-watcher-push-endpoint
  status: active

## FR-sync-044 renameChange 成功后旧名落删除台账 status='deleted'
变更：2026-10-23-rename-platform-tombstone
状态：active
摘要：主路径；目录缺失的变更被改名
全文：.sillyspec/changes/archive/2026-10-23-rename-platform-tombstone/requirements.md#FR-01
最近确认：2921364ddcc22f78cd1d62686adaf0c1c0bbc9ad

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-rename-platform-tombstone:flow:测试绑定FR-01
  tests: test/rename-ledger-tombstone.test.mjs「FR-01: renameChange 成功后旧名落 deleted 台账（含目录缺失分支）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-rename-platform-tombstone
  status: active

## FR-sync-045 旧名的 sync 走台账墓碑分支合成 POST 收敛平台行
变更：2026-10-23-rename-platform-tombstone
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-rename-platform-tombstone/requirements.md#FR-02
最近确认：2921364ddcc22f78cd1d62686adaf0c1c0bbc9ad

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-rename-platform-tombstone:flow:测试绑定FR-02
  tests: test/rename-ledger-tombstone.test.mjs「FR-02: rename 后旧名 sync 合成 deleted 墓碑 POST」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-rename-platform-tombstone
  status: active

## FR-sync-046 rename 未实际发生时不落台账
变更：2026-10-23-rename-platform-tombstone
状态：active
摘要：旧名缺失；新名冲突
全文：.sillyspec/changes/archive/2026-10-23-rename-platform-tombstone/requirements.md#FR-03
最近确认：2921364ddcc22f78cd1d62686adaf0c1c0bbc9ad

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-rename-platform-tombstone:flow:测试绑定FR-03
  tests: test/rename-ledger-tombstone.test.mjs「FR-03: rename 失败路径不落台账」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-rename-platform-tombstone
  status: active

## FR-sync-047 存量幽灵行清理（multi-agent-platform 仓现场）
变更：2026-10-23-rename-platform-tombstone
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-rename-platform-tombstone/requirements.md#FR-04
最近确认：2921364ddcc22f78cd1d62686adaf0c1c0bbc9ad

## FR-sync-048 ops 超过阈值时自动按 op 数与 base64 字节数双约束切块顺序推送，逐块独立提交，全部块落地后行为与单批等价（冲突/墓碑/成功语义不变）
变更：2026-11-04-sync-push-chunking
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 12 个本地新增文件、`SILLYSPEC_SPEC_SYNC_CHUNK_OPS=5`；When 推送；Then 服务器收到 3 次 POST（5+5+2 o
全文：.sillyspec/changes/archive/2026-11-04-sync-push-chunking/requirements.md#FR-01
最近确认：88a36bbcc3e54440923d058ebe153343382de8bb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-sync-push-chunking:flow:测试绑定FR-01
  tests: test/sync-push-chunking.test.mjs「B. 12 ops 按 env CHUNK_OPS=5 → 3 块顺序提交全部落地」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-sync-push-chunking
  status: active

## FR-sync-049 推送单请求预算可通过 SILLYSPEC_SPEC_SYNC_PUSH_TIMEOUT_MS 调整（默认 30s 不变）；块大小可经 SILLYSPEC_SPEC_SYNC_CHUNK_OPS / SILLYSPEC_SPEC_SYNC_CHUNK_BYTES 调整
变更：2026-11-04-sync-push-chunking
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given `SILLYSPEC_SPEC_SYNC_CHUNK_OPS=5`；When 12 ops 推送；Then 每块 ≤5 ops（块切分随 env 生效）。Giv
全文：.sillyspec/changes/archive/2026-11-04-sync-push-chunking/requirements.md#FR-02
最近确认：88a36bbcc3e54440923d058ebe153343382de8bb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-sync-push-chunking:flow:测试绑定FR-02
  tests: test/sync-push-chunking.test.mjs「B. 12 ops 按 env CHUNK_OPS=5 → 3 块顺序提交全部落地」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-sync-push-chunking
  status: active

## FR-sync-050 中途某块失败时已落地块保留（不回滚），下轮同步 diff 自动只含未落地部分（断点续传），失败提示标注已落地块数
变更：2026-11-04-sync-push-chunking
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 12 ops 切 3 块、服务器对第 2 块回 500；When 推送；Then 返回 `{synced:0, ok:false}`、服务器只见 2 次 POS
全文：.sillyspec/changes/archive/2026-11-04-sync-push-chunking/requirements.md#FR-03
最近确认：88a36bbcc3e54440923d058ebe153343382de8bb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-sync-push-chunking:flow:测试绑定FR-03
  tests: test/sync-push-chunking.test.mjs「C. 中途块 500 → ok:false、已落地 1 块保留、下轮 diff 续传」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-sync-push-chunking
  status: active

## FR-sync-051 分批纯逻辑函数有判别性单测（边界：超限单 op 独占一块、恰好等于阈值、双约束同时生效）
变更：2026-11-04-sync-push-chunking
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 测试文件以显式 `opts.maxOps/maxBytes` 驱动各边界；When 断言块数与块内分布；Then 全部通过（无 env 依赖、无顺序依赖）。
全文：.sillyspec/changes/archive/2026-11-04-sync-push-chunking/requirements.md#FR-04
最近确认：88a36bbcc3e54440923d058ebe153343382de8bb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-sync-push-chunking:flow:测试绑定FR-04
  tests: test/sync-push-chunking.test.mjs「A. chunkOpsForPush 双约束切块」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-sync-push-chunking
  status: active

## FR-sync-052 既有测试套件全绿
变更：2026-11-04-sync-push-chunking
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 实现与测试就位；When 运行新测试、相邻同步回归与 lint；Then 全部退出码 0。
全文：.sillyspec/changes/archive/2026-11-04-sync-push-chunking/requirements.md#FR-05
最近确认：88a36bbcc3e54440923d058ebe153343382de8bb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-sync-push-chunking:flow:测试绑定FR-05
  tests: test/check-syntax.mjs | test/hub08-spec-sync-conflict.test.mjs | test/hub09-sync-circuit-abort.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-sync-push-chunking
  status: active

## FR-sync-053 服务器 manifest exists=false 的 knowledge/proposed/ 本地残留文件：computeSpecOps 不生成 add（不复活）
变更：2026-11-07-sync-proposed-no-revive
状态：active
摘要：平台已审候选不复活
全文：.sillyspec/changes/archive/2026-11-07-sync-proposed-no-revive/requirements.md#FR-01
最近确认：a943bcc7e7ea26dd57041c0a51c158ce3145677a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-sync-proposed-no-revive:flow:测试绑定FR-01
  tests: test/spec-sync-proposed-no-revive.test.mjs「T1: exists=false 残留不生成 add」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-sync-proposed-no-revive
  status: active

## FR-sync-054 syncSpecTree 检测到此类残留时自动删除本地文件并输出一行提示（注明平台已审核合并/拒绝）
变更：2026-11-07-sync-proposed-no-revive
状态：active
摘要：残留清理
全文：.sillyspec/changes/archive/2026-11-07-sync-proposed-no-revive/requirements.md#FR-02
最近确认：a943bcc7e7ea26dd57041c0a51c158ce3145677a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-sync-proposed-no-revive:flow:测试绑定FR-02
  tests: test/spec-sync-proposed-no-revive.test.mjs「T2: 清理段删除本地残留+提示+幂等」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-sync-proposed-no-revive
  status: active

## FR-sync-055 从未同步的新 proposed 文件（manifest 无该行）照常生成 add（新提议上行通道不受影响）
变更：2026-11-07-sync-proposed-no-revive
状态：active
摘要：新提议正常上行
全文：.sillyspec/changes/archive/2026-11-07-sync-proposed-no-revive/requirements.md#FR-03
最近确认：a943bcc7e7ea26dd57041c0a51c158ce3145677a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-sync-proposed-no-revive:flow:测试绑定FR-03
  tests: test/spec-sync-proposed-no-revive.test.mjs「T3: 新提议照常 add」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-sync-proposed-no-revive
  status: active

## FR-sync-056 非 proposed 路径的 exists=false 场景行为零变化（既有语义不动）+ 既有测试面全绿
变更：2026-11-07-sync-proposed-no-revive
状态：active
摘要：非 proposed 软删行为不变
全文：.sillyspec/changes/archive/2026-11-07-sync-proposed-no-revive/requirements.md#FR-04
最近确认：a943bcc7e7ea26dd57041c0a51c158ce3145677a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-07-sync-proposed-no-revive:flow:测试绑定FR-04
  tests: test/spec-sync-proposed-no-revive.test.mjs「T4: 非 proposed exists=false 行为不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-07-sync-proposed-no-revive
  status: active

## FR-sync-057 markHindsight 不再因 tasks 改写率产生标记与 reasons；HINDSIGHT_THRESHOLDS 移除 tasksRewriteRatio
变更：2026-11-08-hindsight-tasks-ratio-retire
状态：active
摘要：主路径；组合超阈
场景正文：
- 场景：主路径 — Given 收口时 tasksRewriteRatio=0.9 且其余三路均未超阈，When 调用 markHindsight，Then 返回 marked=false、不
- 场景：组合超阈 — 
全文：.sillyspec/changes/archive/2026-11-08-hindsight-tasks-ratio-retire/requirements.md#FR-01
最近确认：2850892edcca44a141b08720646a19a96ba714b5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-hindsight-tasks-ratio-retire:flow:测试绑定FR-01
  tests: test/route-hindsight.test.mjs「阈值边界 + 标记判定（tasksRewriteRatio 通路退役）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-hindsight-tasks-ratio-retire
  status: active

## FR-sync-058 旧标记文件（含 tasksRewriteRatio 字段）被 readHindsightHint/readHindsightMark 读取渲染不崩
变更：2026-11-08-hindsight-tasks-ratio-retire
状态：active
摘要：存量标记
场景正文：
- 场景：存量标记 — Given .runtime 下存在旧格式标记文件（含 tasksRewriteRatio），When flow start 读标记渲染同意门，Then 文案正常输出、门行
全文：.sillyspec/changes/archive/2026-11-08-hindsight-tasks-ratio-retire/requirements.md#FR-02
最近确认：2850892edcca44a141b08720646a19a96ba714b5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-hindsight-tasks-ratio-retire:flow:测试绑定FR-02
  tests: test/route-hindsight.test.mjs「readHindsightHint/readHindsightMark 旧标记兼容」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-hindsight-tasks-ratio-retire
  status: active

## FR-sync-059 computeHindsightMetrics 返回面不再以 tasksRewriteRatio 参与判定（计算与字段保留为观测面）
变更：2026-11-08-hindsight-tasks-ratio-retire
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 有首版快照与终稿，When 调用 computeHindsightMetrics，Then 返回对象含 tasksRewriteRatio 数值（计算口径不变）
全文：.sillyspec/changes/archive/2026-11-08-hindsight-tasks-ratio-retire/requirements.md#FR-03
最近确认：2850892edcca44a141b08720646a19a96ba714b5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-hindsight-tasks-ratio-retire:flow:测试绑定FR-03
  tests: test/route-hindsight.test.mjs「computeHindsightMetrics 观测面保留（计算断言不变）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-hindsight-tasks-ratio-retire
  status: active

## FR-sync-060 test/route-hindsight.test.mjs、test/prestage-consent-gate.test.mjs、test/flow-clarity-probe.test.mjs 全绿
变更：2026-11-08-hindsight-tasks-ratio-retire
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given 判定面退役落盘，When 运行三测试文件，Then 全部用例通过。
全文：.sillyspec/changes/archive/2026-11-08-hindsight-tasks-ratio-retire/requirements.md#FR-04
最近确认：2850892edcca44a141b08720646a19a96ba714b5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-hindsight-tasks-ratio-retire:flow:测试绑定FR-04
  tests: test/flow-clarity-probe.test.mjs「收口实测不再因 tasks 改写率标记」 | test/prestage-consent-gate.test.mjs「同意门（design 通路构造）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-hindsight-tasks-ratio-retire
  status: active

## FR-sync-061 listReviewEvidence 扫描路径修正（现扫 changes/.runtime 错位一级，真实 execute-runs 在 specBase/.runtime——通道从未生效）
变更：2026-11-15-sentinel-evidence-channel
状态：active
摘要：execute-runs 证据复活
场景正文：
- 场景：execute-runs 证据复活 — Given 变更目录 specBase/changes/x，execute-runs 产物在 specBase/.runtime/execute-runs/<run>/ta；When detectFakeCheckCompletion 判定 task-01 完成证据（无 commit token）；Then byReview 命中（不再因错位路径扫空而恒 false）
全文：.sillyspec/changes/archive/2026-11-15-sentinel-evidence-channel/requirements.md#FR-01
最近确认：1058bb4d523b67fdd558ff52fbf33a7ba9c9c7d4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-15-sentinel-evidence-channel:flow:测试绑定FR-01
  tests: test/sentinel-unified-evidence.test.mjs「FR-01 execute-runs 真实路径证据复活（specBase/.runtime 层级）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-15-sentinel-evidence-channel
  status: active

## FR-sync-062 增认变更目录 review.json 文本含 task id 作为第三证据通道（轻量道收口产物即证据）
变更：2026-11-15-sentinel-evidence-channel
状态：active
摘要：轻量道收口 review.json 即证据；词边界不放大
场景正文：
- 场景：轻量道收口 review.json 即证据 — Given tasks.md 全勾、区间提交零 token、变更目录 review.json 的 checklist item 含「task-01」「task-02」字样；When detectFakeCheckCompletion；Then status=complete（三通道任一命中即认）
- 场景：词边界不放大 — Given review.json 文本含 task-011 但判定的任务是 task-01；Then task-01 不因此获证（词边界匹配）
全文：.sillyspec/changes/archive/2026-11-15-sentinel-evidence-channel/requirements.md#FR-02
最近确认：1058bb4d523b67fdd558ff52fbf33a7ba9c9c7d4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-15-sentinel-evidence-channel:flow:测试绑定FR-02
  tests: test/sentinel-unified-evidence.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-15-sentinel-evidence-channel
  status: active

## FR-sync-063 既有 sentinel 测试 11 用例零回归+新增用例覆盖两通道
变更：2026-11-15-sentinel-evidence-channel
状态：active
摘要：回归+新增全绿
场景正文：
- 场景：回归+新增全绿 — Given 既有 11 用例全绿；When 追加新用例后全量跑 sentinel 测试面；Then 全部通过
全文：.sillyspec/changes/archive/2026-11-15-sentinel-evidence-channel/requirements.md#FR-03
最近确认：1058bb4d523b67fdd558ff52fbf33a7ba9c9c7d4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-15-sentinel-evidence-channel:flow:测试绑定FR-03
  tests: test/sentinel-unified-evidence.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-15-sentinel-evidence-channel
  status: active

## FR-sync-064 spec-sync-guard.js 不再对这两个符号做 named export，模块内使用不受影响
变更：2026-11-28-spec-sync-guard-dead-exports
状态：active
摘要：死码降级
场景正文：
- 场景：死码降级 — Given `shouldKeepLocal` / `readBaseHashes` / `KEEP_REASON_LABEL` 仍被 `src/sync.js` 与测试消；When 阅读 `src/spec-sync-guard.js`；；Then 上述三个符号仍为 named export，`SPEC_SYNC_BASE_FILENAME` 与 `hashFileContent` 不再带 `export`
全文：.sillyspec/changes/archive/2026-11-28-spec-sync-guard-dead-exports/requirements.md#FR-01
最近确认：c8d156930188f059c5b20f32a008f8f436c89016

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-spec-sync-guard-dead-exports:flow:测试绑定FR-01
  tests: test/check-syntax.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-spec-sync-guard-dead-exports
  status: active

## FR-sync-065 node test/check-syntax.mjs 退出码为 0
变更：2026-11-28-spec-sync-guard-dead-exports
状态：active
摘要：lint 转绿
场景正文：
- 场景：lint 转绿 — Given 死码已降级；；When 运行 `node test/check-syntax.mjs`；；Then 退出码为 0 且输出无未引用导出条目。
全文：.sillyspec/changes/archive/2026-11-28-spec-sync-guard-dead-exports/requirements.md#FR-02
最近确认：c8d156930188f059c5b20f32a008f8f436c89016

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-spec-sync-guard-dead-exports:flow:测试绑定FR-02
  tests: test/check-syntax.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-spec-sync-guard-dead-exports
  status: active

## FR-sync-066 spec-downstream-arbitration 既有测试不回归
变更：2026-11-28-spec-sync-guard-dead-exports
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 清理完成；；When 运行该测试文件；；Then 全部用例通过。
全文：.sillyspec/changes/archive/2026-11-28-spec-sync-guard-dead-exports/requirements.md#FR-03
最近确认：c8d156930188f059c5b20f32a008f8f436c89016

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-spec-sync-guard-dead-exports:flow:测试绑定FR-03
  tests: test/spec-downstream-arbitration.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-spec-sync-guard-dead-exports
  status: active

## FR-sync-067 computeSpecOps 接收基线快照，基线无该路径时不生成 delete
变更：2026-11-30-spec-sync-delete-baseline-guard
状态：active
摘要：基线缺失时服务器独有路径不删
场景正文：
- 场景：基线缺失时服务器独有路径不删 — Given 服务器清单含 `changes/other-machine/design.md`，本地 spec 树无该文件，基线快照为 null（新克隆/未 pull 落地）；When 调用 computeSpecOps 生成上行 ops；Then ops 中不含该路径的 delete，其余 add/update/rename 不受影响
全文：.sillyspec/changes/archive/2026-11-30-spec-sync-delete-baseline-guard/requirements.md#FR-01
最近确认：278227a7bf97124abcfbd59ff3b12904256d11d6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-spec-sync-delete-baseline-guard:flow:测试绑定FR-01
  tests: test/spec-sync-delete-baseline-guard.test.mjs「基线为 null 时全部 delete 抑制」 | test/spec-sync-delete-baseline-guard.test.mjs「基线缺失时服务器独有路径不生成 delete」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-spec-sync-delete-baseline-guard
  status: active

## FR-sync-068 本地确已删除（基线有、盘面无）时 delete 照常生成
变更：2026-11-30-spec-sync-delete-baseline-guard
状态：active
摘要：基线有、本地删
场景正文：
- 场景：基线有、本地删 — Given 基线快照含 `changes/gone/design.md`，本地 spec 树无该文件，服务器清单仍含该路径；When 调用 computeSpecOps；Then ops 恰含一条该路径的 delete，base_version 为服务器 version
全文：.sillyspec/changes/archive/2026-11-30-spec-sync-delete-baseline-guard/requirements.md#FR-02
最近确认：278227a7bf97124abcfbd59ff3b12904256d11d6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-spec-sync-delete-baseline-guard:flow:测试绑定FR-02
  tests: test/spec-sync-delete-baseline-guard.test.mjs「基线有且本地缺失时照常生成 delete」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-spec-sync-delete-baseline-guard
  status: active

## FR-sync-069 local.yaml 残留清理语义保留（上传排除面例外）
变更：2026-11-30-spec-sync-delete-baseline-guard
状态：active
摘要：local.yaml 残留清理
场景正文：
- 场景：local.yaml 残留清理 — Given 服务器清单含 `local.yaml`，本地 spec 树无该文件（walk 排除），基线快照为 null；When 调用 computeSpecOps；Then ops 含 `local.yaml` 的 delete，base_version 为服务器 version
全文：.sillyspec/changes/archive/2026-11-30-spec-sync-delete-baseline-guard/requirements.md#FR-03
最近确认：278227a7bf97124abcfbd59ff3b12904256d11d6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-spec-sync-delete-baseline-guard:flow:测试绑定FR-03
  tests: test/platform-spec-sync-incremental.test.mjs「服务器清单残留 local.yaml 行 → delete op」 | test/spec-sync-delete-baseline-guard.test.mjs「local.yaml 残留照常生成 delete」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-spec-sync-delete-baseline-guard
  status: active

## FR-sync-070 新增回归测试覆盖上述四态并通过
变更：2026-11-30-spec-sync-delete-baseline-guard
状态：active
摘要：四态回归
场景正文：
- 场景：四态回归 — Given 新测试文件 test/spec-sync-delete-baseline-guard.test.mjs；When 运行 node --test 该文件与 platform-spec-sync-incremental / backlog-batch-e / junction-；Then 全部用例通过
全文：.sillyspec/changes/archive/2026-11-30-spec-sync-delete-baseline-guard/requirements.md#FR-04
最近确认：278227a7bf97124abcfbd59ff3b12904256d11d6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-spec-sync-delete-baseline-guard:flow:测试绑定FR-04
  tests: test/spec-sync-delete-baseline-guard.test.mjs「四态回归全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-spec-sync-delete-baseline-guard
  status: active

## FR-sync-071 localDirty 谓词改为 localLastModified 非空且（last_synced 为空或 localLastModified > last_synced）
变更：2026-11-30-sync-localdirty-null-base
状态：active
摘要：本地已推进但从未成功推送
场景正文：
- 场景：本地已推进但从未成功推送 — Given 本地变更已写入完成步骤且 `last_synced_platform_ts` 为 NULL；When 平台存在同名进度快照并触发自动 pull；Then 不执行 import，本地步骤保持完成态（不得翻回 pending）
全文：.sillyspec/changes/archive/2026-11-30-sync-localdirty-null-base/requirements.md#FR-01
最近确认：ad33c1d8c490105dbefd28e9cf98d40551018f87

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-sync-localdirty-null-base:flow:测试绑定FR-01
  tests: test/sync-pull-null-base-dirty.test.mjs「本地推进且 last_synced=NULL 时 pull 不 import」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-sync-localdirty-null-base
  status: active

## FR-sync-072 新增回归：本地已推进且 last_synced=NULL 时 triggerPull 不 import，本地进度保留
变更：2026-11-30-sync-localdirty-null-base
状态：active
摘要：triggerPull 不覆盖
场景正文：
- 场景：triggerPull 不覆盖 — Given 临时仓 + mock 平台（返回空 stages 的同名快照）；When triggerPull(cwd, changeName)；Then 本地 stages 中已完成的步骤仍在
全文：.sillyspec/changes/archive/2026-11-30-sync-localdirty-null-base/requirements.md#FR-02
最近确认：ad33c1d8c490105dbefd28e9cf98d40551018f87

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-sync-localdirty-null-base:flow:测试绑定FR-02
  tests: test/sync-pull-null-base-dirty.test.mjs「triggerPull 后本地完成步骤保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-sync-localdirty-null-base
  status: active

## FR-sync-073 既有 pull/冲突相关测试面全绿
变更：2026-11-30-sync-localdirty-null-base
状态：active
摘要：既有面
场景正文：
- 场景：既有面 — Given 本变更改动 src/sync.js 的 pull 脏度判定；When 运行 pull/冲突相关既有测试；Then 零失败
全文：.sillyspec/changes/archive/2026-11-30-sync-localdirty-null-base/requirements.md#FR-03
最近确认：ad33c1d8c490105dbefd28e9cf98d40551018f87

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-sync-localdirty-null-base:flow:测试绑定FR-03
  tests: test/platform-sync-base-ts-advance.test.mjs「base_ts 推进既有面」 | test/platform-sync-conflict.test.mjs「pull 冲突既有面」 | test/platform-sync-dirty.test.mjs「脏度既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-sync-localdirty-null-base
  status: active

## FR-sync-074 提交证据加左边界（subtask-01 不命中）且显式点名他变更的提交须排除
变更：2026-11-30-sentinel-evidence-scope
状态：active
摘要：他变更提交与本变更同名 task
场景正文：
- 场景：他变更提交与本变更同名 task — Given 本变更 A 的窗口内出现变更 B 的提交「fix: B (task-01)」；When A 收口哨兵判定；Then 该提交不构成 A 的 task-01 证据（fake）
全文：.sillyspec/changes/archive/2026-11-30-sentinel-evidence-scope/requirements.md#FR-01
最近确认：5b5e0ff7ce66d9d78bff113759a823ddfb3c70aa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-sentinel-evidence-scope:flow:测试绑定FR-01
  tests: test/sentinel-evidence-scope.test.mjs「subtask-01 左边界不命中」 | test/sentinel-evidence-scope.test.mjs「他变更提交不算证据」 | test/sentinel-evidence-scope.test.mjs「无变更名提交不算证据」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-sentinel-evidence-scope
  status: active

## FR-sync-075 review 证据按 run 的 change 戳过滤，他变更 run 排除；无戳旧 run 保留兼容
变更：2026-11-30-sentinel-evidence-scope
状态：active
摘要：他变更 run
场景正文：
- 场景：他变更 run — Given 仅存在 change='2026-11-30-b' 的 run 且其 tasks/task-01/review.json 在场；When 变更 A 判定；Then 该 review 不算 A 的证据
全文：.sillyspec/changes/archive/2026-11-30-sentinel-evidence-scope/requirements.md#FR-02
最近确认：5b5e0ff7ce66d9d78bff113759a823ddfb3c70aa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-sentinel-evidence-scope:flow:测试绑定FR-02
  tests: test/sentinel-evidence-scope.test.mjs「他变更 run 的 review 不计入」 | test/sentinel-evidence-scope.test.mjs「无戳旧 run 兼容计入」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-sentinel-evidence-scope
  status: active

## FR-sync-076 新增回归测试覆盖跨变更/无变更名/左边界三态并跑绿
变更：2026-11-30-sentinel-evidence-scope
状态：active
摘要：三态回归
场景正文：
- 场景：三态回归 — Given 新测试文件 sentinel-evidence-scope.test.mjs；When 运行该文件与 sentinel-rules；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-sentinel-evidence-scope/requirements.md#FR-03
最近确认：5b5e0ff7ce66d9d78bff113759a823ddfb3c70aa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-sentinel-evidence-scope:flow:测试绑定FR-03
  tests: test/sentinel-evidence-scope.test.mjs「三态回归全绿」 | test/sentinel-rules.test.mjs「哨兵既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-sentinel-evidence-scope
  status: active

## FR-sync-077 验证性同步套固定总预算（默认 45s，可 opts 覆盖），超预算按失败补报并清 marker
变更：2026-11-30-final-sync-budget
状态：active
摘要：挂起同步
场景正文：
- 场景：挂起同步 — Given pending marker 与永不/极慢返回的 syncImpl；When consumeFinalSyncMarkers（verifyBudgetMs=60）；Then 2s 内收敛、marker 被清理
全文：.sillyspec/changes/archive/2026-11-30-final-sync-budget/requirements.md#FR-01
最近确认：dab1e0fb4435f503ab63169b392e75efe72a12c1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-final-sync-budget:flow:测试绑定FR-01
  tests: test/final-sync-budget.test.mjs「挂起同步：verifyBudgetMs 到点收敛并按失败清理（不拖死主命令）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-final-sync-budget
  status: active

## FR-sync-078 快路径（treeOk=true）与失败路径行为不变
变更：2026-11-30-final-sync-budget
状态：active
摘要：成功清理
场景正文：
- 场景：成功清理 — Given pending marker 与返回 {treeOk:true} 的 syncImpl；When consume；Then marker 清理、无 🚨
全文：.sillyspec/changes/archive/2026-11-30-final-sync-budget/requirements.md#FR-02
最近确认：dab1e0fb4435f503ab63169b392e75efe72a12c1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-final-sync-budget:flow:测试绑定FR-02
  tests: test/final-sync-budget.test.mjs「快路径：treeOk=true 静默清理」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-final-sync-budget
  status: active

## FR-sync-079 新增回归覆盖两态并跑绿 final-sync 测试面
变更：2026-11-30-final-sync-budget
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/final-sync-budget.test.mjs；When 运行该测试与 final-sync 既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-final-sync-budget/requirements.md#FR-03
最近确认：dab1e0fb4435f503ab63169b392e75efe72a12c1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-final-sync-budget:flow:测试绑定FR-03
  tests: test/final-sync-marker.test.mjs「marker 既有面」 | test/terminal-sync-strict.test.mjs「终态严格既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-final-sync-budget
  status: active

## FR-sync-080 run auto --done 省略 --output 不再抛 Assignment to constant variable，按注释语义合成步骤摘要
变更：2026-11-30-failsoft-undef-fixes
状态：active
摘要：主路径；带 --output 与 burst 开启时零回归
场景正文：
- 场景：主路径 — Given 活跃变更有处于 pending/in-progress 的步骤、`stage.burst` 未开启；When `sillyspec run auto --don
- 场景：带 --output 与 burst 开启时零回归 — Given `--output` 已提供，或 `SILLYSPEC_STAGE_BURST=1`；When 同命令；Then 行为与改前字节一致（合成分支不进入）。
全文：.sillyspec/changes/archive/2026-11-30-failsoft-undef-fixes/requirements.md#FR-01
最近确认：aa1ebadbc69e9de91797350136d6e41f4a6be645

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-failsoft-undef-fixes:flow:测试绑定FR-01
  tests: test/auto-done-no-output.test.mjs「run auto --done 省略 --output 不抛 const 赋值异常并合成摘要」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-failsoft-undef-fixes
  status: active

## FR-sync-081 quick 收口触达模块的 changelog 边车能实际追加留痕行（appendFileSync 导入补齐）
变更：2026-11-30-failsoft-undef-fixes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given quick 会话完成且 `lastQuickReview.changedFiles` 命中模块索引中某模块的 paths/core_files、该模块边车 `.
全文：.sillyspec/changes/archive/2026-11-30-failsoft-undef-fixes/requirements.md#FR-02
最近确认：aa1ebadbc69e9de91797350136d6e41f4a6be645

## FR-sync-082 sillyspec delta 报告 project 字段能从 progress 读取而非恒 null（cwd 改 dir）
变更：2026-11-30-failsoft-undef-fixes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — 
全文：.sillyspec/changes/archive/2026-11-30-failsoft-undef-fixes/requirements.md#FR-03
最近确认：aa1ebadbc69e9de91797350136d6e41f4a6be645

## FR-sync-083 平台接管仓 sync-noise marker 落 specRoot/.runtime（existsSync 导入补齐）
变更：2026-11-30-failsoft-undef-fixes
状态：active
摘要：主路径；坏指针/缺指针零回归
场景正文：
- 场景：主路径 — Given cwd 下存在 `.sillyspec-platform.json` 且其 `specRoot` 指向平台 spec 根；When `bindSyncNoise
- 场景：坏指针/缺指针零回归 — Given 指针缺失、损坏或缺 specRoot 字段；When 同上；Then 回落 `join(cwd, '.sillyspec', '.runtime')`（既有 f
全文：.sillyspec/changes/archive/2026-11-30-failsoft-undef-fixes/requirements.md#FR-04
最近确认：aa1ebadbc69e9de91797350136d6e41f4a6be645

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-failsoft-undef-fixes:flow:测试绑定FR-04
  tests: test/sync-noise-bind-root.test.mjs「平台指针在场时 marker 目录绑定为 specRoot/.runtime」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-failsoft-undef-fixes
  status: active

## FR-sync-084 verify-postcheck reconcile 扫 worktrees 不再引用未定义标识符 sb（改 specBase）
变更：2026-11-30-failsoft-undef-fixes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given post-apply 形态、`sillyspec/<change>` 分支与审计 tag 均不可解析、`runtimeRoot` 为空；When reconci
全文：.sillyspec/changes/archive/2026-11-30-failsoft-undef-fixes/requirements.md#FR-05
最近确认：aa1ebadbc69e9de91797350136d6e41f4a6be645

## FR-sync-085 DB 无行且台账无记录、归档目录在场时，platform sync --change 合成 archived 终态补推成功并输出目录推断提示，退出码 0
变更：2026-12-10-archive-dir-tombstone-fallback
状态：active
摘要：归档目录在场兜底补推；quick 会话豁免
全文：.sillyspec/changes/archive/2026-12-10-archive-dir-tombstone-fallback/requirements.md#FR-01
最近确认：3c025461318656f87b4930809fa8064cda8b5382

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-10-archive-dir-tombstone-fallback:flow:测试绑定FR-01
  tests: test/deleted-ledger.test.mjs「FR-01/FR-02: 台账缺失但归档目录在场时按目录补推 archived 墓碑」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-10-archive-dir-tombstone-fallback
  status: active

## FR-sync-086 DB 无行、台账无记录、归档目录也不在场时，维持「变更无进度数据」错误，不发墓碑
变更：2026-12-10-archive-dir-tombstone-fallback
状态：active
摘要：无任何存档证据
全文：.sillyspec/changes/archive/2026-12-10-archive-dir-tombstone-fallback/requirements.md#FR-02
最近确认：3c025461318656f87b4930809fa8064cda8b5382

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-10-archive-dir-tombstone-fallback:flow:测试绑定FR-02
  tests: test/deleted-ledger.test.mjs「FR-02: 目录与台账均缺失时不推断、不发墓碑」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-10-archive-dir-tombstone-fallback
  status: active

## FR-sync-087 新增测试覆盖两条分支（目录在场补推 / 目录缺席不补推），变更测试面全绿
变更：2026-12-10-archive-dir-tombstone-fallback
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-10-archive-dir-tombstone-fallback/requirements.md#FR-03
最近确认：3c025461318656f87b4930809fa8064cda8b5382

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-10-archive-dir-tombstone-fallback:flow:测试绑定FR-03
  tests: test/deleted-ledger.test.mjs「FR-01/FR-02: 台账缺失但归档目录在场时按目录补推 archived 墓碑」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-10-archive-dir-tombstone-fallback
  status: active

## FR-sync-088 现有 deleted-ledger / rename-ledger 墓碑测试不回归
变更：2026-12-10-archive-dir-tombstone-fallback
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-10-archive-dir-tombstone-fallback/requirements.md#FR-04
最近确认：3c025461318656f87b4930809fa8064cda8b5382

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-10-archive-dir-tombstone-fallback:flow:测试绑定FR-04
  tests: test/deleted-ledger.test.mjs「FR-02: 行被外部清除后 sync 补推 deleted 墓碑（合成载荷）」 | test/rename-ledger-tombstone.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-10-archive-dir-tombstone-fallback
  status: active

## FR-sync-1gszp451 单块推送超时对巨型单 op 自适应生效：显式环境变量 SILLYSPEC_SPEC_SYNC_PUSH_TIMEOUT_MS 不得把超时压到低于按块字节算出的自适应值（取二者较大值）
变更：2026-12-29-spec-sync-scope-and-adaptive-timeout
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-29-spec-sync-scope-and-adaptive-timeout/requirements.md#FR-01
最近确认：602285830c13ddb6c9ffa20dfe05dc0cc79c87c5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-29-spec-sync-scope-and-adaptive-timeout:flow:测试绑定FR-01
  tests: test/sync-push-adaptive-timeout.test.mjs「env 显式配置不得把超大块自适应超时压低」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-29-spec-sync-scope-and-adaptive-timeout
  status: active

## FR-sync-2n1bf2ca platform sync 带 --change 的 spec 树同步只推该变更自己的目录（changes 下的活动与归档目录）以及非 changes 共享路径，不再携带其它变更目录的 ops
变更：2026-12-29-spec-sync-scope-and-adaptive-timeout
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-29-spec-sync-scope-and-adaptive-timeout/requirements.md#FR-02
最近确认：602285830c13ddb6c9ffa20dfe05dc0cc79c87c5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-29-spec-sync-scope-and-adaptive-timeout:flow:测试绑定FR-02
  tests: test/spec-sync-change-scope.test.mjs「changeName 范围过滤只保留该变更目录与非 changes 共享路径」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-29-spec-sync-scope-and-adaptive-timeout
  status: active

## FR-sync-0khzymr1 新增单元测试覆盖上述两项行为，相关既有同步测试全绿
变更：2026-12-29-spec-sync-scope-and-adaptive-timeout
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-29-spec-sync-scope-and-adaptive-timeout/requirements.md#FR-03
最近确认：602285830c13ddb6c9ffa20dfe05dc0cc79c87c5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-29-spec-sync-scope-and-adaptive-timeout:flow:测试绑定FR-03
  tests: test/spec-sync-change-scope.test.mjs「changeName=null 全树不滤」 | test/sync-push-adaptive-timeout.test.mjs「既有自适应超时与二分降级回归全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-29-spec-sync-scope-and-adaptive-timeout
  status: active
