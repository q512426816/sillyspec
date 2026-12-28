# 决策知识 — release

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-release-001@v1 2026-11-22-release-3349——发版单：package.json version 单字段 bump（3.34.8→3.34.9，patch 最小升级——用户指定），随后 npm publish
状态：implemented
变更：2026-11-22-release-3349
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-22-release-3349/design.md
文件：package-lock.json, package.json
最近确认：f96196f941b2ec1550fb828b07960627ec289617
理由：发版单：package.json version 单字段 bump（3.34.8→3.34.9，patch 最小升级——用户指定），随后 npm publish。发布内容=已推送的 main 现状（词汇通道+优化三单，全部经各自变更实测门），本单零代码变更，故最小流程走完（bump→flow done→提交→推送→publish）。

## D-release-002@v1 2026-11-23-release-33410——纯文档 + 版本面发版变更，零 src 改动。
状态：implemented
变更：2026-11-23-release-33410
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-23-release-33410/design.md
文件：package-lock.json, package.json, test/quick-retired.test.mjs
最近确认：ee95d2ab0148ee08a3bf65a4a119e5b67e73cede
理由：纯文档 + 版本面发版变更，零 src 改动。其一，清偿 2026-11-23-probe1-bracket-path-blind 的归档 advisory：core-engine.md 追加探针 1 行为变更节（该探针属 core-engine 模块，行为已变必须留档）；`_module-map.yaml` 的 core-engine.paths 补登 `test/verify-probes*.test.mjs` 同族 7 文件（与既有 probe7 测试文件同模式，消除 test 目录伪域）。其二，版本面：package.json/package-lock 3.34.9→3.34.10（用户口述 3.32.10 低于当前 3.34.9，npm 拒绝降级，按「最小版本升级」意图取最小补丁位），并同步 quick-retired R5 锚（3.34.8→3.34.10，3.34.9 发版漏同步致该测试当前红，本次顺手修复）。发版走 lint + quick-retired + verify-probes 同族实测 + npm pack dry-run 后 `npm publish`，沿用 3.34.6~3.34.9 同款发布门。

## D-release-003@v1 2026-11-25-release-3411——发版单只做版本面与发布，不改业务逻辑：用 `npm version patch --no-git-tag-version` 将 `package.json` 与
状态：implemented
变更：2026-11-25-release-3411
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-25-release-3411/design.md
文件：package-lock.json, package.json, test/quick-retired.test.mjs
最近确认：c38bf2c50d889ec02f40b302f6ffba0f7d6c44d3
理由：发版单只做版本面与发布，不改业务逻辑：用 `npm version patch --no-git-tag-version` 将 `package.json` 与 `package-lock.json` 从 3.34.10 升到 3.34.11（patch 最小升级，不产生 git tag，标签与历史由 `sillyspec push` 后的流程管理）；同步 `test/quick-retired.test.mjs` 的 R5 版本锚；跑 quick-retired 测试与 lint；提交并推送后 `npm publish`。

## D-release-004@v1 2026-12-01-release-4000——发版单只做版本面、发布记录与发布，不改业务逻辑。
状态：implemented
变更：2026-12-01-release-4000
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-01-release-4000/design.md
文件：CHANGELOG.md, package-lock.json, package.json, test/quick-retired.test.mjs
最近确认：40abcf92406e5352a56d546fc9446e1272984c60
理由：发版单只做版本面、发布记录与发布，不改业务逻辑。沿用 D-release-003 既定做法并扩展一步发布记录：用 `npm version 4.0.0 --no-git-tag-version` 将 `package.json` 与 `package-lock.json` 从 3.34.11 升到 4.0.0（用户指定 major 号——3.34.11 以来含 verify 阶段退役 `feat(flow)!` 等 breaking change，major 合规；不产生 git tag）；同步 `test/quick-retired.test.mjs` 的 R5 版本锚；新增仓根 `CHANGELOG.md` 首条目 4.0.0，内容以 `git log 5416ef71..HEAD` 为唯一源整理（feat/fix/perf 按 Breaking / Added / Fixed / Performance / Docs 分组，排除 chore(archive)/chore(spec)/sillyspec-cp 等流程留痕提交）；跑 quick-retired 测试、lint、`npm pack --dry-run`；显式 pathspec 提交并 `sillyspec push`；最后 `npm publish`。 CHANGELOG 放仓根而非 `docs/`：`.npmignore` 排除 `docs/` 与 `.sillyspec/`，放仓根才能进 npm 包供安装者阅读。

## D-release-005@v1 2026-12-10-release-401——沿用 D-release-004 既定做法：`npm version 4.0.1 --no-git-tag-version` 同步 package.json /
状态：implemented
变更：2026-12-10-release-401
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-10-release-401/design.md
文件：CHANGELOG.md, package-lock.json, package.json, test/quick-retired.test.mjs
最近确认：056453e1e5f4144d91c4c2cc589b6be74b28610d
理由：沿用 D-release-004 既定做法：`npm version 4.0.1 --no-git-tag-version` 同步 package.json / package-lock.json（4.0.0 → 4.0.1，patch 升级，不产生 git tag）；同步 `test/quick-retired.test.mjs` 的 R5 版本锚；在 CHANGELOG.md 顶部插入 4.0.1 条目，内容以 `git log e131e3e7..HEAD` 为唯一源整理（4.0.0 发版后累积 41 个提交，功能类约 24 条，排除 chore(archive)/chore(spec)/sillyspec-cp 流程留痕）；跑 quick-retired、lint、`npm pack --dry-run`；显式 pathspec 提交并 `sillyspec push`；最后 `npm publish`。零 src 改动。

## D-release-006@v1 2026-12-19-test-silent-smoke——run-tests.mjs 的 runOne 对每个测试文件把 stdout/stderr 全量透传（`process.stdout.write(stdout)
状态：implemented
变更：2026-12-19-test-silent-smoke
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-19-test-silent-smoke/design.md
文件：package.json, test/run-tests.mjs, test/runner-modes.mjs, test/runner-modes.test.mjs, test/smoke-set.txt
最近确认：cd3087f48e94f46010c261206e996436f95b391a
理由：run-tests.mjs 的 runOne 对每个测试文件把 stdout/stderr 全量透传（`process.stdout.write(stdout)`）， 1035 个文件、平均每用例 7.4 条 PASS 行——成功噪音是输出体量的绝大头。改法：输出策略提纯为纯函数 模块 `test/runner-modes.mjs`（对齐 runner-failure-face.mjs 的「纯函数提纯、IO 留在入口」哲学）， runOne 在「文件通过 && 非 --verbose」时只打一行摘要（`✅ <file> (<ms>ms)`）并丢弃 stdout/stderr； 失败文件与 --verbose 保持现状全透传（失败现场零损失，排查逃生阀常在）。套件级输出（分隔线、 通过/失败计数、失败清单落盘、flaky 复核报告、慢测试排行）不动。 --smoke 档：清单 `test/smoke-set.txt`（一行一个相对 test/ 的路径，# 注释行），`--smoke` 时 files = 清单 ∩ 当前递归收集的测试集。清单缺席/为空 → stderr 报错 exit 2（fail-closed——防止 以为在跑冒烟实际全量或空跑）；清单项不在测试集（改名/已删）→ warn 跳过不静默（与 --failed 同哲学）；--smoke 与 --failed 同给 → 报错 exit 2（语义互斥，防组合态混乱）。清单初始选型： 核心路径快速纯逻辑测试（进度库 db/flow 门/gates/push/knowledge 检索面），约 30 文件，实测 60s 内。 消费方核查（静默零门禁风险）：pre-push 已于 2026-10-16 降级为「lint + docs gate」不跑 npm test； CI（.github/workflows/ci.yml）与收口实测只消费 exit code；`--failed` 复跑与 flaky 串行复核走同一 runOne 路径自动受益。评估立场（本变更不做、只定调）：pre-push/CI 全量门保持不动——多 agent 并行下语义耦合回归（A 改了 B 依赖的行为但 B 不在 import 图里）只有全量能抓；冒烟档是中间档， 不替代全量。

## D-release-007@v1 2026-12-25-release-402——沿用 D-release-005（4.0.1）既定做法：`npm version 4.0.2 --no-git-tag-version` 同步 package.
状态：implemented
变更：2026-12-25-release-402
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-25-release-402/design.md
文件：CHANGELOG.md, package-lock.json, package.json, test/quick-retired.test.mjs
最近确认：137dc6041e69a19a46942ac02656a74445a10cf0
理由：沿用 D-release-005（4.0.1）既定做法：`npm version 4.0.2 --no-git-tag-version` 同步 package.json / package-lock.json（4.0.1 → 4.0.2，patch 升级，不产生 git tag）；同步 `test/quick-retired.test.mjs` 的 R5 版本锚；在 CHANGELOG.md 顶部插入 4.0.2 条目，内容以 `git log 056453e1..HEAD` 为唯一源整理（4.0.1 发版后累积 154 个提交：feat 42 / fix 46 / perf 2 / refactor 1 / test 16 / docs 7 / chore 40，排除 chore(archive)/chore(spec)/sillyspec-cp 流程留痕）；跑 quick-retired、lint、`npm pack --dry-run`；显式 pathspec 提交并 `sillyspec push`；最后 `npm publish`。零 src 改动。

## D-release-008@v1 2026-12-28-release-403——沿用 D-release-005（4.0.1）/ D-release-007（4.0.2）既定做法：`npm version 4.0.3 --no-git-ta
状态：implemented
变更：2026-12-28-release-403
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-28-release-403/design.md
文件：CHANGELOG.md, package-lock.json, package.json, test/quick-retired.test.mjs
最近确认：cce81738f2439705cb1ab92bb2ac214e4bac26c2
理由：沿用 D-release-005（4.0.1）/ D-release-007（4.0.2）既定做法：`npm version 4.0.3 --no-git-tag-version` 同步 package.json / package-lock.json（4.0.2 → 4.0.3，patch 升级，不产生 git tag）；同步 `test/quick-retired.test.mjs` 的 R5 版本锚；在 CHANGELOG.md 顶部插入 4.0.3 条目，内容以 `git log 137dc604..HEAD` 为唯一源整理（4.0.2 发版后累积 27 个提交：feat 2 / fix 11 / perf 2 / test 3 / docs 1 / chore 1，排除 chore(archive) 流程留痕 7 个；涵盖 thin-managed-skip-apply 中断恢复系列、thin-skip-apply-pre-cancelled、cli-windows-hide、micro-approve-channel-attest、card-anchor-version-refresh、instruction-refresh-v402、sillyspec-progress-flow-fields、ownership-snapshot-slim、unify-change-naming 共 9 个变更；区间含并行会话 2026-12-28 归档的 ownership-snapshot-slim / unify-change-naming——用户明示一并发布）；跑 quick-retired、lint、`npm pack --dry-run`；显式 pathspec 提交并 `sillyspec push`；最后 `npm publish`。零 src 改动。
