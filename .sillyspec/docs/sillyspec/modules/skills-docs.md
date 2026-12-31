---
schema_version: 1
doc_type: module-card
module_id: skills-docs
author: zcode-pitfall-clearance-1015
created_at: 2026-10-15T08:40:00+08:00
updated_at: 2026-12-25T00:20:00+08:00
---

# skills-docs

## 职责

随包分发的 Agent skill 文档面——`.claude/skills/` 下各阶段 SKILL.md（sillyspec-brainstorm /
sillyspec-plan / sillyspec-execute 等）：阶段操作指引、Stage Review 产物契约（目录命名/字段/
docHash）、review.json 写入路径口径。

## 定位

Agent 侧的第一手操作文档（安装 sillyspec 后落入消费仓 .claude/skills/）。口径必须与 CLI 实际
校验逻辑同源：stage-review 目录命名（2026-10-15-pitfall-batch-clearance 统一为「目录名 =
`<stage>-` + marker 值原样」，读侧 resolveStageReviewDir 容错错位目录）、命令示例、字段清单。

## 边界

- 只读文档面，无运行时逻辑；行为真相源在 src/stage-review.js 等实现
- 改口径必须与实现同步（否则重演 stage-review-dir-naming-mismatch 三方不一致坑）

## 契约摘要

- **黑盒使用原则落点**（2026-12-24-agent-blackbox-contract）：`templates/agents-instruction.md` 新增「## 黑盒使用（原则）」节（`AGENTS.md` 经 `sillyspec init --refresh-instructions` 刷新）；`src/run/prompt.js` 铁律段同句；`.claude/skills/sillyspec-flow|continue|resume/SKILL.md` 同句；`assets/command-cards/status.md` 扩 next 行 / 阻断七段与 `sillyspec_result` 说明；`docs/prompt/README.md` 通用铁律表补行

## 最小充分流程选道（2026-12-29-minimum-sufficient-routing）

- `.claude/skills/sillyspec-flow/SKILL.md` 阶梯化描述与触发判据（micro 前置、`--upgrade-thick` 修正）、`sillyspec-quick` 补退役标注；`docs/sillyspec/agent-profile-intelligent-routing.md` 平台档案阶梯版；四份指引「四节/五节」措辞按 main FR-07 改 v3 口径。
