import { existsSync, readFileSync, readdirSync } from 'fs'
import path from 'path'
import jsYaml from 'js-yaml'
import { getRule } from '../stage-contract-spec.js'
import { REVIEW_CHECKLISTS } from '../stage-review-checklist.js'

// 从 plan-postcheck.js 重导出（保持向后兼容）
export {
  topoSortWaves,
  validateBlueprintConsistency,
  validatePlanArtifacts,
  validatePlanFeasibility
} from './plan-postcheck.js'

// 这些解析函数已迁移到 plan-postcheck.js，此处不再定义

/**
 * 校验 design.md 是否满足 plan 执行契约
 * 第一版是轻量 markdown 结构检查，不强 schema。
 * @param {string} designContent - design.md 文件内容
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateDesignForPlan(designContent) {
  const errors = []
  const warnings = []

  if (!designContent || !designContent.trim()) {
    return { ok: false, errors: [getRule('plan.design-readiness').data.emptyMessage], warnings }
  }

  // 6 章节就绪检查(patterns + message)从 manifest 同源(stage-contract-spec.js plan.design-readiness);
  // 逐章节 test,patterns 数组任一命中即视为有该章节。算法等价旧内联正则(原 lower 变量未使用,已弃)。
  const rule = getRule('plan.design-readiness')
  for (const check of rule.data.checks) {
    const matched = check.patterns.some(p => new RegExp(p.pattern, p.flags).test(designContent))
    if (!matched) {
      (check.severity === 'error' ? errors : warnings).push(check.message)
    }
  }

  return { ok: errors.length === 0, errors, warnings }
}

export const definition = {
  name: 'plan',
  title: '实现计划',
  description: '编写实现计划 — 按 Wave 分组，每个任务独立文档',
  steps: null // 动态生成
}

// ═══════════════════════════════════════════════════════════════
// 第 1 步（LLM）：复杂度分类 + 上下文加载（合并原 ①②③④）
// ═══════════════════════════════════════════════════════════════

const stepClassify = {
  id: 'classify',
  name: '复杂度分类与上下文加载',
  prompt: `在生成计划之前，先加载上下文并判定本次需求的复杂度等级（plan_level）。

### 操作
1. 运行 \`sillyspec progress show\`，确认 currentStage 为 "plan"
2. 读取项目总览 \`{SPEC_ROOT}/docs/<project>/scan/PROJECT.md\` + 各子项目上下文
3. 读取 proposal.md、design.md、requirements.md、tasks.md
4. 如果存在 decisions.md，必须读取并提取所有当前版本 D-xxx@vN 决策 ID
   - 如果发现 priority=P0/P1 且 status=unresolved/blocking 的决策，停止生成计划，要求先回到 brainstorm 的 Design Grill 修正
   - 如果发现 superseded 决策，只引用最新版本，不引用旧版本
5. 读取 CONVENTIONS.md、ARCHITECTURE.md（技术栈含在 ARCHITECTURE.md）
6. 构建命令（CLI 自 local.yaml 注入，勿再读文件）：
{LOCAL_COMMANDS}
7. 读取 \`{SPEC_ROOT}/docs/<project>/modules/_module-map.yaml\`（不存在则跳过）
8. **交付边界复评核对（变更目录在场 \`delivery-proposal.json\` / \`delivery-boundary.json\` 时，2026-12-14-delivery-boundary-review / FR-04）**：读取两文件（\`sillyspec gate plan --change <变更名>\` 可见 CLI 结构校验结果）——plan 的任务分解必须覆盖提案全部 items（disposition 全映射，split-child 对应子包计划），不得在 plan 层缩减交付范围；若计划期需改交付承诺（增删/转移交付项、改验收、改依赖边或作用阶段、改跨包契约或版本）→ 先更新 \`delivery-proposal.json\`（CLI 仅对这四类承诺级变动判需复评，普通实现文件增减零触发）→ 在本阶段 \`--wait\` 让 CLI 挂起复评专属确认（\`delivery-reassessment\`）→ 用户受控裁决（approve token / 「确认修订」/「拒绝修订」）后才继续；\`reassessment=pending_review\` 或待确认问题未裁决时 plan 收口被 gate 阻断；「拒绝修订」保留旧版基线与已完成证据，旧批准不得用于新版
   - 根据 design.md 的文件变更清单匹配模块
   - 读取匹配到的模块文档
   - 利用模块依赖关系辅助分析（depends_on / used_by）

### 分级规则
判定 plan_level 为 none 时，需**同时满足**以下所有条件：
- 涉及文件 ≤ 2 个
- 不跨模块（改动集中在单个模块内）
- 无 schema / DB / manifest / local.yaml 变更
- 无状态机 / workflow 状态流转变更
- 无 source_root / spec_root / runtime_root 路径隔离规则变更
- 无 validator / postcheck / agent 调度行为变更
- 需求明确，无设计歧义

判定为 light（满足任一即升为 light）：
- 涉及 3-5 个文件
- 涉及 prompt 行为变更
- 涉及 validator / postcheck 逻辑
- 涉及路径规则变更（但范围可控）
- 涉及 schema/DB/状态机变更，但影响面可控
- 需要明确验收标准来防止范围漂移

判定为 full（满足任一即升为 full）：
- 预计 8 个以上 task
- 跨 3 个以上模块
- 跨技术层联动（同一变更需多层协同改造，如前端 + 服务端 + 数据库）
- 涉及 agent 调度 / worktree / isolation 逻辑
- 涉及复杂状态恢复（checkpoint / resume）
- 需要并行 sub-agent 执行
- 需要人工审查设计方向
- 涉及 worktree / baseline / sandbox 等基础设施

### plan_level 语义（编排标签，不定价评审仪式）
plan_level 只决定**工作量轴**：wave 拆分、并行子代理调度、plan 模板厚度（none 占位 / light 四段 / full 全蓝图）。
评审仪式档位（ceremony_tier，S0~S3）由 CLI 按 blast/span/friction 三轴风险**客观定价**（风险轴），与 plan_level 无关——「计划写得完整」不会、也不应触发更重的评审仪式；反之，agent 报 full 但档位为 S0/S1 时，CLI 强制轻仪执行并在审查步注入文案留审计痕。plan_level 按编排需要如实判定即可，勿用它博取或回避评审强度。

### 输出格式
在输出开头，以如下格式输出分类结果：

\`\`\`
plan_level: none | light | full
reason: <一句话说明判定理由>
estimated_files: <N>
cross_module: true | false
has_schema_change: true | false
has_state_machine_change: true | false
needs_parallel_execution: true | false
needs_human_review: true | false
\`\`\`

然后列出已加载的文件清单（含 decisions.md 当前版本/未决项状态、模块文档 + 模块依赖关系摘要）。

### 落盘锚点（必须执行）
把 plan_level 写进 plan.md frontmatter（\`plan_level: <none|light|full>\`）——上一步分类结果在本步落盘为持久锚点，后续步骤（及 context 压缩后的恢复）一律读 plan.md frontmatter，不依赖对话记忆传递。

分类完成后，继续进入下一步。`,
  outputHint: '复杂度分类结果 + 文件清单',
  optional: false
}

// ═══════════════════════════════════════════════════════════════
// 第 2 步（LLM）：生成分级计划 + 自检（合并原 ⑤⑥）
// ═══════════════════════════════════════════════════════════════

const stepGeneratePlan = {
  id: 'generate_plan',
  name: '生成分级计划',
  // 前置失败清单声明（2026-09-18-preflight-slimming task-04，D-001@v1）：产出 plan.md 前置快查
  // brainstorm 四件套规则轻子集（与生成分级计划 --done 消费的门禁同源；postcheck 轻子集
  // postcheck-lite 为 v2 扩展点——PREFLIGHT_VALIDATORS 未收录，勿用）。声明键位随步骤定义
  // 分发（键名消费见 run/prompt.js renderPreflightFailures）。
  preflightValidators: ['four-piece-rules'],
  prompt: `根据 plan.md frontmatter 的 plan_level 结果，按对应级别生成计划。plan_level 只决定编排（wave 拆分 / 并行子代理 / 模板厚度——工作量轴）；评审仪式档位一律由 ceremony_tier 按 risk 客观定价（风险轴），与本步所选级别无关。

### 操作
1. 读取 plan.md frontmatter 的 \`plan_level:\` 字段（上一步已落盘为持久锚点；文件不存在或无该字段时回退读上一步输出的分类结果）
2. 读取 tasks.md 和 design.md 了解需求范围
3. 按 plan_level 选择对应模板输出
4. **写回任务清单**：把展开后的任务清单写回 tasks.md（checkbox 行 \`- [ ] task-XX: 一句话任务名\`，可附 \`[model:xxx]\`/\`(depends_on: task-01,02)\` 行内标注）。**写回规则（D-002@v1）**：保留 frontmatter/中文标题/所有非 task-XX 行（quick 挂载的 ql-xxx 勾选行、注记等逐行保留），仅重写 task-XX checkbox 行集合——防摧毁 quick 挂载条目。**展开任务时为每个 task 确定 target_files**（该 task 计划要改动的文件清单，随下一步「生成 TaskCard」按统一格式落进卡 frontmatter 的 target_files 字段）：每项为精确仓根相对路径（✅ \`src/foo.js\`），计划新建的文件加 \`NEW:\` 前缀（✅ \`NEW:src/bar.js\`）；❌ 禁 glob（\`src/**\`）/目录前缀（\`src/dir/\`）/绝对路径。target_files 与 allowed_paths 语义不同：前者=计划要动的具体文件，后者=权限范围
5. 保存 plan.md（审查在下一步"审查计划"独立进行，不在本步自审——避免生成与自审同一次输出）；frontmatter 保留 plan_level 字段不删。**plan.md Wave 段下任务一律纯 ID 引用行**（\`- task-XX\`，不重抄任务名——任务名唯一真相在 tasks.md，重抄即双写漂移）

> ⚠️ **Wave 段格式铁律（踩坑：旧先例 \`- [ ] task-XX: 描述\` 格式会导致 postcheck 告警）：**
> ✅ 正确：\`- task-01\`（裸 ID 引用行，无 checkbox 无任务名）
> ❌ 错误：\`- [ ] task-01: 添加用户创建接口\`（checkbox + 任务名——这是 tasks.md 格式，不是 plan.md Wave 段格式）
> tasks.md 格式：\`- [ ] task-01: 一句话任务名\`（execute 从这里解析任务清单）
> plan.md Wave 段格式：\`- task-01\`（纯 ID 引用，execute 据此分组）

> **拆分粒度纪律（D-006@v1 / FR-11，R7 实证：18 卡细拆给反仪式变更预付协议税）**：
> - **默认「实现+测试同卡」**——测试与实现放同一任务卡（如写测试，TDD 同任务），不单独开「测试卡」「验收 Wave」；纯验收类动作（跑全量回归）并入相关实现卡的 acceptance/verify。
> - **禁止仪式卡**：「纯接线」「纯 module-map 录入」「纯全量回归绿」不独立成卡——此类收尾动作写进相关实现卡的 implementation 与 acceptance（几行接线并入实现，module-map 录入并入该片最后一张实现卡）。
> - **「同 Wave 文件不相交」语义澄清**：该约束防并行子代理同文件互写（调度约束），**不要求**把测试/接线/录入拆成独立任务——同一张卡携带多个文件（实现+测试+module-map）完全合法，约束只作用于 Wave 内**多任务之间**的 allowed_paths 交集。
> - 拆分对齐「可独立验收的能力边界」而非「工序步骤」——一个能力（实现+接线+单测+登记）通常=一张卡；协议成本与任务卡数线性挂钩，卡片数是税。

> **并批默认（B-③，同 Wave 文件正交任务默认并批——摊平 execute 扇出的重复上下文重建，R4-S-F 实证 5 任务 2 批收益）**：
> - 文件正交（无共享 target_files、无 provides/expects_from 契约链、无 depends_on 依赖）的同 Wave 任务默认并批 2–4 任务/批；批标注写在 Wave 段内独立行（\`> batch: task-01+task-02\`，一段多行即多批），**不替代** \`- task-XX\` 纯 ID 引用行（execute 只按纯 ID 行收任务，漏写 ID 行 = 任务不进 execute）；任务数 ≤3 的 Wave 不并批（任何并批都违反下条批数护栏）
> - 并批后整 Wave 批数 ≥ min(3, 该 Wave 任务数)（N≥3 即至少 3 批——批大小上界由此不变式约束：5 任务 → 2+2+1 三批而非 3+2 两批），保 Wave 在飞子代理数 ≥3、防墙钟回退
> - 并批不跨风险级（P0 不与 P2 混批，批内风险级不一致时按最高级拆批）；plan-postcheck 的并批提示是 warning 级护栏——S-F 型小任务（token 优先于墙钟）可显式接受（在 plan.md 相应 Wave 段注明「接受并批护栏提示」即放行，不阻断）

> **执行模式声明（execution_mode，M4——2026-09-23 R8 对撞后缺省翻转：main 直写为缺省）**：
> - plan.md frontmatter 加 \`execution_mode: main | dispatch\` 键，**缺省不写 = main**（主代理直写）；翻转依据=对撞双实证派发税（R7：直写进码 7′ vs 派发 70′；R8：同规模任务 execute 80′（6 子代理+编排）vs 单上下文进码 14′，3.6×——子代理冷启动上下文重建 + 伪并行 + 小任务全额派发开销）
> - 仅当满足判据才显式声明 \`execution_mode: dispatch\`：**任务真可并行**（Wave 内任务文件正交且墙钟可压缩）× **单任务规模大**（预估 >30min）× **上下文需分片**（单会话将撞压缩线）；不满足或拿不准一律缺省 main（误用 main 只损失并行收益，不损失任何防线与审查；误用 dispatch 白付 2-3× 墙钟与 token）
> - main 下 execute Wave 步渲染直写指引（逐任务：读卡→worktree 内实现→每任务 commit→锚点→review write→下一任务），派发段/子代理工作目录段/并发帽段/推荐分组段全抑制；worktree 隔离/写入守卫/review.json/收口门禁与 dispatch 完全一致（只换执行宿主，不换防线）
> - 直写只免「实现」派发（2026-09-23 R9 教训）：Stage Review（tier=independent）仍派独立子代理——降级自审损失审查实效（R8 基线实证审查抓过真缺口）；测试跑批输出落文件只取摘要——长输出全文进上下文是单会话 token 累积大头（R9 verify 段 13.8M 输入的大头来源）

---

#### plan_level = none
生成最小 plan.md（占位文件，保持流程兼容），不生成完整蓝图（plan_level=none 只收缩编排与模板厚度，不减免评审仪式——仪式档位由 ceremony_tier 定价）。格式：
\`\`\`markdown
---
plan_level: none
---

# 计划跳过

## 原因
<一句话说明判定理由>

## 建议直接 execute
直接进入 execute 阶段完成最小任务（任务清单见 tasks.md）。

## 验收
- 修改范围符合用户需求
- 不引入额外无关变更
- 必要测试或检查通过
\`\`\`
同时把最小任务写入 tasks.md：\`- [ ] task-01: 按用户需求完成小范围明确修改\`（同样遵守写回规则）。
**注意：** 任务 checkbox 只在 tasks.md（\`- [ ] task-XX:\` 格式，execute 阶段从 tasks.md 解析任务、按 plan.md Wave 引用分组）。

---

#### plan_level = light
生成轻量 plan.md，保存到变更目录（plan_level=light 只决定轻量模板与简化编排，不升降评审仪式——仪式档位由 ceremony_tier 定价）。只包含以下四部分：

\`\`\`markdown
---
plan_level: light
execution_mode: main  # dispatch=子代理派发（判据见「执行模式声明」；缺省 main 直写——R7/R8 对撞实证）
---

# 轻量计划（Light Plan）：<需求简述>

## 来源
直接引用 brainstorm 结论或用户原始需求，不重新扩写。

## 范围
- 涉及的文件/模块清单

## 验收
- 具体可验证的验收条目

## Review Focus 盲区清单（隐含面）
- （≤5 条——上限不是配额，写不出就停；按最可能坑到人排序。每条 = 规格隐含但没有任何任务测试覆盖的输入/条件 + 合理人预期行为 + 承接落点 task-XX；写不出显式写「已检查，无」——不留空、不编造；泛泛风险（"并发需注意"类）不算行）

## 覆盖矩阵（如存在 decisions.md）
| ID | 覆盖任务 | 验收证据 |
|---|---|---|
| D-001@v1 | task-01 | AC-01 |
\`\`\`
任务清单一律写 tasks.md（本步操作 4 写回；light 级 plan.md **无任务区**——execute 自动把注册表合成为单个隐式 Wave 串行执行）。

light 计划的约束：
- **禁止**生成 Mermaid 图
- **禁止**估时
- **禁止**泛泛风险分析（如"需要充分测试"）
- **禁止**放实现细节（函数签名、代码示例）
- 来源/目标直接引用已有文档，不重新生成
- 如果存在 decisions.md，所有当前版本 D-xxx@vN 必须在覆盖矩阵中出现（CLI 只校验 D-xxx@vN ID 字面出现在 plan.md，warning 不阻断；矩阵结构供人类追溯，CLI 不校验 D→FR→task 映射完整性）
- 如果存在 P0/P1 unresolved blocker，不生成 plan.md
- 任务清单（tasks.md）控制在 10 条以内
- 任务名使用 tasks.md checkbox 格式（\`- [ ] task-XX:\`），plan.md 不放任务行
- **比例自检**（2026-10-15-plan-review-focus）：计划产物与 spec/design 相称——整段可粘贴代码体=转录不是计划；用签名、测试断言与规格精确值承载决策，为实现者保留判断空间

---

#### plan_level = full
生成完整 plan.md，保存到变更目录（plan_level=full 只展开完整蓝图与 wave/并行编排，不加重评审仪式——仪式档位由 ceremony_tier 定价；agent 报 full 而档位 S0/S1 时 CLI 强制轻仪并留审计痕）。格式如下：

\`\`\`markdown
---
plan_level: full
execution_mode: main  # dispatch=子代理派发（判据见「执行模式声明」；缺省 main 直写——R7/R8 对撞实证）
---

# 实现计划（Plan）

## Spike 前置验证（如需要）
| Spike | 验证内容 | 不通过后果 |
|---|---|---|
| spike-01 | ... | task-XX 推翻重设计 |

> 技术不确定性高时才需要 Spike。无不确定性则跳过此节。

## Wave 1（并行，无依赖）
- task-01
- task-02

## Wave 2（依赖 Wave 1）
- task-03

## 任务总表
| 编号 | 任务 | Wave | 优先级 | 依赖 | 覆盖 FR/D | 说明 |
|---|---|---|---|---|---|---|
| task-01 | 添加用户创建接口 | W1 | P0 | — | FR-01, D-001@v1 | ... |
| task-02 | 添加角色创建接口 | W1 | P0 | — | FR-02 | ... |
| task-03 | 用户创建接口联调 | W2 | P0 | task-01,02 | FR-03 | ... |

## 关键路径
task-01 → task-03（最长路径，决定最短交付周期）

## 全局硬约束（从 design.md 逐字抄录，绑定所有 task）
- （逐字抄录 design.md 中绑定**每个** task 的硬约束：版本底线 / 依赖限制 / 命名与文案 / 精确值 / 兼容策略 / 非目标边界——执行期子代理只读自己的任务卡 + 本段、不重读 design 全文，抄录失真 = 执行期偏差源头；无跨 task 硬约束时可省略本段）
- 示例：Node ≥ 20；禁止新增运行时依赖；错误文案一律中文

## 全局验收标准
1. 变更测试面通过（按风险分档：高风险强制自动化测试；普通/低风险可用命令验证/行为实测/人工验收——判据见 testcase-design 与 requirements 验证方式）
2. 集成敏感 task（路由/layout/跨进程装配）建议加集成冒烟验收——组件单测全绿 ≠ 集成正确
3. （brownfield）未配置新功能时行为不变

> 验收结论不落在 plan.md（此段是验收清单，plan.md 不做执行态文件）——逐项核验结果由 execute 阶段各 task 的 review.json（verdict + 证据）承载，收口实测由 archive 前置门核验（verify 阶段已退役，完整流程四阶段）；task 级验收对照 TaskCard frontmatter 的 acceptance 字段。

## Review Focus 盲区清单（隐含面）
规格/设计隐含、但没有任何任务测试覆盖的输入/失效模式（≤5 条——上限不是配额，写不出第 4 条就停；按最可能坑到人排序；每行 = 具体输入或条件 + 可判定预期行为 + 承接落点；泛泛风险分析不算行）：

| # | 输入/条件 | 合理人预期行为 | 承接落点 |
|---|---|---|---|
| 1 | ... | ... | task-XX（acceptance/测试） |

（写不出 → 写「已检查，无」一行——不留空、不编造。）

## 覆盖矩阵（如存在 decisions.md）
| ID | 覆盖任务 | 验收证据 |
|---|---|---|
| D-001@v1 | task-01 | AC-01 |
\`\`\`

full 计划的约束：
- **禁止**估时（任务总表不含估时列）
- **禁止**泛泛风险分析（"需要充分测试"类废话转为具体验收条目）
- **比例自检**（2026-10-15-plan-review-focus）：计划产物（plan.md + TaskCard implementation）与 spec/design 相称——整段可粘贴代码体=转录不是计划；用签名、测试断言与规格精确值承载决策，为实现者保留判断空间
- Mermaid 依赖关系图**仅当依赖关系非平凡时生成**（线性依赖或全并行时不生成）
- **Wave 段 ID 引用行必须保留**（\`- task-XX\` 纯 ID、无 checkbox 无任务名——机器解析依赖；任务名唯一真相在 tasks.md，plan.md 重抄即双写漂移）
- plan.md 包含 Wave 分组 + 任务总表 + 关键路径 + 全局硬约束（design 有跨 task 硬约束时逐字抄录）+ 全局验收标准，**不放实现细节**
- 如果存在 decisions.md，plan.md 建议包含当前版本 D-xxx@vN/FR-xxx 覆盖矩阵（CLI 只校验 D-xxx@vN/FR-xxx ID 字面出现在 plan.md，warning 不阻断；矩阵的 D→FR→task 映射完整性供人类追溯，CLI 不校验——勿以为画了矩阵就被结构校验）
- 如果存在 P0/P1 unresolved blocker，不生成 plan.md，输出阻塞清单
- 实现细节写到后续的 tasks/task-NN.md 中
- 每个任务编号格式：task-01、task-02 ...
- 任务总表的优先级：P0（必须）/ P1（重要）/ P2（可选）
- 总任务数控制在 15 个以内

### Spike 前置验证（仅 full）
当存在技术不确定性时，在 Wave 之前设计 Spike：
- 涉及新技术栈/未经验证的集成 → 需要 Spike
- 涉及安全隔离/性能瓶颈 → 需要 Spike
- 纯业务逻辑/确定的技术方案 → 不需要 Spike
- 每个 Spike 定义：验证内容 + 通过标准 + 不通过后果

### 批量模式指引（仅 full）
如果 design.md 或需求中包含批量特征（关键词：批量/模板/引擎/N个相似），按以下原则规划：
- ❌ 不要列出每个实例作为独立任务
- ❌ 不要在文档中嵌入数据
- ✅ 设计通用架构，Wave 1 聚焦架构
- ✅ 数据转换用脚本完成，单独一个 Wave
- ✅ 总任务数控制在 10 个以内

---

### 通用操作（所有级别）
1. 读取 tasks.md 获取任务列表（注册表唯一真相）
2. 读取 design.md 获取文件变更清单
3. 读取 plan.md frontmatter 的 \`plan_level:\` 字段（持久锚点；缺失时回退上一步输出）
4. 按对应级别模板生成内容
5. 保存到变更目录下的 plan.md（路径格式：\`{SPEC_ROOT}/changes/<change-name>/plan.md\`，其中 <change-name> 是变更目录名，直接使用，不加子目录。正确路径示例：\`{SPEC_ROOT}/changes/2026-05-28-agent-log-streaming/plan.md\`）
6. 写回 tasks.md（本步操作 4 的写回规则：仅重写 task-XX checkbox 行集合，保留非 task-XX 行）
**plan_level 为 none 时生成最小 plan.md（占位），不生成完整蓝图。**

---

### 输出
plan_level + 计划内容（审查在下一步独立进行）`,
  outputHint: 'plan_level + 计划内容',
  optional: false
}

// ═══════════════════════════════════════════════════════════════
// 第 2.5 步（LLM）：审查计划（独立于生成，按规模分级）
// ═══════════════════════════════════════════════════════════════

/**
 * 审查计划 step —— 把"审查"从生成 step 拆出（原 stepGeneratePlan 生成+自检同次输出是最严重的 self-review）。
 * 按档分级（2026-09-18-ceremony-risk-pricing task-05）：tier 由 ceremony_tier 风险定价映射——
 * S0/S1→self（CLI 清单核验[+定向探针]）、S2/S3→independent（单轮/两轮）；plan_level 降级为编排标签，
 * 不再驱动评审仪式档。占位符 {REVIEW_TIER} / {REVIEW_TIER_REASON} / {STAGE_REVIEW_RUN_ID} 由 run.js 注入
 * （{REVIEW_TIER} 注入值随附 ceremony 档位菜单，见 run/prompt.js renderCeremonyTierInjection）。
 */
const stepReviewPlan = {
  id: 'review_plan',
  name: '审查计划',
  conditionalWait: true,
  // 前置失败清单声明（2026-09-18-preflight-slimming task-04）：审查步不产出规范文件、无
  // --done 门禁面要前置快查——显式空声明锚定键位（renderPreflightFailures 空/未声明同态返 ''）。
  preflightValidators: [],
  waitReason: '等待用户确认计划后进入执行',
  waitOptions: ['确认，进入执行', '需要调整'],
  prompt: `对上一步生成的 plan.md 做审查。生成与审查分离——不在生成 plan 的同一上下文里自审，避免确认偏差。

### 执行前确认门（plan_level=full 时）
plan.md 审查通过后、进入 execute 前，若 plan_level=full（跨模块/大变更），必须先向用户展示计划摘要并等待确认，不要让 AI 默认共识擅自开工：
- 展示：Wave 分组 + task 总数 + 关键 allowed_paths 边界 + 依赖说明（一两屏内，不贴全文）
- 调用：\`sillyspec run plan --wait --reason "等待用户确认计划" --options "确认，进入执行,需要调整" --output "计划摘要"\`
- 用户确认后再 --done；plan_level=none/light（小变更）无需等待，正常完成即可
- 变更目录在场 \`delivery-proposal.json\` / \`delivery-boundary.json\` 时，审查清单追加「交付范围对账」：plan 任务是否覆盖提案全部 items（含 split-child 子包归属）、Wave 划分与 children/dependencies 是否一致、\`reassessment=pending_review\` 或待确认问题未裁决时不得确认进入执行（先经 CLI 受控裁决；用户「确认，进入执行」不替代复评批准）

### 当前审查分级（CLI 按 ceremony_tier 风险定价，占位符由 run.js 注入）
tier: {REVIEW_TIER}（{REVIEW_TIER_REASON}）
- tier=self（默认按需独立评审）：当前 agent 直接执行下方审查清单——S0=CLI 清单核验；S1=CLI 清单核验+定向探针抽查（对最高风险条目定向读源码验证）；S2/S3 风险档按需默认同样不强制独立评审（CLI 已出非阻断风险提示）——清单机械项一条不省
- tier=independent（仅用户显式要求：local.yaml ceremony.force_tier 为 S2/S3，或 MASTER 子包）：必须用 Agent tool 启动独立的计划审查子代理（独立上下文，不共享你生成 plan 时的分析与倾向），由子代理执行下方审查清单并输出 review.json——S2=单轮；**S3=双视角并联评审**：A 视角（计划可执行性：任务拆分/依赖/契约/规模映射，按下方审查清单）+ B 视角（计划与四件套对账：FR↔任务覆盖、design 文件清单↔allowed_paths、验证方式↔任务验收、任务计数与依赖无环）两路子代理 run_in_background: true 并行，各写 review-A.json / review-B.json 中间件，主代理合并为单一 review.json（checklist 加 lens:"A"|"B"，verdict 取严）；第二轮只复核 A/B 分歧与首轮未决项，不重开全文
- 仪式按 risk 计价，plan_level 仅编排：agent 自报 plan_level=full 而 CLI 判档 S0/S1 时，CLI 强制轻仪执行并在注入文案留审计痕（强制轻仪说明行随 tier 注入）——不因「计划写得完整」进入 independent×2，勿自行升仪对抗定价

### 审查清单（读取 plan.md 的 plan_level，逐条核对）
${REVIEW_CHECKLISTS.plan.map((item) => '- [ ] ' + item).join('\n')}

### tier=independent 时：启动 plan-review 子代理
{PRIOR_REVIEW_FACTS}
用 Agent tool 启动子代理（subagent_type: general），**材料包口径（2026-09-19-review-material-cli-wiring）**——CLI 已机械组装注入下方（src/review-material-pack.js assembleStageReviewMaterials('plan-review')：design 硬约束，缺「全局硬约束」节时 decisions.md P0/P1 accepted 决策兜底）；「plan 差量」节留位——派发前由你逐约束判定补齐（一致/偏离/未覆盖＋注），留空则评审者按 cannot_verify 列缺件。把补完的整包贴进派发 prompt：
{REVIEW_MATERIALS}
prompt 要点：
1. **材料包是评审基准面**：{{include: material-pack-baseline}} plan.md 本体可读（审查对象），design.md 只读包内 digest＋点名锚（不是全文）。
2. 执行上方审查清单，每条给 pass/gap/fail + 证据
{{include: review-unsupervised-exempt}}
3. 输出 review.json(CLI Stage Review Gate 将硬校验,契约如下 —— schema + 完整示例 + docHash 算法,照抄改值):
{REVIEW_JSON_CONTRACT}
4. verdict=fail 时在 reviewerNotes 写明阻断项
5. 执行纪律（坑 review-subagent-stall，2026-09-15 wp EHS 会话实证：plan 审查重核三仓源码 94 分钟不收敛——brainstorm 阶段已两轮实证的结论被全量重验）：brainstorm 阶段 design review 已实证的结论（checklist pass 项、file:line 锚点）**直接引用勿重验**，本阶段只审 plan 特有面（任务拆分/依赖/契约/规模映射）；必读材料读完即逐条出结论落盘，仅结论存疑时定向补证，禁止循环扩大核验面（连续读文件 10+ 次仍零结论 = 基于已读材料立即收敛）。
6. 写通道降级：{{include: review-subagent-discipline}}
7. **审查经济学三律（2026-09-20 对撞实验驱动，同 brainstorm Grill 步）**：①批量取证预算——子代理取证动作上限 **10 次**（材料包基准面 + plan.md + ≤3 次定向补证），鼓励一条 bash 内 sed 多段/grep 批量锚点/多文件串联取证，单文件整读仅限主审文档，到达即出 verdict 禁「再确认一下」续读，派发 prompt 明示此预算；②FAIL 后增量复审——修复阻断项后先跑 \`sillyspec register-stage-review --change <变更名> --stage plan --refresh-hash\` 把 docHash 钉成修订后真实值，再 **resume 同一子代理**只发修复说明+diff 验证「阻断项解决否」，不重开全文审（64s vs 322s = 5 倍差实证），review.json checklist 追加增量复核行，**改判 pass 时更新 reviewScope 为 { "mode": "incremental", "coveredItems": [<首轮阻断项清单>], "fullReReview": false }**（gate 输出「增量通过仅覆盖 N 条」警示，汇报须带覆盖面）；原 agent 不可 resume 才新开（prompt 附首轮阻断项仍只验阻断项）；③**并行化**——派发用 run_in_background: true，主代理立即继续 Step 4（生成 TaskCard），回收在即将 --done 本步骤前（pass → 完成 / fail → 增量复审 / 在跑 → 等待），Stage Review Gate 照常硬校验；④**审查只读纪律**——子代理工具面只读（Read/Grep/只读 Bash），禁止 Edit/Write 被审产物（design/plan/四件套/源码），唯一可写 review.json，发现问题写 checklist/blockers 由主代理修（2026-09-20 实证 Grill 越权改 design 15 处；③并行化下同文件双写竞态的前置防线，详见 brainstorm Grill 步全文）；⑤**子代理 model 档位建议**——派发时 model 参数用宿主可用的轻快档（如 haiku/flash 级），审查是「读＋比对＋判定」不需主模型档位。

### 补充复查（2026-10-15-plan-review-focus）
1. **Review Focus 承接复查**：plan.md「Review Focus 盲区清单（隐含面）」每行是否落到拥有该代码的 task 的 acceptance/测试；空节必须是显式「已检查，无」而非跳过或编造低价值行凑数（≤5 条是上限不是配额）。
2. **比例自检复核**：plan.md 与 TaskCard implementation 与 spec/design 相称——整段可粘贴代码体=转录不是计划；签名+测试断言+规格精确值承载决策足够。
3. **共享面预扫留表**：每对共享 target_files / provides-expects_from 契约链 / 依赖边的任务逐对核「产出 vs 消费」一致、每张卡自洽（测试所指=代码所指、创建文件=后文触碰文件），核验结果以**表格**写进审查输出（共享对两任务一行、单卡自洽一行）——"scan is clean" 而无表格行 = 没扫过；plan-postcheck 硬校验的是字段对齐，此处核语义矛盾。

### module-impact.md 首版（scale≠small 时：CLI 自动生成，审查步勿手写）
module-impact.md 首版**由 CLI 在本阶段 --done 时自动生成**——文件×模块归属按 _module-map.yaml 前缀匹配机械预填，章节含「## 模块影响矩阵」「## 未匹配文件」「## 更新结果」表骨架（每受影响模块一行 pending），影响类型列留 <!--TODO--> 由 execute 按实际 diff 回填（archive 前置死信校验要求该表清零）。已存在不覆盖。手写整份首版是历史返工根源（章节标题变体会被 archive contains_sections 硬拦），**本步不要手写**。
仅当 --done 报 module-impact 缺失时（如无 module-map 的绿地项目生成降级失败），按 gate 报错提示手写兜底：两章节标题逐字用「## 模块影响矩阵」「## 未匹配文件」（未命中的文件归「未匹配文件」章节），并含「## 更新结果」表骨架（行：\`modules/<id>.md\`、\`_module-map.yaml\`，状态列 pending/skipped，末列是状态列，勿追加其他列）。

execute 阶段会按实际代码变更更新此文档；archive 阶段会最终确认它（verify 阶段已退役）。

### 输出
- tier=self：审查清单结果（每条状态 + 偏差说明）
- tier=independent：子代理产出的 review.json 路径 + verdict 摘要`,
  outputHint: 'plan 审查结果（self=清单 / independent=review.json 路径+verdict）',
  optional: false
}

// ═══════════════════════════════════════════════════════════════
// 第 3 步（LLM）：生成紧凑 TaskCard（子代理并行）
// ═══════════════════════════════════════════════════════════════

/**
 * 构建紧凑 TaskCard 协调器步骤（默认主 agent 直填；>8 任务且跨模块/上下文紧张时按 batch 派子代理）
 * 每个 task 生成 20~40 行紧凑可执行卡片
 * 允许把多个相关 task 合并为一个 batch，由单个子代理一次生成多张卡片，
 * 在保留 plan 任务拆分完整性的同时减少子代理调用数量。
 */
export function buildCoordinatorStep(changeDir, taskNames) {
  const changeName = path.basename(changeDir)
  // 填卡 batch 阈值项目化（2026-10-06-verify-docs-prefill task-03）：「task 总数 ≤N 主 agent 直填」
  // 原硬编码 8——430 万 token 填卡实证后按项目体系可调（local.yaml plan.fill_batch_min_tasks，
  // integer ≥1，非法/缺省回退 8）。specBase 自 changeDir 推导（changes/<名> 的父目录）。
  const fillBatchMin = (() => {
    try {
      const specBase = String(changeDir || '').replace(/[\\/]+changes[\\/]+[^\\/]+$/, '')
      if (!specBase || specBase === changeDir) return 8
      const p = path.join(specBase, 'local.yaml')
      if (!existsSync(p)) return 8
      const doc = jsYaml.load(readFileSync(p, 'utf8'))
      const v = doc && doc.plan ? Number(doc.plan.fill_batch_min_tasks) : NaN
      return Number.isInteger(v) && v >= 1 ? v : 8
    } catch { return 8 }
  })()
  const taskList = taskNames.map(t => {
    const num = t.num
    return `- task-${num}: ${t.name}`
  }).join('\n')

  const taskcardTemplate = `---
id: <task-id>
title: <task-name>
title_zh: <任务中文标题>
author: <git-user>
created_at: <now-datetime>
priority: P0
depends_on: []
blocks: []
requirement_ids: [FR-XX]
decision_ids: [D-XXX@vN]
repo: <repo-key>                          # 可选。仅跨仓 task 填：local.yaml repos: 注册的仓 key（缺省=main，主仓 task 省略此行）
allowed_paths:                            # ⚠️ 路径相对 repo 声明的仓根（跨仓=跨仓仓根，主仓=主仓根），禁止带仓库名前缀/绝对路径
  - frontend/src/lib/errors.ts
target_files:                             # 可选。本 task 计划要改动的文件清单（文件级意图，供对账；与 allowed_paths 语义不同——那是权限范围）。骨架已预置 [] 占位行，无明确意图保留 [] 不动
  - src/foo.js                            # ✅ 精确仓根相对路径（口径同 allowed_paths）；计划新建文件加 NEW: 前缀（NEW:src/bar.js）。❌ 禁 glob（src/**）/目录前缀（src/dir/）/绝对路径
provides:                              # 可选。仅当本 task 给其他 task 提供接口/DTO/响应时填
  - contract: <DTO或响应类型名>          # 如 UserDTO
    fields: [field_a, field_b]
expects_from:                          # 可选。仅当本 task 消费其他 task 的契约时填
  <provider-task-id>:                  # 如 task-05（占位符，不要照抄）
    - contract: <DTO或响应类型名>
      needs: [field_a]                 # 必须从该 provider 拿到的字段
goal: >
  一句话说明这个 task 要做什么、为什么。
implementation:
  - 具体步骤 1
  - 具体步骤 2
  - 具体步骤 3
acceptance:
  - 可验证的验收条件 1
  - 可验证的验收条件 2
  - 可验证的验收条件 3
verify:
  - cd frontend && pnpm exec tsc --noEmit
constraints:
  - 边界约束 1（如：不加测试）
  - 边界约束 2（如：不修改传入参数）
related_tests:                           # 可选。当本 task 改动会导致既有测试断言失效时填（共享源文件/UI文案/常量/签名变更等，判据=测试是否失败非文件是否共享）
  - path: frontend/src/lib/errors.test.ts # 因本次改动断言失效的既有测试文件
    reason: 旧断言依赖本次要重构掉的实现细节，需同步
---

{{include: taskcard-rules}}`

  const prompt = `为 plan.md 中的每个任务生成紧凑 TaskCard。

⚠️ 生成卡片前先确认 plan.md 已满足（否则下一步 postcheck 会硬拦，导致返工重编号/重分 Wave）：
- **共享文件须分 Wave**：若多个 task 的 allowed_path 含同一文件，plan.md 必须把它们分到不同「## Wave N」（同 Wave 共享文件会被 execute 强制并行，子代理互相覆盖；postcheck 拦同 Wave 共享）
  （注意：该约束只限制 Wave 内**多任务之间**的文件交集——同一张卡携带实现+测试+module-map 多文件合法，勿为规避此约束把测试/接线拆成独立卡，见步骤 2 拆分粒度纪律）
- **task id 从 1 连续**：task-01、task-02、task-03… 不能跳号或重号（postcheck 校验 id 连续性，gap 会拦）
这两条是跨 task 全局约束，子代理只写单卡看不到全局——你（主 agent）分派子代理前必须先在 plan.md 里确认 Wave 划分与编号正确。

卡片粒度对齐 plan.md/tasks.md 的任务数——plan 未拆出的收尾动作不为仪式另立卡。

⚠️ **TaskCard 必备字段（缺一 postcheck 直接阻断）：** id、title（英文）、**title_zh（中文标题，必填）**、allowed_paths、goal、implementation、acceptance、verify、constraints。骨架已由 taskcard CLI 预生成（含 title_zh 占位），子代理只需 Edit 填值，不要删除任何必备字段。

可选字段 **target_files**（本 task 计划要改动的文件清单；骨架已预置 \`target_files: []\` 占位行，按任务计划 Edit 填值，无明确文件级意图保留 []）：✅ 精确仓根相对路径 \`src/foo.js\`、计划新建文件 \`NEW:src/bar.js\`；❌ \`src/**\`（glob）、\`src/dir/\`（目录前缀）、绝对路径。语义区分：target_files=计划要动的具体文件，allowed_paths=权限范围。

## 任务清单
${taskList}

## 时间和用户
当前时间：<now-datetime>
当前用户：<git-user>

## 执行方式（必须严格遵守）

**你必须使用 Agent tool 启动子代理来写卡片，不要自己写。**

0. **先由你（主 agent）一次性预生成全部骨架**（2026-08-25 实证：并行子代理各自跑 taskcard CLI 撞进度库 SQLite 锁，主代理单进程预生成 + 子代理只 Edit 才稳）：
   \`\`\`
   sillyspec taskcard ${changeName} --all
   \`\`\`
   幂等，已存在的卡跳过不覆盖；骨架带 LF 行尾 + 闭合 frontmatter + 硬校验 9 字段 + depends_on 反填。**只有主 agent 跑这一次，子代理一律不再运行 taskcard CLI。**
1. 确认 \`${changeDir}/tasks/\` 目录存在（上一步预生成会自动创建）
2. **默认主 agent 自己填卡（P0-2，2026-09-20 对撞实验驱动——6 个填卡子代理 6.7M token 做的是主 agent 可自完成的誊写，独立性价值为零）：**
   - task 总数 ≤${fillBatchMin} 或变更单仓单模块 → 主 agent 逐卡 Edit 填充（骨架已预生成，誊写近乎免费），**不派子代理**
   - 仅当 task 总数 >${fillBatchMin} **且**跨多模块/跨仓、或主会话上下文已明显吃紧时，才按 batch 分派子代理（此时并行省墙钟有真实收益）
3. **（分派形态时）按 batch 分派子代理（减少总子代理数量，而不是一个 task 一个子代理）：**
   - 把任务按「同一 Wave + 同一模块/相近能力 + 无跨 batch 强依赖」原则分组
   - **每个 batch 包含 2~4 个 task**；Wave 内任务数 ≤4 时整个 Wave 可作为一个 batch
   - 有提供/消费契约的 task 尽量放到同一 batch（子代理能同时看到 consumer 与 provider，避免契约字段漏配）
   - 跨 Wave 依赖的 task 不要放在同一 batch（子代理只需读 plan.md，但 batch 内 task 的 allowed_paths 不应互相阻塞）
   - batch 数量封顶 ≤3（13 任务≈3 batch 已足；再多是协调税）
4. 为每个 batch 启动一个独立子代理（Agent tool），可并行启动多个 batch
5. 每个子代理使用下方「批量 TaskCard 子代理 prompt」，一次生成该 batch 的全部 task-N.md
6. 等待所有 batch 子代理完成
7. 验证每个 task-N.md 文件已生成且非空
8. **全部卡片填充完成后，主 agent 跑一次零成本自检（plan 门禁同源规则前置暴露，免 Step 4 门禁批量报错返工）**：
   \`\`\`
   sillyspec taskcard ${changeName} --validate
   \`\`\`
   报错即门禁报错（frontmatter YAML/占位符/必要字段/target_files 形态，YAML 错误带中文分诊动作）；修复后重跑至通过再进下一步。

> 设计意图：plan.md 里 task 数可以较多（能力拆分完整），但 TaskCard 生成阶段的**默认形态是主 agent 直填**——卡是 design/plan 的誊写不是创作，主 agent 刚写完 plan 上下文最热；子代理只在规模/上下文压力真实存在时才有净收益（每个子代理都要重读 design+plan+源码，6 个子代理 6.7M token 的实证教训）。分派时合并 batch，避免子代理数量随 task 数线性爆炸。

### 批量 TaskCard 子代理 prompt
\`\`\`
你是一个专注的 TaskCard 生成器。你的任务是为指定 batch 生成全部 TaskCard。

## ⚠️ 格式形态（第一眼必读，坑 taskcard-body-section-rework）
TaskCard 的契约字段全部在 **frontmatter**（首对 --- 包裹的 YAML 键值对：id/title/title_zh/allowed_paths/goal/...）——**不是 body 章节**（## 标题下的段落）。goal 是 frontmatter 的 \`goal: >\` 多行标量、implementation/acceptance/verify/constraints 是 frontmatter 的列表项；写成 body 章节（\`## goal\` / \`## Goal\` 等）会三组校验全挂返工。骨架已由主 agent 预生成（正确形态），直接 Edit 填充即可。

## 输入
- 变更目录：${changeDir}
- 当前时间：<now-datetime>（frontmatter 的 created_at 使用此值）
- 当前用户：<git-user>（frontmatter 的 author 使用此值）
- 本 batch 任务列表：
  <由主 agent 注入：task-01: 名称 / task-02: 名称 / ...>

## 操作
1. 读取 ${changeDir}/design.md 和 ${changeDir}/plan.md 了解整体上下文
2. 读取本 batch 涉及的相关源文件
3. **骨架已由主 agent 预生成**（\`${changeDir}/tasks/task-NN.md\` 已存在，LF 行尾 + 闭合 frontmatter + 硬校验 9 字段齐全）。**禁止再运行 \`sillyspec taskcard\` CLI**——并行子代理各起 CLI 进程会撞进度库 SQLite 锁（2026-08-25 实证）；若发现本 batch 某卡骨架缺失，报告主 agent 补跑，不要自己跑
4. 用 Edit tool 逐卡填充骨架占位符（allowed_paths/target_files/goal/implementation/acceptance/verify/constraints 等）。**禁止用 Write 整文件重写**——手写整卡是 CRLF 行尾/漏闭合 --- /漏硬校验字段三类 postcheck 拒绝的根源，骨架 + Edit 从源头消灭
5. 骨架字段含义与可选字段（provides/expects_from/related_tests，按需插进 frontmatter）参考下述模板：

${taskcardTemplate}

## 约束
- 每个 task 20~40 行；禁止在 TaskCard 里写实现细节之外的冗长设计
- 同 batch 内 task 的 allowed_paths 不要互相冲突
- **跨仓 task 路径口径（涉及 local.yaml repos: 注册仓的变更必读）**：跨仓 task frontmatter 必须填 \`repo: <repo-key>\`（local.yaml repos: 注册键，缺省=main 省略不填）；allowed_paths 相对**该仓根**写（\`src/routes/x.js\`），从 design.md「\`## <repo-key> 仓变更\`」段内路径原样搬。❌ 禁止带仓库名前缀（\`<repo-key>/src/...\`）、❌ 禁止绝对路径/盘符（\`C:/repo/src/...\`）——review 对账按 \`git -C <仓根> diff\` 的仓根相对路径匹配 allowed_paths，带前缀/绝对路径永不命中 → task 改完却判「无归属」对账不上
- 若 task 之间有 provides/expects_from 契约，同 batch 生成时必须字段对齐
- 只生成本 batch 声明的任务，不要多写或少写
- 不要在 TaskCard 里泄露 plan.md 中未出现的实现假设

## 完成标志
- 本 batch 的每个 task-N.md 都已写入 ${changeDir}/tasks/
- 每个文件非空且 frontmatter 完整（保持骨架的 --- 闭合与 LF 行尾）
\`\`\`

## 验收（生成后自查，不另开步骤）
- 每个 task-N.md 文件存在且非空
- 所有 task 都被某个 batch 覆盖、无遗漏、无重复
- frontmatter 字段分两组对照（与 plan-postcheck / taskcard-rules.md 同源，三处清单以此为准）：
  - **硬校验 9 字段**（缺失 plan-postcheck 直接报错阻断）：id、title、title_zh、allowed_paths、goal、implementation、acceptance、verify、constraints
  - **占位符硬拦**（骨架占位值未替换视同缺字段，plan --done 报错阻断）：FR-XX、D-XXX、src/example/file.ts、一句话说明这个 task、具体步骤 1、可验证的验收条件 1、边界约束 1
  - **规范约定 5 字段**（应填但缺失只影响规范性，不阻断）：author、created_at、priority、depends_on、blocks
- 每个 task 总长度 20~40 行
- **一致性自查**：
  - allowed_paths 有无冲突
  - 跨仓 task：repo: 键是 local.yaml repos: 已注册键；allowed_paths 全部为仓根相对路径（无仓库名前缀、无绝对路径/盘符）；与 design.md 对应「仓变更」段路径同口径
  - depends_on 与 plan.md Wave 分组是否一致
  - provides/expects_from 契约自洽：每个 expects_from[provider].needs 字段都在该 provider task 的 provides.fields 里（plan-postcheck 会硬校验，这里提前自查）
  - related_tests 判据 = 是否有既有测试因本次改动而失败（非「源文件是否共享」；UI 文案/常量/签名变更等单文件场景也算）；若填，测试路径必须都在本 task 或某 task 的 allowed_paths 内（否则子代理无权改 → execute 测试债、主代理事后兜底）
  - 如发现矛盾，列出问题清单，不要自动修复`

  return {
    id: 'generate_blueprints',
    name: '生成 TaskCard（默认主代理直填，大规模才派 batch）',
    prompt,
    outputHint: 'TaskCard 生成结果',
    optional: false
  }
}

// ═══════════════════════════════════════════════════════════════
// 第 4 步（noAI）：Wave 重排 + 一致性校验 + 保存（合并原 ⑧⑨⑩，全代码化）
// 核心逻辑已迁移到 plan-postcheck.js，此处只保留步骤定义
// ═══════════════════════════════════════════════════════════════

/**
 * noAI postcheck 步骤：Wave 重排 + 一致性校验 + 可行性校验 + 保存确认
 * 核心逻辑见 plan-postcheck.js
 */
export function buildPostcheckStep(changeDir) {
  return {
    id: 'postcheck',
    name: 'Wave 重排与可行性校验',
    prompt: '', // noAI 步骤不需要 prompt
    outputHint: 'Wave 重排 + 校验结果',
    optional: false,
    noAI: true,
    _cliAction: 'planPostcheck'
  }
}

// ═══════════════════════════════════════════════════════════════
// 向后兼容：导出 fixedPrefix / fixedSuffix（供 run.js 切片用）
// ═══════════════════════════════════════════════════════════════

export const fixedPrefix = [stepClassify, stepGeneratePlan, stepReviewPlan]

export const fixedSuffix = [] // postcheck 是动态生成的（需要 changeDir）

// ═══════════════════════════════════════════════════════════════
// 工具函数（保持导出兼容）
// ═══════════════════════════════════════════════════════════════

/**
 * 解析任务清单内容获取任务数量（2026-08-20-task-truth-unify：源迁 tasks.md 注册表；
 * 传入内容为注册表内容，plan.md 回退场景由调用方决定传谁）
 */
function parseTaskCount(registryContent) {
  if (!registryContent || typeof registryContent !== 'string') return 0
  // [ xX] + i（坑 taskcount-uppercase-x）：parseTaskNames / gates.js extractTaskIdsFromRegistry
  // 均收大写 [X]，此处漏收 → 全大写勾选的注册表计数 0 → 误走「无任务」分支丢 coordinator 步
  const matches = registryContent.match(/^[-*]\s*\[[ xX]\]\s*task-\d+/gim)
  return matches ? matches.length : 0
}

/**
 * 解析任务名列表（源=tasks.md 注册表；taskcard.js 复用，口径须同源）
 * export 供 taskcard.js 复用（sillyspec taskcard 从 checkbox 行自动带出编号/标题）
 */
export function parseTaskNames(registryContent) {
  // 返回 [{name, num}]：保留原始编号，避免 buildCoordinatorStep 按 i+1 重编号与 execute 原始编号错位
  const tasks = []
  const lines = String(registryContent || '').split('\n')
  for (const line of lines) {
    const m = line.match(/^[-*]\s*\[[ x]\]\s*task-(\d+):\s*(.+)/i)
    if (m) tasks.push({ num: String(m[1]).padStart(2, '0'), name: m[2].trim() })
  }
  return tasks
}

/**
 * 读变更目录的任务注册表内容（tasks.md 唯一真相；缺失回退 plan.md——旧归档变更兼容读侧）
 */
export function readTaskRegistryContent(changeDir) {
  if (!changeDir) return null
  const tasksFile = path.join(changeDir, 'tasks.md')
  if (existsSync(tasksFile)) return readFileSync(tasksFile, 'utf8')
  const planFile = path.join(changeDir, 'plan.md')
  if (existsSync(planFile)) return readFileSync(planFile, 'utf8')
  return null
}

/**
 * 动态构建 plan 步骤列表
 * 新架构：3 个 LLM 步骤 + 1 个 noAI 步骤 = 4 阶段
 *
 * @param {string|null} changeDir - 变更目录路径
 * @param {string|null} planContent - plan.md 内容（可选，用于解析任务数）
 * @returns {Array} 步骤列表
 */
export function buildPlanSteps(changeDir = null, planContent = null) {
  let taskCount = 0

  // 尝试从任务注册表解析任务数（tasks.md 唯一真相；2026-08-20-task-truth-unify 起
  // plan.md Wave 段为纯 ID 引用行，checkbox 计数须读 tasks.md。planContent 入参兼容
  // 旧调用（视为注册表内容）；changeDir 兜底读 tasks.md → plan.md）
  if (changeDir) {
    const registryContent = readTaskRegistryContent(changeDir)
    if (registryContent != null) taskCount = parseTaskCount(registryContent)
  } else if (planContent) {
    taskCount = parseTaskCount(planContent)
  }
  // 兜底：注册表计数 0（写回前空窗/骨架未落）时回退入参 planContent 计数，防误走「无任务」分支
  if (taskCount === 0 && planContent) taskCount = parseTaskCount(planContent)

  // 没有任务数则用固定步骤（兼容旧流程，无蓝图步骤无 postcheck）
  if (taskCount === 0) {
    const postcheck = changeDir ? [buildPostcheckStep(changeDir)] : []
    return [...fixedPrefix, ...postcheck]
  }

  // 解析任务名（源与计数同口径，坑 plan-tasknames-empty-under-registry-contract）：新契约
  // （2026-08-20-task-truth-unify）下 plan.md Wave 段是纯 ID 引用行（无 checkbox 无任务名），
  // 此前只从 planContent/plan.md 解析 → taskNames 恒空 → coordinator 步骤任务清单空白，
  // 主 agent 只能自行读 tasks.md 兜底易漏派。tasks.md 优先（与 readTaskRegistryContent 同序）。
  let taskNames = []
  let namesSource = planContent || null
  if (changeDir) {
    const registryContent = readTaskRegistryContent(changeDir)
    if (registryContent != null) namesSource = registryContent
  }
  if (namesSource) {
    taskNames = parseTaskNames(namesSource)
  }

  // 生成协调器步骤（TaskCard 生成）+ postcheck
  const coordinatorStep = buildCoordinatorStep(changeDir, taskNames)
  const postcheckStep = buildPostcheckStep(changeDir)
  return [...fixedPrefix, coordinatorStep, postcheckStep]
}
