# 未分类知识

> 项目特定的架构经验、历史记录、尚未提炼成通用 pattern 的知识。
> 已分类的迁移到：`sillyspec-gotchas.md`（工具坑）/ `testing-gotchas.md`（测试坑）/ `patterns.md`（架构）/ `known-issues.md`（项目坑）/ `conventions.md`（约定）。
> 已修复项保留并标注状态，便于回溯。INDEX.md 不索引本文件——条目成熟后请迁出到分类文件并加 INDEX 索引。

（清账留痕：2026-10-08 由变更 2026-10-08-knowledge-inbox-triage 清空。历史 39 条 + 1 个掉标题孤儿块全部迁出：known-issues.md 22 块（🟢 已修复 15 / 🟡 在案 7）、patterns.md 8 条、conventions.md 2 条、testing-gotchas.md 4 条、sillyspec-gotchas.md 4 条；INDEX.md 已补全对应索引。新发现未成熟经验仍先落本文件，成熟后迁出并加 INDEX 索引。）

## PowerShell .ps1 包装 CLI 会吞掉 `--` 分隔符——带 pathspec 的命令在 PowerShell 下必失败
npm 全局 CLI 在 Windows 经 nvm4w 的 .ps1 shim 调用时，PowerShell 解析器会把 `--`（参数分隔符）当特殊 token 消费、不透传给脚本——`sillyspec wt-commit ... -- src/a.js` 这类「-- 后跟精确 pathspec」的命令在 PowerShell 下报「缺少提交路径」，同命令在 Git Bash 下正常。规避：带 `--` 的 CLI 调用一律走 Bash 通道；或 CLI 侧提供 --pathspec-from-file 兜底。（来源：2026-11-14-scan-incremental task-01 实证）

## 归档取证回收会抽走跨变更证据——依赖 `.runtime/stage-reviews` 的下游判定要在归档前留档副本
`pruneArchivedChangeRuntime` 在变更归档后按 change 回收 `.runtime/stage-reviews/<dir>/`（review.json reviewedFiles 首段归属）并注销进度库行。父包联合验收/归档重验对**完整子包**的 execute QA 判定若只读 runtime 评审与 DB execute 行，子包先于父独立归档后立即丢证据（QA 缺失 + execute 行注销 → 误判未交付 → 父包永远无法归档）。规避：子包归档守卫在移动前把 QA review.json 原字节复制进变更目录随归档留档；下游对 runtime 引用按原字节 SHA-256 回退留档副本，execute 完成事实以 CLI 签发的 delivered 轮次推定。同理适用于任何"证据在 .runtime、读者跨变更"的链路。（来源：2026-12-14-master-lifecycle task-12 真实 CLI e2e 实证）

## 机器骨架占位文件会堵死下游补起草——「存在即跳过」的 redraft 要识别占位形态
MASTER 自动建包写出的子包 design.md 是 brainstorm 风格占位（`generated_by: sillyspec-master-apply` + `<!--SKELETON:TODO`）；轻量 `flow start` 收编时 `redraftMissingArtifacts` 以「文件存在即跳过」不补起草 Design Record，而 `flow done` 的设计记录门按 AGENT 槽/ledger 校验 → 零槽可答、子包无法走轻量交付。规避：redraft 对「机器占位骨架」视同缺件（按 frontmatter generated_by + SKELETON 标记判定）补起草并保留父包回链；一般规则：占位/待完善文件在"缺哪补哪"逻辑里应按形态而非存在性判定。（来源：2026-12-14-master-lifecycle task-12）

## 父包身份识别分散多入口必被快路径绕过——受管关系识别要单源并覆盖"证据在别处"
归档链外层快路径只看本目录 master.json/approvals/ownership，子包全部归档后归属证据只剩 `changes/archive/*/master-ownership.json`，父包清单被移走即被当普通变更归档（外部核查 P0-1 真实复现）。规避：唯一识别源按三源三态（清单 / 独立回执 / 活动+归档子包归属）分类，外层快路径与内层守卫、自愈、崩溃补盖、progress 旁路全部同源消费；归档扫描用目录名集合指纹缓存避免普通变更全量扫历史；识别只阻断不写盘、禁止从目录反向重建批准关系。（来源：2026-12-14-master-lifecycle task-09）
变体复潮（Wave 9 / task-23、task-26）：`next` 自写「目录字典序 + 文件存在性」代替真实归属与阶段——子包目录名排在父包前即劫持顶层推荐、骨架子包被「有 tasks.md 缺 plan.md → run plan」；ownership 损坏/缺失时回落普通变更推断。规避同根因：目标分类走 `identifyManagedRelation` + 活跃父包 active.children 成员扫描唯一来源，归属异常一律 fail-closed 无 `nextCommand`，阶段取进度库真实状态。（来源：2026-12-14-master-lifecycle task-26）

## 「无 X 诚实降级」契约测试在 X 物理落地后必然陈旧——真实 CLI 子进程看得见新模块
B 侧测试以「无 C 时 handoff=pending_c_apply」为断言，但用真实 CLI 子进程驱动时 C（master-manifest.js）已在仓内，阶段门迁移直接走 submitted_to_master。同类：注释锚点被真实调用替换、文案被新决策改写。校准模式：接受两形态并按形态断言各自证据（submitted 时必有 C 真实回执且 approvalRef 来自 C；pending_c_apply 时零建包），"缺席"形态改经 moduleUrl 隔离的进程内用例覆盖；源码文本级锚点断言指向真实调用而非注释。（来源：2026-12-14-master-lifecycle task-12/13）

## 「旧证据文件在场」≠「当前登记有效」——登记类证据要以当前登记为权威，marker 在场不回退扫描
父包 execute QA pass → 联验 accepted 后再登记一次 QA fail：新登记落在新 run 目录，旧 review.json 仍在场且 SHA 不变，归档预检/终写重验只核「joint 引用的文件在场 + 原字节 SHA」即放行（外部核查 P0 真实 CLI 复现）。根因是把「引用文件自洽」当成「当前有效」。规避：登记 = marker ↔ run 目录 ↔ review.json 三件自洽且 marker 在场即权威（指向他人评审/目录丢失一律 fail-closed 不回退目录扫描，防历史 pass 回退）；旧联合结论在任一新登记后失效（superseded / not_pass）并须经 reopen 重验重新采集。同族：joint 的 parentQaRef/childDeliveries.evidenceRefs 须与当前登记及派生集合一一对应，自洽手造引用不算。

## 归档入口清单要按「谁会移动目录」盘点而不是按命令名——quick 轻归档通道曾绕过统一终写守卫
task-07 把归档守卫统一到 archiveChangeDirectory/runArchiveChain/flow 归档子步三入口，但 quick --done 的 linked 变更 lite 归档（liteArchiveChange）直接 rename + unregister，受管父/子包可经此通道不经联验/轮次重验被归档（Wave 7 自查发现）。规避：任何移动 changes/<name>/ → archive/ 的新入口都必须经 verifyAndExecuteProtectedArchive（非受管走零加锁快路径等价）；盘点口径=「grep renameSync 到 archive 目录」而非命令名。

## worktree overlay 会把并行会话的共享文件脏面留在 worktree 工作区——文件级 pathspec 提交必然夹带
`sillyspec worktree create` 的 baseline checkpoint 只收录非本变更声明文件；本变更声明的共享文件（如 src/flow.js）的他会话脏面被原样留在 worktree 工作区「待本变更提交」——`wt-commit -- src/flow.js` 按文件提交时整段夹带（Wave 7 task-16 实证：cmdFlowDone 区 17 行并行 hunk 入了本包提交）。规避：共享文件提交前 `git -C <wt> diff <基线> -- <file>` 逐 hunk 核对归属；已夹带的用「还原基线 + 只应用本包 hunk 补丁 + 新提交纠正」而非 amend。
二次复潮（Wave 9 / task-23→task-26 审查 P2-1）：`src/index.js` 的 `worktree meta --set-base` 两个 hunk（坑 2026-11-23 他会话在途改动）随 task-23 提交 9851ffab 整段夹带进本包分支，直到 Stage Review 独立审查才抓出——「提交前逐 hunk 核对」靠人记不住。规避补强：本变更声明文件在 worktree 内提交前，固定跑 `git -C <wt> diff <基线> -- <file> | grep '^@@'` 数 hunk 与本任务声明面对账，多出的 hunk 一律先判归属；已夹带且分支已有下游提交时不改写历史，改为落地时按 hunk 归属分离（本包 hunk 入 main、他人 hunk 留在工作区脏面）。（来源：2026-12-14-master-lifecycle task-26）

## 「结构上接受、运行时不消费」的契约字段必静默失效——自由标量字段必须要么有取值协议、要么消费侧 fail-closed
MASTER 依赖 `dependencies[].phase` 提案提示词只写字段名、B 结构校验对缺失仅 warning 且不校验取值，C 消费用 `ctx.phase === phase || action.includes(phase)` 字符串匹配——平台仓真实已批准清单写 `build`（Agent 按自然语义写业务阶段词）执行期永不匹配，上游未交付时下游实施阶段直接放行；`step`/`child` 等值经 includes 碰撞误拦/漏拦；漏传 phase 放行；next 把全部依赖目标标受阻且推荐受阻子包。规避：工具自有协议字段用冻结枚举（DEPENDENCY_PHASES = 工具生命周期阶段，不枚举业务词/同义词表），提案校验缺失/非法一律 error，消费侧单一来源（dependencyAppliesToStage）对缺失/非法按全阶段保守生效并留诊断码与重提案指引，调用方漏传参数亦 fail-closed；既有批准不改写（摘要零变化），收窄语义走重提案+修订批准。

## 归档入口/消费入口清单要按「谁会消费这个字段/谁会移动目录」盘点而不是按命令名
Wave 7 自查发现 quick 轻归档通道 liteArchiveChange 绕过统一归档守卫；Wave 8 外部核查发现 next.js 自写一套依赖受阻判定（不核上游交付）。同根因：新增入口时按「主流程命令名」盘点漏掉旁路通道（quick/flow/auto/progress/next）。规避：改契约字段时 grep 全部读写点（`phase`/`dependencies`/`renameSync.*archive`），每个消费点要么改走单一来源函数、要么显式声明不消费并留注释。

## 编排器「下一步」推荐不能只看被编排对象——父包自身阶段优先于子包推荐
Wave 10 外部复核真实 CLI 复现：`inferParentChange` 只看子包交付状态、不读父包自身进度——父包 brainstorm 自动建包后 plan=pending 时 `next --change <父包>` 直接推荐子包 brainstorm，`--apply` 真把子包启动了（父包计划未写就转入子包）；execute 已 completed 还在推荐联验；可选子包未交付阻塞父包联验推荐。同根因：推荐器的输入面只有「被编排对象的状态」，缺「编排器自身在流程中的位置」。规避：推荐前先读自身真实进度库阶段（brainstorm 重开态/plan 未完成→推荐自身、execute completed→推荐归档），再按 required 子集判被编排对象；显式指定被编排对象的入口不受约束（保留提前探索能力，不加全局串行）；无进度行的历史形态保持既有行为。（来源：2026-12-14-master-lifecycle task-27）

## 测试 harness 代跑外部命令禁止「catch 吞异常 + 固定写成功标记」——证据必须反映真实退出码，且嵌套 runner 的环境变量会让输出静默为空
Wave 10 外部复核：e2e harness 冒烟 `execFileSync(node --test)` 被 `catch {}` 吞掉后固定写 `exit=0` 作为 `--acceptance agent --evidence` 证据——冒烟失败/零测试/spawn 异常仍生成"成功证据"并继续 flow done，实测门被证据伪造绕过。深挖：harness 自身在 `node --test` 内运行时继承 `NODE_TEST_CONTEXT=child-v8`，子进程 stdout 为空（走内部序列化通道），任何「解析输出计数」的断言都会静默失效——原实现的 catch 正因此从未暴露。另：Node 把「文件成功加载」本身计为 1 个 pass，runner 的 `tests` 计数单边不可信，零用例文件要靠源码注册判定（且先剥离注释）。规避：证据生成函数 fail-closed（exit≠0 / 零用例 / 解析不到计数 / 不可读 / 异常一律 throw 不写成功证据）；代跑子进程时从 env 副本剔除 `NODE_TEST_CONTEXT`；测试未执行/失败/异常时禁止生成成功证据。（来源：2026-12-14-master-lifecycle task-28）

## 验收文档引用的每个数字都要有可独立复核的落盘证据——口头观测、错位文件名、无命令回显都会被独立 QA 抓出
Wave 5 父包最终复验的独立 QA 一次报 3 条同根因 P2：①「git status 前后 25→25」只存在于主会话命令输出未落日志，QA 复核时已是 26（他会话持续改动）无法独立复验；②「54 行逐字一致」的证据文件名给错（QA 比对到错位截取文件得出 54 vs 44）；③「13 文件 139/139」日志只有汇总行无命令与文件清单回显。同根因：验收时把「我看到了」当「可复核」。规避：每个引用数字旁写明证据文件名，命令回显/清单补落盘（如 `<名>-mod-files.txt`），前后计数类观测当场写入日志或文档并注明观测时点与「他会话持续改动相容」；给独立审查的材料包路径逐个 `ls` 核对存在再派单。（来源：2026-12-14-capability-trigger-master-governance task-05）

## 真实 Agent 采样的派单边界要区分「Agent 产物面」与「CLI 写者面」——把提案文件也禁掉会把正例采成部分样本
w4pos 正例首轮 429 中断，Wave 5 补采时派单写「不要手写任何 delivery-*.json / master*.json / MASTER.md」——`delivery-proposal.json` 按 B 设计是 Agent 合法产物面，被禁后 Agent 只能 `--wait` 口头建议拆分，CLI 因无提案不挂起专属确认，第一段只成部分样本。同根因：边界表述按文件名通配而非按写者归属。规避：派单明确「Agent 可写 delivery-proposal.json 与四件套/联验报告等产物面；delivery-boundary.json / master*.json / MASTER.md / 子包目录是 CLI 写者面禁止」；正例完整触发段=识别三条件 → 提案落盘 → CLI 挂起 pendingQuestion 打印受控 approve token → 批准前零子包，四段缺一即部分样本。（来源：2026-12-14-capability-trigger-master-governance task-05）

## 正则节提取用 `/m` 标志时行尾 `$` 会作节终止——节体在首个空行/行尾即截断，表格数据行静默丢失
P3 联调 r4（2026-12-18-master-integration-reliability task-21）实证：`inspectZeroDeliveryEvidence` 用 `/^##\s*文件变更清单[^\n]*\n([\s\S]*?)(?=^##\s+|$)/m` 切 design 清单节，`m` 标志下 `$` 匹配每一行行尾，惰性 `[\s\S]*?` 在标题后第一个空行即停——表格数据行从未解析，design 声明了交付仍被判合法空交付并写 integrated。规避：节提取复用 `change-list.js` 的 `readFileListSection`（按行扫描到下一同级标题），不要自写正则；任何「解析为空 = 合法空」的判定必须配 fail-closed 审计（解析器丢弃但含路径样 token 的行 → 拒绝），解析失败 ≠ 合法空交付。（来源：task-21）

## 「变更是否活跃」判定必须覆盖全部非终态阶段——只认 in-progress 会把 revising/waiting/blocked/failed/pending 当陈旧
P3 联调 r4（task-22）实证：`worktree doctor` 的 `inProgressChanges` 仅匹配 `/^in[-_]?progress$/`，`execute --reopen` 返修态 `revising`（以及等待审批 `waiting`、`blocked`、`failed`、待启动 `pending`、reopen 置 `stale`）全被当作可清理，`doctor --fix` 实删 100h 返修树。规避：活跃判定取「∈ 活跃注册表 ∧ 任一阶段状态 ∉ {completed}」，阶段行不可读按活跃，进度库缺失/不可读 fail-closed（`stale-unknown-active`）；任何自动清理前重新读现场（createdAt 重算阈值、meta 身份、git 注册、所有权、交付面），禁止只依赖创建时间。（来源：task-22）

## `--json` 命令的每个早退路径都必须先输出 JSON 再 exit——stderr 文本不是平台可消费的错误通道
P3 联调 r4（task-23）实证：`worktree apply --json` 在 `errors` 非空时先 `console.error` 再 `process.exit(1)`，参数错误/锁失败/所有权拒绝同样直接 exit，stdout 为空，平台只能对中文 stderr 做正则。规避：`--json` 模式统一出口 `emitApplyJson(payload, code)`（命令级失败 `invalid_argument{flag}`/`change_ownership_denied{owner,lastActive,heartbeatMs}`/`apply_lock_failed` 按 `LockError.code` 归类/`apply_exception{message}`，结果面失败 `ok:false + error 机器码 + errors[]≥1`），早退前调用；apply 期间 `console.log` 临时改道 stderr、结果打印前不再有文本 console.log（overlap 行要守 `!json`），保证 stdout 恰是一个 JSON 文档；失败回执的「写入状态」用显式枚举（`writeState: none|default_branch|other_ref`）而不是让消费方从 `refAdvanced`/`unexpectedAdvances` 组合推断——两处文档对同一组合的描述会互相矛盾。（来源：task-23/task-24）


## 「最近一次操作结果」字段不能充当「当前是否完成」判据——历史事实须用 append-only 序列承载，判定须回到当前 git 事实
r5/r6 两次同根因复潮（2026-12-18-master-integration-reliability）：`master-branch.json.branches[].lastMerge` 既承载「最近一次 merge 尝试结果」（失败会覆盖为 failed），又被 drop/归档/patrol 当作「当前交付已合入」判据——r1 合入后 r2 新轮次 apply，`lastMerge.status` 仍为 merged，普通 `branch drop` 误删未合入的 r2（分支+账本一起丢失、无 tag）；而四元组失配又把 merged 覆盖为 failed 抹掉真实合入事实使已合入轮次退化 unknown。同族：r5 的 `base..tip` 把「账本 base 曾是分叉点」当成「现在仍是」。规则：① 任何「状态=成功/失败」字段只表示「最近一次发生了什么」，禁止据此推断「现在是否成立」；② 历史事实（曾合入哪几次、覆盖哪些轮次）用 append-only 序列（`mergeHistory[]`）承载，失败不得覆盖；③ 「当前是否完整合入」必须逐轮次回到 git 事实判定（第一父链位置 + 内容承载校验），且序列条目本身也要校验（手写 `{commit: main 祖先, targetTip: 任意}` 不得被信任——需 `tree(commit)==tree(targetTip)` 或三方合并树相等）。
- 根因: 字段一词多义（结果 vs 状态）+ 消费者各读各的（drop/merge/sync/revert/patrol 各自推断）
- 识别信号: 同一字段既被写者当「结果日志」又被读者当「状态查询」；失败路径会覆盖成功值
- 防复潮: 新增「状态」字段时先问「它会被失败覆盖吗」；若会，它就不是状态，另建 append-only 事实序列并抽唯一判定源让所有消费者同源

## 审批/豁免绑定必须覆盖全部放行面——只绑定「声明的待处置项」会让审批生效期间新增的来源不明内容溜过
r6 对抗审查 P1-2：`waive-delivery` 审批用 pendingKey 绑定 pending 轮次集合，但集成分支上新增的手工提交（不属于任何轮次，unmanaged）不在键内——waived 后追加手工提交仍判 waived → 归档放行、drop 放行且无 tag，新提交随分支删除不可达。规则：审批键必须把「所有导致阻断的来源」都纳入规范化键（pending 轮次 + unmanaged 提交），且存在审批未覆盖的阻断来源时直接拒绝登记（`waiver_unmanaged_present`）而非「登记成功但永不生效」。
- 识别信号: 判定源有多个 blockers 分量（pending/unknown/unmanaged）而审批只绑定其中一类
- 防复潮: 审批键 = 所有阻断分量的联合规范化；审批登记前校验「除声明项外无其他阻断分量」

## 同一事实被多个入口消费时，各入口各自子集校验必分叉——宽松的那个入口就是绕过面
r7 实证（2026-12-18-master-integration-reliability）：「联合验收是否有效」被归档门（`verifyJointBeforeArchive`：validateJointRecord 全套 + QA + 报告 + 证据覆盖）与合入门（`mergeToMain` 只消费 `fourTupleCheck`：git ref + 轮次 + 证据 sha）两个入口消费，合入门是宽松的那个——七类残缺/无效联验（空轮次/重复/身份错/双目录/空证据/revision 失配/verdict rejected）全部从 `merge-to-main` 真实推进了默认分支；同时 `fourTupleCheck` 硬编码活动目录读子包 ownership，把合法联验的已归档子包恒拒（轻量道父包永久无法合入）。规则：① 凡同一事实有多个消费入口，抽单一判定源（`verifyJointForMerge`）让所有入口同源，禁止各入口各自子集校验；② 分层要显式——联验有效性（与仓无关）锁内一次，git 四元组按仓另验；③ 合入前重验含 git 锚、归档重验不含（合入自身推进 main 后归档不得永久失效）——差异只在 git 锚，不在联验有效性；④ 空数组/重复条目对「逐条校验循环」天然失明，集合类字段必须做双向精确对应（空/缺/重复/多余一律拒）。
- 根因: 判定逻辑按入口就近内联（合入门只加了它当时需要的四元组），没有回看「同一事实其他入口已经校验了什么」
- 识别信号: 同一 JSON 文件被 ≥2 个入口读，各入口读不同字段子集；某入口的测试夹具只造该入口读的字段
- 防复潮: 新增消费入口前 grep 该文件全部读者，抽判定源；测试夹具按真实产物同构造（直接调生产函数产出，不手写最小记录）

## 「内容→摘要」锚只在写侧校验时，读侧全信存储值——手工改内容零拦截
r7 独立对抗审查 P2-A（2026-12-18-master-integration-reliability）：`master.json active.digest` 只在写侧（submit/apply）由 `computeManifestDigest(manifest)` 重算并与批准回执比对，读侧（acceptJoint/归档门/合入门）全部以存储 digest 为锚从不重算——手工翻转 `children[].required` 收窄联验范围 + 报告/joint 同步整造三文件（digest/revision 不动）即令「必需子包已重开」的状态通过全部校验。规则：凡「内容→摘要」锚（digest/sha/etag），读侧消费时必须重算比对（`computeManifestDigest(active) === active.digest`），缺此一根锚则其上所有身份链字段（ownership 的 project/parentId/childId）虽各自核验也挡不住根被改。
- 根因: 把「摘要校验」当成写者职责，读者默认存储值可信
- 识别信号: `computeXxxDigest` 只出现在写路径 grep 命中里；读路径只见 `=== stored.digest`
- 防复潮: 新增摘要锚时同时加读侧重算（成本 ms 级）；审查时对每个「stored digest」问「谁改了内容会让它失配」

## 测试夹具手写「最小记录」会让缺失的校验永不暴露——夹具须与真实产物同构
r7 教训（2026-12-18-master-integration-reliability）：`cmdFixture.writeJoint` 只写四元组字段（无 verdict/QA/报告/childDeliveries），`mergeToMain` 不校验这些也 37/37 全绿——测试绿 ≠ 契约成立，判定源缺失被夹具掩盖整整六轮（r1-r6）。升级：夹具改真实建包（`submitApprovedPending + applyApproved`）+ 真实签发轮次 + 父 QA 登记 + 绑定联验报告，joint 按 `acceptJoint` 产物同构（证据 sha 真算）；正例基线直接调 `collectAndAcceptJoint` 产出。规则：① 夹具记录必须与生产写者产物同构（最好直接调生产函数产出，禁止手写最小子集）；② 旧夹具与正式契约不符时依法升级并保留原断言意图（最小 joint 的旧断言改为新码、原意由新用例承接）；③ 新增校验后先跑既有套件——全绿不等于安全，可能是夹具没造被校验的字段。
- 根因: 夹具按「当前实现读什么」造数据，而非按「真实产物长什么样」
- 识别信号: 夹具手写 JSON 只含被测函数当前读的字段；真实写者函数从未在测试里被调用
- 防复潮: 新夹具优先复用 `_master-e2e-harness`/`_complete-step-harness` 的真实建包链；审查时问「这份记录是谁写的——生产函数还是测试手拼」

## 「已签发轮次」≠「已集成轮次」——判定链任何一环都必须把两者对上，历史位（priorRounds/lastMerge.rounds）不算当前证据
r8 实证（2026-12-18-master-integration-reliability）：子包 r1 已 integrated、r2 签发（代码不同）但未 apply → 联验 accepted r2 → `merge-to-main` 真实推进 main 但只含 r1 内容、重试 `already_merged`、归档门/处置门放行——`verifyJointForMerge` ⑦ 只比 joint 轮次 vs **ownership** 轮次（都是 r2 ✓），`fourTupleCheck`/`assess`/`verifyDeliveriesDisposed` 无一处比对 ownership 当前轮次 vs **integrated 当前条目**轮次。同根因旁路：drop（r1 已合入判 fully_merged → 删分支，r2 集成目标消失）、already_merged（冒充合入完成）、cleanup。规则：① 交付证据链三环缺一不可——联验轮次 ↔ ownership 当前轮次 ↔ 归属仓 `integrated[]` 当前条目（`childId ∧ deliveryRoundId` 精确匹配）；② `priorRounds[]`/`lastMerge.rounds`/`mergeHistory[].rounds`/`prior` 位一律是**历史**，MUST NOT 当作当前轮次已集成的证据（patrol 补记 executed 同理）；③ 判定源对「无法确立子包集合」必须 fail-closed——master.json 不可读/ownership 损坏/活动与归档并存，静默跳过等于集合缩水放行；④ 「当前轮次」取值直读文件，不经带指纹缓存的索引（签发后同毫秒缓存返回旧轮次实证命中）；⑤ 自举（bootstrapDirect）证据同样须绑定轮次——绑定天然携带 `deliveryRoundId`，换轮即失效，轮次无关的「在场」判定是漏洞。
- 根因: 三个「轮次」字段（joint/ownership/integrated）由不同写者在不同时刻写，读侧各比各的子集，没人把它们串成链
- 识别信号: 同一事实（当前轮次）有 ≥3 份记录；某入口只比其中两份；`prior`/`history`/`rounds` 字段被读侧当当前值
- 防复潮: 新增轮次类字段时画出「签发 → 集成 → 联验 → 合入」四步的写者与字段，每个入口核对三环全等；历史位字段命名带 prior/history 前缀且读侧显式排除

## 同内容重新交付不是零交付也不是崩溃恢复 unresolved——「零 diff 相对基线」与「内容已在目标分支」是两个独立证据
r8 实证（2026-12-18-master-integration-reliability，r6 已知边界①关闭）：同子包 r2 重交付与 r1 相同内容 → patch 对集成分支 3-way 落空 → 崩溃恢复双锚未命中 → `integrated_commit_unresolved` 拒绝；或 `deliverableBase` 含载体时相对基线零 diff → 零交付四分类 `zero_diff_no_evidence`——轮次卡死（merge/归档/drop 被 ⑧ 拦、cancel 被旧轮记录拒）。规则：① 「内容已在目标分支」必须成为**可验证的轮次复用证据**：形态 A（相对上一轮载体零变更 = git 级同内容）与形态 B（patch 落空 ∧ 交付路径 blob 全部 == tip 树 ∧ 上一轮非空载体在场）→ 写 `{deliveryRoundId: rN, commit: 载体, reusedFrom:{deliveryRoundId, commit}, reusedContent:true}` 当前条目，集成分支零新提交；② 无上一轮载体（目标分支已有同内容但非本子包交付）/任一路径 blob 不符 → 保持 fail-closed，不得写复用记录；③ 后代基线形态（sync-children-bases 到含兄弟提交的 tip）：「相对基线零 diff」只证 worktree == 基线树，须再按载体变更集逐路径核验 `worktree blob == 载体 blob`（兄弟改过子包路径则基线树 ≠ 载体内容）；④ 复用标志须随 upsert 复制进 priorRounds（丢失使 revert-child 对同载体反向两次）、reusedFrom 随 syncMain 重映射、revert-child 跳过 reused 元素（反向载体两次 = 恢复内容）。
- 根因: apply 的四分类把「patch 落空」等同于「异常/零交付」，没有「合法同内容重交付」这一类
- 识别信号: 某路径的「空结果」被统一映射为错误码，而该空结果有一种合法成因（内容已存在）；复用/别名类标志只写在当前条目不随累积复制
- 防复潮: 新增「空结果」分类时枚举全部成因（真零交付 / 内容已在 / 异常），合法成因给可验证证据而非错误；标志类字段登记其随累积/重映射/回退三个生命周期

## 「每仓写前复核」只比输入 sha 不比重验结论——判定源依赖的全部输入都得在写前重跑
r8 实证（2026-12-18-master-integration-reliability）：多仓合入仓 main 写入后，afterWrite 钩子篡改联验报告 / 新增 pending_review 冻结 → `verifyJointForMerge` 已 ok:false，但仓 other 仍 merged——r7 的 `jointChangedNow` 只重算 joint 文件与必需子包 ownership 的 sha，报告/QA/证据/清单/冻结/轮次变化不在快照内。规则：① 每仓正式推进前**重跑判定源全量**（sha 比对只作快速路径，且 sha 命中时仍跑全量以透传真实 reasons）；② 失效即**停止后续仓写入**（未尝试仓 skipped，不产生错误条目），不自动回滚已合入仓（回滚须用户裁决）、不自动重试；③ 仓级 git 锚失配（四元组/冲突/CAS）与联验失效分开——前者逐仓独立继续，后者整体停止；④ 「stopped」回执须无论 merged 是否为空都组装 partialMerge（首仓即失效形态曾为空数组）。
- 根因: 把「输入没变」当成「结论没变」——判定源的输入集合大于快照覆盖面
- 识别信号: 写前复核的 sha 清单 ⊂ 判定源读取的文件集合；复核函数与判定源是两套代码
- 防复潮: 写前复核直接调用判定源本身（sha 只做加速）；判定源新增输入项时无需改复核

## 跨仓子包 start-child 拒收 execute 步 1 自动建的 main 基线树（existing_tree_not_clean）
- 现象：execute 步 1 worktree 准备会为跨仓子包（childRepos 绑定非 main 仓键）在目标仓 R′ 自动建 `<child>--<repoKey>` 树，baseBranch=main；随后 task 里跑 `master start-child` 报 `existing_tree_not_clean`（src/master-cli.js okBase 校验要求 baseBranch===R′ 集成分支名 ∧ baselineCommit===null ∧ baseHash 是集成分支 tip 祖先）。
- 解法：确认该树 porcelain 干净且零独有提交（HEAD==baseHash）后，`git -C <目标仓> worktree remove <树路径>` + `worktree prune`，重跑 `master start-child`——它懒建 R′ 集成分支并以 clean baseline 重建树（reused:false）。
- 来源：task-01（2026-12-23，2026-12-21-micro-sillyhub-card）

## 跨仓树双向不认：execute prep 拒收 start-child 重建的树（缺 isCross meta）
- 现象：start-child 重建的跨仓树（分支 `sillyspec/<child>--<repoKey>`、基线=R′ 集成分支）是目标仓原生 WorktreeManager meta（无 `isCross` 字段）；后续每次 `run execute` 渲染期 `ensureCrossWorktrees`（src/worktree-cross.js）经 `getCrossWorktreeMeta` 只认 `isCross:true` 的 meta → 判「未建」→ 尝试 `git worktree add` 同路径 → fatal「already exists」。与上一条（start-child 拒 prep 的 main 基线树）合成双向死锁：先跑谁都被另一方拒。
- 解法：给该树 meta.json 补三字段 `"isCross": true, "repoKey": "<key>", "crossRepoRoot": "<目标仓根>"`（meta 在平台仓不受 track，不脏树）；prep 即走 reused 分支。残留旧命名分支（`sillyspec/<child>` 无后缀）按 CLI 三选一菜单 ① 删除（先验证是 main 祖先零独有提交）。
- 来源：task-05 后 execute 步 9 渲染（2026-12-23，2026-12-21-micro-sillyhub-card）；根因是两组件跨仓树契约未收敛，值得 CLI 侧统一修复。

## execute acceptance 材料包对跨仓实现 diff 全盲（QA 派发须手工指路）
- 现象：`run execute` 步 9 的评审材料包「diff 摘要」按主仓 worktree 口径计算——跨仓子包（repo: sillyhub）的实现全部在目标仓分支，材料包恒「（无）」，照包审查等于零覆盖。
- 解法：QA 子代理 prompt 显式给出目标仓 worktree 绝对路径 + 基线..HEAD 提交清单与 `git -C` 取 diff 口径；checklist 仍可引用包内 design 热区（那是主仓口径有效的部分）。
- 来源：task-05 后 execute 步 9（2026-12-23，2026-12-21-micro-sillyhub-card）

## git diff 段头 `a/<p> b/<p>` 文本解析的三个陷阱（路径含 " b/"/八进制引号/含空格 rename）
- 现象：`^diff --git a\/(.+) b\/(.+)$` 类正则切段头，路径本身含 " b/"（`src/模块 b/示例.js`）时贪婪回溯匹配最后一个 " b/" 错切 → 与声明清单不等 → 整段被过滤（冻结清单含文件而补丁缺内容）；引号形态的 `\346` 八进制 JSON.parse 解不了；「含空格 rename git 恒加引号」前提不成立（quote_c_style 不转义可打印空格）。
- 解法：段路径不要只信段头——权威链 `+++ b/` 元行（TAB 终止无歧义）＞ `rename to/from` 行 ＞ `--- a/` ＞ 段头对称判定（非 rename 长度可解）；引号解码用 git-helper `unquoteGitPath`（八进制字节聚合 UTF-8）；元行只认首坑（seen 与 path 分离，`/dev/null` 占坑防 hunk 内容行冒充）。
- 来源：2026-12-21-micro-spec-core r4（D-044@v1，src/scope-audit.js scanPatchSections）

## stage review.json 的 checklist lens 只认 A/B（自由词标签会卡 refresh-hash）
- 现象：QA 子代理按直觉给 lens 写 correctness/equivalence/test-reality 等自由词 → `register-stage-review --refresh-hash` schema 自检失败（lens 应为 A/B）。
- 解法：派 QA 时在 prompt 里明确「lens 只填 A（首轮/设计机制视角）或 B（增量/横向对账视角）」；已写坏的用 python 归一后重跑 refresh（幂等 no-op 不动文件）。
- 来源：2026-12-21-micro-spec-core r4 步 11（S3 两轮评审）

## 跨仓契约测试必须以对端真实产物为夹具（手写理想形态＝假绿）
- 现象：C2 后端 18 项测试全绿，用户拿 C1 真实 CLI 归档一跑详情 micro=null（pydantic 拒收 checkedSignals 字符串数组/gate_summary 字符串）——手写夹具按 design「接口定义」的理想 dict 形态构造，与对端实际输出偏差；列表徽标 ✅ 掩盖详情整卡丢失。
- 解法：跨仓契约测试夹具必须由**对端 CLI 真跑生成**（脚本版本化入仓，禁止手改/手写理想形态），E2E 断言消费端关键面（本例：详情非空 + degraded=false + 五节 + 证据）；对端真实形态以源码锚（写入侧行号）+ 实测日志双重确认。红侧实证：撤修复测试必须红。
- 来源：2026-12-21-micro-sillyhub-card r2（D-013@v1，用户跨仓独立复核裁定 P0）

## 轻量受管子包「内容已被他路集成」的收口死路（apply 复用 fail-closed × skip-apply 被跑道门拦）
- 现象：轻量（thin）MASTER 受管子包交付物已随 main 历史进入集成分支（他路提交，三方 blob 全等）→ `worktree apply --target-branch` 因「无上一轮载体」复用判定 fail-closed（integrated_commit_unresolved，崩溃恢复双锚亦未命中——r8 规则对零前轮正确）→ `flow done` 归档子步拦「尚未集成」→ CLI 处方 `run archive --done --confirm --skip-apply` 被轻量跑道门拒（「升厚需用户同意」）→ flow done 无 skip 旗标。四条路全堵。
- 处置：C3 停在 delivered-未归档 limbo（required:false 不阻塞父包归档门——门只核 required）；MASTER.md 登记 blob 全等证据与 limbo 态；sync-base 冲突走 queue 卡。
- 修复方向（CLI 侧）：① apply 复用判定增「零前轮 ∧ 交付路径 blob == tip 树 ∧ assess 零差量」可验证形态（现规则要求上一轮非空载体，未覆盖他路集成）；或 ② 轻量跑道接受 run archive --skip-apply 留痕（处方与跑道门自相矛盾）。
- 来源：2026-12-21-micro-sample-eval r1-79dad83d（C3，2026-12-23）

## tasks.md blocked-by 多值用逗号分隔会被 tick 软门误读为「未勾」
tasks.md 行尾 `[blocked-by: task-04, task-05]` 写法中 task-04 已勾、task-05 已勾，`sillyspec task tick` 仍回显「⚠️ 被 task-04, task-05 阻塞（未勾）」。协议口径是多值**斜杠**分隔（`[blocked-by: task-04/task-05]`），逗号会被解析成带逗号的独立 token 与「task-04, task-05」整体两种误读。软门只警告不阻断翻格，但会误导人去补勾；写卡/写队列时用斜杠。（来源：2026-12-25-agent-efficiency-review-fix task-07）

## 手种子 flow-state 必须镜像 CLI 真实落盘的 meta 全字段（少一个分量＝对账判漂移）
e2e/单测里用 `bindVerifyEvidenceMeta` 手造 `verify_plan.meta` 种 ledger-done 态时，若 CLI 真实路径新增了 meta 分量（如 depsHash）而种子未带，`compareVerifyEvidenceMeta` 的 fail-closed 判定会把它当漂移 → 走「失效重跑」分支而非幂等补勾，测试在无关处红。种子 meta 要从 CLI 同一函数+同参生成（`computeDepsFingerprint({cwd})` 等），不要手拼字面量。（来源：2026-12-25-agent-efficiency-review-fix task-03）

## 夹具 flow-state.yaml 用 appendFileSync 追加 `substeps:` 会造成 YAML 重复键 → CLI 读成「无 flow-state」
flow start 写出的 flow-state.yaml 已含 `substeps: {}`；测试再 `appendFileSync('substeps:\n  ledger: done')` 形成重复键，js-yaml 抛 duplicated key → readFlowState 回 null → status/done 报「变更目录在场但无 flow-state」。造相位夹具要**替换**既有键（`replace(/^substeps:.*$/m, ...)`），不要追加同名顶层键。（来源：2026-12-25-agent-efficiency-review-fix task-05）

## SillyHub 导出 full.json 评估适配三事实（tool_call 内容是 JSON 字符串 / tool_result 藏在 stdout 行的 agent_event / 不携带 is_error）
平台会话导出 full 档：`logs[].channel=tool_call` 的 `content_redacted` 是 `{tool,args,tool_use_id,timestamp,status,success}` JSON **字符串**（不是对象）；工具结果不是独立 channel，而是 `channel=stdout ∧ metadata.agent_event.event_type==='tool_result'`（`call_id` ↔ `tool_use_id`）；`is_error` 不导出——评估器不得用 `success` 字段猜测结果对错（它表示派发/允许成功），只能把 sillyspec 命令的该类结果归「人工复核」。Token 在 `runs[].input_tokens/output_tokens`（agent_event.usage 常为 0）。任何只收 `*.jsonl` 的目录解析都会对导出目录静默评估为零并给出假 pass。（来源：2026-12-25-agent-efficiency-review-fix task-01）

## 硬规则恒在 × 输出字符预算冲突时重基线预算，不删安全规则
micro 横幅曾以「≤2000 字符」作精简预算测试；当规格要求九条安全硬规则在七形态全在场时，micro/master 必然 +≈1.1K 字符。正确处置是把预算重基线到「原精简面 + 硬规则块」（≤3000）并在断言注释写明依据，而不是把硬规则从 micro 删掉或将断言改成恒真；精简的对象是与当前阶段无关的仪式规则，不是安全规则。（来源：2026-12-25-agent-efficiency-review-fix task-04/06）
