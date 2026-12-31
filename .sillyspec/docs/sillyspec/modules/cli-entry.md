---
schema_version: 1
doc_type: module-card
module_id: cli-entry
author: qinyi
created_at: 2026-06-03T07:42:00+08:00
updated_at: 2026-12-30T23:24:00+08:00
---
# cli-entry

## 职责

CLI 入口域——bin 垫片与 src/index.js 命令分发（子命令懒加载）、轻量道 flow 协议（flow*.js）、提交建议（commit-suggest）、跨会话交接（handoff）、hunk 归属等顶层命令面。

> R7 注记（2026-09-22）：2026-09-22-r7-protocol-surgery：新增 flow 命令族（src/flow.js 2-调用协议 start/done/amend-draft + src/flow-draft.js 机器起草；index.js case flow 接线）

> burst 注记（2026-09-23）：2026-09-22-stage-burst-fold：src/flow.js readFlowConfig 缺省 thin→legacy（:66/:76 两处，用户裁定 flow 族保留实验通道——显式 mode: thin 照旧生效）；协议面/命令面零改动，纯缺省值翻转

> freeze-integrity 注记（2026-10-12）：2026-10-12-close-trace-freeze-integrity：①FR-01 flow done 冻结面收敛为交付面单口径——filterCommittedFace 剔除 ownPrefix 保留子句（.sillyspec/ 只留 docs/），changeDir 工作树件 walk 删除（工件随归档目录本体留档，对齐 execute --done 沉淀资产面；空面哨兵恢复有效）；②FR-02 会话专属 worktree 内 flow done 增孤儿提交守卫——flow-parity.scanOrphanFace 扫本 worktree HEAD reflog（patch-id 等价去重），未覆盖交付面增量阻断收口（--accept-orphan-face 放行留痕 acceptedOrphanFace）；③FR-03 新顶层命令 `sillyspec patch-reanchor --change <名> [--spec-dir] [--json]`（index.js case patch-reanchor → src/patch-reanchor.js，归档悬空锚回写，幂等）

> agent-log 注记（2026-09-29）：2026-09-29-flow-agent-log-report：flow 族四子命令（start/status/done/amend-draft）在 change 解析+校验后接入 recordAgentLogInvocation（runCommand 入口同款，src/agent-session-log.js）——agent 会话日志登记 + POST /api/agent-logs 上报；context.change_key=flow change 名、quick_id 恒空；best-effort 失败静默不阻断协议面（协议见 docs/platform-agent-log-protocol.md）

> entry-table 注记（2026-11-29）：2026-11-29-flow-entry-table-acceptance：轻量道五节+双门——design v2 骨架新增第五节「入口与边界」（src/entry-table.js：parseEntryTable 有效行判定 + isEntryTableGeneration 无 anchor fail-closed；存量代别零影响）；approve 低行裁决门（低确定性行须引用 decisions.md 实际 D-xxx 或改高填依据，未裁决拒批+待裁决问题块）；done contract 子步（src/contract-reconcile.js：动词前缀行 git grep --untracked 对账、.md 归人判、异常 fail-closed，偏离阻断可 --accept-contract-drift 签收）；done acceptance 权威子步 + 预检 acceptance finding（src/flow-preflight.js acceptanceRequired/isAdoptedBrainstormDesign 同源谓词；--acceptance self|agent|skip 先校验后写盘、turbo 留痕）；flow status 验收清单块（只读预呈现）。详见 cli-entry.changelog.md 条目与 docs/sillyspec/file-lifecycle/stage-artifacts.md「轻量道（flow）产物」节。

## 定位

CLI 入口 + 命令分发 + 阶段执行引擎。`bin/sillyspec.js` 是 shebang 入口，`src/index.js` 负责命令路由（init / setup / progress / run / …），`src/run.js` 是 `sillyspec run` 的核心执行引擎，管理步骤流转、审批门禁、自动模式。不负责数据库层实现（委托 ProgressManager/DB）。

## 契约摘要
- **src/cli-result.js**（2026-12-24-agent-blackbox-contract）— 统一返回契约层单源：`CliResult` 结构（status/stage/reason_code/reason/next_actions/resume_command/required_reads/requires_user + 旧字段超集）、`REASON_CODES` 36 码（含 status·exit）、`renderBlockedHuman` 七段（stderr）/`renderOkTail`、`emitResult`（json stdout 唯一 JSON + emitted 标记）、`block`、`resolveRecovery`（恢复命令按当前状态现算）、`installResultFallback`（仅 `process.on('exit')` 钩子兜底，不包装 exit；stderr 单行 `sillyspec_result`）；`src/command-registry.js` 新增 `COMMAND_HELP`（63 顶层命令卡）/`COMMAND_ALIASES`/`canonicalCommands`/`renderHelp`（`sillyspec help [<命令>] [--json]`）；未知命令 exit 1 保持；`src/cli-error.js` 新增 `fatalReasonCode`；main catch / gate / derive / progress show / next / handoff / flow status / --wait --json 统一 CliResult 输出；flow 族 24 处 + run 族 6 处 + task-tick + worktree apply 回执接入七段/结构字段

- **src/ask-resume.js**（2026-12-24-agent-ask-resume；2026-12-25-agent-efficiency-review-fix FR-05 D-007@v2）— 无决策价值问询判定与恢复指引单源：`NO_QUESTION_CASES` 4 类 / `needsUserQuestion(caseKey, { authorized })`（'authorized-archive-end' 以真实授权态分岔，单参语义不变）/ `resumeHint` / **`archiveEndAuthorized(st)`**（`autopilot===true ∨ approval.channel==='user-instruction'`；confirm 非归档授权）；`src/run/prompt.js` 铁律段调用注入；flow.js 三处真实渲染点（归档断点行 / 执行相块③行 / flow status 归档相提示）经该谓词统一分岔

- **src/verify-reuse.js**（2026-12-24-agent-verify-reuse；2026-12-25-agent-efficiency-review-fix FR-03 D-005@v2 接入实际执行路径）— 验证证据复用五条件单源：`REUSE_CONDITIONS` / `canReuseEvidence` / `describeReuseRule` / `itemIdentity`（复用 flow-state `projectVerifyPlanItem` 投影，排除位置名）/ `evaluateReuseChecks`（codeSame=codeVersion 三分量 / commandAndEnvSame=command+cwd+repo∧checksConfigHash / inputAndScopeSame=身份∧anchorHash / trustedPassedEvidence=executed∧exit0∧outputSha256 / depsUnchanged=meta.depsHash 双方在场）/ `planVerifyReuse`（逐预期项决策，既有证据至多消费一次）；flow done micro 两处失效点先算可复用集 → `runVerifyPlan(reusableEvidence)` 命中项产出 `reused:true` 不执行；`evaluateVerifyEvidence` 对账与 pre-push/CI 全量门不变，v3 P2 测试账本零改动

- **src/output-slim.js**（2026-12-24-agent-output-slim；2026-12-25-agent-efficiency-review-fix FR-04 D-006@v2 分栏落渲染）— 全阶段输出精简与业务源码阅读顺序单源：`STAGE_OUTPUT_RULES`（7 形态 + default）、`stageOutputHint(key)`（prompt.js 传真键 stageName；未知回落）、`readOrderHint()`、**`HARD_RULE_ANCHORS` 九条 / `hardRuleLines({inquiryLine, slimLine, pathLine})`**（七形态恒在）、**`stageRuleLines(stage)`**（brainstorm=骨架命令 / plan=+输出纪律 / execute·archive=local.yaml+验证复用+输出纪律 / 未知回落全集）、`inquiryRuleLine`、`estimateTokens`（CJK≈1 token、其余 4 字符≈1 token，估算口径）；`src/run/prompt.js` 铁律块=hardRuleLines ∪ stageRuleLines(stageName)；flow.js v3 横幅相位化（执行相块 `executePhaseLines` 三落点：flow approve 输出 / 首次 task tick 回显 `deliveryDisciplineLines` / 首次 flow done 入口）；micro/v3 横幅与 master status 注入九条硬规则
- **src/eval-report.js**（2026-12-24-agent-eval-harness C1；2026-12-25-agent-efficiency-review-fix FR-01/FR-02 D-003@v1/D-004@v2）— 效率评估器：`parseSessionInput`（本地 JSONL ∪ SillyHub 导出 full.json 统一分发）/ `adaptPlatformExport`（tool_call→tool_use、stdout∧agent_event.tool_result→tool_result（is_error=null）、user_input→用户轮、runs Token 求和、截断/双源不一致进人工复核）/ `isPlatformExport`（export_version+logs 识别，fail-closed）/ `classifyCliResult`（查 `REASON_CODES` 真实码表分族：usage/change→usage_error、gate→verification_failure、其余 blocked；isError 无标记 / is_error 缺席→unknown 人工复核；help「用法:」不再命中）/ `deriveVerificationCommands`（项目自声明源：local.yaml commands/checks ∪ package.json 生命周期脚本 ∪ flow-state verify_plan 记录，不内置工具词表）/ `normalizeCommand` / 同族同款判定 / `crossCheckReports`（导出↔JSONL：toolCalls/工具名多重集/Token/时间范围）；`schemaVersion 2`，`verdict ∈ pass|fail|needs_human_review`；无有效输入（空目录/零 tool_use 零用户轮）→ `verdict=fail` + `no_valid_input` + exit 2；CLI 新增 `--project-root` / `--cross-check`；`COMMAND_HELP` 登记 eval-report 命令卡

- **src/index.js** — `main()` 解析 `process.argv`，路由到 `cmdInit` / `cmdSetup` / ProgressManager 子命令 / `runCommand`；支持 `--dir`、`--tool`、`--interactive`、`--json` 等全局选项
- **src/run.js** — `runCommand(args, cwd)` 为核心入口；`runStage()` 执行单个阶段的所有步骤；`runAutoMode()` 连续推进 brainstorm→plan→execute→verify；`completeStep()` / `skipStep()` 管理步骤状态变更
- **stageRegistry** (`src/stages/index.js`) — 阶段注册表，定义各阶段的步骤模板、输入输出规范、审批需求
- **auxiliaryStages** — 辅助阶段列表（scan / explore / quick / doctor / status），无需初始化变更即可运行
- **src/version.js** — 轻量 getVersion()（读 package.json 版本号，只依赖 fs/path/url），让 --version 等高频路径不付 init.js 重型交互库加载税；index.js 顶部静态 import
- **src/spec-dir-typo.js** — review.json missing 时检测 .sillyspec 的近似拼写变体目录（.silyspec/.sillyspc 等），命中给「路径疑似拼错」模糊匹配提示；独立模块避免 stage-review↔task-review 反向循环依赖。levenshtein 单一实现自 run/shared.js import（ql-20260819-015-65fa 去重复副本）
- **src/commit-suggest.js** — `sillyspec commit` 的语义收集 + conventional 建议（2026-08-21 G1-G3）：collectCommitContext 聚合 QUICKLOG/已勾 task/阶段产出三源生成建议 message，只建议不执行（确认权在人）。collectStagedArea（2026-08-28 ql-20260828-005，坑 same-main-staging-pollution）：`git diff --cached --name-only` 暂存区快照 + ownFiles 差集他者暂存告警——commit 提示与 worktree apply 成功路径两处消费（同 main 双会话共享暂存区的提交前可见性）

## 关键逻辑

```
main(argv)
  → 解析全局选项 → resolve targetDir
  → switch(command): init | setup | progress(sub) | run | ...

runCommand(args, cwd)
  → 解析 stageName + flags (--done/--skip/--status/--reset/--change/--output/--input)
  → ProgressManager.read(cwd) 获取进度
  → auxiliaryStages? → 直接执行，无需完整变更上下文
  → 否则: resolveChangeName → ensureStageSteps → runStage / showStatus / resetStage

runStage(pm, progress, stageName, cwd, changeName)
  → stageRegistry[stageName] 获取步骤模板
  → ensureStageSteps: 从模板同步到数据库
  → 遍历 steps: pending → checkApproval → triggerSync → outputStep(执行) → completeStep
  → 可选: skipApproval 模式跳过人工审批门禁
```

**worktree 副本漂移自动锚定**（2026-08-05，`run/command.js`，D-03@v1）：`runCommand` 入口算 `specBase` 后调 `detectWorktreeSpecDrift`；命中（cwd 落在 `.sillyspec/.runtime/worktrees/<change>/` 内的副本 spec，100% 误操作）时**不 exit(2)**，把 `specBase`/`specRoot`/`specDir` 重写为 `wt.mainSpecBase` + warn 提示已锚定主仓，流程继续——进度/产出落主仓、不再写分裂副本（pm 按锚定后的 specBase 重建）。其他 cwd 漂移（changeMissing、quick session drift）仍 `exit(2)`；显式 `--spec-dir` / 平台 `specRoot` 跳过自动锚定。**2026-08-06 增补**（坑 execute-runs-isolation，方案 A）：命中分支追加 `platformOpts.specDriftAnchor = wt.mainSpecBase`——下游 `.runtime` 根解析（`resolveRuntimeRoot`，`run/shared.js`）读此锚点落主仓，execute-runs / stage-reviews 不随 worktree cleanup 消失；**不**设 `specRoot`/`runtimeRoot`（否则触发平台 sentinel 副作用：误跳 `triggerSync`/`checkApproval`、误进平台渲染分支）。

**gate/derive 顶层命令 drift 锚定**（2026-08-07，`index.js` `case 'gate'`/`case 'derive'`，坑 execute-runs-isolation index 层遗留 gap）：上述 `run/command.js` 守卫只覆盖走 `runCommand` 的 plan/execute/verify/archive；`gate`/`derive` 是顶层命令不经 `runCommand`，worktree cwd 下 `specDriftAnchor` 不会被设 → `runGate`/`runDerive` 的 `resolveRuntimeRoot` 走本地兜底、execute-run-id marker 读副本 `.runtime`。修复：两 case 在未显式 `--spec-dir` 时同样调 `detectWorktreeSpecDrift(resolveSpecDir(dir))`，命中即向 `runGate`/`runDerive` 传 `specDriftAnchor=wt.mainSpecBase`（对齐 machine-interface 已扩展入参），使 execute 段 / task-reviews facet 的 marker 读取锚主仓 `.runtime`（与 execute 落点同源，不读随 cleanup 消失的副本）。显式 `--spec-dir` 跳过（与 `run/command.js` 守卫条件 `!specDir` 对称）。

**--done 底部推进锚定行**（2026-08-05，`run/complete.js`，问题 5）：`outputStep` 渲染的长 prompt 易被 tail 视窗截断，`completeStep` 在 `outputStep` 之后再打一行 `🚀 advanced to step <i+1>/<total>: <name>`，让 agent 不必二次 `grep step:` 确认是否真推进。

**execute 完成路径阶段级核验 warn**（2026-08-13-worktree-execute-loss-guard，D-002@v1，防空跑谎报）：`handleExecuteWorktreeCleanup`（`run/complete-handlers.js`）在 cleanup 之前调 `handleExecuteDeliverableCheck` —— 聚合最新 execute run 各 task review.json 的 `changedFiles`（主仓 repo 过滤 + `.sillyspec/`/meta.json 过滤），经 `findMissingDeliverables`（`src/worktree.js`）核验存在于 worktree 分支 tree 或 worktree 工作区；missing 列清单 warn（apply 将无源可复制）、`checked:false`（worktree 目录/分支不存在）保守提示人工确认、任何异常只 warn，均不影响 execute 完成（宽松非阻断）。

**平台接管声明 fail-closed 双入口**（2026-08-15 platform-takeover-declaration，D-B@v2，堵状态分裂）：`runCommand` 独立指针恢复链（不经 `resolvePlatformSpecDir`）在「无显式平台参数 + 指针与 platform-scan.json 皆缺失 + 项目根存在接管声明 `.sillyspec-platform-managed`」时 `exit(1)` + 三选项引导（重跑 scan 重建指针 / `platform disconnect` 解除托管 / 显式 `--spec-dir`）——堵指针被 cleanup/STALE 清理后 run/quick/scan 全 stage 命令静默落本地库的旁路（与 `resolvePlatformSpecDir` 抛 `PlatformManagedError` 的入口一行为一致）。声明由 `writePlatformPointer`（`run/shared.js`）三写落盘，无过期，唯一删除路径 = `platform disconnect` 三清。

**quick 关联变更存在性守卫**（2026-08-16，坑 quick-change-phantom-linked，`run/command.js`）：quick 的 `--change`/`--linked-changes` 解析为关联变更后，逐一 `existsSync(specRoot/changes/<name>)` 校验，缺失即 `exit(2)` 列幻影名 + 三条出路（起名不传 `--change`（sessionId 自动生成）/ 关联须预存且显式写法 `--linked-changes` / 建变更走 brainstorm）——quick 不建变更，链接幻影名必是笔误/语义误用（想给会话起名却传了 `--change`），f70c9c3 只修了「建幻影目录」后果，本守卫把误用拦在 flag 装载层。只检 CLI 显式装载值；持久化 guard.json 复用（run↔--done 之间变更可能被归档）与交互式选择不检；sessionId 形态（`--done --change quick-<8hex>`）在守卫之前已被特例放行。

**doctor --gc-unstamped-runs**（ql-20260908-006-5f04，`index.js` `case 'doctor'`）：一次性清扫已归档变更留下的无 `change` 戳 `execute-runs`。默认 dry-run，`--confirm` 才删。实现在 `doctor-diagnostics.js` `gcUnstampedExecuteRuns`，对齐 `--cleanup-ghosts` 旁路，**不接进 archive 热路径**。

## 注意事项

- `sillyspec init /path/to/project` 语法：第二个参数如果是路径会被当作 targetDir，而非子命令
- `runCommand` 中变更名解析逻辑复杂：优先 `--change` 参数 → `resolveChangeNameAuto` → 辅助阶段 fallback `'default'`
- `runAutoMode` 会连续推进多个阶段，中间若某步骤失败会中断并提示
- 审批门禁（approval）通过 `approvals` 表控制，`--skip-approval` 可绕过（仅限特定场景）
- `triggerSync` 在每步执行前触发，可能与外部平台（如飞书/GitHub）同步
- **apply / assess 自动 apply 消息同步**（坑3，`index.js`）：apply 与 assess 自动 apply 的用户面消息改为「`.sillyspec/changes/`、`.sillyspec/.runtime/`、`.sillyspec/quicklog/` 不自动 apply（worktree 进度/产物非交付物），模块文档 `.sillyspec/docs/` 会自动 apply 回主仓」——对齐 `worktree-apply.js#filterDeliverableFiles` 精细化过滤（保留 docs/、排除 changes/+.runtime/+quicklog/+meta.json）
- **apply / assess dirty 拦截 rescue 段**（2026-08-10-worktree-apply-dirty-resilient，`index.js`）：apply/assess 命中 step4.5/5a dirty fail-loud 拦截时，在 errors/reasons 主通道文本之后补结构化 rescue 段 `🆘 Rescue commands (N safe / M excluded，旁路 git apply，cp 后需手动 sillyspec worktree cleanup <wtName>):` + 逐行 cp 指令 + warnings（gated on `result.rescueCommands` / `assessment.rescueCommands` 非空，===null 时零影响）；rescue 指令由 `worktree-apply.js#generateRescueCommands` 逐文件四分类生成（SAFE-CP 给 cp、EXCLUDE-DIRTY/MISMATCH 进 warnings、DELETE 给 rm）
- **worktree cleanup 显式命令 blocked 提示 + reset force**（2026-08-13-worktree-execute-loss-guard，`index.js` + `run/command.js`）：显式 `sillyspec worktree cleanup <name>` 命中 fail-closed 保护（有未落主仓交付变更，D-001@v1）时输出 `🚫 拒绝清理：有未落主仓交付变更，请先 sillyspec worktree apply <name> 或 --force`；execute reset（`resetStage`）清理 worktree 显式传 `force:true`（D-006@v1，reset 语义即放弃 worktree 中未 apply 变更，交 apply 负责落地）
- **--takeover / --session / --skip-apply flag（2026-09-14-change-ownership-guards，FR-01/FR-02）**：
  - `worktree apply|cleanup <name> --takeover` — 所有权护栏显式强制接管口（index.js worktree 子命令层解析；他人且活跃被拒时解锁，放行后重写 owner=本会话留痕；**自动路径（assess）永不带**，人工 flag）
  - `--session <id>` — 显式会话标识（所有权三级解析最高优先级层，缺省 env `SILLYSPEC_SESSION_ID`，再缺省 `anon@<host>` 机器级降级）。双层注册：index.js worktree 子命令层（apply/cleanup/assess 的 `_guardChangeOwnership` 消费）+ `run/command.js` knownFlags/VALUE_FLAGS 白名单（run 链启动 `claimChangeOwner` 与 archive 链消费）；run 链 `--session-id` 形近拼法挂定向指引
  - `run archive --done --confirm --skip-apply` — 归档收口门显式跳过（run/command.js 白名单解析 `isSkipApply` → completeStep → `archiveChangeDirectory` gateOpts.skipApply 消费，skip-apply.record.json 留痕随归档包）
  - 所有权护栏公共件 `_guardChangeOwnership`（index.js worktree case 内）：锁内、实际动作前判归属——soft=false（显式 apply/cleanup）拒绝走结构化错误 + exit 1；soft=true（assess 自动 apply，护栏①最可能的旁路）软跳零落盘 + warning 指引（无人值守不越权也不阻断审计流）；放行分支接管重写 owner。`--check-only` 只读路径不校验

## 变更索引

见 `cli-entry.changelog.md`——历史条目已迁出；新条目直接追加 sidecar，勿写回本卡。

## 人工备注
<!-- MANUAL_NOTES_START -->
- ql-20260816-015-92f9 | A4 gate/derive specBase 统一（未纳入批次项）：machine-interface.js runGate/runDerive 的 pm 构造 + db 检查改 specRoot（原 resolveSpecDir(cwd) 与 specBase 两套事实源，平台/--spec-dir 模式读本地孤儿库恒无法核验）；index.js gate/derive case 用 resolvePlatformSpecDir 三合一接线（平台指针/--spec-dir/本地 fallback）；machine-interface 测试场景 9 夹具随修正语义更新；platform-interface-map 6 处行号漂移修正。
- ql-20260816-016-db7f | B10 usage 后 exit 0 修复（未纳入批次项，CLI#4）：docs 未知子命令 + progress 未知子命令/缺参共 7 处 usage 打印后由 break（exit 0）改 process.exit(2)——对齐 worktree/modules/runtime 家族口径，hook 拼错不再静默成功。
- ql-20260816-017-b1ca | B9 docs gate flag 白名单 + --paths 接线（未纳入批次项）：未知 --xxx exit 2（对齐 docs check 分支 / interface-contract §1.3b）、位置参数拒绝、--paths 透传 runDocsGate.checkOpts（原被忽略）、--paths 缺值 exit 2。
- 2026-09-08 | 2026-09-08-docs-fix-capability | docs 分派双形态（--from/--to 走 docs-migrate 新语义、无 flag 落回旧 migrateDocs 兼容）；docs check 白名单加 --no-exempt；FR-5 报告段 console.error→console.log（报告 stdout/诊断 stderr，gate 零改动面）；usage 补 docs migrate/--no-exempt 说明
- ql-20260816-019-a3bb | B11b docs 顶层 glob 边界（未纳入批次项，CLI#3）：docs-check walkGlob 加形态 0（根级 **/*.ext 递归——原被形态 2 误解析为字面目录 `**` 静默 0 命中全绿）+ 形态 3 目录字面量 statSync 检测（isDirectory 抛配置错误 exit 2——原 readFileSync EISDIR 裸崩 exit 1）。
- ql-20260816-021-120d | C14c init 绿地/棕地引导（未纳入批次项，上手#8）：cmdInit 早期（doInstall 前）捕获目录状态，棕地（有非隐藏源码）下一步 /sillyspec:scan + 提示、绿地（空目录）保留 /sillyspec:brainstorm；修复 init 事后检测会把自建 CLAUDE.md 误判为现有代码的坑。
- ql-20260816-026-7859 | E22 index.js 静态 import 闭包拆解（未纳入批次项，性能#2）：progress.js（db→node:sqlite 链）与 run/shared.js（stages 全家）两条顶层静态 import 改 main() 早退后动态加载——最轻命令 --version 实测 137→71ms（省 66ms，轻路径零加载），重路径无回退，行为零变化。
- ql-20260816-027-8083 | 22e-b lint 加未引用导出检测（未纳入批次项，性能#7）：check-syntax.mjs 第 3 段——src/ 非入口模块 export 符号零文本引用即报（宽松防误报）。首版 advisory（21 候选含同文件内部消费误报），死码候选登记债单待逐个确认。
<!-- MANUAL_NOTES_END -->

## 变更索引（表格，初始为空）
| 日期 | 变更名 | 摘要 |
|------|--------|------|
| 2026-09-07 | 2026-09-07-ir-stage-p3c | IR P3c：index.js 新 design-init case（--change/--force/--json/--spec-dir；幂等不覆盖，决策追踪表预填；缺 decisions exit 1 带指引） |
| 2026-09-08 | ql-20260908-006-5f04 | doctor `--gc-unstamped-runs [--confirm]`：usage + case 'doctor' 接线 gcUnstampedExecuteRuns（默认 dry-run）；存量无戳 execute-runs 清扫，不进 archive 热路径 |
| 2026-09-14 | 2026-09-14-quick-exit-tiered-gates | scope-audit 命令分支双出口接分级门禁画像（task-03 / FR-04 / D-008）：表格 [gate] 画像段（renderScopeAuditTable 按 gateProfile 存在性渲染，quick 会话出、full-flow 零输出）+ --json gateProfile 字段（computeChangeScopeAudit quick 模式增量——实时态透传 review.gateProfile / 冻结态旧记录按 rows 现算重放）；usage 补 [gate] 分级门禁画像说明 |
| 2026-09-14 | 2026-09-14-change-ownership-guards | worktree apply/cleanup `--takeover`（所有权显式强制接管，自动路径永不带）+ `--session <id>`（三级会话标识最高层，index.js 子命令层 + run/command.js 白名单双层注册）+ `run archive --done --confirm --skip-apply`（归档收口显式跳过留痕）；worktree case 内 `_guardChangeOwnership` 护栏公共件（锁内判归属，assess 软跳/显式拒绝双语义） |

## adoptPlanWaves proposal 档（2026-09-09-plan-derived）
plan-adopt-waves.js adoptPlanWaves 加 mode 参：proposal 只读产拓扑布局草稿（planMdDraft/rewritten，不落盘）供 postcheck 自动修复验证；write 档向后兼容（CLI 命令行为等价，测试锁定）。

- 2026-09-23-watcher-preview-progress：`progress show` 增 `--preview` flag（预览行独立段带徽标+证据引用，缺省零行为变化）；`handoff` 输出追加「机器预览态」段（有预览带段/无预览零段，best-effort）。测试锚 test/preview-outlet.test.mjs。

## 门接线注记（2026-09-27-gate-docs-cleanup）

- flow start：`--input` 触及前端页面或 UI（detectUiTouch 关键词+声明文件面扩展名双源，src/ui-visual.js）→ 输出「UI 变更执行须知」（advisory 引导：改前定基准、边改边对照、证据落 visual-evidence.md、视觉降级须用户裁决留痕）。
- flow done probes 子步双门执法：UI 视觉证据分级门（视觉降级无裁决留痕恒 error；ui_visual_gate 三档）+ hunk 归属门（未归因文件/跨变更竞争/在途残留；hunk_gate 三档，error 档阻断）。检测单点分别在 src/ui-visual.js 与 src/hunk-attribution.js（两新文件暂未入模块图 paths——归属本模块消费面）。

## 归属单一来源消费面接线（2026-12-18-shared-repo-change-ownership）

- `task tick`（`src/task-tick.js`）：勾选随交付入库的候选交付面改读 `resolveChangeOwnership` 快照——候选只取本变更 **own 且工作区有改动**的文件（`ownedWorkingFiles`，FR-04 零夹带），他侧/归属不明剔除并以「ownership 过滤：剔除他侧 N、归属不明 M」计数提示；无 own 候选时退回 `<交付文件…>` 占位符并提示「候选面为空（归属不明 N）」。**无 verified claim 的直接写入不再自动成为候选**（声明面不构成 own，PR 写入须经 Pre/Post 钩子产生 claim 或在独占 worktree 内）；快照 legacyFallback（无 git/无 baseline）或解析失败回退旧口径（`git status --porcelain -uall` 非 `.sillyspec/` 全量）。`collectCandidateDeliverables` 签名保留，新增可选 `ownership`。
- `module-impact --change`（`src/module-impact.js` `generateModuleImpactSkeleton`）：新增可选 `ownership`——传入时文件输入只取 `ownershipFacePaths(snapshot)`（own 文件面：文件级 own 或含 hunk 级 own；混合 ambiguous 文件不进，其 own 行由漂移面按 `anchorOwnership` 取），own 面为空沿用返回 `null`；未传时保持声明来源 / diff 来源（`resolveVerifyChangedFiles` 签名与语义不动）。**CLI 入口接线未做（如实留档）**：`src/index.js` 的 `module-impact --change` 分支仍未解析快照传入（plan 阶段 own 面为空会直接返回 null 令骨架无从生成，接线前须先定「own 面为空是否回退声明来源」口径）；plan --done 自动生成走 `plan-postcheck.js` 声明来源，不受影响。
- hunk 归属门 `runHunkAttributionGate` 新增可选 `ownership`：按 `anchorOwnership` 细分「提交面无本变更 own 行 → 他侧归因（ownership）」「同文件 own 行与他侧行混合 → 跨变更竞争（ownership）」，分桶与 warn|error|off 语义不变；`flow done` probes 子步已传入快照（task-04 接入）。
- session-pin 写入白名单（`flow start|done|approve|reject|amend-draft`、`run <stage> --done/--answer`、`task tick|done`、`review write`、`decisions add`、`worktree apply|cleanup`、`module-impact --change` 写文件；只读查询禁写）已在 `src/index.js` 命令分发层 `switch (command)` 之前接入（task-04：`sessionPinTarget(command, argv)` 白名单 → `writeSessionPin` fail-open）——此前钩子读不到 pin，claim.change 为 null，走唯一声明者规则。
- `flow done`（task-04 接入 ownership 口径，快照不可用/未传时逐字旧行为）：顶部解析快照 → 冻结面 `filterCommittedFace(returnExcluded)` 只保留含 own 证据文件（excluded 条目带 reason：committed-by-other / no-own-evidence）；提交面补丁 `buildOwnHunkPatch` 只含 own hunk（-U0 同参数切块，逐块 patchHash/Range 校验失配 → 整文件回退留痕 `fallbackWholeFile`；`excludedHunks` / `mixedHunks`（own+foreign）/ `ambiguousHunks`（own+归属不明）/ `hunkFilteredFiles` / `applyHint: git apply --unidiff-zero` 随 ownHunkMeta 写入 change-patch.json）；dirty 门 `--freeze-dirty` 仅声明面内 ambiguous 以显式声明并入并写 `flow-state.freeze_dirty`（contentSha256 + 三元锚点）；`--accept-dirty-gap` 记 `hunks[path]` 三元锚点，新增/异位重现 hunk 重新进缺口；评审漂移按 own 交付面 `ownershipDigest` 比较（旧冻结件缺字段回退旧判定）；蒸馏写入凭证经 `withReceipt` 写 `cli-claims-<change>.json`，终态 epilogue / 归档 pathspec / narrowed add 只认台账 own 路径（`preStateTrusted && writeVerified && afterHash===磁盘`），台账缺失输出「无归属蒸馏台账」不回退前缀扫描。

## Micro 范围声明消费面接线（2026-12-24-micro-scope-delivery-governance）

- 声明面单一源 `resolveDeclaredDeliveryFace({ changeDir, st, detailed?, keepSillyspecDocs?, repoKeys? })`（`src/change-list.js`）= design 清单 ∪ `micro_anchor.scope`（仅 `st.mode === 'micro'` 且 scope 非空数组；升档后 mode 已删 → 仅 design 清单，回填已按 scope 写入）。`flow.js` 八处 design 直解析（flow diff / 漂移 / 锚定 / 权威门 / 夹带 advisory / scopeAudit `planEntries`〔detailed 模式〕/ design 自证 / 评审包归属摘要）全部改经本函数（`parseFileChangeList(Detailed)` 在 flow.js 内标识符归零）；`flow-preflight` 声明面同源；`hunk-attribution.collectDeclaredFace` 并入 micro scope。
- 匹配语义 `scopeEntryMatches(file, entry)` = pathMatches 去 glob（精确 ∪ 尾斜杠目录前缀 ∪ 无尾斜杠目录前缀；独立归一不复用 normalizePath；glob 不参与 dirty 门/升档 out_of_scope，isDeclared 仍走 pathMatches 认 glob 的分叉保留）；`flow-micro.scopeMatchesPath` 退役、`evaluateMicroEscalation` out_of_scope 同源；`collectFreezeFiles.inFace` / `detectPatchDrift`·`deliveryFaceAnchoredAfter` 的 declaredSet / 夹带 advisory / `splitOwnVsForeignDiffFiles` own 优先与 foreign 排除 / `change-ownership` declared 标志 / `risk-recheck` 清单外信号（本地目录条目识别：路径列 `src/` 与 `src`）/ `flow-review-pack` 分类统一走本函数。
- micro 分支内预检前移（`flow done` 的 micro ledger 分支 `runVerifyPlan` 之前）：`collectCloseoutPreflight({ ownership: 顶部快照, anchor: null })` 零写盘——范围内 dirty 缺口阻断 exit 1（文案与既有预检块同步）优先于越界升档；`micro-out-of-scope` finding（`freeze.files` 中不匹配 scope 者）→ 渲染层 `escalateToV3`（升档写盘唯一入口，闭包 `escalateMicroOutOfScope`；出路仅「升档不可逆，范围修正在 v3 design 清单」）；通过置 `_microPreflightPassed` 使既有预检块对 micro 整块跳过；ledger 已 done 续跑走既有预检块（该块 `micro-out-of-scope` 同渲染）。
- 归属快照复用与四分量签名（`ownershipSnapshotSig({ cwd, specBase, ownership })`，`src/flow-preflight.js`；null/legacyFallback → null）：`head`=实时 `rev-parse HEAD`、`statusSha`=status -z 全量条目、`contentSha`=交付 dirty 文件（剔 `.sillyspec/**`）worktree 字节 + `ls-files -s -z` index blob、`claimsSig`=`.runtime/state` 下 write-claims/claims/cli-claims 文件 name:size:mtime。预检（micro 分支内或既有预检块）复用顶部快照（`collectCloseoutPreflight` 新增 `ownership` 入参，undefined 自解析 / 显式 null 或快照直接复用）并记录 `_preflightSig`；patch 冻结块入口（首次冻结与漂移重冻结）重算比对——一致复用（同次收口恰 1 次归属解析）、任一漂移重解析 1 次留痕并供 `acceptedGapCovers` 用新锚点、无签名/签名不可得保守重解析留痕（防御分支，D-016）；patch 已 done 幂等跳过不重解析。
- 执行期事实（D-014/D-015/D-016）：hunk 归属门声明面并入 micro scope；glob-only 声明面维持既有 advisory 放行；验证后 HEAD 前进由既有归档守卫 meta_drift 保守阻断（非归档），patch 已 done 续跑新增 own 提交先踏 ledger 证据 meta_drift 失效重跑、预检重记签名。


## handoff 评审恢复三形态检测（2026-12-30-master-status-consistency）

- `src/handoff.js`：`detectReviewPending({specRoot, changeName, currentStage, stageData})` 只查当前变更当前 stage 的 marker 登记（不全量扫全局 stage-reviews）；已消费（阶段 completed 或评审步骤 completed）/无登记 → null。三形态：A 登记在场 review.json 缺失 / B review.json 在场但 verdict 未落（含 register-stage-review 骨架占位：双 cannot_verify + reviewerNotes 骨架标记 → MUST 归 B 不误判 C）/ C verdict 已落（含 fail）但评审步未 --done 消费。
- `buildHandoff` 返回增量 `reviewPending: { form, runId, verdict? } | null`（--json 字段名 `reviewPending`，verdict 仅形态 C）；文本输出对应恢复命令（A/B）或「评审结论已出待消费」+ 按 verdict 分叉指引（C，不提示重跑评审）。

## 按需独立评审（2026-12-30-review-on-demand-simplification）

- `src/flow-review.js` `classifyReviewNeed`：默认 `required=false`（仅 `review_force===true` / `flow start --review` 时 `required=true`）；危险证据信号（承诺词/盲维实质作答/不可逆面/diff 原语/决策密度/交付边界载体）仅作非阻断风险提示 `riskHints`；1/4 抽查采样关闭（`sampled` 恒 false，`sampleBucket` 保留兼容不参与定档）。
- `flow done` review 子步：默认豁免 + 风险提示输出（`review_binding=exempt` / `substeps.review=done`），显式要求时既有任务书/review.json/派发幂等/内容指纹/FAIL 阻断/PASS 归档链路不变；`flow-parity.js` 回执豁免行文案按需化；`machine-interface.js` gate 预检 stage review 提示按需化。
- 确定性检查零改动：实测门（test/lint）、验证证据一致性、交付归属/范围对账、risk-recheck、验收门、micro 升档不变。
