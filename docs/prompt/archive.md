# archive（归档变更）阶段提示词

> **源文件**：`src/stages/archive.js`
> **阶段定位**：规范沉淀，可追溯
> **类型**：辅助阶段（auxiliary，无活跃变更时也可执行）
> **全局角色 persona**：无
> **全局护栏 _globalGuardrails**：无（仅有 CLI 统一铁律，见 [README.md](./README.md)）
> **步骤总数**：4

> 📌 本文档展示的是**每个 step 的 prompt 模板原文**。agent 实际收到的提示词 = `outputStep` 注入的 header + persona（仅首步）+ prompt 正文（占位符已替换）+ 完成契约（仅首步）+ 铁律 + `--wait/--done` 命令模板。注入细节见 [README.md](./README.md)。

---

## Step 1/4：收口实测门

**元数据**
- optional：false
- noAI：true（`_cliAction: archiveCloseGate`——CLI 直接执行收口实测，无 agent prompt；verify 阶段退役后实测门前移至归档首步）
- outputHint：收口实测结果（CLI 实测输出 + 指纹复用记录）

---

## Step 2/4：decision-distill 决策提炼

**元数据**
- optional：false
- noAI：true（`_cliAction: archiveDistill`——CLI 机械执行决策提炼，无 agent prompt）
- outputHint：决策提炼结果（CLI 机械执行输出）

---

## Step 3/4：extract-module-impact 与归档语义收尾

**元数据**
- optional：false
- outputHint：归档语义收尾结果
- 等待配置：
  - conditionalWait：true
  - repeatableWait：true
  - maxWaitRounds：3
  - waitReason：等待用户裁决归档语义收尾异常（模块文档同步/完成度存疑）
  - waitOptions：确认继续 / 跳过该项
- migratedFrom：任务完成度检查 / extract-module-impact / sync-module-docs / 更新路线图和提交

**本步出现的运行时占位符**
- `{TASK_COMPLETION_REPORT}` → CLI 产出的确定性完成度报告（`src/task-review.js` `summarizeTaskCompletion`：tasks.md 勾选 × 完成证据[task tick 侧车 / 提交 task token / 显式 review.json]，cannot_verify 自动草稿仅信息注记）
- `{ARCHIVE_IMPACT_AUDIT}` → `archive-delta.js` `auditModuleImpactAgainstDiff` 产出的 module-impact 三重核对报告

**提示词原文**

````markdown
归档语义收尾：完成度判定 → module-impact 终审 → 模块文档同步 → 路线图更新，一次完成。

### ① 任务完成度判定（真相源 = 确定性证据：tasks.md 勾选 × 完成证据）
#### 任务完成度报告（CLI 已注入，勿自行数 checkbox）
{TASK_COMPLETION_REPORT}
- 判定口径：tasks.md 每格勾选须有完成证据（task tick 侧车 / 提交 task token / 显式 review.json pass）才算完成；报告已按该确定性证据汇总。
- 报告「未完成 / 缺证据」= 0 → 完成度合格，继续 ②。
- review.json 的 cannot_verify 自动草稿属已退役任务评审层残留，仅信息注记——不要求派子代理复核，不作为阻断或等待理由。
- 存在未完成 / 缺证据任务 → --wait 请用户裁决，勿自行放行。

### ② module-impact 终审（机械核对已由 CLI 代算——不要重跑 git diff 手工比对，直接消费报告）
{ARCHIVE_IMPACT_AUDIT}
- 报告标「不一致」的项才需裁决修正 module-impact.md（以 git diff 为准——真实 > 记录）；「一致 ✓」跳过。
- module-impact.md 缺失时先跑 `sillyspec module-impact --change <change-name>` 生成骨架（含「## 模块影响矩阵」「## 未匹配文件」「## 更新结果」三章节——workflow contains_sections 契约同源，勿删章节；归属列 CLI 预填），逐行填「影响类型」与 review 标记，未命中文件归「未匹配文件」章节；首行标题用中文 `# 模块影响分析（Module Impact）— <变更简述>`。

### ③ 模块文档同步（结构化事实改 _module-map.yaml，语义解释改模块卡片，一个信息只维护一次）
- 按 module-impact 影响类型更新 _module-map.yaml（paths/depends_on/used_by/entrypoints/status/needs_review）与受影响模块卡片（契约摘要/关键逻辑/定位/注意事项；内部实现变化通常不更新卡片）。
- 人工备注（MANUAL_NOTES 标记区间）永远保护回填；标记缺失/重复 → needs_review: true。
- 新建卡片用骨架模板（frontmatter `author: <git-user>` / `created_at: <now-datetime>` 占位符由 CLI 每步替换真值，照抄即过元数据校验）；一级标题 `# <中文名>（<module-id>）`。
- 常规（无 needs_review 影响/无 unmapped/人工备注标记齐全）→ 直接写入 + --done；异常（needs_review/unmapped/备注标记缺失/覆盖丢手动字段）→ --wait 请用户裁决。
- 回填 module-impact.md「更新结果」表（目标列 `_module-map.yaml: <module-id>` 或 `modules/<module-id>.md`，区分 done/skipped）——归档前保持清零（verify 阶段已退役，死信校验归 archive 前置）。
- 如需 rebuild 索引：`sillyspec modules rebuild --force` 会清空手动维护字段，仅当可接受时用（优先手动更新）。

### ④ 路线图更新
- `.sillyspec/ROADMAP.md` 存在 → 标记对应 Phase 为已完成。
- DB 注销由「确认归档」--confirm 时 CLI 完成（unregisterChange），无需手动。

### 输出
完成度判定结论 + module-impact 修正摘要 + 已同步文件列表 + 路线图更新（异常时附裁决结果）
````

---

## Step 4/4：确认归档

**元数据**
- optional：false
- outputHint：归档确认
- requiresConfirm：true（收口必须先 `--done --confirm`）

**本步出现的运行时占位符**
- `{SCOPE_AUDIT_TABLE}` → `scope-audit` 产出的变更范围对账表（计划改动 × 实际改动三态全表 + 行数）
- `{TASK_COMPLETION_REPORT}` → 同上（归档前最后注视）

**提示词原文**

````markdown
确认归档内容，由 CLI 执行目录移动。

### 操作
1. 展示：变更目录名、包含的文件列表（含 module-impact.md）、生成总结
2. 展示变更范围对账表（计划改动 × 实际改动三态全表 + 行数——CLI 机械注入如下，勿手算勿手改；⚠️ 计划外文件补 design.md 声明或 --output 注明原因，计划未动文件确认是否遗漏；advisory 对账不阻断归档，注入异常时该区置换单行降级指引，回退手跑 `sillyspec scope-audit --change <变更名>`）：

{SCOPE_AUDIT_TABLE}

3. 确保任务清单（tasks.md）所有 task checkbox 都已勾选；对照下方完成度快照做归档前最后注视（未完成/存疑 → 停下勿确认）：
{TASK_COMPLETION_REPORT}
4. 若上一步机械决策提炼输出「⚠️ rejected 决策缺否决理由/复潮条件（needsWait）」：先按其指引处理——补录 decisions.md 缺失字段后重跑提炼命令（幂等），或经用户裁决跳过该条；处理结果写进本步 --output
5. **git 暂存已由 CLI 自动完成**（归档完成时自动 add：`.sillyspec/changes/archive/`、本次同步的模块文档、`.sillyspec/knowledge/decisions/`——未提交，由用户通过统一提交工具处理）——你不需要也不应该手动 git add
6. 让用户确认后，用 `--confirm` 完成本步骤：
   `sillyspec run archive --done --confirm --output "确认归档"`
7. CLI 会创建 `.sillyspec/changes/archive/`，并将变更目录移动到 `.sillyspec/changes/archive/<原变更名>/`

8. **收口输出转达义务**（知识可见性契约，2026-09-23）：--confirm 收口输出里若出现「📚/⚠️ 知识收件箱」横幅（uncategorized 待审知识标题清单），必须在最终回复中**原文转达用户**——CLI 输出用户不可见，你的转述是用户看到它的唯一通道；未出现则不提及（不得编造）。

### 输出
归档完成 + archive 目录路径
````
