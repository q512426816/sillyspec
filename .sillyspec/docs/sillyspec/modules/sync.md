---
author: qinyi
created_at: 2026-06-01T09:05:00
---

# sync
> 最后更新：2027-01-01
> 最近变更：2026-12-28-mm-t4-sync-client（B2 客户端确认基线：新增 src/spec-sync-client.js（确认基线持久化 .runtime/state/spec-sync-confirmed-baseline.json、三方差异 classifyPathChange、computeClientOps 证据 op、applyReceipt 逐项回执幂等单调、reconcileVersionsFromManifest、buildConflictEntry、toProtocolPayload/parseReceipt/legacyReceipt 协议 seam）；spec-sync.js 编排接入确认基线三方路径+逐块回执落盘+真分叉不重试+冲突记录扩展 common_baseline/local_hashes/server_hashes；spec-sync-guard.readBaseHashes 合并确认基线优先；sync.js take-platform/keep-local 推进确认基线；runtime-paths 登记确认基线与 corrupt 备份；测试锚：test/spec-sync-client-state.test.mjs、test/spec-sync-client-sync-loop.test.mjs）
> 前次变更：2026-11-09-terminal-sync-background（终态同步后台化免卡前台：triggerSyncTerminalStrict 主路径改走 detached 后台通道+三态 marker（pending→bg 按 treeOk 收敛 ok/failed→下条命令 consume 补报），SILLYSPEC_SYNC_BG=0/降级保留内联旧语义；新增 src/final-sync.js）
> 更前变更：2026-10-13-sync-ledger-tombstone（thin，删除台账+台账墓碑——事故 2026-10-13-new-change-e5a27813 幽灵变更：DB 行被外部物理清除后 X1 墓碑链失源、platform sync --change 假成功 exit 0，平台行永挂 active。新增 src/deleted-ledger.js（.runtime/deleted-changes.jsonl 终态追加账本，fail-open/latest-wins/坏行容错）；deleteChange/unregisterChange 事务后落账；sync() 行缺失分支查台账命中终态即 _pushLedgerTombstone 合成最小载荷补推墓碑（deleted→location=deleted、archived→location=archive，base_ts 缺失按平台契约无条件接受，quick-* 豁免）；index.js platform sync --change 失败 exit 1 修假成功。测试锚：test/deleted-ledger.test.mjs（7 例））
> 模块路径：src/sync.js、src/deleted-ledger.js、src/spec-sync.js、src/spec-sync-client.js、src/spec-sync-guard.js、src/sync-noise.js、src/commit-guard.js、src/final-sync.js（write-audit 见法证链注记）

## 职责
SillyHub 平台同步模块，负责与远程 SillyHub 服务建立连接、同步变更进度和文档、管理审批流程。

`src/spec-sync.js`（2026-08-17 spec-file-incremental-sync 起）：CLI 直跑场景的 spec 文件树增量同步——以服务器清单为锚 walk/hash/diff 后只推送变化文件（add/update/delete/rename），复用 daemon 排除口径（local.yaml 不上传、worktrees 剪枝）。并行会话 fail-closed 护栏（2026-08-28 ql-20260828-003）：`computeSpecOps` changes/ 整删守卫（本地树非空但 changes/ 全空而服务器有 → 跳过防误删）+ `filterStaleUpdates` 旧副本回推守卫（.runtime/spec-sync-last-success.json 时间锚——本地自上次同步未改动而服务器已前进的 update 拦下，重存后重推为强制出口）。

`src/watcher.js`（2026-09-23-sentinel-rules 起 L1 哨兵）：观测旁路升级为会喊——快照四源扩展（git log -20 hash/subject/files 单调用、porcelain 代码脏面、scan 账本 testResult.status、execute-runs review.json mtime 面、files.checkedTasks）+ `applySentinelRules` 四规则纯函数引擎（假勾选/改测试凑绿/范围漂移/停滞；恒 advisory `{kind:'warning', rule, severity, provisional:true}` 入既有 jsonl+推送；不写 progress db；逐规则 fail-open）+ 水位回补（watcher-last-snapshot-<change>.json 每轮内容去重落盘，重启补发 backfill:true 事件，幂等=水位消费前移）。提交证据并入 worktree 分支（2026-09-23 quick ql-20260923-006：`sillyspec/<change>` 分支 log 与主仓 log 按 hash 去重并集 `mergeCommitEvidence`——apply 前任务提交只在分支上，主仓 log 盲区曾致 change-events-channel 流 R1 全量误报；分支缺失/git 失败 fail-open 不动主仓结果）。配套 `src/sentinel-assertions.js` 导出 L0 纯函数 `detectFakeCheckCompletion`（--done 收口拒收支点，接线在下批）。测试锚：test/sentinel-rules.test.mjs（30 例）。2026-09-23 quick（watcher-alerts）补纯读出口：`watcherEventsPath`/`readWatcherEvents`（jsonl 解析+告警过滤（kind/severity 双字段容差）+坏行容忍计数，readKnowledgeHits 先例），CLI 面 `sillyspec watcher alerts --change <名> [--all] [--follow] [--runtime-root <路径>]`（缺省 warning-only，--follow 2s 轮询增量打印）；测试锚：test/watcher-alerts.test.mjs（10 例）。 2026-09-23 哨兵降噪 quick：R3 基线豁免（首判轮 prev 脏面拍 baselineDirty——观测起点已在脏面的并行会话先在途文件不归因本变更，水位重启场景 prev 即水位快照语义自洽）+ 哨兵总阀 `SILLYSPEC_SENTINEL=0`（规则面零告警、watcher 照常记中性事件，与 SILLYSPEC_WATCHER=0 整体不拉起/SILLYSPEC_WATCHER_PUSH=0 不推平台构成三级阀）+ git 子进程调用全入口补 windowsHide（git-helper 双点+commit-guard/docs-check/gate-snapshot/green-cache——治 detached watcher 每轮 git.exe 在无控制台进程下闪 cmd 窗即灭）。

## 当前设计
`SyncManager` 是独立于 `ProgressManager` 的同步管理类，由 `run.js` 和 `index.js` 调用。设计遵循 "Best Effort" 原则：所有网络失败仅 `console.warn`，不抛错、不阻塞主流程。

配置来源为 `.sillyspec/local.yaml` 中的 `platform` 段（url + token）。**读取侧**（`_getPlatform`/`status`）用简易 `parseSimpleYaml`（只处理扁平结构，不依赖第三方 YAML 库）；**写入侧**（`connect`/`disconnect`）改文本级定向替换（`readLocalYamlRaw` + `findTopLevelSectionRange` + `replaceTopLevelSection`），原文件注释/空行/其他段/数组/深嵌套/CRLF 字节级保留——旧 `writeLocalYaml` 扁平全量覆写经 parse 往返丢注释+丢非扁平结构，已废弃删除。HTTP 请求使用 Node.js 原生 `fetch`（需要 Node 22+），统一设置 10 秒超时。

对外同时暴露 `SyncManager` 类（面向程序化调用）和一组顶层 `async function`（面向 CLI `sync` 子命令）。顶层函数通过 `syncModule(args, cwd)` 进行子命令分发（connect / disconnect / sync / docs / approval / status）。

## 对外接口（表格）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `SyncManager` | 同步管理类，封装所有平台交互 | `constructor(cwd)` |
| `SyncManager.testConnection(url)` | 测试远程连接（静态方法） | `url: string` |
| `SyncManager.connect(url, token)` | 保存平台 + mcp 配置到 local.yaml（同源假设，mcp 段已存在则保留） | `url, token` |
| `SyncManager.disconnect()` | 三清断开（D-C@v2）：local.yaml platform 段 + 恢复指针 + 平台接管声明（后两者 best-effort unlink，不存在不算错） | — |
| `SyncManager.sync(changeName)` | 同步单个变更的进度到平台 | `changeName: string` |
| `SyncManager.syncDocuments(changeName)` | 同步四件套文档（proposal/design/requirements/tasks）到平台 | `changeName: string` |
| `SyncManager.checkApproval(changeName)` | 查询平台审批状态 | `changeName: string` |
| `SyncManager.status()` | 返回本地平台连接状态 | — |
| `SyncManager.pullList()` | 两级 pull 第一级：GET /api/changes 轻量列表（name/stage/last_pushed_at/pusher） | — |
| `SyncManager.pull(changeName, opts)` | 两级 pull 第二级：GET /api/changes/{name}/progress 完整 JSON + 本地脏度冲突检测 + 无冲突 import；`opts.force` 跳冲突检测（resolve --take-platform 用） | `changeName, {force?}` |
| `SyncManager.resolve(changeName, mode)` | 冲突解决三选一：keep-local（推进 base_ts 不 import）/ take-platform（import 覆盖）/ abort（不变）；必清冲突文件 | `changeName, 'keep-local'\|'take-platform'\|'abort'` |
| `SyncManager.collectStatus()` | 扩展 status：连接信息 + 落后标记（pullList 比对 last_synced_platform_ts）+ 未决冲突列表（扫描 sync-conflict-*.json，损坏容错） | — |
| `SyncManager.listConflictFiles()` | 扫描 .runtime/sync-conflict-*.json 列未决冲突 | — |
| `SyncManager._writeConflictFile/readConflictFile/clearConflictFile(changeName)` | 冲突文件 helper（pull/push 命中写、resolve 清） | `changeName` |
| `connect(url, token, cwd)` | 顶层便捷函数 | `url, token, cwd` |
| `disconnect(cwd)` | 顶层便捷函数 | `cwd` |
| `sync(changeName, cwd)` | 顶层便捷函数 | `changeName, cwd` |
| `syncDocuments(changeName, cwd)` | 顶层便捷函数 | `changeName, cwd` |
| `checkApproval(changeName, cwd)` | 顶层便捷函数 | `changeName, cwd` |
| `approve(changeName, cwd)` | 顶层便捷函数 | `changeName, cwd` |
| `reject(changeName, reason, cwd)` | 顶层便捷函数 | `changeName, reason, cwd` |
| `status(cwd)` | 顶层便捷函数 | `cwd` |
| `pull(changeName, opts, cwd)` | 顶层便捷函数（platform pull 子命令用） | `changeName, opts, cwd` |
| `pullList(cwd)` | 顶层便捷函数（轻量列表） | `cwd` |
| `resolve(changeName, mode, cwd)` | 顶层便捷函数（platform resolve 子命令用） | `changeName, mode, cwd` |
| `collectStatus(cwd)` | 顶层便捷函数（platform status 扩展用） | `cwd` |
| `listConflictFiles(cwd)` | 顶层便捷函数（platform resolve 参数解析/报错兜底用，只读列 .runtime 未决冲突） | `cwd` |
| `syncModule(args, cwd)` | CLI 入口：解析 args 并分发子命令 | `args: string[], cwd` |
| `readWatcherEvents({runtimeRoot, change, path?})` | watcher 事件流纯读（watcher alerts/timeline 命令消费）：jsonl 解析+告警过滤+坏行容忍；path 直读形态（2026-09-28-archive-timeline-bake）按该路径解析（归档包烤制副本回退），path 优先于 runtimeRoot/change | `{runtimeRoot, change, path?}` |
| `watcherEventsPath(runtimeRoot, changeName)` | 事件流文件路径锚（与子进程落盘名同源） | `runtimeRoot, changeName` |
| `renderBakedTimeline({change, events, tasks, anchors, birthTs, tier, bakedAtIso, eventsCopySkipped})` | 归档烤制文本（timeline.js，2026-09-28-archive-timeline-bake）：快照头注记 + renderTimeline 全文，写归档包 timeline.md 进 git 跨机可读 | timeline.js 导出 |
| `bakeArchiveTimeline({cwd, specBase, changeName, destDir, gitLook?, writeImpl?, readRawImpl?, eventsCopyMaxBytes?, nowIso?})` | 归档链时间线烤制（complete-handlers.js，runArchiveChain rename 后调用，fail-open）：合成 timeline.md + 原始事件副本 watcher-events.jsonl（2MiB 尺寸帽，超帽只烤渲染面） | complete-handlers.js 导出 |

## 关键数据流
1. **连接流程**：`connect(url, token)` -> `fetchJson(/api/health)` 验证 -> 文本级定向写入 `.sillyspec/local.yaml` 的 `platform` 段（`replaceTopLevelSection` 原位替换，保留注释/其他段/数组/深嵌套）+ `mcp` 段（不存在时追加同源 url/token；文本级 `findTopLevelSectionRange('mcp')` 守卫保留用户已手填 mcp 段不覆盖，R-09。不同源时 agent 手填 mcp 段或设 env）
2. **进度同步**：`sync(changeName)` -> 读取 `sillyspec.db`（动态 import `ProgressManager`） -> `POST /api/changes/{name}/progress`
3. **文档同步**：`syncDocuments(changeName)` -> 读取 `.sillyspec/changes/{name}/` 下四件套文档 -> `POST /api/changes/{name}/documents`
4. **审批查询**：`checkApproval(changeName)` -> `GET /api/changes/{name}/approval` -> 若已批准则更新本地 progress。返回 `{status, reason?}`，status 分层：`approved`/`rejected`（平台真实 verdict，透传）/`pending`（审批中 OR 未连接平台/未指定 changeName 的合法本地降级，静默）/`unknown`（已连接平台但请求失败 404/断网/超时，command.js 单独 warn 明确「审批状态未知按本地模式放行」，非审批中——2026-08-12 拆出，治请求失败误报 pending）
5. **CLI 分发**：`syncModule(args, cwd)` 解析 `args[0]` 子命令名，调用对应 `SyncManager` 方法
6. **下行 pull**（2026-08-10-platform-progress-sync）：`pull(name)` → GET /api/changes/{name}/progress → 本地脏度比对（last_local_modified_ts > last_synced_platform_ts AND 平台 last_pushed_at > last_synced → 冲突）→ 无冲突 `pm.import` 重建 DB 行；`pullList()` 先拉轻量列表控制 pull 性能
7. **双向冲突持久化**：push 409（base_ts 过期）或 pull 脏度命中 → `_writeConflictFile` 写 `.runtime/sync-conflict-<change>.json`（含 base_ts/local_modified_ts/platform_last_pushed_at/platform_progress，禁止字段级 auto-merge）→ `resolve` 三选一后 `clearConflictFile`
7b. **change_deleted 409 预期回执分流**（2026-09-10 驾驭小结第四批③，「提示语义滞后一个动作」）：409 code=change_deleted 且本地 DB status=archived/deleted（CLI unregisterChange 链已注销——本次上行本就是 CLI 主动发的墓碑）→ ℹ️「本地注销已由 CLI 完成，属预期回执，无需动作」；仅本地仍 active（他端删除场景）才 ⚠️ 排查口吻。两分支返回值同为 platformDeleted，不落冲突文件。
8. **POST 元字段走 header**（D-015）：sync() 的 user/base_ts/pushed_at 走 X-SillySpec-* header，body 保持裸 progress JSON（sillyhub 老版忽略 header 零回归）；`fetchJsonWithStatus` 识别 409 读回 platform_progress

## 设计决策（表格）
| 决策 | 原因 | 替代方案 |
|------|------|----------|
| Best Effort 网络容错 | 同步是辅助功能，不应阻塞主流程 | 严格错误传播，失败即中断 |
| 内置简易 YAML 读写（读）+ 文本级定向替换（写） | 读取只需扁平结构避免 yaml 依赖；写入要保留注释/其他段/数组/深嵌套必须文本级操作（parse 往返丢注释） | 使用 js-yaml / yaml 库 |
| 动态 import ProgressManager | 避免循环依赖（progress.js 可能依赖 sync.js） | 静态 import |
| 原生 fetch（Node 22+） | 零外部依赖 | axios / node-fetch |
| 10 秒请求超时 | 平衡响应速度与用户体验 | 更长超时 / 无超时 |

## 依赖关系
- 内部依赖：`progress.js`（动态 import，读取数据库进度）
- 外部依赖：`fs`（`existsSync`, `mkdirSync`, `readFileSync`, `readdirSync`, `writeFileSync`, `unlinkSync`）、`path`（`join`）、Node.js 原生 `fetch`

## 注意事项
- `SyncManager` 的所有方法均为 `async`，调用方需要 `await`
- 网络请求统一 10 秒超时，超时后 `console.warn` 并返回空结果，不抛异常
- `local.yaml` 中 platform 配置包含明文 token，需注意 `.gitignore` 排除
- `syncDocuments` 要求变更目录下存在四件套文件（proposal.md、design.md、requirements.md、tasks.md），缺失的文件会跳过并记录错误
- `syncModule` 是 CLI 入口，遇到未知子命令会 `process.exit(1)`
- **连接类失败噪音闸**（src/sync-noise.js，2026-09-08 用户反馈③）：平台未就绪（404/5xx/断网/超时）期间每条 CLI 命令的自动同步都会撞同一批失败——fetchJson/fetchJsonWithStatus/spec-sync 的连接类失败 warn 经 `syncConnectionWarn` 走跨进程 marker 窗口（.runtime/sync-noise-mute.json，10min）：首报命令完整展示本轮所有失败行，后续进程窗口内静默（SILLYSPEC_DEBUG_SYNC=1 全可见），任意成功清闸并打一行恢复提示。409/其余 4xx 业务态不走闸（每轮该看见）；connect 的 health ping 与手动 `platform pull`（noMute / 非 autoPull）恒可见。`SyncManager` 构造器经 `bindSyncNoiseFromCwd` 零副作用绑定 marker 目录（只读指针 JSON，不触发 resolvePlatformSpecDir 的指针守卫 warn——doctor 两路字节一致契约）。
- **change_deleted 回执噪音闸**（src/sync-noise.js 变更级闸，2026-09-14 用户反馈②）：409 `code='change_deleted'` 是终态幂等回执——平台侧已删该变更 key 后，本地同名变更每次自动 push（每步 triggerSync/triggerStepStartSync）都收到同样回执，多步流程逐条重打零新信息（实证 explore --done 的真实报错被 default 墓碑 409 淹没），且永不自愈（平台侧删除需人工介入）。与连接类闸同构但**按变更名键控**（marker .runtime/sync-noise-change-deleted.json 的 {name→mutedUntil} map）：sync() 三处回执行（status=deleted 的 info 前置行 / ℹ️ 预期回执 / ⚠️ 本地仍 active 的可行动 warn）经 `syncChangeDeletedLog/Warn` 走闸——首报完整可见（含 ⚠️ 可行动信号）、开窗进程内不同行照打、跨进程窗口内静默、过期重报（保活）、推送成功 `noteChangeDeletedResolved` 按变更名精清；base_ts 409 冲突不走本闸（有冲突文件族降噪）。`platform sync` 手动命令传 `manual:true` 旁路（显式动作回执必须可见）；SILLYSPEC_DEBUG_SYNC=1 全可见。
- **spec-sync follower 集合去重**（isFollowerSetChanged，marker .runtime/spec-sync-follow-reported.json）：「N 个本地未改动文件自动跟随服务器」只在集合首次出现/变化时报——基线快照锚定 local-at-last-sync，本地落后集合每轮重算，平台未就绪 POST 失败时基线不落盘、同一集合逐条命令刷屏（实证 57 文件）；集合清空清 key，后再现算变化重新报。
- **客户端确认基线**（src/spec-sync-client.js，2026-12-28-mm-t4-sync-client）：`.runtime/state/spec-sync-confirmed-baseline.json` 逐路径 `{ hash, version, confirmed_at, source }`——仅按服务端逐项回执（或 legacy 整批成功合成回执/`take-platform`/`converge`）前移，远端 manifest 仅比较（`reconcileVersionsFromManifest` 仅在同 hash 时补 version）。接口：`loadConfirmedBaseline(specRoot)`/`saveConfirmedBaseline(specRoot, baseline)`（原子写；损坏 `valid:false` 且下次写前留证 `temp/spec-sync-confirmed-baseline.corrupt-<ts>.json`）、`classifyPathChange({base,local,server})`（noop/local-only/remote-only/both-same/divergence/local-add/local-delete/remote-delete/unknown-base）、`computeClientOps`（带 base_hash 分列 + delete 基线守卫 + rename 证据 + 两道 fail-closed 护栏）、`applyReceipt`（confirmed 前移/幂等/单调/部分成功）、`reconcileVersionsFromManifest`、`buildConflictEntry`、`toProtocolPayload`/`parseReceipt`/`legacyReceipt`（P2 严格写协议 seam；旧响应降级整批语义）。`spec-sync.js` 确认基线缺失/损坏/unknown-base/弱基线(version:null)/空清单退化 legacy `computeSpecOps` 链路（零回归）；`spec-sync-guard.readBaseHashes` 确认基线 hash 优先合并旧快照回退；resolve `--take-platform` 覆盖路径写确认基线（source=take-platform）、`--keep-local` forcePush 按回执前移、`--abort` 不动。

## 变更索引（表格，初始为空）
| 日期 | 变更名 | 摘要 |
|------|--------|------|
| 2026-08-10 | 2026-08-10-platform-progress-sync | 下行 pull（pullList/pull 两级 + 本地脏度冲突检测）+ 双向冲突持久化（push 409/pull 脏度写 sync-conflict-<change>.json）+ resolve 三选一（keep-local/take-platform/abort）+ collectStatus（落后标记+未决冲突列表）+ POST 元字段走 HTTP header（D-015 body 裸 JSON 零回归）+ resolvePlatformUser（local.yaml user→X-SillySpec-User）。配套 db.js schema v4 加 last_synced_platform_ts/last_local_modified_ts，progress.js serializeForSync/import。 |
| 2026-08-11 | ql-20260811-003-b023（quick） | connect/disconnect 改文本级定向替换 platform 段（readLocalYamlRaw + findTopLevelSectionRange + replaceTopLevelSection），保留 local.yaml 注释/其他段/数组/深嵌套/CRLF；废弃删除扁平全量覆写的 writeLocalYaml（round-trip 经 parseSimpleYaml 丢注释+丢非扁平结构）。新增 test/local-yaml-preserve.test.mjs。 |
| 2026-08-14 | ql-20260814-008-fd62（quick） | 修正两处与实现不符的漂移注释：① 头注释移除 syncDocuments（实为手动 platform sync-docs 唯一触发，run 流程不自动推文档），保留 sync/checkApproval 的 run 流程触发描述；② mcp 段同源假设注释改为准确描述（url 复用 platform，token 用原始 user 级 token 而非换发的 effectiveToken）。纯注释改动。 |
| 2026-08-14 | ql-20260814-013-ef64（quick） | index.js platform resolve 参数解析重写：变更名解析顺序 --change 值 → 非 flag 位置参数 → 唯一未决冲突自动选中（listConflictFiles）；无变更名多冲突/指定名无冲突文件时报错列出候选。修复旧实现盲取 platformArgs[0] 把 flag 名（如 --keep-local）当变更名报「无可解决冲突」。新增顶层导出 listConflictFiles(cwd)。 |
| 2026-08-18 | ql-20260818-013-bd63（quick） | sync 目录检查硬拦致归档后最终状态未推平台——sync.js sync() 方法在变更目录不存在时硬拦 return（existsSync 检查），archive 归档移走目录后步骤 4-5 完成状态永远到不了平台。改为 warn 继续走 DB 路径（serializeForSync 从 DB 读不依赖文件系统目录）。 |
| 2026-09-08 | ql-20260908-007（quick，sillyhub-not-ready-noise） | 新增 src/sync-noise.js 连接类失败噪音闸（syncConnectionWarn/noteSyncSuccess/isConnectionClassStatus/bindSyncNoiseFromCwd）+ spec-sync isFollowerSetChanged follower 集合去重；fetchJson/fetchJsonWithStatus 404/5xx/网络错分级走闸、connect health ping noMute、pull() 加 autoPull 区分自动/手动；sync()/spec-sync 成功路径 noteSyncSuccess 清闸打恢复行。新增 test/sync-noise.test.mjs。 |
| 2026-09-14 | ql-20260914-007（quick，change_deleted 回执噪音闸） | sync-noise.js 加按变更名键控的 change_deleted 回执噪音闸（syncChangeDeletedLog/Warn + noteChangeDeletedResolved，marker sync-noise-change-deleted.json）：sync() 三处回执行走闸（status=deleted info 前置行 / 409 ℹ️ 预期回执 / ⚠️ 本地仍 active 可行动 warn）；res.ok 推送成功按变更名精清窗口；index.js platform sync 手动命令传 manual:true 旁路。新增 test/sync-change-deleted-noise.test.mjs（单元 4 + 集成 3）。 |
| 2027-01-01 | 2026-12-28-mm-t4-sync-client | 客户端确认基线与 P2 严格写协议 seam：新增 src/spec-sync-client.js（.runtime/state/spec-sync-confirmed-baseline.json 逐路径 {hash,version} 仅按回执前移 + classifyPathChange/computeClientOps/applyReceipt/reconcileVersionsFromManifest/buildConflictEntry/toProtocolPayload/parseReceipt/legacyReceipt）；spec-sync.js 编排接入（确认基线三方路径/逐块回执落盘/真分叉不重试/冲突记录扩展 common_baseline+local_hashes+server_hashes/legacy 退化零回归）；spec-sync-guard.readBaseHashes 合并确认基线优先；sync.js take-platform/keep-local 推进确认基线；runtime-paths 登记新状态文件与 corrupt 备份。 |

- 2026-09-23-watcher-preview-progress：watcher 循环 inferEvents 后接线 best-effort 预览投影（projectPreviewStages/writePreviewStages，src/preview-progress.js——认领语义 D-005@v2：watcher 行自刷∪CLI 未触碰 pending 行认领；短连接+自带 busy_timeout+maxRows=8+fail-open）。测试锚 test/preview-progress.test.mjs。

## 最小充分流程选道（2026-12-29-minimum-sufficient-routing）

- `src/route-hindsight.js` 新增 `markRoutingHindsight` / `evaluateRoutingHindsight` / `consumeRoutingHindsightReminder`（八条件判定、一次性提醒、reasons 分流，不进同意门）。
