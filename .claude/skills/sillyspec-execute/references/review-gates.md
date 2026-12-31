# execute 评审门（Task Review 已退役 + Stage Review Gate 按需）

> 本文件由 SKILL.md 拆出（2026-12-24-baseline-red-debt，D-001@v1：SKILL.md 超 20KB 压缩截断线）。**到步现读**：execute 完成/`--done` 撞 Stage Review Gate 时读本文；平时无需加载。

## Task Review 层已退役（2026-09-26；2027-01-01 清理遗留回路）

- execute `--done` **不再**校验/要求 per-task `review.json`，批量完成也不再自动补 `cannot_verify` 草稿——全勾 + 代码客观核验非零变更即可批量完成。
- 归档完成度判定改为**确定性证据**（`summarizeTaskCompletion`：tasks.md 勾选 × task tick 侧车 / 提交 task token / 显式 review.json）；`cannot_verify` 自动草稿仅信息注记，**不要求派子代理补复核、不阻断归档**。
- 显式需要独立评审走按需通道（`flow start --review` 或 `local.yaml ceremony.force_tier` → Stage Review Gate），不属本层。
- 以下旧 review.json 契约仅作**兼容读侧**参考（`sillyspec review write` / `backfill-reviews [--adopt]` 手动命令保留；无 gate 再强制消费）：

### task 级 review.json 契约（兼容读侧，非门禁）

- 路径：`.sillyspec/.runtime/execute-runs/<execute-run-id>/tasks/task-XX/review.json`（目录不存在需先建）。
- `execute-run-id` 取自**第一次** `--done` prompt 输出（形如 `exec-2026-07-28-112833`），也写在 marker 文件 `.runtime/current-execute-run-id-<变更名>`。多个 run 时 gate 读最新 marker。
- 字段（`schemaVersion:1`）：

  ```json
  {
    "schemaVersion": 1,
    "task": "task-01",
    "base": "<git-base-commit-hash>",
    "head": "<git-head-commit-hash>",
    "changedFiles": ["src/..."],
    "specVerdict": "pass",        // pass | fail | cannot_verify
    "qualityVerdict": "pass",     // pass | fail | cannot_verify
    "reviewerNotes": "...",
    "requiredEvidence": []        // cannot_verify 时必须非空
  }
  ```

- `base` / `head` 必须是**真实 git commit**（`git rev-parse --verify`）。`changedFiles` 与实际 `git diff base..head` 完全不相交视为可疑。base..head 空 commit diff 但 working-tree 有未提交改动 → 视为有效改动。

> 🔧 **首选命令式写入（2026-09-07 起）——不要手拼 JSON**：
>
> ```bash
> sillyspec review write --change <变更名> --task task-NN --spec pass --quality pass --notes "评审备注"
> ```
>
> verdict/notes/evidence 由你给；`schemaVersion`/路径目录/`execute-run-id`/`base`/`head`/`changedFiles`/`diffPaths` 全由 CLI 从 git + task 卡代算，写完即过 schema。`cannot_verify` 必须加 `--evidence "..."`；归属切片为空（改了声明外文件 / 纯验证任务）时 CLI 会报错列出 diff 候选——确认后用 `--changed-files <a,b>` 显式给出（纯验证任务 `--changed-files ""` 空覆盖 + evidence 披露）；已存在的 review 拒覆盖，`--force` 越过。
>
> 手写整文件仍是兼容路径：mechanics 字段勿手算——可瞎填占位（如 `"base": "TODO"`），写完跑 `sillyspec backfill-reviews --change <变更名> --adopt` 一键重算代填（verdict 原样保留）。

- 后端 router task 另需产出 API 端点清单：`sillyspec endpoints extract --change <变更名> --task <task-NN>`（CLI 静态扫描 FastAPI/Express/Spring 路由装饰器生成 endpoints.json，sillyspec validate-artifacts 契约面校验消费（原 verify 探针 5 已随阶段退役）；扫描面默认取 task 卡 allowed_paths ∪ design 清单，也可 `--dir`/`--files` 显式指定）。勿手扫装饰器手写——易漏 endpoint。

## Stage Review Gate（execute 末尾的 acceptance review.json）

> **按需独立评审（2026-12-30-review-on-demand-simplification）**：Stage Review Gate 默认不要求 stage review.json（`tier=self`，gate 放行并出非阻断风险提示）；仅当用户显式要求（`local.yaml ceremony.force_tier` 为 S2/S3，或 MASTER 子包 `master-ownership.json` 在场）时 `tier=independent` 并强制校验 review.json（FAIL 阻断/PASS 放行）。确定性检查（实测门/验证证据一致性/交付归属对账/risk-recheck）不受影响。

execute 阶段完成时（`tier=independent` 显式要求下）需一个 stage 级 `review.json`（在 "完成确认"/acceptance 步骤产出）。CLI `Stage Review Gate` 硬校验其 schema 与 `docHash` 真实性。

- 路径：`.sillyspec/.runtime/stage-reviews/execute-<run-id>/review.json`——**目录名 = `execute-` + marker 值原样**（run-id 本身已带 `review-` 前缀：marker 值 `review-2026-10-15-001431` → 目录 `execute-review-2026-10-15-001431`。勿再拼一层 review-，也勿拿 marker 值当完整目录名）。目录可能不存在需手建；run-id 由该步 `--done` prompt 输出指定；marker 文件 `.runtime/current-stage-review-run-id-execute-<变更名>`。
- **run-id / marker 由 CLI 自动生成注入**（review step prompt 渲染时 echo 完整目录路径 + 写 marker；撞 gate 报缺 review.json 时 gate 也 echo 完整路径 + 写 marker）。直接用 CLI 给的路径写 review.json，**勿手算 run-id、勿手写 marker**。卡住时用 `sillyspec register-stage-review --change <名> --stage execute` 一步生成。
- 字段（`schemaVersion:1`，`reviewType=acceptance` —— 区别于 brainstorm/plan 的 `"design"`）：

  ```json
  {
    "schemaVersion": 1,
    "reviewType": "acceptance",
    "reviewedFiles": ["changes/<变更名>/design.md", "<可选追加 git diff 涉及的源码>"],
    "docHash": "<sha256(reviewedFiles[0] 文件内容，hex)>",
    "specVerdict": "pass",       // pass | fail | cannot_verify
    "qualityVerdict": "pass",    // pass | fail | cannot_verify
    "checklist": [               // 扁平数组（非按层嵌套！），逐条对照 design 章节 + FR/NFR/决策核验代码
      { "item": "FR-01 排序", "result": "pass", "note": "..." }   // result: pass | gap | fail
    ],
    "requiredEvidence": [],      // cannot_verify 时必填非空
    "reviewerNotes": "..."
  }
  ```

- `docHash` = `sha256(主审查文档内容)`（hex）—— execute 主审查文档是 `design.md`，即 `reviewedFiles[0]`。CLI 会重算 sha256 比对，不符判伪造（fail-closed）；找不到主文档也 fail。**docHash 可先占位（如 "TODO"）勿手算**——改 design.md 后跑 `sillyspec register-stage-review --change <变更名> --stage execute --refresh-hash` 一键重算代填（verdict 保留；design 改版多阶段联动加 --all）。忘跑也不会被拦：gate 检测到「仅 docHash 失配」时自动机械重算放行（verdict 保留 + 审计行留痕）；schema/verdict 错误照常 fail-closed。
- `tier=independent`（仅用户显式要求独立评审时）必须由独立 QA 子代理产出该 review.json（独立上下文，不共享实现者分析）；`tier=self`（默认按需独立评审）由当前 agent 自审。
- **审查范围**（tier=independent 时）：Task Review 层已退役（无 per-task review.json 前置），QA 子代理对照 design×实际 diff 逐 task 核验实现一致性。三项始终必查：跨 task 交界、design.md 整体对照、组装行为（全量测试/构建/启动）。
- 该 acceptance review 同时覆盖"代码审查"视角，后续代码审查步骤仅需轻量复审。

> 运行时 CLI 会把精确 schema 表 + 完整 JSON 示例 + docHash 算法注入到该步 prompt。本段为常驻摘要；以你实际收到的注入版契约为权威逐字模板。
