# sillyhub-mcp 变更索引

> 由 sillyspec modules split-changelog 自模块卡迁出；新条目继续追加到本文件，勿写回模块卡。

- 2026-08-07-sillyhub-mcp-dispatch | 新建 SillyHubMcpClient（MCP streamable HTTP best-effort，5 方法）。被 dispatch/probe.js 消费 probeDaemon。无配置降级零回归。
- 2026-08-10-local-yaml-generation | 凭据读源迁移 env→local.yaml mcp 段（+ env fallback 保零回归）：新增 config.js readMcpConfig 共享 helper；client 构造加 cwd 参数经 readMcpConfig 读 mcp 段。probe/execute 改读源。
- ql-20260819-012-66fc | client.js 构造函数删除冗余 _token 赋值
- ql-20260819-014-0082 | _initialize 成功后补发 notifications/initialized（MCP 2025-11-25 协议要求；FastMCP 实测不强制，best-effort 失败仅 warn 不阻断），防未来 server 强校验拒掉所有 tools/call
| 2026-09-10 | ql-20260910-005-fb40（quick） | 平台侧 MCP 修复（22cdf89d1）三遗留消费侧落地：① dispatchWorker 解析补 id（平台实返 {id,…}，旧解析恒 null）；② connect 经 mcp-tokens API 成对签发 gateway_url+token 覆盖写 mcp 段（scope=read+dispatch，失败降级旧口径）；③ probeSillyHub 接 get_daemon_status daemon 在线层（false→daemon-offline 不缓存，null fail-open）+ cwd 注入参数（修 dev 仓自身连平台时 no-config 测试环境泄漏）。新增 test/sillyhub-mcp-platform-fixes.test.mjs（4 组）；活体冒烟：远端 available:true + 旧 token daemonOnline:null。 |
- ql-20260912-002-57c4 | runCli 子进程超时兜底（默认 300s env 可调）+kill+isError envelope+输出 8MB 封顶；清 callTool 死代码
- ql-20260912-009-06b4 | exit 2（EXIT_UNKNOWN 合法 envelope）不再标 isError（诊断 text 不被 host 吞）
| 2026-10-13 | 2026-10-13-sync-ledger-tombstone | 幽灵变更事故（2026-10-13-new-change-e5a27813，multi-agent-platform 仓 |
| 2026-10-14 | 2026-10-14-tdd-scope-guidance | worker_prompt 铁律第 1 条 TDD 措辞带按层限定（纯逻辑严格先行/行为契约断用户所见/样式与纯配置不写，判据见「测试用例设计」）。 |
| 2026-10-15 | 2026-10-15-pitfall-batch-clearance | 消费仓 multi-agent-platform 变更 2026-10-14-admin-server-status 全 |
| 2026-10-16 | 2026-10-16-fix-downstream-tool-defects | 修复 2026-10-16 下游跑流程实证的三条工具缺陷（spec 树删除被拉取复活、verify … |
| 2026-10-17 | 2026-10-17-archive-terminal-sync-strict | 归档终态同步强校验——文件树半态显性化 |
| 2026-10-18 | 2026-10-18-runtime-relayout | runtime 目录分层重排与归档回收 |
| 2026-10-21 | 2026-10-21-review-dispatch-answer-salvage | 修独立评审回收链：answer 原文兜底 |
| 2026-11-28 | 2026-11-28-spec-downstream-write-arbitration | spec 树下行覆盖加本地优先仲裁 |
| 2026-11-30 | 2026-11-30-sync-localdirty-null-base | pull 脏度谓词兼容无同步基线 |
| 2026-12-01 | 2026-11-13-review-dispatch-origin-session | 审查派发带会话锚点，平台会话页可见进度 |
| 2026-12-10 | 2026-12-10-archive-dir-tombstone-fallback | 归档变更台账缺失时按归档目录补推终态；平台状态卡 draft 的根因之一：已归档变更若 DB 行被清… |
| 2027-01-01 | 2026-12-28-mm-t4-sync-client | 2026-12-28-mm-t4-sync-client |
