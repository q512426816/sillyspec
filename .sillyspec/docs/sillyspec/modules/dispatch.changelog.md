# dispatch 变更索引

> 由 sillyspec modules split-changelog 自模块卡迁出；新条目继续追加到本文件，勿写回模块卡。

- 2026-08-07-sillyhub-mcp-dispatch | 新建派发抽象层（probe/strategy/backends×2）+ dispatch CLI 子命令 + execute buildWavePrompt 接入。双后端 fallback，无 MCP 配置零回归。SillyHub 后端为路径A stub。
- ql-20260812-006-d70c | execute 测试用例设计引导注入：新增 `templates/prompts/testcase-design.md` 单一源（6 条检查 + FIRST/金字塔/AAA 一行带过），经 `{{include: testcase-design}}` 注入 renderLocalInstruction「子代理 prompt 要点」+ renderSillyHubInstruction worker_prompt 覆写（SillyHub worker 不见 wave prompt，必须自包含）。复用 P2.2.3 include 机制（resolvePromptIncludes 运行时解析）防双写漂移。
| 2026-09-10 | 2026-09-10-review-dispatch（P2） | src/review-dispatch.js 归属本模块：runReviewDispatch 三链（create/status/kill）+ probe 三层前置消费 + 在途记录状态机（O_EXCL/终态即清）+ artifacts 双通道回收；D-007 显式例外与防泛化护栏落卡定位段。gate 在途区分在 stage-review.js（core-engine）。 |
| 2026-10-12 | 2026-10-12-review-probe-injection | dogfood 实证驱动（fire-equipment 会话复盘）：三个生产缺陷（dva 双注册、MyBatis 别名冲 |
| 2026-10-14 | 2026-10-14-tdd-scope-guidance | TDD 分层适用引导：templates/prompts/testcase-design.md 单一源头部加「按层适用」块（纯逻辑严格先行/行为契约断用户所见/视觉样式与纯配置不写，一句话判据「当 X 发生时用户应看到/发生 Y」）——经既有 include 机制自动流入三派发路径；local-agent.js 写模式行 TDD 措辞带按层限定；机器门零改动；新增 test/tdd-scope-guidance.test.mjs。 |
| 2026-10-18 | 2026-10-18-runtime-relayout | runtime 目录分层重排与归档回收 |
| 2026-10-21 | 2026-10-21-review-dispatch-answer-salvage | 修独立评审回收链：answer 原文兜底 |
| 2026-10-23 | 2026-10-23-review-inline-dispatch | 评审派发平台通道单调用化 |
| 2026-11-21 | 2026-11-21-shadow-dispatch-form-respect | 免评审形态收口不再自动派影子审查 |
| 2026-11-30 | 2026-11-30-review-dispatch-extract-grace | 2026-11-30 实证——平台 worker status=completed 后 get_wo… |
| 2026-12-01 | 2026-11-13-review-dispatch-origin-session | 审查派发带会话锚点，平台会话页可见进度 |
| 2026-12-20 | 2026-12-20-shadow-review-origin-anchor | 影子审查派发接入会话页展示锚点并对齐披露行格式 |
| 2026-12-22 | 2026-12-22-review-dispatch-retry-on-provider-error | 审查派发遇 provider_error 自动重派一次 |
| 2026-12-30 | 2026-12-30-closure-no-rework-on-declaration-drift | 收口漂移免重跑：只读有效性、声明对账与派单幂等；动机与背景：收口链（flow status/next… |
| 2026-12-30 | 2026-12-30-review-fingerprint-idempotency | 评审内容指纹与幂等派发（验证评审独立失效） |
| 2026-12-31 | 2026-12-31-test-strategy-slimming | 2026-12-31-test-strategy-slimming |
| 2026-12-31 | 2026-12-31-test-policy-consistency-fixes | 测试策略渲染一致性与共享验证追踪修复 |
