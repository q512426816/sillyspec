---
author: sillyspec-fr-index
created_at: 2026-10-15T01:33:02.911Z
---

# FR 索引 — release

> fr-index 从归档变更 requirements.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为机械解析契约，勿手改。
> superseded 条目保留供取代链回溯；brainstorm 注入默认只给 active。
> 模块卡：modules/release.md（域=模块 id 同构；行为条目↔模块契约互跳）

## FR-auto-claude-001 版本号 3.32.0 发布
变更：2026-10-07-release-3-32-0
状态：active
摘要：锚同步
场景正文：
- 场景：锚同步 — Given 版本升至 3.32.0；When quick-retired 测试运行；Then R5 断言 pkg.version === '3.32.0' 通过
全文：.sillyspec/changes/archive/2026-10-07-release-3-32-0/requirements.md#FR-01
最近确认：48b4e0a4f52dd3ec05cc03e3929a037f61e4d4c8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-release-3-32-0:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs「R5 版本锚」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-release-3-32-0
  status: active

## FR-auto-claude-002 版本号 3.32.1 发布（载四个已归档修复）
变更：2026-10-08-release-3-32-1
状态：active
摘要：锚同步
场景正文：
- 场景：锚同步 — Given 版本升至 3.32.1；When quick-retired 测试运行；Then R5 断言 pkg.version === '3.32.1' 通过
全文：.sillyspec/changes/archive/2026-10-08-release-3-32-1/requirements.md#FR-01
最近确认：7df3a2298f02c43be047969c862edbcd30166d29

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-release-3-32-1:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs「R5 版本锚」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-release-3-32-1
  status: active

## FR-auto-claude-003 npm 发布与核验
变更：2026-10-08-release-3-32-1
状态：active
摘要：发布核验
场景正文：
- 场景：发布核验 — Given 工作区版本面与测试绿；When npm publish && npm view sillyspec version；Then 输出 3.32.1；推送后 origin/main 与本地一致
全文：.sillyspec/changes/archive/2026-10-08-release-3-32-1/requirements.md#FR-02
最近确认：7df3a2298f02c43be047969c862edbcd30166d29

## FR-auto-claude-010 版本面核验——package.json version=3.32.4 且 quick-retired R5 版本锚断言绿
变更：2026-10-10-release-3-32-4
状态：active
摘要：发布前版本面复跑
全文：.sillyspec/changes/archive/2026-10-10-release-3-32-4/requirements.md#FR-01
最近确认：060a6f70e810071b6e752609a6257721fb2a0fe6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-release-3-32-4:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-release-3-32-4
  status: active

## FR-auto-claude-011 git push origin main 成功（含本变更工件与既有未推送提交）
变更：2026-10-10-release-3-32-4
状态：active
摘要：推送
全文：.sillyspec/changes/archive/2026-10-10-release-3-32-4/requirements.md#FR-02
最近确认：060a6f70e810071b6e752609a6257721fb2a0fe6

## FR-auto-claude-012 npm publish 成功且钉扎通道双核验 latest=3.32.4
变更：2026-10-10-release-3-32-4
状态：active
摘要：发布与核验
全文：.sillyspec/changes/archive/2026-10-10-release-3-32-4/requirements.md#FR-03
最近确认：060a6f70e810071b6e752609a6257721fb2a0fe6

## FR-auto-idea-001 package.json version=3.32.7 且 test/quick-retired.test.mjs R5 版本锚断言绿（node --test 零失败）
变更：2026-10-12-release-3-32-7
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 版本面提交；When node --test test/quick-retired.test.mjs；Then 零失败。
全文：.sillyspec/changes/archive/2026-10-12-release-3-32-7/requirements.md#FR-01
最近确认：7000ac1041b71a716792e38fd757cbaa886b9d3e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-release-3-32-7:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs「R5 版本锚 3.32.7」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-release-3-32-7
  status: active

## FR-auto-idea-002 git push origin main 成功（pre-push 拦截时修复而非跳过）
变更：2026-10-12-release-3-32-7
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — When git push origin main；Then 成功回执（无 rejected）。
全文：.sillyspec/changes/archive/2026-10-12-release-3-32-7/requirements.md#FR-02
最近确认：7000ac1041b71a716792e38fd757cbaa886b9d3e

## FR-auto-idea-003 npm publish 走钉扎通道（腾讯 DoH 解析 + NODE_OPTIONS --require 进程级钉扎，脚本 /tmp/dns-pin-registry.cjs）；发布前预核验钉扎 npm view 返回 latest=3.32.6（通道存活证明，失败即重解析 DoH 更新 PIN 或停）；发布后双核验 npm view sillyspec version=3.32.7 且 dist-tags.latest=3.32.7
变更：2026-10-12-release-3-32-7
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 预核验 3.32.6 通过；When npm publish（钉扎）；Then 发布回执含 shasum，双核验两值均 3.32.7。
全文：.sillyspec/changes/archive/2026-10-12-release-3-32-7/requirements.md#FR-03
最近确认：7000ac1041b71a716792e38fd757cbaa886b9d3e

## FR-auto-sillyspec-015 package.json version=3.32.5 且 test/quick-retired.test.mjs R5 版本锚断言绿（node --test test/quick-retired.test.mjs 零失败）
变更：2026-10-11-release-3-32-5
状态：active
摘要：发布前版本面复跑
全文：.sillyspec/changes/archive/2026-10-11-release-3-32-5/requirements.md#FR-01
最近确认：8836395f8d30e61c71d172f26a849a5cf1801fdc

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-11-release-3-32-5:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs「R5 文档与版本（FR-03）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-11-release-3-32-5
  status: active

## FR-auto-sillyspec-016 git push origin main 成功（含本变更工件、随版修复归档件与既有未推送提交；pre-push 拦截时修复而非跳过）
变更：2026-10-11-release-3-32-5
状态：active
摘要：推送
全文：.sillyspec/changes/archive/2026-10-11-release-3-32-5/requirements.md#FR-02
最近确认：8836395f8d30e61c71d172f26a849a5cf1801fdc

## FR-auto-sillyspec-017 npm publish 成功且钉扎通道双核验：npm view sillyspec version=3.32.5 且 dist-tags.latest=3.32.5（发布前预核验 latest=3.32.4 已确认通道可信）
变更：2026-10-11-release-3-32-5
状态：active
摘要：发布与核验
全文：.sillyspec/changes/archive/2026-10-11-release-3-32-5/requirements.md#FR-03
最近确认：8836395f8d30e61c71d172f26a849a5cf1801fdc

## FR-auto-sillyspec-018 package.json version=3.32.6 且 test/quick-retired.test.mjs R5 版本锚断言绿（node --test test/quick-retired.test.mjs 零失败）
变更：2026-10-12-release-3-32-6
状态：active
摘要：版本面自证
全文：.sillyspec/changes/archive/2026-10-12-release-3-32-6/requirements.md#FR-01
最近确认：f1cca12ad5ed7d08385ef4f9538a28c25fe191c6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-release-3-32-6:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs「R5 文档与版本」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-release-3-32-6
  status: active

## FR-auto-sillyspec-019 git push origin main 成功（含本变更工件、随版修复两提交与既有未推送提交；pre-push 拦截时修复而非跳过）
变更：2026-10-12-release-3-32-6
状态：active
摘要：推送闭环
全文：.sillyspec/changes/archive/2026-10-12-release-3-32-6/requirements.md#FR-02
最近确认：f1cca12ad5ed7d08385ef4f9538a28c25fe191c6

## FR-auto-sillyspec-020 npm publish 成功且钉扎通道双核验：npm view sillyspec version=3.32.6 且 dist-tags.latest=3.32.6（发布前预核验 latest=3.32.5 已确认通道可信）
变更：2026-10-12-release-3-32-6
状态：active
摘要：钉扎发布闭环
全文：.sillyspec/changes/archive/2026-10-12-release-3-32-6/requirements.md#FR-03
最近确认：f1cca12ad5ed7d08385ef4f9538a28c25fe191c6

## FR-auto-sillyspec-021 package.json version=3.32.8 且 test/quick-retired.test.mjs R5 版本锚断言绿
变更：2026-10-13-release-3-32-8
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 版本面提交；When node --test test/quick-retired.test.mjs；Then 零失败。
全文：.sillyspec/changes/archive/2026-10-13-release-3-32-8/requirements.md#FR-01
最近确认：a0027cf5a0b3c70c1b9728df1eaf2388f58b7711

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-release-3-32-8:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs「R5 版本锚 3.32.8」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-release-3-32-8
  status: active

## FR-auto-sillyspec-022 git push origin main 成功（pre-push 拦截时修复而非跳过）
变更：2026-10-13-release-3-32-8
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — When git push origin main；Then 成功回执（无 rejected）。
全文：.sillyspec/changes/archive/2026-10-13-release-3-32-8/requirements.md#FR-02
最近确认：a0027cf5a0b3c70c1b9728df1eaf2388f58b7711

## FR-auto-sillyspec-023 npm publish 钉扎通道：预核验 latest=3.32.7 → publish → 双核验 version=3.32.8 且 dist-tags.latest=3.32.8
变更：2026-10-13-release-3-32-8
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 预核验 3.32.7 通过；When npm publish（钉扎）；Then 发布回执含 shasum，双核验两值均 3.32.8。
全文：.sillyspec/changes/archive/2026-10-13-release-3-32-8/requirements.md#FR-03
最近确认：a0027cf5a0b3c70c1b9728df1eaf2388f58b7711

## FR-release-001 package.json 与 package-lock.json version=3.32.10 且 test/quick-retired.test.mjs R5 版本锚断言同步并跑绿
变更：2026-10-15-release-3-32-10
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 本地 3.32.9、npm 线上 latest=3.32.9；When `npm version 3.32.10 --no-git-tag-version` 连
全文：.sillyspec/changes/archive/2026-10-15-release-3-32-10/requirements.md#FR-01
最近确认：e95c309f71e68238ce5865a64200469ec0ae551e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-release-3-32-10:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs「R5 版本锚 3.32.10」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-release-3-32-10
  status: active

## FR-release-002 git push origin main 成功（pre-push 三门放行），origin/main 与本地一致
变更：2026-10-15-release-3-32-10
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 版本面三文件与积压提交在本地 main；When `git push origin main`；Then pre-push 三门全绿放行，推送回执含远端哈希区间
全文：.sillyspec/changes/archive/2026-10-15-release-3-32-10/requirements.md#FR-02
最近确认：e95c309f71e68238ce5865a64200469ec0ae551e

## FR-release-003 npm publish 回执含 sillyspec@3.32.10 与 shasum，传播后双核验 version=3.32.10 且 dist-tags.latest=3.32.10
变更：2026-10-15-release-3-32-10
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 预核验 latest=3.32.9 通过证通道存活；When npm publish；Then 发布回执含 sillyspec@3.32.10 与 shasum
全文：.sillyspec/changes/archive/2026-10-15-release-3-32-10/requirements.md#FR-03
最近确认：e95c309f71e68238ce5865a64200469ec0ae551e

## FR-release-004 版本面（必须）
变更：2026-10-21-release-3-33-3
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 版本面提交落盘；When node --test test/quick-retired.test.mjs；Then 1/1 绿且断言值为 3.33.3。
全文：.sillyspec/changes/archive/2026-10-21-release-3-33-3/requirements.md#FR-01
最近确认：0445f9e5a4f4cfdfba3239b6181bfc0e40bbee85

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-21-release-3-33-3:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-21-release-3-33-3
  status: active

## FR-release-005 推送与门（必须）
变更：2026-10-21-release-3-33-3
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 13+ 版本面提交在本地 main；When git push origin main；Then pre-push 门全绿、远端推进、回执记录 a..b 范围。
全文：.sillyspec/changes/archive/2026-10-21-release-3-33-3/requirements.md#FR-02
最近确认：0445f9e5a4f4cfdfba3239b6181bfc0e40bbee85

## FR-release-006 发布与双核验（必须）
变更：2026-10-21-release-3-33-3
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given push 完成；When npm publish && 等待传播 && npm view；Then version=3.33.3、dist-tags.latest=3.33.3。
全文：.sillyspec/changes/archive/2026-10-21-release-3-33-3/requirements.md#FR-03
最近确认：0445f9e5a4f4cfdfba3239b6181bfc0e40bbee85

## FR-release-007 package.json 与 package-lock.json version 同步 3.33.5；test/quick-retired.test.mjs R5 版本锚断言同步 3.33.5 且该套件跑绿
变更：2026-10-23-release-3-33-5
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-release-3-33-5/requirements.md#FR-01
最近确认：1602451249dcc1fc2b4c637b02862e6cecd320b0

## FR-release-008 npm run lint 过（pre-push 同款快速门）
变更：2026-10-23-release-3-33-5
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-release-3-33-5/requirements.md#FR-02
最近确认：1602451249dcc1fc2b4c637b02862e6cecd320b0

## FR-release-009 提交推送 origin main（只带版本面与变更目录 pathspec，不夹带并行会话在途文件）；npm publish 发布 3.33.5 成功（或如实报告失败原因）
变更：2026-10-23-release-3-33-5
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-23-release-3-33-5/requirements.md#FR-03
最近确认：1602451249dcc1fc2b4c637b02862e6cecd320b0

## FR-release-010 worktree 形态声明主仓治理文档经主仓实际改动面救赎命中，missing 清零且 undeclared 不扩（新测试①②绿）
变更：2026-10-26-target-files-main-docs-rescue
状态：active
摘要：主路径（未提交臂）；已提交臂
全文：.sillyspec/changes/archive/2026-10-26-target-files-main-docs-rescue/requirements.md#FR-01
最近确认：bc750ba451daf06cf23833db7f39ce6cdf74783a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-26-target-files-main-docs-rescue:flow:测试绑定FR-01
  tests: test/target-files-main-docs-rescue.test.mjs「② 主仓已提交治理文档（baseline..HEAD）→ diff 臂同样救赎」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-26-target-files-main-docs-rescue
  status: active

## FR-release-011 主仓无改动时不虚造 matched（missing 如实在场，新测试③绿）
变更：2026-10-26-target-files-main-docs-rescue
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-26-target-files-main-docs-rescue/requirements.md#FR-02
最近确认：bc750ba451daf06cf23833db7f39ce6cdf74783a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-26-target-files-main-docs-rescue:flow:测试绑定FR-02
  tests: test/target-files-main-docs-rescue.test.mjs「③ 主仓侧无该改动 → 不虚造 matched（missing 如实在场）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-26-target-files-main-docs-rescue
  status: active

## FR-release-012 受影响面 verify-postcheck 关联套件 25/25 绿 + lint 1087 文件绿
变更：2026-10-26-target-files-main-docs-rescue
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-26-target-files-main-docs-rescue/requirements.md#FR-03
最近确认：bc750ba451daf06cf23833db7f39ce6cdf74783a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-26-target-files-main-docs-rescue:flow:测试绑定FR-03
  tests: test/target-files-main-docs-rescue.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-26-target-files-main-docs-rescue
  status: active

## FR-release-013 package.json version 由 3.34.8 改为 3.34.9，无其他文件改动
变更：2026-11-22-release-3349
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given main @ a83768b3 已验证推送 / When bump 版本 / When `git diff` 仅 package.json version 一行
全文：.sillyspec/changes/archive/2026-11-22-release-3349/requirements.md#FR-01
最近确认：f96196f941b2ec1550fb828b07960627ec289617

## FR-release-014 npm publish 成功发布 3.34.9（发布回执 tag/URL 留痕）
变更：2026-11-22-release-3349
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — 
全文：.sillyspec/changes/archive/2026-11-22-release-3349/requirements.md#FR-02
最近确认：f96196f941b2ec1550fb828b07960627ec289617

## FR-release-015 core-engine 模块文档补探针 1 方括号字面路径行为变更说明
变更：2026-11-23-release-33410
状态：active
摘要：文档在场
场景正文：
- 场景：文档在场 — Given 探针修复已归档；When 读 core-engine.md；Then 可见探针 1 行为变更说明节（含变更名锚）
全文：.sillyspec/changes/archive/2026-11-23-release-33410/requirements.md#FR-01
最近确认：ee95d2ab0148ee08a3bf65a4a119e5b67e73cede

## FR-release-016 _module-map.yaml core-engine 模块登记 verify-probes 同族测试文件
变更：2026-11-23-release-33410
状态：active
摘要：模块命中
场景正文：
- 场景：模块命中 — Given 后续变更交付 verify-probes 同族测试文件；When 模块对账；Then 命中 core-engine 模块而非伪域 auto-*
全文：.sillyspec/changes/archive/2026-11-23-release-33410/requirements.md#FR-02
最近确认：ee95d2ab0148ee08a3bf65a4a119e5b67e73cede

## FR-release-017 package.json/package-lock 升 3.34.10，quick-retired R5 锚同步 3.34.10
变更：2026-11-23-release-33410
状态：active
摘要：版本一致
场景正文：
- 场景：版本一致 — Given 版本面与锚同步完成；When 运行 quick-retired 测试；Then R5 断言通过
全文：.sillyspec/changes/archive/2026-11-23-release-33410/requirements.md#FR-03
最近确认：ee95d2ab0148ee08a3bf65a4a119e5b67e73cede

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-release-33410:flow:测试绑定FR-03
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-release-33410
  status: active

## FR-release-018 lint 绿、quick-retired 与 verify-probes 同族测试绿
变更：2026-11-23-release-33410
状态：active
摘要：发版前门
场景正文：
- 场景：发版前门 — Given 版本面与文档改动完成；When 跑 lint 与相关测试；Then 全绿
全文：.sillyspec/changes/archive/2026-11-23-release-33410/requirements.md#FR-04
最近确认：ee95d2ab0148ee08a3bf65a4a119e5b67e73cede

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-release-33410:flow:测试绑定FR-04
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-release-33410
  status: active

## FR-release-019 npm publish 3.34.10 成功
变更：2026-11-23-release-33410
状态：active
摘要：发布验证
场景正文：
- 场景：发布验证 — Given 发版提交完成；When npm publish + npm view sillyspec version；Then 输出 3.34.10
全文：.sillyspec/changes/archive/2026-11-23-release-33410/requirements.md#FR-05
最近确认：ee95d2ab0148ee08a3bf65a4a119e5b67e73cede

## FR-release-020 package.json 与 package-lock.json 版本升至 3.34.11
变更：2026-11-25-release-3411
状态：active
摘要：版本面升级
全文：.sillyspec/changes/archive/2026-11-25-release-3411/requirements.md#FR-01
最近确认：c38bf2c50d889ec02f40b302f6ffba0f7d6c44d3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-25-release-3411:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-25-release-3411
  status: active

## FR-release-021 test/quick-retired.test.mjs 的 R5 版本锚同步为 3.34.11
变更：2026-11-25-release-3411
状态：active
摘要：版本锚同步
全文：.sillyspec/changes/archive/2026-11-25-release-3411/requirements.md#FR-02
最近确认：c38bf2c50d889ec02f40b302f6ffba0f7d6c44d3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-25-release-3411:flow:测试绑定FR-02
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-25-release-3411
  status: active

## FR-release-022 变更测试面（quick-retired）绿、lint 通过
变更：2026-11-25-release-3411
状态：active
摘要：收口实测
全文：.sillyspec/changes/archive/2026-11-25-release-3411/requirements.md#FR-03
最近确认：c38bf2c50d889ec02f40b302f6ffba0f7d6c44d3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-25-release-3411:flow:测试绑定FR-03
  tests: test/quick-retired.test.mjs「全量」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-25-release-3411
  status: active

## FR-release-023 npm publish 后 npm view sillyspec version 返回 3.34.11
变更：2026-11-25-release-3411
状态：active
摘要：发布核验
全文：.sillyspec/changes/archive/2026-11-25-release-3411/requirements.md#FR-04
最近确认：c38bf2c50d889ec02f40b302f6ffba0f7d6c44d3

## FR-release-024 package.json 与 package-lock.json 版本升至 4.0.0
变更：2026-12-01-release-4000
状态：active
摘要：版本面升级
全文：.sillyspec/changes/archive/2026-12-01-release-4000/requirements.md#FR-01
最近确认：40abcf92406e5352a56d546fc9446e1272984c60

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-01-release-4000:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-01-release-4000
  status: active

## FR-release-025 新增 CHANGELOG.md 记录 4.0.0 发布内容
变更：2026-12-01-release-4000
状态：active
摘要：发布记录生成
全文：.sillyspec/changes/archive/2026-12-01-release-4000/requirements.md#FR-02
最近确认：40abcf92406e5352a56d546fc9446e1272984c60

## FR-release-026 R5 版本锚同步 4.0.0、lint 绿、npm pack --dry-run 正常
变更：2026-12-01-release-4000
状态：active
摘要：锚点与发布门
全文：.sillyspec/changes/archive/2026-12-01-release-4000/requirements.md#FR-03
最近确认：40abcf92406e5352a56d546fc9446e1272984c60

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-01-release-4000:flow:测试绑定FR-03
  tests: test/quick-retired.test.mjs「全量」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-01-release-4000
  status: active

## FR-release-027 变更文件提交并经 sillyspec push 推至 origin/main
变更：2026-12-01-release-4000
状态：active
摘要：提交推送
全文：.sillyspec/changes/archive/2026-12-01-release-4000/requirements.md#FR-04
最近确认：40abcf92406e5352a56d546fc9446e1272984c60

## FR-release-028 npm publish 4.0.0 被 registry 接收并留回执
变更：2026-12-01-release-4000
状态：active
摘要：发布核验；认证失效
全文：.sillyspec/changes/archive/2026-12-01-release-4000/requirements.md#FR-05
最近确认：40abcf92406e5352a56d546fc9446e1272984c60

## FR-release-029 package.json 与 package-lock.json 版本 4.0.0 → 4.0.1，R5 锚同步
变更：2026-12-10-release-401
状态：active
摘要：版本面升级
全文：.sillyspec/changes/archive/2026-12-10-release-401/requirements.md#FR-01
最近确认：056453e1e5f4144d91c4c2cc589b6be74b28610d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-10-release-401:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-10-release-401
  status: active

## FR-release-030 CHANGELOG.md 新增 4.0.1 条目，覆盖 4.0.0 发版后的功能类变更
变更：2026-12-10-release-401
状态：active
摘要：发布记录补录
全文：.sillyspec/changes/archive/2026-12-10-release-401/requirements.md#FR-02
最近确认：056453e1e5f4144d91c4c2cc589b6be74b28610d

## FR-release-031 quick-retired 测试绿、lint 绿、npm pack --dry-run 正常
变更：2026-12-10-release-401
状态：active
摘要：发布门
全文：.sillyspec/changes/archive/2026-12-10-release-401/requirements.md#FR-03
最近确认：056453e1e5f4144d91c4c2cc589b6be74b28610d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-10-release-401:flow:测试绑定FR-03
  tests: test/quick-retired.test.mjs「全量」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-10-release-401
  status: active

## FR-release-032 提交并经 sillyspec push 推送 origin/main
变更：2026-12-10-release-401
状态：active
摘要：提交推送
全文：.sillyspec/changes/archive/2026-12-10-release-401/requirements.md#FR-04
最近确认：056453e1e5f4144d91c4c2cc589b6be74b28610d

## FR-release-033 npm publish 4.0.1 被 registry 接收并留回执
变更：2026-12-10-release-401
状态：active
摘要：发布核验
全文：.sillyspec/changes/archive/2026-12-10-release-401/requirements.md#FR-05
最近确认：056453e1e5f4144d91c4c2cc589b6be74b28610d

## FR-release-034 npm test 默认静默：通过文件仅输出一行摘要（文件名+耗时），失败文件完整展开 stdout/stderr；--verbose 恢复全量透传
变更：2026-12-19-test-silent-smoke
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-silent-smoke/requirements.md#FR-01
最近确认：cd3087f48e94f46010c261206e996436f95b391a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-test-silent-smoke:flow:测试绑定FR-01
  tests: test/runner-modes.test.mjs「输出折叠三态：通过静默摘要 / 失败全展开 / verbose 全透传」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-test-silent-smoke
  status: active

## FR-release-035 新增 --smoke 档：按清单跑关键路径测试集，60 秒内完成，清单文件可维护可审计
变更：2026-12-19-test-silent-smoke
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-silent-smoke/requirements.md#FR-02
最近确认：cd3087f48e94f46010c261206e996436f95b391a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-test-silent-smoke:flow:测试绑定FR-02
  tests: test/runner-modes.test.mjs「smoke 清单解析、∩ 测试集过滤、缺席 fail-closed、与 --failed 互斥、失踪项 warn」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-test-silent-smoke
  status: active

## FR-release-036 --failed 复跑、失败清单落盘、flaky 串行复核、慢测试排行、TEMP/HOME 隔离等既有行为不回归
变更：2026-12-19-test-silent-smoke
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-silent-smoke/requirements.md#FR-03
最近确认：cd3087f48e94f46010c261206e996436f95b391a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-test-silent-smoke:flow:测试绑定FR-03
  tests: test/runner-modes.test.mjs「早退/清单语义不回归」 | test/test-runner-failed-face.test.mjs「--failed 失败面复跑族回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-test-silent-smoke
  status: active

## FR-release-037 静默/展开/冒烟过滤行为有新增测试覆盖，runner 相关既有测试全绿
变更：2026-12-19-test-silent-smoke
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-19-test-silent-smoke/requirements.md#FR-04
最近确认：cd3087f48e94f46010c261206e996436f95b391a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-19-test-silent-smoke:flow:测试绑定FR-04
  tests: test/runner-modes.test.mjs「全量用例（新增覆盖面）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-19-test-silent-smoke
  status: active

## FR-release-038 package.json 与 package-lock.json 版本 4.0.1 → 4.0.2，R5 锚同步
变更：2026-12-25-release-402
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-release-402/requirements.md#FR-01
最近确认：137dc6041e69a19a46942ac02656a74445a10cf0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-release-402:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-release-402
  status: active

## FR-release-039 CHANGELOG.md 新增 4.0.2 条目，覆盖 4.0.1 发版后的功能类变更
变更：2026-12-25-release-402
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-release-402/requirements.md#FR-02
最近确认：137dc6041e69a19a46942ac02656a74445a10cf0

## FR-release-040 quick-retired 测试绿、lint 绿、npm pack --dry-run 正常
变更：2026-12-25-release-402
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-release-402/requirements.md#FR-03
最近确认：137dc6041e69a19a46942ac02656a74445a10cf0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-25-release-402:flow:测试绑定FR-03
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-25-release-402
  status: active

## FR-release-041 提交并经 sillyspec push 推送 origin/main
变更：2026-12-25-release-402
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-release-402/requirements.md#FR-04
最近确认：137dc6041e69a19a46942ac02656a74445a10cf0

## FR-release-042 npm publish 4.0.2 被 registry 接收并留回执
变更：2026-12-25-release-402
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-25-release-402/requirements.md#FR-05
最近确认：137dc6041e69a19a46942ac02656a74445a10cf0

## FR-release-043 package.json 与 package-lock.json 版本号升为 4.0.3
变更：2026-12-28-release-403
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-release-403/requirements.md#FR-01
最近确认：cce81738f2439705cb1ab92bb2ac214e4bac26c2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-release-403:flow:测试绑定FR-01
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-release-403
  status: active

## FR-release-044 test/quick-retired.test.mjs R5 版本锚同步为 4.0.3 且该测试通过
变更：2026-12-28-release-403
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-release-403/requirements.md#FR-02
最近确认：cce81738f2439705cb1ab92bb2ac214e4bac26c2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-release-403:flow:测试绑定FR-02
  tests: test/quick-retired.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-release-403
  status: active

## FR-release-045 CHANGELOG.md 新增 4.0.3 条目并列出本版包含的变更
变更：2026-12-28-release-403
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-release-403/requirements.md#FR-03
最近确认：cce81738f2439705cb1ab92bb2ac214e4bac26c2

## FR-release-046 npm publish 成功且 registry 查询版本为 4.0.3
变更：2026-12-28-release-403
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-release-403/requirements.md#FR-04
最近确认：cce81738f2439705cb1ab92bb2ac214e4bac26c2
