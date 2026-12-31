---
name: sillyspec:execute
description: 用于按 plan 执行代码实现。适合用户说"开始写代码、执行任务、跑 execute、开干"。按 plan.md 中的 Wave 和 Task 逐步实现，遵循 design.md 和模块文档。
---

## 何时使用

- 用户说"开始写代码、执行任务、跑 execute、开干"
- 按 plan.md 的 Wave 分组和 Task 逐步实现代码
- 遵循 design.md + 模块文档 + CONVENTIONS.md

> 📚 本技能的细节面按需现读（`references/`，2026-12-24 起 SKILL.md 只留全程骨架）：评审门契约 → `references/review-gates.md`；跨仓 task → `references/cross-repo-tasks.md`；worktree 子命令/交付分流/apply 并发 → `references/worktree-commands.md`。**到对应步骤再读，不要预先加载。**

## 多变更说明

项目有多个活跃变更（`.sillyspec/changes/` 下有多个目录）时，所有 `sillyspec run` 命令需加 `--change <变更名>` 指定操作目标；只有一个变更时可省略（CLI 自动检测）。

## 步骤生命周期（所有阶段通用）

> `sillyspec execute` 是 `sillyspec run execute` 的顶层别名，两者等价。

```bash
sillyspec run execute                          # 输出当前步骤 prompt（首次自动创建 worktree）
sillyspec run execute --done --output "摘要"   # 完成当前步骤（--input "用户原话" 记录输入）
sillyspec run execute --status                 # 查看阶段进度
sillyspec run execute --skip                   # 跳过可选步骤
sillyspec run execute --reset                  # 重置阶段（从头开始）
sillyspec run execute --reopen --from-step N   # 重新打开已完成阶段修订（N=序号或名称）
```

## 通用参数（所有阶段适用）

| 参数 | 说明 |
|---|---|
| `--change <名>` | 指定变更名（多活跃变更必填，单变更可省略自动检测） |
| `--spec-dir <path>` | 指定规范目录（默认 `<项目>/.sillyspec`） |
| `--non-interactive` | CI/脚本下禁用交互式 prompt |
| `--skip-approval` | 跳过阶段转换/审批检查（不能跳产物校验 gate——review.json/文档产物硬校验仍在） |

## execute 特有：Worktree 隔离

- CLI 启动 execute 阶段时**自动创建 git worktree**，AI 不需要手动创建
- worktree 路径在步骤 prompt 中输出（`worktreePath`），后续子代理的 cwd 必须设为该路径
- **禁止跳过 worktree 或在主仓库直接写代码**
- worktree 创建失败时 CLI 报错退出，排查后重试
- worktree 创建/进入不依赖工作区 git 状态（dirty/未提交文件均可）：直接按 CLI 输出的路径操作，无需自行检查 git 状态；`sillyspec worktree apply` 步以命令实际输出为准（apply 会校验 dirty，按输出处理）
- create 时若检测到 base 落后/分叉 `origin/<默认分支>`，CLI 会醒目报告（⚠️「落后 N 个 commit」+ 对齐命令），**不阻断** execute。看到此报告时评估是否提示用户先对齐 main，但**不要自行 fetch/ff**——对齐是用户/主仓库的显式动作

### 依赖门控（depsStatus）

`--done` 时 CLI 校验 worktree 的依赖状态（`depsStatus`）。不达标会阻断完成并提示：

```bash
# 修复依赖供给
sillyspec worktree doctor --fix --change <变更名>
```

`linked / installed / n/a` 放行；`missing / stale / failed / unknown` 阻断。Wave 内所有 task 声明 `no_deps_verify: true` 时可 opt-out。

### 符号影响面报告（「加载上下文」步硬门）

execute 前缀步「加载上下文」的 `--done` 会硬校验符号影响面报告：

- 路径：`{SPEC_ROOT}/changes/<变更名>/symbol-impact.md`（步骤 prompt 中会输出具体路径）。
- 要求：plan.md 中**每个 task-XX 都要有一行结论**——涉及签名级变更（构造函数参数/接口/DTO/方法签名增删改）就列变更类型 + 受影响调用点 + 是否在任务范围内；无签名级变更也要显式写「无签名级变更」。
- 🔧 **骨架生成**：`sillyspec symbol-impact --change <变更名>` 从 tasks.md 生成逐 task `<!--TODO-->` 骨架（撞 gate 时 CLI 也会自动落一份），逐行替换为结论即可；**未替换的 TODO 占位会被 gate 拒绝**（骨架不能直接过门）。
- 文件缺失或未覆盖全部 task → `--done` 被阻断（进度不推进），补全后重跑即可。

### 评审门（Task Review 已退役；Stage Review Gate 按需）

Task Review 层已于 2026-09-26 退役——execute `--done` **不再**要求或校验 per-task `review.json`，也不再自动补 `cannot_verify` 草稿；归档完成度改按确定性证据（tasks.md 勾选 × task tick 侧车 / 提交 task token / 显式 review.json），`cannot_verify` 自动草稿仅信息注记，不要求派子代理复核、不阻断。显式独立评审走按需通道（`flow start --review` 或 `ceremony.force_tier`，产出 stage 级 acceptance `review.json`），契约见 `references/review-gates.md`——**到 `--done` 撞 Stage Review Gate 时现读**。兼容读侧命令仍在（非门禁）：

```bash
sillyspec review write --change <变更名> --task task-NN --spec pass --quality pass --notes "评审备注"   # 兼容写侧
sillyspec register-stage-review --change <变更名> --stage execute                                     # stage 级（按需评审/卡住时）
sillyspec backfill-reviews --change <变更名> --adopt                                                   # 手写后一键代填 mechanics
```

## 派发模式（SillyHub MCP，可选）

`execute` Wave 内的子代理默认用本机 Agent tool 执行。若消费方配置了 SillyHub MCP（`local.yaml` 的 `mcp` 段写 `mcp.url` / `mcp.token`——可由 `sillyspec platform connect` 同源写入或手填；或环境变量 `SILLYHUB_MCP_URL` / `SILLYHUB_MCP_TOKEN` 作回退），Wave 步骤 prompt 运行时可能注入一段 SillyHub 派发指令——**出现就照其中的指令执行**（创建 mission / dispatch_worker / 轮询结果 / 本机兜底），**没出现就用本机 Agent tool**。未配置 MCP 时完全不注入，行为与无此机制一致。

可选：`sillyspec dispatch probe` 查看 SillyHub 是否可用。

> 📍 `local.yaml` 恒在 `.sillyspec/local.yaml`——项目根目录**没有**这个文件，别去那里找或新建（hook 会拦）。worktree 内该文件不随 checkout 出现，读配置直接跑 `sillyspec config cat`（自动定位到主仓真实配置）；可用键清单见 `sillyspec config schema`。

## 跨仓 task（一个 change 改多个仓库）

task 卡 frontmatter 写 `repo: <key>` 即跨仓 task（缺省 'main'=主仓）；跨仓仓用 `sillyspec local register-repo <key> <仓根>` 注册（execute 启动 fail-closed 校验）。跨仓 task 子代理直接在跨仓仓主干改+commit，不经主仓 worktree；`base/head` 由 CLI 写 task 卡锚点。**单仓 change 不需要任何跨仓配置**。配置格式 / workdir 切换 / review.json / apply no-op 细节见 `references/cross-repo-tasks.md`——**到 plan 产跨仓卡或派发跨仓 task 时现读**。

## worktree 子命令（execute 相关）

```bash
sillyspec worktree apply <变更名>              # 校验并应用 worktree 变更到主工作区（MASTER 受管子包会被守卫拒绝并指路 --target-branch）
sillyspec worktree assess <变更名> [--json]    # 风险审计：按 Delivery 行分流（ordinary 自动 apply / integration_branch 只预检 / defect 禁动）
sillyspec worktree list                        # 列出所有活跃 worktree
sillyspec worktree cleanup <变更名>            # 清理 worktree（受管子包未集成前拒绝；显式人工决策用 --force 并留痕）
```

完整子命令清单、**交付目标分流**（`Delivery:` 行按 master-ownership.json 判定，不要按变更名猜）、apply 并发要点（主仓互斥锁 / `--skip-overlap` / `--merge` 冲突现场 / 派生产物基线漂移 / Windows junction 残留清理）见 `references/worktree-commands.md`——**到 apply / assess / cleanup 步或撞锁撞重叠时现读**。

## 阶段流转

```
plan → execute → archive
```

execute 完成后（所有 Wave/task 完成），运行 `sillyspec run archive --change <变更名>` 收口归档（verify 阶段已退役）。

### 批量完成（一次 --done 收尾）

当 `tasks.md`（任务注册表唯一真相）所有 task checkbox 已勾（agent 手动勾或 CLI `autoCheckPlanFromReviews` 基于显式 review 自动勾，双路都写 tasks.md、文件锁 `.tasks.md.lock` 串行化）且代码客观核验通过（`checkExecuteCodeEvidence` 非"零变更"）时，任一 execute `--done` 会**一次性补完所有剩余 step** 直达阶段完成，不必逐次 +1 推进。日志会打印 `🚀 execute 批量完成` 提示。条件不满足（tasks.md 未全勾 / 代码零变更）时仍按单步推进，补齐后重跑 `--done`。

## 铁律

- **必须用 exec 工具（shell）执行 CLI，不要自己编造流程**
- 你是执行者不是设计师——按 plan 搬砖，发现 plan 不合理就停下来反馈，不自己改方案
- 子代理 cwd 必须用 CLI 输出的 worktreePath
- 完成后立即 `--done`，不跳过

## 用户指令
$ARGUMENTS
<!-- sillyspec-skill: v4.0.2 sha256=a6d019a8e432bb6070dc870a1196cf6be72b36b85b2530a37473a1b878ae5833 files=4 -->
