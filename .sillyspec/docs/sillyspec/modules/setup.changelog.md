---
schema_version: 1
doc_type: module-changelog
module_id: setup
author: qinyi
created_at: 2026-08-24T00:40:00+08:00
updated_at: 2026-08-24T00:40:00+08:00
---

# setup 变更索引（changelog sidecar）

> 模块卡的变更索引历史条目迁出至此（卡正文保持精简，降低子代理读取税）；新条目追加到表尾，勿堆回卡正文。卡内既有「变更索引」表为迁出前历史，保留不动。

| 日期 | 变更名 | 摘要 |
|------|--------|------|
| 2026-08-23 | 2026-08-23-adopt-harness-practices | config-schema（local.yaml 单一数据源）：test_strategy 枚举扩 skip / evidence-auto（D-005@v2——skip=真跳过留审计痕迹、evidence-auto=按 module-impact 影响面推荐组合，full/module 语义不变）；新增 live 键 decisions.behind_threshold（决策 behind 复核阈值，缺省 10，reader=readDecisionRulesConfig/src/docs-check.js）；renderExample 落盘段与示例注释同步扩；config-schema 既有测试适配。 |
| 2026-09-11 | 2026-09-11-cross-change-decision-guard | config-schema 增 semantic_guard 段（enabled：boolean optional live，默认 true，fail-open——缺键/读取异常恒 true 不拦门禁）；readers 登记引 readSemanticGuardEnabled（src/semantic-guard.js）；renderExample yaml 块同步（friction_hint 同款形态，live 键 example 防漂耦合测试覆盖）。 |
- ql-20260911-029-2892 | 紧急包小修：parseMakefileTestCommand 重写为行扫描——行内 prereq 按 make 语义回退 make test、新增 ; 同行配方、排除 test := 变量、配方边界=下一非缩进行（旧正则 \s* 吞换行可取错命令致门禁假通过）
- ql-20260912-004-afa2 | registerRepoInLocalYaml async 化+RMW 持 .local.yaml.lock（并发 register 丢条目收口）
| 2026-09-16 | 2026-09-16-friction5-hardening | config-schema 登记 gate_snapshot 段（FR-04/D-002@v1）：live 键 gate_snapshot.copy（array of string，optional，reader=createGateSnapshot）——门禁隔离快照的生成物/额外路径 copy 面，HEAD 快照缺 gitignored 生成物致 lint/test 环境性假败的声明式补齐通道；renderExample 示例段同步（含 ⚠️ junction 活链接写穿透警告），防漂耦合测试覆盖。未配置/空清单全段空转零行为变化。 |
- ql-20260920-010-7a19 | config-schema test_strategy desc 缺省语义更新（配 modules → 缺省 module，v3.29.3 起；未配 → 全量）；纯 note 无新键
| 2026-10-12 | 2026-10-12-review-probe-injection | dogfood 实证驱动（fire-equipment 会话复盘）：三个生产缺陷（dva 双注册、MyBatis 别名冲 |
| 2026-10-13 | 2026-10-14-prestage-consent-gate | 选道双峰问题：659 个归档变更中「头脑风暴预段+轻量收编」中道仅 3 例（1.4%），其余全轻量或完整五阶段。诊断（本 |
| 2026-10-14 | 2026-10-14-release-3-32-9 | 发布 sillyspec@3.32.9：收编上一归档变更留痕的并行会话在途件 templates/agents-inst |
| 2026-10-14 | 2026-10-14-tdd-scope-guidance | agents-instruction 模板规则 3 加「测试按层适用」尾注（AGENTS.md/CLAUDE.md 仓实例同步）；assets/command-cards/flow.md「直接干活」行加按层限定。 |
| 2026-10-14 | 2026-10-14-thin-turbo-mode | 轻量变更 |
| 2026-10-15 | 2026-10-15-title-label-skip | 标题/摘要提取对段头行免疫：标签行跳过取次行+复合词白名单+模块索引摘要同源+模板首行改概括句+存量… |
| 2026-10-15 | 2026-10-15-vector-capability-autodetect | 用户设计裁决：向量开关放每仓 local.yaml 不是终态——端点部署本身就是开关，客户端应自动探… |
| 2026-10-15 | 2026-10-15-vector-switch-discoverability | 效果评估清偿批 B1 收尾缺口（用户问出）：向量开关 knowledge.vector_search… |
| 2026-10-16 | 2026-10-16-title-range-gate | 变更标题强制 10 到 30 字命名 |
| 2026-10-19 | 2026-10-19-init-drop-gemini-opencode | init 移除 gemini/opencode 工具支持 |
| 2026-10-19 | 2026-10-19-thin-order-canon | 轻量道顺序正典与文案面统一 |
| 2026-10-20 | 2026-10-20-scoped-verify-policy | 用户裁决（工具侧钉口径，不靠 agent 自觉）：每变更收口手跑全量测试是重复保险费（实测 3.5-… |
| 2026-10-21 | 2026-10-21-lint-to-prepush | 收口 lint 移交 pre-push/CI 门 |
| 2026-10-23 | 2026-10-23-config-validate-skill | config validate 与配置引导技能 |
| 2026-10-23 | 2026-10-23-knowledge-scope-discoverability | 知识作用域发现面三处引导 |
| 2026-10-23 | 2026-10-23-push-squash | 推送前按变更压扁本地未推送提交 |
| 2026-10-23 | 2026-10-23-py-runner-flags | py 推断运行器尾随 flag 键 |
| 2026-10-23 | 2026-10-23-runner-flags-generic | runner_flags 通用化与依赖面档位 |
| 2026-10-23 | 2026-10-23-schema-registration-debt | schema 补登三键（平台仓 dogfood 欠账） |
| 2026-10-28 | 2026-10-28-shadow-checkpoint | 任务勾选即影子存档，随时读档回滚 |
| 2026-10-28 | 2026-10-29-metrics-routes | 指标门路由形态：路径集合多语言路由 |
| 2026-10-28 | 2026-10-29-open-metrics-gate | 收口开放指标门与假测试评审判据 |
| 2026-11-04 | 2026-11-04-question-typing-subagent-guard | 提问分型与子代理豁免两处提示词修正 |
| 2026-11-08 | 2026-11-08-flow-askuser-confirm | 轻量变更确认环节改用工具问询 |
| 2026-11-21 | 2026-11-21-verify-gate-scope-speed | 2026-11-21-verify-gate-scope-speed |
| 2026-11-23 | 2026-11-22-include-param-primitives | prompt include 参数化与首批纪律原语抽取 |
| 2026-11-23 | 2026-11-23-worktree-fallback-consent | 主仓 worktree 降级改显式同意 |
| 2026-11-26 | 2026-11-26-verify-skip-switch | 验证阶段加跳过开关先止血 |
| 2026-11-27 | 2026-11-27-changes-dir-platform-default | 2026-11-27-changes-dir-platform-default |
| 2026-11-29 | 2026-11-29-init-ignore-cred-bak | sillyspec init 项目忽略面补凭据备份 |
| 2026-11-29 | 2026-11-29-verify-deadcode-cleanup | 清理 verify 退役死码：删死函数与死模板 |
| 2026-11-29 | 2026-11-29-verify-retire-residual-sweep | verify 退役残留清扫：逻辑与说明同步四阶段 |
| 2026-11-29 | 2026-11-29-verify-retire-template-cards | verify 退役补遗，init 模板与命令卡收敛四阶段 |
| 2026-11-30 | 2026-11-30-runtime-cleanup-blacklist | 运行时残留清理改黑名单语义 |
| 2026-11-30 | 2026-11-30-scan-perproject-expand-retire | 删除 scan 阶段步骤展开死代码 |
| 2026-11-30 | 2026-11-30-setup-mcp-config-guard | setup 保护既有 MCP 配置 |
| 2026-12-19 | 2026-12-19-test-guidance-slimming | 测试引导减负与验证口径统一；动机：用户独立审计证实过度测试——近14天两仓新增测试占新增代码54%、… |
| 2026-12-19 | 2026-12-19-test-selection-review-fixes | 收口选测漏跑与引导残留返修；动机：用户评审 2026-12-19 三变更发现两处实际漏测——本仓收口… |
| 2026-12-23 | 2026-12-23-execute-closeout-friction-fixes | 修复 execute 收口三处工具摩擦；2026-12-23-desktop-tray-experi… |
| 2026-12-24 | 2026-12-24-agent-instructions-refresh | Agent 指引节级合并刷新与版本落后发现点；动机：2026-12-23-micro-card-ve… |
| 2026-12-24 | 2026-12-24-closeout-single-ask | 收口验收门与断点二合并为单次用户问询；动机与背景 |
| 2026-12-24 | 2026-12-24-instruction-capability-sync | 受管指引入口清单单源 instruction-assets.js + 四 writer 三态（skills 尾锚聚合 sha / CLAUDE.md 旧完整态迁移 / 命令卡 / AGENTS.md）+ 退役检测 --prune-retired + init 全量路径 skills 手改保护；动机：micro 能力传不到消费仓（skills 源零 micro、refresh 只刷 AGENTS.md、发现点过晚） |
| 2026-12-24 | 2026-12-24-micro-agent-experience | micro 极简变更 Agent 交互体验优化。动机：2026-12-24 两次真实需求重放（一行文… |
| 2026-12-25 | 2026-12-25-card-anchor-version-refresh | 修复命令卡纯版本变刷新 no-op 不一致；4.0.2 指引刷新发现：命令卡 writer 对「正文… |
| 2026-12-25 | 2026-12-25-intelligent-change-routing | 用户提案新增 intelligent-change-routing 专项：当前选道规则禁止 AI 自… |
| 2026-12-25 | 2026-12-25-routing-auth-flag-guard | 路由授权参数互斥守卫与档案第三节修正；实测会话中 agent 同时传 --authorized 与 … |
| 2026-12-28 | 2026-12-28-unify-change-naming | 统一变更语义化命名规则并修正默认推荐路径；所有变更类型（micro/普通轻量/完整流程/MASTER… |
| 2026-12-29 | 2026-12-29-default-mint-scheme-hash | 知识库发号缺省从 numeric 翻为 hash 防多机撞号；背景：c1-c3 已交付哈希发号与 m… |
| 2026-12-29 | 2026-12-29-minimum-sufficient-routing | 选道文案阶梯重排（templates/agents-instruction.md / flow 命令卡 / flow SKILL micro 优先阶梯 + 判断维度/禁止理由 + D2 分档理由协议 + MASTER.md 模板 routing 块 + quick 退役标注）与 --upgrade-thick 入口修正 |
| 2026-12-30 | 2026-12-30-closure-no-rework-on-declaration-drift | 收口漂移免重跑：只读有效性、声明对账与派单幂等；动机与背景：收口链（flow status/next… |
| 2026-12-30 | 2026-12-30-init-and-spec-experience-p1-3 | 立项与规格文档体验优化 |
| 2026-12-30 | 2026-12-30-micro-escalation-precheck-recovery | Micro 升档前置判定与恢复协议；动机与背景：真实案例 2026-12-30-rewrite-ag… |
| 2026-12-30 | 2026-12-30-review-on-demand-simplification | 独立评审按需化：默认不强制，仅显式要求才评审；动机：平台开关已默认关闭但 SillySpec 自身仍… |
| 2026-12-30 | 2026-12-30-rewrite-agents-instruction-template | 重写 sillyspec init 生成的 AGENTS.md 指引模板；现行模板含历史逻辑与兼容说… |
| 2026-12-31 | 2026-12-31-test-policy-consistency-fixes | 测试策略渲染一致性与共享验证追踪修复 |
| 2026-12-31 | 2026-12-31-test-strategy-slimming | 2026-12-31-test-strategy-slimming |
| 2026-12-31 | 2026-12-31-merge-leftover-fixes | 合并遗留修复：指引口径、参数与锚版本 |
| 2026-12-31 | 2026-12-31-404-release-packaging | 4.0.4 发布准备：打包清单与指引口径修正 |
