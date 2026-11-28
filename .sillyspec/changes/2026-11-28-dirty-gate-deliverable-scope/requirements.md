---
author: flow-machine-draft
created_at: 2026-11-28T15:41:52.541Z
---
# 需求规格（Requirements）— 2026-11-28-dirty-gate-deliverable-scope

## 功能需求

### FR-01: 共享主仓：dirty 缺口全在 design 交付面外 → 不阻断，advisory 留痕后放行

- 共享主仓（非 exclusive）收口时，未签收 dirty 缺口与 design.md「文件变更清单」交付面求交为空 → **禁止**硬阻断；**必须**输出 advisory 留痕行（缺口数+判定依据）后放行归档。理由：dirty 全在交付面外 = 用户其他本地工作，不属于本变更未入冻面。

#### 场景：交付面外 dirty 放行

Given 共享主仓、design 文件变更清单含 `src/a.js`、工作区 dirty 仅 `docs/note.md`（面外）
When `flow done`
Then 不 exit 1，输出含「交付面外」语义的 advisory 行，patch 照常冻结、归档继续

### FR-02: 共享主仓：dirty 缺口含 design 交付面内文件 → 仍硬阻断 exit 1（原语义不变）

- dirty 缺口与 design 交付面求交**非空** → **必须**保持原硬阻断（exit 1）与三选一提示——交付面内有未提交文件意味着冻结件将缺本变更交付，审计不完整。

#### 场景：交付面内 dirty 阻断

Given 共享主仓、design 清单含 `src/a.js`、dirty 含 `src/a.js`
When `flow done`
Then exit 1，提示三选一处置

### FR-03: design.md 清单缺失或不可解析 → 维持原硬阻断（fail-closed 不降级）

- design.md 无「文件变更清单」节或解析结果为空 → **必须**按原逻辑硬阻断（exit 1）——无声明面即无法判定归属，宁可多拦不可错放。

#### 场景：清单缺失 fail-closed

Given 共享主仓、design.md 无文件变更清单节、存在 dirty
When `flow done`
Then exit 1（同改动前行为逐字一致）

### FR-04: 独占树（worktree / --freeze-dirty）行为逐字不变

- exclusive 路径（会话专属 worktree 或 `--freeze-dirty`）**必须**保持零改动——dirty 全量并入冻结、不产生告警、不受本变更新判定影响。

#### 场景：worktree 独占零影响

Given 会话专属 worktree、任意 dirty
When `flow done`
Then 未提交文件全部入冻（既有 🔒 行），无新增告警/判定

### FR-05: 报错三选一顺序：--accept-dirty-gap 第一、--freeze-dirty 第二、提交第三

- 阻断提示的处置选项**必须**按「① 接受审计缺口（--accept-dirty-gap）→ ② 确认全归属（--freeze-dirty）→ ③ 提交」排序，提交不再列第一——平台会话用户的默认路径应是无损的 gap 签收而不是被迫提交。

#### 场景：提示顺序

Given 共享主仓 hard block 触发
When 读 stderr
Then 首个选项为 `--accept-dirty-gap`，提交列第三

### FR-06: 交付纪律 prompt 按仓形态条件化（平台用户「必须提交」文案源头修复）

- `flow start` 横幅与断点①提示的「交付纪律」段**必须**条件化表述：① 会话专属 worktree 自动并入、无需提交；② 共享主仓未提交交付走三选一；③ `tasks.md` 一并提交**仅当 `.sillyspec` 可入库**；`.sillyspec` 被 gitignore 的仓禁止指引 `git add` 被忽略路径（勾选证据走 task-ticks.jsonl / review.json 侧车）。**必须**保留「交付纪律」标题词与「tasks.md…显式 pathspec」核心语义（既有测试契约）。

#### 场景：gitignore 仓文案

Given `.sillyspec` 在 .gitignore 的仓
When `flow start`
Then 横幅明确「勾选证据走侧车，勿 git add 被忽略路径」，且不出现「唯一路径=提交」的表述

### FR-07: 新增测试覆盖上述分支，既有 dirty 门/文案测试同步更新并全绿

- 新增测试**必须**覆盖 FR-01/02/03/05（面外交集判定两方向+清单缺失+提示顺序）；FR-06 文案断言与 `test/tick-loop-nudge.test.mjs` 既有断言**必须**同步改到新契约；既有 dirty 门测试零回归（FR-04 显式断言）。

#### 场景：测试面

Given 本变更测试文件
When `node --test`
Then 新增用例全绿且既有 dirty 门/flow-protocol 测试全绿

## 测试绑定

FR-01: test/dirty-gate-deliverable-scope.test.mjs「面外 dirty 降 advisory 放行」
FR-02: test/dirty-gate-deliverable-scope.test.mjs「面内 dirty 仍硬阻断」
FR-03: test/dirty-gate-deliverable-scope.test.mjs「清单缺失 fail-closed」
FR-04: test/dirty-gate-deliverable-scope.test.mjs「独占树行为不变」
FR-05: test/dirty-gate-deliverable-scope.test.mjs「三选一顺序」
FR-06: test/tick-loop-nudge.test.mjs「交付纪律条件化文案（同步更新）」+ test/flow-protocol.test.mjs「交付纪律行仍在场」
FR-07: test/dirty-gate-deliverable-scope.test.mjs 全文件 + test/closeout-noise-fix.test.mjs / test/flow-done-preflight.test.mjs「既有面零回归」
