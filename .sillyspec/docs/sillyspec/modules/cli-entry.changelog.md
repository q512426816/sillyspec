# cli-entry 变更索引

> 由 sillyspec modules split-changelog 自模块卡迁出；新条目继续追加到本文件，勿写回模块卡。

- 2026-12-29 最终裁决 | Micro 免规格审批直接执行（D-017@v1）：删审批 token/Ed25519/凭据文件/--approval-token，flow start micro 不写批准字段、flow approve micro 无写盘、flow done micro 免规格审批门与自动归档免问询；Hook 未升档 micro 放行；升档清旧审批并需显式用户确认；scope/验证计划/调查收口纪律保留；平台端点删除与免审批投影
- 2026-12-29-minimum-sufficient-routing（返修 task-12~16）| Micro 体验返修：auto-selected micro 审批改平台签发 --approval-token（HMAC 绑定 change+spec digest+exp+nonce，禁止裸自批）；flow start/status 前置展示预计验证项；scope 自动候选仅保留真实路径；Micro 调查/收口纪律文案同步。
- ql-20260807-001-a260 | gate/derive 顶层命令补 worktree drift 锚定：未显式 --spec-dir 时 detectWorktreeSpecDrift(resolveSpecDir(dir)) 命中即向 runGate/runDerive 传 specDriftAnchor（对齐 machine-interface 已扩展入参），execute/task-reviews marker 读主仓 .runtime（补 test/gate-derive-spec-drift.test.mjs 3 场景 e2e）。
- 2026-08-10-platform-progress-sync | platform case 新增 `pull` 子命令（--change 单变更 / 无参先 pullList 再逐个 pull）+ `resolve` 子命令（三 flag --keep-local/--take-platform/--abort 互斥校验，多/缺均报错）+ `status` 扩展（collectStatus：落后标记 + 未决冲突列表）；stage case block（brainstorm/plan/execute/verify/archive）runCommand 前 + platform approve 前注入 `triggerPullActiveChange`/`triggerPull`（下行拉最新避免过期状态审批）；help 文本同步加 pull/resolve 行。
- 2026-08-10-worktree-apply-dirty-resilient | apply/assess dirty 拦截补结构化 rescue 打印段（gated on rescueCommands 非空）：`🆘 Rescue commands (N safe / M excluded)` + 逐行 cp 指令（`generateRescueCommands` 逐文件四分类），旁路 git apply，cp 后提示手动 worktree cleanup；纯 additive，`rescueCommands===null` 零影响。
- 2026-08-13-worktree-execute-loss-guard | execute 完成路径阶段级核验 warn（`handleExecuteDeliverableCheck` + `findMissingDeliverables`，聚合最新 execute run 各 task review.changedFiles 核验落盘，防空跑谎报 D-002@v1）+ 显式 worktree cleanup 命令 blocked 分支（D-001@v1）+ execute reset 清理 worktree 显式 `force:true`（D-006@v1）。
- 2026-08-16-state-machine-fail-open | 状态机 fail-open 组修复（self-audit 批次②）：--done 补 checkTransition 转换守卫（含 fromStageData，D-004@v1）；status/doctor 只读短路（READONLY_AUXILIARY_STAGES，D-005@v2，不 initChange/不 seed steps/不刷 lastActive）；auxiliary 不写 currentStage（stage.js，D-003@v1）；gate 失败消费侧 `stageCompleted===false` → process.exitCode=1（D-002@v2，覆盖 rollback + scan 非平台 post-check）；brainstorm auto-create 按活跃变更数 gating（D-006@v1）；回归测试 state-machine-guards.test.mjs 29 断言。配套 docs/sillyspec/platform-interface-map.md 锚点行号重校。
- ql-20260816-003-8a14 | quick 关联变更存在性守卫：--change/--linked-changes 装载的 linkedChanges 逐一 existsSync 校验，幻影名 exit(2) + 三条出路文案（坑 quick-change-phantom-linked，f70c9c3 后误用仍被静默接受的剩余面）。
- ql-20260816-008-c809 | auto 顶层别名补 `case 'auto':` 路由（index.js 别名组，runCommand 已支持 auto 模式）——原 usage/topCommands 列了 auto 但 switch 无 case，`sillyspec auto` 报未知命令且 did-you-mean 自指（self-audit-2026-08-16 C14）。
- 2026-08-18-platform-map-auto-anchors | docs check 子命令增 --fix/--dry-run flag（BARE_FLAGS 白名单 + fixActive + applyFixes 写回 + fixReport；未知 flag exit 2 语义不变；无新 flag 时与旧版逐字节一致）。写回逻辑在 docs-consistency 模块（src/docs-check.js），本模块只记路由层。
- 2026-09-07-endpoint-baseline | index.js endpoints case 子分发：新增 baseline 分支（--change/--spec-dir/--json；worktree 主仓锚定双保险——git-dir≠common-dir 判定 + detectWorktreeSpecDrift 恒跑兜显式副本漏锚）；extract 分支零语义变化。execute.js Step3 增基线指引一行。
- ql-20260908-006-5f04 | doctor `--gc-unstamped-runs [--confirm]`：usage + case 'doctor' 接线 gcUnstampedExecuteRuns（默认 dry-run）；存量无戳 execute-runs 清扫，不进 archive 热路径。
- 2026-09-09-plan-derived | adoptPlanWaves proposal 档（只读草稿 + rewritten/conflicts）
- ql-20260911-017-0c35 | change-rename 入口新名日期前缀门禁（assertDatedChangeName，非日期前缀新名 exit 2；2026-09-11 实证 friction-signal-hint 重命名丢前缀被静默物化）
- ql-20260911-029-2892 | 紧急包小修：index.js next --apply 的 ESM __dirname ReferenceError 改 fileURLToPath；modules resolve --json 死条件改用顶层 json 变量
- ql-20260912-008-8eff | flag 值位守卫全量收口（52 三元形+解析器 5 分支）：值位为 flag 名/缺值视为未提供——--change --json 不再吞 flag
| 2026-10-07 | 2026-10-07-unify-close-trace | flow done 收尾留痕双轨统一（缺陷 thin-flow-done-no-scope-audit-snapshot 修复方向③）：flow-parity 新导出 writeCloseTraceArtifacts（一次写齐 change.patch/change-patch.json + scope-audit.patch/scope-audit.json 四件，同一 patchText 一次 sha256 双套同锚；空 patch 双标 failed 不落 patch 文件）与 buildThinSnapshotRows（thin 三态行纯函数：filterDeliverableFiles × pathMatches，stats 缺档 null 不出伪数据）；flow done 留档块改走共用函数（既有键结构/口径/console 前缀不变），冻结面排除面追加 scope-audit.json/patch（防重跑自嵌入）。thin/heavy 双通道留痕自此对称，读侧回退（2026-10-07-scope-audit-thin-patch-replay）退化为存量兜底；test/close-trace-unified.test.mjs 6 夹具 + flowdone-disposition-drift 增量断言。 |
| 2026-10-09 | 2026-10-09-close-trace-single-set | 收口留痕单套统一（用户裁决一套留痕）：writeCloseTraceArtifacts 改只写 change.patch + change-patch.json 两件——原 scope-audit.json 对账面（mode/ok/degradedReason/baseAnchor/totals/rows/excluded/closedBy/repos）并入 change-patch.json 的 scopeAudit 子对象，顶级键原位不动（fr-index/knowledge-graph/漂移检测与平台 assets.py 等顶级字段读方零改动）；scope-audit.json/.patch 停写，读侧旧名兼容链兜存量归档（247 个不动）。flow done 留档消息改单套措辞，自嵌入排除清单四名全保留（legacy 防护——旧轮冻结件可能仍含 scope-audit.*）。 |
- 2026-10-09-verify-reuse-friction | wt-commit 跨仓 worktree 识别（D-006@v1）——cwd 推断正则捕 <change>--<repoKey> 整段后：仅当后缀命中 repos 注册表（local.yaml）且剥出候选是已知变更目录才剥；全段命中已知变更不剥（防变更真名恰以 --repoKey 结尾误剥）；均不中原样透传（现状行为）。回归 test/wt-commit-crossrepo-infer.test.mjs。
| 2026-10-12 | 2026-10-12-approve-channel-attest | dogfood 实证驱动（2026-10-10~12 fire-equipment 会话复盘，子代理取证）：8 次 fl |
| 2026-10-12 | 2026-10-12-cli-friction-signal | dogfood 实证驱动（fire-equipment 会话复盘·子代理A/B取证）：a) deps 门控阻断首条只有标 |
| 2026-10-12 | 2026-10-12-close-trace-freeze-integrity | 平台仓 2026-10-12-ws-ref-ws-name 归档暴露收口留痕三缺陷（实证核查）：①轻量道 change. |
| 2026-10-13 | 2026-10-12-closeout-task-guidance | 今日三次「哨兵抓收口型任务零证据」复盘结论落地（fire-dogfood-retrospective / verify- |
| 2026-10-12 | 2026-10-12-review-probe-injection | dogfood 实证驱动（fire-equipment 会话复盘）：三个生产缺陷（dva 双注册、MyBatis 别名冲 |
| 2026-10-12 | 2026-10-12-thick-taskbook-cli | dogfood 实证驱动（fire-equipment 复盘·子代理C取证）：厚档阶段评审（brainstorm/pla |
| 2026-10-12 | 2026-10-12-thin-module-gate-and-feed | 轻量变更（默认主流程）收口不产模块文档增量：未登记模块图的交付目录致 FR 蒸馏落伪域 auto-*（静默）、知识图谱模 |
| 2026-10-12 | 2026-10-12-tick-evidence-multi-anchor | dogfood 实证驱动（fire-equipment 会话复盘）：限流 429 截断会话时 task-02 的构建证据 |
| 2026-10-13 | 2026-10-13-batchtick-evidence-domain-hint | 动机：agent dogfood 反馈两条摩擦（同会话正面评价断点续跑/评审链路）。①单拍勾选硬门证据盲：活真干完、每  |
| 2026-10-13 | 2026-10-13-cli-pit-fix-batch | 四例 CLI 摩擦坑修复（前会话已实证写好，倒推收尾）：①FR 域路由降级告警接专用命令 tests --redomai |
| 2026-10-13 | 2026-10-13-cross-repo-baseline-anchor | 动机：thin 手工交付的跨仓对账无基线锚——collectRepoActual 四级档位里 thin 落 B 档（HE |
| 2026-10-13 | 2026-10-13-declared-paren-strip | 动机：平台仓消费方冒烟实证（multi-agent-platform 仓 docs/sillyspec/flow-dif |
| 2026-10-13 | 2026-10-13-design-question-autorepair | 动机：sess_dcb57f25 实证（变更 2026-10-13-multiturn-changeid-misjudg |
| 2026-10-13 | 2026-10-13-extract-head-guard | 动机：本会话自身实证——flow start --input 动机文本里出现未闭合全角左括号字面量时，续行合并的不平衡判 |
| 2026-10-13 | 2026-10-13-flow-diff-cmd | 动机：change 粒度的文件统计查询口缺失——数据两态俱在但无展示入口：归档变更有 change-patch.json |
| 2026-10-13 | 2026-10-13-sync-ledger-tombstone | 幽灵变更事故（2026-10-13-new-change-e5a27813，multi-agent-platform 仓 |
| 2026-10-13 | 2026-10-13-thin-empty-face-crosscheck | 动机：multi-agent-platform 仓 docs/sillyspec/thin-done-empty-fac |
| 2026-10-13 | 2026-10-13-thin-sync-stage | 平台变更中心「进行中」列表的轻量变更不显示「轻量」徽章：CLI 对 thin 变更上行的 changes[0].curr |
| 2026-10-14 | 2026-10-14-decision-id-p2-hardening | 轻量道防复潮段头补跨变更引用形态指引（变更名#D-xxx@vN——同号不同变更互不相干） |
| 2026-10-14 | 2026-10-14-guide-anchor-adopt-proto | sess_fb51d988 实证：CLI 已把含原型分级/真码五要素的完整步骤指引落盘 step-guides（5294 |
| 2026-10-14 | 2026-10-14-patch-refreeze-missing-artifact | flow done 重入幂等跳过只认子步状态不认产物存在性：patch 子步标记 done 后若 change.patc |
| 2026-10-13 | 2026-10-14-prestage-consent-gate | 选道双峰问题：659 个归档变更中「头脑风暴预段+轻量收编」中道仅 3 例（1.4%），其余全轻量或完整五阶段。诊断（本 |
| 2026-10-14 | 2026-10-14-redomain-domain-arg-normalize | flow done 收口提示的 FR 域迁移命令照抄必败：提示语给 --from fr/auto-backend 形态（ |
| 2026-10-14 | 2026-10-14-supersedes-mislink-and-change-display | 轻量道防复潮注入行加变更名限定（flow.js 经 decisionChangeQualifier 渲染「变更 <名>」/「变更未记录」）——同号决策条目脱离上下文可定位 |
| 2026-10-14 | 2026-10-14-thin-turbo-mode | 轻量变更 |
| 2026-10-14 | 2026-10-14-tick-burst-sidecar-gate | flow done 节奏门接线：事件流检测为空时回退读 task-ticks.jsonl 侧车判突发（detectTickBurst），检出走既有 resolveBatchTickAction（证据完备=advisory+batch_ticked，零证据维持硬拒）；拒收文案来源感知（侧车时戳 vs 事件流） |
| 2026-10-14 | 2026-10-14-timeline-ticktime-anchor-scope | watcher timeline 接线：loadChangeTasks 侧车 tickLog 透传 + resolveCommitAnchors 带变更名收敛锚——跨变更 task token 撞车误锚清偿，勾选时刻侧车精确值直显 |
| 2026-10-14 | 2026-10-14-turbo-guide-tier-copy | 评审 P3 清偿：--turbo --thick 同给时 start 极速指引行只查 flag 不查 tier（flow |
| 2026-10-15 | 2026-10-15-decision-anchor-backfill | 效果评估实证（用户问「新变更图谱为何不关联代码」）：决策↔代码的图谱边唯一来源是条目「锚点：」字段，… |
| 2026-10-15 | 2026-10-15-decision-redomain | 用户指令：平台仓存量决策迁真域。背景：模块路径 glob 匹配失效（2026-10-15-modul… |
| 2026-10-15 | 2026-10-15-harvest-title-clarify | 收割条目标题自解释：机制词（槽4/收割）退出 D-001 标题，出处归 frontmatter
| 2026-10-15 | 2026-10-15-module-path-glob-match | 用户实测发现（平台仓）：FR 沉淀持续落 auto-* 伪域（7 个域 92 条全是近两天新变更）、… |
| 2026-10-15 | 2026-10-15-pitfall-batch-clearance | 消费仓 multi-agent-platform 变更 2026-10-14-admin-server-status 全 |
| 2026-10-15 | 2026-10-15-session-forensics | 会话取证命令 sillyspec diagnose——对照 Superpowers diagnosi… |
| 2026-10-15 | 2026-10-15-thin-inject-telemetry | 效果评估实证：轻量道 flow start 知识注入路径（src/flow.js renderThinKnowledge |
| 2026-10-15 | 2026-10-15-thin-query-slim | 效果评估实证两处：①thin 道 flow start 知识匹配查询用整段 --input（含成功标准段的文件路径/测试 |
| 2026-10-15 | 2026-10-15-title-label-skip | 标题/摘要提取对段头行免疫：标签行跳过取次行+复合词白名单+模块索引摘要同源+模板首行改概括句+存量… |
| 2026-10-15 | 2026-10-15-ui-proto-form-config | 四例原型形态偏档（fire-equipment/deploy-release-notes/knowl… |
| 2026-10-15 | 2026-10-15-vector-switch-discoverability | 效果评估清偿批 B1 收尾缺口（用户问出）：向量开关 knowledge.vector_search… |
| 2026-10-16 | 2026-10-16-fix-downstream-tool-defects | 修复 2026-10-16 下游跑流程实证的三条工具缺陷（spec 树删除被拉取复活、verify … |
| 2026-10-16 | 2026-10-16-short-change-title | 变更标题提炼为 30 字内自然断点短句 |
| 2026-10-16 | 2026-10-16-title-range-gate | 变更标题强制 10 到 30 字命名 |
| 2026-10-17 | 2026-10-17-archive-terminal-sync-strict | 归档终态同步强校验——文件树半态显性化 |
| 2026-10-16 | 2026-10-17-tick-timing-source | 勾选时点判定换源tick时戳流 |
| 2026-10-18 | 2026-10-18-runtime-relayout | runtime 目录分层重排与归档回收 |
| 2026-10-19 | 2026-10-19-approve-gate-tick-nudge | 批准门实校验与任务勾选现场提醒 |
| 2026-10-19 | 2026-10-19-cross-repo-face-tool-filter | 跨仓冻结面剔模板与脱敏 |
| 2026-10-19 | 2026-10-19-freeze-filter-tool-scaffold | 冻结面剔除工具治理模板 |
| 2026-10-19 | 2026-10-19-thin-empty-face-cross-repo-freeze | 薄变更空面跨仓冻结补留档 |
| 2026-10-19 | 2026-10-19-thin-order-canon | 轻量道顺序正典与文案面统一 |
| 2026-10-20 | 2026-10-19-thin-review-dispatch-verbatim | 轻量评审任务书派发原样复制与归属切分 |
| 2026-10-19 | 2026-10-19-thin-review-material-pack | 轻量评审任务书预消化材料包 |
| 2026-10-19 | 2026-10-19-undeclared-cross-repo-probe | 未标注跨仓交付窗口探测 |
| 2026-10-20 | 2026-10-20-cli-worktree-cwd-anchor | CLI worktree 内跑自动锚定主仓根 |
| 2026-10-20 | 2026-10-20-closeout-roundtrip-slim | 自会话耗时画像实证（用户裁决：考虑清楚优化好）：收口往返是全量测试外第二大真实成本——①review… |
| 2026-10-20 | 2026-10-20-distill-abnormal-upgrade-fix | 修复蒸馏异态升厚触发器死代码 |
| 2026-10-20 | 2026-10-20-proto-provenance-hardline | dsh 会话 sess_a6c2804d 实证（用户裁决：平台仓不应单独做事，一切由工具引导驾驭）：… |
| 2026-10-20 | 2026-10-20-thin-user-decision-record | 轻量道执行期用户决策当场落盘提示 |
| 2026-10-23 | 2026-10-21-knowledge-tier-denoise | 知识库分级治理：注入去噪、缓存止血与存量清偿 |
| 2026-10-21 | 2026-10-21-known-failures-unescape | known_failures 三读侧 YAML 反转义对称 |
| 2026-10-21 | 2026-10-21-p0-p1-hardening | P0/P1 硬化：评审回收链与门禁接缝修复 |
| 2026-10-21 | 2026-10-21-protocol-tax | 砍协议税：心跳往返合并＋输出增量＋计时观测 |
| 2026-10-21 | 2026-10-21-review-dispatch-answer-salvage | 修独立评审回收链：answer 原文兜底 |
| 2026-10-20 | 2026-10-21-review-rerun-scope | 评审子代会话画像实证（用户裁决：改）：评审思考面合理、复跑面不合理——ui-proto 评审内部两轮… |
| 2026-10-23 | 2026-10-23-config-validate-skill | config validate 与配置引导技能 |
| 2026-10-22 | 2026-10-23-dirty-gate-ignore | dirty 门已知残渣忽略配置键 |
| 2026-10-22 | 2026-10-23-flow-done-preflight | flow done 收口预检一次报全 |
| 2026-10-22 | 2026-10-23-flow-verify-drafts | flow verify-drafts 起草自查只读命令 |
| 2026-10-23 | 2026-10-23-fr-regress-default-off | FR 回归层缺省关闭 |
| 2026-10-23 | 2026-10-23-knowledge-scope-inject | 知识注入作用域（全部/仓库/模块/关键词） |
| 2026-10-23 | 2026-10-23-push-plan-anchor-batch-perf | push 计划层锚点批量解析提速 |
| 2026-10-23 | 2026-10-23-push-review-debt | 清偿push评审三发现：守卫测试与警示 |
| 2026-10-23 | 2026-10-23-push-squash | 推送前按变更压扁本地未推送提交 |
| 2026-10-23 | 2026-10-23-review-inline-dispatch | 评审派发平台通道单调用化 |
| 2026-10-22 | 2026-10-23-turbo-docs-auto | turbo docs-auto 常设授权档 |
| 2026-10-25 | 2026-10-24-flow-done-review-artifact-drift-loop | 复审交付面锚定与评审开放态收敛判定；动机：倒推收编 2026-10-24 中断会话留在工作区的在途六… |
| 2026-10-28 | 2026-10-28-cp-review-debt | checkpoint 评审三债清偿：口径统一与链校验解耦 |
| 2026-10-28 | 2026-10-28-overlap-route | target-file 重叠事前路由：检测与分流提示 |
| 2026-10-28 | 2026-10-28-shadow-checkpoint | 任务勾选即影子存档，随时读档回滚 |
| 2026-10-28 | 2026-10-29-open-metrics-gate | 收口开放指标门与假测试评审判据 |
| 2026-11-02 | 2026-11-02-constraint-mechanize | 约束力机制化：规约 00 反例与事故转写字段 |
| 2026-11-02 | 2026-11-02-knowledge-engine-tail | 检索引擎遗留收尾：向量融合与图卫生 |
| 2026-11-02 | 2026-11-02-knowledge-fusion | 检索融合与消费面 scope 键统一 |
| 2026-11-02 | 2026-11-02-knowledge-rank-denoise | 知识检索排序与降噪：四类缺陷转绿 |
| 2026-11-02 | 2026-11-02-slot4-harvest-retire | 槽4 底稿收割源头下线 |
| 2026-11-03 | 2026-11-04-knowledge-search-positional | knowledge search 支持位置参数形态 |
| 2026-11-04 | 2026-11-04-sync-fail-silent-fix | platform sync 失败静默与慢链路全量对账修复 |
| 2026-11-05 | 2026-11-05-knowledge-search-observability | 知识检索观测补盲与向量质量收口 |
| 2026-11-06 | 2026-11-06-knowledge-propose-body-file | 知识提议命令支持从文件读正文 |
| 2026-11-08 | 2026-11-08-bare-commit-attribution-narrow | 裸提交归属判定细分收窄冻结面 |
| 2026-11-08 | 2026-11-08-flow-askuser-confirm | 轻量变更确认环节改用工具问询 |
| 2026-11-09 | 2026-11-09-archive-landing-visibility | 归档落库终态可见性与 doctor 残留检查 |
| 2026-11-09 | 2026-11-09-terminal-sync-background | 终态同步后台化三态marker补报免卡前台 |
| 2026-11-11 | 2026-11-11-deps-hub-symbol-narrow | 枢纽模块回归面按触达导出符号收敛 |
| 2026-11-11 | 2026-11-11-push-shell-token-tolerance | push 命令容忍 shell 残留并透出完整错误 |
| 2026-11-12 | 2026-11-12-freeze-decision-recall | 2026-11-12-freeze-decision-recall |
| 2026-11-15 | 2026-11-15-change-key-visibility | 变更创建时向用户展示完整 key 与名称 |
| 2026-11-19 | 2026-11-19-closeout-noise-fix | 收口对账降噪：删除面误报与dirty缺口口径 |
| 2026-11-19 | 2026-11-19-pitfall-trio-closeout | flow done 三坑修复倒推收编：归档自愈与冻结披露 |
| 2026-11-21 | 2026-11-21-prompt-microdesign-pack | 阶段提示词吸收微设计技巧包 |
| 2026-11-22 | 2026-11-22-tasks-blocked-by | 轻量任务清单阻塞依赖行支持 |
| 2026-11-24 | 2026-11-24-token-commit-change-dir-attribution | flow done 收口提交归属收窄：无名 task 提交按触及的变更目录与作者身份判定——他侧提交不再触发假的审计时点漂移、不进冻结补丁（实证：补丁由 34 文件回到 14）；修正「提他变更名又带 task token」被误判的回归；新增「归属分不清」提示点名分不清的提交；`detectPatchDrift` / `deliveryFaceAnchoredAfter` / `filterCommittedFace` 增可选入参 |
| 2026-11-26 | 2026-11-26-flow-help-flag-shortcircuit | flow 帮助旗标短路不再误立项 |
| 2026-11-27 | 2026-11-27-changes-dir-platform-default | 2026-11-27-changes-dir-platform-default |
| 2026-11-28 | 2026-11-28-design-file-list-h1-heading | design 文件清单节兼容任意标题层级 |
| 2026-11-28 | 2026-11-28-dirty-gate-deliverable-scope | 共享仓 dirty 门按交付面收窄放行 |
| 2026-11-28 | 2026-11-28-spec-downstream-write-arbitration | spec 树下行覆盖加本地优先仲裁 |
- 2026-11-29-flow-entry-table-acceptance | 轻量道五节+双门：design v2 骨架新增第五节「入口与边界」五列表（entry-table.js parseEntryTable/isEntryTableGeneration——无 anchor fail-closed，entries 节仅替换 answered 判定）；approve 低行裁决门（低确定性行须引用 decisions.md 实际 D-xxx 或改高填依据，未裁决拒批+待裁决问题块）；done contract 子步（contract-reconcile.js 四类动词行 git grep --untracked -F -e 对账，.md 归人判，异常 fail-closed，偏离阻断可 --accept-contract-drift 签收）；done acceptance 权威子步 + 预检 acceptance finding（acceptanceRequired/isAdoptedBrainstormDesign 同源谓词，验收清单渲染，--acceptance self|agent|skip 先校验后写盘，turbo 留痕）；flow status 验收清单块（只读预呈现）；start 横幅五节+契约格式+验收预告。存量代别与 adopted brainstorm 零影响。
| 2026-11-29 | 2026-11-29-flow-robustness | flow 命令入口防御加固两项 |
| 2026-11-29 | 2026-11-29-verify-retire-residual-sweep | verify 退役残留清扫：逻辑与说明同步四阶段 |
| 2026-11-30 | 2026-11-30-cli-rejection-matrix | CLI 拒绝矩阵与用法错退出码 |
| 2026-11-30 | 2026-11-30-command-registry | 命令变更名参数注册表单源 |
| 2026-11-30 | 2026-11-30-failsoft-undef-fixes | 修复审计实测确认的6处代码缺陷；全仓 ESLint 机械扫描+主控逐条读码核验发现：run auto… |
| 2026-11-30 | 2026-11-30-flow-autobind-runtime-root | flow 自动绑定接通 runtime root |
| 2026-11-30 | 2026-11-30-freeze-declared-governance-face | 冻结面声明优先与 docs 归属过滤 |
| 2026-11-30 | 2026-11-30-git-read-failclosed | 门禁读侧 git 失败改不可判定不放行；审计遗留：gitQuiet() // '' 把 git 失败… |
| 2026-11-30 | 2026-11-30-index-arg-sanitize | indo CLI 参数消毒补齐三处 |
| 2026-11-30 | 2026-11-30-lint-undef-gate | lint 门纳入 ESLint 未声明变量检测；根因治理：本日审计 4 处 no-undef 存活的… |
| 2026-11-30 | 2026-11-30-review-open-finding | 评审清单补开放发现项，抓更简单方案与既有覆盖 |
| 2026-11-30 | 2026-11-30-runtime-root-passthrough | runtime root 透传补齐 |
| 2026-12-01 | 2026-12-01-flow-done-archive-landing-semantics | 修正 flow done 归档未落库的假成功输出 |
| 2026-12-01 | 2026-12-01-flow-reject-platform-sync | flow reject 补平台终态上行；上轮实证工具面缺口：flow reject 只写本地 flo… |
| 2026-12-01 | 2026-12-02-land-two-pitfall-fixes | 落库两处坑修与漏交回归测试 |
| 2026-12-03 | 2026-12-03-closeout-guidance-polish | 收口与勾选输出面四处指引防错收敛；动机：dogfood 实证四处磨手——蒸馏面落库指引 pathsp… |
| 2026-12-03 | 2026-12-03-knowledge-layering | 知识库三层分层CLI支持与本地检索叠加 |
| 2026-12-04 | 2026-12-04-cli-defect-fixes | 修复 CLI 四缺陷：错误呈现、提交与归档 |
| 2026-12-04 | 2026-12-04-review-pipeline-tiers | 轻量评审三档化与误报收敛 |
| 2026-12-11 | 2026-12-11-cross-repo-probe-attribution | 跨仓探测只点名可归属本变更的仓。 |
| 2026-12-14 | 2026-12-14-runtime-capability-facts | 2026-12-14-runtime-capability-facts |
| 2026-12-15 | 2026-12-15-autotick-change-attribution | 修复自动勾选跨变更提交归属误勾缺陷；动机：execute --done 的 autoTickTask… |
| 2026-12-15 | 2026-12-15-autotick-task-identity-hardening | 加固自动勾选的任务身份识别与行定位；动机：独立复验实证上轮修复仍有两处同根因身份漏洞——token … |
| 2026-12-17 | 2026-12-17-contract-rename-bare-type-manual | 契约对账裸类型名改签名误判修复 |
| 2026-12-17 | 2026-12-17-worktree-pitfall-closeout | 工具仓四组未提交修复归属核对并分组落库 |
| 2026-12-19 | 2026-12-19-test-selection-review-fixes | 收口选测漏跑与引导残留返修；动机：用户评审 2026-12-19 三变更发现两处实际漏测——本仓收口… |
- 2026-12-24-agent-eval-harness | 新增 `sillyspec eval-report` 子命令：读会话日志 JSONL → 《Agent 工作流效率评估报告》（src/eval-report.js：parse/build/render + 异常行为检测/基线比较/待人工复核；src/index.js 路由 + help）。
| 2026-12-24 | 2026-12-24-agent-instructions-refresh | Agent 指引节级合并刷新与版本落后发现点；动机：2026-12-23-micro-card-ve… |
| 2026-12-24 | 2026-12-24-baseline-red-debt | 既有基线红清债修夹具格式与过期用例；动机：2026-12-24 Micro 可用性专项四个变更收口时… |
| 2026-12-24 | 2026-12-24-closeout-single-ask | 收口验收门与断点二合并为单次用户问询；动机与背景 |
| 2026-12-24 | 2026-12-24-dirty-gap-anchors-file | dirty 签收锚点外置瘦身 flow-state 存储；动机：flow done 的 --acce… |
| 2026-12-24 | 2026-12-24-instruction-capability-sync | 指引新鲜度发现点前移——非 init 命令在 dir 锚定后 stderr 一行提示（--out-file 静默、fail-open、只判包内清单内受管名）；index.js 解析 --prune-retired；flow.js 移单点 hint 改 micro 授权信号防呆（不自动启用）；doctor 维度深档 sha 先行 + 全入口刷新命令；动机：提示只在 flow start 过晚 |
| 2026-12-24 | 2026-12-24-micro-agent-experience | micro 极简变更 Agent 交互体验优化。动机：2026-12-24 两次真实需求重放（一行文… |
| 2026-12-24 | 2026-12-24-micro-baseline-supplement-guard | micro 补充参数先验旧基线防漂移洗白。动机：2026-12-24-micro-agent-exp… |
| 2026-12-24 | 2026-12-24-micro-escalation-governance | micro 升档治理之断言放行信号收窄与骨架回填；动机：两次真实需求 Micro 收口率 0/2。①… |
| 2026-12-25 | 2026-12-25-cli-windows-hide | CLI子进程补隐藏窗口防黑框闪现；动机：daemon 无控制台时调用 sillyspec CLI 的… |
| 2026-12-25 | 2026-12-25-intelligent-change-routing | 用户提案新增 intelligent-change-routing 专项：当前选道规则禁止 AI 自… |
| 2026-12-25 | 2026-12-25-micro-approve-channel-attest | 修复 micro 分支 approve 通道留痕与档案红旗文案矛盾；Mac mini 会话实测：au… |
| 2026-12-25 | 2026-12-25-routing-auth-flag-guard | 路由授权参数互斥守卫与档案第三节修正；实测会话中 agent 同时传 --authorized 与 … |
| 2026-12-25 | 2026-12-25-thin-skip-apply-pre-cancelled | 已取消轮次的 skip-apply 留痕归档 |
| 2026-12-25 | 2026-12-25-workspace-bootstrap-consistency | 统一工作区配置解析并修初始化帮助与脱敏；新工作区首个变更 flow start 报 local.ya… |
| 2026-12-28 | 2026-12-28-ownership-snapshot-slim | ownership 快照瘦身与收口签名提速；动机与背景：pzdj 仓 micro 单文件 READM… |
| 2026-12-28 | 2026-12-28-unify-change-naming | 统一变更语义化命名规则并修正默认推荐路径；所有变更类型（micro/普通轻量/完整流程/MASTER… |
- 2026-12-29-minimum-sufficient-routing | 最小充分流程选道 CLI 面：flow start 全模式写 routing 块（decided_by/selected/basis/authorization/recorded_at，首写者胜、resume 不补写）+ --route-basis/--route-by 全流程化与互斥 + 非 micro 无 basis 弱提示合并常驻行 + --authorized micro 词表告警收窄；escalateToV3 落 escalate_reasons/escalated_to（v3|thick）；route-hindsight 新 reason thin-but-micro-shaped（八条件 / 单槽写入保护 / 一次性提醒 / 乐观并发 / 同意门按 reasons 分流）；adopt --micro（anchor 合成 / ledger schemaVersion 4 对齐 / 四件套不删不覆盖 / 恢复简报 micro 渲染 / --upgrade-thick 入口修正）；serializeForSync 与 flow status --json 透出 routing/mode/escalate_reasons。
| 2026-12-30 | 2026-12-30-cli-tick-hint-and-review-prompt-slim | 收口提示瘦身与评审契约补全：跟踪感知提示、任务书裁剪、状态机契约；动机与背景：P1-2 要求 CLI… |
| 2026-12-30 | 2026-12-30-close-trace-respect-external-event | 收口计时 trace 尊重外部 trace2 配置 |
| 2026-12-30 | 2026-12-30-closure-no-rework-on-declaration-drift | 收口漂移免重跑：只读有效性、声明对账与派单幂等；动机与背景：收口链（flow status/next… |
| 2026-12-30 | 2026-12-30-flow-snapshot-dedup | 收口流程 Git 读快照共享与重复调用去重；flow done 主路径上归属解析、预检与补丁冻结对同… |
| 2026-12-30 | 2026-12-30-fr-rot-summary-and-close-timing | FR 腐烂提醒读摘要与收口分段计时；2026-12-30 收口耗时实测：flow done 86s … |
| 2026-12-30 | 2026-12-30-init-and-spec-experience-p1-3 | 立项与规格文档体验优化 |
| 2026-12-30 | 2026-12-30-master-status-consistency | handoff 评审恢复三形态检测（A/B/C，reviewPending 字段 + 恢复/消费提示，不提示重跑评审）+ --json reviewPending |
| 2026-12-30 | 2026-12-30-micro-contract-and-hunk-noise | Micro 契约判定精度与并行归因告警降噪；真实使用中暴露两类流程噪音：一是 Micro 收口把内部… |
| 2026-12-30 | 2026-12-30-micro-escalation-precheck-recovery | Micro 升档前置判定与恢复协议；动机与背景：真实案例 2026-12-30-rewrite-ag… |
| 2026-12-30 | 2026-12-30-review-fingerprint-idempotency | 评审内容指纹与幂等派发（验证评审独立失效） |
| 2026-12-30 | 2026-12-30-verify-failure-diagnosis | 验证失败诊断：结构化失败证据与精准恢复 |
| 2026-12-30 | 2026-12-30-verify-input-isolation-attribution | 验证输入隔离与失败归属治理——以可信基线+本变更实际交付构造独立验证输入并输出结构化失败归属 |
| 2026-12-30 | 2026-12-30-verify-input-own-dep-closure | 验证输入隔离补齐 own 文件本地依赖闭包与缺失 fail-safe |
| 2026-12-30 | 2026-12-30-verify-input-own-final-state | 验证输入隔离 own 提交改为最终态重建，解除交错提交 apply 冲突 |
| 2026-12-30 | 2026-12-30-verify-input-ts-js-specifier | verify-input 依赖闭包支持 TS .js specifier 映射；平台仓 daemon… |
| 2026-12-30 | 2026-12-30-verify-plan-dedup-and-reuse | 收口验证同轮去重与跨轮证据复用治理；flow done 收口期存在可证明等价的重复验证：显式 --v… |
| 2026-12-31 | 2026-12-31-test-policy-consistency-fixes | 测试策略渲染一致性与共享验证追踪修复 |
| 2026-12-31 | 2026-12-31-test-strategy-slimming | 2026-12-31-test-strategy-slimming |
- 2026-09-02 P1-1（跨 agent 工单） | resolveEffectiveDir 补第四层 worktree 主仓锚定：cwd 无 .sillyspec 且 git root 也无（.sillyspec gitignore 仓的 linked worktree 场景）时，按 detectIsolation 同源判据（--git-dir ≠ --git-common-dir 且非 submodule）解析 common-dir 父目录主仓根，主仓有 .sillyspec → 锚定 + warn 返回主仓（治 quick 新会话在 worktree 内分裂进度库——run 链路 D-03 守卫只覆盖「有副本」、quick drift 守卫只覆盖「有 guard」，均拦不住新会话）；主仓无 .sillyspec / 非 worktree / submodule → 行为不变。新增 test/worktree-auto-anchor.test.mjs（4 场景 11 断言，真实 git worktree fixture）；platform-interface-map.md 8 处行号平移重校。
- ql-20260920-003 | P1-5 v1 阶段跑者瘦会话：sillyspec handoff 命令（src/handoff.js——交接块=新会话启动块[保持SILLYSPEC_SESSION_ID]+下一阶段建议[进行中续跑/完成后继]+状态摘要；纯只读；--json）+ 主流程阶段完成尾提示（complete.js——brainstorm/plan/execute/verify 完成时点一行 advisory）+handoff.test.mjs 12/12（CLI实跑夹具）——对撞实验主会话203请求63M肥上下文重发税的结构性出口

- 2026-12-29 `2026-12-29-minimum-sufficient-routing`（收敛验收修正 D-018@v2）：`flow start --micro` 验证指引按 local.yaml checks/commands 渲染；`next`/`flow status` 升档未批准相位指向 `flow approve --user-confirmed`；越界预检升档 reasons 并集内容信号。涉及 src/flow.js、src/flow-state.js、src/run/next.js。


# cli-entry 变更索引
