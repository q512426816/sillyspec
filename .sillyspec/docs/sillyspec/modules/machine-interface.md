---
schema_version: 1
doc_type: module-card
module_id: machine-interface
author: qinyi
created_at: 2026-07-09T14:20:00+08:00
updated_at: 2026-12-25T00:20:00+08:00
---

# machine-interface

## 职责

机器接口域——统一 JSON envelope＋退出码契约（gate/derive），供 SillyHub driver 模式与外部程序化调用；diagnostic-codes 为诊断码单一来源。

## 定位

SillyHub driver 模式的机器接口层。把 SillySpec 门控与事实核验从人类可读输出流抽象成可程序化消费的统一 JSON envelope + 退出码契约（0/1/2）。**只读聚合既有策略引擎，不新增校验逻辑**（design §2 方案 B：独立模块单点封装）。

## 契约摘要
- **EvalReport schemaVersion 2**（2026-12-25-agent-efficiency-review-fix FR-01/FR-02，D-003@v1/D-004@v2）：输入分发 `parseSessionInput`（本地 JSONL ∪ SillyHub 导出 full.json，目录递归跳 `.`/attachments）；报告字段追加 `inputValid` / `inputSources[{kind,path,logs,toolCalls}]` / `verificationFailures` / `blockedCli` / `toolNames` / `timeRangeMs` / `crossCheck{agree,diffs,other}`（追加式，旧字段不变）；verdict 三态 `pass | fail | needs_human_review`；**无有效输入不得 pass**（空目录 / 非日志目录 / 零 tool_use 零用户轮 → `fail` + `blockReason no_valid_input` + exit 2）；分类只认结构化信号（`⛔ 阻断 [code]` 契约首行 / `sillyspec_result.reason_code` / exit 2 形态 → 查 REASON_CODES 真实码表分族），不依赖封闭语言/框架词表；验证命令来自项目自声明源 ∪ SillySpec verify_plan 记录；不确定行为（isError 无契约标记 / 平台导出 is_error 缺席 / 同族参数不同 / 导出截断 / Token 双源不一致）→ 人工复核（既不 pass 也不 fail）；`--cross-check` 交叉验证不一致 → diffs + 人工复核。
- **buildEnvelope 加法扩展**（2026-12-24-agent-blackbox-contract）：新增可选 `status` / `reason_code` / `next_actions` / `resume_command` / `required_reads` / `requires_user` 字段；`status` 与 `reason_code` 在缺省时按 `ok` + `codes[0]` 从 `REASON_CODES ∪ DIAGNOSTIC_CODES` 派生；`schema_version` 不变、旧字段不动——仍只读聚合

- `sillyspec gate <stage> --change <name> [--json]`：聚合门控（回答「该阶段此刻能否标记完成」，一次调用出综合结论 + checks 数组）
- `sillyspec derive <facet> --change <name> [--json]`：单项事实核验，facet ∈ {execute-evidence, verify-test, task-reviews, artifacts}
- `sillyspec progress show --json`（runStatusOverview，2026-09-02 单一状态源）：全局总览——全部活跃变更列表 + 各自阶段/步骤计数 + ghost（目录缺失；quick-<8hex> 会话行按设计无实体目录，2026-09-07 起豁免 ghost 判定，进行中 quick 不再误报）/stall 标记 + pending_conflicts（未决同步冲突，P2-2-① 起冲突升 warnings）；与 dump（单变更视角、daemon 轮询）互补。数据组装单点在 StageMachine.overview（与 show 汇总同源）
- envelope：`schema_version=1` + 固定字段（command/change/ok/errors/warnings/generated_at）+ 按需（stage/facet/checks/data/codes）
- 诊断码（2026-09-17-mi-diagnostic-codes 加法式增补）：顶层 `codes: string[]`（gate=失败 check 的 code 按出现序**去重聚合，非与 errors 1:1**；derive=facet 失败面单码；信封级错误路径单码；成功空数组）+ `checks[].code`（**恒在场，身份码非失败标志**）；码表单一源 `src/diagnostic-codes.js`（恰 10 码，与契约 §8 目录双向 parity——`test/diagnostic-codes-parity.test.mjs`）；errors 仍 string[] 中文散文、退出码/schema_version 不变，现网消费方（SillyHub 只读 exit_code+errors，已实证）零破坏
- 退出码：0 通过（可含 warnings）/ 1 事实阻断（JSON 含 errors）/ 2 无法核验（用法/环境/变更不存在/内部异常）
- 只读语义（D-002）：不写 sillyspec.db、不 triggerSync、不推进 step/stage（原阶段状态缓存文件双源已废，不再列入只读边界；只读性为语义级断言——本模块自身不发 write 语句，WAL 引擎层 close/checkpoint 对主库的合并属 better-sqlite3 行为非本模块写入）；唯一例外是 verify-test 落盘 `.runtime/verify-runs/` 取证
- 契约基准：`docs/sillyspec/interface-contract.md`（SillySpec↔SillyHub 对账）

## 关键逻辑

- `runGate(stage, changeName, {cwd, specBase, runtimeRoot, specDriftAnchor})` → `{envelope, exitCode}`：聚合 artifacts / design-file-list（brainstorm 条件性，fail-open） / transition（**参与综合 ok**，与 completeStep 硬阻断同源——2026-09-17 语义对账收口，旧 informational 说法作废，变更溯源见契约 §9） / execute 阶段加 task-reviews + execute-evidence / verify 阶段加 verify-test；D-008 execute-evidence 单次调用去重；异常 try/catch 兜底输出合法 JSON + exit 2
- `runStatusOverview({cwd, specBase})` → `{envelope, exitCode}`：全局总览封装；DB 不存在 fail-closed exit 2，ghost 升 warnings 不阻断 ok；同步函数（无 git/网络调用）
- `runDerive(facet, changeName, {cwd, specBase, runtimeRoot, specDriftAnchor})` → `{envelope, exitCode}`：单 facet 结构化 data 返回；非法 facet / 变更不存在 → exit 2
- `buildEnvelope({command, stage, facet, change, ok, errors, warnings, checks, data, codes})`：统一 envelope 组装，按需字段用 `!== undefined` 判断（codes 同约定）；check 的 code 经 `checkCode(checkId)`（`src/diagnostic-codes.js`）映射，表外 id 不挂键
- 复用既有策略引擎（不重写校验）：stage-contract（runValidators / checkTransition / checkExecuteCodeEvidence）、task-review（validateTaskReviews）、verify-postcheck（runVerifyTestCheck）
- `--json` 输出纪律由 CLI 层 `src/index.js` 的 `withJsonOutput` 处理（调用期间劫持 console.log/info → stderr，stdout 留给最终 JSON）；本模块只返回 `{envelope, exitCode}` 不直接写 stdout

## 注意事项

- gate/derive 无状态单次调用（D-007，不引入 session/lease/lifecycle 状态机；文中 daemon 指 SillyHub 侧调用方，本仓库不实现守护进程）
- `validateTaskReviews` 真实签名是**单 opts 解构** `{planContent, runtimeRoot, executeRunId, allowCannotVerify, changeDir, gitDir}`（非 `(changeDir, {gitDir})`）；调用需自行组装这些参数，现成范式见 `src/task-review.js:459`（validateTaskReviews 定义）与本模块 runGate/runDerive
- runGate/runDerive 的 task-reviews 段 runtimeRoot 解析统一调 `resolveRuntimeRoot({runtimeRoot, specDriftAnchor}, specRoot)`（`src/run/shared.js`，三级优先级 runtimeRoot > specDriftAnchor > 本地 specBase/.runtime，坑 execute-runs-isolation）：drift 场景调用方传 specDriftAnchor=主仓 specBase 时，execute-run-id marker 读主仓 .runtime 而非 worktree 副本；未传则行为同旧公式（向后兼容）。调用方职责是据 drift 场景传入 anchor，本模块只消费
- transition check 须传 `fromStageData`（`progress.stages[currentStage]`）以触发 failed_post_check 门控，与 completeStep 保持同源（design §8 风险对策）
- Windows 下退出用 `process.exitCode` + 自然退出（非 `process.exit`），避免 UV_HANDLE_CLOSING assertion 覆盖退出码
- TBD-hub-api：approve/reject 端点待 SillyHub 实际 API 对齐（封装在 sync.js `_submitApproval` 单点）

## 人工备注

<!-- MANUAL_NOTES_START -->

<!-- MANUAL_NOTES_END -->

**--full 只读预检档（2026-09-21-r5-efficiency-batch3，P1/FR-01/D-002@v1）**：`sillyspec gate <stage> --full` 在标准 checks 之上补齐 --done 独有检查面——verify 档加 full-target-files-reconcile（reconcileTargetFiles 纯计算只读跑，missing_declared 即红）与 full-stage-review（getLatestStageReviewRunId 在场探测，缺则报预期路径+register 骨架指引）；execute 档加 full-stage-review。全只读零副作用（fail-open 装配异常降 informational）；默认档（无 --full）envelope.checks 零 full-* 条目（零行为变化）。「预检过=必过（同因）」——状态在预检与 --done 之间变化时 --done 复查照拦（预演不代门）。quick 档不在此通道（machine gate 无 quick 面；其实测门去重由 P2 账本在 quick --done 消费点兑现）。
