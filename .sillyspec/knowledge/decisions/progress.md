# 决策知识 — progress

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-cli-entry-006@v1 change 所有权+心跳——owner_session 列 + 活跃会话拒绝 + --takeover
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-001@v1
锚点：未记录
最近确认：ee966ed
理由：§65 护栏①：changes 表加 owner_session 列（v6 迁移，四处版本号同步 bump——db.js DDL/DB_SCHEMA_VERSION/shared.js CURRENT_VERSION/progress._version）；run/<stage> 与 quick 启动时写 owner（会话标识=sessionId 或 pid@host，首次创建者获得，已有值不覆盖）；每次 CLI 写操作已刷新 last_active（现成心跳）；apply/cleanup/archive/归档内置 apply 前查所有权——owner 非本会话且 last_active 在活跃窗（15 分钟，可配）内 → 拒绝并列出 owner/最后活跃，--takeover 显式接管（重写 owner+留痕）；owner 停活跃（窗口外）→ 放行并提示接管完成。

## D-progress-001@v1 方案 A——DB 所有权（owner_session 列 v6 迁移 + last_active 心跳 + 锁内校验）
状态：implemented
变更：2026-09-14-change-ownership-guards
原编号：D-005@v1
锚点：未记录
最近确认：ee966ed
理由：用户选 A（2026-09-14 对话轮单字确认）：changes 表加 owner_session 列（schema v6 迁移，四处版本号同步——db.js DDL/DB_SCHEMA_VERSION/shared.js CURRENT_VERSION/progress._version，附迁移测试）；last_active 既有刷新点即心跳（run 命令每次写操作更新，活跃窗 15 分钟可配 local.yaml change-ownership.heartbeat_minutes）；所有权校验内嵌 withMainRepoLock 锁内。拒绝 B（DB/文件双真相源+平台模式 specRoot 分裂锁易丢+与 last_active 重复）；拒绝 C（§65 实证 warn 挡不住代劳——对方会话不读 warn）。

## D-progress-002@v1 2026-11-04-junction-guard-rename-content——两处独立小修，均为 2026-11-04 跨工作区污染事故的护栏（根因已修：本机 daemon junction 错绑重指）：① progress.js res
状态：implemented
变更：2026-11-04-junction-guard-rename-content
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-04-junction-guard-rename-content/design.md
文件：src/progress.js, src/spec-sync.js, test/junction-guard-rename-content.test.mjs
最近确认：14e690991ecfdedc8f66c3bfc3590a296f57863f
理由：两处独立小修，均为 2026-11-04 跨工作区污染事故的护栏（根因已修：本机 daemon junction 错绑重指）：① progress.js resolvePlatformSpecDir 的 pointer 分支在返回前对解析结果做 git 根比对——cwd 与 specRoot 分属不同 git 仓时 console.warn 跨仓告警（错绑当场可见，此前 CLI 忠实跟随错绑指针零提示）；② spec-sync.js computeSpecOps 的 rename op 增携 content（base64，与 add/update 同款）——服务端源行缺失时不再 422 拒整批（生产实证 5 连败卡死文件树通道）。两者都是「让既有故障形态可见/不放大」，不改任何正确路径行为。

## D-progress-003@v1 2026-11-30-complete-write-cas——`ProgressManager` 增加版本锚读取 `readChangeModifiedTs`（`changes.last_local_modified_ts
状态：implemented
变更：2026-11-30-complete-write-cas
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-complete-write-cas/design.md
文件：src/progress.js, src/run/complete.js, test/progress-write-cas.test.mjs
最近确认：848c7c33c46afce4129ed91f988d2b28513ebd4a
理由：`ProgressManager` 增加版本锚读取 `readChangeModifiedTs`（`changes.last_local_modified_ts`，写入时每轮刷新）与 `_writeOptimistic(cwd, data, changeName, expectedTs)`：落盘前重读锚，与 expectedTs 不同则不写并返回 `{ok:false,currentTs}`，相同则 `_write` 并回传写后新锚。`_completeStepInner` 在入口锚定版本，定义 `_persist()` 包装并替换全部 6 处 `pm._write`（deps 门 blocked、waiting、stale、stage 完成、单步完成、reseed 后续写）：每次写成功后锚续用；锚变化 → 打印「并行会话推进，拒绝覆盖」并 exit 1。选择 CAS-拒绝而非字段级合并：completeStep 的改面跨 steps/stages/approvals/batch 多表，字段合并需要逐字段归属规则，风险高；CAS 保证不丢并行进度（宁失败不静默回滚），用户按提示重进即可。

## D-progress-004@v1 2026-12-01-knowledge-backflow-guard——**通道定位（FR-01 证据留痕）**：流入通道不是 spec-sync 配置，而是 daemon 侧 spec 根 junction 错绑。
状态：implemented
变更：2026-12-01-knowledge-backflow-guard
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-01-knowledge-backflow-guard/design.md
文件：src/progress.js, src/run/command.js, test/junction-guard-rename-content.test.mjs
最近确认：3e92b574cf5e08fa451080235bb5e8428e1a7f6a
理由：**通道定位（FR-01 证据留痕）**：流入通道不是 spec-sync 配置，而是 daemon 侧 spec 根 junction 错绑。机制：`multi-agent-platform` 仓 `sillyhub-daemon/src/host-fs/misc-ops.ts:385-448` 的 `sweepSpecJunctionsAfterWorktreeRemoval`——dispatch_worker 分身在 worktree 内首跑 sillyspec 时 `pullSpecBundle` repo-native 分支把共享 `~/.sillyhub/daemon/specs/<wsId>` 重指到分身 worktree 的 `.sillyspec`；worktree 清理后该函数对 specs/ 下目标命中被删 sibling 的每个联接，**一律还原到 `<workdir>/.sillyspec`（分身任务主仓）**，不校验该 wsId 的 workspace 真正主仓。平台 workspace `b97f8231`（multi-agent-platform）跨仓在 sillyspec 开分身 → 清理后 `specs/b97f8231` 被还原到 `sillyspec/.sillyspec` → 此后平台仓所有 sillyspec 写面（flow start / task tick / 归档蒸馏）经 daemon 以错绑 specRoot 落进本仓。 **证据三证**：① `~/.sillyhub/daemon/specs/b97f8231.wrong-junction-backup-20261104` 联接 mtime **2026-11-02 13:14:35**（错绑建立时刻，11-04 修复时改名备份），目标 = `sillyspec/.sillyspec/`；② 4 个流入平台变更文件 mtime 全在窗口内：distill-entry-quality 11-03 11:33～11:57、turn-activity-watchdog 11-04 00:20～01:13、model-provider-cascade 11-04 09:50～10:46（change-events-r11 9-24 14:37 疑为同机制更早一次）；③ 正确联接 `b97f8231` 11-10 09:56 重建指向 `multi-agent-platform/.sillyspec/`。进度库 `doctor --cleanup-ghosts` dry-run 恰好列出同 4 个名字（status「本地无目录」）。本仓 `src/progress.js:174` 已有 11-04 加的跨仓错绑告警，但 warn 级——事故形态下跑命令的是平台仓的 agent 会话，agent 不会对 warn 停下裁决。 **方案（FR-02/03）**：CLI 侧把 `warnIfCrossRepoSpecRoot` 升级为默认 fail-closed 守卫（跨仓不等 → 抛 `CrossRepoSpecRootError`，继承 `PointerUnreachableError` 复用顶层 catch 的 exit 1 + 修复引导渲染），`SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT=1` 降回 warn 作逃生阀；根因在 daemon 代码（跨仓）本变更不改，如实报告另开变更。清残留：doctor 归档 4 条 ghost、删 archive 下 4 个流入目录、删残留错误联接 + 错绑持久三件套（用户确认）。选「抛错子类化」而非「新错误类 + 新渲染分支」：`PlatformManagedError` 先例证明不覆写 name 可零改动复用 fail-closed 渲染；选「env 逃生阀」而非「local.yaml 键」：local.yaml 要先解析 cwd 的 .sillyspec（与被守卫的解析同源，循环依赖风险）且临时跨仓操作是会话级诉求，env 更贴切。 **执行期两项实证补项（D-004）**：① 守卫首版只接 `resolvePlatformSpecDir`，真实错绑状态下 `node src/index.js status` 照常解析进平台仓 spec 根——runCommand 有独立恢复链（`command.js:477-552`：pointer → `platform-scan.json` 主文件回填 → `writePlatformPointer` 三写）不经 progress.js，且该链只有自指/temp 拦截无跨仓守卫；补接后 E2E 发现传入的是 daemon junction 路径，`gitRootOf` 沿其向上不穿透 junction 恒 null → 守卫静默放行——改为 guard 函数内自 realpath；再 E2E 发现 throw 落在恢复链通用 catch 被包装成「文件读取失败」exit 2——加 `PointerUnreachableError` 穿透。② 删自指指针后旧版 CLI 立即从 `.sillyspec/.runtime/platform-scan.json`（savedAt 11-04 02:54Z，specRoot=b97f8231）恢复并三写重建 pointer 与 `-managed` 声明——三件套是 11-04 错绑窗口 daemon 写进本仓的持久源，必须连带删除，否则删指针等于触发重绑。
