# progress 变更索引

> 由 sillyspec modules split-changelog 自模块卡迁出；新条目继续追加到本文件，勿写回模块卡。

- 2026-06-03 | 初始文档
- 2026-09-02 | overview(cwd) 只读全局总览（单一状态源 P0-1）
- 2026-08-16 | W6 重构：facade + 4 子模块
- ql-20260819-012-66fc | updateStep completed_at 条件化 + waitAnswers JSON 损坏诊断 + 清理 makeInitialProgress/makeInitialGlobal/VALID_STAGE_STATUSES 死代码
- ql-20260907-002-b9d4 | ghost 判定排除 quick 会话行（stage-machine overview/show 同源 _isGhostChange）：quick-<8hex> 按设计无 changes/ 实体目录（initChange 跳过），「active+无目录」判定对 quick 是类别错误——进行中 quick 从写库起即误报 ghost（quick-inflight-ghost-misjudge，面板清了又长）；cleanup-ghosts 侧有意保留 quick 行归档能力（收尾中断兜底）
- 2026-09-08-ir-verify-facts | getStageCompletedAt 只读访问器（verifyStartAt 基准）
- ql-20260911-017-0c35 | initChange/renameChange 注释标注：日期前缀门禁只在 CLI 边界强制，库函数保持宽松（测试/平台工具 fixture 依赖任意名，~30 处存量）
- ql-20260912-003-b696 | db._migrateAddColumn 仅吞 duplicate column（BUSY/磁盘满上抛）+.bak 恢复删伴生 -wal/-shm（防旧 WAL 回放二次损坏）
- ql-20260912-004-afa2 | renameChange 检查与 UPDATE 收进同一事务+changes!==1 校验（并发重命名 0 行不再搬目录分裂）；_readActiveQuiet 改 readOnly 零副作用
| 2026-10-13 | 2026-10-13-autocreate-atomic-claim | 幽灵变更事故源头竞态（2026-10-13-new-change-e5a27813）：run brainstorm /  |
| 2026-10-13 | 2026-10-13-sync-ledger-tombstone | 幽灵变更事故（2026-10-13-new-change-e5a27813，multi-agent-platform 仓 |
| 2026-10-13 | 2026-10-13-thin-sync-stage | 平台变更中心「进行中」列表的轻量变更不显示「轻量」徽章：CLI 对 thin 变更上行的 changes[0].curr |
| 2026-10-18 | 2026-10-18-runtime-relayout | runtime 目录分层重排与归档回收 |
| 2026-10-23 | 2026-10-21-knowledge-tier-denoise | 知识库分级治理：注入去噪、缓存止血与存量清偿 |
| 2026-10-21 | 2026-10-21-overview-thin-stage | 总览投影补thin覆写修轻量渲染 |
| 2026-10-21 | 2026-10-21-p0-p1-hardening | P0/P1 硬化：评审回收链与门禁接缝修复 |
| 2026-10-21 | 2026-10-21-protocol-tax | 砍协议税：心跳往返合并＋输出增量＋计时观测 |
| 2026-10-23 | 2026-10-23-rename-platform-tombstone | rename 落台账推旧名墓碑根治幽灵变更 |
| 2026-11-04 | 2026-11-04-junction-guard-rename-content | 跨仓错绑告警与 rename op 带内容两护栏 |
| 2026-11-29 | 2026-11-29-verify-retire-residual-sweep | verify 退役残留清扫：逻辑与说明同步四阶段 |
| 2026-11-30 | 2026-11-30-complete-write-cas | 长门写回加版本 CAS 防覆盖 |
| 2026-12-01 | 2026-12-01-knowledge-backflow-guard | 查堵知识库跨仓污染回潮通道；2026-12-01-knowledge-decontam 已清 .si… |
| 2026-12-15 | 2026-12-15-autotick-change-attribution | 修复自动勾选跨变更提交归属误勾缺陷；动机：execute --done 的 autoTickTask… |
- 2026-12-28-mm-t2-progress-cas | 变更级修订号 CAS：changes.revision（独立于 stages.revision 的 reopen 计数）+ read() 读事务一致快照返回 revision + readWithRevision 三态 + writeWithRevision 中央 CAS 写门（未命中整笔回滚子表零写）+ _write 条件/无条件分支返回 {ok,revision} + _writeOptimistic 兼容包装（时间戳锚淘汰 D-011@v1）+ _touchLocalModified/import/change-registry/step-store/stage-machine 各写点同事务 bump + 自写镜像 getOwnRevision 同命令续锚。详见 progress.md「变更级修订号 CAS」节与全量写入口盘点清单。
- 2026-12-28-mm-t3-worktree-evidence | (见该变更 quicklog/归档)
- 2026-12-29-minimum-sufficient-routing | serializeForSync 投影补 routing 与 mode 字段（旁读 flow-state，只增字段 fail-soft）
| 2026-12-31 | 2027-01-01-archive-taskreview-legacy | 清理归档完成度遗留任务评审草稿复核回路 |
| 2026-09-10 | ql-20260910-003-2709（quick） | getStageStartedAt（change-registry + progress.js facade 委托）：evidence mtime 窗口锚点 execute completed_at→started_at（gates 接线 started 优先 completed 兜底）——消「先提交则 diff 空、不提交则 mtime 旧」时序两难的 mtime 半边（execute 期间产的证据不再判旧）。test/verify-window-regression.test.mjs ②b。 |
ql-20260911-030-bad4 | updateStep stepId 查找收进 UPDATE 同一事务+阶段自动完成提交前复查 pending（堵并发丢写与 15s validator 窗口错标）；reopenStage/consistency-doctor 时间戳 zh-CN→ISO；getLatestActivityAt 改 JS 解析侧取最新（治字符串 MAX 恒取 zh-CN 致时近性闸误判）
