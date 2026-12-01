---
title: SillySpec 全仓缺陷审查报告（核验版）
date: 2026-11-30
scope: src/ 全模块族 + test/check-syntax.mjs + test/run-tests.mjs
method: 9 路过子代理只读深审 → 主控对 P0/P1 逐条读源码复核
status: 只读审查，未修改任何仓库文件
---

# SillySpec 全仓缺陷审查报告（核验版）

> 本报告在原《全仓审查报告》基础上，逐条读源码复核了 P0 与全部 P1，并对原报告的错误归因、夸大部分做了校正。每条标注**判定**（真实 / 部分真实 / 已修复）与**严重度**（P0–P3）。

## 一、方法说明

- **广度**：9 个模块族并行只读深审 —— ①CLI 入口 ②flow ③run 收口 ④run 引擎 ⑤worktree/git ⑥持久层/配置 ⑦sync/后台 ⑧postcheck/scan/docs ⑨knowledge/stages。
- **深度**：P0 与全部 P1 由主控逐条读源码核实，不复述子代理结论；部分条目用 `node -e` 做纯逻辑微验证。
- **只读**：未修改任何文件、未运行 sillyspec CLI、未跑测试套件。
- **噪声率**：复核后约 6 条需校正（误归因/夸大/混谈），见第五节。

---

## 二、P0（3 条）

| # | 判定 | 位置 | 触发 → 影响 | 修复方向 |
|---|---|---|---|---|
| P0-1 | **已修复** | `src/spec-sync.js:452-459` | 原报告称上行 `delete` 无基线守卫。**HEAD 提交 `278227a7` 已修复**：`baseHashes` 无该路径不发 delete，`local.yaml` 例外保留。报告中此条已过时，闭环。 | — |
| P0-2 | **真实** | `src/worktree.js:1657`（探测不排除主工作树）、`:1626/:1635`（采信探测路径、mode 退化 `'worktree'`）、`:1706`（`rmSync` 兜底）；`src/run/complete-handlers.js:193`（归档自愈传 `force:true`） | in-place 变更主仓检出 `sillyspec/<name>` 分支 → 首次归档 cleanup 清 meta 但 `branch -D` 因分支被检出而静默失败 → 后续 `cleanup --force`（blocked 文案本身引导加 `--force`）或归档自愈复跑 → `git worktree remove` 对主树必败 → `rmSync(主仓根)`。需条件叠加（force + in-place + meta 丢失 + 分支仍被检出），但 in-place 是 Windows `git worktree add` 失败的受支持降级路径。 | cleanup 内 `resolve(worktreePath) === 主仓根` 时按 in-place 只清 meta；fallback `rmSync` 仅允许位于 worktreeBase 之下 |
| P0-3 | **真实** | `src/init.js:65`（白名单仅 5 项）、`:53-58`（白名单外**一律删**，与 `:27` 注释"未知子项默认保留"相反）；`src/run/command.js:599-619`；`:614` `hasDb` 只认旧根 `sillyspec.db` | "本地先用、后被平台接管"的仓首条 run → 删 `state/`（冲突/墓碑/仲裁）、`temp/`、`stage-reviews/`、`user-inputs.md`、`merge-backups/`、`logs/`；纯新布局库 + 无变更 → `hasDb=false` → **整删 `.sillyspec/` 含 local.yaml 凭据**。本仓实测多个子项都在白名单外，仅靠 11-04 的 cleaned 标记幸免。 | 白名单改黑名单（已知可重建项）；`hasDb` 兼认 `.runtime/sillyspec.db`；同步 `docs/sillyspec/file-lifecycle.md` |

---

## 三、P1 功能/逻辑缺陷（29 条已核验）

### A. 未声明变量被 fail-soft 吞成死功能（系统性模式）

| # | 判定 | 严重度 | 位置 | 影响 |
|---|---|---|---|---|
| 1 | 真实 | P2 | `verify-postcheck.js:3343` → `:3426`/`:3691`/`:3988` | `buildDepsBatches` 签名无 `specBase`，体引用之 → ReferenceError 被 try/catch 吞成空映射 → `runner_flags`/`py_runner_flags` 全链路失效，大仓慢 3–6 倍并在 600s 帽被截断判失败 |
| 2 | 真实 | P2 | `flow.js:2077`（`cmdFlowDone` 签名只有 `runtimeRootOpt`，无 `platformOpts`） | `:2011` try 首行抛 ReferenceError 被 `:2057` catch 吞 → "需求测试绑定自动补全"整块永不执行 → 最终报"未作答"要求人工绑定，exit 1 |
| 3 | 真实 | P2 | `worktree-apply.js:2321`（无 `patchFiles` 参数）→ `:2398`/`:2410` | 回滚完整性自证/二次还原整段永不执行（回滚本体仍有效，但自证静默失效） |

### B. 门禁/校验失效

| # | 判定 | 严重度 | 位置 | 影响 |
|---|---|---|---|---|
| 4 | 真实 | **P1** | `test-ledger.js:85-105`（只哈希 porcelain 行，不含内容、无 TTL）、`:221-236`（consult 无 TTL）；`quick-audit.js:607-617`（test 过即落账，早于 lint）、`:592-593`（键全等即合成 passed） | test 过 → lint 败 → 改同一脏文件修 lint（porcelain 行不变）→ 重跑**跳过测试**直达归档。`test-ledger.js:14` 注释自称"路径+内容 hash"，实现无内容哈希（文档漂移佐证） |
| 5 | 部分真实 | P1 | `quick-audit.js:500`（扩展名白名单无 dart/mm/sql/sh/lua）、`:498-506` | 非枚举语言静默 SKIP。**校正**：实测打印 `SKIP` 非 PASS，但 skip 不 push failed、不阻断收口，实质等同放行；且 `src/`/`test/` 路径通道会兜住大部分，只漏 `lib/ios/migrations/scripts`。对比 `code-face-key.js:41-43` 反向判据，两套代码面口径相反 |
| 6 | 部分真实 | P2 | `stages/plan.js:468-471`（`allowed_paths` 与 `target_files` 行尾带 `#` 注释）vs `stages/plan-postcheck.js:86/:134` | 照抄参考模板即解析为空报硬错。**校正**：真正骨架来自 `taskcard.js:104`（干净），prompt 也要求 Edit 骨架，触发面仅限"照抄模板/手写补字段"，非主路径 |
| 7 | 真实 | **P1** | `sentinel-assertions.js:24-26`（`${id}(?!\d)` 无左边界）、`:134-137`、`:56-77`（不按变更过滤） | 他变更提交含 `task-01` 即判本变更有证据；`subtask-01` 命中；遍历所有 run 的 review.json 不按本变更过滤 |

### C. 参数消毒/路径穿越

| # | 判定 | 严重度 | 位置 | 影响 |
|---|---|---|---|---|
| 8 | 真实 | P2 | `index.js:2051` | `fourpiece-init --change` 未消毒直接 join → `../` 可逃出 `changes/` 建目录写 3 个骨架文件（同族 design-init/prefill-refresh/delta 均有 `assertSafeChangeName`） |
| 9 | 真实 | **P1** | `index.js:1054-1075`、`:1158` | `task start/finish/list --change` 未消毒 → 任意目录写/删 `task-NN.json` |
| 10 | 真实 | **P1** | `index.js:726-734` + `machine-interface.js:761-764` | `gate <stage>` 仅校验非 `-`、无白名单 → stage 含多级 `../` 可穿出 `.runtime/verify-runs` 落到任意已存在目录（文件名受 `-<changeName>.json` 后缀约束） |

### D. 退出码 / `--json` 契约

| # | 判定 | 严重度 | 位置 | 影响 |
|---|---|---|---|---|
| 11 | 真实 | P2 | `index.js:1016-1034` | `review write --json` 失败 exit 0（非 json 分支 exit 1），不对称；daemon 按退出码消费会误判成功 |
| 12 | 真实 | P2 | `index.js:3039-3045`（doctor 非 json 恒 0）、`:810`（gate-last 指针损坏 → 0） | 两处 fail-open；真正扎眼的是 gate-last 损坏静默 0（`:791` 已打印"删文件重建"却在 `:810` 放行） |

### E. 状态机 / 并发

| # | 判定 | 严重度 | 位置 | 影响 |
|---|---|---|---|---|
| 13 | 真实 | **P1** | `run/command.js:2235`（只判 `!result`）、`:2244`（下一步查找不含 `stale`）；`run/complete.js:776`（`staleBlocked:true` 未置 exitCode） | `run auto --done` 无视 `stageCompleted:false` → reopen 后尾随 stale 仍推进下一阶段，validators/评审门整段跳过 |
| 14 | 真实(收窄) | P2 | `flow.js:3196`（归档先执行）→ `:3227-3229`（block 阻断后置） | change 已注销才 exit 1，"三选一"出路无效，重跑落"无 flow-state"exit 2。但默认 `advisory`、仅配 `block` 触发，且有归档恢复指引，破坏面有限 |
| 15 | 真实 | **P1** | `sync.js:1695`（`localDirty` 要求 `last_synced_platform_ts` 非空）→ `:1787`/`:1798`；`progress.js:846` | 从未成功推送的变更被判不脏 → 自动 pull 用平台快照整表重建，已完成步翻 pending、审批清空。需平台上已有同名快照才触发，非普遍但命中即丢进度 |
| 16 | 真实(需并发复现) | **P1** | `run/complete.js:834`（只校验单步归属、未回写）、`:997/:844`（仍写入口旧快照）；`progress.js:1054` | 长门窗口内并行会话推进的其它步/阶段在本会话 `_write` 时被回滚；仅 currentIdx 单步有防重保护。burst 路径 `complete.js:1392` 每轮重读，可作修复范式 |
| 17 | 部分真实 | P2 | `fr-index.js:640`（整变更 no-op 闸门）、`:566-569`（裸 `writeFileSync`）、`:26`（`writeAtomicSync` 导入未用）；`decision-distill.js:680/892` | **校正**：fr-index 三项指控成立（未用原子写、整变更 no-op、撞号/丢条目）；decision-distill 只成立"裸写无锁"，其幂等是条目级、可自愈，"永不补齐"不适用。原报告把两者混谈 |

### F. 其他功能缺陷

| # | 判定 | 严重度 | 位置 | 影响 |
|---|---|---|---|---|
| 18 | 真实 | P2 | `run/prompt.js:1037`（`replace(re, v)` 字符串替换串） | 注入块含 `$&`/`$'`/`` $` ``/`$$` 时占位符泄漏或前缀重复。同文件 `:1043/:1055` split/join 安全。受害面：`{GIT_DIRTY}`/`{TASKS_CHECKBOX}`/`{MODULE_RESOLVE_TABLE}` 等计算块 |
| 19 | 部分真实 | P3 | `git-helper.js:131/:134` | stderr 截成首行属实；**校正**：重试/`ETIMEDOUT` 识别走 `errorObj.code` 而非错误文本，"识别成死代码"不成立，全仓无按 `.error` 文本退避的调用方 |
| 20 | 真实 | **P1** | `worktree-cross.js:485`（`gitQuiet(...)\|\|''`） | gitQuiet 失败返回 null 被当空 diff，catch 永不触发 → fail-open `worktree remove --force` 删含未 apply 交付的目录 |
| 21 | 真实 | **P2** | `file-guard.js:184`（基线仅 Read 记、无写后刷新） | 同会话 Read→Edit1→Edit2 必命中 `cur≠base` 报"他人改写" exit 2；re-read 即恢复。影响面广、复现确定 |
| 22 | 真实 | **P1** | `setup.js:116-118`（解析抛错当空）、`:354`、`:125`（无备份覆盖） | 注释/尾逗号/BOM 的 mcp.json 解析失败当空 → 整文件覆盖，**静默清空用户既有 MCP 配置且无备份** |
| 23 | 真实 | P2 | `doctor-diagnostics.js:1991/:468/:544-546` | 两维 `safe_actions` 是字符串，`--json` 展开成按字符索引垃圾对象 |
| 24 | 部分真实 | P2 | `flow.js:3712-3724/:3880/:3961`（丢弃 `--runtime-root`）、`:3949`（done 采纳） | flag 丢弃属实；**校正**：更可能是"ledger 缺失→验收/契约门降级放行"，"done 拒收无法自救"缺代码支撑，偏高 |
| 25 | 真实 | P2 | `index.js:1371`（`split(/\s+/)`）+ `run/next.js:58` | 含中文尾注的文案代跑错位，`--change` 值被污染（实测） |
| 26 | 真实 | P2 | `quicklog.js:148/:165/:170`（UTF-16 单元）vs `:234`（码点） | 含 emoji 标题两入口结论相反，`slice` 可切出孤立代理项（实测） |
| 27 | 部分真实 | P2 | `flow-draft.js:197`（终止白名单无 `$` 锚） | 成功标准节被后续节污染属实；**校正**：根因是终止白名单不全（未列通用节头），去掉 `$` 反而更激进，补 `$` 不修复 |
| 28 | 真实 | P2 | `flow.js:1710`（`^- \[ \](.*task-NN:)`） | ID 在整行任意位置匹配，任务描述含 `task-NN:` 即勾错行（实测） |
| 29 | 真实 | P2 | `flow.js:881-889`（resume 分支无 turbo 落盘） | 在途变更重入 `flow start --turbo` 时 turbo 不落 flow-state → done 按全量门跑（慢/意外，不丢数据） |

---

## 四、性能问题（核验后严重度）

| 判定 | 严重度 | 位置 | 结论 |
|---|---|---|---|
| 真实 | P2 | `fr-index.js:1035/:902-903` | 源 3 无条件 `git log --all`；每 distinct 来源变更一次全历史扫描，且 `collectFrLinkedTests` 与 rot 门各调一遍 → 放大倍数高于"每变更一次"。`redomain-unmapped.js:76/:108` 无缓存、逐 section 调用，比此更糟（应高于原 P2/P3） |
| 真实 | P2 | `run/command.js:976-990` | agent-log 每次命令 `await` 内联上报，最多叠加约 7s（MERGE 2s + PUSH 5s） |
| 真实 | P2 | `run/shared.js:1231` | stepStart 走全量 sync，无后台化分支，每次 prompt 渲染一次内联全量 sync（措辞修正：非 await 但网络尾巴计入生命周期） |
| 真实 | P2偏P3 | `final-sync.js:131-158` | 逐 marker `await` 无累计截止；被放在后台化判断之前内联 await，"后台化"命令实际先被 marker 阻塞。marker 数通常少 |
| 真实 | P2 | `watcher.js:993-1003/:238-257/:309-321` | 每 3s 3–4 个 git 子进程 + 全量重读/SHA256 + 全量读 verify-runs JSON，无 mtime 短路；watcher.lock 按 runtimeRoot 不按变更（P3：锁粒度设计限制） |
| 真实 | P2 | `deps-symbol-narrow.js:248-257`；`verify-postcheck.js:2538-2541/:3894-3902`（两次完整依赖发现，本组最贵）；`worktree.js:594`（`findMissingDeliverables` 无 memo）；`push.js:323-326` | 逐文件 git spawn；30 文件变更约 2.5–3.8s 纯 spawn 税 |
| 真实 | **P3**（原判 P2 偏高） | `docs-check.js:141/:191` | REF_RE 二次方回溯（实测每翻倍≈4×），但扫描对象是仓库自有 md，需超长无扩展名 token 才触发 |
| 真实 | P2 | `test/check-syntax.mjs:26-28/:93-112` | 1127 个 `node --check` 串行 ≈ 20–60s；每导出符号 `.some()` 全量扫 + 每符号新建 RegExp |
| 真实 | P3 | `index.js:300-302` | 非 help/version 无条件加载 progress.js + run/shared.js；多数命令本就要用，收益在短命令 |
| 真实 | P2 | `knowledge-digest.js:113-126` + `test-bindings.js:400-414` | 每 entry 重读全部域绑定，entry 文本已在手却冗余读盘，O(E×D) |
| 真实 | P2/P3 | `test-bindings.js:487-517` | 每 FR 条目再调 readFrBindings，O(E×D)~O(E²) |
| 部分 | P3 | `facade-hint.js:119-141` | 三重循环成立但 `:28-30/:92/:95` 有 100/5000 护栏，"无界"说法不成立 |
| 夸大 | P3 | `endpoint-extractor.js:46` | `lineOfIndex` O(n²) 成立但端点数几十、文件 100KB，毫秒级 |
| 真实 | P3 | `checkpoint.js:133`（**行号更正**，原报告 :105 是 sessionId 消毒） | `git add -A` 临时 index 全仓重算哈希，有 gitignore 跳过与体积护栏 |

---

## 五、新发现（原清单之外，5 条）

| # | 判定 | 严重度 | 位置 | 结论 |
|---|---|---|---|---|
| N1 | 真实 | **高** | `run/test-ledger.js:14/:89-102/:221-236`；`quick-audit.js:576-593` | 与 #4 同根：dirtyDigest 只哈希 porcelain 路径行，脏文件内容变化不换键 → 同文件已脏态下首测通过落账 → 继续编辑（未提交）→ 复用旧绿、测试完全不跑，且无 TTL 可跨很久复用。**这是 verify/quick 门最典型的 fail-open 假通过** |
| N2 | 真实 | 中 | `machine-interface.js:126-142`（`greenCachedCheck` 零调用）、`run/gates.js:40`（import 四符号零使用）、`run/green-cache.js:54-64`、`code-face-key.js:49-86` | green-cache 整套接线已死（`check-syntax.mjs` 不查未使用 import 故 lint 绿）；若复活仍有同款指纹缺陷（不含脏文件内容）→ stale-green |
| N3 | 真实 | 中 | `run/shared.js:753-758`（裸 `writeFileSync` 写平台指针/声明）、`progress.js:215-224`（坏 JSON 抛 `PointerUnreachableError` fail-closed）、`shared.js:761`（另一读侧对坏文件返回 null） | 指针/声明非原子写、分两次写；同机并发或被杀 → 读者读到半截 JSON → 所有平台命令硬失败需人工重扫；两读侧口径不一致（一处硬失败、一处当"未接管"） |
| N4 | 真实 | 中 | `run/bg-sync.js:152-158`（父不占锁）、`:264`（子才写锁） | spawn→子写锁窗口内并发两条命令 → 两个子进程都过 `:152`，各跑完整一轮 triggerSync 后才在 `:279-283` 发现锁 pid 不符退出 → 重复并发 push/同步。sync 幂等且 base_ts 自愈兜底，非数据丢失 |
| N5 | 真实 | 中 | `file-guard.js:182/:146-163`（read-modify-write 无锁无原子写）、`:57-59`（解析失败返 `{}`）、`:181`（无基线即放行） | 一轮内并行多个 Read → 两个 hook 进程 lost update 或读到半截 JSON → 丢失的文件"无基线" → `checkBeforeWrite` 放行，本应拦截的 stale 全文件覆盖被静默允许（fail-open），正是该模块要防的并发覆写形态 |

补充：`docs-check.js:227` 符号锚 `docLine` 仍逐引用 slice，与同函数行号式已改游标（`:219-228`）不一致，属实现漂移，可顺手统一。

---

## 六、复核校正清单（原报告需纠正之处）

| 条目 | 原结论 | 复核后 |
|---|---|---|
| P0-1 | 上行 delete 无基线守卫 | 已被 HEAD `278227a7` 修复，闭环 |
| 17 | fr-index 与 decision-distill 并列"永不补齐" | decision-distill 条目级幂等可自愈，指控只对 fr-index 成立 |
| 19 | ETIMEDOUT 识别成死代码 | 误判，识别走 `errorObj.code`，只有 stderr 截断是真 |
| 24 | done 拒收无法自救 | 后果偏高，更可能是验收/契约门降级放行 |
| 27 | 正则缺 `$` 锚致污染 | 因果反了，根因是终止白名单不全，补 `$` 不修复 |
| 5 | 非枚举语言"打 PASS" | 实际 SKIP，但 skip 不阻断、实质等同放行 |
| 6 | plan 模板必错 | 主路径走干净骨架，仅照抄模板/手写补字段时触发 |
| 性能多条 | docs-check P2、index 加载 P2、checkpoint P2 | 分别下调 P3；checkpoint 真正热路径在 `:133` 非 `:105` |

---

## 七、修复优先级建议

- **批 1（P0，各立一条轻量变更）**：P0-2 cleanup 主仓硬守卫 → P0-3 白名单改黑名单 + `hasDb` 兼认新布局（P0-1 已闭环）。
- **批 2（数据/交付丢失面，优先于其他 P1）**：N1 假绿复用（test-ledger 内容哈希 + TTL）、22 setup 清空 mcp.json、20 跨仓 cleanup fail-open。
- **批 3（一行级 P1，可合并一条变更）**：`substitute` 改 `() => v`；三处未声明变量（#1/#2/#3）；`fourpiece-init`/`task` 消毒（#8/#9）；`gate` stage 白名单（#10）；`command.js` 检查 `stageCompleted`（#13）；block 阻断前移到归档前（#14）。
- **批 4（设计级 P1）**：语言枚举改反向口径（#5）；`localDirty` 谓词（#15）；旧快照写回（#16）；哨兵证据按变更限定（#7）；file-guard 基线锁定/写后刷新（#21/N5）；setup 解析失败拒写；doctor `safe_actions`；跨仓 cleanup fail-closed；`--runtime-root` 透传（#24）；平台指针原子写（N3）；bg-sync 占锁（N4）。
- **批 5（性能）**：fr-index 批量 git log + redomain-unmapped 缓存；三条同步尾巴后台化；watcher mtime 短路；lint 并行/进程内；`collectTouchedExportSymbols` 批量 diff；`REF_RE` 长度帽。
- **批 6（治理）**：命令注册表统一参数解析/退出码；`.runtime` 目录家族单源；写侧统一 `writeAtomicSync` + 文件锁；死码清理（green-cache、redlines、quick-recommend 等）。

---

## 八、附：本次审查的局限性

- 只读审查，未运行测试套件，部分并发类缺陷（#16、#17、N4、N5）标注"需并发复现"，建议以两会话同变更推进的夹具确认后再修。
- 4 个子代理曾遇账户速率限制（429）中断后重派，覆盖面完整；本次已改为并发 ≤2。
- 未覆盖：`eval/`、`packages/`、`templates/`、`.claude/skills` 与源码的一致性。
