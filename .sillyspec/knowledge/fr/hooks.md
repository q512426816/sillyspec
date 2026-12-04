---
author: sillyspec-fr-index
created_at: 2026-09-29T07:47:04.323Z
---

# FR 索引 — hooks

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/hooks.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-hooks-001 删除 .claude/skills/sillyspec-quick、sillyspec-export
变更：2026-09-29-skill-prompt-retire
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 删除 .claude/skills/sillyspec-quick、sillyspec-export、sillyspec-resume 三个目录；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-skill-prompt-retire/requirements.md#FR-01
最近确认：9a44c32586586969def3262a1e5de06919bb08b5

## FR-hooks-002 其余 skill 零改动
变更：2026-09-29-skill-prompt-retire
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 其余 skill 零改动；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-skill-prompt-retire/requirements.md#FR-02
最近确认：9a44c32586586969def3262a1e5de06919bb08b5

## FR-hooks-003 worktree-guard STAGE_HINTS['(none)'] 菜单：quick 行改为
变更：2026-09-29-skill-prompt-retire
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When worktree-guard STAGE_HINTS['(none)'] 菜单：quick 行改为 flow start 轻量道（bug 修复/小改动的默认快道；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-skill-prompt-retire/requirements.md#FR-03
最近确认：9a44c32586586969def3262a1e5de06919bb08b5

## FR-hooks-004 docs/prompt/README.md 总览表 quick 行补「（通道已退役——仅存量收尾）」
变更：2026-09-29-skill-prompt-retire
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When docs/prompt/README.md 总览表 quick 行补「（通道已退役——仅存量收尾）」标注；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-skill-prompt-retire/requirements.md#FR-04
最近确认：9a44c32586586969def3262a1e5de06919bb08b5

## FR-hooks-005 既有测试全绿（worktree-guard 相关用例如断言旧文案则按新口径适配）
变更：2026-09-29-skill-prompt-retire
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 既有测试全绿（worktree-guard 相关用例如断言旧文案；Then 按新口径适配）
全文：.sillyspec/changes/archive/2026-09-29-skill-prompt-retire/requirements.md#FR-05
最近确认：9a44c32586586969def3262a1e5de06919bb08b5

## FR-hooks-006 recordRead 与 checkBeforeWrite 在 SILLYSPEC_DISABLE_HOOKS=1 时直接放行/不记录
变更：2026-11-28-file-guard-kill-switch
状态：active
摘要：逃生阀关闭记录；逃生阀关闭拦截；非 1 值不生效
场景正文：
- 场景：逃生阀关闭记录 — Given 设置 `SILLYSPEC_DISABLE_HOOKS=1`，When 执行 recordRead，Then 不产生基线文件，返回 reason=disable
- 场景：逃生阀关闭拦截 — Given 设置该变量且文件读后已被改写，When 执行 checkBeforeWrite，Then 返回 block=false（不拦截）。
- 场景：非 1 值不生效 — Given 设置 `SILLYSPEC_DISABLE_HOOKS=0`，When 执行 checkBeforeWrite 且文件被改写，Then 仍返回 block=tr
全文：.sillyspec/changes/archive/2026-11-28-file-guard-kill-switch/requirements.md#FR-01
最近确认：4e819e00c9cb18083bc9026c003583357f3da753

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-file-guard-kill-switch:flow:测试绑定FR-01
  tests: test/file-guard.test.mjs「逃生阀：recordRead 不记录 / checkBeforeWrite 不拦截 / 非 1 值不生效」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-file-guard-kill-switch
  status: active

## FR-hooks-007 两个 hook 入口在该变量下不做任何读写与校验
变更：2026-11-28-file-guard-kill-switch
状态：active
摘要：入口短路
场景正文：
- 场景：入口短路 — Given 设置该变量，When 任一 hook 被调用（含本会被拦的改写场景），Then exit 0 且 stderr 无拦截文案。
全文：.sillyspec/changes/archive/2026-11-28-file-guard-kill-switch/requirements.md#FR-02
最近确认：4e819e00c9cb18083bc9026c003583357f3da753

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-file-guard-kill-switch:flow:测试绑定FR-02
  tests: test/file-guard.test.mjs「逃生阀：pre/post hook 入口短路（exit 0 且无拦截文案）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-file-guard-kill-switch
  status: active

## FR-hooks-008 hook 入口按目标文件所属项目判定，跨仓编辑不被当前项目流程门误拦
变更：2026-11-28-file-guard-kill-switch
状态：active
摘要：跨仓编辑放行；同仓编辑行为不变
场景正文：
- 场景：跨仓编辑放行 — Given 会话 cwd 在仓 A（无活跃流程），When 写入仓 B 的 `.sillyspec/` 下文件，Then 不被仓 A 的流程门拦截。
- 场景：同仓编辑行为不变 — Given 目标文件属于 cwd 项目，When 写入，Then worktree-guard 判定与现状完全一致。
全文：.sillyspec/changes/archive/2026-11-28-file-guard-kill-switch/requirements.md#FR-04
最近确认：4e819e00c9cb18083bc9026c003583357f3da753

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-file-guard-kill-switch:flow:测试绑定FR-04
  tests: test/file-guard.test.mjs「跨仓编辑不被 cwd 项目流程门拦」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-file-guard-kill-switch
  status: active

## FR-hooks-009 既有 file-guard 测试全绿，新增逃生阀用例
变更：2026-11-28-file-guard-kill-switch
状态：active
摘要：测试与 lint 通过
场景正文：
- 场景：测试与 lint 通过 — Given 本变更落地，When 运行 file-guard 测试与仓内 lint，Then 全部通过。
全文：.sillyspec/changes/archive/2026-11-28-file-guard-kill-switch/requirements.md#FR-03
最近确认：4e819e00c9cb18083bc9026c003583357f3da753

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-file-guard-kill-switch:flow:测试绑定FR-03
  tests: test/file-guard.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-file-guard-kill-switch
  status: active

## FR-hooks-010 cwd 项目无 .sillyspec 时 pre hook 直接放行（不做 worktree-guard 与 file-guard 判定）
变更：2026-11-28-hook-non-sillyspec-passthrough
状态：active
摘要：非 SillySpec 项目写入放行
场景正文：
- 场景：非 SillySpec 项目写入放行 — Given cwd 项目无 .sillyspec，When 对项目内源码执行 Write/Edit，Then exit 0 放行。
全文：.sillyspec/changes/archive/2026-11-28-hook-non-sillyspec-passthrough/requirements.md#FR-01
最近确认：fa4d6cc9057586363aca547ef6d956d51b5c054d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-hook-non-sillyspec-passthrough:flow:测试绑定FR-01
  tests: test/file-guard.test.mjs「非 SillySpec 项目写入放行（exit 0）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-hook-non-sillyspec-passthrough
  status: active

## FR-hooks-011 post hook 无 specRoot 时保持现有放行行为
变更：2026-11-28-hook-non-sillyspec-passthrough
状态：active
摘要：无 specRoot 不记录
场景正文：
- 场景：无 specRoot 不记录 — Given 目标文件所在项目无 .sillyspec，When PostToolUse(Read) 触发，Then exit 0 且不产生状态文件。
全文：.sillyspec/changes/archive/2026-11-28-hook-non-sillyspec-passthrough/requirements.md#FR-02
最近确认：fa4d6cc9057586363aca547ef6d956d51b5c054d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-hook-non-sillyspec-passthrough:flow:测试绑定FR-02
  tests: test/file-guard.test.mjs「无 specRoot 不记录基线」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-hook-non-sillyspec-passthrough
  status: active

## FR-hooks-012 既有 file-guard 测试全绿，新增穿越用例
变更：2026-11-28-hook-non-sillyspec-passthrough
状态：active
摘要：测试与 lint 通过
场景正文：
- 场景：测试与 lint 通过 — Given 本变更落地，When 运行 file-guard 测试与仓内 lint，Then 全部通过。
全文：.sillyspec/changes/archive/2026-11-28-hook-non-sillyspec-passthrough/requirements.md#FR-03
最近确认：fa4d6cc9057586363aca547ef6d956d51b5c054d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-28-hook-non-sillyspec-passthrough:flow:测试绑定FR-03
  tests: test/file-guard.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-28-hook-non-sillyspec-passthrough
  status: active

## FR-hooks-013 PreToolUse 写前乐观锁校验仅对 Write 执行；Edit/MultiEdit 写前零校验直接放行（测试钉：同文件有基线且盘面 hash 已变时，Edit 路径 block=false、Write 路径 block=true）
变更：2026-12-03-file-guard-write-only
状态：active
摘要：主路径；未改动时 Edit 放行（既有行为零回归）
全文：.sillyspec/changes/archive/2026-12-03-file-guard-write-only/requirements.md#FR-01
最近确认：b6e34f4ee39c41dbabcdabd05e3a7a7fa4e49832

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-file-guard-write-only:flow:测试绑定FR-01
  tests: test/file-guard-write-only.test.mjs「Y1 改写后 Edit 放行 / Write 仍拦」 | test/file-guard-write-only.test.mjs「Y2 改写后 MultiEdit 放行」 | test/file-guard.test.mjs「D 段 hook 集成」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-file-guard-write-only
  status: active

## FR-hooks-014 PostToolUse 对 Edit/MultiEdit 写后仍推进基线（recordWrite 行为不变）——Edit 后紧接 Write 同文件不被误拦（测试钉既有用例全绿）
变更：2026-12-03-file-guard-write-only
状态：active
摘要：主路径；Edit 落盘但 Post 未跑（中断）
全文：.sillyspec/changes/archive/2026-12-03-file-guard-write-only/requirements.md#FR-02
最近确认：b6e34f4ee39c41dbabcdabd05e3a7a7fa4e49832

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-file-guard-write-only:flow:测试绑定FR-02
  tests: test/file-guard-write-only.test.mjs「Y3 Post(Edit) 推进基线后 Write 放行」 | test/file-guard-write-rebaseline.test.mjs「W1 写后重记」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-file-guard-write-only
  status: active

## FR-hooks-015 file-guard.js 头注释口径段更新为「写前只校验 Write；Edit/MultiEdit 写后推进基线」，与 hook 实现一致
变更：2026-12-03-file-guard-write-only
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-03-file-guard-write-only/requirements.md#FR-03
最近确认：b6e34f4ee39c41dbabcdabd05e3a7a7fa4e49832

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-file-guard-write-only:flow:测试绑定FR-03
  tests: test/file-guard-write-only.test.mjs「Y4 源码守卫：口径注释与 hook 条件同源」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-file-guard-write-only
  status: active

## FR-hooks-016 既有 file-guard 测试面全绿、lint 零新增
变更：2026-12-03-file-guard-write-only
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-03-file-guard-write-only/requirements.md#FR-04
最近确认：b6e34f4ee39c41dbabcdabd05e3a7a7fa4e49832

## FR-hooks-017 worktree-guard 对 docs/ 目录段下的 .csv/.tsv/.xlsx/.json/.geojson 放行，代码树同名扩展仍走阶段门
变更：2026-12-04-pitfall-fixes-hook-lock
状态：active
摘要：brainstorm 期写分析产物；代码树同名扩展不放开
全文：.sillyspec/changes/archive/2026-12-04-pitfall-fixes-hook-lock/requirements.md#FR-01
最近确认：970380f08ff2be8df72d58d4356fd8ea98979b06

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-pitfall-fixes-hook-lock:flow:测试绑定FR-01
  tests: test/worktree-guard.test.mjs「brainstorm-stage docs/analysis/*.csv write allowed (data product, not prototype)」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-pitfall-fixes-hook-lock
  status: active

## FR-hooks-018 withFileLock 可解析 JSON 或 pid-hex 锁内容，持有进程已退出时立即偷锁不等 staleMs，超时文案带 pid/session/存活态
变更：2026-12-04-pitfall-fixes-hook-lock
状态：active
摘要：崩溃残留锁立即被偷；活锁超时给诊断信息
全文：.sillyspec/changes/archive/2026-12-04-pitfall-fixes-hook-lock/requirements.md#FR-02
最近确认：970380f08ff2be8df72d58d4356fd8ea98979b06

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-pitfall-fixes-hook-lock:flow:测试绑定FR-02
  tests: test/quicklog-cli-managed.test.mjs「持有者 pid 已退出的锁立即被偷（不等 staleMs）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-pitfall-fixes-hook-lock
  status: active

## FR-hooks-019 test/worktree-guard.test.mjs 与 test/quicklog-cli-managed.test.mjs 全绿
变更：2026-12-04-pitfall-fixes-hook-lock
状态：active
摘要：收口实测
全文：.sillyspec/changes/archive/2026-12-04-pitfall-fixes-hook-lock/requirements.md#FR-03
最近确认：970380f08ff2be8df72d58d4356fd8ea98979b06

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-pitfall-fixes-hook-lock:flow:测试绑定FR-03
  tests: test/quicklog-cli-managed.test.mjs | test/worktree-guard.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-pitfall-fixes-hook-lock
  status: active

## FR-hooks-020 变更提交推送 origin/main 并随 4.0.0 发布
变更：2026-12-04-pitfall-fixes-hook-lock
状态：active
摘要：随版发布
全文：.sillyspec/changes/archive/2026-12-04-pitfall-fixes-hook-lock/requirements.md#FR-04
最近确认：970380f08ff2be8df72d58d4356fd8ea98979b06
