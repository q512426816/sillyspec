---
author: qinyi
created_at: 2026-08-23T22:40:00+08:00
---

# 决策知识 — hooks

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。

## D-hooks-001@v1 hook 零未声明依赖（测试直接 ESM 导入）
来源：seed-2026-08-23（历史坑手工回填）
状态：implemented
原编号：D-904@v1
锚点：src/hooks/worktree-guard.js
最近确认：71a7fe6
理由：src/hooks/ 下 hook 会被测试直接以 ESM 导入——不得引入 package.json 未声明的外部包，简单本地配置解析优先用项目内已有实现或标准库，否则 `npm test` 在导入阶段即失败（ql-20260604-001-7a4c）。

## D-core-engine-013@v1 refresh 编辑拍 × scan 覆盖保护=guard 握手（mode+refreshDocs 白名单前置分支，顺带修 7/40 位错配）
状态：implemented
变更：2026-09-14-scan-incremental-refresh
原编号：D-007@v1
锚点：未记录
最近确认：318e80c
理由：握手机制三件：①refresh ①拍**原子写** scan-guard.json 为刷新会话态：{ name_zh: '增量刷新守卫', mode: 'scan-refresh', refreshDocs: ['docs/<p>/scan/<doc>.md', ...]（相对 specRoot 的 POSIX 路径）, sourceCommit: <7 位短 HEAD——与盖章同格式>, startedAt: now, forceRescan: false }；②worktree-guard.js shouldBlockScanDocOverwrite 在 guard 读取后加**前置分支**：guard.mode==='scan-refresh' 且目标文档相对路径 ∈ refreshDocs → 放行；不在白名单的 scan 文档继续走原保护（非本次刷新面不放松）；③顺带修存量 bug：check-1 比对前双方归一为 7 位短哈希（String(x).slice(0,7)），恢复「同基线放行/异基线拦截」的设计本意（现 7 vs 40 恒拦）。不做 draft 暂存区方案（agent 写 .runtime 草稿 + CLI apply——复杂度不成比例且 postcheck 时序别扭）；不滥用 forceRescan=true（会全局解除保护到下次 scan，攻击面过大）。--done 后 guard 不清理（沿用现状「下次 run scan 重写」语义，与 scan 会话同款生命周期）。

## D-hooks-002@v1 2026-11-28-file-write-optimistic-lock——问题：repo-native 模式下 daemon 与 CLI 共用同一物理 spec 树，多个 agent 会话各自按上下文里的旧快照整文件 Write，互不
状态：implemented
变更：2026-11-28-file-write-optimistic-lock
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-file-write-optimistic-lock/design.md
文件：docs/file-write-optimistic-lock.md, src/file-guard.js, src/hooks/claude-post-tool-use.cjs, src/hooks/claude-pre-tool-use.cjs, test/file-guard.test.mjs, test/hub08-spec-sync-conflict.test.mjs
最近确认：2c560803290281d6ba139bb1750f3df7aa594059
理由：问题：repo-native 模式下 daemon 与 CLI 共用同一物理 spec 树，多个 agent 会话各自按上下文里的旧快照整文件 Write，互不感知（Claude 内置的 stale-read 校验只覆盖 Edit，不覆盖 Write 全文件覆盖，且 Codex 等引擎无此校验）。下行通道仲裁（2026-11-28-spec-downstream-write-arbitration）只防「同步通道覆盖」，防不了「另一个 agent 直接写」。 方案：**乐观锁放在 hook 层**，用「读取时记录 hash → 写入前比对」的标准乐观并发控制。三块改动： 1. 新增 `src/file-guard.js`（ESM 纯逻辑 + 状态读写）：`recordRead()` 在 PostToolUse(Read) 后把「路径 → sha256」写进 `specRoot/.runtime/state/file-read-baseline-<session_id>.json`；`checkBeforeWrite()` 在写前比对当前盘面 hash 与基线，不一致返回 block + 原因。只监控 `specRoot` 前缀（默认 `.sillyspec/`），避免全仓 hook 开销。 2. 新增 `src/hooks/claude-post-tool-use.cjs`（PostToolUse 入口，matcher `Read`）：调 recordRead，全程 fail-open。 3. 改 `src/hooks/claude-pre-tool-use.cjs`：在既有 worktree-guard 判定**之后**追加 file-guard 判定（worktree 拦截优先，行为零回归），file-guard 异常一律放行并留痕。 为什么不放在同步层：同步层只能事后发现「服务器/本地不一致」；写入层的窗口是「agent 读到写」这几分钟，只有写前拦截才能阻止覆盖本身。为什么用会话级基线文件而不是内存：hook 每次是独立进程，跨调用只能靠文件；`session_id` 由 Claude Code 注入，天然隔离并行会话。

## D-hooks-003@v1 2026-11-28-file-guard-kill-switch——问题：`2026-11-28-file-write-optimistic-lock` 落地时 file-guard 没有逃生阀——`worktree-guard
状态：implemented
变更：2026-11-28-file-guard-kill-switch
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-file-guard-kill-switch/design.md
文件：src/file-guard.js, src/hooks/claude-post-tool-use.cjs, src/hooks/claude-pre-tool-use.cjs, test/file-guard.test.mjs
最近确认：4e819e00c9cb18083bc9026c003583357f3da753
理由：问题：`2026-11-28-file-write-optimistic-lock` 落地时 file-guard 没有逃生阀——`worktree-guard.js:1047` 有 `SILLYSPEC_DISABLE_HOOKS === '1'` 短路，file-guard 没对齐。把乐观锁装到用户级（覆盖所有工作区）前必须先有统一关闭方式，否则误拦时只能手改 settings.json。 改法（三处，共约 10 行）：`src/file-guard.js` 的 `recordRead` / `checkBeforeWrite` 开头加环境变量短路；两个 hook 入口在解析 stdin 之前判断并 exit 0（入口级短路，省掉模块加载与状态读写开销）。口径与 worktree-guard 逐字一致（精确匹配字符串 `1`）。 **执行期补入（FR-04，实测暴露）**：把 hook 装到本仓后立刻发现——在 multi-agent-platform 会话里编辑 sillyspec 仓文件时，worktree-guard 按 **cwd 项目**（multi-agent-platform，无活跃流程）判定，把跨仓编辑误拦。多仓并行是平台常态，此缺陷会直接卡死跨仓工作。修法：pre hook 解析目标文件所属 specRoot，与 cwd 项目的 specRoot 不同则跳过 worktree-guard（其保护面是当前项目），file-guard 按目标文件所属 specRoot 校验；post hook 同理按目标文件解析。同仓行为逐字节不变。

## D-hooks-004@v1 2026-11-28-hook-non-sillyspec-passthrough——问题：pre hook 无条件加载 worktree-guard；非 SillySpec 项目（无 .sillyspec）里没有「活跃流程」概念，shouldB
状态：implemented
变更：2026-11-28-hook-non-sillyspec-passthrough
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-28-hook-non-sillyspec-passthrough/design.md
文件：src/hooks/claude-post-tool-use.cjs, src/hooks/claude-pre-tool-use.cjs, test/file-guard.test.mjs
最近确认：fa4d6cc9057586363aca547ef6d956d51b5c054d
理由：问题：pre hook 无条件加载 worktree-guard；非 SillySpec 项目（无 .sillyspec）里没有「活跃流程」概念，shouldBlock 一律按「无活跃流程」拦截源码写入。装到用户级后本机所有项目都会中招（2026-11-28 实测：临时目录无 .sillyspec 写 app.js 得 exit 2）。 改法：pre hook 在加载 worktree-guard 前解析 cwd 项目的 specRoot；为 null（非 SillySpec 项目）直接 exit 0。post hook 已有 specRoot null 放行分支，补测试锁定。

## D-hooks-005@v1 hook 对已批准 thin 变更放行主仓 git add/commit/mv/rm，且 thin 判定只在非 execute/quick 分支生效
状态：implemented
变更：2026-11-29-hook-thin-flow-passthrough
原编号：D-001@v1
锚点：src/hooks/worktree-guard.js,src/task-tick.js
最近确认：c230ca60d9c03d140f96ba81e46d5bbba7a93262
理由：放 git add/commit/mv/rm，拦 push/checkout/restore/reset/clean/branch 破坏性 flag/worktree remove/stash drop/rm；thin 判定只在 readCurrentStage 返回非 execute/quick 时生效。依据：task tick 回显（task-tick.js）与 CLAUDE.md 交付纪律都要求 agent 在主仓显式 pathspec 提交，拦 git commit 即与协议自相矛盾；只在原分支内判定则 execute/quick 路径零回归，代价是 execute 与已批准 thin 并存时 thin 在主仓写仍被拦（在 worktree 内不受影响）。
复潮条件：若未来 hook 需要区分 agent 正在为哪个变更写文件（变更级归属而非仓级阶段），或引入 sillyspec 主仓 pathspec 提交命令，可重议 Bash 放行面

## D-hooks-006@v1 2026-11-30-file-guard-write-rebaseline——`src/file-guard.js` 新增导出 `recordWrite({...})`：与 `recordRead` 共用实现（对当前盘面内容记基线），独立
状态：implemented
变更：2026-11-30-file-guard-write-rebaseline
原编号：D-000@v1
锚点：.sillyspec/changes/2026-11-30-file-guard-write-rebaseline/design.md
文件：docs/file-write-optimistic-lock.md, src/file-guard.js, src/hooks/claude-post-tool-use.cjs, test/file-guard-write-rebaseline.test.mjs
最近确认：084b7bb8f0d28e6220c602921e0b8b2a6a0376ff
理由：`src/file-guard.js` 新增导出 `recordWrite({...})`：与 `recordRead` 共用实现（对当前盘面内容记基线），独立命名承载「写后基线推进」语义并写入模块头注释。`src/hooks/claude-post-tool-use.cjs` 从只处理 Read 扩展为 `Read|Write|Edit|MultiEdit`：Read 记读取基线；写类工具在工具执行后对目标文件（含 MultiEdit 的 edits[]）重记基线——这样同会话下一次写前校验的 `cur` 与基线一致，不再误判 stale-read；而「读后被他人改写」的窗口仍由未重记的旧基线拦截，保护不降级。`docs/file-write-optimistic-lock.md` 的 settings 示例与说明同步。

## D-hooks-007@v1 2026-12-03-file-guard-write-only——乐观锁的设计初衷（file-guard.js 头注释）是防「Write 整文件覆盖旧快照」——Claude 内置 stale-read 校验只覆盖 Edit，不
状态：implemented
变更：2026-12-03-file-guard-write-only
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-03-file-guard-write-only/design.md
文件：src/file-guard.js, src/hooks/claude-pre-tool-use.cjs, test/file-guard-write-only.test.mjs
最近确认：b6e34f4ee39c41dbabcdabd05e3a7a7fa4e49832
理由：乐观锁的设计初衷（file-guard.js 头注释）是防「Write 整文件覆盖旧快照」——Claude 内置 stale-read 校验只覆盖 Edit，不覆盖 Write；Codex 等引擎连 Edit 校验也没有。但 hook 入口 `claude-pre-tool-use.cjs` 的写前校验面写成了 Write/Edit/MultiEdit 三者全查，与初衷不符：Edit/MultiEdit 的 `old_string` 必须在**当前盘面**唯一匹配才生效，文件变了工具自身就报错，天然自带「快照旧即失败」语义，不需要乐观锁再拦一道。 dogfood 实证的误拦形态：一条消息并行多个 Edit 同一文件时，Post(Edit₁) hook 进程落基线前 Pre(Edit₂) 已跑，按旧基线判 stale-read → exit 2，agent 被迫重读整文件再写；多节文档（design 五节）连续编辑被割裂成 7 次来回。 改法只动 hook 入口一处：写前校验面收窄到 `Write`；Edit/MultiEdit 写前直接放行（零 file-guard 调用），写后 PostToolUse 仍 `recordWrite` 推进基线（Edit 落盘后紧接同文件 Write 基线已是写后内容，不误拦）。库函数 `checkBeforeWrite` 本身是纯函数、不感知工具名，保持不变——「对谁校验」是调用方（hook）的口径。 放弃的方案：① 库函数层按 old_string 内容匹配放行——hook 要读全文做匹配，与工具自身校验重复且引入新失败面；② Pre 阶段对「基线时间戳很新」放行——时间窗判定不安全，真冲突也会被放过。 文件变更清单：`src/hooks/claude-pre-tool-use.cjs`（校验面收窄 + MultiEdit filePaths 回落）、`src/file-guard.js`（仅注释口径）、`test/file-guard-write-only.test.mjs`（新建）、`.sillyspec/docs/sillyspec/modules/hooks.md`（补写入层乐观锁小节——此前模块文档未记载 file-guard 与 post hook）。

## D-hooks-008@v1 2026-12-04-pitfall-fixes-hook-lock——倒推 B 模式收编两处已落盘坑修复，零新增设计： 1. **worktree-guard**（`src/hooks/worktree-guard.js`）：新增
状态：implemented
变更：2026-12-04-pitfall-fixes-hook-lock
原编号：D-000@v1
锚点：.sillyspec/changes/2026-12-04-pitfall-fixes-hook-lock/design.md
文件：src/hooks/worktree-guard.js, src/quicklog.js, test/quicklog-cli-managed.test.mjs, test/worktree-guard.test.mjs
最近确认：970380f08ff2be8df72d58d4356fd8ea98979b06
理由：倒推 B 模式收编两处已落盘坑修复，零新增设计： 1. **worktree-guard**（`src/hooks/worktree-guard.js`）：新增 `DOCS_DATA_EXTS` 常量，`matchFileWhitelist` 在 `.md` 放行之后追加一条——扩展名命中且路径按 `\`/`/` 切分后包含 `docs` 目录段即放行。只按目录段判定、不看绝对路径前缀，保证跨平台与任意仓根可用。出处坑 `2026-12-03-brainstorm-hook-blocks-csv-write`。 2. **quicklog 文件锁**（`src/quicklog.js`）：新增 `parseLockHolder` / `isPidAlive` 两个模块内辅助，`withFileLock` 在 `EEXIST` 分支解析持有者；偷锁条件从「mtime 超过 staleMs」扩为「或持有者 pid 已退出」；超时错误由内联字符串改为 `timeoutErr()` 工厂，带持有者信息与存活态。探测异常按存活处理（fail-safe），pid 复用撞车退回 mtime 年龄兜底。出处坑 `2026-11-24-sillyspec-push-zero-diagnosis` CLI 锁面余项。
