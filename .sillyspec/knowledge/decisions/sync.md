# 决策知识 — sync

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-sync-001@v1 2026-11-04-sync-push-chunking——只改客户端推送腿：`src/spec-sync.js` 的单次 `POST /api/changes/-/spec-sync`（整批 ops 一个请求、30s
状态：implemented
变更：2026-11-04-sync-push-chunking
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-04-sync-push-chunking/design.md
文件：src/spec-sync.js, test/sync-push-chunking.test.mjs
最近确认：88a36bbcc3e54440923d058ebe153343382de8bb
理由：只改客户端推送腿：`src/spec-sync.js` 的单次 `POST /api/changes/-/spec-sync`（整批 ops 一个请求、30s 单请求预算写死）改为**双约束切块顺序推送**——新增纯函数 `chunkOpsForPush` 按「块内 op 数（默认 128）+ base64 字节粗估和（默认 2MB）」切块，逐块独立 POST，全部块落地后把各块响应合并成单批等价形状交给既有冲突/墓碑/成功处理路径（下游零改动）。推送单请求预算经 `SILLYSPEC_SPEC_SYNC_PUSH_TIMEOUT_MS` 可调（默认 30s 不变），块尺寸经 `SILLYSPEC_SPEC_SYNC_CHUNK_OPS` / `SILLYSPEC_SPEC_SYNC_CHUNK_BYTES` 可调（conventions：机制先落缺省，env 只作调优，缺省小批量一块直发零回归）。 为什么是这个方案：生产实证（multi-agent-platform 工作区）spec 文件树同步 15 天零落地——单批 2436 ops/45.7MB（base64 后 ~60MB）在「客户端单请求 30s 掐线 + 服务端 apply 16-34s」双超下 best-effort 重试永不收敛。分批后每块上传+服务端处理都在预算内；已落地块推进服务器清单（spec_version bump），失败即停，下一轮 diff 以刷新后的清单为锚、已落地路径自动出 diff——**断点续传免费获得，无需客户端记账**。服务器端 apply_ops 单事务语义按块天然保持（块=事务单元），不动服务端。

## D-sync-002@v1 2026-11-07-sync-proposed-no-revive——「候选复活」缺陷：平台知识页 merge/reject 待审候选后，服务器侧软删（manifest 行 exists=false、不置墓碑）；本地 `knowl
状态：implemented
变更：2026-11-07-sync-proposed-no-revive
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-07-sync-proposed-no-revive/design.md
文件：src/spec-sync.js, test/spec-sync-proposed-no-revive.test.mjs
最近确认：a943bcc7e7ea26dd57041c0a51c158ce3145677a
理由：「候选复活」缺陷：平台知识页 merge/reject 待审候选后，服务器侧软删（manifest 行 exists=false、不置墓碑）；本地 `knowledge/proposed/` 残留文件在下次 spec-sync 按「本地有服务器无 → add」规则（src/spec-sync.js:358）推回平台，走平台 service.py 复活分支落盘（2026-11-07 平台侧子代理核查实证）——审核成果被下次同步冲掉。修复走 CLI 侧窄化拦截：`computeSpecOps` 的 add 生成处，对 `knowledge/proposed/` 前缀且服务器 manifest 该行 `exists === false`（平台处置过的唯一可信证据——软删行在场）的本地文件跳过 add；`syncSpecTree` 调用后检测此类残留并自动删除本地文件+一行提示。选 CLI 侧而非平台侧置墓碑：平台侧改 merge/reject 置 `platform_deleted` 墓碑会改变跨端删除语义（墓碑目前仅「平台删除变更目录」专用），影响面大；CLI 侧按路径前缀+软删行证据窄化判定，不动全局「本地为真相源」规则。

## D-sync-003@v1 2026-11-08-hindsight-tasks-ratio-retire——单点退役判定通路：`src/route-hindsight.js` 的 `HINDSIGHT_THRESHOLDS` 删除 `tasksRewriteRatio
状态：implemented
变更：2026-11-08-hindsight-tasks-ratio-retire
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-08-hindsight-tasks-ratio-retire/design.md
文件：src/route-hindsight.js, test/flow-clarity-probe.test.mjs, test/prestage-consent-gate.test.mjs, test/route-hindsight.test.mjs
最近确认：2850892edcca44a141b08720646a19a96ba714b5
理由：单点退役判定通路：`src/route-hindsight.js` 的 `HINDSIGHT_THRESHOLDS` 删除 `tasksRewriteRatio` 键、`markHindsight` 删除该路超阈判定与 reasons 拼装；`computeHindsightMetrics` 的 tasks 改写比**计算保留**（观测面，D-003 自校准回路未来重定阈的依据）。flow.js 侧零改动——收口接线（flow.js:3025）与同意门渲染读的都是 markHindsight 产物与标记文件，判定退役后正常变更不再落标记，门自然不再被误拦。 选判定退役而非调阈值/删种子/降 advisory 的理由：现行种子形态（2026-10-07-thin-tasks-v3：成功标准逐条转写，验收句≠实现步骤）下正常改写与需求不清的改写不可区分——阈值无论调到多少都无法分离信号与噪音（0.875/0.8 的两次误报即实证）；种子回退破坏 v3「任务面归你」契约；降 advisory 留误报噪音仍污染提示面。design 改写比（种子=四问钉死模板，真需求不清会大改）/盲维/实测失败三路信号不受影响，保留。

## D-sync-004@v1 2026-11-15-sentinel-evidence-channel——哨兵（detectFakeCheckCompletion，src/sentinel-assertions.js）的 review 证据通道是死代码：listRe
状态：implemented
变更：2026-11-15-sentinel-evidence-channel
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-15-sentinel-evidence-channel/design.md
文件：src/sentinel-assertions.js, test/sentinel-unified-evidence.test.mjs
最近确认：1058bb4d523b67fdd558ff52fbf33a7ba9c9c7d4
理由：哨兵（detectFakeCheckCompletion，src/sentinel-assertions.js）的 review 证据通道是死代码：listReviewEvidence（:49-70）扫描 `join(dirname(changeDir), '.runtime', 'execute-runs')` = `.sillyspec/changes/.runtime/execute-runs`——错位一级目录，真实产物在 `.sillyspec/.runtime/execute-runs/`（specBase/.runtime，实测在场），该通道从未命中过（完整流程也一直只靠 commit token 过门——上游 2026-11-14-scan-incremental 的 wt-commit 每笔带 task-NN 正因此）。轻量变更（flow 道）更无 execute-runs，唯一通道=commit token，而 .sillyspec-gitignored 仓的勾选留档不可入库——结构性依赖提交消息带 token，忘带即卡死（2026-11-15-scan-audit-domain 实证三次确认卡超时）。 修复两刀（都在 src/sentinel-assertions.js）：①路径修正 `dirname(dirname(changeDir))`（变更目录的父级 changes 的父级=specBase）——复活 execute 通道（完整流程受益）；②detectFakeCheckCompletion 增第三通道：变更目录下 review.json（轻量道收口评审产物）文本含 task id 即认——轻量道不再单独依赖 commit token。

## D-sync-005@v1 2026-11-28-spec-downstream-write-arbitration——实证病灶（2026-11-28 multi-agent-platform）：decisions.md 被旧副本覆盖、一分钟后又变回，双向抖动。
状态：implemented
变更：2026-11-28-spec-downstream-write-arbitration
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-spec-downstream-write-arbitration/design.md
文件：src/index.js, src/spec-sync-guard.js, src/sync.js, test/pull-spec-bundle-resurrect-guard.test.mjs, test/spec-downstream-arbitration.test.mjs
最近确认：e6c2673cd827bcfdcde602607c4fbf59d2607574
理由：实证病灶（2026-11-28 multi-agent-platform）：decisions.md 被旧副本覆盖、一分钟后又变回，双向抖动。调研确认下行写点五处，其中两处缺「本地改动保护」：`resolve --take-platform`（`src/sync.js:2057 _takePlatformSpecPaths`，冲突提示直接引导执行，逐文件裸 `writeFileSync` 且随后把基线刷成服务器 hash——本地改动就此被标记成已同步、彻底丢失）、`pull --spec`（整树 rm+解包，只有 --force 门槛与 resurrect 抑制，无本地改动判定）。daemon 侧 `pullSpecBundle` 已有 D-008 回灌闸，但其 mtime 判定在 git 操作后失真、门控只数 daemon 会话（另一 CLI 窗口的编辑不算）——本次先补 CLI 两处，daemon 侧 hash 化单列。 改法：新增统一仲裁纯函数 `shouldKeepLocal(localPath, baseHashes, force)`——读本地内容算 sha256，与同步基线 `spec-sync-base.json` 中该路径 hash 比对：基线有且不同 = 本地改过 → 保留；基线有且相同 = 本地未改 → 可覆盖；基线缺失 = 保守保留（首次同步/损坏时不赌）。仲裁只做「跳过 + 告警 + 审计」，不改写用户内容；`--force` 全旁路（用户显式裁决优先）。被保留路径不写新基线值，防止「保留却被记成已同步」。

## D-sync-006@v1 2026-11-28-spec-sync-guard-dead-exports——答：`src/spec-sync-guard.js` 的 `SPEC_SYNC_BASE_FILENAME` / `hashFileContent` 只在本模块
状态：implemented
变更：2026-11-28-spec-sync-guard-dead-exports
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-spec-sync-guard-dead-exports/design.md
文件：src/spec-sync-guard.js
最近确认：c8d156930188f059c5b20f32a008f8f436c89016
理由：答：`src/spec-sync-guard.js` 的 `SPEC_SYNC_BASE_FILENAME` / `hashFileContent` 只在本模块内使用（`readBaseHashes`、`shouldKeepLocal`、default 聚合），`src`/`test` 其余文件零引用；`test/check-syntax.mjs` 的 22e-b 死码判据按文本引用检查，default export 聚合不算引用，因此 lint 恒红。修法：去掉两个符号的 `export` 关键字，降级为模块私有；保留 default 聚合与内部调用（零行为变化），不扩大到「让 sync.js 共享常量」的跨文件重构。

## D-sync-007@v1 2026-11-30-spec-sync-delete-baseline-guard——在生成层（`computeSpecOps`）给 delete 加基线证据：函数新增可选第三参 `baseHashes`（`readBaseSnapshot` 的
状态：implemented
变更：2026-11-30-spec-sync-delete-baseline-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-spec-sync-delete-baseline-guard/design.md
文件：src/spec-sync.js, test/platform-spec-sync-incremental.test.mjs, test/spec-sync-delete-baseline-guard.test.mjs, test/spec-tree-sync-conflict-decouple.test.mjs
最近确认：278227a7bf97124abcfbd59ff3b12904256d11d6
理由：在生成层（`computeSpecOps`）给 delete 加基线证据：函数新增可选第三参 `baseHashes`（`readBaseSnapshot` 的产物，`{ [path]: hash } | null`）。delete 分支仅在 `Object.prototype.hasOwnProperty.call(baseHashes, p)` 时生成；`UPLOAD_EXCLUDE_FILENAMES`（`local.yaml`）例外照常删除，保留清服务器 token 存量语义。调用点 `syncSpecTreeImpl` 把 `readBaseSnapshot` 上移到 `computeSpecOps` 之前并透传，删除原先在其后的重复读取。 不把守卫放进 `dropFollowServerUpdates`/`filterStaleUpdates`：那两个过滤器是「防旧副本回推」，只在 `!opts.forcePush` 时生效；而「本地从未见过该路径」在 forcePush 下同样不构成删除证据，守卫必须对 forcePush 一并生效，且职责上属于「生成证据」而非「回推过滤」。

## D-sync-008@v1 2026-11-30-sync-localdirty-null-base——`src/sync.js` pull 的 `localDirty` 由 `localLastModified && localLastSynced && loc
状态：implemented
变更：2026-11-30-sync-localdirty-null-base
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-sync-localdirty-null-base/design.md
文件：src/sync.js, test/platform-sync-base-ts-advance.test.mjs, test/platform-sync-trigger-pull.test.mjs, test/sync-pull-null-base-dirty.test.mjs
最近确认：ad33c1d8c490105dbefd28e9cf98d40551018f87
理由：`src/sync.js` pull 的 `localDirty` 由 `localLastModified && localLastSynced && localLastModified > localLastSynced` 改为 `localLastModified && (!localLastSynced || localLastModified > localLastSynced)`。语义：本地有推进记录即为脏（脏度只回答「本地改过没有」，不要求「曾经同步过」）。从未成功推送的变更（`last_synced_platform_ts` NULL）从此走冲突/跳过路径，而不是被自动 pull 的 `pm.import` 重建六表（已完成步骤翻 pending、审批清空）。`db.js` v8 迁移「刷 last_local_modified_ts 否则 pull 见本地无脏度静默 import」的意图由此真正生效。

## D-sync-009@v1 2026-11-30-sentinel-evidence-scope——`detectFakeCheckCompletion` 增加变更归属：`changeName = opts.changeName || basename(cha
状态：implemented
变更：2026-11-30-sentinel-evidence-scope
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-sentinel-evidence-scope/design.md
文件：src/sentinel-assertions.js, test/sentinel-evidence-scope.test.mjs
最近确认：5b5e0ff7ce66d9d78bff113759a823ddfb3c70aa
理由：`detectFakeCheckCompletion` 增加变更归属：`changeName = opts.changeName || basename(changeDir)`（无 changeDir/无注入时保持旧行为，存量测试与调用零回归）。`taskTokenRe` 加左边界 `(?:^|[^A-Za-z0-9_-])task-NN(?!\d)`；提交证据按 `commitAttributableTo`：消息显式点名日期式变更名（YYYY-MM-DD-xxx）时名单须含本变更，未点名的旧式匿名提交保持兼容（横幅既有 token 契约不失效）。`listReviewEvidence` 按 run 的 `change` 戳过滤：读 `<specBase>/.runtime/execute-runs/<run>/change`，戳存在且 ≠ changeName → 排除；无戳（旧 run/测试夹具）保留。

## D-sync-010@v1 2026-11-30-final-sync-budget——`final-sync.js` 新增 `FINAL_SYNC_VERIFY_BUDGET_MS=45_000` 与 `withBudget(fn, ms)`（A
状态：implemented
变更：2026-11-30-final-sync-budget
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-final-sync-budget/design.md
文件：src/final-sync.js, test/final-sync-budget.test.mjs
最近确认：dab1e0fb4435f503ab63169b392e75efe72a12c1
理由：`final-sync.js` 新增 `FINAL_SYNC_VERIFY_BUDGET_MS=45_000` 与 `withBudget(fn, ms)`（AbortController + Promise.race，超时 reject）；`consumeFinalSyncMarkers` 的验证性同步改 `withBudget((sig) => syncImpl(m.change, sig), budget)`，默认 syncImpl 把 signal 传入 `sync()`；budget 可由 `opts.verifyBudgetMs` 覆盖（测试用）。超预算走原 catch → 失败 → 🚨 补报 + 清 marker，语义与「同步失败」一致。

## D-sync-011@v1 2026-11-30-failsoft-undef-fixes——2026-11-30 全仓审计（ESLint 机械扫描 + 主控逐条读码核验）确认 6 处同族缺陷：1 处 `const` 回归（`65a0dd05` 修 `-
状态：implemented
变更：2026-11-30-failsoft-undef-fixes
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-failsoft-undef-fixes/design.md
文件：src/commit-guard.js, src/index.js, src/run/command.js, src/run/complete-handlers.js, src/sync-noise.js, src/verify-postcheck.js, test/auto-done-no-output.test.mjs, test/sync-noise-bind-root.test.mjs
最近确认：aa1ebadbc69e9de91797350136d6e41f4a6be645
理由：2026-11-30 全仓审计（ESLint 机械扫描 + 主控逐条读码核验）确认 6 处同族缺陷：1 处 `const` 回归（`65a0dd05` 修 `--output --done` 污染时把 `outputText` 改成 const，未同步下方 `:2236` 的合成分支赋值 → `run auto --done` 省略 `--output` 必抛 TypeError）；4 处未声明标识符被 fail-soft catch 吞成静默降级/死功能（`appendFileSync`/`existsSync`/`sb`/`cwd`）；1 处 `commit-guard.js` stdio 键重复残留（无功能影响）。全部按最小修法：const→let、导入补齐、标识符改为函数签名内正确变量（`specBase`/`dir`）、删重复行。不改任何门禁语义、不改 catch 结构——修的是「不该进 catch 的 ReferenceError」，不是「catch 太宽」。

## D-sync-012@v1 2026-12-10-archive-dir-tombstone-fallback——在 `src/sync.js` 的 `SyncManager.sync()` 中，`progressData === null`（DB 行缺失）分支现有逻辑是：
状态：implemented
变更：2026-12-10-archive-dir-tombstone-fallback
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-10-archive-dir-tombstone-fallback/design.md
文件：src/sync.js, test/deleted-ledger.test.mjs
最近确认：3c025461318656f87b4930809fa8064cda8b5382
理由：在 `src/sync.js` 的 `SyncManager.sync()` 中，`progressData === null`（DB 行缺失）分支现有逻辑是：先查删除台账，命中终态则 `_pushLedgerTombstone` 补推；未命中即报「变更无进度数据」。本变更在台账未命中与报错之间插入一层兜底：检查 `<specBase>/changes/archive/<名>/` 目录是否在场（quick 会话沿用既有豁免），在场则用目录 birthtime/mtime 构造 `{name, status:'archived', at}` 推断记录，补写删除台账后复用 `_pushLedgerTombstone` 推送。补写台账使后续调用直接命中台账分支，避免重复推断。选此方案是因为目录存在性是本地最可靠的归档事实信号，且复用既有墓碑推送路径，零新增端点契约。

## D-sync-013@v1 时间线重复记录修法——写入层按跳去重 + 展示层同窗口合并
状态：implemented
变更：2026-12-21-micro-flow-protocol
原编号：D-010@v1
锚点：src/watcher.js:427
最近确认：8ca89649
理由：我的判断（用户 2026-12-21「同意…原独立评审意见的处置方向」整体认可后 confirmed）：双保险——写入层 `watcher` 落事件前读最新事件流，已有同跳（`checked N→M`）且 `source: 'task-tick'` 的事件则不再发采样事件；展示层 `renderTimeline` 对同窗口（≤5s）同跳 task-done 事件按 source 优先（task-tick 精确事件优先）合并渲染。
故障面：watcher 重启后重读旧快照——按 from→to 跳判重而非仅时间窗
退役判据：无

## D-sync-0q3eson2@v1 2026-12-29-spec-sync-scope-and-adaptive-timeout——2026-12-29 生产取证（multi-agent-platform 工作区，daemon.log + 云端 slow.request 日志 + 本地 10
状态：implemented
变更：2026-12-29-spec-sync-scope-and-adaptive-timeout
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-29-spec-sync-scope-and-adaptive-timeout/design.md
文件：src/spec-sync.js, test/spec-sync-change-scope.test.mjs, test/sync-push-adaptive-timeout.test.mjs
最近确认：602285830c13ddb6c9ffa20dfe05dc0cc79c87c5
理由：2026-12-29 生产取证（multi-agent-platform 工作区，daemon.log + 云端 slow.request 日志 + 本地 10MB 上传探针）：用户机器持久化环境变量 `SILLYSPEC_SPEC_SYNC_PUSH_TIMEOUT_MS=90000` 把 `resolvePushTimeoutMs` 的按块字节自适应预算压成 90s；当天新归档的 `changes/archive/<另一个变更>/change.patch` 27MB（base64 后约 35MB）作为单个 op 上传实测需 153s → 每次 `platform sync` 都在 90s 被客户端 AbortSignal 掐断（服务端记 400），全树 73 ops 积压卡死 30 分钟；且 `platform sync --change <名>` 的 spec 树同步实际走全树 diff（`syncSpecTree` 的 `changeName` 只用于日志/冲突归因），一个变更的同步会被其它变更的巨大文件拖死。 改法（全部集中在 `src/spec-sync.js`，零新增文件）： 1. **env 只当预算下限**：`resolvePushTimeoutMs(chunkBytes)` 的合法 env 值从「绝对覆盖」改为 `max(env, 自适应值)`——自适应公式不变（`max(30s, 15s + chunkBytes÷32KB/s)`），纯无参调用仍 30s；不再允许旧 env（如 90000）把巨型块的时间预算压低到算出来的需要量以下。 2. **changeName 范围过滤**：`syncSpecTreeImpl` 在 `computeSpecOps` / `dropFollowServerUpdates` / `filterStaleUpdates` 之后、`ops.length===0` 早退之前，若 `changeName` 非空，仅保留「该变更自有目录（`changes/<名>/...` 与 `changes/archive/<名>/...`）」+「非 `changes/` 顶层的共享路径（knowledge/docs/quicklog/…）」的 ops；其它变更目录的 ops 丢弃。`changeName=null` 的全树入口（`platform sync` 不带 `--change`）行为不变。 3. **测试**：新增 `test/spec-sync-change-scope.test.mjs`（范围过滤 + 全树不滤），并在 `test/sync-push-adaptive-timeout.test.mjs` 增加「env 压不低超大块自适应」断言（既有断言不弱化）。

## D-cli-entry-2o125aqk@v1 方案选择——阶梯文案统一 + 全流程选道留痕 + 前门弱提示·事后强信号·单源分发（方案 B）
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-001@v1
锚点：src/flow.js:1337
最近确认：4af98da0
理由：用户选方案 B：三层齐修——①文案阶梯重排（micro 前置、去「默认快道」标签、补流程足够性判断维度与禁止单独理由清单）；②routing 全流程留痕（复用 flow-state.routing 推广到 thin/full/adopt，--route-basis 全流程可选参数，非 micro 自动选道 stderr 一行弱提示不阻断，decided_by: user 收紧须有用户原话，升档 reasons 落盘，adopt 支持 --micro 收编）；③防绕过走前门弱提示 + 事后强信号（route-hindsight 增加 thin-but-micro-shaped 确定性信号，下一变更同意门点名）——与 D-unmapped-190@v1「前门弱盘问＋事后强信号」同构；④选道规则单源在工具仓，平台纪律段/档案/心跳投影/前端展示同步单源口径。
复潮条件：无（用户选定）

## D-cli-entry-2pxxyuev@v2 micro 事后信号仅留痕提醒统计，不进同意门（tier: thin 互斥假设修正）
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-003@v2
锚点：src/route-hindsight.js:249
最近确认：4af98da0
理由：用户裁决两点：①事实修正——真实 Micro 同样是 tier: thin + mode: micro，v1 以 tier=thin 做互斥假设错误（会把当前 micro 变更误标）；判定必须显式排除：当前 Micro（mode: micro 在场）、曾经 Micro 后升档（escalated_from_micro 非空）、用户显式指定流程（decided_by: user 两通道）、routing: manual 仓、缺失可靠证据（patch unavailable / 冻结面不可解析）、旧协议无法可靠判定（routing 块缺失的存量变更）。②处置降级——新增 micro 事后信号仅留痕、提醒和统计，MUST NOT 通过 exit 2 阻断下一无关变更；既有 Brainstorm 同意门行为保持不变。提醒形态：下一次 flow start 时 stderr 一行（不阻断，带变更名归属，reminded_at 一次性）；读取侧按 reasons 分流——仅含 thin-but-micro-shaped 走提醒路径，含 brainstorm 类 reasons 走既有 exit 2 门（混合历史标记 brainstorm 类优先，micro 提醒并入点名文案）。
supersedes：D-003@v1

## D-cli-entry-5272xoqe@v1 hindsight 消费路径乐观并发——reminded_at 更新不得覆盖并行会话新标记
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-011@v1
锚点：src/route-hindsight.js:252
最近确认：4af98da0
理由：用户裁决补齐：既有 writeAtomicSync 只防撕裂不防丢失更新——标记写入（markRoutingHindsight）与提醒消费（reminded_at 更新）同为 read-判-write 序列，MUST 加乐观并发保护：写前重读比对（内容或 mtime），读写间隙槽位被并行会话改写（典型：micro 提醒消费间隙并行会话写入新 brainstorm 标记）则放弃本次 reminded_at 更新（保 brainstorm 标记，下次 flow start 重新提醒）；读、判定、合并（同变更双信号 reasons 合并）、消费四步全序列按此口径。增加确定性并发回归与混合标记回归；复用现有并发治理能力（writeAtomicSync + 既有 CAS/比对先例），不新增锁机制。

## D-sync-0ld8gaiw@v1 T4 代码面限定工具仓 CLI 客户端，服务端与 Daemon 归 P2
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-002@v1
锚点：src/spec-sync-client.js:1
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：T4 只改工具仓 sillyspec 的 CLI 客户端同步面（src/spec-sync.js、src/spec-sync-guard.js、src/sync.js 及 CLI 入口/测试）；平台仓服务端仲裁与 Daemon 侧归 P2（P2 同时产出交 T4 的 sync-strict-write-protocol 协议与样本）。

## D-sync-41579mn3@v1 T4 依赖 P2 交付与协议样本，设计期可先行但不得消费 v1-draft
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-003@v1
锚点：src/spec-sync-client.js:1
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：按父包约束 T4 的 execute 等 P2 服务端语义实际落地（delivered）并取得 sync-strict-write-protocol 协议样本；本会话仅推进 brainstorm/plan，设计必须声明协议适配缝（客户端只依赖 P2 协议结构，样本到齐后对齐），不得把 v1-draft 草案当消费基线。

## D-sync-0mlgckwu@v1 三层版本语义与 base_hash / FileOp.hash 分列（沿用旧总纲 D-003@v1 / D-004@v2）
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-004@v1
锚点：src/spec-sync-client.js:1
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：沿用旧总纲：文件 ops 用服务端版本号（base_version 乐观锁）+ 共同基线摘要 base_hash（客户端编辑所基于的既有文件内容 SHA-256，取自服务器 manifest 的 files[path].hash）；FileOp.hash 是待写入新内容哈希，与 base_hash 独立不得混用；进度上行用 base_ts + 服务端修订号；不得以时间戳或最大阶段自动合并。

## D-sync-442qg5y1@v1 最后确认基线独立于本地改动快照，远端清单仅用于比较
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-005@v1
锚点：src/spec-sync.js:629
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：我的判断：现有 spec-sync-base.json 存的是「上次成功同步时刻的本地文件 hash 全集」（src/spec-sync.js:629-648，local-at-last-sync 语义，仅供本地是否改动的判据），不是「最后确认基线」。最后确认基线 MUST 是逐路径 {hash, version} 且只按服务端逐项回执前移的持久化状态（可恢复共同基线：冲突或离线后仍能据此判定双方相对共同基线的改动）；远端清单仅用于比较（diff 锚），MUST NOT 直接推进本地最后确认基线。

## D-sync-1dwehtf9@v1 差异计算不冒领——op 生成必须有本地或基线证据
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-006@v1
锚点：src/spec-sync.js:364
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：我的判断：任何 op 必须有证据——add 仅本地有且服务器无（平台已审软删候选除外）；delete 仅基线显式含该路径（本机确已删除证据；local.yaml 排除残留例外）；update 仅本地内容相对基线真改动（本地未改动的他端推进为 follower，不生成 op）；rename 仅服务器旧路径有、本地新路径有且 hash 相同；远端清单只作比较锚，不得把他人推进算作本机待推或已确认。

## D-sync-50025flb@v1 强校验开关默认关闭且旧端/旧响应兼容降级
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-007@v1
锚点：src/spec-sync.js:1041
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：沿用旧总纲 D-004@v2 与 P2 已确认方向：强校验按工作区粒度开关、默认关闭；关闭时现有 last-writer-wins 与缺 base_ts 行为逐字不变。我的判断：新客户端对不返回逐项回执的旧平台响应必须降级到现有整批结果语义（不因缺字段崩或误前移基线），旧客户端对接新服务端保持可读兼容。

## D-sync-1xt70q2e@v1 实现方案选 A——独立客户端状态机 + 协议适配层
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-009@v1
锚点：src/spec-sync-client.js:1
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：用户在方案选择轮选定方案 A（推荐）：新增独立客户端模块承载「确认基线存储 + 证据判定 + 逐项回执应用 + 分叉状态」，syncSpecTree 保留编排与网络/护栏，P2 协议经 adapter 映射，旧服务端响应降级整批语义。理由：现有路径 src/spec-sync.js:364/:629/:1165 把本地改动判定与确认回执耦合，独立状态机可隔离新增量、可单测、旧行为路径不动且回滚面小。
故障面：双基线并行窗口内读取错位；adapter 与 P2 协议字段漂移
退役判据：P2 协议与客户端状态机完全收敛且无旧服务端响应形态时，可把 adapter 并入编排层简化

## D-sync-3nai2667@v1 落选方案 B——原地改造 spec-sync.js
状态：rejected
变更：2026-12-28-mm-t4-sync-client
原编号：D-010@v1
锚点：src/spec-sync.js:364
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：方案 B（原地改造 spec-sync.js 与 spec-sync-base.json 双语义）落选。
否决理由：1293 行巨模块继续膨胀；本地改动快照与确认基线两种语义混存于同一文件易混淆；既有 spec-sync 测试回归面大
复潮条件：若新增独立模块无法接入现有 module-map / 测试约束硬性阻断方案 A，或改动面要求压到单文件以下

## D-sync-09m11dz4@v1 落选方案 C——离线 Outbox 队列
状态：rejected
变更：2026-12-28-mm-t4-sync-client
原编号：D-011@v1
锚点：src/spec-sync.js:364
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：方案 C（所有本地写入口接 outbox 队列并按 ack drain）落选。
否决理由：改造面最大（需接入大量 .sillyspec 写入口，漏接即丢 op），与现行「树 diff 为真相」同步架构冲突，队列与树双真相易漂移
复潮条件：若未来要求真正的离线写入队列语义（本地变更在无树状态时也可排队），或 tree-diff 架构被整体替换

## D-sync-5sme1r9t@v1 Design Grill 修正——损坏确认基线留证备份后可覆写续用
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-012@v1
锚点：src/spec-sync-client.js:1
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：不矛盾但需明确时序：损坏时本次返回 valid:false 走 legacy 路径且不即时改写；下次成功同步写入新基线前，先把损坏原文 best-effort 复制到 `.runtime/temp/spec-sync-confirmed-baseline.corrupt-<ts>.json` 留证，再由 saveConfirmedBaseline 原子覆写（避免永久滞留 legacy）。

## D-sync-0hzoetfi@v1 Design Grill 修正——护栏/runtime-paths/take-platform 来源/冲突映射/下载断言口径
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-013@v1
锚点：src/spec-sync.js:376
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：① computeClientOps 复制两道 fail-closed 护栏（空树/`changes/` 整删，src/spec-sync.js:376-398）；② 新状态文件登记入 runtime-paths.js 的 RUNTIME_STATE_SINGLETONS，损坏备份入 TEMP_PATTERNS；③ take-platform 的确认条目 hash 取落盘内容哈希、version 优先取冲突记录 server_versions[path] 缺失记 null 由 manifest 比较补全；④ 冲突记录沿用既有 server_versions，追加 common_baseline/local_hashes/server_hashes 映射，单条 buildConflictEntry 按 path 聚合；⑤ 「下载」验收=remote-only follower/both-same 收敛/take-platform 基线前移，不新增 spec-sync 写盘下载路径。

## D-sync-66imjypz@v1 task-01 P2 严格写协议样本字段对照——协议 seam 映射确认与差异登记
状态：implemented
变更：2026-12-28-mm-t4-sync-client
原编号：D-014@v1
锚点：src/spec-sync-client.js:1
最近确认：81390e503a4715047984ff05077e3c279b37cef8
理由：P2 已于 2027-01-01 delivered（平台仓 .sillyspec/changes/2026-12-28-mm-p2-sync-arbitration/master-ownership.json roundState=delivered，协议与四类样本落于平台仓 commit 33139236f docs/contracts/spec-sync-strict-write-protocol.md 与 docs/contracts/samples/strict/）。字段逐项对照：① 请求侧 FileOp：样本 update 带 op/path/hash/base_hash/content/base_version（+mtime 可选）——与内部 FileOp 一致（base_hash=编辑所基于既有内容 SHA-256 与 FileOp.hash=待写入新内容哈希分列）；delete 带 op/path/base_version（无 hash/base_hash）；rename 带 op/path/new_path/base_version（样本 base_hash=null）；add 带 op/path/hash/content/base_version=0。② 请求侧 chunk 元：body.operation_id（每块唯一、同块重试复用）+ change_dirs 可选；X-SillySpec-Sync-Lease 头（<lease_id>:<generation>，客户端透传、本变更不主动取租约，归 P2/Daemon）。③ 响应侧逐项冲突：conflicts[] 项字段 path/op/conflict_id/reason/base_version/server_version/base_hash/client_hash/server_hash/next_action——映射为 NormalizedReceipt.items[] 的 status='conflict'（client_hash→item.hash、base_hash、server_hash、server_version→item.version、reason）；conflicts 空列表不序列化。④ 响应侧成功项：样本无逐项 items[] 数组（差异点），由 parseReceipt 从 applied_ops/skipped_conflict/skipped_tombstone 存在性判定新协议 + 以 sentOps 为基：不在 conflicts[] 且不在 platform_deleted 的 op 视为 confirmed（version 取 new_versions[path] 或 server_versions[path]，无则 null 后续 reconcile 补）；platform_deleted 路径 → rejected（reason=platform_deleted）。⑤ 旧响应（无 applied_ops/skipped_*/conflicts 三件套）→ parseReceipt 返回 null，legacyReceipt 降级：无 conflict 全部 confirmed（version 取 new_versions[path] 或 null）；conflict=true 时 server_versions 键路径标 conflict、platform_deleted 标 rejected、其余 confirmed。⑥ 错误形态：进度通道 409 字段/租约三态属 P2 服务端与 Daemon 范围，T4 只消费文件 ops 通道响应（旧 409/新 conflicts[]）。⑦ 样本 status 标 v1-draft（未锁定）——P2 交付版本即消费基线，字段以本表为 seam 唯一映射点（toProtocolPayload/parseReceipt/legacyReceipt）。
