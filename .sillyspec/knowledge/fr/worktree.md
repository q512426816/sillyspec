---
author: sillyspec-fr-index
created_at: 2026-10-05T11:39:44.226Z
---

# FR 索引 — worktree

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/worktree.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-worktree-001 注册表含缺 changeName/branch 字段的 meta 时 sillyspec worktree list 不崩溃，缺字段项以目录名/'-' 兜底正常列出
变更：2026-10-05-wt-list-resilience
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-wt-list-resilience/requirements.md#FR-01
最近确认：33bc4d2857eb29f15e10f062808e3d9d8eee2385

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-wt-list-resilience:flow:测试绑定FR-01
  tests: test/worktree-list-resilience.test.mjs「缺字段 meta 兜底列出不崩溃（changeName=目录名、branch=-）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-wt-list-resilience
  status: active

## FR-worktree-002 完整 meta 场景 list 输出不变（changeName/branch 取原值）
变更：2026-10-05-wt-list-resilience
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-wt-list-resilience/requirements.md#FR-02
最近确认：33bc4d2857eb29f15e10f062808e3d9d8eee2385

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-wt-list-resilience:flow:测试绑定FR-02
  tests: test/worktree-list-resilience.test.mjs「完整 meta 原值透传不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-wt-list-resilience
  status: active

## FR-worktree-003 单测覆盖缺字段 meta（changeName 兜底=目录名、branch 兜底='-')与解析失败跳过两形态
变更：2026-10-05-wt-list-resilience
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-wt-list-resilience/requirements.md#FR-03
最近确认：33bc4d2857eb29f15e10f062808e3d9d8eee2385

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-wt-list-resilience:flow:测试绑定FR-03
  tests: test/worktree-list-resilience.test.mjs「解析失败 meta 跳过不进列表」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-wt-list-resilience
  status: active

## FR-worktree-004 review.json 引用的 hash 是主仓 HEAD 可达（历史 commit）时不再计入引用——不打 tag、不打印审计锚定信息
变更：2026-10-05-branch-ref-anchor-scope
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-branch-ref-anchor-scope/requirements.md#FR-01
最近确认：4983de1d7330240faeeabe6d47ca9b80f7f0c3bc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-branch-ref-anchor-scope:flow:测试绑定FR-01
  tests: test/branch-ref-anchor-scope.test.mjs「历史 commit（主仓 HEAD 可达）引用不计入——不锚定」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-branch-ref-anchor-scope
  status: active

## FR-worktree-005 引用的 hash 是分支独有 commit（如 baseline checkpoint/task commit）时锚定行为不变（打 tag 保可达）
变更：2026-10-05-branch-ref-anchor-scope
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-branch-ref-anchor-scope/requirements.md#FR-02
最近确认：4983de1d7330240faeeabe6d47ca9b80f7f0c3bc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-branch-ref-anchor-scope:flow:测试绑定FR-02
  tests: test/branch-ref-anchor-scope.test.mjs「分支独有 commit（checkpoint/task）引用计入——锚定保可达」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-branch-ref-anchor-scope
  status: active

## FR-worktree-006 引用 hash 未知/畸形时维持 fail-closed（按需锚定，宁可误锚不误删）
变更：2026-10-05-branch-ref-anchor-scope
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-branch-ref-anchor-scope/requirements.md#FR-03
最近确认：4983de1d7330240faeeabe6d47ca9b80f7f0c3bc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-branch-ref-anchor-scope:flow:测试绑定FR-03
  tests: test/branch-ref-anchor-scope.test.mjs「畸形/未知 hash 既有跳过语义保持（非真实对象无可悬空链，不产生新误删面）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-branch-ref-anchor-scope
  status: active

## FR-worktree-007 单测覆盖：历史 commit 引用不锚定、分支独有 commit 引用锚定两形态
变更：2026-10-05-branch-ref-anchor-scope
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-branch-ref-anchor-scope/requirements.md#FR-04
最近确认：4983de1d7330240faeeabe6d47ca9b80f7f0c3bc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-branch-ref-anchor-scope:flow:测试绑定FR-04
  tests: test/branch-ref-anchor-scope.test.mjs「三形态断言齐备（fixture 快照）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-branch-ref-anchor-scope
  status: active

## FR-worktree-008 git-helper.js 的 safeGit 与 git 两个 exec 点统一注入 GIT_OPTIONAL_LOCKS=0（env 合并语义：与调用方传入 env 展开合并，不裸替换丢 Windows 系统变量）——CLI 自建的全部 git 子进程不再机会性抢 index.lock；写命令（add/commit 等）行为不变
变更：2026-10-06-git-optional-locks
状态：active
摘要：锁窗口消失（实测根因形态）
全文：.sillyspec/changes/archive/2026-10-06-git-optional-locks/requirements.md#FR-01
最近确认：549d1fd1ad01c69a24799dc22016c6fe1a976dac

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-git-optional-locks:flow:测试绑定FR-01
  tests: test/git-optional-locks.test.mjs「读调用无锁窗口（index 字节不变）+ 写调用照常」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-git-optional-locks
  status: active

## FR-worktree-009 watcher 等常驻/后台轮询进程经公共入口自动获得该行为（gitQuiet 委托 git），无需逐调用点改造
变更：2026-10-06-git-optional-locks
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-06-git-optional-locks/requirements.md#FR-02
最近确认：549d1fd1ad01c69a24799dc22016c6fe1a976dac

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-git-optional-locks:flow:测试绑定FR-02
  tests: test/git-optional-locks.test.mjs「gitQuiet 公共入口链同样无锁窗口」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-git-optional-locks
  status: active

## FR-worktree-010 测试覆盖：①经 git-helper 的 status 读调用在 stat 缓存脏场景下不改写 .git/index 字节（锁窗口消失的代理断言）；②带注入 env 的 add 照常暂存成功；③调用方自定义 env（如 baseline checkpoint 的 GIT identity 注入）仍生效不被覆盖
变更：2026-10-06-git-optional-locks
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-06-git-optional-locks/requirements.md#FR-03
最近确认：549d1fd1ad01c69a24799dc22016c6fe1a976dac

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-git-optional-locks:flow:测试绑定FR-03
  tests: test/git-optional-locks.test.mjs「全量用例（含调用方 env 合并）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-git-optional-locks
  status: active

## FR-worktree-011 命令提取器标点截断
变更：2026-10-09-verify-papercuts
状态：active
摘要：全角句读
全文：.sillyspec/changes/archive/2026-10-09-verify-papercuts/requirements.md#FR-01
最近确认：f60b9d54ff7e11da1551f89d07ccbcf3cb1edfd4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-verify-papercuts:flow:测试绑定FR-01
  tests: test/verify-papercuts-batch.test.mjs「① 全角标点不拼入 script 名」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-verify-papercuts
  status: active

## FR-worktree-012 --force 保人工面
变更：2026-10-09-verify-papercuts
状态：active
摘要：force 后重填归零
全文：.sillyspec/changes/archive/2026-10-09-verify-papercuts/requirements.md#FR-02
最近确认：f60b9d54ff7e11da1551f89d07ccbcf3cb1edfd4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-verify-papercuts:flow:测试绑定FR-02
  tests: test/verify-papercuts-batch.test.mjs「② --force 保人工面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-verify-papercuts
  status: active

## FR-worktree-013 消息锚定救援窗口
变更：2026-10-09-verify-papercuts
状态：active
摘要：直改已 commit 不假红
全文：.sillyspec/changes/archive/2026-10-09-verify-papercuts/requirements.md#FR-03
最近确认：f60b9d54ff7e11da1551f89d07ccbcf3cb1edfd4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-verify-papercuts:flow:测试绑定FR-03
  tests: test/verify-papercuts-batch.test.mjs「③ 无分支锚形态：消息锚定窗口救赎」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-verify-papercuts
  status: active

## FR-worktree-014 归档暂存排除嵌套异物
变更：2026-10-09-verify-papercuts
状态：active
摘要：夹带拦截
全文：.sillyspec/changes/archive/2026-10-09-verify-papercuts/requirements.md#FR-04
最近确认：f60b9d54ff7e11da1551f89d07ccbcf3cb1edfd4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-verify-papercuts:flow:测试绑定FR-04
  tests: test/verify-papercuts-batch.test.mjs「④ 归档暂存排除嵌套 .sillyspec 异物」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-verify-papercuts
  status: active

## FR-worktree-015 归档态打捞必须逐文件识别归档搬运，禁止复制回原路径复活已归档目录
变更：2026-10-10-worktree-salvage-archive-aware
状态：active
摘要：归档后清理不复活（下游实证：2026-10-09-attachment-inline-reference 残留 13 文件）
全文：.sillyspec/changes/archive/2026-10-10-worktree-salvage-archive-aware/requirements.md#FR-01
最近确认：e6ac0ef313acd83af9d5626877be05e58fa9b67d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-worktree-salvage-archive-aware:flow:测试绑定FR-01
  tests: test/worktree-spec-salvage.test.mjs「3. 归档态清理：archive 副本在 → 跳过不复活原路径、副本不被旧快照覆盖」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-worktree-salvage-archive-aware
  status: active

## FR-worktree-016 未归档态打捞行为必须保持不变（坑 worktree-spec-artifact-misplace 不回归）
变更：2026-10-10-worktree-salvage-archive-aware
状态：active
摘要：既有打捞语义回归
全文：.sillyspec/changes/archive/2026-10-10-worktree-salvage-archive-aware/requirements.md#FR-02
最近确认：e6ac0ef313acd83af9d5626877be05e58fa9b67d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-worktree-salvage-archive-aware:flow:测试绑定FR-02
  tests: test/worktree-spec-salvage.test.mjs「1. cleanup 打捞：缺失 copy 回 / 冲突不覆盖（未归档态既有回归）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-worktree-salvage-archive-aware
  status: active

## FR-worktree-017 真独有产物（原路径与 archive 副本均缺）必须仍打捞，归档态目标位置为归档副本
变更：2026-10-10-worktree-salvage-archive-aware
状态：active
摘要：归档态独有产物进归档副本
全文：.sillyspec/changes/archive/2026-10-10-worktree-salvage-archive-aware/requirements.md#FR-03
最近确认：e6ac0ef313acd83af9d5626877be05e58fa9b67d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-worktree-salvage-archive-aware:flow:测试绑定FR-03
  tests: test/worktree-spec-salvage.test.mjs「3. 归档态独有产物 → 捞进 archive 副本、原路径不重建」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-worktree-salvage-archive-aware
  status: active

## FR-worktree-018 上述三态必须有测试覆盖，触及 src 的实测全绿
变更：2026-10-10-worktree-salvage-archive-aware
状态：active
摘要：收口实测
全文：.sillyspec/changes/archive/2026-10-10-worktree-salvage-archive-aware/requirements.md#FR-04
最近确认：e6ac0ef313acd83af9d5626877be05e58fa9b67d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-worktree-salvage-archive-aware:flow:测试绑定FR-04
  tests: test/worktree-spec-salvage.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-worktree-salvage-archive-aware
  status: active

## FR-worktree-019 parsePushArgs 忽略代执行环境残留的 shell 重定向 token（2>&1、>/dev/null、>/dev/null 等）并产生告警
变更：2026-11-11-push-shell-token-tolerance
状态：active
摘要：末尾带 2>&1；重定向夹在合法参数之间
全文：.sillyspec/changes/archive/2026-11-11-push-shell-token-tolerance/requirements.md#FR-01
最近确认：8cb0c352b4d4a88311d0aad6a77dc04283bf9644

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-push-shell-token-tolerance:flow:测试绑定FR-01
  tests: test/push-plan.test.mjs「parsePushArgs：容忍代执行残留的 shell 重定向 token」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-push-shell-token-tolerance
  status: active

## FR-worktree-020 parsePushArgs 遇到管道/链式控制符（|、||、&&、;、&）截断其后参数并产生告警
变更：2026-11-11-push-shell-token-tolerance
状态：active
摘要：管道后接 tail；参数后再接链式命令
全文：.sillyspec/changes/archive/2026-11-11-push-shell-token-tolerance/requirements.md#FR-02
最近确认：8cb0c352b4d4a88311d0aad6a77dc04283bf9644

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-push-shell-token-tolerance:flow:测试绑定FR-02
  tests: test/push-plan.test.mjs「parsePushArgs：管道/链式控制符截断其后参数」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-push-shell-token-tolerance
  status: active

## FR-worktree-021 合法参数组合与现有 fail-closed 行为保持不变
变更：2026-11-11-push-shell-token-tolerance
状态：active
摘要：真正的位置参数仍被拒绝；互斥组合仍被拒绝
全文：.sillyspec/changes/archive/2026-11-11-push-shell-token-tolerance/requirements.md#FR-03
最近确认：8cb0c352b4d4a88311d0aad6a77dc04283bf9644

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-push-shell-token-tolerance:flow:测试绑定FR-03
  tests: test/push-plan.test.mjs「parsePushArgs：默认 by-change；one 必须带 --change；未知/互斥 fail-closed」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-push-shell-token-tolerance
  status: active

## FR-worktree-022 human 模式 git push 失败时错误信息包含底层 stderr 详情
变更：2026-11-11-push-shell-token-tolerance
状态：active
摘要：pre-push hook 失败；远端拒绝推送
全文：.sillyspec/changes/archive/2026-11-11-push-shell-token-tolerance/requirements.md#FR-04
最近确认：8cb0c352b4d4a88311d0aad6a77dc04283bf9644

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-push-shell-token-tolerance:flow:测试绑定FR-04
  tests: test/push-cli.test.mjs「human 模式 pre-push 失败错误含 hook stderr」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-push-shell-token-tolerance
  status: active

## FR-worktree-023 成功与失败均由 CLI 转发捕获的 git 输出到终端
变更：2026-11-11-push-shell-token-tolerance
状态：active
摘要：json 模式 stdout 纯净
全文：.sillyspec/changes/archive/2026-11-11-push-shell-token-tolerance/requirements.md#FR-05
最近确认：8cb0c352b4d4a88311d0aad6a77dc04283bf9644

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-push-shell-token-tolerance:flow:测试绑定FR-05
  tests: test/push-cli.test.mjs「human 模式转发 git 输出、--json stdout 纯净」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-push-shell-token-tolerance
  status: active

## FR-worktree-024 相关单测与集成测试通过
变更：2026-11-11-push-shell-token-tolerance
状态：active
摘要：测试套件
全文：.sillyspec/changes/archive/2026-11-11-push-shell-token-tolerance/requirements.md#FR-06
最近确认：8cb0c352b4d4a88311d0aad6a77dc04283bf9644

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-push-shell-token-tolerance:flow:测试绑定FR-06
  tests: test/push-plan.test.mjs「parsePushArgs：容忍代执行残留的 shell 重定向 token」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-push-shell-token-tolerance
  status: active

## FR-worktree-025 overlay 返回本变更声明命中集，声明文件不进 baseline checkpoint
变更：2026-11-12-baseline-own-declared-skip
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 主仓有未提交的 demo.js（被本变更 task 卡 allowed_paths 声明）与 other.js（未声明）；When 创建 worktree（overlay + checkpoint）；Then ownDeclaredFiles = [demo.js]；checkpoint 提交含 other.js 不含 demo.js；demo.js 在 worktr
全文：.sillyspec/changes/archive/2026-11-12-baseline-own-declared-skip/requirements.md#FR-01
最近确认：e4b93656e7446e58fd88c9379c1ed6600a399059

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-12-baseline-own-declared-skip:flow:测试绑定FR-01
  tests: test/baseline-own-declared-skip.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-12-baseline-own-declared-skip
  status: active

## FR-worktree-026 无声明命中时行为与现状一致
变更：2026-11-12-baseline-own-declared-skip
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 主仓未提交文件均不被当前变更声明；When 创建 worktree；Then ownDeclaredFiles 为空数组；checkpoint 含全部 overlay 文件（旧行为）
全文：.sillyspec/changes/archive/2026-11-12-baseline-own-declared-skip/requirements.md#FR-02
最近确认：e4b93656e7446e58fd88c9379c1ed6600a399059

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-12-baseline-own-declared-skip:flow:测试绑定FR-02
  tests: test/baseline-overlay-isolation.test.mjs | test/baseline-own-declared-skip.test.mjs「无声明命中 → ownDeclaredFiles 为空（旧行为）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-12-baseline-own-declared-skip
  status: active

## FR-worktree-027 归档交付面口径维持原样（撤销该修复）
变更：2026-11-12-baseline-own-declared-skip
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given worktree 有未提交交付改动（modified 或 untracked）；When 归档前置检查；Then 交付面非空 → 阻断归档（与原行为一致）
全文：.sillyspec/changes/archive/2026-11-12-baseline-own-declared-skip/requirements.md#FR-03
最近确认：e4b93656e7446e58fd88c9379c1ed6600a399059

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-12-baseline-own-declared-skip:flow:测试绑定FR-03
  tests: test/change-ownership-guards.test.mjs「⑦a worktree 有未 apply 交付面 → 归档阻断」 | test/change-ownership-guards.test.mjs「⑦a2 --skip-apply 留痕」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-12-baseline-own-declared-skip
  status: active

## FR-worktree-028 新增回归测试覆盖三条语义
变更：2026-11-12-baseline-own-declared-skip
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given test/baseline-own-declared-skip.test.mjs；When node --test 执行；Then 8 项断言全部通过；既有 baseline-overlay-isolation / cross-repo-baseline-anchor / archive-b
全文：.sillyspec/changes/archive/2026-11-12-baseline-own-declared-skip/requirements.md#FR-04
最近确认：e4b93656e7446e58fd88c9379c1ed6600a399059

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-12-baseline-own-declared-skip:flow:测试绑定FR-04
  tests: test/archive-baseline-entry.test.mjs | test/baseline-own-declared-skip.test.mjs | test/cross-repo-baseline-anchor.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-12-baseline-own-declared-skip
  status: active

## FR-worktree-029 跨仓目标仓跟踪 .sillyspec 内容时（dogfood 形态），ensureCrossWorktrees 不再向其 .git/info/exclude 追加 .sillyspec/ 条目
变更：2026-11-16-cross-exclude-dogfood-guard
状态：active
摘要：dogfood 仓豁免
场景正文：
- 场景：dogfood 仓豁免 — Given 跨仓目标仓自身 git 跟踪 .sillyspec/ 下文件（如 sillyspec 主仓）；When execute 启动建跨仓 worktree 走默认仓内
全文：.sillyspec/changes/archive/2026-11-16-cross-exclude-dogfood-guard/requirements.md#FR-01
最近确认：03e871bfb30c51a26d809d290c8b83b81e886e1c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-16-cross-exclude-dogfood-guard:flow:测试绑定FR-01
  tests: test/cross-worktree-placement.test.mjs「dogfood 仓豁免——目标仓跟踪 .sillyspec 时不追加 exclude」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-16-cross-exclude-dogfood-guard
  status: active

## FR-worktree-030 宿主仓形态（.sillyspec 无跟踪内容）行为不变：默认仓内落位仍幂等追加 exclude（既有测试 cross-worktree-placement 断言不回归）
变更：2026-11-16-cross-exclude-dogfood-guard
状态：active
摘要：宿主仓不变
场景正文：
- 场景：宿主仓不变 — Given 跨仓目标仓不跟踪任何 .sillyspec 路径；When 默认仓内落位建 worktree；Then `.git/info/exclude` 含 `.sill
全文：.sillyspec/changes/archive/2026-11-16-cross-exclude-dogfood-guard/requirements.md#FR-02
最近确认：03e871bfb30c51a26d809d290c8b83b81e886e1c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-16-cross-exclude-dogfood-guard:flow:测试绑定FR-02
  tests: test/cross-worktree-placement.test.mjs「缺省落位=仓内 .sillyspec/.runtime/worktrees（repo-local，FR-01/02）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-16-cross-exclude-dogfood-guard
  status: active

## FR-worktree-031 新增回归测试覆盖 dogfood 豁免分支与宿主仓不变分支
变更：2026-11-16-cross-exclude-dogfood-guard
状态：active
摘要：测试对账
场景正文：
- 场景：测试对账 — Given 两分支实现完成；When 跑 test/cross-worktree-placement.test.mjs；Then 新增用例与既有用例全绿。
全文：.sillyspec/changes/archive/2026-11-16-cross-exclude-dogfood-guard/requirements.md#FR-03
最近确认：03e871bfb30c51a26d809d290c8b83b81e886e1c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-16-cross-exclude-dogfood-guard:flow:测试绑定FR-03
  tests: test/cross-worktree-placement.test.mjs「dogfood 仓豁免——目标仓跟踪 .sillyspec 时不追加 exclude」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-16-cross-exclude-dogfood-guard
  status: active

## FR-worktree-032 worktreePath 解析到主仓根时按 in-place 处理，只清 meta，不执行 git worktree remove 与 rmSync
变更：2026-11-30-worktree-cleanup-main-guard
状态：active
摘要：主仓检出 sillyspec 分支且 meta 缺失
场景正文：
- 场景：主仓检出 sillyspec 分支且 meta 缺失 — Given 主仓当前检出 `sillyspec/<name>` 分支、worktree 目录与 meta 均不存在；When 执行 `cleanup(<name>, { force: true })`（分支探测兜底命中主仓根）；Then 主仓目录及其中文件原样存活，result=cleaned、mode=in-place-fallback，details 含主仓根守卫留痕
全文：.sillyspec/changes/archive/2026-11-30-worktree-cleanup-main-guard/requirements.md#FR-01
最近确认：9e5fceeb96453e4eb22f98de7ea403bb4d0b45fe

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-cleanup-main-guard:flow:测试绑定FR-01
  tests: test/worktree-cleanup-main-guard.test.mjs「主仓检出 sillyspec 分支 + meta 缺失 + force 不删主仓」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-cleanup-main-guard
  status: active

## FR-worktree-033 fallback rmSync 仅允许 worktreeBase 之下或 git 注册的非主 worktree 路径
变更：2026-11-30-worktree-cleanup-main-guard
状态：active
摘要：探测指向 worktreeBase 之外的野路径
场景正文：
- 场景：探测指向 worktreeBase 之外的野路径 — Given meta 缺失且探测返回一个既不在 worktreeBase 之下、也不在 git worktree 注册表中的路径；When 执行 `cleanup(<name>, { force: true })`；Then 该目录不被删除，details 记录 fallback rmSync 跳过原因
全文：.sillyspec/changes/archive/2026-11-30-worktree-cleanup-main-guard/requirements.md#FR-02
最近确认：9e5fceeb96453e4eb22f98de7ea403bb4d0b45fe

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-cleanup-main-guard:flow:测试绑定FR-02
  tests: test/worktree-cleanup-main-guard.test.mjs「worktreeBase 外非注册路径 fallback 跳过」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-cleanup-main-guard
  status: active

## FR-worktree-034 新增回归测试覆盖主仓根命中与外部注册 worktree 正常清理两态
变更：2026-11-30-worktree-cleanup-main-guard
状态：active
摘要：两态回归
场景正文：
- 场景：两态回归 — Given 新测试文件 worktree-cleanup-main-guard.test.mjs；When 运行 node --test 该文件；Then 两态断言全绿
全文：.sillyspec/changes/archive/2026-11-30-worktree-cleanup-main-guard/requirements.md#FR-03
最近确认：9e5fceeb96453e4eb22f98de7ea403bb4d0b45fe

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-cleanup-main-guard:flow:测试绑定FR-03
  tests: test/worktree-cleanup-main-guard.test.mjs「外部 git 注册 worktree 照常清理」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-cleanup-main-guard
  status: active

## FR-worktree-035 既有 worktree 相关测试面全绿
变更：2026-11-30-worktree-cleanup-main-guard
状态：active
摘要：相关测试面
场景正文：
- 场景：相关测试面 — Given 本变更改动 src/worktree.js 的 cleanup 路径；When 运行 worktree 相关既有测试；Then 零失败
全文：.sillyspec/changes/archive/2026-11-30-worktree-cleanup-main-guard/requirements.md#FR-04
最近确认：9e5fceeb96453e4eb22f98de7ea403bb4d0b45fe

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-cleanup-main-guard:flow:测试绑定FR-04
  tests: test/worktree-cleanup-guard.test.mjs「worktree cleanup 既有面」 | test/worktree-cleanup-main-guard.test.mjs「两态回归全绿」 | test/worktree-doctor.test.mjs「worktree doctor 既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-cleanup-main-guard
  status: active

## FR-worktree-036 未落地检测 git 失败/异常时一律 blocked 保留（宁留不删），不再按 force 处理
变更：2026-11-30-worktree-cross-cleanup-fail-closed
状态：active
摘要：跨仓 worktree 的 .git 指针损坏
场景正文：
- 场景：跨仓 worktree 的 .git 指针损坏 — Given 跨仓 worktree 目录存在但其 `.git` 指针不可解析（跨仓搬迁/重新 clone 后的真实形态）；When 执行 `cleanupCrossWorktrees(..., { force: false })`；Then 结果 partial、details 指明检测失败、目录原样保留
全文：.sillyspec/changes/archive/2026-11-30-worktree-cross-cleanup-fail-closed/requirements.md#FR-01
最近确认：3254995f159106e76b5f4e327faf15c54b5c9eda

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-cross-cleanup-fail-closed:flow:测试绑定FR-01
  tests: test/cross-worktree-ghost-registration.test.mjs「未落地检测不可得时 fail-closed 保留目录」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-cross-cleanup-fail-closed
  status: active

## FR-worktree-037 junction 解链失败阻断删除并以 partial 留痕
变更：2026-11-30-worktree-cross-cleanup-fail-closed
状态：active
摘要：解链失败
场景正文：
- 场景：解链失败 — Given worktree 内 node_modules junction 解链抛错；When 执行非 force 清理；Then 删除被阻断、residual 记录、结果 partial
全文：.sillyspec/changes/archive/2026-11-30-worktree-cross-cleanup-fail-closed/requirements.md#FR-02
最近确认：3254995f159106e76b5f4e327faf15c54b5c9eda

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-cross-cleanup-fail-closed:flow:测试绑定FR-02
  tests: test/cross-worktree-ghost-registration.test.mjs「未落地检测不可得时 fail-closed 保留目录」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-cross-cleanup-fail-closed
  status: active

## FR-worktree-038 新增回归测试覆盖检测不可得 blocked 与正常清理两态并跑绿
变更：2026-11-30-worktree-cross-cleanup-fail-closed
状态：active
摘要：两态回归
场景正文：
- 场景：两态回归 — Given 既有跨仓测试夹具（主仓 + 跨仓仓）；When 运行新用例与既有跨仓测试；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-worktree-cross-cleanup-fail-closed/requirements.md#FR-03
最近确认：3254995f159106e76b5f4e327faf15c54b5c9eda

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-cross-cleanup-fail-closed:flow:测试绑定FR-03
  tests: test/cross-repo-worktree-isolation.test.mjs「跨仓隔离既有面」 | test/cross-worktree-ghost-registration.test.mjs「正常路径清理零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-cross-cleanup-fail-closed
  status: active

## FR-worktree-039 safeGit 的 error 取 stderr 首个 fatal:/error: 行（无则首行），锁冲突错误文本含 index.lock
变更：2026-11-30-git-helper-error-surface
状态：active
摘要：index.lock 被占用
场景正文：
- 场景：index.lock 被占用 — Given 仓库内存在 `.git/index.lock`；When 调用 `safeGit(repo, ['add', 'x.txt'])`；Then `error` 为非空字符串且匹配 `/index\.lock/i`
全文：.sillyspec/changes/archive/2026-11-30-git-helper-error-surface/requirements.md#FR-01
最近确认：c4b940a6d9260815fc337562df230d1f853096cd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-git-helper-error-surface:flow:测试绑定FR-01
  tests: test/git-helper-error-surface.test.mjs「index.lock 占用时 error 含 index.lock」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-git-helper-error-surface
  status: active

## FR-worktree-040 成功路径与 ETIMEDOUT 重试行为不变
变更：2026-11-30-git-helper-error-surface
状态：active
摘要：成功与超时
场景正文：
- 场景：成功与超时 — Given 正常 git 仓库；When `safeGit(repo, ['rev-parse', 'HEAD'])`；Then `error=null` 且 `value` 为 commit hash
全文：.sillyspec/changes/archive/2026-11-30-git-helper-error-surface/requirements.md#FR-02
最近确认：c4b940a6d9260815fc337562df230d1f853096cd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-git-helper-error-surface:flow:测试绑定FR-02
  tests: test/git-helper-error-surface.test.mjs「成功路径 value/error 不变」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-git-helper-error-surface
  status: active

## FR-worktree-041 新增回归测试：index.lock 占用时 safeGit 错误文本可识别，且非 git 目录错误不以命令行开头
变更：2026-11-30-git-helper-error-surface
状态：active
摘要：错误面回归
场景正文：
- 场景：错误面回归 — Given 新测试文件 git-helper-error-surface.test.mjs；When 运行该测试；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-git-helper-error-surface/requirements.md#FR-03
最近确认：c4b940a6d9260815fc337562df230d1f853096cd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-git-helper-error-surface:flow:测试绑定FR-03
  tests: test/git-helper-error-surface.test.mjs「非 git 目录 error 取自 stderr/fatal 行」 | test/git-helper-input.test.mjs「git-helper 既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-git-helper-error-surface
  status: active

## FR-worktree-042 rollbackApply 以 trackedFiles∪newFiles 作为 patch 文件面，残留自证真实执行并二次还原
变更：2026-11-30-worktree-apply-rollback-selfcheck
状态：active
摘要：回滚后仍残留
场景正文：
- 场景：回滚后仍残留 — Given 一次回滚中某 patch 文件删除失败（残留 untracked 目录）；When 调用 `rollbackApply(repo, tracked, newFiles, stderr)`；Then leftovers 非空（自证真实执行），error 记录失败原因
全文：.sillyspec/changes/archive/2026-11-30-worktree-apply-rollback-selfcheck/requirements.md#FR-01
最近确认：64b8556436a81d76ee5c58cd93d9a11a14ff30e8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-apply-rollback-selfcheck:flow:测试绑定FR-01
  tests: test/worktree-apply-rollback-selfcheck.test.mjs「残留自证：leftovers 非空且 error 记录」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-apply-rollback-selfcheck
  status: active

## FR-worktree-043 导出 rollbackApply 供直测；新增回归覆盖正常回滚与残留自证两态
变更：2026-11-30-worktree-apply-rollback-selfcheck
状态：active
摘要：正常回滚
场景正文：
- 场景：正常回滚 — Given 仓库中 tracked 文件被修改、new 文件为 apply 新建；When 调用 rollbackApply；Then tracked 恢复 HEAD 内容、new 被删除、leftovers 为空
全文：.sillyspec/changes/archive/2026-11-30-worktree-apply-rollback-selfcheck/requirements.md#FR-02
最近确认：64b8556436a81d76ee5c58cd93d9a11a14ff30e8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-apply-rollback-selfcheck:flow:测试绑定FR-02
  tests: test/worktree-apply-rollback-selfcheck.test.mjs「正常回滚：tracked 还原 + new 删除 + leftovers 空」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-apply-rollback-selfcheck
  status: active

## FR-worktree-044 既有 apply/回滚相关测试面全绿
变更：2026-11-30-worktree-apply-rollback-selfcheck
状态：active
摘要：既有面
场景正文：
- 场景：既有面 — Given 本变更改动 src/worktree-apply.js 的 rollbackApply；When 运行 worktree-apply 相关既有测试；Then 零失败
全文：.sillyspec/changes/archive/2026-11-30-worktree-apply-rollback-selfcheck/requirements.md#FR-03
最近确认：64b8556436a81d76ee5c58cd93d9a11a14ff30e8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-worktree-apply-rollback-selfcheck:flow:测试绑定FR-03
  tests: test/worktree-apply-rescue.test.mjs「apply 回滚救援既有面」 | test/worktree-apply-uncommitted.test.mjs「apply 未提交既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-worktree-apply-rollback-selfcheck
  status: active

## FR-worktree-045 三方合并 base/HEAD 版本读取改 cat-file --batch 批量（含边界路径与 missing 语义）
变更：2026-11-30-apply-batch-git
状态：active
摘要：主路径（批量读取等价）；missing（锚点无该文件）
场景正文：
- 场景：主路径（批量读取等价） — Given 仓库含中文与含空格路径的文本改动及二进制文件；When 三方合并读 base/HEAD 版本；Then 批量结果与逐文件 `git show` 字节一致，cle
- 场景：missing（锚点无该文件） — Given 文件在 baseHash 不存在；When 批量读取；Then 对应项 null → conflicts（与逐文件 git show 抛错等价）。
全文：.sillyspec/changes/archive/2026-11-30-apply-batch-git/requirements.md#FR-01
最近确认：beda31805c89bb3e17d01da7295f54e137509781

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-apply-batch-git:flow:测试绑定FR-01
  tests: test/batch-git-paths.test.mjs「batchCatFileContent 与逐文件 git show 等价（文本/中文空格/二进制/missing）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-apply-batch-git
  status: active

## FR-worktree-046 manifest 指纹改用既有 batchStageBlobSha256（miss→readFile 回退原语义不变）
变更：2026-11-30-apply-batch-git
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given apply 后文件面含 staged 与未 staged 文件；When manifest 写入；Then staged 文件 sha256 与逐文件版一致、未
全文：.sillyspec/changes/archive/2026-11-30-apply-batch-git/requirements.md#FR-02
最近确认：beda31805c89bb3e17d01da7295f54e137509781

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-apply-batch-git:flow:测试绑定FR-02
  tests: test/batch-git-paths.test.mjs「manifest 批量指纹：staged/未staged回退/删除面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-apply-batch-git
  status: active

## FR-worktree-047 rollback/align 的 checkout 改 chunkPaths 批量（整块失败回退逐文件聚合 error）
变更：2026-11-30-apply-batch-git
状态：active
摘要：主路径（全部 pathspec 合法）；坏 pathspec 混入（回退保语义）
场景正文：
- 场景：主路径（全部 pathspec 合法） — Given 多文件恢复；When 批量 checkout；Then 一次分块调用完成恢复（spawn 数 ~块数），文件内容与逐文件一致。
- 场景：坏 pathspec 混入（回退保语义） — Given 块内混入 HEAD 不存在的 pathspec；When 批量 checkout 整块失败；Then 回退逐文件——合法文件仍恢复、坏 pathspec 错误聚
全文：.sillyspec/changes/archive/2026-11-30-apply-batch-git/requirements.md#FR-03
最近确认：beda31805c89bb3e17d01da7295f54e137509781

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-apply-batch-git:flow:测试绑定FR-03
  tests: test/batch-git-paths.test.mjs「checkoutFilesBatched：多文件一次恢复；坏 pathspec 回退聚合」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-apply-batch-git
  status: active

## FR-worktree-048 align 循环的逐文件 status/diff 改批量归因（dirty set / diff set）
变更：2026-11-30-apply-batch-git
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given baselineSet 含 dirty/untracked/rename/干净多态；When 批量归因；Then dirty 集与逐文件判定逐一同结果，cand
全文：.sillyspec/changes/archive/2026-11-30-apply-batch-git/requirements.md#FR-04
最近确认：beda31805c89bb3e17d01da7295f54e137509781

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-apply-batch-git:flow:测试绑定FR-04
  tests: test/batch-git-paths.test.mjs「dirtyPathsBatched/diff set 归因与逐文件等价」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-apply-batch-git
  status: active

## FR-worktree-049 新增单元测试锁批量与逐文件产出等价；apply 族既有测试全绿
变更：2026-11-30-apply-batch-git
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — When 跑新增测试与 apply 族回归；Then 全部通过。
全文：.sillyspec/changes/archive/2026-11-30-apply-batch-git/requirements.md#FR-05
最近确认：beda31805c89bb3e17d01da7295f54e137509781

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-apply-batch-git:flow:测试绑定FR-05
  tests: test/apply-conflict-hardening.test.mjs「既有面全绿」 | test/apply-dirty-threeway.test.mjs「既有面全绿」 | test/worktree-merge-baseline-align.test.mjs「既有面全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-apply-batch-git
  status: active

## FR-worktree-5bdxo1tq 证据起点与交付基线分离（保留原锚点语义 + 白名单授权 consumer）
变更：2026-12-28-mm-t3-worktree-evidence
状态：active
摘要：默认锚点链不变；白名单授权消费者读证据起点；非白名单消费者不生效；切换证据起点前后交付面不变
依据决策：D-003@v1、D-006@v1
场景正文：
- 场景：默认锚点链不变 — Given worktree meta 已有 baselineCommit/actualBaseHash/baseHash；When 任意消费者调用 `resolveWorktreeBase(meta)`（未授权）；Then 返回与现有内联优先级完全一致（baselineCommit > actualBaseHash > baseHash），source 标明来源
- 场景：白名单授权消费者读证据起点 — Given meta.evidenceBase 是合法 sha 且 consumer ∈ EVIDENCE_CONSUMERS；When 调用 `resolveWorktreeBase(meta, { consumer, authorized: true })`；Then 返回 `{ base: evidenceBase, source: 'evidenceBase' }`
- 场景：非白名单消费者不生效 — Given meta.evidenceBase 存在；When 非白名单 consumer 传 authorized:true 或未授权调用；Then MUST 仍返回原锚点链，不得返回 evidenceBase（fail-closed）
- 场景：切换证据起点前后交付面不变 — Given 已设置 evidenceBase 与未设置；When 分别执行 apply 文件集合/清理结论/原始基线计算；Then 三者 MUST 一致（evidenceBase 不参与交付基线）
全文：.sillyspec/changes/archive/2026-12-28-mm-t3-worktree-evidence/requirements.md#FR-01
最近确认：0bed27b1

## FR-worktree-221inw49 `--set-base` 写前校验 + 备份外移 + 审计
变更：2026-12-28-mm-t3-worktree-evidence
状态：active
摘要：写前校验拒变更锚点；备份外移与审计；CLI --reason 必填
依据决策：D-003@v1、D-007@v1
场景正文：
- 场景：写前校验拒变更锚点 — Given 变更归属不符 / 实际 HEAD 漂移 / 分支缺失 / rev 非祖先 / git 探测失败；When 调用 setBase 或 setEvidenceBase；Then MUST 抛错拒改，meta 不落盘
- 场景：备份外移与审计 — Given 合法 setBase 调用带 reason/operator；When 写入成功；Then 备份文件在 `<main>/.sillyspec/.runtime/worktree-backups/<change>/`（不在 worktree 内）；met
- 场景：CLI --reason 必填 — Given 运行 `sillyspec worktree meta <change> --set-base <rev>` 未带 --reason；When CLI 校验；Then MUST 报用法错误 exit 1（不写 meta）
全文：.sillyspec/changes/archive/2026-12-28-mm-t3-worktree-evidence/requirements.md#FR-02
最近确认：0bed27b1

## FR-worktree-4s5efj7e 统一交付过滤单源（排除元数据/备份/运行产物，保留 docs 与未知语言）
变更：2026-12-28-mm-t3-worktree-evidence
状态：active
摘要：备份与元数据不判有交付；合法文档与未知语言保留
依据决策：D-003@v1、D-008@v1
场景正文：
- 场景：备份与元数据不判有交付 — Given worktree 仅有 meta.json 与 meta.json.bak-set-base-*；When 计算未交付改动（hasUnappliedChanges）与 apply 交付文件集合；Then 过滤后为空 → MUST NOT 判有交付、apply 交付集合不漂移
- 场景：合法文档与未知语言保留 — Given 变更含 `.sillyspec/docs/sillyspec/modules/foo.md`、`docs/a.md`、未知扩展名文件；When 过滤交付文件；Then MUST 全部保留（不做语言白名单过滤）
全文：.sillyspec/changes/archive/2026-12-28-mm-t3-worktree-evidence/requirements.md#FR-03
最近确认：0bed27b1

## FR-worktree-0pyy8lvx 多场景覆盖与清理保护（T06）
变更：2026-12-28-mm-t3-worktree-evidence
状态：active
摘要：T06 场景矩阵；主仓保护不受 force 绕过；已有保护测试继续通过
依据决策：D-001@v1、D-003@v1
场景正文：
- 场景：T06 场景矩阵 — Given 临时 git 仓隔离夹具（降级/无分支/链接/junction/基线变更/仅备份文件）；When 对每种场景执行 worktree 创建/交付/清理路径；Then 主仓与未交付成果保留、无假绿、交付集合不漂移
- 场景：主仓保护不受 force 绕过 — Given 存在未落主仓交付变更或有主仓保护条件；When cleanup 带 force；Then MUST NOT 绕过主仓保护（按既有保护语义逐项断言）
- 场景：已有保护测试继续通过 — Given 既有主仓保护与跨仓失败保留测试（cross-worktree-*/worktree-allow-list-violations 等）；When 运行受影响测试面；Then MUST 全绿
全文：.sillyspec/changes/archive/2026-12-28-mm-t3-worktree-evidence/requirements.md#FR-04
最近确认：0bed27b1

## FR-worktree-66j3i3qe 测试账本回归与三态证据
变更：2026-12-28-mm-t3-worktree-evidence
状态：active
摘要：摘要读取失败→重测；环境/范围变化→重测；三态证据可区分
依据决策：D-003@v1
场景正文：
- 场景：摘要读取失败→重测 — Given 测试面摘要读取失败（computeTestFaceDigest 返回 null）；When consultTestLedger 查询；Then MUST 返回 reuse:false 且 reason 标明摘要读取失败（不记不复用）
- 场景：环境/范围变化→重测 — Given 运行环境探针或测试范围（testSet/configDigest）变化；When consultTestLedger 查询；Then MUST 返回不复用（reason 说明键不等/环境变化）
- 场景：三态证据可区分 — Given 门禁输出跳过/复用/实际通过三种情形；When 读取门禁证据；Then 三态 MUST 在输出字段/摘要中可区分，且按变更过滤
全文：.sillyspec/changes/archive/2026-12-28-mm-t3-worktree-evidence/requirements.md#FR-05
最近确认：0bed27b1
