# 验证证据复用与重复执行治理（C4，2026-12-24-agent-verify-reuse）

> 父包 MASTER `2026-12-24-agent-workflow-efficiency` C4 子包；承接 I6。
> 代码单源：`src/verify-reuse.js`（`REUSE_CONDITIONS` / `canReuseEvidence` / `describeReuseRule`）。

## 五条件（全部成立才可复用）

1. 相同代码内容
2. 相同验证命令及运行环境
3. 相同验证输入与覆盖范围
4. 已有可信成功证据
5. 未发生影响结果的依赖变化

## 规则

- 验证证据复用：上述五条件全部成立时才复用已有成功证据。
- 发生漂移只重跑受影响项（不得借复用跳过受影响面）。
- 独立全量门（pre-push / CI）始终保留，复用不豁免。
- 既有 `src/verify-postcheck.js` 实测/缓存逻辑零改动（本子包只做规则单源 + 提示词/文档）。

## 三、接入实际验证执行路径（2026-12-25 返修，`2026-12-25-agent-efficiency-review-fix` FR-03，D-005@v2，复潮 C4 D-002@v1）

- **决策单源**：`itemIdentity(it)`（复用 `src/flow-state.js` 的 `projectVerifyPlanItem` 投影，排除位置名 name）→ `evaluateReuseChecks({priorItem, priorMeta, expectedItem, metaNow})`（五条件逐项可核：codeSame=`codeVersion.{head,patchSha256,dirtyFaceHash}` 全等 / commandAndEnvSame=command+cwd+repo ∧ checksConfigHash / inputAndScopeSame=项身份 ∧ anchorHash / trustedPassedEvidence=executed∧exit0∧outputSha256 在场 / depsUnchanged=`meta.depsHash` 双方在场全等）→ 每项经 `canReuseEvidence(checks)` → `planVerifyReuse({priorVerifyPlan, expectedPlan, metaNow})` 逐预期项决策（每条既有证据至多消费一次）。
- **执行路径**（micro 统一验证计划）：`flow done` 早期复验与 ledger 子步复验两处在整单失效前先算可复用集（输出「♻️ 验证证据按项复用：可复用 N/M；重跑 …」）→ `runVerifyPlan(plan, { reusableEvidence })` 命中项直接产出 `{...expected 身份, ...原证据, reused:true, reusedFrom:{name, planHash}}` 不执行（顺序：跨轮 reusableEvidence → 同轮 precomputedCommands → 真执行）。
- **依赖指纹**：`computeDepsFingerprint({cwd})`（根目录依赖清单内容 sha256，无则 `'none'`）经 `bindVerifyEvidenceMeta(depsHash)` 写入 `verify_plan.meta`；`compareVerifyEvidenceMeta` 新增 depsHash 分量——stored 缺席视为漂移（fail-closed：在途旧记录一次性失效重跑后即带 depsHash）。
- **不变量**：`evaluateVerifyEvidence` 逐项对账语义零变化（reused 项以预期身份参与对账，status=executed ∧ exit 0）；独立全量门（pre-push / CI）保留；v3 轻量道 P2 测试账本（`src/run/test-ledger.js`）零改动；`runVerifyPlan` 不传 `reusableEvidence` 时逐字旧逻辑。
- **真实 CLI 反例回归**：`test/micro-verify-reuse-e2e.test.mjs`——micro `--verify A --verify B` → 注入 `SILLYSPEC_TEST_FAULT_INJECT=archive-move-eperm` 归档失败（ledger 已 done）→ 恢复 `--verify A --verify C` ⇒ 执行序列 `A B C`（修复前 `A B A B C`），归档件 `verify_plan.items` 中 A/B `reused:true`；漂移守卫：代码提交后恢复同计划 ⇒ A/B 重跑。
