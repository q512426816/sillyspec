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

## D-core-engine-097@v1 两条完成路径复用相同准入判断
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-002@v1
锚点：src/run/gates.js:1183
最近确认：e4564e5d
理由：我的判断：不能。普通完成、恢复完成和直接进入阶段均需核对当前关系。按总体独立交付约定，完整子包以正式 execute 完成且证据有效为最早交付时点，轻量须 flow done 全部收尾且证据有效。直接补盖和强制完成不能代替交付。查询只读，子包骨架和正式关系只在获准收口和修订生效时写入。

## D-core-engine-099@v2 跨包联合审查与 S3 审查闭环——同步/异步统一短锁、完整数据模型、真实写入入口与对账契约
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-007@v2
锚点：src/run/complete-handlers.js:1143
最近确认：e4564e5d
理由：在 D-007@v1 基础上完成六项源码级闭环：(1) 唯一复用 B 交付的三个共享底座——src/change-name-guard.js、src/delivery-canonical.js（含纯同步无锁只读 readBoundaryFreezeState，损坏抛 boundary_file_corrupted，彻底解决 step-store.js:117 / stage-machine.js:79,690 同步方法无法 await 异步加载的冲突）、src/delivery-lock.js（独立实现严格 O_EXCL 短锁，同时导出 withStrictLock 异步与 withStrictLockSync 同步版，禁止盲偷未知/异机锁）；(2) 抽离独立无副作用骨架模块 NEW:src/change-scaffold.js 供 src/index.js 与 src/master-apply.js 共用，禁止 master-apply.js 反向导入 CLI 入口 src/index.js；(3) 在 src/master-manifest.js 冻结三项 B→C 契约并逐字对齐全部错误码与 maxSeenRevision 返回：submitApprovedPending（首版 expectedRevision=0、支持 already_submitted 与 already_applied、10 项错误码）、cancelPendingRevision（支持 already_applied / pending_digest_conflict、保 maxSeenRevision 防 ABA）、inspectMasterRevision（供 B reconcileHandoffWithMaster 跨锁无冲突对账，覆及 pending 与 active 两态）；明确独立批准回执唯一路径 approvals/r<N>.json，区分 pending（含 submittedAt 无 publishedAt）与 active（含 publishedAt）；(4) 闭合子包归属记录唯一路径 master-ownership.json（schemaVersion:1、project、parentId、childId、publishedRevision、单调 roundSeq、deliveryRoundId='r<roundSeq>-<8hex>'、roundState:'pending'|'delivered'|'invalidated'），明确全生命周期三处 C 域写点（建包初始化 / execute --done 与 flow done 达标签发新轮 / reopenStage 同步持 withStrictLockSync 置 invalidated，轻量子包归档后只读）；(5) 闭合 joint-acceptance.json 增补 acceptanceReportRefs:[{path,sha256}] 绑定父包联验报告；父包 execute --done 的 completeStageGates 若当次刚增量应用了新修订 active，必须判定旧联验失效并阻断当次 collectAndAcceptJoint 要求重验（防把 r1 QA 误签为 r2）；(6) 校准归档终写重验真实锚点：runArchiveChain 定义于 src/run/complete-handlers.js:1143，src/flow.js 归档子步调用之并透传轻量子包核验上下文；当前历史父包只读不接管、禁伪造批准或测试手造最终状态 JSON 假闭环。
supersedes：D-007@v1
故障面：父包 execute --done 若同次恰好应用新修订将被阻断并要求按新版重新联验，防止版本错签。
退役判据：若未来 ProgressManager 全面异步化，可合并同步/异步两套短锁接口为单一 async 形态。

## D-core-engine-106@v1 父包归档后子包交付终态保护——已纳入正式联合结论的子包冻结重开/重签发，后续需求另立变更
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-014@v1
锚点：src/master-status.js
最近确认：e4564e5d
理由：新增唯一来源 childDeliveryTerminalGuard(specBase, changeName)（src/master-status.js）：父包仅在 changes/archive/<parent>/ 在场（resolveParentDir archived）且其 joint-acceptance.json current.childDeliveries 收录本子包（按 childDir / childId 身份，与当前 ownership 轮次状态无关——轮次已被改写恰是要拦的事实）→ 冻结 child_delivery_frozen_parent_archived；归档父包 joint 损坏 / 不可读 → 同样 fail-closed（parent_joint_unreadable）；父包活动在场或未收录（如可选子包未纳入结论）→ 不冻结。冻结子包的以下入口同源阻断并给恢复指引「保留历史交付（轮次已纳入父包归档联合结论）；后续需求另立新变更或经父包修订版新建子包」：reopenStage（经 invalidateReopenedRound，含级联 stale 到 execute 的任意阶段重开）、invalidateChildDeliveryRound、issueChildDeliveryRound 新轮次签发、progress update-step / complete-stage（含 --force）对 brainstorm/plan/execute 阶段、flow start/approve/reject 收编写入；子包 archive 阶段推进与 run archive 照常兼容（父归档后子包继续正常归档）。与既有决策的差异：§7.7 残余 (c) 由「登记不阻断」改为「阻断」；父包活动时的重开语义不变（子包重开失效旧轮次、父包须重验）。

## D-runtime-044@v1 next 目标归属/阶段推荐同源与受管骨架子包阶段准入（总体联验 F-1/F-1b 返修）
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-017@v1
锚点：src/run/next.js
最近确认：e4564e5d
理由：父包总体联合验收（master-acceptance.md §5）发现 F-1（P1）next 顶层下一步取字典序最前活跃变更的通用文件推断——MASTER 子包目录名排在父包之前时骨架子包被推荐 `run plan`（与同次输出父包明细行矛盾），`next --change` 被忽略；F-1b（P1）受管骨架子包 `run plan --change` 经出生未入门态 `fromBirthUntouched` 放行并写 `currentStage=plan`，随后 `run brainstorm` 被阶段转换拒绝；`next --apply` 直接正则切分含中文解释的展示串；骨架子包未经 brainstorm 仍可经 execute/archive/auto/progress/burst/恢复旁路推进。

## D-core-engine-137@v1 四阶段依赖语义按既有批准协议保持，不擅自扩展到阶段入口阻断
状态：implemented
变更：2026-12-28-master-lifecycle-recovery
原编号：D-006@v1
锚点：test/master-lifecycle-e2e.test.mjs:455
最近确认：acc211bc
理由：我的判断：按现有批准协议与 E2E 回归，依赖约束在受管子包的阶段收口门（checkAdmission）、flow 入口、master start-child 与 master status 的 ready/readyForExecute 生效；`run brainstorm/execute` 可进入并推进步骤，但阶段不能完成、不会签发交付轮次。本次不扩大到入口阻断（属扩大依赖语义，须单独审批）；在验收报告明确登记该设计边界，并用真实 CLI 回归锚定现有语义（含 phase=brainstorm 阻断 start-child/flow start、phase=execute 仅约束 execute 收口、上游 reopen 重新约束）。

## D-core-engine-139@v1 不把依赖约束扩大到 run brainstorm / run execute 阶段入口硬阻断
状态：rejected
变更：2026-12-28-master-lifecycle-recovery
原编号：D-009@v1
锚点：未记录
最近确认：acc211bc
理由：否决：现有批准协议（D-016@v1 / E2E-15/16）在阶段收口门、flow 入口、start-child 与 status 生效；入口阻断属于扩大依赖语义，未经审批不做。
否决理由：未经审批扩大依赖语义，会改变既有 run brainstorm/execute 可推进步骤的批准行为并破坏 E2E-15/16 契约。
复潮条件：用户明确批准入口级依赖阻断（新协议修订）且同步更新依赖阶段文档与全部回归锚后可重新评估。

## D-cli-entry-2o125aqk@v1 方案选择——阶梯文案统一 + 全流程选道留痕 + 前门弱提示·事后强信号·单源分发（方案 B）
状态：implemented
变更：2026-12-29-minimum-sufficient-routing
原编号：D-001@v1
锚点：src/flow.js:1337
最近确认：4af98da0
理由：用户选方案 B：三层齐修——①文案阶梯重排（micro 前置、去「默认快道」标签、补流程足够性判断维度与禁止单独理由清单）；②routing 全流程留痕（复用 flow-state.routing 推广到 thin/full/adopt，--route-basis 全流程可选参数，非 micro 自动选道 stderr 一行弱提示不阻断，decided_by: user 收紧须有用户原话，升档 reasons 落盘，adopt 支持 --micro 收编）；③防绕过走前门弱提示 + 事后强信号（route-hindsight 增加 thin-but-micro-shaped 确定性信号，下一变更同意门点名）——与 D-unmapped-190@v1「前门弱盘问＋事后强信号」同构；④选道规则单源在工具仓，平台纪律段/档案/心跳投影/前端展示同步单源口径。
复潮条件：无（用户选定）
