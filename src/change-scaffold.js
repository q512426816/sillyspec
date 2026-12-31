/**
 * change-scaffold.js — 变更骨架生成纯函数叶子（2026-12-14-master-lifecycle task-02，D-007@v2）。
 *
 * 无顶层副作用、不 import progress/run 层；供 src/index.js（fourpiece-init）与 src/master-apply.js 共用，
 * 避免 master-apply.js 反向导入 CLI 入口 src/index.js 形成循环依赖。
 */
import { createHash } from 'node:crypto'

/** 与 src/index.js fourpiece-init 现行输出逐字一致的三件套（proposal/requirements/decisions）。 */
export function fourpieceSkeletons({ change, stamp, author = 'qinyi' }) {
  const created = stamp || ''
  return {
    'proposal.md': `---
author: ${author}
created_at: ${created}
generated_by: sillyspec-fourpiece-init
---
# 提案书（Proposal）

## 动机
<!--TODO: 为什么做、解决什么核心问题-->

## 关键问题
<!--TODO: 为什么现有方案不够（2-3 个痛点）-->

## 变更范围
<!--TODO: 本次做什么-->

## 不在范围内（显式清单）
- <!--TODO: 不做 X-->

## 成功标准（可验证）
- <!--TODO: 可验证条目-->
`,
    'requirements.md': `---
author: ${author}
created_at: ${created}
generated_by: sillyspec-fourpiece-init
---
# 需求规格（Requirements）

## 角色
| 角色 | 说明 |
|---|---|
| <!--TODO--> | <!--TODO--> |

## 功能需求

### FR-01: <!--TODO-->
Given <!--TODO-->
When <!--TODO-->
Then <!--TODO-->

## 非功能需求
- 兼容性：<!--TODO-->

## 决策覆盖矩阵（如存在 decisions.md）
| 决策 ID | 覆盖的 FR | 说明 |
|---|---|---|
`,
    'decisions.md': `---
author: ${author}
created_at: ${created}
generated_by: sillyspec-fourpiece-init
change: ${change}
---

# 决策记录（Decisions）

<!-- 增量落盘：每解决一个有实现影响的问题当场追加一条（格式见 brainstorm Step 3 模板）；幂等按 D-xxx@vN 判重 -->
<!-- 引用规范：evidence 等处的源码位置写仓根相对全路径+行号（形如 src/foo.js:<行号>——行号写实际数字）——裸文件名在 docs-check 层1 靠 basename 全仓扫描找候选，找不到候选或关键词窗口不匹配即失效，到 pre-push 才拦（2026-09-19 实证 64 处返工） -->
`,
  }
}

const CHILD_SKELETON_MARKER = '<!--SKELETON:TODO: 待子包 brainstorm/plan 完善，完成前不得跳过设计与批准门 -->'

function oneLine(s) { return String(s ?? '').replace(/\r?\n/g, ' ').trim() }

/** 子包四件套骨架 + 父回链（内容确定性生成：同参数同字节，便于 intent 摘要复核）。 */
export function childSkeleton({ parentId, child, revision, createdAt, author = 'sillyspec-master-apply' }) {
  const dir = oneLine(child?.dir)
  const id = oneLine(child?.id)
  const responsibility = oneLine(child?.responsibility) || '待子包 brainstorm 明确职责'
  const refs = Array.isArray(child?.acceptanceRefs) && child.acceptanceRefs.length > 0 ? child.acceptanceRefs.map(String).join('、') : '待子包 brainstorm 登记'
  const parentLink = `> 父包：../${parentId}/MASTER.md（r${revision} 批准清单自动建包；本骨架待子包独立完善，父包关系权威在 master.json）`
  return {
    'proposal.md': `---
author: ${author}
created_at: ${createdAt}
generated_by: sillyspec-master-apply
parent_change: ${parentId}
master_child_id: ${id}
---

# 提案书（Proposal）— ${dir}

${parentLink}
${CHILD_SKELETON_MARKER}

## 动机
${responsibility}

## 关键问题
待子包 brainstorm 补充（父包批准清单职责：${responsibility}）。

## 变更范围
覆盖父包批准项：${refs}。

## 不在范围内（显式清单）
- 待子包 brainstorm 与父包批准清单对齐后明确。

## 成功标准（可验证）
- 待子包 brainstorm 按父包验收引用（${refs}）完善为可验证标准。
`,
    'requirements.md': `---
author: ${author}
created_at: ${createdAt}
generated_by: sillyspec-master-apply
parent_change: ${parentId}
master_child_id: ${id}
---

# 需求规格（Requirements）— ${dir}

${parentLink}
${CHILD_SKELETON_MARKER}

## 角色
| 角色 | 说明 |
|---|---|
| 待子包 brainstorm 明确 | 待补充 |

## 功能需求

### FR-01: 待子包 brainstorm 完善（父包验收引用：${refs}）
Given 待子包 brainstorm 明确前提
When 待子包 brainstorm 明确触发
Then 待子包 brainstorm 按父包验收引用细化可判定结果

## 非功能需求
- 兼容性：待子包 brainstorm 明确

## 决策覆盖矩阵（如存在 decisions.md）
| 决策 ID | 覆盖的 FR | 说明 |
|---|---|---|
`,
    'design.md': `---
author: ${author}
created_at: ${createdAt}
generated_by: sillyspec-master-apply
parent_change: ${parentId}
master_child_id: ${id}
scale: ""
---

# 设计文档（Design）— ${dir}

${parentLink}
> 待设计 - 本包 design 在该包进入 brainstorm 时完善，不得直接用于批准或执行。
${CHILD_SKELETON_MARKER}

## 背景
${responsibility}

## 设计目标
待子包 brainstorm 完善。

## 非目标
待子包 brainstorm 完善。

## 拆分判断
待子包 brainstorm 完善（默认为单变更；不因父包是 MASTER 强制拆分或额外仪式）。

## 总体方案
待子包 brainstorm 完善。

## 文件变更清单
| 操作 | 文件路径 | 说明 |
|---|---|---|

## 接口定义
待子包 brainstorm 完善。

## 生命周期契约表
待子包 brainstorm 完善（不适用时写明豁免）。

## 数据模型
待子包 brainstorm 完善（不适用时写明无 schema 变更）。

## 测试 seam 约定
待子包 brainstorm 完善。

## 兼容策略（brownfield 必填）
待子包 brainstorm 完善。

## 风险登记
| 编号 | 风险 | 等级 | 应对策略 |
|---|---|---|---|

## 决策追踪
| 决策 | 覆盖点 | 状态 |
|---|---|---|

## 自审
- [ ] 待子包 brainstorm 完成设计准入自审。
`,
    'tasks.md': `---
author: ${author}
created_at: ${createdAt}
generated_by: sillyspec-master-apply
parent_change: ${parentId}
master_child_id: ${id}
---

# 任务清单（Tasks）— ${dir}

${parentLink}
${CHILD_SKELETON_MARKER}

- [ ] task-01: 待 plan 阶段展开（子包职责：${responsibility}）
`,
  }
}

/** 子包骨架包摘要：按文件名排序后对内容做 SHA-256（同参数确定性可复算）。 */
export function scaffoldBundleDigest(files) {
  const keys = Object.keys(files || {}).sort()
  const h = createHash('sha256')
  for (const k of keys) h.update(`${k}\0${files[k]}\0`, 'utf8')
  return h.digest('hex')
}

/** 父包 MASTER.md 只读人工总纲（仅新建时写入；已存在 v1 不覆写）。 */
export function parentMasterOutline({ parentId, manifest, createdAt, author = 'sillyspec-master-apply' }) {
  const children = Array.isArray(manifest?.children) ? manifest.children : []
  const rows = children.map((ch) => `| ${oneLine(ch.id)} | ${oneLine(ch.dir)} | ${ch.required === false ? '否' : '是'} | ${oneLine(ch.responsibility) || '待子包 brainstorm 完善'} | ${Array.isArray(ch.acceptanceRefs) ? ch.acceptanceRefs.map(String).join('、') : ''} | 待启动 |`)
  return `---
author: ${author}
created_at: ${createdAt}
generated_by: sillyspec-master-apply
master_schema: v1
parent_change: ${parentId}
routing:
  decided_by: auto
  selected: master
  basis: ""
  authorization: auto-default
  recorded_at: ${createdAt}
---

# MASTER — ${parentId}

> 本总纲由 CLI 在已批准拆分清单自动建包时生成，仅作人类可读索引；权威关系与版本以同目录 master.json 与 approvals/r<N>.json 为准。
> routing 块（frontmatter，D-007@v1）：自动选 MASTER 的选道理由写在 basis 字段（与 decisions.md 同形；平台 parser 读此块作 full/master 选道显示来源）。
> 子包按自身节奏独立 brainstorm / plan / execute 或轻量收口，父包不自动进入 execute，不替代用户批准。

## 子包清单（r${manifest?.revision ?? '?'}）
| 子包 ID | 目录 | 必需 | 职责 | 验收引用 | 状态 |
|---|---|---|---|---|---|
${rows.join('\n')}
`
}
