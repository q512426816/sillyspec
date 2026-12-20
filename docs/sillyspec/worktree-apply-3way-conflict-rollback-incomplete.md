---
author: qinyi
created_at: 2026-12-20T13:05:00+08:00
---

# worktree apply --3way 冲突「已回滚工作区」不完整——已合并的 9 个文件留在主仓工作树，全局 CLI 被打断

> 本档记录 `sillyspec worktree apply` 三方合并冲突时回滚口径与实际落盘不一致的活跃坑。
> 首条：worktree-apply-3way-conflict-rollback-incomplete（2026-12-20 实证）。

## 坑 worktree-apply-3way-conflict-rollback-incomplete（实证 2026-12-20，变更 2026-12-18-shared-repo-change-ownership）

### 现象

`sillyspec worktree apply <变更>` 在主仓执行：9 个文件逐个「EXCLUDE-MISMATCH 三方合并成功（clean）」写入主仓工作树后，第 10 个文件 `src/flow.js` 报「apply --3way 冲突…无法自动合并」，随后输出：

```text
已回滚工作区到 apply 前状态（无半成品冲突标记）。
```

但 `git status` 显示主仓工作树仍有 **9 个文件处于已修改态**（src/flow-parity.js、src/index.js、src/run/complete-handlers.js、src/task-tick.js、两份测试、_module-map.yaml、core-engine.md、file-lifecycle.md）——全是「合并成功」那 9 个；只有冲突文件被回滚。

### 机制

- apply 的逐文件三方合并是「边合边写主仓工作树」，冲突发生后只回滚冲突文件（或以 `git apply --3way` 的失败语义只还原该 hunk），前序已写入的合并结果未纳入回滚面；回滚提示文案按「整批已回滚」口径打印，与实际不符。
- 本机全局 `sillyspec` CLI 经 Junction 指向源码仓 `src/`：主仓工作树一旦处于半合并态即对**所有正在运行的 sillyspec 会话立即生效**。本例半合并态里 `src/flow-parity.js` 已 `import './write-claims.js'`（新模块尚未落 main）→ 任何导入 flow-parity 的 CLI 路径（flow done / task tick / 预检…）直接 `ERR_MODULE_NOT_FOUND` 崩溃，持续到手工还原（本次实测 12:35 → 13:00 约 25 分钟）。
- 期间在主仓跑测试基线会得到假象：导入 flow-parity 的测试文件在顶层崩溃，`node --test` 记成「tests 1 / fail 1」，与真实用例数不可比。

### 影响

- 回滚承诺失真：agent 按提示相信工作区干净，继续提交/推送会把半合并文件卷进无关提交（显式 pathspec 能挡住一部分，`git add -A` 必卷）。
- 全局 CLI 被打断：并行会话的 sillyspec 命令集体报错，且错误栈指向 `write-claims.js` 缺失，不易联想到 apply。

### 修复方向（待工具侧立项）

1. 冲突回滚改为**整批回滚**：对本次已写入的全部文件按 `.runtime/merge-backups/` 里的覆写前原文（或 `git checkout HEAD -- <files>`，前提是覆写前与 HEAD 一致）逐一还原，再打印「已回滚」。
2. 或改为「先在临时工作树/内存里完成全部三方合并，全部 clean 才落盘」的两阶段提交语义，天然无半成品。
3. 回滚后自检：`git status --porcelain` 对本次触碰文件集必须为空，否则打 🚫 并列出残留路径。

### 绕过（当前版本）

- apply 报冲突后，立刻 `git status` 核对主仓；把本次 apply 日志里「合并成功」的文件与 `.runtime/merge-backups/` 最新一组备份逐一比对（备份 blob == HEAD blob 才可 `git checkout HEAD -- <files>` 还原），还原后用 `node -e "import('./src/flow-parity.js')"` 之类冒烟确认 CLI 可导入。
- 冲突先在 worktree 侧解：`git -C <worktree> merge main` → 解冲突 → 回归 → 合并提交 → 再 `worktree apply`（分支含 main 后 apply 零冲突）。

### 实证命令（2026-12-20）

```text
$ git status --porcelain=v1 | grep -vE '^\?\? '        # 9 个 M 文件残留
$ for f in .runtime/merge-backups/<ts>-*; do git hash-object "$f" vs git rev-parse HEAD:<path>; done   # 9/9 SAME-AS-HEAD
$ git checkout HEAD -- <9 files>                        # 还原后 flow-parity import OK
```
