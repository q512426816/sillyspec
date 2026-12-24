# worktree 子命令（execute 相关）

> 本文件由 SKILL.md 拆出（2026-12-24-baseline-red-debt，D-001@v1）。**到步现读**：execute 完成进入 `worktree apply` / `assess` / `cleanup` 步、撞主仓互斥锁或重叠文件拦截时读本文。

```bash
sillyspec worktree apply <变更名>              # 校验并应用 worktree 变更到主工作区（MASTER 受管子包会被守卫拒绝并指路 --target-branch）
sillyspec worktree apply <变更名> --check-only # 只检查不应用
sillyspec worktree apply <变更名> --skip-overlap # 主仓有并行在途变更时：跳过重叠文件，只应用非重叠子集
sillyspec worktree apply <变更名> --target-branch <分支> --repo <仓> --expect-tip <tip> --expect-round <轮次> --check-only --json  # MASTER 受管子包：集成分支只读预检
sillyspec worktree apply <变更名> --target-branch <分支> --repo <仓> --expect-tip <tip> --expect-round <轮次> --json               # MASTER 受管子包：正式交付到集成分支（写 integrated[]）
sillyspec worktree assess <变更名> [--json]    # 风险审计：按交付目标分流——普通变更 SAFE/WARNING 自动 apply；MASTER 受管子包只做集成分支预检不写入；--json 只读结构化
sillyspec worktree list                        # 列出所有活跃 worktree
sillyspec worktree meta <变更名>               # 读取 worktree meta.json
sillyspec worktree cleanup <变更名>            # 清理 worktree（受管子包未集成前拒绝；显式人工决策用 --force 并留痕）
sillyspec worktree doctor [--fix]              # 健康检查 + 修复
```

## 交付目标分流（`Delivery:` 行，2026-12-18-master-worktree-delivery-routing）

assess 输出 `Delivery: ordinary | integration_branch | bootstrap_direct | defect`，CLI 按 master-ownership.json 与父包账本判定，**不要按变更名猜**。
- **ordinary / bootstrap_direct**：原契约——SAFE/WARNING 自动 apply + cleanup。
- **integration_branch（MASTER 受管子包）**：交付目标是集成分支 `sillyspec/master/<父包>`，**不走普通 apply**（守卫 fail-closed 拒绝）。assess 只预检不写入，按输出的命令执行：先带 `--check-only --json` 预检，通过后去掉 `--check-only` 正式交付；参数 `--expect-tip/--expect-round` 取自 assess 输出（真实账本），不要手拼。**轮次未签发/已失效（roundState=pending/invalidated/cancelled）时不可 apply**——先 `sillyspec run execute --done`，由父包签发 deliveryRoundId 后再预检/交付。**未集成前不要 cleanup**。
- **defect**：归属/目标账本异常——禁止 apply 与 cleanup，人工核实 `master-ownership.json` 与父包 `master.json / master-repos.json / master-branch.json`。
- 规模：`Scale:` 行按测试/生成物/其他/未分类计数（来源 `local.yaml worktree.scale.*` glob、`.gitattributes` 属性 `sillyspec-test/sillyspec-generated`、`meta.supplyFiles`）；普通变更 >5000 行仍 BLOCKED，受管子包规模只作 WARNING。

## apply 并发要点（多 agent 仓库）

- **主仓互斥锁**：apply / worktree cleanup / 归档收尾共用主仓级互斥锁（`.sillyspec/.runtime/main-repo.lock`，10 分钟 stale）——两会话并发对主仓的写操作会报「主仓互斥锁被占用（持有者: pid=…, change=…, 操作=…）」并退出，等对方完成重试即可；确认持有进程已崩溃时按报错里的路径删锁。等待时长可用 env `SILLYSPEC_MAIN_REPO_LOCK_TIMEOUT_MS` 调短。
- **`--skip-overlap`**：主仓有与本次变更**同文件**的未提交改动（并行会话在途变更）时，默认整批拦截；带 `--skip-overlap` 则只应用非重叠子集，重叠文件安全留在 worktree（不覆盖主仓在途改动），输出后续指引——主仓提交/stash 后重新 apply 只补剩余文件，或确认放弃后 `cleanup --force`。优先用这条路，别再走 rescue 手动 cp。
- **`--merge` 冲突保留现场**：--merge 遇真冲突不再直接 abort——主仓保留 merge-in-progress（冲突标记 + MERGE_HEAD），按提示编辑冲突文件 → `git add` → `git commit` 完成合并即可（无需重跑 apply）；`git merge --abort` 可放弃。若主仓有未提交改动会被合并覆盖，git 会拒绝启动合并（无现场），按提示先 commit/stash 或改用 `--skip-overlap`。
- **派生产物基线漂移提示**：apply 输出若警告「N 个变更文件在 worktree 基线后主仓已有新提交」——多 agent 并发仓中并行变更可能已把新内容合入主仓，你 worktree 里生成的产物（api-types/generated 等）是旧基线版本，apply 会覆盖已合入内容；**apply 后必须在新基线重跑一次生成命令**（如 gen:types）再验证。
- **worktree 目录残留清理**：apply/cleanup 输出若提示「部分清理残留」——Windows 下**勿直接 rm -rf**（会穿透 node_modules junction 删主仓依赖）：先 `cmd /c rmdir "<worktree>\node_modules"` 解链（含子模块 junction）再删目录，或跑 `sillyspec worktree doctor --fix`。
