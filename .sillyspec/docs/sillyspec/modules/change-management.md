---
author: qinyi
created_at: 2026-06-01T09:05:00
updated_at: 2026-08-24T00:40:00+08:00
---

# change-management
> 最后更新：2026-09-14
> 最近变更：2026-09-14-apply-conflict-hardening（新增导出 collectActiveQuickGuardFiles——活跃 quick 会话 guard.allowedFiles 收集，与 collectGuardReservedQuicklogIds 共用 listQuickSessionGuards 同源活跃口径，供 worktree-apply guard 相交预检消费）/ ql-20260910-001-7ae6（quick --done 软归属：窗口内未声明同模块测试文件自动补入「文件：」行 bullet 带「软归属·同模块测试，未声明」括注，审计行拆 ⚖️/🔍；matchSameModuleTestFiles stem 匹配在 run/shared.js）/ ql-20260908-007（QUICKLOG「文件：」行保留模块卡 + changelog sidecar——isQuicklogFileLineNoise 与审计豁免面 isQuickMetadata 分叉；--req 标题不再截首标点，超 80 字就近断句）/ 2026-08-16-scan-docs-reconcile（quicklog.js 补录归属）/ ql-20260807-010-9897（keepSillyspecDocs option：模块文档 .sillyspec/docs/ 可进清单）/ ql-20260713-001-3e46（文件清单标题编号前缀容忍）
> 模块路径：src/change-list.js, src/quicklog.js

## 职责
从 design.md 解析文件变更清单（change-list.js），提取受影响文件路径集合供 verify 等阶段做文件级别校验；兼管 QUICKLOG 台账的 CLI 接管（quicklog.js）。

## 当前设计
`parseFileChangeList` 是一个纯同步函数，接收 design.md 文件路径，返回 `Set<string>`。它定位 design.md 中"文件变更清单"标题下的 Markdown 表格，解析表格第二列的文件路径，过滤掉空路径、占位符（`—`/`-`）和 `.sillyspec/` 内部路径。

模块设计极简，单文件单函数，无状态、无副作用。解析逻辑基于正则匹配 Markdown 表格行（`|` 分隔），跳过表头和分隔行。设计为 verify 阶段的前置工具：验证实现产出是否覆盖了 design 中声明的全部目标文件。

**src/quicklog.js** 是 QUICKLOG 记录的 CLI 接管层：ql-ID 分配 + 条目追加 + O_EXCL lockfile 串行化全部下沉 CLI 进程内，消除 agent 手写漏记静默通过与多 quick 会话并发读-改-写丢更新（历史实证同一 ql-ID 出现两次）；导出 allocateQuicklogEntry / completeQuicklogEntry / findQuicklogEntry / deriveTitleFromLinkedChange / withFileLock / countQuicklogEntries / collectGuardReservedQuicklogIds / collectActiveQuickGuardFiles 等，由 src/run/（command / complete-handlers / complete / stage）import 消费；无新 npm 依赖（仅 fs/path/crypto）。**分配查重契约**（坑 ql-id-double-occupancy，2026-09-13 实证 007-1351 双占用）：QUICKLOG 条目可被并行 git 操作回滚丢失而 guard.json 预留存活，分配端 maxSeq 须并入他者活跃会话 guard 预留（collectGuardReservedQuicklogIds，7 天僵尸不钉号）与盘上容错扫描（畸形头双空格），候选全 ID 对两者末检；--done 落最终 ID 前经 countQuicklogEntries 校验占用（≥2 硬拦、他者 guard 占用换新号），最终 ID 回写 guard、条目丢失按原 ID 补建自愈。详见 docs/sillyspec/quick-sync-block-filenotes-and-quicklog-mixed-commit.md。

**根因块嵌套四子字段**（2026-08-23-adopt-harness-practices，D-004@v1 / task-07）：postmortem 场景根因块内按列表行写 `- 现象：`/`- 根因：`/`- 护栏：`/`- 证据：` 四子字段为**合法形态**——顶层标签白名单正则 `^` 行首锚定（`src/quicklog.js:182`），「- 」前缀不匹配顶层标签、经 lastLabel 挂载进 body_sections[根因]，顶层四字段边界解析不受影响（R-03）；旧条目（无嵌套子字段）回退不受影响。
`buildPushPayloadFromRaw`（`src/quicklog.js:379`）字段块复位修复——进入 需求/根因/方案/结果 字段块须关闭 inFiles/inLinked 续行模式，否则嵌套子字段列表行被「文件 bullet」分支劫进 payload.files、从根因正文截断丢失；
复位点在 `src/quicklog.js:198-199`；单行四字段切分声明（`src/quicklog.js:493-500`）：边界扫描只作用于「单行四字段压缩归一」路径，嵌套列表行形态天然兼容无需改动三个边界函数（Grill C-15）。

**collectActiveQuickGuardFiles（2026-09-14-apply-conflict-hardening，FR-03/D-002）**：`collectActiveQuickGuardFiles(specBase, { excludeChange, sessionsDir, nowMs })` 采集各活跃 quick 会话 guard.json 声明的 allowedFiles，返回 `Map<sessionId, string[]>`。活跃判定与 collectGuardReservedQuicklogIds **同源**——内部共用 `listQuickSessionGuards`（guard 目录存在即活跃，quick --done 完成时清理 guard 目录天然退出；startedAt 可解析且超 7 天僵尸窗口 GUARD_CLAIM_STALE_MS 剔除；guard.json 损坏/缺失 → guard=null 保留条目，无声明 → 空数组），两采集口径勿分叉。`excludeChange` 排除自身 change 的会话（sessionId == changeName 或 guard.linkedChanges 显式关联的协作会话，自己人非拦截面）。fail-open：目录不存在/采集异常等同无活跃 guard（不放大拦截面）。消费方：src/worktree-apply.js applyWorktree 锁内 guard 相交预检（勿用 changes.last_active 当活跃判定——非周期心跳）。

## 对外接口（表格）
| 函数/常量 | 说明 | 参数 |
|-----------|------|------|
| `parseFileChangeList(designMdPath)` | 从 design.md 解析文件变更清单，返回文件路径集合 | `designMdPath: string` -> `Set<string>` |

## 关键数据流
1. 调用方传入 design.md 绝对或相对路径
2. 函数读取文件内容，定位 `## 文件变更清单` / `### 文件变更清单` 标题（容忍可选编号前缀，如 `## 6. 文件变更清单` / `## 6) 文件变更清单`——与 brainstorm Step11 design 章节编号约定对齐）
3. 截取该标题到下一个 `##` 标题之间的内容
4. 逐行解析 Markdown 表格，提取第二列（文件路径列）
5. 过滤无效路径后返回 `Set<string>`

## 设计决策（表格）
| 决策 | 原因 | 替代方案 |
|------|------|----------|
| 基于 Markdown 表格解析 | design.md 的文件变更清单天然是表格格式 | 自定义标记语法 / JSON 配置 |
| 过滤 `.sillyspec/` 路径 | SillySpec 内部文件不属于业务变更范围 | 不过滤，由调用方判断 |
| 返回 `Set` 而非数组 | 天然去重 + O(1) 查找 | 返回数组 |
| 纯同步函数 | 文件小，无需异步 | async + fs.promises |

## 依赖关系
- 内部依赖：无
- 外部依赖：`fs`（`readFileSync`, `existsSync`）

## 注意事项
- 函数对 design.md 不存在或找不到"文件变更清单"标题的情况做了容错处理，返回空 `Set`
- 依赖 design.md 中表格的第二列是文件路径列，如果表格格式变化需同步修改解析逻辑
- 表头行通过首次出现的表格行自动跳过，假设第一行是表头
- 章节标题正则 `FILE_LIST_SECTION_RE` 容忍可选编号前缀（`## 6. 文件变更清单`），同义词集与 `src/stage-contract.js` 对齐，避免两个校验器对「有没有清单」给出矛盾结论
- 根因块嵌套四子字段（`- 现象：` 等列表行）是合法 postmortem 形态：顶层四字段边界不动、旧条目回退不受影响——改顶层标签白名单或边界扫描逻辑时须保持「嵌套列表行不构成新顶层边界」不变量（R-03 / Grill C-15 回归测试 quicklog-postmortem-fields.test.mjs）

## 注意事项（quicklog 收尾口径，2026-09-08 用户反馈①② / 2026-09-10 软归属）

- **「文件：」行回填的记录面谓词 `isQuicklogFileLineNoise`**（`run/shared.js`，与审计豁免面 `isQuickMetadata` 分叉）：模块卡 `modules/<id>.md` 与 changelog sidecar `modules/<id>.changelog.md` 是收尾必改项，审计按 .sillyspec/ 规则放行 ≠ 不该记录——此前同一谓词把它们从文件行滤掉，每回手工补录。`_module-map.yaml` 仍滤（CLI 维护的索引非 agent 手工改动）。
- **`extractTitleFromResult` 不再截到首个标点**：旧口径迫使 agent 避开标点写标题（「A，B」被截成「A」）；现原样保留，仅超 80 字在就近标点/空格处断句（前 40 字内找不到边界才硬截 80 + …）。
- **软归属（2026-09-10 用户反馈）**：`--file-notes` 括注只落声明文件，同模块测试文件漏声明时审计行有提示但文件行不自动补齐（连续两批手工核对）。现 `flipEntryInContent` 接 `softFiles`（auditQuickCompletion 经 `matchSameModuleTestFiles`（`run/shared.js`，stem 相等或「声明 stem+分隔符」前缀）判定的窗口内未声明测试文件），补入文件行 bullet 带 `（软归属·同模块测试，未声明）` 括注；`--file-notes` 已显式括注的不重复加；无 fileNotes 时单行格式升级 bullet（标记放不进单行）。审计面拆分：软归属文件单列 `🔍 软归属：…已补入文件行（若属并行会话改动请手工剔除）`，`⚖️ 归属切分` 只列真未知——防两行自相矛盾。**硬归属口径不变**（声明即归属，2026-08-18 误归属修复）：softTestFiles 不进 attributedFiles，错认可由 🔍 行追溯剔除。既有边界：全新未跟踪目录 porcelain 折叠成 `?? dir/` 目录 token 时拿不到文件级路径，软归属无从匹配（折叠是审计既有口径）。

## MASTER status --json 结构化错误契约（2026-12-22-master-session-auto-takeover）

`src/master-cli.js` 的 `runStatusCommand`（`master status --json`）在父包解析失败时输出结构化错误（exit 1 保持、stderr 中文提示保留）：

- 无活跃 MASTER（`resolveParentId` 扫描无 `master.json`）→ stdout `{"ok":false,"error":{"code":"no_active_master"}}`；
- 多活跃 MASTER → stdout `{"ok":false,"error":{"code":"multiple_active_masters","candidates":[{"parentId","revision","digest"}]}}`（candidates 读各父包 `master.json` 的 `active.revision/digest`）；
- 快照 `integrationBranches[]` 每项新增 `mainHead`（默认分支当前 tip，取自 `git rev-parse refs/heads/<defBranch>`）；
- 快照 `joint` 有效分支为 `{valid:true, acceptedAt, digest}`（读 `joint-acceptance.json` 的 `current.acceptedAt/current.digest`）；无效分支保持 `{valid:false, reason}` 且不带两字段。

消费方：daemon `_runMasterCommand` 既有 `structured` 透传（零逻辑改动）；backend `master_router._rpc_master_snapshot` 归一 `detectError` / candidates 并透传快照字段。契约单测 `test/master-status-json-contract.test.mjs` 四形态（无 / 多 / 单+联验有效 / 联验无效）。

## 变更索引（表格，初始为空）
| 日期 | 变更名 | 摘要 |
|------|--------|------|
| 2026-07-13 | ql-20260713-001-3e46 | `FILE_LIST_SECTION_RE` 加可选编号前缀 `(?:\d+[.)]\s*)?`，`## 6. 文件变更清单` 不再让解析返回空、plan Step4 postcheck 不再硬阻断 |
| 2026-08-07 | ql-20260807-010-9897 | `_parseFileListDetailed` 加 `keepSillyspecDocs` option（默认 false 跳过全部 `.sillyspec/` 保持 review-tier fileCount 判档，true 时保留 `.sillyspec/docs/` 模块文档=交付物），`parseFileChangeList`/`Detailed` 透传 opts；供 `resolveApplyAllowSet` 识别模块文档清单（原 change-list 跳过 `.sillyspec/` 与 `filterDeliverableFiles` 保留 `.sillyspec/docs/` 语义打架） |
| 2026-09-08 | ql-20260908-007（quick） | ① 文件行保留模块卡+sidecar：isQuicklogFileLineNoise（run/shared.js）与 isQuickMetadata 审计豁免面分叉，complete-handlers realFiles 过滤切换；② extractTitleFromResult 废弃「截到首个标点」，超 80 字就近断句，stages/quick.js step3 prompt 口径同步。新增 test/quick-feedback-fileline-title.test.mjs。 |
| 2026-09-10 | ql-20260910-001-7ae6（quick） | quick --done 软归属：matchSameModuleTestFiles（run/shared.js）stem 匹配窗口内未声明同模块测试文件 → review.softTestFiles → flipEntryInContent 补入文件行 bullet 带「软归属·同模块测试，未声明」括注；审计行拆 ⚖️（真未知）/🔍（软归属）。新增 test/quicklog-soft-attribution.test.mjs。 |
| 2026-09-14 | 2026-09-14-apply-conflict-hardening | 新增导出 collectActiveQuickGuardFiles（活跃 quick 会话 guard.allowedFiles 收集）——与 collectGuardReservedQuicklogIds 共用 listQuickSessionGuards 同源活跃口径（guard 目录存在即活跃 ∪ 7 天僵尸窗口；excludeChange 排除自身/协作会话；fail-open 不放大拦截面）；消费方 src/worktree-apply.js applyWorktree 锁内 guard 相交预检。新增 test/apply-conflict-hardening.test.mjs 块③四态。 |
