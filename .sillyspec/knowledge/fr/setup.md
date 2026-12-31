---
author: sillyspec-fr-index
created_at: 2026-09-20T18:20:21.442Z
---

# FR 索引 — setup

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/setup.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-setup-001 init 按 tools 生成命令卡
变更：2026-09-21-flow-command-cards
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 一个未初始化（或重跑）的项目目录；When `sillyspec init --tools zcode` 执行；Then `.zcode/commands/sillyspec/` 下出现 7 张卡（run-brainstorm/plan/execute/verify/archive
全文：.sillyspec/changes/archive/2026-09-21-flow-command-cards/requirements.md#FR-01
最近确认：61995a32

## FR-setup-002 三态幂等
变更：2026-09-21-flow-command-cards
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 目标卡已存在；When 重跑 init 且尾部锚行在、剥离锚行重算的落盘正文 sha 与锚行记录一致（完好）；Then 与包内资产正文一致 → 不写（mtime 不动）；不一致（CLI 版本更新）→ 覆盖写新；锚行缺失（外来同名文件）或重算 sha 不符（用户手改正文）→ war
全文：.sillyspec/changes/archive/2026-09-21-flow-command-cards/requirements.md#FR-02
最近确认：61995a32

## FR-setup-003 claude 双落点
变更：2026-09-21-flow-command-cards
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given init tools 含 claude；Then `.claude/commands/sillyspec/` 下同 7 张卡，语义同 FR-01/02
全文：.sillyspec/changes/archive/2026-09-21-flow-command-cards/requirements.md#FR-03
最近确认：61995a32

## FR-setup-004 卡内容四段契约
变更：2026-09-21-flow-command-cards
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 任一张包内卡资产；When 检视其内容
全文：.sillyspec/changes/archive/2026-09-21-flow-command-cards/requirements.md#FR-04
最近确认：61995a32

## FR-setup-005 zcode 入工具面
变更：2026-09-21-flow-command-cards
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given init 交互菜单或 --tools 校验；When 选择/传入 zcode；Then 被接受（VALID_TOOLS 新增项），且 zcode 工具同时获得 AGENTS.md 注入（跨工具通用标准内容源）+ 命令卡注入
全文：.sillyspec/changes/archive/2026-09-21-flow-command-cards/requirements.md#FR-05
最近确认：61995a32

## FR-setup-006 不动他者产物
变更：2026-09-21-flow-command-cards
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 注入执行；When 目标目录存在用户自建文件；Then 仅触碰 sillyspec 命名空间的 7 张卡文件，其余文件零接触
全文：.sillyspec/changes/archive/2026-09-21-flow-command-cards/requirements.md#FR-06
最近确认：61995a32

## FR-setup-007 readFlowConfig 缺省 thin；legacy 拒跑文案与 conf
变更：2026-09-25-thin-default-flip
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 薄跑道在跑；When flow done 裁决执行；Then readFlowConfig 缺省 thin；legacy 拒跑文案与 config-schema flow.mode 描述示例同步翻转；本仓 local.ya
全文：.sillyspec/changes/archive/2026-09-25-thin-default-flip/requirements.md#FR-01
最近确认：ac229db8c4e186754dc15e72d57b336f6c834e2c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-thin-default-flip:flow:FR-01
  tests: test/stage-burst.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-thin-default-flip
  status: active

## FR-setup-008 run quick 渲染入口打一行过渡横幅指路 flow start（--don
变更：2026-09-25-thin-default-flip
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 薄跑道在跑；When flow done 裁决执行；Then run quick 渲染入口打一行过渡横幅指路 flow start（--done 收尾不吵），quick 全功能不变
全文：.sillyspec/changes/archive/2026-09-25-thin-default-flip/requirements.md#FR-02
最近确认：ac229db8c4e186754dc15e72d57b336f6c834e2c

## FR-setup-009 flow start 清晰度门通过后跑 classifyChange 预判：mo
变更：2026-09-25-thin-default-flip
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 薄跑道在跑；When flow done 裁决执行；Then flow start 清晰度门通过后跑 classifyChange 预判：mode=full 时打一行升档建议，advisory 不阻断
全文：.sillyspec/changes/archive/2026-09-25-thin-default-flip/requirements.md#FR-03
最近确认：ac229db8c4e186754dc15e72d57b336f6c834e2c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-thin-default-flip:flow:FR-03
  tests: test/flow-protocol.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-thin-default-flip
  status: active

## FR-setup-010 agents-instruction 规则 6、9、17 同步：quick 存量
变更：2026-09-25-thin-default-flip
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 薄跑道在跑；When flow done 裁决执行；Then agents-instruction 规则 6、9、17 同步：quick 存量过渡、倒推 B 薄道优先、quicklog 存量标注
全文：.sillyspec/changes/archive/2026-09-25-thin-default-flip/requirements.md#FR-04
最近确认：ac229db8c4e186754dc15e72d57b336f6c834e2c

## FR-setup-011 新增测试覆盖缺省 thin 与预判提示；flow 系与 test:core 全绿
变更：2026-09-25-thin-default-flip
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 薄跑道在跑；When flow done 裁决执行；Then 新增测试覆盖缺省 thin 与预判提示；flow 系与 test:core 全绿
全文：.sillyspec/changes/archive/2026-09-25-thin-default-flip/requirements.md#FR-05
最近确认：ac229db8c4e186754dc15e72d57b336f6c834e2c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-thin-default-flip:flow:FR-05
  tests: test/stage-burst.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-thin-default-flip
  status: active

## FR-setup-012 src 与 templates/SKILL/config-schema 的全部用
变更：2026-09-25-thin-rename-lightweight
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 薄跑道在跑；When flow done 裁决执行；Then src 与 templates/SKILL/config-schema 的全部用户面文案（console 输出、机器稿模板、任务书、简报、横幅、schema 描
全文：.sillyspec/changes/archive/2026-09-25-thin-rename-lightweight/requirements.md#FR-01
最近确认：c0cb9ab6f6c8a924768433a3e3374d55ee461fc2

## FR-setup-013 测试断言与新文案同步全绿
变更：2026-09-25-thin-rename-lightweight
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 薄跑道在跑；When flow done 裁决执行；Then 测试断言与新文案同步全绿
全文：.sillyspec/changes/archive/2026-09-25-thin-rename-lightweight/requirements.md#FR-02
最近确认：c0cb9ab6f6c8a924768433a3e3374d55ee461fc2

## FR-setup-014 英文 thin 字面与行为零变化
变更：2026-09-25-thin-rename-lightweight
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 薄跑道在跑；When flow done 裁决执行；Then 英文 thin 字面与行为零变化
全文：.sillyspec/changes/archive/2026-09-25-thin-rename-lightweight/requirements.md#FR-03
最近确认：c0cb9ab6f6c8a924768433a3e3374d55ee461fc2

## FR-setup-015 quick 新会话硬拒
变更：2026-09-25-quick-channel-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 目标 quick 会话的 guard.json 不存在（新会话），When 渲染入口收到 `sillyspec (run) quick`（任意非 --done/
全文：.sillyspec/changes/archive/2026-09-25-quick-channel-retire/requirements.md#FR-01
最近确认：9a85ce34a693f6f56f6688d9531da7f120bac05f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-quick-channel-retire:flow:FR-01
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-quick-channel-retire
  status: active

## FR-setup-016 在途会话收尾不受影响
变更：2026-09-25-quick-channel-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given quick 会话 guard.json 已存在（升级前启动），When 执行渲染/续跑（含 `--files` 追加边界）、`--done`、`--cancel
全文：.sillyspec/changes/archive/2026-09-25-quick-channel-retire/requirements.md#FR-02
最近确认：9a85ce34a693f6f56f6688d9531da7f120bac05f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-quick-channel-retire:flow:FR-02
  tests: test/quick-cli-managed-e2e.test.mjs | test/quick-done-fallback-guard.test.mjs | test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-quick-channel-retire
  status: active

## FR-setup-017 文档与模板去 quick 通道化（新项目视角重写）
变更：2026-09-25-quick-channel-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 新项目经 init 拿到的注入面（templates/agents-instruction.md、命令卡 assets/command-cards/、skill
全文：.sillyspec/changes/archive/2026-09-25-quick-channel-retire/requirements.md#FR-03
最近确认：9a85ce34a693f6f56f6688d9531da7f120bac05f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-quick-channel-retire:flow:FR-03
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-quick-channel-retire
  status: active

## FR-setup-018 快道配套面补齐与 thin 感知
变更：2026-09-25-quick-channel-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given quick 退役后轻量变更为默认道，When 使用者经 skills/命令卡/handoff/next 触达，Then sillyspec-quick skil
全文：.sillyspec/changes/archive/2026-09-25-quick-channel-retire/requirements.md#FR-06
最近确认：9a85ce34a693f6f56f6688d9531da7f120bac05f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-quick-channel-retire:flow:FR-06
  tests: test/command-cards.test.mjs | test/handoff.test.mjs | test/next-command.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-quick-channel-retire
  status: active

## FR-setup-019 存量数据工具行为不变
变更：2026-09-25-quick-channel-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 已存在的 QUICKLOG 条目 / quick 会话历史，When 执行 `quicklog commit`、`scope-audit --change qu
全文：.sillyspec/changes/archive/2026-09-25-quick-channel-retire/requirements.md#FR-04
最近确认：9a85ce34a693f6f56f6688d9531da7f120bac05f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-quick-channel-retire:flow:FR-04
  tests: test/commit-guard.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-quick-channel-retire
  status: active

## FR-setup-020 全量测试与 lint 绿
变更：2026-09-25-quick-channel-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 本变更合入后，When 执行 `npm test`（全量）与 `npm run lint`，Then 全部通过；新启会话的既有 quick 测试改造后语义保留（
全文：.sillyspec/changes/archive/2026-09-25-quick-channel-retire/requirements.md#FR-05
最近确认：9a85ce34a693f6f56f6688d9531da7f120bac05f

## FR-setup-021 测试门（thin+full 共用 runVerifyTestCheck）缺省走动态推断：本变更测试
变更：2026-09-26-dynamic-test-inference
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 测试门（thin+full 共用 runVerifyTestCheck）缺省走动态推断：本变更测试 ∪ FR 关联回归（active FR 覆盖面∩触碰文件；Then 其绑定 tests）∪ import 依赖测试
全文：.sillyspec/changes/archive/2026-09-26-dynamic-test-inference/requirements.md#FR-01
最近确认：7372e0efe88964f7b5be299b98dab54a2a50a2a9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-dynamic-test-inference:flow:FR-01
  tests: test/dynamic-test-inference.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-dynamic-test-inference
  status: active

## FR-setup-022 runner 自项目结构推断（uv run pytest/vitest/jest/node --te
变更：2026-09-26-dynamic-test-inference
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When runner 自项目结构推断（uv run pytest/vitest/jest/node --test），不依赖 local.yaml 测试配置；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-26-dynamic-test-inference/requirements.md#FR-02
最近确认：7372e0efe88964f7b5be299b98dab54a2a50a2a9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-dynamic-test-inference:flow:FR-02
  tests: test/dynamic-test-inference.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-dynamic-test-inference
  status: active

## FR-setup-023 local.yaml modules.*.test 不再消费（在场打印退役指引）
变更：2026-09-26-dynamic-test-inference
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When local.yaml modules.*.test 不再消费（在场打印退役指引）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-26-dynamic-test-inference/requirements.md#FR-03
最近确认：7372e0efe88964f7b5be299b98dab54a2a50a2a9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-dynamic-test-inference:flow:FR-03
  tests: test/dynamic-test-inference.test.mjs | test/verify-artifact-triage.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-dynamic-test-inference
  status: active

## FR-setup-024 commands.test 仅显式 test_strategy: full 时生效作全量逃生阀
变更：2026-09-26-dynamic-test-inference
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When commands.test 仅显式 test_strategy: full 时生效作全量逃生阀；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-26-dynamic-test-inference/requirements.md#FR-04
最近确认：7372e0efe88964f7b5be299b98dab54a2a50a2a9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-dynamic-test-inference:flow:FR-04
  tests: test/verify-artifact-triage.test.mjs | test/verify-gate-command-missing.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-dynamic-test-inference
  status: active

## FR-setup-025 FR 绑定写入侧路径归一为仓根相对（upsertFrBindings 接受 projectRoot
变更：2026-09-26-dynamic-test-inference
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When FR 绑定写入侧路径归一为仓根相对（upsertFrBindings 接受 projectRoot 归一 tests）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-26-dynamic-test-inference/requirements.md#FR-05
最近确认：7372e0efe88964f7b5be299b98dab54a2a50a2a9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-dynamic-test-inference:flow:FR-05
  tests: test/dynamic-test-inference.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-dynamic-test-inference
  status: active

## FR-setup-026 新增 tests repair-paths 子命令修复存量错形路径
变更：2026-09-26-dynamic-test-inference
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 新增 tests repair-paths 子命令修复存量错形路径；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-26-dynamic-test-inference/requirements.md#FR-06
最近确认：7372e0efe88964f7b5be299b98dab54a2a50a2a9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-dynamic-test-inference:flow:FR-06
  tests: test/dynamic-test-inference.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-dynamic-test-inference
  status: active

## FR-setup-027 平台仓 multi-agent-platform 修复后 fr/*.md 内 tests: 全部可自
变更：2026-09-26-dynamic-test-inference
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 平台仓 multi-agent-platform 修复后 fr/*.md 内 tests: 全部可自仓根解析；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-26-dynamic-test-inference/requirements.md#FR-07
最近确认：7372e0efe88964f7b5be299b98dab54a2a50a2a9

## FR-setup-028 全仓测试绿
变更：2026-09-26-dynamic-test-inference
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 全仓测试绿；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-26-dynamic-test-inference/requirements.md#FR-08
最近确认：7372e0efe88964f7b5be299b98dab54a2a50a2a9

## FR-setup-029 runVerifyTestCheck 接受 faceOverride：在场时跳过快照内二次推导（含收
变更：2026-09-27-gate-face-binding-parity
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When runVerifyTestCheck 接受 faceOverride：在场时跳过快照内二次推导（含收窄），直接用调用方权威面算动态子集——commit-then；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-face-binding-parity/requirements.md#FR-01
最近确认：978beb6e8799b986d5a63c7ce2b8a10fa12c17aa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-gate-face-binding-parity:flow:FR-01
  tests: test/gate-face-binding-parity.test.mjs「① faceOverride commit-then-done」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-gate-face-binding-parity
  status: active

## FR-setup-030 quick-audit 透传 faceOverride，flow done ledger 门接线（c
变更：2026-09-27-gate-face-binding-parity
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When quick-audit 透传 faceOverride，flow done ledger 门接线（changedFiles 即权威面）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-face-binding-parity/requirements.md#FR-02
最近确认：978beb6e8799b986d5a63c7ce2b8a10fa12c17aa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-gate-face-binding-parity:flow:FR-02
  tests: test/gate-face-binding-parity.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-gate-face-binding-parity
  status: active

## FR-setup-031 full 流程 brainstorm --done 对有 FR 块而无绑定面的 requiremen
变更：2026-09-27-gate-face-binding-parity
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When full 流程 brainstorm --done 对有 FR 块而无绑定面的 requirements 追加绑定槽（复用 thin 追加逻辑单源）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-face-binding-parity/requirements.md#FR-03
最近确认：978beb6e8799b986d5a63c7ce2b8a10fa12c17aa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-gate-face-binding-parity:flow:FR-03
  tests: test/gate-face-binding-parity.test.mjs「② ensureBindingSlots 单源行为」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-gate-face-binding-parity
  status: active

## FR-setup-032 verify 侧既有 auto-bind 因槽在场而闭环，R23-full 形态（trace 0 行
变更：2026-09-27-gate-face-binding-parity
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When verify 侧既有 auto-bind 因槽在场而闭环，R23-full 形态（trace 0 行）不再复现；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-face-binding-parity/requirements.md#FR-04
最近确认：978beb6e8799b986d5a63c7ce2b8a10fa12c17aa

## FR-setup-033 renderExample 的 test_strategy 行注释化（主仓与实验快照一致）
变更：2026-09-27-gate-face-binding-parity
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When renderExample 的 test_strategy 行注释化（主仓与实验快照一致）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-face-binding-parity/requirements.md#FR-05
最近确认：978beb6e8799b986d5a63c7ce2b8a10fa12c17aa

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-gate-face-binding-parity:flow:FR-05
  tests: test/config-schema.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-gate-face-binding-parity
  status: active

## FR-setup-034 全仓测试绿
变更：2026-09-27-gate-face-binding-parity
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 全仓测试绿；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-face-binding-parity/requirements.md#FR-06
最近确认：978beb6e8799b986d5a63c7ce2b8a10fa12c17aa

## FR-setup-035 flow start 检测 UI 触达并输出「UI 变更执行须知」
变更：2026-09-27-ui-visual-guidance
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow start 就绪；When --input 文本命中前端页面或 UI 关键词启发式；Then 输出须知段：改前确认视觉基准、边改边渲染对照、证据随手落变更目录 visual-evidence.md、视觉降级须用户裁决留痕
全文：.sillyspec/changes/archive/2026-09-27-ui-visual-guidance/requirements.md#FR-01
最近确认：4f85905373507953789367b59bb41792eb0e5431

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-ui-visual-guidance:flow:FR-01
  tests: test/ui-visual-guidance.test.mjs「detectUiTouch 正例：页面/前端/UI/视觉/组件/tsx」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-ui-visual-guidance
  status: active

## FR-setup-036 verify 新增「UI 视觉证据」分级探针
变更：2026-09-27-ui-visual-guidance
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 变更触及 UI（声明文件面或 input 命中）；When 收口时变更目录缺 visual-evidence.md 证据；Then 默认 ⚠️ 警告（advisory）；local.yaml ui_visual_gate=error 升级阻断、off 关闭
全文：.sillyspec/changes/archive/2026-09-27-ui-visual-guidance/requirements.md#FR-02
最近确认：4f85905373507953789367b59bb41792eb0e5431

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-ui-visual-guidance:flow:FR-02
  tests: test/ui-visual-guidance.test.mjs「UI 触达缺证据：默认 warn / gate=error 升阻断 / off 关闭」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-ui-visual-guidance
  status: active

## FR-setup-037 视觉降级硬规则（不可配置降档）
变更：2026-09-27-ui-visual-guidance
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given design.md 或 requirements.md 出现「降级」与「视觉、UI、页面、样式」共现声明；When 变更目录无用户裁决留痕（visual-evidence.md 含「用户裁决」段或 decisions 记录）；Then 无论 ui_visual_gate 配置一律 error 阻断（off 除外）
全文：.sillyspec/changes/archive/2026-09-27-ui-visual-guidance/requirements.md#FR-03
最近确认：4f85905373507953789367b59bb41792eb0e5431

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-ui-visual-guidance:flow:FR-03
  tests: test/ui-visual-guidance.test.mjs「降级硬规则：视觉降级声明无用户裁决留痕 → 无论档位恒 error」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-ui-visual-guidance
  status: active

## FR-setup-038 非 UI 变更零打扰
变更：2026-09-27-ui-visual-guidance
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 变更不触及 UI；When flow start 与 verify 收口；Then 须知不注入、探针标「不适用」，既有输出与探针行为零变化
全文：.sillyspec/changes/archive/2026-09-27-ui-visual-guidance/requirements.md#FR-04
最近确认：4f85905373507953789367b59bb41792eb0e5431

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-ui-visual-guidance:flow:FR-04
  tests: test/ui-visual-guidance.test.mjs「detectUiTouch 反例：后端/CLI/文档变更零命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-ui-visual-guidance
  status: active

## FR-setup-039 单测覆盖
变更：2026-09-27-ui-visual-guidance
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 本变更交付；When 跑新增测试文件；Then 覆盖检测启发式正反例、探针三档（warn、error、off）、降级硬规则、骨架段落生成
全文：.sillyspec/changes/archive/2026-09-27-ui-visual-guidance/requirements.md#FR-05
最近确认：4f85905373507953789367b59bb41792eb0e5431

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-ui-visual-guidance:flow:FR-05
  tests: test/ui-visual-guidance.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-ui-visual-guidance
  status: active

## FR-setup-040 CLI 仓中立
变更：2026-09-27-ui-visual-guidance
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given sillyspec 服务多仓；When 须知与探针文案生成；Then 不硬编码任何特定仓的路径或命令
全文：.sillyspec/changes/archive/2026-09-27-ui-visual-guidance/requirements.md#FR-06
最近确认：4f85905373507953789367b59bb41792eb0e5431

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-ui-visual-guidance:flow:FR-06
  tests: test/ui-visual-guidance.test.mjs「buildUiGuidanceLines：仓中立 + 证据约定与探针同源」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-ui-visual-guidance
  status: active

## FR-setup-041 新增 knowledge digest 命令：四类信号扫描（rot 待复核标记按域计数/收件箱积压/
变更：2026-09-27-knowledge-digest
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 新增 knowledge digest 命令：四类信号扫描（rot 待复核标记按域计数/收件箱积压/伪域 auto-* 与 unmapped 占比/绑定路径解析；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-knowledge-digest/requirements.md#FR-01
最近确认：a3b99f259e9ac7e7fc5b8a06ff0d65845a21a8b2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-knowledge-digest:flow:FR-01
  tests: test/knowledge-digest.test.mjs「① 四信号阈值」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-knowledge-digest
  status: active

## FR-setup-042 落域机械改进：归档蒸馏落域为伪域（auto-*/unmapped）时，按交付路径推导建议域（back
变更：2026-09-27-knowledge-digest
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 落域机械改进：归档蒸馏落域为伪域（auto-*/unmapped）时，按交付路径推导建议域（backend/app/modules/<seg>；Then <seg> 等）并在归档输出显式提示（advisory 不阻断）
全文：.sillyspec/changes/archive/2026-09-27-knowledge-digest/requirements.md#FR-02
最近确认：a3b99f259e9ac7e7fc5b8a06ff0d65845a21a8b2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-knowledge-digest:flow:FR-02
  tests: test/knowledge-digest.test.mjs「④」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-knowledge-digest
  status: active

## FR-setup-043 伪域条目+建议进 digest 信号
变更：2026-09-27-knowledge-digest
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 伪域条目+建议进 digest 信号；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-knowledge-digest/requirements.md#FR-03
最近确认：a3b99f259e9ac7e7fc5b8a06ff0d65845a21a8b2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-knowledge-digest:flow:FR-03
  tests: test/knowledge-digest.test.mjs「② suggestDomainFromFiles」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-knowledge-digest
  status: active

## FR-setup-044 digest 的绑定扫描与 repair-paths 同口径（resolveTestFileRel
变更：2026-09-27-knowledge-digest
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When digest 的绑定扫描与 repair-paths 同口径（resolveTestFileRel 单源复用）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-knowledge-digest/requirements.md#FR-04
最近确认：a3b99f259e9ac7e7fc5b8a06ff0d65845a21a8b2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-knowledge-digest:flow:FR-04
  tests: test/knowledge-digest.test.mjs「①」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-knowledge-digest
  status: active

## FR-setup-045 全仓测试绿
变更：2026-09-27-knowledge-digest
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 全仓测试绿；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-knowledge-digest/requirements.md#FR-05
最近确认：a3b99f259e9ac7e7fc5b8a06ff0d65845a21a8b2

## FR-setup-046 声明面归集：design 文件变更清单与 requirements 测试绑定路径复用既有解析器合并（
变更：2026-09-27-hunk-attribution-gate
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 声明面归集：design 文件变更清单与 requirements 测试绑定路径复用既有解析器合并（parseFileChangeList 与 extractR；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-hunk-attribution-gate/requirements.md#FR-01
最近确认：72be8fc7d2c78c132ca9fa612a3a8b14c469bd9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-hunk-attribution-gate:flow:FR-01
  tests: test/hunk-attribution-gate.test.mjs「声明面归集：design 清单 + requirements 绑定（NEW: 前缀与反斜杠归一）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-hunk-attribution-gate
  status: active

## FR-setup-047 提交面 hunk 对账：flow done 时逐文件统计 baseline..HEAD 的 hunk
变更：2026-09-27-hunk-attribution-gate
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 提交面 hunk 对账：flow done 时逐文件统计 baseline..HEAD 的 hunk 数，不在声明面的文件列入未归因清单并警告；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-hunk-attribution-gate/requirements.md#FR-02
最近确认：72be8fc7d2c78c132ca9fa612a3a8b14c469bd9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-hunk-attribution-gate:flow:FR-02
  tests: test/hunk-attribution-gate.test.mjs「未归因 + 竞争 + 残留三信号全路径」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-hunk-attribution-gate
  status: active

## FR-setup-048 跨变更竞争检测：其他活跃变更的声明面与提交面相交时，列出竞争文件、对方变更名与 hunk 数（同文件
变更：2026-09-27-hunk-attribution-gate
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 跨变更竞争检测：其他活跃变更的声明面与提交面相交时，列出竞争文件、对方变更名与 hunk 数（同文件无法按行归属，显式暴露）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-hunk-attribution-gate/requirements.md#FR-03
最近确认：72be8fc7d2c78c132ca9fa612a3a8b14c469bd9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-hunk-attribution-gate:flow:FR-03
  tests: test/hunk-attribution-gate.test.mjs「未归因 + 竞争 + 残留三信号全路径」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-hunk-attribution-gate
  status: active

## FR-setup-049 在途残留信号：提交面文件当前工作树仍有未提交 diff 时警告活跃并发 WIP
变更：2026-09-27-hunk-attribution-gate
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 在途残留信号：提交面文件当前工作树仍有未提交 diff 时警告活跃并发 WIP；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-hunk-attribution-gate/requirements.md#FR-04
最近确认：72be8fc7d2c78c132ca9fa612a3a8b14c469bd9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-hunk-attribution-gate:flow:FR-04
  tests: test/hunk-attribution-gate.test.mjs「未归因 + 竞争 + 残留三信号全路径」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-hunk-attribution-gate
  status: active

## FR-setup-050 分级配置：local.yaml hunk_gate 三档（warn 默认、error、off），非
变更：2026-09-27-hunk-attribution-gate
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 分级配置：local.yaml hunk_gate 三档（warn 默认、error、off），非 git 环境与异常 fail-soft 降级跳过；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-hunk-attribution-gate/requirements.md#FR-05
最近确认：72be8fc7d2c78c132ca9fa612a3a8b14c469bd9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-hunk-attribution-gate:flow:FR-05
  tests: test/hunk-attribution-gate.test.mjs「off 关闭与空面降级」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-hunk-attribution-gate
  status: active

## FR-setup-051 单测覆盖：声明面归集、hunk 对账、竞争检测、残留信号、三档分级、fail-soft 降级
变更：2026-09-27-hunk-attribution-gate
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 单测覆盖：声明面归集、hunk 对账、竞争检测、残留信号、三档分级、fail-soft 降级；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-hunk-attribution-gate/requirements.md#FR-06
最近确认：72be8fc7d2c78c132ca9fa612a3a8b14c469bd9c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-hunk-attribution-gate:flow:FR-06
  tests: test/hunk-attribution-gate.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-hunk-attribution-gate
  status: active

## FR-setup-052 不改 worktree 机制与既有「提交面夹带嫌疑 advisory」块（并行会话归属代码，保留原样
变更：2026-09-27-hunk-attribution-gate
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 不改 worktree 机制与既有「提交面夹带嫌疑 advisory」块（并行会话归属代码，保留原样，本门独立输出）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-hunk-attribution-gate/requirements.md#FR-07
最近确认：72be8fc7d2c78c132ca9fa612a3a8b14c469bd9c

## FR-setup-053 config-schema.js 的 hunk_gate 描述改为与实现一致：error 档未归因与
变更：2026-09-27-gate-docs-cleanup
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When config-schema.js 的 hunk_gate 描述改为与实现一致：error 档未归因与跨变更竞争任一在场阻断、在途残留恒仅警告；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-docs-cleanup/requirements.md#FR-01
最近确认：c3859534f48098d1a1fc64fbb3192a8b578a1b62

## FR-setup-054 cli-entry.md 补带日期注记：flow start UI 触达注入执行须知与 flow d
变更：2026-09-27-gate-docs-cleanup
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When cli-entry.md 补带日期注记：flow start UI 触达注入执行须知与 flow done probes 子步双门执法；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-docs-cleanup/requirements.md#FR-02
最近确认：c3859534f48098d1a1fc64fbb3192a8b578a1b62

## FR-setup-055 core-engine.md 补带日期注记：verify 探针族增员至 12（UI 视觉证据分级门预
变更：2026-09-27-gate-docs-cleanup
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When core-engine.md 补带日期注记：verify 探针族增员至 12（UI 视觉证据分级门预填与段渲染）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-docs-cleanup/requirements.md#FR-03
最近确认：c3859534f48098d1a1fc64fbb3192a8b578a1b62

## FR-setup-056 setup.md 补带日期注记：local.yaml 新增 ui_visual_gate 与 hun
变更：2026-09-27-gate-docs-cleanup
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When setup.md 补带日期注记：local.yaml 新增 ui_visual_gate 与 hunk_gate 两键及三档语义；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-docs-cleanup/requirements.md#FR-04
最近确认：c3859534f48098d1a1fc64fbb3192a8b578a1b62

## FR-setup-057 三卡 updated_at 刷新
变更：2026-09-27-gate-docs-cleanup
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 三卡 updated_at 刷新；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-docs-cleanup/requirements.md#FR-05
最近确认：c3859534f48098d1a1fc64fbb3192a8b578a1b62

## FR-setup-058 零代码行为改动（config-schema 仅字符串描述）
变更：2026-09-27-gate-docs-cleanup
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 零代码行为改动（config-schema 仅字符串描述）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-gate-docs-cleanup/requirements.md#FR-06
最近确认：c3859534f48098d1a1fc64fbb3192a8b578a1b62

## FR-setup-059 test/doc-ref-check.test.mjs 全绿（93 处引用 0 失效）
变更：2026-09-27-pushgate-green-repair
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When test/doc-ref-check.test.mjs 全绿（93 处引用 0 失效）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-pushgate-green-repair/requirements.md#FR-01
最近确认：eb946a2e7bf4a93671effef01ac7778043b7ba3f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-pushgate-green-repair:flow:FR-01
  tests: test/config-schema.test.mjs | test/doc-ref-check.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-pushgate-green-repair
  status: active

## FR-setup-060 纯文档+example 模板注释行，不改任何门档位缺省值与运行逻辑
变更：2026-09-27-pushgate-green-repair
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 纯文档+example 模板注释行，不改任何门档位缺省值与运行逻辑；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-pushgate-green-repair/requirements.md#FR-02
最近确认：eb946a2e7bf4a93671effef01ac7778043b7ba3f

## FR-setup-061 sillyspec gate verify --change <名> --docs-only 输出含 verify-test/verify-lint 的 informational 跳过说明、不执行测试命令、其余检查照跑；--docs-only 与 --full 并存 exit 2
变更：2026-10-06-verify-docs-prefill
状态：active
摘要：docs-only 预检；互斥
场景正文：
- 场景：docs-only 预检 — Given 任一 verify 阶段变更 / When `sillyspec gate verify --change <名> --docs-only` / Then ve
- 场景：互斥 — Given 任一变更名 / When `gate verify --change <名> --docs-only --full` / Then exit 2 且报错含互斥说
全文：.sillyspec/changes/archive/2026-10-06-verify-docs-prefill/requirements.md#FR-01
最近确认：e9c01f7cd4f66c5a2fb43bc6775ab9eb3723fad1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-verify-docs-prefill:flow:测试绑定FR-01
  tests: test/gate-docs-only.test.mjs「D1 docsOnly：verify-test/verify-lint informational 占位，测试命令不执行，artifacts 照跑」 | test/gate-docs-only.test.mjs「D2 对照：完整档走真实决策路径（非 docs-only 占位；跳过时有 CLI 自身的 dynamic-empty 理由）」 | test/gate-docs-only.test.mjs「D3 CLI 互斥：--docs-only 与 --full 并存 exit 2（先于变更存在性检查）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-verify-docs-prefill
  status: active

## FR-setup-062 探针 7 对 testFiles 为空的卡注入 FR 关联回归测试候选（渲染「既有用例」注记行，有归属卡的格子不受影响）；无 FR 知识/无命中时行为与现状逐字一致
变更：2026-10-06-verify-docs-prefill
状态：active
摘要：无归属卡获得候选；无 FR 知识
场景正文：
- 场景：无归属卡获得候选 — Given 变更触碰 src/lib.js、知识库有 active FR 覆盖该文件且绑定 test/existing.test.mjs、task-01 卡 allowed
- 场景：无 FR 知识 — Given 知识库无 FR 索引 / When runVerifyProbes / Then 无归属卡 testFiles 仍为空、无注记行（现状一致）。
全文：.sillyspec/changes/archive/2026-10-06-verify-docs-prefill/requirements.md#FR-02
最近确认：e9c01f7cd4f66c5a2fb43bc6775ab9eb3723fad1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-verify-docs-prefill:flow:测试绑定FR-02
  tests: test/probe7-fr-prefill.test.mjs「P1 无归属卡 + FR 命中：既有用例进 testFiles 且渲染注记行」 | test/probe7-fr-prefill.test.mjs「P3 无 FR 知识：行为与现状一致（无注入、无注记）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-verify-docs-prefill
  status: active

## FR-setup-063 local.yaml 配 plan.fill_batch_min_tasks: 3 后 buildCoordinatorStep 文案含「≤3」；未配置时含「≤8」（现状一致）
变更：2026-10-06-verify-docs-prefill
状态：active
摘要：配置生效；缺省与非法回退
场景正文：
- 场景：配置生效 — Given local.yaml 含 plan.fill_batch_min_tasks: 3 / When buildCoordinatorStep / Then 文案含
- 场景：缺省与非法回退 — Given 无 local.yaml 或键值非法 / When buildCoordinatorStep / Then 文案含「≤8」（与现状一致）。
全文：.sillyspec/changes/archive/2026-10-06-verify-docs-prefill/requirements.md#FR-03
最近确认：e9c01f7cd4f66c5a2fb43bc6775ab9eb3723fad1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-verify-docs-prefill:flow:测试绑定FR-03
  tests: test/plan-fill-batch-config.test.mjs「B1 未配置：文案含「≤8」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-verify-docs-prefill
  status: active

## FR-setup-064 backupVerifyResult 传 changeName 时备份文件名含 change 段；parseDesignApiTable 对「非零端点」返回 declared=null；refreshProbeSections 后手写 #### 子节存活
变更：2026-10-06-verify-docs-prefill
状态：active
摘要：三项清偿
场景正文：
- 场景：三项清偿 — 
全文：.sillyspec/changes/archive/2026-10-06-verify-docs-prefill/requirements.md#FR-04
最近确认：e9c01f7cd4f66c5a2fb43bc6775ab9eb3723fad1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-verify-docs-prefill:flow:测试绑定FR-04
  tests: test/verify-probes-refresh-backup.test.mjs「P3-1 清偿：backupVerifyResult 传 changeName 时备份文件名含 change 段」 | test/verify-probes-refresh-backup.test.mjs「P3-2 清偿：「非零端点」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-verify-docs-prefill
  status: active

## FR-setup-065 写新 step guide 后，同步骤旧指纹 guide 文件被清理、仍被任一 state 引用的文件保留
变更：2026-10-06-verify-docs-prefill
状态：active
摘要：白名单清理
场景正文：
- 场景：白名单清理 — Given guideRoot 有同步骤三份不同指纹 + 他步骤一份，state 引用其中一份 / When 清理（keep=新文件）/ Then 未引用旧指纹被删、被引用
全文：.sillyspec/changes/archive/2026-10-06-verify-docs-prefill/requirements.md#FR-05
最近确认：e9c01f7cd4f66c5a2fb43bc6775ab9eb3723fad1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-verify-docs-prefill:flow:测试绑定FR-05
  tests: test/step-guide-prune.test.mjs「G1-G3：旧指纹清理 / state 引用保留 / 他步骤不动」 | test/step-guide-prune.test.mjs「目录缺失：返回 0 不抛（fail-soft）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-verify-docs-prefill
  status: active

## FR-setup-066 既有 test:core 全绿，npm run lint 通过，新增测试收录 test:core
变更：2026-10-06-verify-docs-prefill
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本变更全部实现合入 / When `npm run test:core` 与 `npm run lint` / Then 均零失败退出（CLI 冒烟另证：--d
全文：.sillyspec/changes/archive/2026-10-06-verify-docs-prefill/requirements.md#FR-06
最近确认：e9c01f7cd4f66c5a2fb43bc6775ab9eb3723fad1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-verify-docs-prefill:flow:测试绑定FR-06
  tests: test/step-guide-prune.test.mjs「目录缺失：返回 0 不抛（fail-soft）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-verify-docs-prefill
  status: active

## FR-setup-067 plan postcheck：仅 Wave 形态错误（同 Wave 共享/非法 Wave 号/伪并行串行链）时自动重排复验通过（输出含自动重排公告，plan.md/tasks.md W 列已被 adoptPlanWaves 更新）；重排后仍有错则报新错误并说明已自动重排；混有非 Wave 类错误时不自动重排（行为=现状）
变更：2026-10-07-wave-auto-adopt-review-dedup
状态：active
摘要：拓扑可分离的同 Wave 冲突；混合错误不重排
场景正文：
- 场景：拓扑可分离的同 Wave 冲突 — Given task-02 depends_on task-01 且两卡同改 src/shared.js 被手排进同一 Wave / When plan postcheck
- 场景：混合错误不重排 — Given 同 Wave 冲突 + task-02 缺 title_zh / When plan postcheck / Then 不自动重排，两族错误均报出（title_
全文：.sillyspec/changes/archive/2026-10-07-wave-auto-adopt-review-dedup/requirements.md#FR-01
最近确认：87d6b17a841895df9e83a7304e629f07a1cfded8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-wave-auto-adopt-review-dedup:flow:测试绑定FR-01
  tests: test/wave-auto-adopt.test.mjs「WA1 同 Wave 冲突且拓扑可分离 → 自动重排后 postcheck 通过」 | test/wave-auto-adopt.test.mjs「WA2 伪并行碎片（4 独立任务手排四波，≥2 可合并对）→ 自动合并后通过」 | test/wave-auto-adopt.test.mjs「WA4 混有非 Wave 类错误 → 不自动重排」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-wave-auto-adopt-review-dedup
  status: active

## FR-setup-068 plan.auto_adopt_waves: false 时零自动重排（报错现状 + adopt-waves 指路），config-schema 注册该键且 renderExample 含 token
变更：2026-10-07-wave-auto-adopt-review-dedup
状态：active
摘要：关闭档
场景正文：
- 场景：关闭档 — Given local.yaml 配 plan.auto_adopt_waves: false 与拓扑可分离冲突形态 / When plan postcheck / The
全文：.sillyspec/changes/archive/2026-10-07-wave-auto-adopt-review-dedup/requirements.md#FR-02
最近确认：87d6b17a841895df9e83a7304e629f07a1cfded8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-wave-auto-adopt-review-dedup:flow:测试绑定FR-02
  tests: test/config-schema.test.mjs | test/wave-auto-adopt.test.mjs「WA3 auto_adopt_waves: false → 零自动重排（冲突照报）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-wave-auto-adopt-review-dedup
  status: active

## FR-setup-069 renderReviewerTaskbook：changeDir 有既有 review.json 时任务书含前轮 findings 列表（severity+title）与去重引导语；无 review.json 时任务书与现状逐字一致
变更：2026-10-07-wave-auto-adopt-review-dedup
状态：active
摘要：复审注入
场景正文：
- 场景：复审注入 — Given changeDir 有前轮 FAIL 的 review.json（2 条 findings）/ When renderReviewerTaskbook / Th
全文：.sillyspec/changes/archive/2026-10-07-wave-auto-adopt-review-dedup/requirements.md#FR-03
最近确认：87d6b17a841895df9e83a7304e629f07a1cfded8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-wave-auto-adopt-review-dedup:flow:测试绑定FR-03
  tests: test/wave-auto-adopt.test.mjs「RB1 复审任务书含前轮 findings；首评任务书与现状一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-wave-auto-adopt-review-dedup
  status: active

## FR-setup-070 Design Grill 步骤 prompt 含前轮发现去重引导（对既有 review 语义无损）
变更：2026-10-07-wave-auto-adopt-review-dedup
状态：active
摘要：既有机制核查
场景正文：
- 场景：既有机制核查 — Given Grill 复审轮 / When prompt 渲染 / When {PRIOR_REVIEW_FACTS} 注入 / Then 前轮事实段照常在场（既有机制零
全文：.sillyspec/changes/archive/2026-10-07-wave-auto-adopt-review-dedup/requirements.md#FR-04
最近确认：87d6b17a841895df9e83a7304e629f07a1cfded8

## FR-setup-071 （并入 FR-01-04 的组合验证）既有 test:core 全绿，npm run lint 通过，新增测试收录 test:core
变更：2026-10-07-wave-auto-adopt-review-dedup
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本变更全部实现合入 / When npm run test:core 与 npm run lint / Then 均零失败退出（CLI 冒烟另证：4 任务伪并行
全文：.sillyspec/changes/archive/2026-10-07-wave-auto-adopt-review-dedup/requirements.md#FR-05
最近确认：87d6b17a841895df9e83a7304e629f07a1cfded8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-wave-auto-adopt-review-dedup:flow:测试绑定FR-05
  tests: test/wave-auto-adopt.test.mjs「WA1-WA4/RB1 全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-wave-auto-adopt-review-dedup
  status: active

## FR-setup-072 评审档位撤销说明（记录性条目，无代码面）
变更：2026-10-07-wave-auto-adopt-review-dedup
状态：active
摘要：撤销留痕
场景正文：
- 场景：撤销留痕 — Given 收口评审 / When 核对 design 与 requirements / Then 撤销三项与理由在档（设计文档「风险与死路」与本条）。
全文：.sillyspec/changes/archive/2026-10-07-wave-auto-adopt-review-dedup/requirements.md#FR-06
最近确认：87d6b17a841895df9e83a7304e629f07a1cfded8

## FR-setup-073 实测门失败面增量重跑（task-07 追加，方案 1 并入）：前轮失败后下轮只跑「失败批测试文件 ∪ 自失败基线以来变更文件」的三源推断面，未触碰绿面复用；verify: test_rerun: full 恒全子集（现状）
变更：2026-10-07-wave-auto-adopt-review-dedup
状态：active
摘要：修复轮增量；保守档
场景正文：
- 场景：修复轮增量 — Given 全子集首跑 1/4 测试文件失败并落账 / When 修复该文件后重跑 verify --done / Then mode=incremental-rerun、
- 场景：保守档 — Given local.yaml 配 verify: test_rerun: full / When 同场景重跑 / Then 仍全子集模式（dynamic-subset，
全文：.sillyspec/changes/archive/2026-10-07-wave-auto-adopt-review-dedup/requirements.md#FR-07
最近确认：87d6b17a841895df9e83a7304e629f07a1cfded8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-wave-auto-adopt-review-dedup:flow:测试绑定FR-07
  tests: test/test-incremental-rerun.test.mjs「IR1 computeIncrementalFace 纯函数三态」 | test/test-incremental-rerun.test.mjs「IR2 集成主链路：全子集失败→修复→增量绿→ledger 清账」 | test/test-incremental-rerun.test.mjs「IR3 verify: test_rerun: full → 恒全子集（现状行为）」 | test/test-incremental-rerun.test.mjs「IR4 ledger 读写 fail-soft + 首跑前 ledger 读不到」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-wave-auto-adopt-review-dedup
  status: active

## FR-setup-074 指引面（根 SKILL.md / README.md / CLAUDE.md / .claude/CLAUDE.md / brainstorm、auto skill）无 sillyspec run quick、/sillyspec:quick 引用及「已退役/存量收尾」注记，小改动指引统一指向 flow start/done
变更：2026-10-10-quick-refs-purge
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 六个指引文件 / When grep 检索 quick（忽略 quicklog）/ Then 零命中；小改动引导语均含 flow start 或 flow do
全文：.sillyspec/changes/archive/2026-10-10-quick-refs-purge/requirements.md#FR-01
最近确认：5fb2a6a94a3822711af676ffcfd0fd010ff6464d

## FR-setup-075 .claude/skills/sillyspec-quick/ 目录与 assets/command-cards/run-quick.md 删除，src/command-cards.js 的 COMMAND_CARD_NAMES 同步移除 run-quick
变更：2026-10-10-quick-refs-purge
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 卡资产目录与枚举 / When `node test/command-cards.test.mjs` / When readCardAssets 读取 / Th
全文：.sillyspec/changes/archive/2026-10-10-quick-refs-purge/requirements.md#FR-02
最近确认：5fb2a6a94a3822711af676ffcfd0fd010ff6464d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-quick-refs-purge:flow:测试绑定FR-02
  tests: test/command-cards.test.mjs「资产齐全 + 双落点 7 卡」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-quick-refs-purge
  status: active

## FR-setup-076 test/command-cards.test.mjs 与 test/input-teach-copyable.test.mjs 同步更新且跑绿
变更：2026-10-10-quick-refs-purge
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 更新后的两测试 / When `node test/command-cards.test.mjs` 与 `node --test test/input-teac
全文：.sillyspec/changes/archive/2026-10-10-quick-refs-purge/requirements.md#FR-03
最近确认：5fb2a6a94a3822711af676ffcfd0fd010ff6464d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-quick-refs-purge:flow:测试绑定FR-03
  tests: test/command-cards.test.mjs「40/40 ALL PASS」 | test/input-teach-copyable.test.mjs「②b 非 src 教学面实例在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-quick-refs-purge
  status: active

## FR-setup-077 AGENTS.md 已存在（无标记）时，追加的受管块内容为完整模板全文（用户原文字节保留在块外）
变更：2026-10-10-init-full-injection
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 项目根已有用户自有 AGENTS.md（无 `<!-- SillySpec v` 标记）/ When 执行 sillyspec init（含 --tool co
全文：.sillyspec/changes/archive/2026-10-10-init-full-injection/requirements.md#FR-01
最近确认：ea9b0242d28e68b1eb7c5b070ee9b5c29a31326d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-init-full-injection:flow:测试绑定FR-01
  tests: test/init-agents-injection.test.mjs「Case 4a: AGENTS.md 异版本追加态 → 受管块刷新，块外内容保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-init-full-injection
  status: active

## FR-setup-078 gemini/opencode（GEMINI.md / INSTRUCTIONS.md）同样注入完整指引，版本标记幂等（同版本跳过、异版本刷新块）
变更：2026-10-10-init-full-injection
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 用户自有 GEMINI.md / INSTRUCTIONS.md（无标记）/ When init --tool gemini / opencode / Then
全文：.sillyspec/changes/archive/2026-10-10-init-full-injection/requirements.md#FR-02
最近确认：ea9b0242d28e68b1eb7c5b070ee9b5c29a31326d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-init-full-injection:flow:测试绑定FR-02
  tests: test/init-agents-injection.test.mjs「Case 13: INSTRUCTIONS.md 用户自有文件 → 追加完整受管段 + 同版本幂等」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-init-full-injection
  status: active

## FR-setup-079 codex/gemini/opencode 老安装的旧 ## SillySpec 小段重跑 init 时迁移为完整受管段，不双段
变更：2026-10-10-init-full-injection
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given AGENTS.md/GEMINI.md 为 v≤3.32.3 老安装产物（含旧小段）/ When 重跑 init / Then 旧段被截除、恰有一个完整受管段；
全文：.sillyspec/changes/archive/2026-10-10-init-full-injection/requirements.md#FR-03
最近确认：ea9b0242d28e68b1eb7c5b070ee9b5c29a31326d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-init-full-injection:flow:测试绑定FR-03
  tests: test/init-agents-injection.test.mjs「Case 14: GEMINI.md 整文件即旧小段 → 迁移为完整受管块，无空壳残留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-init-full-injection
  status: active

## FR-setup-080 INJECTION_CONTENT 常量删除（旧文本仅保留于旧段迁移函数内作精确匹配用）
变更：2026-10-10-init-full-injection
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given src/init.js / Then 全文无 INJECTION_CONTENT 引用；注入内容唯一来源为 templates/agents-instructi
全文：.sillyspec/changes/archive/2026-10-10-init-full-injection/requirements.md#FR-04
最近确认：ea9b0242d28e68b1eb7c5b070ee9b5c29a31326d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-init-full-injection:flow:测试绑定FR-04
  tests: test/check-syntax.mjs「未引用导出/内容规则（lint 面）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-init-full-injection
  status: active

## FR-setup-081 package.json 版本 bump：已装仓重跑 init 经版本差触发受管段升级为完整内容（2026-09-25-thin-release-pack 实证教训：只改模板不升版本=传播零效果）
变更：2026-10-10-init-full-injection
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 已装仓 AGENTS.md 带 v3.32.3 小段受管块 / When 用 v3.32.4 重跑 init / Then 命中异版本追加态分支，块被替换为完整
全文：.sillyspec/changes/archive/2026-10-10-init-full-injection/requirements.md#FR-05
最近确认：ea9b0242d28e68b1eb7c5b070ee9b5c29a31326d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-init-full-injection:flow:测试绑定FR-05
  tests: test/init-agents-injection.test.mjs「Case 4a: 异版本追加态块刷新（版本差触发机制的行为面）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-init-full-injection
  status: active

## FR-setup-082 test/init-agents-injection.test.mjs 及相关测试全绿，lint 通过
变更：2026-10-10-init-full-injection
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本变更的 src/test 改动 / When 运行 node test/init-agents-injection.test.mjs 与 npm run li
全文：.sillyspec/changes/archive/2026-10-10-init-full-injection/requirements.md#FR-06
最近确认：ea9b0242d28e68b1eb7c5b070ee9b5c29a31326d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-init-full-injection:flow:测试绑定FR-06
  tests: test/init-agents-injection.test.mjs「全套件 70/70（含新增 Case 12-14）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-init-full-injection
  status: active

## FR-setup-083 跨仓 worktree 按仓落位配置生效
变更：2026-10-10-cross-worktree-toolchain
状态：active
摘要：主路径；placement 指向跨仓仓根内
全文：.sillyspec/changes/archive/2026-10-10-cross-worktree-toolchain/requirements.md#FR-01
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-worktree-toolchain:flow:测试绑定FR-01
  tests: test/cross-worktree-placement.test.mjs「crossPlacement 落位 + 仓根内拒绝 + 缺省零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-worktree-toolchain
  status: active

## FR-setup-084 落位注册表保住全链可发现性
变更：2026-10-10-cross-worktree-toolchain
状态：active
摘要：注册表寻回挪位 worktree
全文：.sillyspec/changes/archive/2026-10-10-cross-worktree-toolchain/requirements.md#FR-02
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-worktree-toolchain:flow:测试绑定FR-02
  tests: test/cross-worktree-placement.test.mjs「注册表寻回 + 悬挂键 sweep + 无 meta 不入列 + 损坏降级」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-worktree-toolchain
  status: active

## FR-setup-085 WSL 跨文件系统分裂警告（advisory）
变更：2026-10-10-cross-worktree-toolchain
状态：active
摘要：WSL 主仓 + Windows 盘跨仓
全文：.sillyspec/changes/archive/2026-10-10-cross-worktree-toolchain/requirements.md#FR-03
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-worktree-toolchain:flow:测试绑定FR-03
  tests: test/cross-worktree-placement.test.mjs「WSL 分裂警告命中与不误报」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-worktree-toolchain
  status: active

## FR-setup-086 maven/gradle 缺省供给落 n/a
变更：2026-10-10-cross-worktree-toolchain
状态：active
摘要：maven 仓 worktree 供给
全文：.sillyspec/changes/archive/2026-10-10-cross-worktree-toolchain/requirements.md#FR-04
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-worktree-toolchain:flow:测试绑定FR-04
  tests: test/worktree-deps-provision.test.mjs「maven/gradle 根供给 n/a 零 spawn」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-worktree-toolchain
  status: active

## FR-setup-087 deps 门控对 n/a 放行
变更：2026-10-10-cross-worktree-toolchain
状态：active
摘要：跨仓 maven deps 门
全文：.sillyspec/changes/archive/2026-10-10-cross-worktree-toolchain/requirements.md#FR-05
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-worktree-toolchain:flow:测试绑定FR-05
  tests: test/worktree-deps-provision.test.mjs「n/a 在放行集断言（depsOk 同源语义）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-worktree-toolchain
  status: active

## FR-setup-088 跨仓主副本直写检测告警
变更：2026-10-10-cross-worktree-toolchain
状态：active
摘要：D-007 签名（空 worktree + 主副本推进命中声明面）
全文：.sillyspec/changes/archive/2026-10-10-cross-worktree-toolchain/requirements.md#FR-06
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-worktree-toolchain:flow:测试绑定FR-06
  tests: test/cross-main-copy-bypass.test.mjs「交集命中告警 + 未命中/声明面缺失不告警」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-worktree-toolchain
  status: active

## FR-setup-089 直写检测 advisory 不阻断
变更：2026-10-10-cross-worktree-toolchain
状态：active
摘要：检测自身异常
全文：.sillyspec/changes/archive/2026-10-10-cross-worktree-toolchain/requirements.md#FR-07
最近确认：83f2ee5bf60bcaed673e1da3848b46505ee29bcd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-worktree-toolchain:flow:测试绑定FR-07
  tests: test/cross-main-copy-bypass.test.mjs「git 失败 fail-open 零阻断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-worktree-toolchain
  status: active

## FR-setup-090 parseRepoRegistry 双形态解析：字符串条目行为逐字节不变；对象条目（块式 key: 后缩进子键 / inline {path:.., worktree:..}）Map 值恒取 path（13 个消费文件零改动）；新增 parseRepoWorktreePlacements 导出读 worktree 子键
变更：2026-10-10-repo-inline-worktree-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-repo-inline-worktree-placement/requirements.md#FR-01
最近确认：1afcd83db8d1680f0ca8146c043294ca9fdc1549

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-repo-inline-worktree-placement:flow:测试绑定FR-01
  tests: test/parse-repo.test.mjs「场景 16：对象条目块式 + inline」 | test/parse-repo.test.mjs「场景 17：块式条目后紧跟下一条目」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-repo-inline-worktree-placement
  status: active

## FR-setup-091 ensureCrossWorktrees 落位优先级：repos.<key>.worktree > worktree.crossPlacement.<key> > 默认公式；仓根内拒绝/注册表/WSL 警告语义对两配置源一致
变更：2026-10-10-repo-inline-worktree-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-repo-inline-worktree-placement/requirements.md#FR-02
最近确认：1afcd83db8d1680f0ca8146c043294ca9fdc1549

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-repo-inline-worktree-placement:flow:测试绑定FR-02
  tests: test/cross-worktree-placement.test.mjs「repos 条目内联 worktree 落位 + 优先级高于 crossPlacement」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-repo-inline-worktree-placement
  status: active

## FR-setup-092 hooks/worktree-guard analyzeCrossRepoCd 与 worktree-deps registeredRepoRoots 对对象形态不失效（cd 纠偏取 path；roots 集合不含 worktree 子键值）
变更：2026-10-10-repo-inline-worktree-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-repo-inline-worktree-placement/requirements.md#FR-03
最近确认：1afcd83db8d1680f0ca8146c043294ca9fdc1549

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-repo-inline-worktree-placement:flow:测试绑定FR-03
  tests: test/worktree-deps-sibling-repo.test.mjs | test/worktree-guard-cross-repo-cd.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-repo-inline-worktree-placement
  status: active

## FR-setup-093 config-schema 文档：repos.<key>.worktree 键条目 + crossPlacement 标注兼容保留（推荐 repos 内联）
变更：2026-10-10-repo-inline-worktree-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-repo-inline-worktree-placement/requirements.md#FR-04
最近确认：1afcd83db8d1680f0ca8146c043294ca9fdc1549

## FR-setup-094 测试：双形态解析/优先级/旁路消费方不失效，全绿
变更：2026-10-10-repo-inline-worktree-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-repo-inline-worktree-placement/requirements.md#FR-05
最近确认：1afcd83db8d1680f0ca8146c043294ca9fdc1549

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-repo-inline-worktree-placement:flow:测试绑定FR-05
  tests: test/cross-worktree-placement.test.mjs | test/parse-repo.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-repo-inline-worktree-placement
  status: active

## FR-setup-095 local.yaml 新段 review_probes：条目 {id: 自由文本标识, scope: thin|thick|all 缺省 all, lines: 自由文本清单行数组, command: 可选命令串（stdout 追加清单行）}——零内容枚举、零语言/框架绑定（内容全开放，命令任意 shell）；缺省/未配置=两面任务书与现状逐字一致（零回归）
变更：2026-10-12-review-probe-injection
状态：active
摘要：未配置零注入
场景正文：
- 场景：未配置零注入 — Given local.yaml 无 review_probes 段；When 渲染 thin 任务书与 thick 任务书；Then 输出与改动前逐字一致（无探针段）。
全文：.sillyspec/changes/archive/2026-10-12-review-probe-injection/requirements.md#FR-01
最近确认：e12fa207aec9cc34ae981eb1ffaf02ff3e6aa9eb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-review-probe-injection:flow:测试绑定FR-01
  tests: test/review-probes.test.mjs「未配置零注入（thin/thick 双面与现状逐字一致）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-review-probe-injection
  status: active

## FR-setup-096 新模块 src/review-probes.js：解析+装载+行解析纯函数（校验容错 fail-soft：单条目坏跳过并告警，不拦流程）；容量帽（条目≤16、每条行≤12、单行≤300 字符、命令超时 10s、命令输出≤2KB/≤20 行，超帽截断并留痕）
变更：2026-10-12-review-probe-injection
状态：active
摘要：坏条目 fail-soft
场景正文：
- 场景：坏条目 fail-soft — Given review_probes 含 1 条坏条目（如缺 id）+ 2 条好条目；When loadReviewProbes；Then 返回 2 条好条目 + 1 条
全文：.sillyspec/changes/archive/2026-10-12-review-probe-injection/requirements.md#FR-02
最近确认：e12fa207aec9cc34ae981eb1ffaf02ff3e6aa9eb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-review-probe-injection:flow:测试绑定FR-02
  tests: test/review-probes.test.mjs「解析校验 fail-soft + 容量帽截断留痕 + 命令超时/失败 fail-soft」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-review-probe-injection
  status: active

## FR-setup-097 注入面一：flow-review.js renderReviewerTaskbook 增可选 probeLines 参数，在【检查单】后渲染【项目评审探针】段（flow.js 调用点接 local.yaml 装配）
变更：2026-10-12-review-probe-injection
状态：active
摘要：thin 注入
场景正文：
- 场景：thin 注入 — Given local.yaml 配 1 条 scope:thin 探针（2 行）；When flow done 触发评审任务书渲染；Then 任务书含【项目评审探针】段且
全文：.sillyspec/changes/archive/2026-10-12-review-probe-injection/requirements.md#FR-03
最近确认：e12fa207aec9cc34ae981eb1ffaf02ff3e6aa9eb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-review-probe-injection:flow:测试绑定FR-03
  tests: test/review-probes.test.mjs「renderReviewerTaskbook 注入段在场/缺省零变化」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-review-probe-injection
  status: active

## FR-setup-098 注口面二：review-dispatch.js buildReviewerTaskBook 增可选 probeLines 参数，在审查清单后渲染同款段（两处调用点接装配）
变更：2026-10-12-review-probe-injection
状态：active
摘要：thick 注入
场景正文：
- 场景：thick 注入 — Given 配 1 条 scope:thick 探针；When buildReviewerTaskBook({ stage:'brainstorm', probeLines
全文：.sillyspec/changes/archive/2026-10-12-review-probe-injection/requirements.md#FR-04
最近确认：e12fa207aec9cc34ae981eb1ffaf02ff3e6aa9eb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-review-probe-injection:flow:测试绑定FR-04
  tests: test/review-probes.test.mjs「buildReviewerTaskBook 注入段在场/缺省零变化」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-review-probe-injection
  status: active

## FR-setup-099 config-schema.js 登记 review_probes 段（读键/示例/说明，遵循既有条目格式）
变更：2026-10-12-review-probe-injection
状态：active
摘要：登记在场
场景正文：
- 场景：登记在场 — When 读 config-schema.js；Then 存在 review_probes 条目且 readers 指向 src/review-probes.js。
全文：.sillyspec/changes/archive/2026-10-12-review-probe-injection/requirements.md#FR-05
最近确认：e12fa207aec9cc34ae981eb1ffaf02ff3e6aa9eb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-review-probe-injection:flow:测试绑定FR-05
  tests: test/review-probes.test.mjs「config-schema 登记在场」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-review-probe-injection
  status: active

## FR-setup-100 新增单测：解析校验/scope 过滤/容量帽/命令 fail-soft 与超时/thin 任务书注入段在场与未配置零注入/thick 任务书同款
变更：2026-10-12-review-probe-injection
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — When `node --test test/review-probes.test.mjs test/flow-review.test.mjs`；Then 全部 pass
全文：.sillyspec/changes/archive/2026-10-12-review-probe-injection/requirements.md#FR-06
最近确认：e12fa207aec9cc34ae981eb1ffaf02ff3e6aa9eb

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-review-probe-injection:flow:测试绑定FR-06
  tests: test/review-probes.test.mjs「全量用例 + flow-review 回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-review-probe-injection
  status: active

## FR-setup-101 标记在场时全新 flow start 无声明 flag → exit 2 给两选一（--no-prestage 声明留痕 / run brainstorm 预段），文案含标记来源与原因
变更：2026-10-14-prestage-consent-gate
状态：active
摘要：标记在场全新 start 无声明
场景正文：
- 场景：标记在场全新 start 无声明 — Given 临时仓已有 route-hindsight 标记（tasks 改写率 0.9 超阈）；When `flow start --change <新名> --input <含成功标准的合法输入>`（无 --no-prestage）；Then exit 2，输出含「预段选道同意门」/来源变更名/原因/两选一；标记文件仍在；变更目录未创建
全文：.sillyspec/changes/archive/2026-10-14-prestage-consent-gate/requirements.md#FR-01
最近确认：fd7047230ffd838b14315d8be221575da00673af

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-prestage-consent-gate:flow:测试绑定FR-01
  tests: test/prestage-consent-gate.test.mjs「① 拦：标记在场 + 全新 start 无声明 → exit 2 两选一，标记不消费」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-prestage-consent-gate
  status: active

## FR-setup-102 --no-prestage 声明后放行，flow-state 落 prestage_ack 留痕，标记文件消费删除
变更：2026-10-14-prestage-consent-gate
状态：active
摘要：声明放行与留痕
场景正文：
- 场景：声明放行与留痕 — Given 临时仓已有 route-hindsight 标记；When `flow start --change <新名> --input <合法输入> --no-prestage`；Then exit 0，flow-state.yaml 含 `prestage_ack: true`，标记文件已删除，输出含声明放行留痕行
全文：.sillyspec/changes/archive/2026-10-14-prestage-consent-gate/requirements.md#FR-02
最近确认：fd7047230ffd838b14315d8be221575da00673af

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-prestage-consent-gate:flow:测试绑定FR-02
  tests: test/prestage-consent-gate.test.mjs「② 放：--no-prestage 声明 → status 0 + prestage_ack 留痕 + 标记消费」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-prestage-consent-gate
  status: active

## FR-setup-103 adopt（头脑风暴收编）路径自动消费标记；resume 重入与平台 writer 预建空目录路径不受新门影响
变更：2026-10-14-prestage-consent-gate
状态：active
摘要：三豁免面
场景正文：
- 场景：三豁免面 — Given 三仓分别处于：①头脑风暴产物在场+标记 ②在途变更已起跑后落标记 ③预建空变更目录+标记；When 各自跑 `flow start`；Then ① adopt 收编成功且标记删除；② 恢复简报 exit 0 标记不动；③ 正常起跑 exit 0 标记不动
全文：.sillyspec/changes/archive/2026-10-14-prestage-consent-gate/requirements.md#FR-03
最近确认：fd7047230ffd838b14315d8be221575da00673af

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-prestage-consent-gate:flow:测试绑定FR-03
  tests: test/prestage-consent-gate.test.mjs「③ adopt 消费 / ④ 平台 writer 豁免 / ⑤ resume 豁免」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-prestage-consent-gate
  status: active

## FR-setup-104 选道判据三处同步：本仓 AGENTS.md、templates/agents-instruction.md、assets/command-cards/flow.md
变更：2026-10-14-prestage-consent-gate
状态：active
摘要：三处文案落盘
场景正文：
- 场景：三处文案落盘 — Given 本变更已实现；Then AGENTS.md 与 templates/agents-instruction.md 选道表第 1/2 行含来源判据与同意门指路且逐字一致；assets/co
全文：.sillyspec/changes/archive/2026-10-14-prestage-consent-gate/requirements.md#FR-04
最近确认：fd7047230ffd838b14315d8be221575da00673af

## FR-setup-105 新增测试覆盖门行为（拦/放/消费/adopt 消费/平台豁免/resume 豁免），全量 npm test 零失败
变更：2026-10-14-prestage-consent-gate
状态：active
摘要：测试面与回归
场景正文：
- 场景：测试面与回归 — Given 实现与测试落盘；When `node --test test/prestage-consent-gate.test.mjs` 与全量 `npm test`；Then 7/7 通过且全量零失败
全文：.sillyspec/changes/archive/2026-10-14-prestage-consent-gate/requirements.md#FR-05
最近确认：fd7047230ffd838b14315d8be221575da00673af

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-prestage-consent-gate:flow:测试绑定FR-05
  tests: test/prestage-consent-gate.test.mjs「⑥ 无标记零影响 / ⑦ 单元面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-prestage-consent-gate
  status: active

## FR-setup-106 极速触发与留痕
变更：2026-10-14-thin-turbo-mode
状态：active
摘要：默认场景
依据决策：D-001@v1、D-003@v1、D-005@v1
场景正文：
- 场景：默认场景 — Given 用户显式表达极速意图，agent 执行 `sillyspec flow start --change <名> --input "..." --turbo`；When flow start 处理该 flag
全文：.sillyspec/changes/archive/2026-10-14-thin-turbo-mode/requirements.md#FR-01
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-thin-turbo-mode:flow:测试绑定FR-01
  tests: test/turbo-mode-start.test.mjs「flow start --turbo 留痕与指引行；无 flag 零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-thin-turbo-mode
  status: active

## FR-setup-107 flow done 跳过面（读态生效）
变更：2026-10-14-thin-turbo-mode
状态：active
摘要：默认场景
依据决策：D-002@v1、D-003@v1、D-005@v1、D-007@v1
场景正文：
- 场景：默认场景 — Given 变更 flow-state 含 `turbo: true` 且 `tier !== 'thick'`（升厚即失效，D-007），执行 `flow done`；Then 以下各项跳过/降档且逐项在收口输出留痕：
全文：.sillyspec/changes/archive/2026-10-14-thin-turbo-mode/requirements.md#FR-02
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-thin-turbo-mode:flow:测试绑定FR-02
  tests: test/turbo-mode-done-skip.test.mjs「turbo done 跳过面逐项留痕；升厚失效 D-007」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-thin-turbo-mode
  status: active

## FR-setup-108 必留面语义不变
变更：2026-10-14-thin-turbo-mode
状态：active
摘要：默认场景
依据决策：D-002@v1、D-006@v1
场景正文：
- 场景：默认场景 — Given turbo 变更 flow done；Then spec 结构校验（verifyThinDocsV2）、tasks 全勾门、ledger 门、patch 冻结（change.patch/change-patc
全文：.sillyspec/changes/archive/2026-10-14-thin-turbo-mode/requirements.md#FR-03
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-thin-turbo-mode:flow:测试绑定FR-03
  tests: test/turbo-mode-done-keep.test.mjs「全勾门/design 空槽拒收不放松；非 turbo 零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-thin-turbo-mode
  status: active

## FR-setup-109 提示词面三处同步
变更：2026-10-14-thin-turbo-mode
状态：active
摘要：默认场景
依据决策：D-001@v1、D-003@v1、D-004@v1
场景正文：
- 场景：默认场景 — Given 极速模式落地；Then ① AGENTS.md 选道表新增极速行：触发判据=用户显式极速原话，携带 `--turbo`，禁 agent 自启；② flow 命令卡（assets/com
全文：.sillyspec/changes/archive/2026-10-14-thin-turbo-mode/requirements.md#FR-04
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-thin-turbo-mode:flow:测试绑定FR-04
  tests: test/turbo-mode-scope.test.mjs「提示词面三处文案锚（用例③）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-thin-turbo-mode
  status: active

## FR-setup-110 作用域隔离
变更：2026-10-14-thin-turbo-mode
状态：active
摘要：默认场景
依据决策：D-004@v1、D-007@v1
场景正文：
- 场景：默认场景 — Given 任意厚道命令 `run <stage>` 或未带 turbo 的薄道变更；Then 行为与改动前逐字一致：厚道全族代码路径零改动；跳过面仅由 flow-state turbo 字段激活，无环境变量/全局态旁路
全文：.sillyspec/changes/archive/2026-10-14-thin-turbo-mode/requirements.md#FR-05
最近确认：d49dd2b2cb7f870dcba1943e8e1309da49a3c714

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-thin-turbo-mode:flow:测试绑定FR-05
  tests: test/turbo-mode-scope.test.mjs「无 env 旁路；--turbo --thick 同给不生效」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-thin-turbo-mode
  status: active

## FR-setup-111 TDD 声明面全部带分层适用：纯逻辑严格先写测试、行为契约断言用户可见行为、视觉样式与纯配置不写测试（记「不适用：理由」）——覆盖 testcase-design 单一源、规则 3 三实例（agents-instruction 模板/AGENTS.md/CLAUDE.md）、execute 阶段提示词、dispatch 双后端、flow 命令卡
变更：2026-10-14-tdd-scope-guidance
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — 
全文：.sillyspec/changes/archive/2026-10-14-tdd-scope-guidance/requirements.md#FR-01
最近确认：87c99da612c0fb3a7299c1e7e3e0be5820972fe1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-tdd-scope-guidance:flow:测试绑定FR-01
  tests: test/tdd-scope-guidance.test.mjs「单一源含按层适用块＋标题与7条检查不破＋规则3三实例尾注＋execute·dispatch·flow卡限定＋提取副本同步」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-tdd-scope-guidance
  status: active

## FR-setup-112 机器门零改动（只动引导措辞，不动 src/flow.js 门逻辑）
变更：2026-10-14-tdd-scope-guidance
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本变更两笔提交（99eaf0a7 起）→ When 审计其提交面 → Then pathspec 不含 src/flow.js（工作树中 src/flow.js
全文：.sillyspec/changes/archive/2026-10-14-tdd-scope-guidance/requirements.md#FR-02
最近确认：87c99da612c0fb3a7299c1e7e3e0be5820972fe1

## FR-setup-113 新增范围断言测试与既有注入测试（execute/quick-testcase-design-include 等）全绿
变更：2026-10-14-tdd-scope-guidance
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 上述措辞面落盘 → When 逐文件断言 → When 跑既有注入测试 → Then 新增 23 断言全过且既有测试全绿。
全文：.sillyspec/changes/archive/2026-10-14-tdd-scope-guidance/requirements.md#FR-03
最近确认：87c99da612c0fb3a7299c1e7e3e0be5820972fe1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-tdd-scope-guidance:flow:测试绑定FR-03
  tests: test/execute-testcase-design-include.test.mjs | test/input-teach-copyable.test.mjs | test/quick-retired.test.mjs | test/quick-testcase-design-include.test.mjs | test/tdd-scope-guidance.test.mjs「全部通过（23 断言）」 | test/verify-probes-assertion-quality.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-tdd-scope-guidance
  status: active

## FR-setup-114 package.json version=3.32.9 且 test/quick-retired.test.mjs R5 版本锚断言绿
变更：2026-10-14-release-3-32-9
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本地 3.32.8、npm 线上 latest=3.32.8；When `npm version 3.32.9 --no-git-tag-version` 连带
全文：.sillyspec/changes/archive/2026-10-14-release-3-32-9/requirements.md#FR-01
最近确认：a6c227079ac2cc676c58f48413f925764547187a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-14-release-3-32-9:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs「R5 版本锚 3.32.9」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-14-release-3-32-9
  status: active

## FR-setup-115 git push origin main 成功（pre-push 三门放行）
变更：2026-10-14-release-3-32-9
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 版本面三文件与 templates/agents-instruction.md 已显式 pathspec 提交；When `git push origin ma
全文：.sillyspec/changes/archive/2026-10-14-release-3-32-9/requirements.md#FR-02
最近确认：a6c227079ac2cc676c58f48413f925764547187a

## FR-setup-116 npm publish 钉扎通道：预核验 latest=3.32.8 → publish → 双核验 version=3.32.9 且 dist-tags.latest=3.32.9
变更：2026-10-14-release-3-32-9
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 预核验 latest=3.32.8 通过证通道存活；When npm publish（钉扎）；Then 发布回执含 sillyspec@3.32.9 与 sha
全文：.sillyspec/changes/archive/2026-10-14-release-3-32-9/requirements.md#FR-03
最近确认：a6c227079ac2cc676c58f48413f925764547187a

## FR-setup-117 config schema 注册 knowledge.vector_search 且 renderExample 含 knowledge 段（防漂耦合测试绿）
变更：2026-10-15-vector-switch-discoverability
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-switch-discoverability/requirements.md#FR-01
最近确认：992f1b2b689815094d437e49b50887fa69cfac19

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-switch-discoverability:flow:测试绑定FR-01
  tests: test/config-schema.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-switch-discoverability
  status: active

## FR-setup-118 vectorSwitchHint 三态：平台未连接空串/已连接未开提示/已开空串
变更：2026-10-15-vector-switch-discoverability
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-switch-discoverability/requirements.md#FR-02
最近确认：992f1b2b689815094d437e49b50887fa69cfac19

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-switch-discoverability:flow:测试绑定FR-02
  tests: test/vector-switch-hint.test.mjs「① vectorSwitchHint 三态：未连接空串/已连接未开提示/已开空串」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-switch-discoverability
  status: active

## FR-setup-119 search 输出 hint 键（未开+已连接时）；flow 注入零命中时追加提示行（已开或未连接零新增）
变更：2026-10-15-vector-switch-discoverability
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-switch-discoverability/requirements.md#FR-03
最近确认：992f1b2b689815094d437e49b50887fa69cfac19

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-switch-discoverability:flow:测试绑定FR-03
  tests: test/vector-switch-hint.test.mjs「② knowledge search：未开+已连接输出 hint 键；未连接无 hint 键」 | test/vector-switch-hint.test.mjs「③ flow 注入零命中：已连接未开追加提示行；已开零新增」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-switch-discoverability
  status: active

## FR-setup-120 新增测试全绿+既有 vector/schema 测试零回归
变更：2026-10-15-vector-switch-discoverability
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-switch-discoverability/requirements.md#FR-04
最近确认：992f1b2b689815094d437e49b50887fa69cfac19

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-switch-discoverability:flow:测试绑定FR-04
  tests: test/knowledge-inject.test.mjs | test/knowledge-vector-recall.test.mjs | test/thin-inject-telemetry.test.mjs | test/thin-query-slim.test.mjs | test/vector-switch-hint.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-switch-discoverability
  status: active

## FR-setup-121 缺省（无键）+平台已连接：首查探测一次并落缓存，缓存 1h 内后续检索零探测（跨进程持久）
变更：2026-10-15-vector-capability-autodetect
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-capability-autodetect/requirements.md#FR-01
最近确认：6748ef4f39fdcff94ef171db460944ded0ff3557

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-capability-autodetect:flow:测试绑定FR-01
  tests: test/knowledge-vector-recall.test.mjs「⑧ 缺省 auto（2026-10-15-vector-capability-autodetect）：键未写 → 首查探测落缓存，重试窗内零再探测」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-capability-autodetect
  status: active

## FR-setup-122 local.yaml off 强制关/on 强制开跳过探测；env 三态不变
变更：2026-10-15-vector-capability-autodetect
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-capability-autodetect/requirements.md#FR-02
最近确认：6748ef4f39fdcff94ef171db460944ded0ff3557

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-capability-autodetect:flow:测试绑定FR-02
  tests: test/knowledge-vector-recall.test.mjs「⑧」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-capability-autodetect
  status: active

## FR-setup-123 能力缓存按 URL 匹配（换平台失效）；写盘 fail-soft；过期缓存重新探测且部署后自动启用
变更：2026-10-15-vector-capability-autodetect
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-capability-autodetect/requirements.md#FR-03
最近确认：6748ef4f39fdcff94ef171db460944ded0ff3557

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-capability-autodetect:flow:测试绑定FR-03
  tests: test/knowledge-vector-recall.test.mjs「⑩ 过期能力缓存：probedAt 超过重试窗 → 重新探测（平台部署后自动启用）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-capability-autodetect
  status: active

## FR-setup-124 hint 语义随迁：auto+unavailable 信息性提示/强制关零提示/开零提示/未连接空/auto 未探测空
变更：2026-10-15-vector-capability-autodetect
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-capability-autodetect/requirements.md#FR-04
最近确认：6748ef4f39fdcff94ef171db460944ded0ff3557

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-capability-autodetect:flow:测试绑定FR-04
  tests: test/vector-switch-hint.test.mjs「① 五态」 | test/vector-switch-hint.test.mjs「② search：auto+unavailable 输出信息性 hint 键」 | test/vector-switch-hint.test.mjs「③ flow 注入零命中：auto+unavailable 追加信息性提示行；已开零新增」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-capability-autodetect
  status: active

## FR-setup-125 既有 vector 测试面随契约更新全绿，schema/example 同步
变更：2026-10-15-vector-capability-autodetect
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-capability-autodetect/requirements.md#FR-05
最近确认：6748ef4f39fdcff94ef171db460944ded0ff3557

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-capability-autodetect:flow:测试绑定FR-05
  tests: test/config-schema.test.mjs | test/knowledge-inject.test.mjs | test/knowledge-vector-recall.test.mjs | test/thin-inject-telemetry.test.mjs | test/thin-query-slim.test.mjs | test/vector-switch-hint.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-capability-autodetect
  status: active

## FR-setup-126 AGENTS 规则自验口径句（必须）
变更：2026-10-20-scoped-verify-policy
状态：active
摘要：主路径——agent 收口前自验
场景正文：
- 场景：主路径——agent 收口前自验 — Given agent 完成实现准备收口；When 读 AGENTS.md 规则 4；Then 按变更测试面+lint 自验；全量留给 pre-push，不再每变更手跑。
全文：.sillyspec/changes/archive/2026-10-20-scoped-verify-policy/requirements.md#FR-01
最近确认：fe6d83216f78ad37779a86a2cf576ed3cda5a672

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-scoped-verify-policy:flow:测试绑定FR-01
  tests: test/test-runner-failed-face.test.mjs「AGENTS 双文件口径句逐字一致」
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: aca234d00d5bb5a177ac1e4e3b494f6619f44836
  source_change: 2026-10-20-scoped-verify-policy
  status: active

## FR-setup-127 runner 失败面机制（必须）
变更：2026-10-20-scoped-verify-policy
状态：active
摘要：主路径——失败后复跑；边界——清单含已删测试
场景正文：
- 场景：主路径——失败后复跑 — Given 上一轮全量 4 文件失败，清单落盘；When node test/run-tests.mjs --failed；Then 只跑 4 个失败文件；全过后清单自清。
- 场景：边界——清单含已删测试 — Given 清单含 zzz.test.mjs（已不存在）；When --failed；Then warn 跳过该项，其余照常；全空交集时 No test files found exit 0。
全文：.sillyspec/changes/archive/2026-10-20-scoped-verify-policy/requirements.md#FR-02
最近确认：fe6d83216f78ad37779a86a2cf576ed3cda5a672

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-scoped-verify-policy:flow:测试绑定FR-02
  tests: test/test-runner-failed-face.test.mjs「纯函数三件+flag E2E（env 临时清单）」
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: aca234d00d5bb5a177ac1e4e3b494f6619f44836
  source_change: 2026-10-20-scoped-verify-policy
  status: active

## FR-setup-128 测试覆盖与新口径首验（必须）
变更：2026-10-20-scoped-verify-policy
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 改动落盘；When node --test test/test-runner-failed-face.test.mjs + lint；Then 全过零失败。
全文：.sillyspec/changes/archive/2026-10-20-scoped-verify-policy/requirements.md#FR-03
最近确认：fe6d83216f78ad37779a86a2cf576ed3cda5a672

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-20-scoped-verify-policy:flow:测试绑定FR-03
  tests: test/test-runner-failed-face.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-20-scoped-verify-policy
  status: active

## FR-setup-129 local.yaml 标 unavailable 后 flow done 收口 lint 子步 skipped 且理由可见
变更：2026-10-21-lint-to-prepush
状态：active
摘要：标 unavailable 后收口跳过
全文：.sillyspec/changes/archive/2026-10-21-lint-to-prepush/requirements.md#FR-01
最近确认：af6d334b7c0080ccbf67daa13dfa7da1781b11f9

## FR-setup-130 .husky/pre-push 零改动（仍跑 npm run lint + docs gate）
变更：2026-10-21-lint-to-prepush
状态：active
摘要：钩子零改动
全文：.sillyspec/changes/archive/2026-10-21-lint-to-prepush/requirements.md#FR-02
最近确认：af6d334b7c0080ccbf67daa13dfa7da1781b11f9

## FR-setup-131 AGENTS.md 与模板规则 4 保持逐字一致且措辞含 unavailable 跳过语义，test-runner-failed-face.test.mjs ③ 更新后绿
变更：2026-10-21-lint-to-prepush
状态：active
摘要：双文件一致与测试同步
全文：.sillyspec/changes/archive/2026-10-21-lint-to-prepush/requirements.md#FR-03
最近确认：af6d334b7c0080ccbf67daa13dfa7da1781b11f9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-lint-to-prepush:flow:测试绑定FR-03
  tests: test/test-runner-failed-face.test.mjs「③ AGENTS 双文件自验口径句逐字一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-lint-to-prepush
  status: active

## FR-setup-132 config-schema 注册 commands.scan:check（string）/module_paths（object，legacy 旧字段）/ui_prototype.form（string，段内其他子键经占位形态免未知警告）三键，readers 如实标注；renderExample 补对应 token 行（防漂耦合测试同步过）
变更：2026-10-23-schema-registration-debt
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-schema-registration-debt/requirements.md#FR-01
最近确认：18177dfc5da32ece4be3ae98cbd07311fe001c57

## FR-setup-133 config-schema.test 与 config-validate.test 全绿；平台仓 local.yaml validate 复跑零警告
变更：2026-10-23-schema-registration-debt
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-schema-registration-debt/requirements.md#FR-02
最近确认：18177dfc5da32ece4be3ae98cbd07311fe001c57

## FR-setup-134 readVerifyPyFlags(specBase) 逐键正则读取 py_runner_flags（引号剥离/注释剥离；缺省/坏值/不可读 fail-soft 空串=现状零回归）
变更：2026-10-23-py-runner-flags
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-py-runner-flags/requirements.md#FR-01
最近确认：0b1793eb262d5b61791dc974b238051fb3336c2b

## FR-setup-135 runModuleSubset 推断路径对每个 py 组命令追加该 flags；hits 路径行为零变化
变更：2026-10-23-py-runner-flags
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-py-runner-flags/requirements.md#FR-02
最近确认：0b1793eb262d5b61791dc974b238051fb3336c2b

## FR-setup-136 schema 注册 py_runner_flags（string）+ renderExample token 行（防漂耦合过）；平台仓 local.yaml 落地该键且 config validate exit 0
变更：2026-10-23-py-runner-flags
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-py-runner-flags/requirements.md#FR-03
最近确认：0b1793eb262d5b61791dc974b238051fb3336c2b

## FR-setup-137 测试：readVerifyPyFlags 三态 unit＋源码接线锚＋config-schema/config-validate 套件绿
变更：2026-10-23-py-runner-flags
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-py-runner-flags/requirements.md#FR-04
最近确认：0b1793eb262d5b61791dc974b238051fb3336c2b

## FR-setup-138 readRunnerFlags(specBase) 行式解析 runner_flags 嵌套映射（键=批类别，值=flags 串，引号/注释剥离/CRLF 容错/块结束于去缩进行）；py_runner_flags 单键兼容映射到 py；未知类别键保留（前向兼容不报错）；缺省/坏值/不可读 fail-soft 空映射（零回归）
变更：2026-10-23-runner-flags-generic
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-runner-flags-generic/requirements.md#FR-01
最近确认：f6259dac59ede489a1f3f04675bdd77478a2f236

## FR-setup-139 三个注入点：py 推断组 grp.command、js 批 jsPrefix、jsx 推断批 jsxPrefix（hits 来源不注入防双加）——flags 均置于文件参数之前（node/go 类参数解析在首个位置参数处截断）；chunkByCommandLength 计入 flags 长度
变更：2026-10-23-runner-flags-generic
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-runner-flags-generic/requirements.md#FR-02
最近确认：f6259dac59ede489a1f3f04675bdd77478a2f236

## FR-setup-140 readDepsRegressCap(specBase)（N 1-2000|off|缺省 null）+ 组面应用：own=changedFiles∩deps 优先整跑；off=只跑 own；N=own∪依赖面前 N；loud 披露被弃数与去向（归 pre-push/CI 门）；缺省零回归
变更：2026-10-23-runner-flags-generic
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-runner-flags-generic/requirements.md#FR-03
最近确认：f6259dac59ede489a1f3f04675bdd77478a2f236

## FR-setup-141 schema 注册 runner_flags(object)/deps_regress_cap(string)+example token；平台仓 local.yaml 落地 runner_flags{py}+deps_regress_cap: off、config validate exit 0
变更：2026-10-23-runner-flags-generic
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-runner-flags-generic/requirements.md#FR-04
最近确认：f6259dac59ede489a1f3f04675bdd77478a2f236

## FR-setup-142 测试：两键解析三态＋三注入点源码锚＋缺省零回归锚＋schema/config-validate 套件绿
变更：2026-10-23-runner-flags-generic
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-runner-flags-generic/requirements.md#FR-05
最近确认：f6259dac59ede489a1f3f04675bdd77478a2f236

## FR-setup-143 收口开放指标门（commands.metrics）
变更：2026-10-29-open-metrics-gate
状态：active
摘要：未配置跳过（fail-open）；配置且通过；配置且失败阻断；超时门红；纯 doc/配置变更不跑
场景正文：
- 场景：未配置跳过（fail-open） — Given local.yaml 无 metrics 键或值为 unavailable / When 收口实测触及代码文件 / Then metrics 检查返回 stat
- 场景：配置且通过 — Given metrics 为退出码 0 的命令 / When 收口实测 / Then 该命令在门禁隔离快照内执行（非主仓工作区），status=passed，结果以 ki
- 场景：配置且失败阻断 — Given metrics 为退出码非 0 的命令 / When 收口实测 / Then failed 含 'metrics'、action=fail，收口被拦；修复后重跑
- 场景：超时门红 — Given 命令运行超过 metrics_timeout_sec（或缺省 180s 帽）/ Then status=failed（reason 注明超时秒数）并阻断。
- 场景：纯 doc/配置变更不跑 — Given 变更文件均未触及代码（CODE_PATH_SEGMENT_RE / CODE_EXTENSION_RE 双通道不中）/ Then 整个实测走既有 skip 早退
全文：.sillyspec/changes/archive/2026-10-29-open-metrics-gate/requirements.md#FR-01
最近确认：e7c4ec047a8df79b8fc0002a9eed41fc32917f5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-29-open-metrics-gate:flow:测试绑定FR-01
  tests: test/quick-metrics-gate.test.mjs「增量门注入：命令子进程环境含 SILLYSPEC_CHANGE_FILES=变更清单（换行分隔 POSIX 路径）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-29-open-metrics-gate
  status: active

## FR-setup-144 评审面假测试判据（空实现判据 + 根因判据）
变更：2026-10-29-open-metrics-gate
状态：active
摘要：任务书渲染含判据；advisory 命中附判据
场景正文：
- 场景：任务书渲染含判据 — When renderReviewerTaskbook 渲染任意变更任务书 / Then 检查单含两条可判定判据文案（评审员可据其对「测试有效性」与「修复根因性」逐条作答
- 场景：advisory 命中附判据 — Given 变更交付 ≥3 个 src 类文件且 0 个测试文件改动 / When buildTestSurfaceAdvisory 计算 / Then 返回文案末尾附空实
全文：.sillyspec/changes/archive/2026-10-29-open-metrics-gate/requirements.md#FR-02
最近确认：e7c4ec047a8df79b8fc0002a9eed41fc32917f5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-29-open-metrics-gate:flow:测试绑定FR-02
  tests: test/quick-metrics-gate.test.mjs「advisory 命中附空实现判据句；负例返回 null 不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-29-open-metrics-gate
  status: active

## FR-setup-145 配置面注册与自动带出
变更：2026-10-29-open-metrics-gate
状态：active
摘要：schema 注册可见；example 自动带出；AGENTS 模板并列句
场景正文：
- 场景：schema 注册可见 — Then LOCAL_YAML_SCHEMA commands 段含两新键（path/type/readers/desc/example 齐全），config 校验链路通
- 场景：example 自动带出 — When renderExample() 生成示例 / Then 输出含 metrics 两键行（沿既有生成链，无特判分支）。
- 场景：AGENTS 模板并列句 — When 读 templates/agents-instruction.md 核心规则 4 / Then lint 语义句后并列 commands.metrics 同款语
全文：.sillyspec/changes/archive/2026-10-29-open-metrics-gate/requirements.md#FR-03
最近确认：e7c4ec047a8df79b8fc0002a9eed41fc32917f5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-29-open-metrics-gate:flow:测试绑定FR-03
  tests: test/quick-metrics-gate.test.mjs「引导面三处在场：example 注释 + AGENTS 模板规则 4 并列句 + skipped reason 引导句」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-29-open-metrics-gate
  status: active

## FR-setup-146 测试面与零依赖
变更：2026-10-29-open-metrics-gate
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-10-29-open-metrics-gate/requirements.md#FR-04
最近确认：e7c4ec047a8df79b8fc0002a9eed41fc32917f5c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-29-open-metrics-gate:flow:测试绑定FR-04
  tests: test/quick-metrics-gate.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-29-open-metrics-gate
  status: active

## FR-setup-147 metrics_routes 路由门（解析与执行）
变更：2026-10-29-metrics-routes
状态：active
摘要：命中执行；段全等前缀（不误蹭）；部分失败阻断；零命中跳过；未配置零回归
场景正文：
- 场景：命中执行 — Given metrics_routes 配置 frontend(paths:[frontend/])与 jvm(paths:[backend/])两 gate / Whe
- 场景：段全等前缀（不误蹭） — Given gate paths 含 frontend/ / When 变更文件为 frontend-v2/a.js / Then 该 gate 不命中（零交集 → 路由门
- 场景：部分失败阻断 — Given 两个 gate 均命中 / When 其一退出码非 0、另一退出码 0 / Then 路由门整体 failed（failed 计入 'metrics'），结果对
- 场景：零命中跳过 — Given metrics_routes 段在场 / When 变更文件面与所有 gate 的 paths 零交集 / Then 路由门 skipped 留痕（reason
- 场景：未配置零回归 — Given local.yaml 无 metrics_routes 段 / Then 路由门不参与（null/缺席），收口行为与 2026-10-29-open-metri
全文：.sillyspec/changes/archive/2026-10-29-metrics-routes/requirements.md#FR-01
最近确认：b2b4c12798b5119d9937ab055fc49c939f267f35

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-29-metrics-routes:flow:测试绑定FR-01
  tests: test/quick-metrics-gate.test.mjs「gate CNF 降档：单 CNF 不掩盖真 failed、全 CNF → 整体 skipped」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-29-metrics-routes
  status: active

## FR-setup-148 与单命令门共存与证据归并
变更：2026-10-29-metrics-routes
状态：active
摘要：共存执行；路由证据落盘
场景正文：
- 场景：共存执行 — Given 同时配置 commands.metrics 与 metrics_routes 且均命中/配置 / Then 两者先后执行、结果均在 gate.metrics 证
- 场景：路由证据落盘 — Given 路由门实跑（至少一 gate 执行）/ Then verify-runs 证据含 kind: 'routes'（或并入节）与逐 gate 的 name/stat
全文：.sillyspec/changes/archive/2026-10-29-metrics-routes/requirements.md#FR-02
最近确认：b2b4c12798b5119d9937ab055fc49c939f267f35

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-29-metrics-routes:flow:测试绑定FR-02
  tests: test/quick-metrics-gate.test.mjs「路由证据落盘：kind routes + gates 数组带 gate 名」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-29-metrics-routes
  status: active

## FR-setup-149 配置面注册与引导面同步
变更：2026-10-29-metrics-routes
状态：active
摘要：schema 注册可见；AGENTS 模板提及路由
场景正文：
- 场景：schema 注册可见 — Then LOCAL_YAML_SCHEMA 含 metrics_routes.<name>.* 三键（path/type/readers/desc/example 齐全
- 场景：AGENTS 模板提及路由 — Then templates/agents-instruction.md 规则 4 的 metrics 语义句含 metrics_routes 路由形态提及。
全文：.sillyspec/changes/archive/2026-10-29-metrics-routes/requirements.md#FR-03
最近确认：b2b4c12798b5119d9937ab055fc49c939f267f35

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-29-metrics-routes:flow:测试绑定FR-03
  tests: test/config-schema.test.mjs「metrics_routes.<name>.* 注册与 renderExample 路由示例带出」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-29-metrics-routes
  status: active

## FR-setup-150 测试面与零依赖
变更：2026-10-29-metrics-routes
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-10-29-metrics-routes/requirements.md#FR-04
最近确认：b2b4c12798b5119d9937ab055fc49c939f267f35

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-29-metrics-routes:flow:测试绑定FR-04
  tests: test/quick-metrics-gate.test.mjs「路径 POSIX 归一：Windows 反斜杠变更文件与配置路径均可命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-29-metrics-routes
  status: active

## FR-setup-151 缺省阻断面收窄到自身测试∪非枢纽依赖命中
变更：2026-11-21-verify-gate-scope-speed
状态：active
摘要：默认场景
依据决策：D-001@v1、D-006@v1、D-007@v1
场景正文：
- 场景：默认场景 — Given 未配置 gate_scope（或 gate_scope: lean）的仓执行收口实测；When 动态子集三源组装完成；Then 阻断面=changedFiles 中的测试文件∪仅命中非枢纽源（命中测试数≤DEPS_SYMBOL_NARROW_HUB_MIN）的依赖测试；命中任一枢纽源的测
全文：.sillyspec/changes/archive/2026-11-21-verify-gate-scope-speed/requirements.md#FR-01
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-verify-gate-scope-speed:flow:测试绑定FR-01
  tests: test/verify-gate-lean-scope.test.mjs「缺省阻断面=自身∪非枢纽命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-verify-gate-scope-speed
  status: active

## FR-setup-152 间接面收口不执行且披露归 pre-push
变更：2026-11-21-verify-gate-scope-speed
状态：active
摘要：默认场景
依据决策：D-001@v1、D-004@v1、D-007@v1
场景正文：
- 场景：默认场景 — Given 阻断面与间接面拆分完成；When 收口实测执行；Then 间接面（枢纽命中测试∪FR 关联回归层）不在收口执行；收口输出披露行列出间接面构成与「归 pre-push」去向；间接面清单落 ledger
全文：.sillyspec/changes/archive/2026-11-21-verify-gate-scope-speed/requirements.md#FR-02
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-verify-gate-scope-speed:flow:测试绑定FR-02
  tests: test/verify-gate-lean-scope.test.mjs「间接面不执行且披露归 pre-push」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-verify-gate-scope-speed
  status: active

## FR-setup-153 阻断面构成披露可审计
变更：2026-11-21-verify-gate-scope-speed
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given 收口实测执行完成（无论通过/失败/降级）；When 输出结果；Then 披露行含各源文件数（自身/依赖直接/间接）与总时长；ledger 落盘面构成与间接面清单，事后可查证
全文：.sillyspec/changes/archive/2026-11-21-verify-gate-scope-speed/requirements.md#FR-03
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-verify-gate-scope-speed:flow:测试绑定FR-03
  tests: test/verify-gate-lean-scope.test.mjs「披露行构成与 ledger 留痕可查证」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-verify-gate-scope-speed
  status: active

## FR-setup-154 时长护栏超预算转留痕不阻断
变更：2026-11-21-verify-gate-scope-speed
状态：active
摘要：默认场景
依据决策：D-002@v1、D-003@v1
场景正文：
- 场景：默认场景 — Given timeout_policy: degrade（缺省）；When 阻断面执行超 TEST_TIMEOUT_MS 预算且 isTimeoutOnlyTestFailure 判定命中；Then 结果改判 degraded-timeout 不阻断收口，loud 披露「阻断面超预算未跑完，转 pre-push/CI 门」+ledger 留痕；timeout
全文：.sillyspec/changes/archive/2026-11-21-verify-gate-scope-speed/requirements.md#FR-04
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-verify-gate-scope-speed:flow:测试绑定FR-04
  tests: test/verify-gate-lean-scope.test.mjs「护栏 degrade 转留痕不阻断与 block 旧行为」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-verify-gate-scope-speed
  status: active

## FR-setup-155 gate_scope: legacy 逃生阀恢复旧行为
变更：2026-11-21-verify-gate-scope-speed
状态：active
摘要：默认场景
依据决策：D-006@v1
场景正文：
- 场景：默认场景 — Given 配置 verify: gate_scope: legacy + timeout_policy: block；When 收口实测执行；Then 阻断面=三源全阻断面（本变更测试∪FR 关联回归∪import 依赖）且超时=失败阻断，逐字对齐 2026-11-21 前现状行为
全文：.sillyspec/changes/archive/2026-11-21-verify-gate-scope-speed/requirements.md#FR-05
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-verify-gate-scope-speed:flow:测试绑定FR-05
  tests: test/verify-gate-lean-scope.test.mjs「legacy+block 组合逐字对齐旧行为」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-verify-gate-scope-speed
  status: active

## FR-setup-156 归因出参 opt-in 零回归
变更：2026-11-21-verify-gate-scope-speed
状态：active
摘要：默认场景
依据决策：D-005@v1、D-007@v1
场景正文：
- 场景：默认场景 — Given discoverModuleDependentTests 不带 withAttribution 调用（三个既有消费点：收口主路径 src/verify-post；When 执行；Then 返回 string[]（逐字现状）；带 withAttribution: true 时返回 { files, attribution, hitCountBySr
全文：.sillyspec/changes/archive/2026-11-21-verify-gate-scope-speed/requirements.md#FR-06
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-21-verify-gate-scope-speed:flow:测试绑定FR-06
  tests: test/verify-gate-lean-scope.test.mjs「归因出参 opt-in 零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-21-verify-gate-scope-speed
  status: active

## FR-setup-157 git worktree add 失败时 wm.create 不再静默降级：默认 throw，错误信息含原始 git stderr 与处置建议（worktree doctor / 清残留分支 / --allow-in-place 指引）
变更：2026-11-23-worktree-fallback-consent
状态：active
摘要：主路径；提示语不再猜测归因
全文：.sillyspec/changes/archive/2026-11-23-worktree-fallback-consent/requirements.md#FR-01
最近确认：a259eacec98420dede9f8509e59e167c6fa8bfd2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-worktree-fallback-consent:flow:测试绑定FR-01
  tests: test/worktree-fallback-consent.test.mjs「fail-closed：add 失败默认抛错不降级（含 stderr 与处置指引）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-worktree-fallback-consent
  status: active

## FR-setup-158 显式同意（run execute --allow-in-place 或 local.yaml worktree.fallback: allow）时可降级：meta 记 explicit 标记与 fallbackReason 原始错误，且主仓 checkout 专用分支（baseHash 等于当前 HEAD 时），不再停在用户当前分支
变更：2026-11-23-worktree-fallback-consent
状态：active
摘要：主路径；checkout 失败 fail-closed；baseHash ≠ HEAD 跳过 checkout
全文：.sillyspec/changes/archive/2026-11-23-worktree-fallback-consent/requirements.md#FR-02
最近确认：a259eacec98420dede9f8509e59e167c6fa8bfd2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-worktree-fallback-consent:flow:测试绑定FR-02
  tests: test/worktree-policy.test.mjs「worktree.fallback 键：allow / 缺省 block / 非法值 block」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-worktree-fallback-consent
  status: active

## FR-setup-159 worktree-guard 的 isInsideRegisteredWorktree 对无 explicit 标记的遗留 in-place meta 不再授权：主仓源码写入与 Bash 命令回到阶段门禁
变更：2026-11-23-worktree-fallback-consent
状态：active
摘要：遗留 meta 排雷；显式 meta 不受影响
全文：.sillyspec/changes/archive/2026-11-23-worktree-fallback-consent/requirements.md#FR-03
最近确认：a259eacec98420dede9f8509e59e167c6fa8bfd2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-worktree-fallback-consent:flow:测试绑定FR-03
  tests: test/worktree-guard-execute-guard.test.mjs「遗留 in-place meta（无 explicit）不授权：写入拦截 / Bash 走阶段门禁；explicit:true 维持放行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-worktree-fallback-consent
  status: active

## FR-setup-160 config-schema 文档化 worktree.fallback（block|allow，缺省 block）
变更：2026-11-23-worktree-fallback-consent
状态：active
摘要：文档化
全文：.sillyspec/changes/archive/2026-11-23-worktree-fallback-consent/requirements.md#FR-04
最近确认：a259eacec98420dede9f8509e59e167c6fa8bfd2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-worktree-fallback-consent:flow:测试绑定FR-04
  tests: test/config-schema.test.mjs「worktree.fallback 键条目存在且文档化（live/readers/缺省语义）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-worktree-fallback-consent
  status: active

## FR-setup-161 src/init.js 的 buildSillyspecIgnoreRules 对 platform/never/repo 三值返回的规则集均含 *.local.yaml.bak
变更：2026-11-29-init-ignore-cred-bak
状态：active
摘要：三值均含
全文：.sillyspec/changes/archive/2026-11-29-init-ignore-cred-bak/requirements.md#FR-01
最近确认：bb54fca8b86f3c92ff11364d03096daac898c2e6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-init-ignore-cred-bak:flow:测试绑定FR-01
  tests: test/init-doctor-doc-tracking.test.mjs「FR-01 ignoreRules 三值均含 *.local.yaml.bak」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-init-ignore-cred-bak
  status: active

## FR-setup-162 sillyspec init 为用户项目生成的 .gitignore 含 *.local.yaml.bak 行
变更：2026-11-29-init-ignore-cred-bak
状态：active
摘要：新项目首次写入；既有 .gitignore 幂等追加
全文：.sillyspec/changes/archive/2026-11-29-init-ignore-cred-bak/requirements.md#FR-02
最近确认：bb54fca8b86f3c92ff11364d03096daac898c2e6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-init-ignore-cred-bak:flow:测试绑定FR-02
  tests: test/init-doctor-doc-tracking.test.mjs「FR-01 ignoreRules 三值均含 *.local.yaml.bak」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-init-ignore-cred-bak
  status: active

## FR-setup-163 test/init-doctor-doc-tracking.test.mjs 新增断言覆盖该规则，跑绿且既有 FR-03 断言不回归
变更：2026-11-29-init-ignore-cred-bak
状态：active
摘要：测试跑绿
全文：.sillyspec/changes/archive/2026-11-29-init-ignore-cred-bak/requirements.md#FR-03
最近确认：bb54fca8b86f3c92ff11364d03096daac898c2e6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-init-ignore-cred-bak:flow:测试绑定FR-03
  tests: test/init-doctor-doc-tracking.test.mjs「FR-03① ignoreRules：platform/never 追加 changes 行、repo 不追加、既有规则恒在」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-init-ignore-cred-bak
  status: active

## FR-setup-164 templates/agents-instruction.md 选道表完整流程行与 AGENTS.md 同口径：四阶段 run brainstorm → plan → execute → archive 且含「verify 已退役」，全文不含「execute → verify → archive」
变更：2026-11-29-verify-retire-template-cards
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-template-cards/requirements.md#FR-01
最近确认：4230ec778f67095665aa48b4e98b1e60dfc910e9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-template-cards:flow:测试绑定FR-01
  tests: test/verify-retire-template-cards.test.mjs「模板选道表完整流程行与 AGENTS.md 逐字同款且全文无 execute → verify → archive」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-template-cards
  status: active

## FR-setup-165 SKILL.md 的 description 与「完整工作流」段三行流程链均为 brainstorm → plan → execute → archive 四阶段，不含 verify 节点
变更：2026-11-29-verify-retire-template-cards
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-template-cards/requirements.md#FR-02
最近确认：4230ec778f67095665aa48b4e98b1e60dfc910e9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-template-cards:flow:测试绑定FR-02
  tests: test/verify-retire-template-cards.test.mjs「SKILL.md description 与完整工作流三行流程链均为四阶段」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-template-cards
  status: active

## FR-setup-166 assets/command-cards/flow.md「何时用」段的完整流程指路改四阶段，不含「五阶段」
变更：2026-11-29-verify-retire-template-cards
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-template-cards/requirements.md#FR-03
最近确认：4230ec778f67095665aa48b4e98b1e60dfc910e9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-template-cards:flow:测试绑定FR-03
  tests: test/verify-retire-template-cards.test.mjs「flow 命令卡完整流程指路为四阶段、不含五阶段」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-template-cards
  status: active

## FR-setup-167 assets/command-cards/run-verify.md 删除；src/command-cards.js COMMAND_CARD_NAMES 移除 run-verify；test/command-cards.test.mjs 与 test/push-skill.test.mjs 通过
变更：2026-11-29-verify-retire-template-cards
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-template-cards/requirements.md#FR-04
最近确认：4230ec778f67095665aa48b4e98b1e60dfc910e9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-template-cards:flow:测试绑定FR-04
  tests: test/command-cards.test.mjs「资产在列遍历」 | test/push-skill.test.mjs「COMMAND_CARD_NAMES 注册含 push」 | test/verify-retire-template-cards.test.mjs「run-verify 命令卡已删且 COMMAND_CARD_NAMES 不含 run-verify」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-template-cards
  status: active

## FR-setup-168 test/final-four-fixes.test.mjs ③ 证据门 e2e 随 verify 契约注销适配——回执决定性语义改由 checkIntegrationEvidence × resolveChangeRisk 函数级守护，测试全绿
变更：2026-11-29-verify-retire-template-cards
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-29-verify-retire-template-cards/requirements.md#FR-05
最近确认：4230ec778f67095665aa48b4e98b1e60dfc910e9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-retire-template-cards:flow:测试绑定FR-05
  tests: test/final-four-fixes.test.mjs「e2e：回执让 deployment-critical 证据门通过」 | test/final-four-fixes.test.mjs「对照：缺回执同样措辞被拦（回执是决定性信号）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-retire-template-cards
  status: active

## FR-setup-169 配置解析失败时拒绝写入，打印人工合并指引并以失败退出码收场，不得覆盖既有文件
变更：2026-11-30-setup-mcp-config-guard
状态：active
摘要：JSONC 配置
场景正文：
- 场景：JSONC 配置 — Given `.claude/mcp.json` 含行注释或尾逗号；When 运行 setup 安装任一 MCP；Then 该文件字节不变，输出含修复/合并指引，进程 exit code 非 0
全文：.sillyspec/changes/archive/2026-11-30-setup-mcp-config-guard/requirements.md#FR-01
最近确认：48d32de94bc0cc2b1ffa27d9af8094c69196040e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-setup-mcp-config-guard:flow:测试绑定FR-01
  tests: test/setup-mcp-config-guard.test.mjs「非法 JSON 返回 invalid 且不产生写入」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-setup-mcp-config-guard
  status: active

## FR-setup-170 BOM 容错解析；缺省/空文件路径行为不变；写入前生成 .bak 备份
变更：2026-11-30-setup-mcp-config-guard
状态：active
摘要：BOM 与备份
场景正文：
- 场景：BOM 与备份 — Given `mcp.json` 为带 BOM 的合法 JSON，或目标已存在且合法；When 读取 / 写入；Then BOM 配置解析成功；写入前生成 `.bak`，写入后 JSON 仍含既有条目
全文：.sillyspec/changes/archive/2026-11-30-setup-mcp-config-guard/requirements.md#FR-02
最近确认：48d32de94bc0cc2b1ffa27d9af8094c69196040e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-setup-mcp-config-guard:flow:测试绑定FR-02
  tests: test/setup-mcp-config-guard.test.mjs「BOM 合法解析」 | test/setup-mcp-config-guard.test.mjs「写入前生成 .bak 备份」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-setup-mcp-config-guard
  status: active

## FR-setup-171 新增回归测试覆盖 missing/ok/BOM/invalid 四态并跑绿
变更：2026-11-30-setup-mcp-config-guard
状态：active
摘要：四态回归
场景正文：
- 场景：四态回归 — Given 新测试文件 setup-mcp-config-guard.test.mjs；When 运行该测试；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-setup-mcp-config-guard/requirements.md#FR-03
最近确认：48d32de94bc0cc2b1ffa27d9af8094c69196040e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-setup-mcp-config-guard:flow:测试绑定FR-03
  tests: test/setup-mcp-config-guard.test.mjs「四态回归全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-setup-mcp-config-guard
  status: active

## FR-setup-172 联验报告缺失的阻断消息含建议落盘路径（变更目录下 joint-acceptance-report.md）与文件名不限说明，既有 frontmatter 校验不变
变更：2026-12-23-execute-closeout-friction-fixes
状态：active
摘要：零子包父包缺报告
全文：.sillyspec/changes/archive/2026-12-23-execute-closeout-friction-fixes/requirements.md#FR-01
最近确认：76c7ba74d3fbeeb58048ae38c5e682f4e88c4d63

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-23-execute-closeout-friction-fixes:flow:测试绑定FR-01
  tests: test/master-evidence.test.mjs「联合验收：零子包父包缺报告 → 消息含建议落盘路径与文件名不限」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-23-execute-closeout-friction-fixes
  status: active

## FR-setup-173 local.yaml 新增 worktree.scale.maxLines（默认 5000，0 为关闭硬拦）与 warnLines（默认 2000）；assess 按配置判定，BLOCKED 文案提示该配置键与 --check-only 预检；缺省行为与现状一致
变更：2026-12-23-execute-closeout-friction-fixes
状态：active
摘要：合法大改被 5000 行硬拦；关闭硬拦
全文：.sillyspec/changes/archive/2026-12-23-execute-closeout-friction-fixes/requirements.md#FR-02
最近确认：76c7ba74d3fbeeb58048ae38c5e682f4e88c4d63

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-23-execute-closeout-friction-fixes:flow:测试绑定FR-02
  tests: test/worktree-apply-diff-size.test.mjs「assessApplyRisk：maxLines 调高放行 / 置 0 关闭硬拦」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-23-execute-closeout-friction-fixes
  status: active

## FR-setup-174 extractProviderArtifact 优先按该 task 卡 allowed_paths 扫描（相对 worktree 根解析），卡无 allowed_paths 回落整 worktree；buildConsumerInjection 单 provider 超过 50 条时截断并标注完整清单位置
变更：2026-12-23-execute-closeout-friction-fixes
状态：active
摘要：provider 卡限定扫描面；注入截断
全文：.sillyspec/changes/archive/2026-12-23-execute-closeout-friction-fixes/requirements.md#FR-03
最近确认：76c7ba74d3fbeeb58048ae38c5e682f4e88c4d63

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-23-execute-closeout-friction-fixes:flow:测试绑定FR-03
  tests: test/contract-matrix-pipeline.test.mjs「buildConsumerInjection：单 provider 60 条截断为 50 条 + 完整清单路径」 | test/contract-matrix-pipeline.test.mjs「provider 卡 allowed_paths 限定扫描面 / 无 allowed_paths 回落整 worktree」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-23-execute-closeout-friction-fixes
  status: active

## FR-setup-175 工具仓 node --test 相关测试文件通过（worktree-apply-diff-size、contract-matrix-pipeline、master-joint 相关）与 lint
变更：2026-12-23-execute-closeout-friction-fixes
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-23-execute-closeout-friction-fixes/requirements.md#FR-04
最近确认：76c7ba74d3fbeeb58048ae38c5e682f4e88c4d63

## FR-setup-176 受管资产清单单源
变更：2026-12-24-instruction-capability-sync
状态：active
摘要：默认场景
依据决策：D-008@v1、D-011@v1
场景正文：
- 场景：默认场景 — Given 包内 `templates/agents-instruction.md`、`.claude/skills/sillyspec-*/`、`assets/comma；When 调用 `listInstructionAssets()`；Then 返回 instruction / pointer / skill / card 四类条目，skill 项数 MUST 等于 `sillyspec-*` 目录数、
全文：.sillyspec/changes/archive/2026-12-24-instruction-capability-sync/requirements.md#FR-01
最近确认：b7f1336e

## FR-setup-177 CLAUDE.md 旧完整态迁移
变更：2026-12-24-instruction-capability-sync
状态：active
摘要：默认场景
依据决策：D-003@v2
场景正文：
- 场景：默认场景 — Given 消费仓 CLAUDE.md 有 `<!-- SillySpec v<X>` 标记且无独占行 `@AGENTS.md`（多行模式 `^\s*@AGENTS\.md；When 运行 `init --refresh-instructions`；Then MUST 在同目录生成备份 `CLAUDE.md.bak-v<X>-<stamp>-<pid>`；新文件 MUST 为「指针头注释 + `@AGENTS.md`
全文：.sillyspec/changes/archive/2026-12-24-instruction-capability-sync/requirements.md#FR-02
最近确认：b7f1336e

## FR-setup-178 全入口刷新三态、退役检测与幂等
变更：2026-12-24-instruction-capability-sync
状态：active
摘要：默认场景
依据决策：D-001@v2、D-002@v1、D-006@v1、D-011@v1
场景正文：
- 场景：默认场景 — Given 消费仓存在 AGENTS.md（异版本完整态）、CLAUDE.md、在场落点目录下的 `sillyspec-*` skills 与命令卡（含无锚行旧复制、手改、；When 运行 `init --refresh-instructions [--prune-retired] [--no-skills] [--tool <t>] [--；Then AGENTS.md 走既有节级合并；每个 `sillyspec-*` SKILL.md 尾部 MUST 带 `<!-- sillyspec-skill: v<当
全文：.sillyspec/changes/archive/2026-12-24-instruction-capability-sync/requirements.md#FR-03
最近确认：b7f1336e

## FR-setup-179 新鲜度按清单判定 + 全局入口提示
变更：2026-12-24-instruction-capability-sync
状态：active
摘要：默认场景
依据决策：D-004@v1、D-012@v1
场景正文：
- 场景：默认场景 — Given 任一非 init 的 sillyspec 命令在指引过期的仓执行；When CLI main 完成 cwd / worktree 锚定、命令分发之前；Then `checkInstructionFreshness({ deep })` 按清单逐入口返回 state（AGENTS.md 版本头 / CLAUDE.md 指
全文：.sillyspec/changes/archive/2026-12-24-instruction-capability-sync/requirements.md#FR-04
最近确认：b7f1336e

## FR-setup-180 flow start micro 授权信号防呆
变更：2026-12-24-instruction-capability-sync
状态：active
摘要：默认场景
依据决策：D-004@v1
场景正文：
- 场景：默认场景 — Given `flow start` 未带 `--micro` 且 `--input` 文本命中「极简变更 / 走 micro / 不用写三件文档」；When 命令执行；Then stderr MUST 输出一行提示「检测到 micro 授权信号但未带 --micro，若用户已显式授权可改用 `flow start --micro`，禁止
全文：.sillyspec/changes/archive/2026-12-24-instruction-capability-sync/requirements.md#FR-05
最近确认：b7f1336e

## FR-setup-181 指引内容面 micro 选道与升档弱化口径
变更：2026-12-24-instruction-capability-sync
状态：active
摘要：默认场景
依据决策：D-005@v1
场景正文：
- 场景：默认场景 — Given 本仓 skills 源与模板 / 命令卡（有意收窄：23 个 skill 中仅 flow / init 两个承载选道与刷新面）；When 读取 `sillyspec-flow/SKILL.md`、`sillyspec-init/SKILL.md`、`templates/agents-instruc；Then flow skill description MUST 含 micro 触发词且正文 MUST 含「micro 极简变更选道」段（仅用户显式授权、两次调用、禁止
全文：.sillyspec/changes/archive/2026-12-24-instruction-capability-sync/requirements.md#FR-06
最近确认：b7f1336e

## FR-setup-182 真实旧版副本回归
变更：2026-12-24-instruction-capability-sync
状态：active
摘要：默认场景
依据决策：D-006@v1
场景正文：
- 场景：默认场景 — Given `test/fixtures/instruction-legacy-consumer/` 收录消费仓真实旧版副本（AGENTS.md v3.33.1 含仓特定节；When 测试在临时目录拷贝 fixture 并执行 `refreshInstructionAssets`；Then MUST 断言 FR-02 / FR-03 全部成功标准在真实副本上成立（含二次 prune 收敛、source==target no-op、只改 refere
全文：.sillyspec/changes/archive/2026-12-24-instruction-capability-sync/requirements.md#FR-07
最近确认：b7f1336e

## FR-setup-183 消费仓实际刷新
变更：2026-12-24-instruction-capability-sync
状态：active
摘要：默认场景
依据决策：D-007@v1
场景正文：
- 场景：默认场景 — Given 工具侧修复完成且本仓测试全绿；When 在消费仓根用本仓 CLI 运行 `init --refresh-instructions`（不带 `--prune-retired`）；Then MUST 回传该仓指引文件的 `git status` 变更清单与备份路径；MUST NOT 执行 git add / commit；同时核实 daemon 缓
全文：.sillyspec/changes/archive/2026-12-24-instruction-capability-sync/requirements.md#FR-08
最近确认：b7f1336e

## FR-setup-184 flow start --micro 输出不再包含普通轻量道仪式指令（spec 断点/design 五节作答/三断点纪律/task tick/独立评审定档），只含 micro 专属指引
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-01
最近确认：5b82028fa15007d203530c28c52d490c46571c39

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-agent-experience:flow:测试绑定FR-01
  tests: test/flow-micro-protocol.test.mjs「flow start --micro 输出零普通仪式指令且含 done 用法」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-agent-experience
  status: active

## FR-setup-185 flow done --help 与 flow --help 用法表列全 --verify/--check/--scope，且 flow done 实际消费 --check（与 --verify 对称进统一验证计划）
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-02
最近确认：5b82028fa15007d203530c28c52d490c46571c39

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-agent-experience:flow:测试绑定FR-02
  tests: test/flow-help-flag.test.mjs「用法内容双向相等（消费面含 getAllFlags）」 | test/flow-micro-protocol.test.mjs「flow done --check 进统一验证计划」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-agent-experience
  status: active

## FR-setup-186 验证不充分与显式验证项不可解析的阻断提示带完整可执行命令（含变更名），复制即用无需读源码
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-03
最近确认：5b82028fa15007d203530c28c52d490c46571c39

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-agent-experience:flow:测试绑定FR-03
  tests: test/flow-micro-protocol.test.mjs「验证不充分与 named 不可解析提示带完整 flow done 命令」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-agent-experience
  status: active

## FR-setup-187 flow start 恢复简报对 --verify/--check 明确处置（写入 micro_anchor.checks 并回显），不静默丢弃
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-04
最近确认：5b82028fa15007d203530c28c52d490c46571c39

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-agent-experience:flow:测试绑定FR-04
  tests: test/flow-micro-protocol.test.mjs「恢复简报带 --verify/--check 落 micro_anchor.checks 并回显」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-agent-experience
  status: active

## FR-setup-188 flow done 支持 --scope 补充交付范围：写入 micro_anchor.scope 留痕（supplement 审计）并重锚 spec_baseline，不清空 spec_approved；越界升档与保护面语义零变化
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-05
最近确认：5b82028fa15007d203530c28c52d490c46571c39

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-agent-experience:flow:测试绑定FR-05
  tests: test/flow-micro-protocol.test.mjs「flow done --scope 补充重锚且 spec_approved 保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-agent-experience
  status: active

## FR-setup-189 dirty 阻断提示在存在归属可信候选文件面时以 --scope 命令为第一出路，--accept-dirty-gap 降为确认无关才用
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-06
最近确认：5b82028fa15007d203530c28c52d490c46571c39

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-agent-experience:flow:测试绑定FR-06
  tests: test/flow-micro-protocol.test.mjs「dirty 阻断有归属可信候选时 --scope 命令为第一出路」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-agent-experience
  status: active

## FR-setup-190 已授权（user-instruction 或 autopilot）的 micro 收口不再渲染归档结束问询指令
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-07
最近确认：5b82028fa15007d203530c28c52d490c46571c39

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-agent-experience:flow:测试绑定FR-07
  tests: test/flow-done-terminal.test.mjs「已授权 micro 归档断点行免问询渲染」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-agent-experience
  status: active

## FR-setup-191 验证计划不可执行与 dirty 缺口在首轮预检同轮并报，不分多轮暴露
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-08
最近确认：5b82028fa15007d203530c28c52d490c46571c39

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-agent-experience:flow:测试绑定FR-08
  tests: test/flow-micro-protocol.test.mjs「验证计划空与 dirty 缺口首轮同轮并报」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-agent-experience
  status: active

## FR-setup-192 skills/命令卡 micro 段必须与 CLI 新输出一致，平台执行档案 micro 段建议稿必须落变更目录
变更：2026-12-24-micro-agent-experience
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-agent-experience/requirements.md#FR-09
最近确认：5b82028fa15007d203530c28c52d490c46571c39

## FR-setup-193 injectCommandCards 在同内容不同版本时重写锚行版本（updated），同版本仍 no-op（mtime 不变）
变更：2026-12-25-card-anchor-version-refresh
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-card-anchor-version-refresh/requirements.md#FR-01
最近确认：07c4e7177ea02062b82a0a6d0bc7dcee2e71819a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-card-anchor-version-refresh:flow:测试绑定FR-01
  tests: test/command-cards.test.mjs「同参重跑 no-op（skipped=」 | test/command-cards.test.mjs「纯版本变内容同 → 锚版本回写（updated）正文不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-card-anchor-version-refresh
  status: active

## FR-setup-194 command-cards 测试更新并新增纯版本变断言；相关指引测试通过
变更：2026-12-25-card-anchor-version-refresh
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-card-anchor-version-refresh/requirements.md#FR-02
最近确认：07c4e7177ea02062b82a0a6d0bc7dcee2e71819a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-card-anchor-version-refresh:flow:测试绑定FR-02
  tests: test/command-cards.test.mjs「纯版本变内容同 → 锚版本回写（updated）正文不变」 | test/instruction-freshness.test.mjs「T04：skills 入口三态」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-card-anchor-version-refresh
  status: active

## FR-setup-195 文档（file-lifecycle 等）与注释同步说明新语义
变更：2026-12-25-card-anchor-version-refresh
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-card-anchor-version-refresh/requirements.md#FR-03
最近确认：07c4e7177ea02062b82a0a6d0bc7dcee2e71819a

## FR-setup-49ix540u 未配置 knowledge.mint_scheme 时发号缺省走 hash（mintHashId 确定性哈希尾），显式配置 numeric 的仓行为不变
变更：2026-12-29-default-mint-scheme-hash
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-29-default-mint-scheme-hash/requirements.md#FR-01
最近确认：291aee487c9933fa3b33330548a9f6b146bc4fe9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-29-default-mint-scheme-hash:flow:测试绑定FR-01
  tests: test/knowledge-mint-scheme.test.mjs「显式 numeric：发号形态与现状一致（数字尾 padStart(3)）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-29-default-mint-scheme-hash
  status: active

## FR-setup-1347fbmm config-schema 缺省说明、config-validate 提示与相关文档同步更新
变更：2026-12-29-default-mint-scheme-hash
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-29-default-mint-scheme-hash/requirements.md#FR-02
最近确认：291aee487c9933fa3b33330548a9f6b146bc4fe9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-29-default-mint-scheme-hash:flow:测试绑定FR-02
  tests: test/knowledge-mint-scheme.test.mjs「config-validate：knowledge.mint_scheme 登记为 enum；hash 值零 warn；越界值 error」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-29-default-mint-scheme-hash
  status: active

## FR-setup-3702r4di 相关测试全绿（含缺省 hash 与显式 numeric 回归）
变更：2026-12-29-default-mint-scheme-hash
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-29-default-mint-scheme-hash/requirements.md#FR-03
最近确认：291aee487c9933fa3b33330548a9f6b146bc4fe9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-29-default-mint-scheme-hash:flow:测试绑定FR-03
  tests: test/knowledge-mint-scheme.test.mjs「hash 模式：distill / indexRequirements 发确定性哈希尾，两次运行同号」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-29-default-mint-scheme-hash
  status: active

## FR-setup-3aq8o78v templates/agents-instruction.md 重写完成：移除旧逻辑、兼容描述与冗余解释，保留最新行为与关键约定，表述简洁
变更：2026-12-30-rewrite-agents-instruction-template
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-30-rewrite-agents-instruction-template/requirements.md#FR-01
最近确认：2b2d66782ab1cb5df60a1d5330eb29b30684dd55

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-30-rewrite-agents-instruction-template:flow:测试绑定FR-01
  tests: test/instruction-content.test.mjs「变更命名统一：载体说明 AI 生成 YYYY-MM-DD-英文语义短语且不再推荐 --auto-name」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-30-rewrite-agents-instruction-template
  status: active

## FR-setup-4gzt99kg 本仓 AGENTS.md 与模板保持同源
变更：2026-12-30-rewrite-agents-instruction-template
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-30-rewrite-agents-instruction-template/requirements.md#FR-02
最近确认：2b2d66782ab1cb5df60a1d5330eb29b30684dd55

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-30-rewrite-agents-instruction-template:flow:测试绑定FR-02
  tests: test/test-runner-failed-face.test.mjs「③ AGENTS 双文件自验口径句逐字一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-30-rewrite-agents-instruction-template
  status: active

## FR-setup-26b5httb 受模板文案断言影响的测试同步更新并全部通过
变更：2026-12-30-rewrite-agents-instruction-template
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-30-rewrite-agents-instruction-template/requirements.md#FR-03
最近确认：2b2d66782ab1cb5df60a1d5330eb29b30684dd55

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-30-rewrite-agents-instruction-template:flow:测试绑定FR-03
  tests: test/verify-retire-template-cards.test.mjs「FR-01：模板选道表完整流程行与 AGENTS.md 逐字同款，四阶段且不再出现 verify」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-30-rewrite-agents-instruction-template
  status: active
