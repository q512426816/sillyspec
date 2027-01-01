---
schema_version: 1
doc_type: module-card
module_id: progress
author: qinyi
created_at: 2026-08-16T19:05:00+08:00
updated_at: 2027-01-01T14:00:00+08:00
---

# progress

## 职责

进度域——SQLite 进度库：progress.js facade + progress/ 实现模块族，changes/stages/steps 落库、断点恢复与进度查询的唯一权威（.sillyspec/.runtime/sillyspec.db）。

## 定位

进度恢复管理（W6 重构产物）：`src/progress.js` ProgressManager facade + `src/progress/` 四个职责子模块 + 共享常量。管理项目全局数据与变更级进度（stages / steps / batch_progress），全部状态经 DB（`src/db.js`）持久化到 `.sillyspec/.runtime/sillyspec.db`。对外 ProgressManager API 不变，内部按组 delegate 到子模块（构造注入 pm 引用，组内互调保持 this.X 同 class 语义）。

## 契约摘要

| 文件 | 职责 |
|------|------|
| `src/progress.js` | ProgressManager facade：对外方法全部保留；持久化核心（`_ensureDB`/`read`/`_write`/`_changePath`/`_ensureRuntimeDir`/`_runtimePath`/`readGlobal`）本体留 facade，stage/step/变更注册/一致性检查组方法 delegate 到子模块 |
| `src/progress/stage-machine.js` | 阶段状态机（W6 Step9d）：completeStage/reopen/reset/validate/show/status + 产物校验门 + 下游级联；completeStage 五层（resolve/validate/force/tx/history/print）整体搬迁不拆流水线；overview(cwd) 只读全局总览纯数据（2026-09-02，show 多变更汇总的机器版，供 machine-interface 包装；P2-2-① 起 show 汇总含未决同步冲突 🔴 标红 + overview 透出 pending_conflicts（_listPendingConflicts，与 sync.js listConflictFiles 同前缀同字段，fs-only 不引网络）） |
| `src/progress/step-store.js` | 阶段/步骤/批量进度管理（W6 Step9c）：stages + steps + batch_progress 三表读写（setStage/addStep/updateStep/batch 读写）；纯 SQL + 常量，无 fs/path 依赖 |
| `src/progress/change-registry.js` | 变更注册表（W6 Step9b）：changes 表生命周期——注册/注销/重命名/隔离状态/平台同步戳/审批状态 |
| `src/progress/consistency-doctor.js` | 状态一致性检查与修复（W6 Step9a）：Revision v1 一致性检查 + `--force` 审计日志（`.runtime/audit.log`），doctor 阶段核心实现 |
| `src/progress/shared.js` | 共享常量（W6 Step9）：STAGE_ORDER / MAIN_FLOW_ORDER / VALID_STAGES / STAGE_LABELS / SPEC_DIR_NAME / CURRENT_VERSION / emptyStage，破 facade↔子模块循环引用 |

## 关键逻辑

- 历史迁移：v1/v2 使用 progress.json 文件，v3 起全部迁移至 SQLite；worktree-guard hook 直读 sillyspec.db（gate-status.json 双源已废）
- facade 只留持久化核心 + 子模块装配（`new StageMachine(this)` 等构造注入）；run.js / index.js / hooks 等调用方零感知
- **reopen --done stale 回填需 --confirm（W1，reopen-stale-confirm，2026-08-19）**：`--reopen --from-step N` 后 `--done` 无 `--confirm`：不回填 stale、阶段不完成，指引两条路（带 `--confirm` 回填 / 继续 `--done` 跳过 stale）；带 `--confirm`：回填 stale→completed + audit log（action=reopen-stale-backfill）。全 completed+stale 时 `--done --confirm` 走「首个 stale 拉回完成管线」逃生门。completeStage 存在 stale 步骤时拒绝（`--force` 逃生门，审计含 stale 步骤名）；stale 门位于产物校验门之前（`src/progress/stage-machine.js` ~78-108，`src/run/complete.js` ~303-343）。
- **execute 批量完成 blockedTasks 复核（W2，execute-batch-blocked-tasks，2026-08-19）**：`shouldAutoCheckTask` 加可选 ctx（自动草稿需 changedFiles 非空且实测 diff 非空才勾选）；`detectExecuteBatchFinish` 批量放行前逐 task 复核，blockedTasks（review 缺失或草稿零 diff）阻断批量完成。
- **reopen 轮次锚 `stages.reopen_head`（2026-12-15-autotick-change-attribution D-003/D-004@v1）**：`reopenStage` 把 reopen 时点 `git rev-parse HEAD` 落 stages 表新列 `reopen_head`（非 git 仓 null；`--reset` 整体替换 stageData 随之清空；不进 `serializeForSync` 平台载荷——pull `import()` 重建后已 reopen 变更锚丢失）。消费方：execute 自动代勾窗口 `reopen_head..HEAD`——已 reopen（revision>0）而锚缺失/不可解析/非 HEAD 祖先时停止代勾不降级（旧轮次提交不得进新轮次，`src/run/complete.js resolveAutoTickWindowAnchor`）。**坑：stages 表为固定列，只给 stageData 加属性不落库**——新字段须改四处：`db.js _migrateAddColumn`、read 的 SELECT 列、stageMap 行映射、read 第 6 步组装 `stages[stage]` 的字段白名单、`_write` UPSERT 列与参数（漏任一处即「写了读不到」，实证 reopenHead 在 stageMap 有而组装对象丢）。**第二坑（2026-12-15-autotick-task-identity-hardening）：加列必 bump `DB_SCHEMA_VERSION`**——`init()` 按 `.schema-version` 戳决定是否跑 `_createSchema`（含全部 `_migrateAddColumn`），只加迁移不 bump 则存量库永不执行（本仓主库实证无列）；临时测试库走 `_freshCreate` 必跑 schema 所以测试全绿暴露不了——新列的测试面须含「旧戳存量库重开补列」场景（锁点 test/autotick-task-identity.test.mjs FR-04）。

## 依赖关系

- 内部依赖：src/db.js（DB）、src/fs-atomic.js（writeAtomicSync）、src/stage-contract.js（runValidators 产物校验）、src/task-review.js（summarizeTaskCompletion）
- 外部依赖：fs、path、os（tmpdir）

## 变更索引

见 `progress.changelog.md`——历史条目已迁出；新条目直接追加 sidecar，勿写回本卡。

## getStageCompletedAt（2026-09-08-ir-verify-facts）

新只读访问器：DB stages.completed_at（change-registry 查询 + ProgressManager 委托；无行/读失败 null，调用方走 R-05 fallback）——verify 证据分类核验的 verifyStartAt 基准（execute 行完成时刻）。

## getStageStartedAt（2026-09-10 用户反馈②：evidence mtime 锚点放宽）

同族只读访问器：DB stages.started_at。gates verify 收尾接线改为 `getStageStartedAt('execute') || getStageCompletedAt('execute')`——证据合法产自 execute 或 verify 两窗口，锚「execute 完成时刻」会把 execute 期间产的证据判旧，逼出「先提交则 diff 空、不提交则 mtime 旧」的时序两难（PI 会话实证，只能 missing+豁免收口）。锚 started_at 后 execute/verify 两窗口证据均入窗，变更窗口外的陈旧证据照拦。

## change 所有权（2026-09-14-change-ownership-guards）

changes 表 v6 加 `owner_session` 列（NULL=无主——存量行迁移后任何会话可接管，向后兼容零行为变化；四处 schema 版本 bump 之一，版本口径见 runtime 卡）。owner 读写与判定 API（ProgressManager facade 转发 src/progress/change-registry.js）：

- `getChangeOwner(cwd, changeName)` — 只读容错（无行/未登记/读失败 → null）
- `claimChangeOwner(cwd, changeName, session)` — 认领：行不存在首建即得；他人已持有不覆盖（返回既有 owner，WHERE 守卫 + 单事务串行）；无主行（NULL）认领写入。run 链启动 claim 消费（run/command.js）
- `setChangeOwner(cwd, changeName, session)` — 接管无条件重写 + 同事务刷新 last_active（新 owner 心跳从接管时刻起算，否则接管后立即可被 takeover-stale 抢回）
- `assertChangeOwnership(cwd, changeName, opts)` — 所有权判定纯函数（**读行不写库**，判定与接管写分离，调用方锁内先判后写无 TOCTOU）五分支：`forced`（--takeover）→ takeover-forced 放行 / owner 为空 → no-owner 放行 / owner===selfSession → self 放行（本会话零路径变化）/ 他人且 now−last_active ≥ 心跳窗 → takeover-stale 放行（调用方重写 owner）/ 他人且活跃窗内 → blocked-active-owner 拒绝（结构化字段 owner+lastActive+heartbeatMs 供接线打指引）。last_active 缺失/不可解析按陈旧处理（逃生通道优先，不因时间戳损坏锁死）；心跳即既有 last_active（每次 CLI 写操作刷新），窗缺省 15 分钟（`change-ownership.heartbeat_minutes`，见 setup 卡）
- `resolveSessionIdentity({ flagSession, quickChangeName, cwd, warn })` — 会话标识三级解析（src/progress.js 导出）：`--session` flag > env `SILLYSPEC_SESSION_ID` > quick 会话名（quick-<8hex>，既有 sessionId 机制天然跨进程）> `anon@<host>` 机器级降级 + 一次性教学 warning（进程内 memo + 24h marker 文件双层降频，`.runtime/anon-session-warn.json`）；同机并行不设防是 R-01 明示局限（防线=显式标识铁律 + 归档收口 + --takeover 摩擦）
- `registerChange(cwd, changeName, { ownerSession })` — 首建者获得所有权（INSERT OR IGNORE 语义天然已有值不覆盖）

平台同步投影扩列（D-005@v1）：`serializeForSync` changes 投影加 `owner_session`（NULL=无主随 payload 带出，平台消费端不强制）；`import()` 侧回写容错（payload 含该列才写）。接线点（apply/cleanup/assess/归档/quick 链）归 cli-entry / runtime / worktree 卡登记。

- 2026-09-23-watcher-preview-progress：六读点 authority 保险丝（'cli' OR NULL）+权威 upsert 归章（INSERT/DO UPDATE 显式 'cli'）+serializeForSync 权威视图渲染（watcher 行按 pending CASE 投影，载荷逐字节一致 D-007）+readPreviewProgress 导出。测试锚 test/preview-migration / preview-gate-isolation。

## 跨仓 spec 根守卫（2026-12-01-knowledge-backflow-guard）

`resolvePlatformSpecDir` pointer 分支末尾（realpath 坍缩后）调 `guardCrossRepoSpecRoot(cwd, specRoot, pointerPath)`（导出，run/command.js 恢复链同源复用）：解析出的 specRoot 的 git 根与 cwd 的 git 根均存在且不同 → 默认抛 `CrossRepoSpecRootError`（继承 `PointerUnreachableError` 不覆写 name，顶层 catch 按 name 渲染 exit 1，message 含两仓路径 + junction 核对 / `platform pointer --cleanup` / 逃生阀三项指引）；env `SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT` ∈ {1,true,yes}（`crossRepoEscapeHatchOn`，大小写不敏感）降为 2026-11-04 版 warn 文案逐字放行。同仓 / 任一侧无 .git（裸快照）/ 显式 `--spec-dir` 三形态零告警零阻断。守卫函数内自 realpath：runCommand 回填的是 daemon junction 路径（`~/.sillyhub/daemon/specs/<wsId>`），`gitRootOf` 沿其向上不穿透 junction 恒 null → 不自 realpath 则静默放行（2026-12-01 真实错绑 E2E 实证）。supersede 2026-11-04-junction-guard-rename-content D-001@v1「只告警不阻断」：warn 的消费者是 agent 会话，agent 不会停下裁决；11-02～11-04 跨工作区污染事故（daemon 分身清理后 junction 还原错仓，平台仓 4 个变更写入 sillyspec 仓）为实证。测试 test/junction-guard-rename-content.test.mjs T1/T1a/T1b/T1c/T1d。

## 最小充分流程选道（2026-12-29-minimum-sufficient-routing）

- `serializeForSync` 旁读 flow-state，投影只增 `routing` / `mode` / `escalate_reasons` 字段（fail-soft，旧字段不变）。

## 变更级修订号 CAS（2026-12-28-mm-t2-progress-cas T2 / D-003@v1 / D-008@v1）

- **列**：`changes.revision INTEGER NOT NULL DEFAULT 0`（变更级单调修订号——CAS 版本锚；独立于 `stages.revision` 的 reopen 计数语义，不得混用）。`DB_SCHEMA_VERSION` 9→10；加列四处一并改（R-01）：`_createSchema` DDL / `_migrateAddColumn('changes','revision','INTEGER NOT NULL DEFAULT 0')` / `read()` SELECT / `_writeImpl` 映射。存量旧行回填 0 =「无版本」按 0 参与 CAS（写路径 `COALESCE(revision, 0)` 兜底历史 NULL）。`serializeForSync` **不输出** revision；`import()` 事务内无条件 bump、不消费 payload 载入的 revision。
- **读**：`read()` 整段包进 `db.transaction` 读事务（同一个一致性快照读 6 段 SELECT + changes.revision），返回对象新增 `revision` 字段（向后兼容）。`readWithRevision(cwd, changeName) -> { progress, revision } | null`——三态可区分（D-006@v1）：缺行 → `null`；读失败 → 抛错（fail-closed，不得伪造版本 0）；无版本存量 → `{ progress, revision: 0 }`。
- **写门**：`writeWithRevision(cwd, changeName, expectedRevision, mutateFn)`——同一短事务内先 `SELECT id FROM changes WHERE name=?`（缺行 → `{ok:false, reason:'missing_row'}`）→ 条件更新 `UPDATE changes SET revision = COALESCE(revision,0) + 1, last_active = ? WHERE name = ? AND COALESCE(revision,0) = ?` → 未命中抛 `CasRevisionConflictError` 令整笔 ROLLBACK（子表 stages/steps/approvals/batch **一行不写**）→ 命中才调 `mutateFn(sqlDb, changeId)`（只准同步 SQL；长测试/评审/网络/备份留在事务外，D-007@v1）→ 返回 `{ ok:true, revision }`（新修订号）。外层捕获哨兵转 `{ok:false, reason:'revision_conflict', expectedRevision, currentRevision}`（不抛错）；其它异常 fail-closed 上抛。冲突必须留证据（expectedRevision/currentRevision），重读后按规则重算，禁止盲目重放外部副作用。
- **既有写入口**：`_write(cwd, data, changeName, { expectedRevision }?)` 增可选第 4 参——无条件分支 `revision = COALESCE(revision,0)+1` 并返回 `{ok:true, revision}`（既有全部 `_write` 调用自动推进修订号）；条件分支未命中整笔回滚返回冲突对象不抛错、成功同样返回 `{ok:true, revision}`。`_writeOptimistic(cwd, data, changeName, expectedRevision)` 定稿为 CAS 兼容包装（转调条件分支，命中返回 `{ok:true, revision, ts}`（ts=写后 `last_local_modified_ts` 兼容字段），未命中返回同一冲突对象）——`last_local_modified_ts` 时间戳锚淘汰（D-011@v1），`readChangeModifiedTs` 仅保留只读兼容。
- **同命令续锚（R-03）**：`src/run/complete.js` 进入命令改由 `readWithRevision` 取修订号锚 `_writeRevision`；`_persist` 走 `_writeOptimistic(..., _currentAnchor())`，成功续用返回的 revision；**删除门前盲刷 `_writeTsAnchor`**（只刷版本不刷 progress 的缺陷源）；冲突输出带 expectedRevision/currentRevision 并 exit 1（missing_row 单列提示）。同命令内散落无条件写（自愈重播种 `_write` 返回 revision 续锚；handler/gates 内经 `onPersist: () => _persist()` 续锚）不允许把自己刚才的合法写误判为他人推进——为此 `ProgressManager` 增本实例自写镜像 `_noteOwnRevision` / `getOwnRevision`（`_writeImpl` / `writeWithRevision` / `_touchLocalModified` / `import` / `updateChangeMeta` / `_updatePlatformLastSync` 成功后记录；`_currentAnchor()` = max(`_writeRevision`, `getOwnRevision`)）：同一命令经同一 pm 实例的散落写（updateChangeMeta、unregisterChange、_touchLocalModified 等）自动续锚，**别的进程/别的 pm 实例的写不动镜像**（外部推进仍被 CAS 拒绝）。`src/run/gates.js` 的 `rollbackCompletionAndReturn` 经可选第 11 参 `onPersist`（arguments[10] 取，保留既有 10 参签名守卫断言）走同一锚并回传新 revision；`runStageCompletionGates` / `runBoundaryStageGate` / `runMasterExecuteCompletion` 透传本命令 `onPersist`（未注入时退回 `pm._write`，兼容 fakePm 测试桩）；auxiliary 复位写点既有 `onPersist` 分支不变。
- **坑（实测）**：`updateChangeMeta` 也 bump revision（在 change-registry 写点清单内）——`refreshChangeTitleFromArtifacts` 在 completeStep 同命令内调用，若无可续锚机制会立刻把 `_persist` 打成冲突（同命令多次合法写测试即此失败面）；解法=自写镜像而非删 bump。
- **全量写入口盘点清单（R-02，D-005@v1）**：

| 入口 | 文件/位置 | 修订号策略 |
|---|---|---|
| `_writeImpl` 无条件分支 | src/progress.js | `revision = COALESCE(revision,0)+1`，返回 `{ok:true, revision}`（跨命令散落 `pm._write` 自动推进） |
| `_writeImpl` 条件分支 / `writeWithRevision` | src/progress.js | 同事务 `WHERE ... AND COALESCE(revision,0) = expected` CAS，未命中整笔回滚 |
| `_touchLocalModified` | src/progress.js | 同 UPDATE 内 bump（调用方事务内原子）+ 记自写镜像 |
| `import()` | src/progress.js | 事务内无条件 bump，不消费 payload revision + 记自写镜像 |
| `register` / `claimChangeOwner` / `setChangeOwner` | src/progress/change-registry.js | INSERT 行 DEFAULT 0；UPDATE 同语句 bump + `_touchLocalModified` bump；claim 守卫 UPDATE 同句 bump |
| `updateChangeIsolation` / `updateChangeMeta` | src/progress/change-registry.js | UPDATE 同句 bump（meta 另记自写镜像）；isolation 另调 `_touchLocalModified` |
| `_updatePlatformLastSync` | src/progress/change-registry.js | UPDATE 同句 bump + 记自写镜像 |
| `_updateApprovalStatus`（**审批**） | src/progress/change-registry.js | approvals INSERT/UPSERT 与 `_touchLocalModified`（bump）同事务原子提交（R-07） |
| `renameChange` / `deleteChange` / `unregisterChange` | src/progress/change-registry.js | UPDATE 同句 bump + `_touchLocalModified` |
| `setStage` / `addStep` / `updateStep` / `updateBatchProgress`（**步骤**） | src/progress/step-store.js | UPDATE changes 同句 bump + `_touchLocalModified`（batch 走 `_touchLocalModified`） |
| `completeStage` / `legacyCompleteRetiredStage` / `reset`（含全量重置） | src/progress/stage-machine.js | UPDATE changes 同句 bump + `_touchLocalModified`；reset 阶段分支走 `pm._write` 无条件 bump |
| `reopenStage` | src/progress/stage-machine.js | `pm._write` 无条件 bump（reopen 推进 revision；旧锚写入被拒） |
| `import` | src/progress.js | 见上（**导入**入口） |
| 跨命令散落 `pm._write` | src/run/command.js、src/run/stage.js、src/run/complete-handlers.js、src/progress/consistency-doctor.js 等 | 由 `_writeImpl` 无条件 bump 自动推进，无需每处传 expected |
| 非本变更接入（残余直写点，登记备查） | src/change-delete.js:171 回滚 status、src/doctor-diagnostics.js:2271/2286、src/flow.js:1235（`resetThinStageRowOnUpgrade`）、src/sync.js 多处 `last_synced_platform_ts`、src/db.js v8 迁移 UPDATE | 非进度快照路径 / schema 一次性迁移 / 平台 base_ts 回写；超出本变更 allowed_paths，未纳入 bump（后续变更可按需接入） |

- **测试锚**：`test/progress-cas-interleave.test.mjs`（fork+IPC 同步点双进程交错 7 场景：比较前写/比较后写/门禁期间写/回滚/重新打开/导入/同一命令多次合法写 + 同旧版本最多一方成功 + 失败方零子表写入 + 两个变更独立推进 + v9→v10 迁移 + readWithRevision 三态 + 备份恢复演练（VACUUM INTO / .bak / pre-import））；`test/progress-write-cas.test.mjs`（C1/C2 新 CAS API）；`test/autotick-task-identity.test.mjs`（存量库迁移戳断言随 bump 同步 10）。
