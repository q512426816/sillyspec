# 收口验证重复执行量化与改造对照（2026-12-30）

> 变更：`2026-12-30-verify-plan-dedup-and-reuse`（P0-6）
> 调查证据：`.sillyspec/.runtime/verify-runs/{20261230022733,20261230023527,20261230024129}/test-result.json`、
> `.sillyspec/changes/archive/2026-12-30-rewrite-agents-instruction-template/flow-state.yaml`、会话导出 `full.json`。

## 一、真实案例改造前（`2026-12-30-rewrite-agents-instruction-template`）

| 轮次 | flow done 起止（UTC） | `--verify` 15 文件（ad-hoc） | 动态子集（deps） | 独立 lint 门 | 结果 |
|---|---|---|---|---|---|
| 1 | 02:27:01→02:27:49 | ad-hoc-1 ~15.9s（估，日志被覆盖） | deps(js1) 1 文件 0.9s | 15.465s failed（他侧死码） | 阻断（ledger） |
| 2 | 02:34:34→02:36:06 | ad-hoc-1 | deps(js3) 3 文件 20.4s failed（lint-parallel L2 撞他侧死导出，L2 内嵌 lint 20.164s） | 38.833s passed | 阻断（ledger） |
| 3 | 02:40:24→02:42:05 | ad-hoc-1 15.907s | deps(js3) 3 文件 29.675s（L2 内嵌 lint 28.226s） | 24.733s passed | ledger 77.752s；micro 升档 v3 + risk-recheck 阻断 |
| 4 | 02:44:46→02:45:12 | ledger 已 done → skip（复用轮 3 证据） | — | — | acceptance 门阻断 |

轮 3（ledger 77.752s）分解：**ad-hoc 15.907s + deps 29.675s + lint 24.733s**。

同轮重复（可证明等价、可消除）：
1. 嵌套 lint：`test/lint-parallel.test.mjs` L2 内部真实 spawn `node test/check-syntax.mjs`（28.226s），同轮独立 lint 门再跑同一命令（24.733s）→ 同轮 2 次全量 lint。
2. 文件级重叠：`test/verify-retire-template-cards.test.mjs` 同时在 `--verify` 15 文件命令与动态子集 3 文件命令中，各执行一次。
3. 失败轮证据未落盘：轮 1/轮 2 的 `verify_plan` 未写入 flow-state（只在通过后写），已 passed 项（如轮 2 独立 lint）无法复用。
4. v3 轻量通道 `ledger` 无按项复用（`planVerifyReuse` 仅 micro 接线；v3 meta 无 `depsHash`，`depsUnchanged` 恒 false）。
5. `codeVersion.head` 取 commit 哈希：轮 2→轮 3 间仅他侧提交使 HEAD 变化（本变更 5 文件未变）→ 全部证据失效重跑。

历史面：12 月 27 个归档变更 verify_plan 单轮均值 76.1s（test 最大 189.7s）；701 份 verify-runs 中 74 个变更有跨轮同测试文件重复；动态子集命中 `lint-parallel.test.mjs` 4 次。

## 二、改造后（本变更）

1. **同轮覆盖裁剪**（`src/verify-plan-dedup.js`）：ad-hoc/named 等价 runner 文件列表命令覆盖 inferred 文件时裁剪推断项自身命令（全覆 skipped、部分覆仅剩余文件；留在推断原执行通道/gate 隔离快照内，不跨执行环境并入 ad-hoc）；不可证明等价原样不裁剪（fail-closed）。
   - 案例效果：推断项从 3 文件裁剪为剩余 2 文件（`verify-retire-template-cards.test.mjs` 仅由 `--verify` 执行一次，不再重复）；无跨环境执行。
2. **嵌套验证外供证据**（`src/verify-precheck.js` + `runVerifyLintCheck` + `lint-parallel.test.mjs` 记录）：测试内真实跑 lint 后结构化外供，同轮独立 lint 门同命令同 cwd 且代码面指纹一致/exit0/未过期才一次性消费。
   - 案例效果：省一次 24.7s 独立 lint。
3. **失败轮证据落盘 + v3 通道按项复用**（`src/flow.js`）：失败轮也写 `verify_plan`（不置 ledger done、不翻格）；micro/v3 重入对既有证据按五条件 `planVerifyReuse` 复用成功项。
   - 效果：A 通过 B 失败 → 修 B 重入只跑 B（e2e 序列 AB→ABB）。
4. **内容身份**（`src/verify-code-identity.js`）：`codeVersion.head` = `git rev-parse HEAD^{tree}`（amend 仅改提交信息不漂移）；v3 `anchorHash` = 设计语义锚（design_sha256+blocks+order，不含 recorded_at/recorded_by/source）。

## 三、验收矩阵执行结果

| 场景 | 结果 |
|---|---|
| 相同测试命令执行两次 | `buildVerifyPlan` 六维去重合并（既有覆盖，verify-plan.test.mjs 回归绿） |
| `--verify` 完全覆盖动态测试 | `verify-plan-dedup.test.mjs`「完全覆盖 → inferred skipped 不重复」绿 |
| `--verify` 部分覆盖动态测试 | `verify-plan-dedup.test.mjs`「部分覆盖 → 合并剩余文件」绿 |
| 不同 runner 参数不等价 | 语义 flag 差异/不可解析（&&、管道）不合并（同测试文件）绿 |
| 测试内部再次执行 lint | `verify-precheck.test.mjs` 命中 + `runVerifyLintCheck` 消费测试绿 |
| lint 性能测试与普通 lint 差异 | 断言逐字保留（lint-parallel.test.mjs 仅加记录调用） |
| 某项失败后恢复 | `verify-reuse-v3-e2e.test.mjs` FR-03（A 复用 B 重跑）绿 |
| Micro 升档后证据复用 | 升档复用逻辑（P0-5）回归 micro-verify-reuse-e2e 绿 |
| 更换审批记录代码不变 | `verify-reuse-v3-e2e.test.mjs` FR-04 e2e + `verify-code-identity.test.mjs` 绿 |
| 代码内容相同提交哈希不同 | `verify-code-identity.test.mjs` amend tree 相等绿 |
| 依赖/环境变化失效 | depsHash 既有（verify-plan.test.mjs 回归绿） |
| 代码面漂移防假绿 | `verify-precheck.test.mjs` face_mismatch 绿 |
| 并发/异常/损坏 | 一次性消费、损坏 JSON、过期 fail-closed 绿 |
| 基线失败与他侧污染 | 他侧新增未引用导出属基线红（非本变更引入，留痕）；见报告 |

**改造前后对照（案例轮 3 推算）**：ledger 77.75s → 约 25–35s（省嵌套 lint 24.7s + 合并去重 15.9s）；测试文件重复执行次数 2（重复）→ 0；同轮 lint 执行次数 2 → 1。

## 四、未纳入（边界）

- 跨会话并发同款验证互斥/共享缓存（需跨进程锁，留后续）。
- 按项输入依赖闭包级 codeSame（正向 import + 读文件不可静态界定；以全局 tree+dirtyFace 保守判定）。
- 开发期 Agent 手动自测（不在 CLI 控制面；维持「不必预跑同款命令」引导）。
- pre-push / CI 独立全量门不变。
