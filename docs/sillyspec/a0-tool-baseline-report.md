---
author: t
created_at: 2026-12-28 21:35:00
---

# A0 工具仓侧基准报告 — 2026-12-28-mm-t0-tool-baseline-fixture

> 依据：父包 `2026-12-28-multimachine-reliability-managed` / T0（W-A0T，验收 A0T-T0）；12-14 派工讨论稿 §3.1/§3.3。
> 基准 commit：`a1527344e407b664aba5b17ed99cbae25b9b1ef8`（以下数字均为该时点口径，只用于固定样本，其他仓库动态盘点）。
> 产出：`test/fixtures/a0-baseline/*`、`test/a0-baseline-fixture.test.mjs`、本报告。

## 1. 基准与复算（a1527344）

- **FR**：`.sillyspec/knowledge/fr/*.md`（24 个域文件）→ **2403** 条；唯一「变更名+本地编号」组合 **2400**；
  三组真实重号只读保留：`2026-09-25-fr-agent-writable` FR-01、`2026-09-26-full-autopilot-parity` FR-02 与 FR-03。
- **模块索引**：22 个 `.sillyspec/docs/sillyspec/modules/*.changelog.md` sidecar，经 `parseChangelogEntries`（`src/module-changelog.js`）解析 → **768** 条，其中 **114** 条带历史 `ql-` 前缀（保留来源与排序）。
- **冻结夹具**：`test/fixtures/a0-baseline/`（`fr-snapshot.json` / `module-index-snapshot.json` / `synthetic-cases.json` / `README.md`）；重放断言 `test/a0-baseline-fixture.test.mjs`（3/3 通过，不依赖 git 深历史与工作区实时状态）。
- **7 类合成样本**：无来源、同名变更、同标题不同内容、迁域、改名、撤销、重放（`synthetic-cases.json`，语义断言见测试）。

## 2. 三项 11 月旧变更逐项处置登记（只登记，未动目录）

| 变更 | 处置 | 依据 | 证据 |
|---|---|---|---|
| `2026-11-03-distill-prompt-hardening` | 已覆盖 | 平台仓 commit `d8eea47b7` 完成同等改动（propose 命令单引号 body + `--from` 来源标记、`spec_dir` 段落盘前 ls 核验与悬空回落、删除失实的「自动上行」、新增回流确认段等） | `repo://sillyhub/backend/app/modules/knowledge/distill.py`（`--from "session-distill"` L273/L286、回流确认 L311、单引号指引 L308-309） |
| `2026-11-04-activity-watchdog-race` | 已覆盖 | 平台仓 commit `326f2942a`（await interrupt 后二次复核双守卫，2026-11-04-turn-activity-watchdog P2 修复） | `repo://sillyhub/sillyhub-daemon/src/interactive/session-manager/turn-control.ts` L1004-1007（`await interrupt(...)` 后 `if (state.status !== 'running' || state.currentRunId !== runId) return`） |
| `2026-11-04-deploy-env-build-switch-cleanup` | 已覆盖 | `deploy/.env` 已无 `KNOWLEDGE_SEARCH_SERVER_BUILD` 行（文件 mtime 2026-11-04 10:57；deploy/.env 被 .gitignore 忽略，无 git 痕迹） | 平台仓 `deploy/.env` grep 无命中 |

三条在工具仓 `flow-state.yaml` 均为 `spec_approved: false`、tasks 全未勾（0/5、0/3、0/3）——历史未推进的轻量变更残留。按 12-14 讨论稿 §3.1 逐项登记，**不批量归档、不清零、不删除**（三个变更目录原样保留）。

另：`2026-12-14-knowledge-hash-id-merge-driver` 目录当前不存在（§3.1 所述「勘查时为空目录且无 flow-state」；现无该路径，无流程状态可查）。

## 3. 在途改动归属核实（只读核实，未代提交、未改写）

| 提交 | 内容 | 涉及文件 | 现状与归属 |
|---|---|---|---|
| `8f751c7d` | feat(worktree): 基线锚点显式改写 set-base 命令（`2026-12-17-worktree-pitfall-closeout` task-01） | `src/index.js`、`src/worktree.js`、`test/worktree-meta-set-base.test.mjs` | 已在 HEAD（`4fc41f47` 祖先），属已归档变更 `2026-12-17-worktree-pitfall-closeout` |
| `f93b9470` | fix(flow): flow done 首跑双阻断附现成提交命令与合并处置序列（task-02） | `src/flow.js`、`test/flow-done-acceptance-gate.test.mjs`、`test/flow-done-preflight.test.mjs` | 同上 |
| `b3439129` | fix(runtime): skipped 回执未实测警示与 checkpoint NUL 文本化（task-03） | `src/checkpoint.js`、`src/verify-postcheck.js` | 同上 |

归属结论：三项均为已入库的历史提交（`2026-12-17-worktree-pitfall-closeout` 归档件），非在途脏改动；工作区无对应未提交修改。本变更不代提交、不回退、不修改这些文件。

## 4. T2 / T3 反例隔离复现登记

### T2 双进程交错反例（B1 进度 CAS）

- 出处：父包复核材料 `verification.txt`「临时 SQLite 双进程进度回放」；`reliability-review.md:20`（B1：时间戳比较在写事务外，受控双进程旧写成功）。
- 复现（隔离临时 SQLite 库，不接共享库）：
  1. 进程 A 读当前进度（期望 `2026-12-28T01:19:18.663Z` execute）；
  2. 进程 B 写入 archive（`{ ok: true, ts: '2026-12-28T01:19:18.914Z' }`）；
  3. 进程 A 在 B 提交后仍按旧读数写 execute → `A result { ok: true, ts: '2026-12-28T01:19:18.941Z' }`，readback=execute（旧写覆盖新写）。
- 预期（T2 设计期失败用例）：条件更新应拒绝 A 的旧写（CAS 失败），readback 保持 archive。
- 隔离条件：临时库 + 双连接/双进程即可，无需共享库。

### T3 备份泄漏反例（B3 证据与交付过滤）

- 出处：`reliability-review.md:61`（B3）；现状证据：
  - `src/worktree.js:785-789` set-base 会写备份 `meta.json.bak-set-base-<ts>`；
  - `src/worktree-apply.js:103-110` `filterDeliverableFiles` 只排除 `meta.json` 与 `.sillyspec/*`，未排除 `meta.json.bak-set-base-*` → 备份可进入候选交付集；
  - `src/worktree-target-apply.js:607` 以 `meta.actualBaseHash || meta.baselineCommit || meta.baseHash` 作交付基线；`src/scope-audit.js:1014` 优先 `meta.baselineCommit`——证据起点与交付基线未分离。
- 复现（隔离 worktree 临时仓）：对 worktree 执行 set-base → 生成 `meta.json.bak-set-base-*` → 跑交付过滤（`filterDeliverableFiles`）仍保留该备份文件。
- 预期（T3 设计期失败用例）：备份不得进入交付候选集；证据起点与交付基线分离；异常时保留原基线、禁止自动清理。

## 5. T2 / T3 可开工的 A0 结论与路径

### 结论

- 工具仓 A0 基准已冻结并可独立重放（2403 / 2400 / 三组重号 / 22 模块 768 条含 114 条 `ql-` 前缀；7 类合成样本）。
- 三项 11 月旧变更均已覆盖，不重复立项；三项目录保留不动。
- 在途三提交已入库、归属明确，无脏改动需代提交。
- T2/T3 反例可直接作为设计期失败用例输入（见第 4 节）。
- **T2 / T3 可开工**：无阻塞。

### 路径

- 冻结样本：`test/fixtures/a0-baseline/fr-snapshot.json`、`test/fixtures/a0-baseline/module-index-snapshot.json`、`test/fixtures/a0-baseline/synthetic-cases.json`、`test/fixtures/a0-baseline/README.md`
- 重放测试：`test/a0-baseline-fixture.test.mjs`（`node --test test/a0-baseline-fixture.test.mjs`）
- 本报告：`docs/sillyspec/a0-tool-baseline-report.md`
- 反例出处：父包 `MASTER.md` 第 96 行；外部复核材料 `reliability-review.md` / `verification.txt`（路径见父包 `MASTER.md` 第 21 行）
- 关联既有实现（T2）：`src/progress.js`、`src/progress/`、`src/db.js`；**T3**：`src/worktree.js`、`src/worktree-apply.js`、`src/worktree-target-apply.js`、`src/scope-audit.js`

## 6. 回归基线事实

按 12-14 讨论稿 §3.3：11 月审计中 doctor 字符展开 3 项测试已通过；runtime-root 主要入口已有修复；旧 green-cache 接线已移除；测试账本已有内容摘要与时效机制。以上作为回归基线，不重复立项、不恢复旧缓存。
