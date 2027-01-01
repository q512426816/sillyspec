# 决策知识 — unmapped

> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。
> 【2026-11-02-knowledge-status-lines】本池条目为检索面-only 停车场（语义等价 draft/exclude）——检索核心已过滤，条目仅供人工翻阅与数据对账。

## D-unmapped-489@v1 方案范围=正文词片兜底 + 弱命中并联本地词片
状态：implemented
变更：2026-11-06-knowledge-body-recall
原编号：D-001@v1
锚点：未记录
最近确认：8758175eb0c52cc5318e1f62279ed9ea43fc8348
理由：用户于 brainstorm Step 3 收尾一轮明确选择「方案1+2 组合」：①正文词片兜底通道（词片回退语料从 decisions 域扩到全部 INDEX 引用知识文件的 ## 段落正文，锚点级命中，复用 queryShingles+复现窗+已修复过滤同口径）；②弱命中不彻底短路——路由命中时仍并联本地词片层做去重合并，不并联向量（保「路由命中零网络」性能契约）。
故障面：弱命中场景多跑一遍正文扫描的耗时（语料 ~10 文件分段，量级几十 ms）；词片命中噪声进入注入面（需 cap 与排序约束）
退役判据：平台向量层语料扩展到全库知识文件且离线仓有可用语义通道时，本地词片兜底可降级为零命中-only

## D-unmapped-490@v1 窗参数设计期按泛在度统计数据定
状态：implemented
变更：2026-11-06-knowledge-body-recall
原编号：D-002@v1
锚点：未记录
最近确认：8758175eb0c52cc5318e1f62279ed9ea43fc8348
理由：我的判断：不预设——Step 5/6 设计时先对实证语料做只读泛在度统计（各知识文件 ## 段落中典型查询 bigram 的分布），按数据定窗；门槛参数（≥4 是否降 ≥3 救 cwd 类短词）不在本次范围（用户裁掉），设计期仅记录数据供后续变更。

## D-unmapped-491@v1 非目标裁剪——向量语料扩展与入库侧词表派生不做
状态：implemented
变更：2026-11-06-knowledge-body-recall
原编号：D-003@v1
锚点：未记录
最近确认：8758175eb0c52cc5318e1f62279ed9ea43fc8348
理由：我的判断：均不做。向量语料扩全库属跨系统改动（平台端点契约 + 索引重建，knowledge-vector.js:15-20 端点契约只收决策条目）且离线仓不受益，双路一致判为长期方向；入库侧词表自动派生被 D-unmapped-197（2026-09-29-decision-route-vocab）否决——同窗词片按序截断=抽签，本次方案全走查询侧无复潮冲突。

## D-unmapped-492@v1 实现方案=B 新增独立正文兜底函数
状态：implemented
变更：2026-11-06-knowledge-body-recall
原编号：D-004@v1
锚点：未记录
最近确认：8758175eb0c52cc5318e1f62279ed9ea43fc8348
理由：用户于 brainstorm Step 4 选择「B 新增独立函数」：fallbackByQueryShingles 原样保留（decisions 专用零改动）；新增 fallbackByBodyShingles 承接 INDEX 引用的普通知识文件 ## 段落正文语料（复用已导出的 queryShingles 与窗判定）；matchKnowledgeHybrid 编排两处接线——路由命中后并联 body 兜底去重合并（不并联向量，保零网络契约）、零命中链在 decisions 回退后补跑 body 兜底。
故障面：两兜底函数并存的一致性维护（窗参数若日后分叉需同步）；并联分支去重逻辑错误可能重复注入同条目
退役判据：若后续统一为单一兜底通道（A 形态复潮且成立），本函数可并入

## D-unmapped-493@v1 落选——A 扩展现有回退函数为统一通道
状态：rejected
变更：2026-11-06-knowledge-body-recall
原编号：D-005@v1
锚点：未记录
最近确认：8758175eb0c52cc5318e1f62279ed9ea43fc8348
理由：落选。
否决理由：fallbackByQueryShingles 是 2026-09-29-decision-route-vocab 刚落地机制且被 search/digest/门条目行三面消费——语料参数化使其职责膨胀，decisions 的 decisionHits 结构与普通段落锚点 entries 混合，回归波及既有 decisions 通道行为（用户裁定弃）。
复潮条件：decisions 通道消费面收敛为单一形态（decisionHits 与 entries 结构统一），或函数重构后三面消费有独立回归测试覆盖时。

## D-unmapped-494@v1 落选——C 预建正文词片索引（物化）
状态：rejected
变更：2026-11-06-knowledge-body-recall
原编号：D-006@v1
锚点：未记录
最近确认：8758175eb0c52cc5318e1f62279ed9ea43fc8348
理由：落选。
否决理由：引入索引同步/失效管理（知识文件改动→索引漂移，属本仓「双写必漂移」坑家族新成员）+ 新运行时产物与生命周期；而实时扫描语料仅 ~10 文件几十 ms，性能前提不成立——纯增复杂度零收益（用户裁定弃）。
复潮条件：知识库规模增长到实时扫描进入秒级（如百级文件）且检索频次高到成为热路径时。

## D-unmapped-495@v1 增量 scan 与既有 scan-refresh 的职责边界
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-001@v1
锚点：stages/scan.js
最近确认：c2191f4e
理由：两者互补不互替。scan-refresh＝引用级定点修补（staleRefs 命中的 file:line 过期陈述，agent 手术式编辑，检出极限=只查带引用论断，src/scan-refresh.js:24-25）；增量 scan＝模块级重生成（变化文件经 module-map 归属到模块，受影响模块的模块卡+映射增量重写，子代理并行生成，复用 stages/scan.js 的子代理范式）。增量 scan 解决 refresh 检出极限外的「无引用论断/结构性变化」，不替代 refresh 的轻量定点修补场景。
故障面：两套增量机制并存可能让用户困惑选哪个——命令输出需互相指引（增量 scan 触发软门时建议 refresh，反之亦然）。
退役判据：若 refresh 使用率趋零（增量 scan 覆盖其场景），可考虑合并。

## D-unmapped-496@v1 降级链——CodeGraph 缺失时零回归回退全量
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-002@v1
锚点：init/index.state
最近确认：c2191f4e
理由：用户任务书明确：绝不因索引缺失阻断 scan——探测失败（命令不存在/未 init/index.state!=complete/超时）自动回退现行全量 scan，行为与现行版本完全一致（零行为回归）。降级要留痕（警告行说明回退原因），不静默。

## D-unmapped-497@v1 入口形态——方案 A 缺省自动增量判定
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-003@v1
锚点：未记录
最近确认：c2191f4e
理由：用户选方案 A（2026-11-14 对话轮「A」）：`sillyspec run scan` 启动时 CLI 秒级探测（codegraph status + git diff 基线聚合 → 增量计划），可行则自动走增量路径（受影响模块清单/篇章跳过集/unmapped/对账报告注入既有 11 步编排），不可行自动回退现行全量（警告留痕）。`--incremental` 显式请求增量（不可行时警告后回退）、`--force-rescan` 语义不变。理由：任务书动机是「贵→不跑→腐烂」循环，缺省自动同时断掉「贵」与「不跑」两环；降级链（D-002）与缺省路径天然同构；判定不确定时保守回全量控制误判半径。
故障面：同命令双路径的可预期性下降——输出必须明示走了哪条路径与原因，否则用户无法判断「这次为什么快/慢」。
退役判据：若自动判定误判率实测过高（漏更模块），翻缺省值回方案 B 形态（显式 flag）。

## D-unmapped-498@v1 方案 B（缺省全量 + --incremental 显式触发）落选
状态：rejected
变更：2026-11-14-scan-incremental
原编号：D-004@v1
锚点：未记录
最近确认：c2191f4e
理由：落选。
否决理由：不解决采用率——用户已不常跑 scan，新 flag 只治「跑了贵」不治「不跑」，腐烂循环另一半仍在；且 C1 要求探测失败静默回退全量，显式 flag 的「显式失败」意义被架空。
复潮条件：自动增量误判率实测过高需要用户显式控制时，或存量用户对缺省行为变化反弹强烈时。

## D-unmapped-499@v1 增量路径的 worktree-guard 握手（Grill P0-1 修复）
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-006@v1
锚点：未记录
文件：src/hooks/worktree-guard.js, src/run/stage.js
最近确认：c2191f4e
理由：增量模式写自己的 guard 握手：mode='scan-incremental' + incrementalDocs 白名单（=计划 guardDocs：docsToRegenerate+受影响模块卡+_module-map.yaml+_module-map-audit.md+_facts.md）+ docHashes（哈希在手才放行，refresh D-007 同构 fail-closed）+ sourceCommit。worktree-guard 新增 mode 分支：白名单内放行、白名单外照常拦截——guard 转为「未受影响面零触碰」的执行保护机制。
故障面：guardDocs 与实际重生成面不一致 → 子代理被拦（fail-closed 方向）或越界放行（docHashes 哈希校验兜底）。
退役判据：scan 覆盖保护机制整体重构时。

## D-unmapped-500@v1 探测落点=scan 命令启动入口层，三档统一生效（Grill P1-1 修复）
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-007@v1
锚点：src/run/stage.js
文件：src/run/scan-profile.js, src/run/stage.js
最近确认：c2191f4e
理由：探测+计划在 scan 命令启动入口层（src/run/stage.js scan 启动段，写 guard 同段）执行，quick/standard/deep 三档统一；quick 深度文档例外回退全量（受影响文档含 scan_depth:quick → mode:'full'，与 refresh quick-depth 硬门同语义）。

## D-unmapped-501@v1 .sillyspec-codegraph 索引目录隔离（Grill P1-2 修复）
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-008@v1
锚点：src/scan-refresh.js:48
文件：.gitignore, src/run/scan-profile.js
最近确认：c2191f4e
理由：三层隔离：①scan-incremental.js 定义单点排除常量（skipDirs 同源集合+'.sillyspec-codegraph/'）供对账与变化集过滤共用；②探测发现索引目录存在但未进 .gitignore → warnings 提示建议登记（不自动改写用户 .gitignore）；③本仓 dogfood 自身 .gitignore 补登记一行。CODEGRAPH_DIR 不改落 .sillyspec/ 下（其只接受项目根单段目录名，基础设施约束）。

## D-unmapped-502@v1 增量模式豁免「生成模块卡片」conditionalWait（Grill P1-3 修复）
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-009@v1
锚点：未记录
最近确认：c2191f4e
理由：增量模式下豁免该等待：授权载体=增量计划本身（D-003 缺省自动判定的用户授权 + 启动时路径判定输出明示重生成面）。未受影响模块卡不在重生成面、天然无覆盖风险；guard 白名单（D-006）为放行边界。非增量模式（含 --force-rescan）conditionalWait 行为原样。注入段显式压制「已存在则跳过」规则（对计划内受影响面不适用）。

## D-unmapped-503@v1 task-06 验收驱动的性能修复越卡边界（软门前置+探测缓存）
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-012@v1
锚点：未记录
文件：src/run/stage.js, src/scan-incremental.js
最近确认：c2191f4e
理由：我的判断（执行期裁决）：验收发现缺陷→修复→复验是验收任务的闭环产出，同变更 worktree 内可逆不推翻决策——作为 task-06 交付一并提交，verify-evidence.md 留痕。修复内容：①computeIncrementalPlan 软门 behind 轴前置到 git diff 之前（behind>200 非 force 直接回退省大 diff）；②stage.js 探测提循环外+listIndexFiles memoize 注入（多项目仓省 N-1 次 status/files 子进程）。
退役判据：软门阈值或 diff 口径变更时重估前置条件。

## D-unmapped-504@v1 unmapped 归属线索用目录邻居启发（零子进程），不用 codegraph query
状态：implemented
变更：2026-11-14-scan-incremental
原编号：D-010@v1
锚点：未记录
最近确认：c2191f4e
理由：我的判断（执行期裁决）：hint 改为目录邻居启发——unmapped 文件取其目录前缀，查同目录/父目录下已归属文件的模块 id（纯本地计算，零子进程零开销）；codegraph query 语义等价信息（文件→依赖边→模块）留待未来需要时按需引入。归属结论仍归 agent 判断（C3 不变）。
退役判据：秒级预算约束解除（如 hint 走后台异步）时可回到 query 方案。

## D-unmapped-505@v1 方案 C（scan-refresh 工单扩大版）落选
状态：rejected
变更：2026-11-14-scan-incremental
原编号：D-005@v1
锚点：未记录
最近确认：c2191f4e
理由：落选。
否决理由：违反任务书「只重新生成受影响模块的文档/模块卡」的重生成语义与验收标准 1 的产物 diff 对比口径；agent 定点编辑质量不可控（正是 refresh 检出极限困境），token 成本下降不显著。
复潮条件：子代理重生成范式在某仓不可用（如无子代理环境）而该仓需要增量维护文档时。

## D-unmapped-506@v1 收口实测门走分层门语义——必过面收窄到变更自身测试+直接依赖测试
状态：implemented
变更：2026-11-21-verify-gate-scope-speed
原编号：D-001@v1
锚点：未记录
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f
理由：用户选「收窄（分层门）」：收口必过门收窄到「变更自身测试＋直接依赖测试」；间接回归面（FR 回归层、枢纽扩散面）移出收口阻断，转后台或 pre-push 门——跑但不阻断，证据留痕。「亲自实测防作弊」亮点语义保留（收口内必过面仍真实执行），只切除间接回归面拖慢收口的缺陷面。
故障面：间接回归面移出阻断后，间接破坏发现时点后移——依赖「证据留痕不静默」纪律兜底；若留痕通道缺失或被忽略，间接回归失败将无人看到。
退役判据：若收口实测面收窄后评审/CI 层间接回归逃逸率显著上升（P0/P1 缺陷绕过收口），重审分层切线。

## D-unmapped-507@v1 验收口径=范围构成+时长护栏双验收
状态：implemented
变更：2026-11-21-verify-gate-scope-speed
原编号：D-002@v1
锚点：未记录
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f
理由：用户选「范围+时长双验收」：主指标=收口阻断面构成可审计（「本变更测试∪直接依赖测试」的披露行/ledger 可查证）；另加时长护栏——必过面超预算（可配置）自动转留痕不阻断＋loud 披露，防变更自身测试套件本身就慢的仓把 agent 卡死在收口。
故障面：时长护栏的降级通道可能被滥用为「跳过慢测试」——强制 loud 披露 + ledger 留痕 + 全量归 pre-push/CI 门兜底；若降级被静默化即退化。
退役判据：若降级通道使用率异常高（多数收口都在超预算降级）或降级后 pre-push 全量门频繁放行失败，重审护栏切线。

## D-unmapped-508@v1 间接回归面落点=只归 pre-push 门（不在收口跑）
状态：implemented
变更：2026-11-21-verify-gate-scope-speed
原编号：D-004@v1
锚点：未记录
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f
理由：用户选「只归 pre-push」：间接面不在收口执行、不做收口后台编排，全部归 pre-push 门承担（与 2026-10-23-fr-regress-default-off 用户裁决「默认不跑归 pre-push/CI 门」同口径延伸）。收口对间接面只做披露（面清单+归属去向），不执行。
故障面：收口到推送之间间接回归无执行窗口——收口披露必须显式标注「间接面未跑、归 pre-push」，防 agent 与用户误读为「全绿已验证」。

## D-unmapped-509@v1 分层门作为 dynamic 策略缺省行为，逃生阀回旧阻断面
状态：implemented
变更：2026-11-21-verify-gate-scope-speed
原编号：D-006@v1
锚点：未记录
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f
理由：用户选「收窄为缺省」：dynamic 策略（缺省策略）的收口阻断面缺省即「本变更测试∪直接依赖测试」；local.yaml 逃生阀键回旧行为（三源全阻断面，间接面回收口阻断）。符合「默认零配置可用+机制类调优键缺省即最优」配置哲学；缺省行为变化需迁移披露（版本 note/输出提示行）。

## D-unmapped-510@v1 收窄切线=方案A 枢纽分层（命中计数广度切线）
状态：implemented
变更：2026-11-21-verify-gate-scope-speed
原编号：D-007@v1
锚点：未记录
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f
理由：用户选方案 A「枢纽分层」：import 依赖面按引用广度分层——被命中的变更源文件中，命中测试数 > 既有 hub 阈值（DEPS_SYMBOL_NARROW_HUB_MIN，语言无关命中计数）的枢纽源带来的测试=间接回归面（收口只披露+归 pre-push）；非枢纽命中+本变更测试=收口阻断面。时长护栏（D-002）套阻断面执行外层。JS/TS 不做符号级精细化（枢纽面整体出阻断），精细化留后续。C 的兜底价值由时长护栏承接，不为兜底牺牲切线语义。
故障面：hub 阈值是硬切线——命中数在阈值两侧横跳的文件两轮收口切线不稳（抖动面）；枢纽测试移出阻断后枢纽行为破坏延迟到 pre-push 才发现。
退役判据：若枢纽切线后 pre-push 间接面失败率显著高于阻断面（切线失准信号），或小仓/中仓普遍无 hub 导致收益趋零，重审阈值或切线形态。

## D-unmapped-511@v1 落选——方案B 紧度分层（rejected 防复潮）
状态：rejected
变更：2026-11-21-verify-gate-scope-speed
原编号：D-008@v1
锚点：未记录
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f
理由：落选：namedImportEvidence 符号命中=直接阻断、纯字符串路径命中=间接 pre-push 的证据强度切线。
否决理由：Python 等无符号信息语言整体回落全归直接 → 面不变 → 重灾仓（多语言混合仓，D-003 第一优先实证场景）零收益，方案对主痛点失效。
复潮条件：Python/泛语言符号提取适配器落地且全语言覆盖（无符号回落不再退化）后可重议。

## D-unmapped-512@v1 落选——方案C 预算分层与 A+C 融合（rejected 防复潮）
状态：rejected
变更：2026-11-21-verify-gate-scope-speed
原编号：D-009@v1
锚点：未记录
最近确认：436ef561f9c73ba4285ab0988af33076ba50dc5f
理由：落选：①方案 C（①+③ 整体套规模帽、超帽按字母序弃置归 pre-push）；②A+C 融合（枢纽切线+整体规模帽双保险）。
否决理由：切线任意（字母序≠依赖语义——第 31 个文件被弃不是因为不依赖而是字母序靠后），与 C1「阻断面=直接依赖」名实不符；同一变更在不同仓切线结果不可预期；A+C 融合叠加两套切线机制面最大、披露最复杂，且兜底价值已被时长护栏（D-002）承接。
复潮条件：枢纽切线在实证中被证明无法给出确定上界（如无 hub 大仓面仍失控）且时长护栏降级通道使用率过高时，可重议规模帽兜底。

## D-unmapped-513@v1 verify.mode 开关随阶段删除
状态：implemented
变更：2026-11-26-verify-stage-retire
原编号：D-002@v1
锚点：未记录
最近确认：3bfdbd8c
理由：上一变更引入的 `verify.mode: skip` 仓级开关在阶段删除后如何处置？
故障面：存量 local.yaml 残留 verify.mode 键——无消费者读到忽略，零故障面。
退役判据：若后续 archive 前置门需要仓级开关，按新键重新设计（不复用本键语义）。

## D-unmapped-514@v1 发版延后与后续改进合并
状态：implemented
变更：2026-11-26-verify-stage-retire
原编号：D-003@v1
锚点：未记录
最近确认：3bfdbd8c
理由：删除 verify 阶段（完整流程五阶段→四阶段）是否立即发 npm 版本？

## D-unmapped-515@v1 在途 verify 变更走 legacy 完成路径
状态：implemented
变更：2026-11-26-verify-stage-retire
原编号：D-004@v1
锚点：未记录
最近确认：3bfdbd8c
理由：升级时进度库停在 verify 阶段的在途变更（完整流程用户）怎么兼容？

## D-unmapped-516@v1 机器门内嵌 archive 首步（方案A）
状态：implemented
变更：2026-11-26-verify-stage-retire
原编号：D-005@v1
锚点：未记录
最近确认：3bfdbd8c
理由：机器门（测试实测+PID 回收）挂载架构选哪种？
故障面：noAI 步执行异常（runner 挂起/超时）——沿用 verify-quality-scan 既有超时与指纹落盘机制，失败不盖 completed 可重入。
退役判据：若 pre-push/CI 需要脱离阶段机独立调用收口门（见 D-006 复潮条件），本内嵌形态升级为命令门。

## D-unmapped-517@v1 --done 尾接下一步渲染（方案 A）
状态：implemented
变更：2026-11-27-cli-roundtrip-merge
原编号：D-001@v1
锚点：未记录
最近确认：c74c2fee8dcb641170ebd30f35398a36a75c9b56
理由：--done 合并的技术形态？
故障面：--done 输出过长时下一步 prompt 被截断（CLI 输出截断上限需检查）；agent 侧旧会话不认识尾接段可能忽略。

## D-unmapped-518@v1 实证修正：--done 尾接机制已存在，代码改动降级为 prompt 引导
状态：implemented
变更：2026-11-27-cli-roundtrip-merge
原编号：D-004@v1
锚点：src/run/complete.js:1021
最近确认：c74c2fee8dcb641170ebd30f35398a36a75c9b56
理由：平台日志核验发现 src/run/complete.js:1021 的 printNext 分支早已在同一次 stdout 里 outputStep 渲染下一步（fire-equipment run 的 tool_result 样本：Step 2/8 完成后直接跟 step 3/8 的完整 prompt）。D-001 的「每步两次调用」前提不成立——多余调用是 agent 习惯性重复 run <stage>。

## D-unmapped-519@v1 本仓 dogfood 存量保留+新增不入库——.gitignore 加行吃狗粮
状态：implemented
变更：2026-11-27-changes-dir-platform-default
原编号：D-002@v1
锚点：.gitignore（本仓切换行）+ design.md##Phase 4
最近确认：f9086f027c622b68172f5961ce3a5f6930412512
理由：存量保留+新增不入库。本仓 .gitignore 加 `.sillyspec/changes/`——gitignore 对已跟踪文件无效，13227 个存量继续跟踪；新变更目录不再入库。本仓真实切换到新默认（dogfood）。

## D-unmapped-520@v2 跟踪声明走 local.yaml 显式配置，init 模板同步写 .gitignore
状态：implemented
变更：2026-11-27-changes-dir-platform-default
原编号：D-003@v2
锚点：未记录
文件：.gitignore, src/flow.js, src/run/complete-handlers.js
最近确认：f9086f027c622b68172f5961ce3a5f6930412512
理由：我的判断：local.yaml 显式配置项（变更文档 git 跟踪策略，枚举 `changes.doc_tracking`，缺省 platform=不入库，词汇对齐 D-004@v2）作为 CLI 行为真源；init 模板同步往项目 .gitignore 写忽略行（文件事实与配置声明一致）。理由：①收口落库 epilogue（src/flow.js:3285 调 renderArchiveLandingEpilogue，src/run/complete-handlers.js:949 computeArchiveLanding）在「不入库」仓里若继续按未落库打 🚨+commit 命令就是常驻噪音，需要稳定的行为分支真源；②git check-ignore 纯探测对「存量保留+新增不入库」形态（D-002）有歧义——已跟踪存量与新 ignore 并存，探测结果不能表达「用户选择跟踪」语义；③对齐知识库 conventions「门禁/定价类输入必须项目声明」口径（local.yaml gitignore 当共享价目表已被 D-008@2026-11-14-scan-incremental 否决过的是「把声明塞 gitignore 当配置」——本条正相反：声明进 local.yaml，gitignore 只是 init 的机械副产物）。
supersedes：D-003@v1（布尔词汇升版为枚举词汇，机制核心——显式声明优于运行时探测——不变）
故障面：local.yaml 未升级的存量仓（配置缺省=platform）在升级后收口 epilogue 从「🚨+commit 命令」变为两段式形态——已依赖该提示做归档提交的存量用户习惯被改变，需 doctor/文档给迁移指引（显式声明 repo 恢复原行为）
退役判据：若平台侧后续把「文档版本历史」建成一级能力且 spec-pull 一键化闭环，枚举词汇需随平台策略词汇（platform-native/repo-native 类）二次对齐时重议

## D-unmapped-521@v2 配置形态定为策略枚举 changes.doc_tracking（默认 platform），归档链 changes/ 面暂存随枚举分支、knowledge/docs 面解耦
状态：implemented
变更：2026-11-27-changes-dir-platform-default
原编号：D-004@v2
锚点：src/flow.js:3083（epilogue 分支点）+ src/config-schema.js:45（LOCAL_YAML_SCHEMA）
最近确认：f9086f027c622b68172f5961ce3a5f6930412512
理由：方案 B。local.yaml 新增 `changes.doc_tracking` 枚举三值：`platform`（**默认**——变更文档权威在平台，不入库；未接平台时行为退化为不入库+收口提示注明仅本机）| `never`（不入库，单机自担）| `repo`（现状行为：随 git 跟踪、随提交入库）。CLI 归档链/收口 epilogue/doctor 按枚举值分支；init 建仓写 .gitignore 忽略行 + local.yaml 默认值。**默认值=platform 是我的判断**（用户选定枚举形态、未显式答默认值，可否决）：平台用户零配置即正确；单机用户默认满足「不放 git」（C3）；想入库的用户显式改 repo。存量仓缺省 platform 导致 epilogue 形态翻转（🚨 消失），由 doctor 迁移指引缓解。
supersedes：D-004@v1（Design Grill 独立评审 fail 后补齐归档链分支语义：complete-handlers.js:648/:704 的 changes/ 面 git add 在非 repo 值下跳过；:661/:675/:721 knowledge/docs 面 add 与枚举解耦保留、落库出口由 epilogue knowledge 面指引承担——修复「暂存面无限累积无出口」）
故障面：平台侧变更定稿的策略词汇若与 platform|never|repo 不一致，映射改名波及 CLI 配置面、文档与存量用户 local.yaml
退役判据：平台侧变更定稿策略词汇后若分歧，在平台变更或本变更 D-004@v2 统一改名并给 local.yaml 兼容读

## D-unmapped-522@v1 否决布尔最小面方案（前方案 A）
状态：rejected
变更：2026-11-27-changes-dir-platform-default
原编号：D-005@v1
锚点：未记录
最近确认：f9086f027c622b68172f5961ce3a5f6930412512
理由：否决方案 A（布尔 `changes.git_tracking` 最小面，用户选定方案 B）
否决理由：布尔表达力不足——平台侧另立变更定稿后仍需二次演进为枚举，两次改配置面+两轮文档+两轮存量迁移指引，总成本高于一次枚举到位
复潮条件：平台侧变更无法定稿策略词汇（分歧持续）需要先解耦落地时，可降级回布尔形态并事后升级

## D-unmapped-523@v1 完整流程 archive 未挂 ui_visual_gate error 门——登记遗留不补机制
状态：implemented
变更：2026-11-29-verify-retire-residual-sweep
原编号：D-004@v1
锚点：未记录
最近确认：55e964786f03de811efb9307f35e332ee29aec1b
理由：`runUiVisualProbe` 现只在轻量道 flow done 按 `ui_visual_gate` 执法；完整流程 archive 路径**没有**挂 error 门（verify 退役时该门随阶段丢失）。execute --done 侧仅 `uiEvidenceExecuteAdvisory` warn 级提示。

## D-unmapped-524@v1 docs/prompt md 镜像非自动生成（工具缺陷登记）
状态：implemented
变更：2026-11-29-verify-retire-residual-sweep
原编号：D-005@v1
锚点：docs/prompt/_extract.mjs
最近确认：55e964786f03de811efb9307f35e332ee29aec1b
理由：CLAUDE.md「提示词文档同步」称 `node docs/prompt/_extract.mjs` 一键再生 md 镜像，但实际脚本只产 `_extracted.json`，`docs/prompt/<stage>.md` 需手工同步；长期漂移（如 execute.md 仍留「run verify」而 src 早已改 `run archive`）。

## D-unmapped-525@v1 方案 B（入口表机器态化 + 独立 flow accept 命令）落选
状态：rejected
变更：2026-11-29-flow-entry-table-acceptance
原编号：D-005@v1
锚点：未记录
最近确认：31e79185
理由：用户未选方案 B。
否决理由：违背 v2 轨「零机器态 Markup、文档即正文」设计初衷（ledger 为源 + 只读视图是走回头路）；agent 多学 flow entry add / flow accept 两条命令；ledger schema 膨胀；改动面约方案 A 的 1.6 倍；只读视图存在「agent 手改被下次渲染覆盖」的丢内容面。
复潮条件：管道表解析误拒收率实证过高（如 >5% 变更因表格写歪被拒且文案修复无效），或 draft ledger 已有同类结构化字段可零成本复用使改动面反转。

## D-unmapped-526@v1 A 只交付运行时能力事实
状态：implemented
变更：2026-12-14-runtime-capability-facts
原编号：D-001@v1
锚点：未记录
最近确认：5d6001ff4037744c47219754a51c146174bb7738
理由：沿用总体事实 v1，不做拆分判断、授权或建包。本轮止于 brainstorm。

## D-unmapped-527@v1 共用解析过程，增加诊断结果
状态：implemented
变更：2026-12-14-runtime-capability-facts
原编号：D-004@v1
锚点：未记录
文件：src/flow.js, src/run/prompt.js, src/stages/plan-postcheck.js
最近确认：5d6001ff4037744c47219754a51c146174bb7738
理由：用户答「复用解析过程，增加诊断，保持原接口兼容」，选方案一。沿用 src/stages/plan-postcheck.js:268 对外返回 Map 的接口，在同一解析路径提供未识别项及原因。共享只读模块交由 src/run/prompt.js 与 src/flow.js 消费。
故障面：中等，回归现有解析调用方。能定位丢失条目，须防止改动 Map 旧行为。
退役判据：若解析器无法保持兼容，或项目已有权威且与注册逻辑一致的完整校验结果，再评估外部校验。

## D-unmapped-528@v1 从外部校验配置，再对照现有解析结果
状态：rejected
变更：2026-12-14-runtime-capability-facts
原编号：D-005@v1
锚点：未记录
最近确认：5d6001ff4037744c47219754a51c146174bb7738
理由：按用户选择，方案二未采用。
否决理由：初期隔离性好，成本中等。两种解析语义不一致会频繁给出未知，后续需要维护对照规则。
复潮条件：若解析器无法保持兼容，或项目已有权威且与注册逻辑一致的完整校验结果，再评估外部校验。

## D-unmapped-529@v1 代勾面 fail-closed：归属分不清（null）不勾，与 patch 冻结面保守 own 方向相反
状态：implemented
变更：2026-12-15-autotick-change-attribution
原编号：D-001@v1
锚点：src/foreign-declared.js
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989
理由：不勾并诊断。冻结面多算一个文件只是补丁变大；代勾面错勾一格是假完成。foreign-declared.js 作者补判（ownAuthors）不引入代勾面：本仓多会话共用同一 git 身份，作者集无区分力且其保守 own 方向与代勾相反。

## D-unmapped-530@v1 证据口径统一为结构化配对标记 (<变更名> task-NN)，散文段外 token 不计
状态：implemented
变更：2026-12-15-autotick-change-attribution
原编号：D-002@v1
锚点：src/foreign-declared.js
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989
理由：括号段内「变更名精确等于当前变更 ∧ token」共现，或无名段且该提交触及且仅触及当前变更目录；段外 token（「后续 task-02 待实现」）一律不计，不枚举否定关键词猜语义。修订 FR-skills-docs-008（subject 行收敛）与 flow 2026-09-25 全文校准为「配对段」。哨兵无 changeName 的调用保持旧语义（无法归属不做归属判定）。用户约束 4（2026-12-15 批准卡）。

## D-unmapped-531@v1 reopen 轮次锚走 stages 表 reopen_head 列（schema 迁移），不进平台同步载荷
状态：implemented
变更：2026-12-15-autotick-change-attribution
原编号：D-003@v1
锚点：src/db.js
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989
理由：stages 表固定列（progress.js SELECT/UPSERT 显式列清单），stageData 加属性不落库。db.js _migrateAddColumn 幂等迁移 reopen_head TEXT，read 映射 + _write UPSERT 读写。serializeForSync 不带该列（平台 pydantic 未知字段风险）→ pull import 重建后已 reopen 变更锚丢失 → 停止代勾 + 诊断（不降级）。用户约束 1（2026-12-15 批准卡）。

## D-unmapped-532@v1 已 reopen 但轮次锚失效 → 停止自动勾选，禁止降级到更早基线
状态：implemented
变更：2026-12-15-autotick-change-attribution
原编号：D-004@v1
锚点：src/run/complete.js
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989
理由：不扫不勾 + 诊断指向人工 task tick。降级到 meta/flow-state 基线会让旧轮次提交重新进入窗口、复勾新轮次任务——正是要防的假完成。未 reopen（revision=0）才走基线锚。用户约束 1。

## D-unmapped-533@v1 哨兵：归属不明提交不得单独为已勾任务背书，review 通道补足
状态：implemented
变更：2026-12-15-autotick-change-attribution
原编号：D-005@v1
锚点：src/sentinel-assertions.js
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989
理由：不计入提交 token 证据（退役 commitAttributableTo 的「未点名变更名兼容放行」）；execute-runs per-task review.json 与变更目录 review.json 文本通道维持为独立证据可补足；缺证据拒收并点名归属不明提交 + 恢复路径（带变更名重提交 / task tick --evidence / review write）。存量兼容：无 changeName 调用旧语义不变。用户约束 3。

## D-unmapped-534@v1 配对协议=段首变更名紧随 token 列表；(task-01 变更名) 不在协议内不计
状态：implemented
变更：2026-12-15-autotick-task-identity-hardening
原编号：D-001@v1
锚点：src/sentinel-assertions.js
最近确认：513222002ac176733cc5848517c0a02a7be4c145
理由：只有「段首变更名（允许空白/thin 前缀）紧随的 token 列表」：<变更名><分隔符⁺>task-NN(<分隔符⁺>task-MM)*，分隔符仅空白与连写符，列表遇非 token 字符即终止。段内其余自然语言提及（「后续 task-01 待实现」）不计——靠结构不靠否定关键词。token 在前名字在后 (task-01 变更名) 不在 task tick 模板与提交规范内，自本轮起不计（上轮曾宽松接受，依法收紧）。用户约束 3/4/7（2026-12-15 派单）。

## D-unmapped-535@v1 上轮 reopen_head 迁移漏 bump schema 戳——存量库从未加列；本轮 8→9 补修并先解锁后立项
状态：implemented
变更：2026-12-15-autotick-task-identity-hardening
原编号：D-002@v1
锚点：src/db.js
最近确认：513222002ac176733cc5848517c0a02a7be4c145
理由：db.js init() 按 .schema-version 戳决定是否跑 _createSchema（含 _migrateAddColumn），上轮加列未 bump DB_SCHEMA_VERSION → 戳匹配跳过 → 本仓主库至今无列（PRAGMA 实证）；临时测试库走 _freshCreate 必跑 schema 所以上轮全绿未暴露。按 db.js 头注约定 bump 8→9 为正解。该修复是流程前置阻塞，先最小解锁（一行 bump）再立项，纳入本变更范围登记并补 PRAGMA 用例。教训：加列必 bump，且测试面须含存量库迁移场景。

## D-unmapped-536@v1 代勾任务行定位复用 task-tick.js tickTasksMd，不在 complete/flow 各写正则
状态：implemented
变更：2026-12-15-autotick-task-identity-hardening
原编号：D-003@v1
锚点：src/task-tick.js
最近确认：513222002ac176733cc5848517c0a02a7be4c145
理由：复用 task tick 命令的生产解析器 tickTasksMd（围栏感知、] task-NN: 紧邻精确、行内只动 checkbox 字符、CRLF 保留、幂等 already）——删除「行内任意位置含 task-NN」正则。替代（各写一个 checkbox 紧邻 id 正则）是双写必漂移，否决。

## D-unmapped-537@v1 右边界字符类与左边界对称（A-Za-z0-9_-），不纳入 '.'——task-01.md 文件引用形态待用户裁决
状态：implemented
变更：2026-12-15-autotick-token-right-boundary
原编号：D-001@v1
锚点：src/foreign-declared.js
最近确认：e331e2406df2fc204495af714289dfcad6c5eba8
理由：与左边界同字符类 A-Za-z0-9_-（字母/数字/下划线/连字符），单一源常量 TASK_TOKEN_BOUNDARY_CLASS 两边派生。用户复验报告的 task-01-extra/_test/a 三类全覆盖。'.' 不纳入：保持对称且用户未报告；代价是 task-01.md（文件引用）仍识别为 task-01——纳入则英文句末 task-01. 漏识别（安全方向）。本轮不擅自扩，汇报提请裁决。判集行锚同步加冒号紧邻（与 task-tick TASK_ROW_RE 同口径）。

## D-unmapped-538@v1 B 承担交付边界评估、专属确认绑定与动态复评
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-001@v1
锚点：未记录
最近确认：c313d473
理由：承接总体方案一、总体计划及本轮用户指示。消费 A 的事实 v1，管理原始交付清单、逐项去向、单包或拆分建议、专属确认绑定及 plan/execute 动态复评；严格对齐 C 的 approveDelivery、独立批准回执字段与规范化 SHA-256 摘要规则。不创建子包、不维护进度、不代用户批准、不擅自升厚。本轮止于 brainstorm。

## D-unmapped-539@v1 独立交付账本与 B/C 单一写者隔离，重点覆盖两类漏触发场景
状态：implemented
变更：2026-12-14-delivery-boundary-review
原编号：D-004@v1
锚点：NEW:src/delivery-canonical.js
文件：src/delivery-canonical.js
最近确认：c313d473
理由：用户确认方案一并补充四项约束：单目标按需零落盘；多目标/取舍/拒拆全量映射/动态复评落独立 `delivery-boundary.json`（B 唯一写者）；新增 `NEW:src/delivery-canonical.js` 作为 B 与 C 同源规范化校验及 SHA-256 摘要内核；`master.json` 仅承载已批准待应用（pending）与正式生效（active）父子关系并由 C 契约单点受锁写入，独立批准回执仅作授权凭据，确保未批准草案、拒拆映射与正式生效关系严格物理隔离；重点覆盖「AI 口头建议拆分却未形成提案」和「直接缩减原始交付范围」两类漏触发场景（结构可证伪面硬拦 + 纯语义面由回放与真实 Agent 回归矩阵覆盖）。
故障面：中等。确认拆分提交点跨 `delivery-boundary.json` 与 C 契约 `master.json` `pending`/批准回执存在写中断窗口，须严格按「先登记 pending、再落独立回执、全成才报已批」并按回执与 `pending` 摘要核对恢复，无 C 接入时明确保持 `pending_c_apply` 不谎报建包。
退役判据：若未来 C 不再以 `master.json` 存在性及缺损分类作为父包门禁且拒拆单变更无需结构化留档，再重评单文件收敛。

## D-unmapped-540@v1 将 B 的交付基线与复评草案并入 master.json 扩展段
状态：rejected
变更：2026-12-14-delivery-boundary-review
原编号：D-005@v1
锚点：未记录
最近确认：c313d473
理由：按用户选择，方案二未采用。
否决理由：强耦合 C 的核心文件 `master.json` 及其关联写锁与缺损分类；未批准草案与拒拆单变更提前生成 `master.json` 会扩大分支复杂度并引入草案写异常波及已生效 `active` 关系的风险，破坏 B/C 独立开发与独立回退边界。
复潮条件：若未来 C 改用独立关系索引且不再依赖 `master.json` 存在性做父包缺损阻断，同时 B/C 合并为单一生命周期模块时，可重新评估单文件收敛。

## D-unmapped-541@v1 批准后自动建包，子包独立推进
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-001@v1
锚点：未记录
最近确认：e4564e5d
理由：承接总体方案一及总体计划。消费 B 的批准清单，末步自动应用；父包等待必需交付，子包可独立选道和收口。本轮仅做 brainstorm。

## D-unmapped-542@v1 复用独立保存的批准回执作为识别依据
状态：implemented
变更：2026-12-14-master-lifecycle
原编号：D-004@v1
锚点：未记录
最近确认：e4564e5d
理由：用户答「按你建议」，选方案一。沿用 B 的批准接口，在父目录独立保存绑定问题、父 ID、修订和摘要的批准凭据。C 以此判定应有清单；只有凭据而缺清单时，核实申请或恢复，禁止自动绕过。
故障面：中等，需让回执和父变更共同保留到归档。清单缺失时可区分待应用与需核实；回执也丢失时依靠其他可信记录提示核实。
退役判据：若批准凭据必须提前清除或不能随父包恢复，重议专用标记。

## D-unmapped-543@v1 增加专用的父包身份标记
状态：rejected
变更：2026-12-14-master-lifecycle
原编号：D-005@v1
锚点：未记录
最近确认：e4564e5d
理由：按用户选择，方案二未采用。
否决理由：高，多一个文件和写入时序，回执与标记不一致需修复。好处是可独立于回执保留周期识别父包。
复潮条件：若批准凭据必须提前清除或不能随父包恢复，重议专用标记。

## D-unmapped-544@v1 本轮停在总体拆分确认
状态：implemented
变更：2026-12-14-capability-trigger-master-governance
原编号：D-001@v1
锚点：src/stages/brainstorm.js:217
最近确认：51c94b18
理由：按完整流程先做 brainstorm，评估需求自身是否适用 MASTER。若需拆分，先提供总纲和子变更方案供用户确认，不进入 plan。

## D-unmapped-545@v1 区分工具支持、项目配置与当次可执行性
状态：implemented
变更：2026-12-14-capability-trigger-master-governance
原编号：D-002@v1
锚点：src/stages/plan-postcheck.js:268
最近确认：51c94b18
理由：我的判断：不能。注册信息可以早读，执行上下文依赖后续计划。执行前提未核验时须报告未知，避免用猜测缩减需求。

## D-unmapped-546@v1 交付判断与规模路由分开
状态：implemented
变更：2026-12-14-capability-trigger-master-governance
原编号：D-003@v1
锚点：src/stages/brainstorm.js:125
最近确认：51c94b18
理由：承接用户选定的上一轮方案。先核对原始交付承诺及去向，再确定本次范围。AI 负责语义判断，CLI 按可证伪的结构矛盾进行校验。跨仓、Wave、批量和 MASTER 可以组合。

## D-unmapped-547@v1 当前变更承载总体，按独立交付边界拆成三包
状态：implemented
变更：2026-12-14-capability-trigger-master-governance
原编号：D-004@v1
锚点：未记录
最近确认：51c94b18
理由：用户答「确认」。A 提供运行时能力事实，B 管交付边界判断及复评，C 管 MASTER 生命周期。各包贡献真实场景回归，总体联合验收。
故障面：跨包版本不同步可能使旧确认误用于新清单。
退役判据：若独立交付和恢复不再需要，经范围复评后重新决策。

## D-unmapped-548@v1 由流程在批准版本上自动建包
状态：implemented
变更：2026-12-14-capability-trigger-master-governance
原编号：D-005@v1
锚点：未记录
最近确认：51c94b18
理由：用户选择方案一。按所选方案，brainstorm 末步核对批准的清单版本后自动建包，避免依赖 Agent 额外调用。中断时重试同一步只补缺。复评经批准后复用相同逻辑。
故障面：文件写入后、步骤提交前可能中断，重试须核验归属与版本。
退役判据：若建包需要脱离原流程的独立授权或执行环境，重新评估应用入口。

## D-unmapped-549@v1 不要求 Agent 单独调用建包命令
状态：rejected
变更：2026-12-14-capability-trigger-master-governance
原编号：D-006@v1
锚点：未记录
最近确认：51c94b18
理由：用户选择方案一，方案二落选。以下取舍依据 options.md 的比较。
否决理由：每次拆分多一次调用，漏调时必须拦截再补调，还要处理跨命令版本和恢复问题。
复潮条件：若建包必须由独立权限主体异步执行，或原流程无法承载可恢复写入，再评估独立入口。

## D-unmapped-550@v1 归属事实收敛到单一模块与单一快照（Change Ownership）
状态：implemented
变更：2026-12-18-shared-repo-change-ownership
原编号：D-001@v1
锚点：src/change-ownership.js
文件：src/change-ownership.js
最近确认：c548adb2
理由：新增 `src/change-ownership.js` 作为唯一归属计算入口，输出 `ChangeOwnership` 结构（文件级 + hunk 级）；六处消费者一律改读它（或其落盘快照），不再各自调 git status/diff/前缀过滤。既有提交归属（`foreign-declared.js` 的 own/foreign/ambiguous 三值）与声明面（design 清单、requirements 测试绑定、taskcard allowed_paths）作为证据源并入，不新造归属规则。
故障面：单一模块成为热点，性能或异常会波及六处；以缓存快照 + fail-closed（歧义不自动归属）控制。
退役判据：若最终 git 原生 hunk 归属能力足够覆盖（如 git 自带 per-author hunk 元数据），可收缩为薄适配层。

## D-unmapped-551@v1 「自己」的提交与声明口径复用 foreign-declared，不另立规则
状态：implemented
变更：2026-12-18-shared-repo-change-ownership
原编号：D-006@v1
锚点：未记录
最近确认：c548adb2
理由：我的判断——提交级三值切分沿用 `partitionCommitsByOwnership`/`isOwnByFacts`（标题/括号变更名、task token 配对、触及变更目录、作者补判），声明面沿用 design 文件变更清单（`parseFileChangeList`）、requirements 测试绑定（`extractRequirementBindings`/`testAnchorFile`）与 taskcard `allowed_paths`/`target_files`；`change-ownership` 只组合不改写这些规则，避免再造一套口径。
退役判据：提交归属协议升级（如平台统一签发提交归属元数据）时改为消费该元数据。

## D-unmapped-552@v1 方案选择——采用方案 A「集中归属快照 + 钩子自动写入声明」
状态：implemented
变更：2026-12-18-shared-repo-change-ownership
原编号：D-007@v1
锚点：未记录
最近确认：c548adb2
理由：用户选择方案 A（钩子自动声明）：新增集中式 `change-ownership` 快照同源产出文件+hunk 归属；复用既有 Pre/PostToolUse 钩子在写后记录本会话写入的 hunk 指纹（write-claims），解析命中即 own，否则 ambiguous；非钩子引擎诚实降级 ambiguous。不新增阻断门禁。
故障面：钩子未安装/非 Claude 引擎无声明时未提交 hunk 保持 ambiguous；blame 大文件性能风险以缓存与降级控制。
退役判据：宿主引擎提供官方会话级编辑事件或 git 原生 hunk 归属能力时，替换采集层。

## D-unmapped-553@v1 落选方案 B（显式 claim 命令）——否决
状态：rejected
变更：2026-12-18-shared-repo-change-ownership
原编号：D-008@v1
锚点：未记录
最近确认：c548adb2
理由：落选。方案 B 不改钩子、引擎无关，但依赖 agent 每次改完显式声明，漏声明即退化为 ambiguous，双会话并发验收场景仍可能分不清未提交 hunk，且增加操作摩擦。
否决理由：依赖自觉声明的漏报率与额外操作成本高于钩子自动记录的收益
复潮条件：若需覆盖无 Claude 钩子的引擎（Codex/OpenCode 等）且其写入事件无法统一采集，或必须脱离钩子环境运行时，可重议显式 claim 作为补充通道

## D-unmapped-554@v1 落选方案 C（纯提交级 blame、无快照无声明）——否决
状态：rejected
变更：2026-12-18-shared-repo-change-ownership
原编号：D-009@v1
锚点：未记录
最近确认：c548adb2
理由：落选。未提交并发改动一律 ambiguous，无法满足验收硬约束「同文件不同 hunk 能区分」，且六处消费面仍需各自即时重算。
否决理由：未提交并发场景不满足「同文件不同 hunk 能区分」验收（违反硬约束 C2）
复潮条件：若归属面不再覆盖未提交改动（如强制先提交后收口且交付面仅剩提交历史），或统一快照的维护成本超过按需重算时，可重议

## D-unmapped-555@v4 锚点精确三元匹配（禁止上下文单独迁移）与移除「声明面即 own」
状态：implemented
变更：2026-12-18-shared-repo-change-ownership
原编号：D-002@v4
锚点：未记录
最近确认：c548adb2
理由：① 锚点匹配改为**严格三元相等**：contentKey AND contextKey AND lineNo 全等才可命中；禁止单凭 contextKey 接受位置迁移（位置变化一律不匹配→保守 ambiguous）。`accept_dirty_gap` 签收锚点同样三元比较（异地重改重新进缺口）。② 自动认领证据收敛为：verified 唯一匹配 claim、可信独占 worktree、已提交且归属明确的 hunk、显式 `--freeze-dirty` 声明（explicit-declaration）；**声明面（design/allowed_paths/test 绑定）只限定候选/提升范围，不得单独作为 own 依据**——basis 枚举移除 declaration，未验证未提交 hunk 一律 ambiguous。③ ChangeOwnership hunks[].anchors 保持不变（含 contentKey/contextKey/lineNo/change）。
supersedes：D-002@v3
故障面：严格三元在行号漂移时退化为 ambiguous（保守不误认领）；T07/T25/T38 覆盖。
退役判据：若宿主提供稳定行 ID（不随编辑漂移）可替代行号锚。

## D-unmapped-556@v4 声明面不自动认领 + 写入期绑定 change + 提升跨进程原子锁
状态：implemented
变更：2026-12-18-shared-repo-change-ownership
原编号：D-003@v4
锚点：未记录
最近确认：c548adb2
理由：① 未提交 hunk 归属优先级改为：verified 且锚点三元唯一匹配的 claim → own(claim)；独占 worktree → own(exclusive-worktree)；无 → ambiguous(unknown)（删除 declaration 自动 own；声明面仅用于限定哪些 claims 可提升/哪些文件被关注）。② 写入期绑定 change：CLI 每次变更命令写入 `.runtime/state/session-pin-<claimSessionId>.json`（{change, at}），钩子 Pre/Post 读取该 pin 并把 `claim.change`（可为 null）写入 claim；resolver 仅在 claim.change===当前 change，或 claim.change===null 且该 path 在全部活跃变更中仅被当前 change 唯一声明时，才可把 claim 视为 own/可提升；若 path 有多个有效声明者且 claim.change 无法确定 → 一律 ambiguous（不得凭当前会话身份猜测）。③ `promoteSessionClaims` 必须持跨进程互斥锁（复用 delivery-lock 的 O_EXCL 短锁）：锁内重读账本、校验 claimId 未绑定他变更、写入 `promotedTo` 后原子落盘；两进程并发提升同一 claim 仅一个成功，另一个幂等跳过。④ 仅 verified claim 可提升；未 verified（skipped_unverified）永不进入提升账本。
supersedes：D-003@v3
故障面：无 pin 且有多个声明者时完全保守（claims 不被提升，hunk 归 ambiguous）；流程仍可继续。
退役判据：宿主在工具事件中直接提供当前变更上下文时可移除 session-pin。

## D-unmapped-557@v4 蒸馏凭证追加「写前态可信链」校验与物理写入点全量采集
状态：implemented
变更：2026-12-18-shared-repo-change-ownership
原编号：D-004@v4
锚点：未记录
最近确认：c548adb2
理由：① 凭证条目新增 `preStateTrusted` 判定：写前哈希等于 HEAD 版本（或新文件 beforeHash=null）→ true；写前哈希等于本变更台账中该路径上一条凭证的 afterHash（可信写入链）→ true；否则（写前已含归属不明修改）→ false，且该条目 MUST 不进入自动暂存/提交清单（仅保留修改并提示手工处理，按 hunk 或先行提交处理）；afterHash 与磁盘不一致同样排除。② 凭证改为在**实际物理写入点**采集，独立于业务返回的 written 列表：decision-distill.js / fr-index.js / flow-parity.js 在每次文件写入（含 INDEX 路由更新、关联域清理/改写、模块索引实际写入的 `.changelog.md` 或模块卡路径）通过共享 `withReceipt(path, writeFn, sink)` 记录真实路径的 beforeHash/afterHash；业务 written 仅用于日志。③ T37 覆盖同文件脏前置修改；T39 覆盖 INDEX/关联域/changelog 凭证完整性。
supersedes：D-004@v3
故障面：无差值基线（无 git）时 preStateTrusted 保守 false 或随 legacyFallback 旧逻辑；不误暂存。
退役判据：所有写入统一走带凭证的原子写助手并覆盖全写入面后可移除逐点 sink。

## D-unmapped-558@v1 新变更范围=对外部复现做独立验证，不在 main 重做实现（用户裁决方案 A）
状态：implemented
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-001@v1
锚点：.sillyspec/.runtime/logs/codex-merged-formB.log; .sillyspec/.runtime/logs/codex-merged-base.log; .sillyspec/changes/2026-12-18-master-integration-reliability/design.md##P0 返修（2026-12-20 r10）
最近确认：b20bccab
理由：用户裁决（2026-12-20，AskUserQuestion）：方案 A——新变更只做独立验证：在 r9 分支已提交代码上，把外部复现 4 场景（shared / revert-b-cancel / branchBaseWithoutEvidence / branchBaseBogusEvidence）写成真实 git 仓 E2E 反例测试，独立证明 D-040@v1 / D-041@v1 已覆盖；发现残余缺陷再按归属修。落选 B：按派单字面在 main 独立实现（重复实现 + 后续合并必冲突，r9 r10 部分需作废或调和）；落选 C：新变更 cherry-pick 收编 4 个 r10 提交（变更边界重组，需同步改 r9 design/tasks 引用）。

## D-unmapped-559@v1 r9 worktree 只读不接管；本变更测试基线 = 在自己分支 merge r9 分支已提交 HEAD；测试落独立新文件
状态：implemented
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-002@v1
锚点：git worktree list → .sillyspec/.runtime/worktrees/2026-12-18-master-integration-reliability @8b9a2d7b；用户答复「不确定，只读不接管」；r9 tasks.md task-53
最近确认：b20bccab
理由：我的判断（2026-12-20）：① 本变更零触碰 r9 worktree 工作区（不读不改其未提交文件，只读其已提交内容）；② 本变更 worktree 建成后在自己分支 git merge sillyspec/2026-12-18-master-integration-reliability（= 8b9a2d7b，仅含已提交内容）作为测试基线——merge 只发生在本变更分支；③ 归档顺序依赖 r9 变更先归档：本变更 archive 前 merge main，使基线部分 diff 归零、只剩本变更新增文件；④ 本变更不修改 task-53 在途触及的 4 个既有测试文件（master-branch-e2e / master-cli-branch / master-joint-merge-gate / worktree-target-apply .test.mjs），新测试一律落独立新文件，避免合并冲突。落选：cherry-pick 4 提交（与 merge 等价但丢合并语境、与 r9 后续提交脱钩）；等 r9 归档后再立项（外部复核闭环被拖延）。

## D-unmapped-560@v1 残余缺陷处置——E2E 反例在基线上红即停下对齐修复归属，不在本变更自行修 src
状态：implemented
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-003@v1
锚点：r9 worktree 未提交 diff：src/worktree-target-apply.js classifyFormBReuse({…extraPaths})；r9 tasks.md task-53
最近确认：b20bccab
理由：我的判断（2026-12-20）：反例测试先红后绿——在基线上红时不在本变更自行修 src，带复现日志（.sillyspec/.runtime/logs/r10x-*.log）停下向用户对齐修复归属（本变更修 / 归 r9 task-53 / 另立变更），按裁决执行；绿则本变更只含测试与文档。防止与 task-53 在途返修重复或冲突。

## D-unmapped-561@v1 独立验证形态=黑盒真实 CLI E2E 反例矩阵（真实写者、独立新文件、零 src）
状态：implemented
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-004@v1
锚点：2026-12-18-master-integration-reliability/design.md:640（P0-1 根因：测试手造 binding.base → 与生产契约分叉）; test/_master-e2e-harness.mjs; worktree test/master-branch-e2e.test.mjs:1379（r10 E2E 先例）
最近确认：b20bccab
理由：用户选定（2026-12-20，AskUserQuestion）：方案 A——独立新文件 test/master-r10-external-repro.test.mjs（可含 _master-r10-harness.mjs 复用既有 _master-e2e-harness.mjs）：临时真实 git 仓 + 真实 CLI 子进程（node src/index.js master …）+ 真实 branch create 写者（禁止手造绑定/ownership——r9 design.md:640 教训：手造 binding.base 使测试与生产契约分叉）；矩阵 = 外部 4 场景（shared / revert-b-cancel / branchBaseWithoutEvidence / branchBaseBogusEvidence）+ 派生（revert-only 联验拦 / cancel-only / 兄弟 revert 后 A 真实 apply 落 V2 且 main==V2 / A 自身同内容正例仍 reused_content / --check-only 同报 / bootstrap evidence 缺失·不可解析·非默认分支祖先·文件面缺失 → 各码拒 / 真实写者正例放行）；断言用户可见行为（CLI 回执 ok/error 码、集成分支与 main 内容、归档门）；零 src 改动（残余 → D-003 停下对齐）。依据：外部复现本身即真实 CLI 链，黑盒+真实写者是唯一同构证明。

## D-unmapped-562@v1 落选：白盒模块级反例（直接 import applyToTargetBranch / verifyCurrentRoundIntegrated）
状态：rejected
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-005@v1
锚点：未记录
最近确认：b20bccab
理由：淘汰。
否决理由：违反硬约束 C3（派单要求真实 git 仓 E2E）：模块级直调函数不走 CLI 端到端，对外部复现的关键链「联验/合入/归档全放行」覆盖弱；且依赖 r9 task-53 在途重构中的内部形态（classifyFormBReuse 等新增/改签名），假红/假绿风险。
复潮条件：r9 task-53 收口、内部函数签名稳定后，如只需根因层快速回归（秒级），可作为黑盒矩阵的补充用例（非替代）。

## D-unmapped-563@v1 落选：方案 A + 独立可重跑复现脚本（与外部 codex-merged-*.log 同构 JSON 行）
状态：rejected
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-006@v1
锚点：未记录
最近确认：b20bccab
理由：淘汰。
否决理由：测试文件自身即重跑入口（node --test 输出可重定向落 logs 供对照），独立脚本增量价值不足以抵消多一份场景定义的维护面（脚本与测试漂移风险）；r9 先例脚本 r10-repro-formB.mjs 位于 .sillyspec/.runtime/ 不进 git，本质会话临时产物而非交付物。
复潮条件：外部复核方明确要求与 codex-merged-*.log 逐行同构的对照格式、且需脱离 node:test 单独分发时。

## D-unmapped-564@v1 P0-5（--check-only 同报 same_content_no_carrier）改为归档前复核项，不进基线矩阵（用户裁决）
状态：implemented
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-007@v1
锚点：git show 8b9a2d7b:src/worktree-target-apply.js 行级 grep（same_content_no_carrier 仅 :868/:878/:879；checkOnly 分支 :585 起；真实路径 :655 起）；r9 worktree task-53 未提交 diff classifyFormBReuse 注释
最近确认：b20bccab
理由：用户裁决（2026-12-20，AskUserQuestion）：归档前复核项——P0-5 不进基线矩阵（基线阶段不跑、不计入基线绿/红判定），本变更 archive 前 merge r9 分支（含 task-53 收口）后启用为正式用例并跑绿；零 src、不与 task-53 冲突。落选：本变更自补 --check-only 形态 B 分支（需突破 D-001 零 src，且与 task-53 在途 classifyFormBReuse 抽取必然合并冲突）；整体移出矩阵（放弃对 D-041「--check-only 同报」承诺的独立验证）。

## D-unmapped-565@v1 E2E 夹具口径——绑定必须真实写者；ownership/manifest/联验记录用与 CLI 产物同构的夹具（既有 E2E 惯例）
状态：implemented
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-008@v1
锚点：git show 8b9a2d7b:test/master-branch-e2e.test.mjs（writeParent:77 / writeChild:109 / jointJson:149 / r10 用例:1345,:1379）；test/_master-e2e-harness.mjs:111（master-repos.json 由 agent 登记注释）；src/master-cli.js:1537（联验恢复指引：父包 execute --done）
最近确认：b20bccab
理由：我的判断（2026-12-20，执行期非破坏性裁决）：① 绑定 baseBindings 一律由真实写者（branch create [--rebind]）产出——D-004 / r9 教训核心不变，禁止手造绑定；② ownership / master.json / master-repos.json（bootstrapDirect 声明为输入面）/ apply-manifest（bootstrap 直合 main 形态，files sha256 真算）/ 联验记录采用与 CLI 产物同构的夹具——与 r9 r10 E2E 同款口径，便于逐场景对照，已过多轮独立审查；③ CRI entries 的 evidenceVerified / liveness 字段与归档门 verifyJointBeforeArchive 经纯读 import 断言（黑盒 CLI 链为主验证，纯读判定源补充字段级断言——不构成 D-005 否决的模块级替代）；④ AC-04 收窄为「零手造绑定 JSON」。影响 task-01~04；design Phase B/C 与 AC-04 同步登记。

## D-unmapped-566@v1 archive 实测门基线红归属判别——他侧提交 c7b9d8bd 引入的 review-inline-dispatch ⑤ 红，known_failures 以裸子串豁免（锚定式对 spec reporter 失效）
状态：implemented
变更：2026-12-20-master-content-reuse-and-binding-evidence
原编号：D-009@v1
锚点：src/verify-postcheck.js:1446-1469（buildExemptPats/matchExemptLine：anchored 对 trimmed 整行 regex）；.sillyspec/.runtime/logs/r10x-attribution.log（干净树 1/7 红）；.sillyspec/.runtime/logs/r10x-archive-render.log（未豁免失败行 ! not ok 160）；git show --stat c7b9d8bd
最近确认：b20bccab
理由：我的判断（2026-12-20，归档前归属判别）：① 非本变更引入——本变更零 src、测试文件尚未落 main；干净 HEAD 树@c7b9d8bd（临时 detached worktree + junction node_modules，用后已摘并 remove）单跑该文件仍红 1/7，红由他侧提交 c7b9d8bd（改 src/review-dispatch.js 与该测试 +36 行）自身引入；实测门把它拖进面是 deps import 推断。② 他侧豁免未生效原因：verify-postcheck matchExemptLine 对 trim 后整行跑锚定正则，deps(auto-js) 批 spec reporter 失败行为 ! not ok 160 - …（行首 ! ），^not ok 不命中——锚定式对 spec reporter 输出形态全部失效（工具坑：锚定式应兼容可选 !  前缀，或 deps 批改 TAP reporter；登记知识通道待单独立项）。③ 处置：local.yaml known_failures 追加裸子串 ⑤ e2e 键未配置：评审缺席分支与改前一致（includes 匹配，兼容两种 reporter；完整用例名足够具体不吞真失败），带归因注释与复核条件（上游修复后与他侧那条同退）。

## D-unmapped-567@v1 联验报告 children 允许空数组（零子包父包），不跳过联验门也不伪造占位子包
状态：implemented
变更：2026-12-21-master-joint-gate-zero-children
原编号：D-001@v1
锚点：src/master-status.js:861
最近确认：a1773b013028c8e5d217fa20b4ab7a3708e84c7d
理由：只放开解析侧的空数组形态（children 须为数组，[] 合法，null/非数组仍拒）并让模板对零子包输出 children: []；绑定侧 children_missing/children_extra/children_duplicate 规则零改动，父包仍须有绑定吻合的结构化报告才 accepted。
复潮条件：联验报告契约改为非 children 列表形态（如按 manifest items 绑定）时重审

## D-unmapped-568@v1 cancel-child 终态=roundState 新增第四态 `cancelled`（终态冻结，不复用 invalidated）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-001@v1
锚点：未记录
最近确认：d95e11dc
理由：用户裁决（2026-12-18 AskUserQuestion）：选 **A 新增第四态 `cancelled`**。取消=终态冻结：轮次失效（`roundState='cancelled'`，`deliveryRoundId` 保留供历史追溯但不可用于 apply/联验）+ 禁止再推进/收编/apply + 集成记录按轮次失效 + 下游依赖准入阻断 + 联验复核轮次判失效。不复用 `invalidated`：返修失效语义是「解冻允许重开」，与取消相反。
故障面：旧版本 CLI 读到 `cancelled` 轮次 → `readOwnershipFrom` 白名单外判 `invalid_roundState`（src/master-status.js:63）即 ownership 不可用——跨版本混跑时旧 CLI 对已取消子包 fail-closed（可接受，方向安全）；需在 design 兼容策略写明。
退役判据：若 MASTER 取消语义后续被「删除子包目录 + 父清单修订」形态取代，本态随之退役。

## D-unmapped-569@v1 revert-child 原语=集成分支上对该子包 integrated commit 的 plumbing 反向合并，保留兄弟交付，冲突 fail-closed
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-002@v1
锚点：src/master-manifest.js:738
最近确认：d95e11dc
理由：我的判断（2026-12-18 源码核实）：`master branch revert-child --change <父包> --child <id> [--repo <key>] --expect-tip <sha> [--json]`——锁内读账本 `branches[repo].integrated[]` 取该 childId 当前轮次记录的 `commit`；以 `git merge-tree --write-tree --merge-base=<commit> <tip> <commit>^1` 做对象库反向合并（T2 plumbing 风格，主仓 index/工作区零触碰，src/master-branch-ops.js:139-167 先例）；无冲突 → commit-tree 单父提交（parent=tip）→ update-ref CAS 推进集成分支；兄弟提交原样保留（反向合并只撤销该子包引入的变更）。冲突（兄弟改了同一文件同一区域）→ fail-closed 返回 `revert_child_conflict` + 冲突文件清单，不推进 ref、不写账本。依赖处置：不按依赖图静态拦截（依赖边只声明 execute 阶段顺序，不表达内容耦合），回执列出「依赖该子包的下游已集成子包」作 advisory，共享文件冲突由 merge-tree 实际判定。前置拒绝：`lastMerge.status==='merged'`（已合入 main）→ `revert_child_requires_revert_merge` 指路 revert-merge（集成分支回退对 main 无效）；无 integrated 记录 → `revert_child_not_integrated`；子包 roundState 非 delivered/非 cancelled（已 cancelled 的仍允许回退其历史集成）→ 按记录存在判定。账本：integrated[] 条目移除并写 `reverted: { at, from: <commit>, priorRounds, to: <反向commit> }` 到 `branches[repo].revertedChild[]`（新增数组，历史留痕）；`child-reverted` history 事件在**主仓锁释放后**经 `appendMasterHistoryEvent` 追加（它自取同 lockPath 的 master 锁 src/master-manifest.js:738，嵌套锁内调用必触 checkOrder 同键重入 src/delivery-lock.js:230-233——A 视角增量复审 F-A1）。**多轮次链式回退**（A 视角审查补全）：apply 对同 childId 是 upsert 覆盖（src/worktree-target-apply.js:266-268），子包返修后第二轮 apply 只替换 integrated 条目——apply upsert 时把被替换条目的 `{deliveryRoundId, commit, at}` 压入新条目 `priorRounds[]`；revert-child 对「当前 commit + priorRounds[]（从新到旧）」逐个 merge-tree 反向合并（每步以当前结果为 parent），全部成功才单提交 commit-tree + CAS；任一冲突零写；`syncMain` 重映射循环（src/master-branch-ops.js:357-365）同步覆盖 `priorRounds[].commit`（否则 sync-main 后旧轮次失祖不可回退——A 视角 Q-A1）；命中 `empty:true` 空提交映射（src/master-branch-ops.js:207-212，映射值不承载该子包内容）时给条目打标 `replayEmpty:true`，revert-child 对打标条目以 `revert_child_replay_empty` fail-closed 拒绝（否则会静默撤销他人提交——A 视角第三轮 Q-A2）。
故障面：sync-main 线性重放后 integrated[].commit 被 syncMain 重映射（src/master-branch-ops.js:357-365）——revert-child 读的是重映射后的当前 commit，与 tip 祖先关系一致；若记录 commit 已不是 tip 祖先（账本漂移）→ fail-closed `revert_child_commit_not_ancestor`。
退役判据：沿用 D-009@v1。

## D-unmapped-570@v1 `master status --json` children[] 透传 `required`，与 inspectMaster/checkAdmission 同源
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-003@v1
锚点：src/master-cli.js:413
最近确认：d95e11dc
理由：我的判断（2026-12-18 源码核实）：`buildMasterSnapshot` children 投影增加 `required: c.required`（来源 `inspectChild` 的 `required: child.required !== false`），零行为变化（checkAdmission / computeJointVerdict / acceptJoint 已按该字段过滤，只是投影漏透传）。同步在 `buildMasterSnapshot` 函数头契约注释（src/master-cli.js:413「契约 master-status-json v1」）标注 v1 增量字段 `children[].required`（向后兼容：新增字段不破坏旧消费方；B 视角审查补全——文件清单 master-cli.js 行已承接）。
退役判据：字段一旦发布不可删除（契约向后兼容）。

## D-unmapped-571@v1 apply --target-branch 零交付四分类——已集成 / 合法空交付 / 证据不足 / 异常空 patch，禁止仅凭零 diff 写 integrated
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-004@v1
锚点：src/worktree-target-apply.js:223
最近确认：d95e11dc
理由：我的判断（2026-12-18 源码核实 + 隔离仓实测）：锁内先判 `integrated[]` 同 (childId, deliveryRoundId) 记录在场且 commit 为 tip 祖先 → `noop_already_integrated`（幂等 ok，不进 git）。否则按交付面判定四分类：① `noop_empty_delivery`（合法空交付）= worktree 相对 deliverableBase 零交付面变更 **∧** 子包 design 文件变更清单声明为空（或全部为 `.sillyspec/` 内非交付物）∧ 子包 close-receipt/change-patch 证据在场 → 写 integrated[] 带 `empty: true` 标志（集成事实成立但无代码）；② `noop_no_evidence`（证据不足）= 零 diff 但清单声明有变更 / 清单不可读 / 证据缺失 → `ok:false` + 错误码 `zero_diff_no_evidence`，不写 integrated；③ `error_empty_patch_anomaly` = changedFiles 非空但 `buildWorktreePatch` 产出空 → `ok:false` + `empty_patch_anomaly`，不写 integrated（现状 src/worktree-target-apply.js:223 返回 ok:true 是假成功）。口径说明（B 视角审查）：`noop_no_evidence` / `error_empty_patch_anomaly` 是分类叙述名，回执以 `error` 码表达（`zero_diff_no_evidence` / `empty_patch_anomaly`）；`noop` 字段枚举仅 `already_integrated | empty_delivery | recovered_ledger` 三值。隔离仓实测（2026-12-18 %TEMP% 临时仓）：同 patch 重复 plumbing apply 时 `git apply --3way` exit 0 但 write-tree 结果 == tip tree——现状会产生空提交；`git apply --check --reverse` 对已应用 patch exit 1 不能作检测手段。
故障面：`noop_empty_delivery` 判定依赖子包 design 文件变更清单可读——清单缺失时降级为 no_evidence（fail-closed）。
退役判据：沿用 D-009@v1。

## D-unmapped-572@v1 worktree doctor 增强=`--json` 结构化输出 + stale 改活跃度判定 + 集成分支已 apply 短路
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-005@v1
锚点：src/worktree.js:2065
最近确认：d95e11dc
理由：我的判断（2026-12-18 源码核实）：① `sillyspec worktree doctor [--fix] [--stale-hours N] [--change <name>] --json` 输出 `{ issues[], fixed[], unfixable[] }` 结构（WorktreeManager.doctor 已返回该结构，src/worktree.js:2065，只补 CLI 出口）；② stale 判定改活跃度：`ageHours > staleHours` ∧ 变更在进度库无 in-progress 阶段心跳 ∧ 变更非 MASTER 受管子包且 delivered 未集成（读 master-ownership + master-branch.json integrated[]）∧ worktree `git status --porcelain` 无交付面脏文件 → 才标 `stale`；任一不满足标 `stale-active`（fixable:false，detail 列命中原因）——「活跃度核验 + 未交付改动保护」；③ `hasUnappliedChanges` 增短路：变更持有 master-ownership ∧ 所属父包账本 `integrated[]` 有同 (childId, deliveryRoundId) 记录 → 视为已落地集成分支（`hasChanges:false`, reason `integrated to <branch>`）——已 apply 的树可被安全回收；未 apply 的 delivered 树维持 blocked（现状即如此）。`--change` 单变更限定已存在（src/index.js:4093-4095），不改。
故障面：活跃度判定读进度库——库不可读时沿既有保守口径（src/worktree.js:2289-2294 `activeChanges===null` 保守不删）。
退役判据：沿用 D-009@v1。

## D-unmapped-573@v1 敏感操作执行前置条件与仓范围显式化——`--expect-tip/--expect-round/--expect-main-head` 锁内重验，`--repo` 必填或显式 `--all-repos`
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-006@v1
锚点：未记录
文件：test/master-branch-e2e.test.mjs
最近确认：d95e11dc
理由：我的判断（2026-12-18 源码核实；用户派单第 6 项方向「阻断审批后目标漂移及跨仓扩大执行范围」已定，形态为实现判断）：① 统一前置条件参数：`--expect-tip <sha>`（目标分支预期 tip，作用于 sync-main/merge-to-main/drop/revert-child/apply --target-branch/sync-base）、`--expect-round <rN-xxxxxxxx>`（子包预期轮次，作用于 apply/revert-child/cancel-child）、`--expect-main-head <sha>`（默认分支预期 HEAD，作用于 merge-to-main/revert-merge）；全部在**锁内重验**，不符即拒绝码 `precondition_tip_mismatch` / `precondition_round_mismatch` / `precondition_main_head_mismatch`，零写入退出 1；JSON 回执回传 `expected`/`actual` 两值。② 仓范围显式化：merge-to-main/drop/sync-main/revert-merge/revert-child 的 `--repo <key>` **必填**，或显式 `--all-repos`（仅 sync-main 允许；merge-to-main/drop/revert-merge 禁止 all 形态——P3 D-014「审批范围=执行范围」口径）；缺省（两者皆无）→ `repo_scope_required` 拒绝。**函数签名统一 `repoKeys: string[]`**（A 视角审查补全：`repoKey==='all'` 字符串哨兵与 local.yaml 仓名命名空间冲突——仓名为 `all` 时 `--repo all` 被误解释为全仓）；命令层 `--all-repos` 展开为账本 branches[] 全部 repo 的显式列表，函数层无哨兵、空数组拒绝。兼容影响：T2 E2E 测试（test/master-branch-e2e.test.mjs）缺省全仓 CLI 调用与 test/master-branch-ops.test.mjs 8 处直接函数调用（:349/:368/:381/:384/:393/:405/:409/:413）需同步补参；P3 daemon RPC 已按逐仓 `--repo` 设计，无影响。③ apply --target-branch 与 worktree sync-base 增 `--repo <key>`：账本 branches[] 查找改 `(name, repo)` 二元组；无 `--repo` 且同名多记录 → `repo_ambiguous_for_branch` fail-closed（不再 `.find()` 静默取首个）；单记录时兼容省略。
故障面：`--repo` 必填破坏既有 CLI 调用习惯——缓解：用法行与错误信息给出可照抄修正；`--all-repos` 保留 sync-main 全仓便捷形态。
退役判据：沿用 D-009@v1。

## D-unmapped-574@v1 revert-merge 原语=默认分支上对指定 merge commit 的 plumbing 反向合并，保留后续提交，冲突 fail-closed；drop 对已合入分支显式标注 cleanup_only
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-007@v1
锚点：未记录
最近确认：d95e11dc
理由：我的判断（2026-12-18 源码核实）：`master branch revert-merge --change <父包> --repo <key> --commit <mergeCommit> [--expect-main-head <sha>] --json`——锁内：① 校验 `--commit` 等于账本 `branches[repo].lastMerge.commit` 且 `lastMerge.status==='merged'`（只回退本工具合入的提交，防越界）；② `git merge-tree --write-tree --merge-base=<mergeCommit> <defHead> <mergeCommit>^1`（把「合入前」的内容反向合并到当前 HEAD 之上——等价 `git revert <mergeCommit>` 的对象库形态，保留 main 后续提交）；③ 无冲突 → commit-tree 单父提交（parent=defHead，message 含 `revert <mergeCommit>`）→ update-ref CAS；④ 账本 `lastMerge={status:'reverted', commit:<反向sha>, reverted:<mergeCommit>, at}`；history 事件 `merge-reverted` 在主仓锁释放后追加（同键重入约束同 D-002）；⑤ 冲突 → `revert_merge_conflict` fail-closed 零写入呈用户裁决。幂等：`lastMerge.status==='reverted'` 再调 → `{ ok:true, noop:'already_reverted' }`。drop 语义澄清：对 `lastMerge.status∈{merged,reverted}` 的分支 drop **允许**（清理语义，分支已无未合入交付）但回执条目标注 `cleanupOnly: true` 并在文本输出明示「仅清理分支，不构成 main 回退」；对 `partialMerge`/failed 态 drop 走既有 unmerged 拒绝 + `--force` tag 锚路径。
故障面：merge 后 main 有后续提交且与合入内容重叠 → 反向合并冲突 → fail-closed 呈用户（人工裁决），不自动猜。
退役判据：沿用 D-009@v1。

## D-unmapped-575@v1 apply 幂等与崩溃恢复——轮次复核移入锁内且先于写入、同轮次早退、空提交防护、账本优先、仓库二元组
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-008@v1
锚点：未记录
最近确认：d95e11dc
理由：我的判断（2026-12-18 源码核实 + 隔离仓实测 + A 视角审查补全）：① **锁与复核时机**：临界区改为 `withMainRepoLock` 内嵌 `withStrictLock({kind:'master', key: parentId})`（锁序 main-repo → master，master 锁超时显式 30s；delivery-lock checkOrder 允许——src/delivery-lock.js:230-244 heldStack 对 main-repo.lock 无感知；与 src/master-cli.js:1060 branchCreate「禁止嵌套」注释的关系：那是 history 事件写可放锁外场景的实现选择，apply 的轮次复核与账本写入必须与轮次写者互斥，嵌套是必要例外），锁内**先**重读 master-ownership.json 复核 `roundState==='delivered' ∧ deliveryRoundId===own.deliveryRoundId`，不符即 `round_changed_during_apply` 零写入退出；`project` 必填前置校验（缺 → `ownership_project_missing`，否则 resolveLockPath 取锁前抛 invalid_lock_spec，src/delivery-lock.js:80）；轮次写者（invalidate/issue/cancel-child）全部持 strict master 锁 → 与 apply 互斥，TOCTOU 窗口关闭。② **同轮次幂等早退**：锁内读 integrated[]，同 (childId, deliveryRoundId) 记录在场且 commit 为 tip 祖先 → `noop_already_integrated` 返回（不进 git）；commit 非 tip 祖先 → `integrated_anchor_orphaned` fail-closed（账本漂移呈用户）。②b **多轮次留痕**：apply upsert 同 childId 新轮次时把被替换条目 `{deliveryRoundId, commit, at}` 压入 `priorRounds[]`（供 D-002@v1 链式回退）；syncMain 重映射同步覆盖 `priorRounds[].commit`，命中空提交映射时打标 `replayEmpty:true`。③ **空提交防护**：`plumbingApplyToRef` 在 write-tree 后比较 `tree === tip^{tree}` → 返回 `{ok:true, noop:true}`（不 commit-tree、不 update-ref）；apply 层收到 noop 且 integrated[] 无记录 → 判定「git 已推进但账本未写」的崩溃恢复态 → **补写 integrated[]**（检索与内容核验细则以 D-014@v2 为准：双锚 `--all-match -F` 无 `-1` 唯一命中 + Git blob OID 内容核验；未命中 → `integrated_commit_unresolved`，标 `recovered: true`）。④ **账本优先于 manifest**：顺序改为 git 推进 → 写 master-branch.json（权威）→ 写 apply-manifest.json（证据）；账本写入抛错 → 返回 `integrated_ledger_write_failed` + `commit` 字段，**不回滚 git**（CAS 反向回滚竞态风险更大），重跑 apply 走 ②/③ 补写；manifest 写入失败 → warning 不影响 ok。⑤ **仓库二元组**：apply --target-branch / sync-base 增 `--repo`，branches[] 查找改 `(name, repo)`；同名多记录无 `--repo` → `repo_ambiguous_for_branch`（D-006@v1 ③ 同条）。⑥ **轮次 ID 正则共享源**：签发侧 src/master-status.js:280 `/^r([1-9]\d*)-[a-f0-9]{8}$/`（拒前导零）为权威导出 `ROUND_ID_RE`；src/worktree-target-apply.js:34 与 src/master-cli.js:35 的宽松副本（接受前导零）改引用（A 视角审查：原选 apply 侧宽松版作共享源是选错权威）。⑦ 隔离仓实测（2026-12-18）：重复 apply 同 patch → exit 0 + tree==tip tree（现状产生空提交）；兄弟改同文件后重复 apply → `target_branch_apply_conflict` 误报（现状对账重发会把已集成误判冲突）——② 早退即治。
故障面：嵌套取锁增加 apply 等待面（master 锁被 reopen/issue 持有时 apply 等待至 timeoutMs）——可接受（正确性优先；strict 锁默认超时 10s，main-repo 锁 60s）；`plumbingApplyToRef` noop 返回对 syncMain 等既有调用方无影响（它们不经该函数的空树路径——syncMain 用 linearReplayOnto 自带空提交跳过 src/master-branch-ops.js:207-212）。
退役判据：沿用 D-009@v1。

## D-unmapped-576@v1 复用边界——只写既有账本/锁/归属/证据原语，零平台依赖，CLI 通用
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-009@v1
锚点：未记录
最近确认：d95e11dc
理由：用户派单统一约束（2026-12-18）：复用既有锁、账本、任务归属与证据原语；不新建第二套交付状态权威；不引入平台数据库、JWT 或平台专属依赖；保持通用 CLI 能力与跨平台兼容。落点：状态只写 `master-ownership.json`（roundState）与 `master-branch.json`（integrated[]/revertedChild[]/lastMerge）；锁只用 `withMainRepoLock` / `withStrictLock(Sync)`；归属只认 `master-ownership.json`；证据只写 `apply-manifest.json` 与 `appendMasterHistoryEvent`；无新文件类型、无新 npm 依赖、无 fetch/JWT/平台 DB。
退役判据：无（边界性约束，随工具仓长期有效）。

## D-unmapped-577@v1 实施方案=B 生命周期新模块——新增 src/master-lifecycle-ops.js 承载 cancel-child / revert-child / revert-merge 命令层
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-011@v1
锚点：未记录
最近确认：d95e11dc
理由：用户裁决（2026-12-18 AskUserQuestion）：选 **B**。新增 `src/master-lifecycle-ops.js`（录 `_module-map.yaml` core-engine 模块）承载 cancel-child（ownership 写者，持 strict master 锁）/ revert-child / revert-merge（对象库反向合并）命令层；前置条件 helper `verifyPreconditions` 留 `src/master-branch-ops.js`（已是 helpers 共享底盘，syncMain/mergeToMain/dropBranch 在锁内调用）；apply 幂等与零 diff 四分类留 `src/worktree-target-apply.js`；doctor 增强留 `src/worktree.js` + `src/index.js` 出口；status required 透传留 `src/master-cli.js`。理由要点：职责清晰（分支 ops vs 生命周期 ops）、T2 E2E 回归面与 A 相同、避免 master-branch-ops.js 膨胀至 ~950 行。
故障面：新模块与 master-branch-ops.js 边界争议（revert-* 同为对象库操作）——缓解：文件头注释钉死「revert-* 归生命周期模块因其触发语义是取消/回退而非分支同步」。
退役判据：沿用 D-009@v1。

## D-unmapped-578@v1 落选——A 就地扩展（零新文件，全部塞入既有三文件）
状态：rejected
变更：2026-12-18-master-integration-reliability
原编号：D-012@v1
锚点：未记录
最近确认：d95e11dc
理由：落选方案 A：cancel 写者加 src/master-status.js，revert-child/revert-merge/前置条件 helper 全加 src/master-branch-ops.js，零新文件。
否决理由：master-branch-ops.js 由 500 行膨胀至 ~950 行、worktree-target-apply.js 由 262 行膨胀至 ~450 行；cancel-child（ownership 写者）与文件头自述「只做对象库操作」职责跨域；多会话并行改动时冲突面扩大。
复潮条件：若后续八项能力被裁剪至仅剩 apply 幂等（改动面缩至单文件）或生命周期模块被证实职责不足独立成模块，可重议就地扩展。

## D-unmapped-579@v1 落选——C 账本写者收口（新增 master-ledger.js 迁移全部 master-branch.json 写者）
状态：rejected
变更：2026-12-18-master-integration-reliability
原编号：D-013@v1
锚点：src/master-ledger.js
最近确认：d95e11dc
理由：落选方案 C：新增 src/master-ledger.js，把 master-branch.json 全部写者（含 src/master-cli.js:808-1077 的 handleRepoBranch/branchCreateCommand 整段、branch-ops 三命令、apply）收口为单一入口同一把锁。
否决理由：需迁移 T1/T2 已归档代码约 270+500 行，E2E 回归面最大；迁移遗漏任一写者会产生比现状更隐蔽的不一致；其独有收益（架构级单入口互斥）已被 D-008@v1 的锁内嵌套方案覆盖，额外成本无对等收益。
复潮条件：若后续 master-branch.json 写者增至 ≥8 处且锁内嵌套方案在实证中出现锁序违例或遗漏，可重议账本收口。

## D-unmapped-580@v1 验证边界——破坏性场景只在 node:test TEMP 隔离 git 仓验证，不触碰平台仓与真实 MASTER 分支
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-010@v1
锚点：test/run-tests.mjs
最近确认：d95e11dc
理由：用户派单（2026-12-18）：不修改平台仓、不操作当前真实 MASTER 分支；所有破坏性场景仅在隔离 Git 仓验证。落点：新增/扩展 `test/*.test.mjs`，复用 `test/run-tests.mjs` 的 TEMP/HOME 隔离与既有 `_master-e2e-harness.mjs` 建仓夹具；每个场景 `git init` 独立临时仓 + 真实 CLI 调用；并发场景用子进程竞争 + 锁断言；本仓真实 `.sillyspec/changes/` 零写入。
退役判据：无（流程性约束）。

## D-unmapped-581@v2 崩溃恢复内容核验按 Git blob 语义（hash-object --path 对候选 commit blob OID），禁止工作树原始字节 sha256 与换行归一
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-014@v2
锚点：未记录
最近确认：d95e11dc
理由：我的判断（2026-12-18 独立隔离仓实测，git 2.45.1.windows.1）：废除原始工作树字节 sha256 比对，改用 Git 自身内容身份。① 候选 commit 侧取 blob OID（`git ls-tree -z <c> -- <path>` / `git rev-parse <c>:<path>`）；工作树侧在子包 worktree 内以 `git hash-object --path=<仓根相对路径> -- <文件>` 计算规范化 blob OID（应用 core.autocrlf 与 .gitattributes 的 text/eol/binary/ident/filter 等 Git clean 转换）；两者 OID 相等即内容一致。② 变更集合双方均禁 rename 检测（`--no-renames`）：候选 `git diff --name-status --no-renames <c>^ <c>` 与当前交付集合归一为精确路径集合（重命名= D old + A new）；路径集合必须双向相等（不多不少）。③ 删除面（候选中为 D）：`<c>` 中无该路径且工作树中亦不存在；非删除面（A/M）：工作树存在且 `git hash-object --path` 规范化 blob OID 等于候选 blob OID；删除面文件若在工作树重新出现也判 content_mismatch。④ 二进制（`-text`/`binary` 或自动判定）不走文本转换，任何字节改动改变 blob OID；文本真实内容篡改同样改变规范化 OID；hash-object 非零退出/路径缺失/路径集合不符一律 `integrated_commit_content_mismatch` 零写呈用户。候选与工作树侧 diff 均以 `-z` 解析路径，候选状态不属于 `{A,M,D}`（如 `T` 类型变更）一律按内容不符 fail-closed；交付集合必须在 plumbing 覆盖 `result.changedFiles/deletedFiles` 之前派生并保存，且待恢复提交按通用 upsert 规则把同 childId 旧条目压入 `priorRounds[]`（保留 `empty`/`replayEmpty` 标志）。revert-child/revert-merge 新建提交消息不得同时包含 `<childId> L1 integrate` 与 `deliveryRoundId <round>` 两锚子串（防 reinstate 后同轮次恢复双锚多命中）。⑤ 禁止 JS 全局替换 CRLF/LF、禁止原始工作树字节与 `git show <c>:<file>` blob 字节直接 sha256 比较、禁止放宽为仅路径/大小核验。`apply-manifest.json` 的 blob 原始字节 sha256 证据口径不变；崩溃恢复不拿工作树原始字节对该 sha256。
supersedes：D-014@v1
故障面：apply 后若仓库 core.autocrlf 或 .gitattributes 被改，规范化 OID 可能不一致——方向 fail-closed 呈用户 `integrated_commit_content_mismatch`，不误补写；hash-object 失败按不符处理。
退役判据：沿用 D-009@v1。

## D-unmapped-582@v1 revert-child tombstone 权威语义 + 快照透传 + 同轮次禁自动再集成 + reinstate-child 受控路径
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-015@v1
锚点：未记录
最近确认：d95e11dc
理由：我的判断（2026-12-18 用户补充核实问题 2，源码核实）：① **权威语义**：`branches[repo].revertedChild[]` 为 append-only 权威回退记录（不删条目）；同 `(childId, deliveryRoundId)` 且无 `reinstatedAt` =「已回退 tombstone」。② **同轮次禁自动再集成**：`apply --target-branch` 锁内（幂等早退之前）查 revertedChild 同当前轮次未 reinstate → `reverted_round_requires_reinstate` 拒绝零写零 git（CLI 硬拒兜底 P3 自动派发）；崩溃恢复路径同查。新轮次（新 deliveryRoundId）不匹配旧 tombstone → 自然放行。③ **快照透传**：`buildMasterSnapshot` `integrationBranches[].revertedChild` 原样 + `children[].reverted`（boolean，存在未 reinstate 的同当前轮次 tombstone）+ `children[].revertedAt`——P3 `integration_pending` 消费 `children[].reverted` 先抑制；即便未消费 CLI 硬拒兜底。④ **受控重新启用**：新命令 `master branch reinstate-child --change <父包> --child <childId> --repo <key> [--expect-tip <sha>] [--expect-round <r>] [--reason <text>] [--json]`——嵌套锁内重验 tip/round → ownership 必须 delivered（cancelled → `child_cancelled_terminal`；其他 → `reinstate_round_not_delivered`）→ 找同 (childId, 当前轮次) 未 reinstate 的 revertedChild 条目（无 → `reinstate_record_missing`）→ 写 `reinstatedAt`/`reinstateReason`（不删条目）→ 锁外 history `child-reinstated`；回执 `{ ok, repo, childId, deliveryRoundId, reinstatedAt, removedRevert:{ from, priorRounds, to, at } }`。⑤ **revert×cancel 并发窗口**：cancelChildDeliveryRound 的「已集成拦截」读 integrated[] 必须在 master 锁内；revertChild 在嵌套锁内重读 ownership；同持 master 锁串行化：cancel 先（集成在场）→ `cancel_child_integrated`；cancel 先（已 revert）→ 写 cancelled；revert 先 → 成功后 cancel 读 integrated 空 → 写 cancelled；cancelled 后 revert 允许、reinstate 拒绝；无脏写。
故障面：tombstone 拦截依赖 ownership 当前轮次——子包签发新轮次即绕开旧 tombstone（符合「新轮次重新交付」语义，非漏洞）。
退役判据：沿用 D-009@v1。

## D-unmapped-583@v1 empty / replayEmpty / priorRounds 链语义——空交付只移账本不反向、replayEmpty 整链拒绝、priorRounds 三轮以上累积
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-016@v1
锚点：未记录
最近确认：d95e11dc
理由：我的判断（2026-12-18 用户补充核实问题 3，源码核实）：① apply upsert `priorRounds[]` **累积合并** `[{ 旧当前轮次交付轮次, commit, at, empty?, replayEmpty? }, ...(旧.priorRounds || [])]`（从新到旧，覆盖三轮以上：r1→r2→r3→r4 后 priorRounds=[r3,r2,r1]）；保留 `empty`/`replayEmpty` 标志；`empty:true` 条目 `commit:null`。② revert-child 元素列表 = [当前条目, ...priorRounds]（新→旧）：任一元素 `replayEmpty:true` → 整体 `revert_child_replay_empty` 拒绝零写（不承载内容的映射值不可作反向目标）；元素 `empty:true` → 跳过（无 git 目标）；真实 commit 元素 → merge-tree 反向合并；至少一个真实反向 → 单提交 commit-tree + CAS（`revertedRounds`=实际反向数）；全部元素为空 → 零 git 仅账本移动（`revertedChild` 记 `{from:null,to:null,revertedRounds:0,empty:true}`，回执 `noop:'empty_delivery'`）。③ syncMain 重映射同步覆盖 `priorRounds[].commit`、命中 `empty:true` 映射时打标 `replayEmpty:true` 且不改写为内容提交、不剥离既有标志；`empty:true` 条目跳过重映射；未命中 map 的 priorRounds 元素 → warning `prior_round_anchor_not_in_replay:<childId>`。
故障面：`empty:true` 条目的 `commit:null` 若被后续代码当字符串处理 → 须在各消费点（priorRounds 合并、syncMain 重映射、revert-child 元素循环、快照透传）显式 null 守卫。
退役判据：沿用 D-009@v1。

## D-unmapped-584@v2 advanceDefaultBranch 写前核验实际检出分支身份与真实 def ref，写后复核真实 ref/工作树/暂存区，禁止误推进其他分支
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-017@v2
锚点：未记录
最近确认：d95e11dc
理由：我的判断（2026-12-18 独立隔离仓实测，git 2.45.1.windows.1）：① **写前实际分支身份核验**：定位候选检出树（`git worktree list --porcelain` 的 `branch refs/heads/<defBranch>` 行，若多于 1 个候选 fail-closed `default_branch_head_mismatch`）后，对该树执行 `git -C <wt> symbolic-ref --quiet HEAD` 必须精确等于 `refs/heads/<defBranch>`；detached HEAD（symbolic-ref 退出非 0）或同 SHA 的其他分支（返回 `refs/heads/<other>`）一律 `default_branch_head_mismatch` 零写零账本、绝不调用 merge。同时核验 `git -C <wt> rev-parse HEAD == defHead`、`git rev-parse refs/heads/<defBranch> == defHead`（默认分支真实 ref）且 `git -C <wt> status --porcelain=v1 -z` 记录写前暂存区+工作树+未跟踪状态。② **写后复核**：工作树内 fast-forward 后必须复核 `git rev-parse refs/heads/<defBranch> == newCommit`（真实 ref，非仅 HEAD）、`git -C <wt> rev-parse HEAD == newCommit`、`git -C <wt> symbolic-ref --quiet HEAD == refs/heads/<defBranch>`、`git -C <wt> status --porcelain=v1 -z` 与写前快照逐字相同（暂存区/工作树/未跟踪未偏离）；真实 ref/HEAD/分支身份不符 → `default_branch_head_mismatch`，状态快照不符 → `default_branch_worktree_dirty`（ref 已推进不回滚，呈用户），write 失败被本地改动阻挡 → `default_branch_worktree_dirty` 零账本写，非 ff → `casFailedCode`；无检出模式 `update-ref refs/heads/<defBranch> newCommit defHead` CAS 后同样复核真实 ref == newCommit 且无工作树当前检出该分支但 HEAD 较旧（不存在 ref 已推进而检出树落后的分离态）。③ 写前/写后对非默认分支 refs 快照并复核未被本次操作推进（发现其它分支 ref 变更按 `default_branch_head_mismatch` fail-closed，两种模式同口径）；绝不把 `merge --ff-only` 用作分支身份未验证的当前分支。④ 失败恢复：写前身份/脏树/前置条件失败零 ref 与零账本变更——分支已切到同 SHA 的其他分支或 detached HEAD 时重试将按无默认分支检出走 `update-ref` CAS（只推进默认分支，其他分支/detached 不动）；脏树被阻挡则 commit/stash 后重试成功；写后 status/ref 复核失败不回滚 ref，呈用户核对。**账本写入归调用方**：revert-merge 任何 helper 失败（含写后复核失败）零账本写；merge-to-main 保留既有 pre-existing 失败写 `lastMerge={status:'failed', error, at}` 的语义（显式例外；写前 helper 失败同样记 failed），但写后复核失败（helper 返回 `refAdvanced:true`，ref 已推进）不得覆盖账本为 failed（保留原账本、呈用户核对，避免账本与真实默认分支反向不一致）。⑤ 可选测试注入 `hooks.afterResolve`（在 `git worktree list --porcelain` 解析出候选后、任何 `symbolic-ref`/真实 def ref/status 快照检查之前调用；返回后沿用已解析候选、不重新解析，供单测制造确定性并发切分支反例）与 `hooks.afterWrite`（merge 后、写后复核前调用，供测试确定性注入 status 快照变化或其他分支 ref 被推进；缺省无行为，不改变 CLI 契约）。
supersedes：D-017@v1
故障面：写前检查与 merge 之间的极短窗口内若外部仍强行切换分支，写后真实 def ref/身份复核会失败关闭（`default_branch_head_mismatch`）且绝不写账本；dirty 状态快照以 `--porcelain=v1 -z` 逐字比较，避免仅看 HEAD 的假成功。
退役判据：沿用 D-009@v1。

## D-unmapped-585@v1 apply 多轮次交付 patchBase 与路径集合统一（撤销新增/恢复删除/恢复修改/纯撤销/兄弟同文件/sync-base）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-018@v1
锚点：未记录
最近确认：d95e11dc
理由：我独立复现确认（隔离 Git 仓实测 `.sillyspec/.runtime/temp/repro-external-findings.mjs`）：r2 返回 `changedFiles:["src/new2.js","src/old.js"]`，但集成分支 app.js 仍为 app v2、lib.js 仍在、old.js 被恢复。根因是“交付集合相对 deliverableBase 生成、补丁相对 patchBase 生成”且 patchFiles 未包含被本轮撤销的旧轮次路径。修订（2026-12-18）：① **单一基线**：锁内由同一次计算同时产出 patchBase、候选路径、changedFiles/deletedFiles 与交付集合；不再一处相对 deliverableBase、另一处相对 prevRound.commit。② **patchBase 规则**：取 `[当前 integrated 条目, ...priorRounds]` 中最新非空且非 replayEmpty 的真实 commit（`prevRealCommit`）；若 `isAncestor(repoRoot, prevRealCommit, deliverableBase)`（sync-base 后工作树基线已包含旧轮次内容）则用 `deliverableBase`，否则用 `prevRealCommit`；无旧 commit 时用 deliverableBase。③ **候选路径限定**：`candidatePaths = 当前 worktree 相对 deliverableBase 的变更路径 ∪ 历史 integrated 条目及 priorRounds 每个真实 commit 相对其第一父的变更路径 ∪ 当前未跟踪文件`；只对这些路径计算相对 patchBase 的差异，**禁止对整个工作树/整个 patchBase 做无路径限制 diff**（避免把兄弟子包或集成分支已有改动误当成本子包交付）。④ **补丁与状态集合一致**：对候选路径做 `git diff --no-renames -z <patchBase> -- <paths>`（含删除面），叠加当前未跟踪文件作为新增面，再过滤非交付基础设施文件并做 allow-set 校验；`patchFiles` 同源用于 `buildWorktreePatch(..., deliverableBase: patchBase, patchFiles)`。覆盖撤销新增（A→baseline 删除）、恢复删除（D→baseline 恢复）、恢复修改（M→baseline 还原）、纯撤销（相对 deliverableBase 零变更但相对 patchBase 非空）与多轮/中间 empty 轮。⑤ **兄弟同文件保护**：apply 仍以 plumbing 3-way 将“上一子包状态→本子包当前状态”的 delta 应用到当前集成分支 tip（含兄弟提交），非冲突的兄弟同文件改动保留，冲突 fail-closed 报 `target_branch_apply_conflict`；禁止用整树 diff 覆盖兄弟代码。⑥ **sync-base 后返修**：deliverableBase 已含旧轮次内容时以 deliverableBase 为 patchBase，候选路径仍限于本子包历史/当前路径，兄弟新提交不被纳入。⑦ **崩溃恢复与 priorRounds 回退**：交付集合在调用 plumbing 之前按上述统一来源派生并保存；崩溃恢复候选核验继续用该交付集合与 D-014@v2 Git blob OID 语义（撤销轮次的 A/D/M 集合与工作树一致）；恢复补写与普通 upsert 一样把旧条目压入 priorRounds，多轮次及 priorRounds 回退链保持完整。
故障面：若历史 integrated commit 无法读取或路径集合异常（commit 非对象/重命名禁用后状态 T）→ fail-closed 呈用户（不猜索引）；apply 3-way 在兄弟同文件冲突时保持零写与 conflicts 回执。
退役判据：沿用 D-009@v1。

## D-unmapped-586@v1 ownership 当前轮次与 integrated 实际轮次错位语义（用户裁决：严格拒绝 + 显式旧轮次授权 + 当前轮抑制标记）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-019@v1
锚点：未记录
最近确认：d95e11dc
理由：我独立复现确认（隔离 Git 仓实测 `.sillyspec/.runtime/temp/repro-external-findings.mjs`）。按用户 2026-12-18 AskUserQuestion 裁决（严格拒绝 + 显式旧轮次授权，选项 A）：① **轮次角色**：`expect-round` = 审批目标轮次，始终对照 ownership 当前 `deliveryRoundId`（r1 仍被 `precondition_round_mismatch` 拒绝，契约保持有效）；`currentRound` = ownership.deliveryRoundId；`integratedRound` = integrated[] 中该 childId 条目的 deliveryRoundId（实际承载集成交付的轮次）；`revertScope` = 该 integrated 条目及其 `priorRounds` 链（真实 commit 反向；`empty` 跳过；`replayEmpty` 整链拒绝不变）。② **revert-child 默认严格拒绝**：当前轮次 ≠ 实际集成轮次时，未提供 `--integrated-round` → 新错误码 `revert_child_round_mismatch` 零写（不改 integrated/tombstone/history/git），回执含 `currentRound`、`integratedRound`、`expectRound`（如有）、`expected/actual/mismatches`。③ **显式旧轮次授权**：新增 CLI 参数 `--integrated-round <rN-xxxxxxxx>`（须匹配实际 integratedRound；若与实际不符或当前轮次=集成轮次但传错值 → 仍 `revert_child_round_mismatch` 零写）。提供且匹配后允许回退旧集成轮次；回执扩增 `deliveryRoundId`（实际回退轮次=integratedRound）、`currentRound`、`integratedRound`、`approvalRound`（expect-round 或 null）、`suppressedRound`（当前轮次，若错位）。④ **tombstone 双记录**：实际回退 tombstone `{childId, deliveryRoundId: integratedRound, from, priorRounds, to, revertedRounds, empty?, at}`；若错位（currentRound ≠ integratedRound），另追加**当前轮抑制 tombstone** `{childId, deliveryRoundId: currentRound, from:null, priorRounds:[], to:newCommit, revertedRounds:0, suppressionOnly:true, actualRevertedRound:integratedRound, at}`，使 `children[].reverted=true`、`apply` 锁内 `reverted_round_requires_reinstate` 阻断 P3 自动再集成当前轮；`reinstate-child` 对当前轮抑制 tombstone 写 `reinstatedAt` 后放行当前轮 apply（旧轮 tombstone 保留）。⑤ **history 显式归属**：`child-reverted` 的 `deliveryRoundId` = 实际回退轮次（integratedRound），`reason` 同时写明 `round=<integratedRound> currentRound=<currentRound> approvalRound=<expectRound ?? 'none'> revertedRounds=<n> commit=<new>`；可扩展 `currentRoundId`/`approvalRoundId` 摘要字段（白名单允许）。禁止再出现 tombstone=实际轮次而 history=审批轮次的错位。⑥ **cancel-child 不得隐瞒旧代码**：`cancelChildDeliveryRound` 锁内遍历该 childId 的全部 integrated 条目（不论轮次及 priorRounds）；同轮记录 → `cancel_child_integrated`；存在旧轮记录 → 新错误码 `cancel_child_integrated_round_mismatch`（回执含 `integratedRound`、`currentRound`、`repo`、`branch`），零写不改 ownership/cancelled/history，要求先经上面显式路径回退旧集成轮次再取消当前轮次。⑦ **P3 契约**：新增 `integratedRound` 审批字段（revert-child 审批 payload 与 CLI 参数）、新错误码两个、revert-child 回执新字段、revert-merge 无轮次变化；P3 收到 `revert_child_round_mismatch`/`cancel_child_integrated_round_mismatch` 不自动重试、呈 needs_user/要求显式旧轮次动作；`children[].reverted` 消费抑制 tombstone；`children[].integratedRound` 可选从 `integrationBranches[].integrated[]` 对照呈现。
故障面：旧账本仍可能出现同 childId 多 integrated 条目——按条目遍历优先同轮匹配，多旧轮返回 `integratedRounds` 列表 fail-closed 呈用户；显式旧轮次回退后当前轮抑制 tombstone 必须由 reinstate-child 或取消/新轮次解除，避免自动再集成。
退役判据：沿用 D-009@v1。

## D-unmapped-587@v1 advanceDefaultBranch 定位后并发交错、残余窗口安全边界与 refAdvanced 确定性恢复（禁止宣称绝对原子性）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-020@v1
锚点：未记录
最近确认：d95e11dc
理由：我独立复现确认（隔离 Git 仓实测 `.sillyspec/.runtime/temp/repro-external-findings.mjs`）：初始 main 无检出，afterResolve hook checkout main，update-ref 推进 main 后写后检查返回 `{ok:false, code:'default_branch_head_mismatch', mode:'update-ref', refAdvanced:true}`，main ref=newCommit 而新检出树 index/worktree 停在旧 defHead（status 出现暂存差异）。修订（2026-12-18）：① **双交错序拒绝零写**：在初始 `git worktree list --porcelain` 解析候选后调用 `hooks.afterResolve`；随后必须重新解析工作树拓扑并比较候选集合（路径+分支）。拓扑发生变化（初始无检出→afterResolve 出现 checkout，或初始有检出→afterResolve 切到其他分支/detached/消失/多候选）→ 在写入前 `default_branch_head_mismatch` 零写零账本（不调用 update-ref/merge），调用方可安全重试；重试按新拓扑走正确模式（worktree-ff 或 update-ref）恢复。② **残余窗口不可完全消除**：Git 无“ref 更新原子地绑定所有 worktree checkout 状态”的原语，重解析与写操作之间仍存在极短外部 checkout/切分支窗口；明确不宣称绝对原子性。通过新增可选测试钩子 `hooks.beforeWrite`（最终写前校验后、update-ref/merge 前调用，仅测试注入）确定性验证残余交错；同时保留写前 symbolic-ref/HEAD/真实 def ref/status 快照与写后真实 ref/HEAD/符号引用/status/其他分支 refs 复核。③ **写后失败状态**：残余窗口导致写后复核失败时返回 `refAdvanced:true` 并带 `mode`、`defBranch`、`defHead`（旧）、`newCommit`（实际推进）、`worktreePath`（若发现检出树，含未检出但在 update-ref 后出现的新检出）、`recovery:{ action:'manual_reconcile', ref:newCommit, ... }`（只读提示，不自动执行）。绝不自动回滚/重置/checkout/stash/覆盖该工作树与其他会话改动；P3/操作者必须先检查 `git -C <wt> status --porcelain=v1 -z`、`symbolic-ref HEAD`、`rev-parse HEAD` 与新旧树差异，再**手动/显式**选择安全恢复（操作者确认 worktree 无 tracked 本地改动后可显式 `reset --hard <newCommit>`——保留未跟踪文件；有本地改动必须保留/stash/人工合并），并据此核对或修复账本。④ **命令级透传**：`mergeToMain` 的 `errors[]` 与 `revertMerge` 失败回执均透传 `refAdvanced`、`mode`、`defBranch`、`defHead`、`commit:<newCommit>`（revertMerge 同时带 `reverted:<mergeCommit>`）、`worktreePath`、`recovery`；`mergeToMain` 在 `refAdvanced:true` 时绝不把 `lastMerge` 覆盖为 `failed`（保留原账本），`revertMerge` 任何 helper 失败零账本写；写前失败（非 refAdvanced）保持既有语义。⑤ **平台消费契约（P3）**：`default_branch_head_mismatch`/`default_branch_worktree_dirty` 带 `refAdvanced:true` 时不得自动重试同一命令/不得假定失败零写：必须读取回执 commit/ref、呈 needs_user 或先完成确定性核对与恢复；写前失败（无 refAdvanced）可重新取快照重试。⑥ **验证**：隔离仓覆盖 afterResolve 无检出→checkout 交错（零写拒绝、重试 worktree-ff 成功且无残留 status）、反向交错（检出→切走/detached 零写拒绝、重试 update-ref 成功）、beforeWrite 残余交错（refAdvanced:true，真实 ref 推进且工作树保留他人改动不被自动改写、命令级 JSON 透传字段、账本不回写 failed/保持原态、人工安全恢复后状态一致）、写后 afterWrite status/其他 refs 异常与重试恢复。
故障面：beforeWrite 之后的极端外部中断仍可能产生 ref 已推进而工作树未同步；只能通过命令级 refAdvanced 与确定性人工恢复收敛，禁止自动高权限修复；Git worktree 检出分工竞争属工具外部环境。
退役判据：沿用 D-009@v1。

## D-unmapped-588@v1 零交付证据复用 change-list 权威解析器并 fail-closed（解析失败 ≠ 合法空交付）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-021@v1
锚点：未记录
最近确认：d95e11dc
理由：我独立复现确认（隔离 Git 仓 `.sillyspec/.runtime/temp/repro-p3check-r4.mjs`：`ok:true, noop:empty_delivery, integrated 写入 1 条`）。修订（2026-12-18 r4）：① **单一真相源**：零交付证据不再自写正则，改用 `src/change-list.js` 的 `parseFileChangeListDetailed(design.md, { keepSillyspecDocs: true })`（与 flow done 交付面归因、plan 覆盖对账、design-facts 幻觉核验同一解析器；`keepSillyspecDocs:true` 使 `.sillyspec/docs/` 模块文档交付物计入声明面），声明路径再经 apply 同款 `filterDeliverableFiles` 过滤（`.sillyspec/changes|\.runtime|quicklog`、`meta.json`、platform 设施不计交付面）——剩余非空即 `declares_changes` 拒绝。② **节边界单一源**：把 `_parseFileListDetailed` 的节体切片抽为导出 `readFileListSection(designMdPath)`（标题 1～6 级 + 编号前缀容忍 + 按标题级别截断 + `<repo-key> 仓变更` 段头不截断），解析器、`detectFileListSectionIssue` 与零交付审计共用。③ **审计 fail-closed**：`parseFileChangeListDetailed` 新增可选 `audit` 收集器——表格首行非表头（无表头表格）、`*` 列表项（解析器新增识别 `*` 项目符号；其余形态）等被解析器丢弃但含路径样 token 的行记入 `audit.unparsed`；零交付证据发现 `unparsed` 非空 → `change_list_unparseable` 拒绝（不猜）。④ **空清单判定**：节缺失 → `change_list_missing`；节体空白（无任何非空行）→ `change_list_empty` 拒绝；节体仅含占位/「无」类标记或表头/分隔行 → 合法空清单（需 close-receipt/change-patch 证据在场，缺 → `evidence_missing`）；design 缺失/不可读 → `design_missing`/`design_unreadable`。⑤ **纯规范交付**：清单仅声明 `.sillyspec/changes/...` 等非交付设施路径时视为无交付面声明（与 apply 回放过滤同口径），允许 `empty_delivery`；声明 `.sillyspec/docs/` 模块文档而零 diff 仍拒 `declares_changes`。⑥ 错误回执 `zero_diff_no_evidence：<reason>`，`declares_changes` 附声明路径样本。
故障面：解析器升级（`*` 列表项识别）影响全部清单消费方（fileCount 判档/覆盖对账/归因）——仅扩大识别、不改变既有命中项；无法解析的清单一律拒绝写 integrated，由人工修正 design 或补交付。
退役判据：沿用 D-009@v1。

## D-unmapped-589@v1 doctor stale 判定覆盖全部生命周期活跃态且清理前现场复核（进度库不可读/他人所有权/已提交未交付均不自动清理）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-022@v1
锚点：src/worktree.js:2105
最近确认：d95e11dc
理由：我独立复现确认（隔离 Git 仓 `.sillyspec/.runtime/temp/repro-p3check-r4.mjs`：`revising/waiting/pending/blocked/failed` 五种阶段状态与「无进度库」均 `stale fixable:true` 且 `--fix` 后 `treeExists:false`）。修订（2026-12-18 r4）：① **活跃态全量**：进度库可读时，变更 ∈ 活跃注册表（`listChanges`）且任一阶段状态 ∉ {`completed`}（`in-progress/revising/waiting/pending/blocked/failed/stale`）→ `stale-active`（fixable:false，detail 列出阶段=状态）；阶段行不可读但变更活跃 → 同样 `stale-active`。② **进度库不可读/缺失** → `stale-unknown-active`（fixable:false）：无法区分孤儿与在用，与孤儿分支保守口径一致，不再降级为可清理。③ **他人所有权**：进度库可读且 `assertChangeOwnership` 对该变更返回 `blocked-active-owner`（owner 他人且心跳窗内）→ `stale-owned-by-other`（fixable:false）；无主/本人/窗口外按后续判定。④ **已提交未交付**：分类阶段调用 `hasUnappliedChanges`（含 integrated 短路与合并可达性短路），`hasChanges:true` → `stale-unapplied-commits`（fixable:false）；`stale-delivered-unapplied`/`stale-dirty` 既有判定顺序保留（delivered 未集成 → 脏 → 未落仓提交 → 普通 stale）。⑤ **清理前现场复核**：`fix && fixable` 分支不直接 cleanup，先重新读 meta/目录/git worktree 注册、重新查进度库活跃态与所有权、重新判定 delivered/脏/未落仓，任一命中 → 不清理并记 `unfixable`（`cleanup skipped (stale recheck): <reason>`）；`cleanup()` 内建 `hasUnappliedChanges` 护栏保留为第二道闸。⑥ **可清理面收窄**：仅「非活跃（未注册或全阶段 completed）∧ 无他人活跃所有权 ∧ 非 delivered 未集成 ∧ 无未提交交付改动 ∧ 无未落仓提交 ∧ 非 native-worktree」才 `stale fixable:true`。
故障面：无进度库的仓（仅 worktree 命令、未 init）不再自动清理过期树——需人工 `worktree cleanup`；`hasUnappliedChanges` 判定失败时保守视为有未落仓提交（不清理）；活跃变更的全阶段 completed（等待归档）仍可清理，但受清理前复核与 cleanup 护栏约束。
退役判据：沿用 D-009@v1。

## D-unmapped-590@v1 `worktree apply --json` 单一结构化回执（成功/失败全路径）与写入状态显式分类 `writeState`
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-023@v1
锚点：src/index.js:3712
最近确认：d95e11dc
理由：我独立复现确认（隔离 Git 仓真实 CLI：`--expect-round r2-…` 与 `--expect-round bad` 两路 stdout 均为空）。修订（2026-12-18 r4）：① **apply --json 全路径回执**：`worktree apply` 带 `--json` 时，参数错误（`invalid_argument` + `flag`）、跨仓 ctx 构造失败（`multi_repo_context_failed`）、锁失败（`apply_lock_failed`）、所有权拒绝（`change_ownership_denied` + `owner/lastActive/heartbeatMs`）、所有权/前置条件/冲突/幂等/账本写失败等结果面（`ok:false` + `error` 机器码 + `errors[]` + `expected/actual/mismatches/conflicts/warnings/commit/integrated/noop/hint` 等原字段）、未捕获异常（`apply_exception` + `message`）、成功与幂等路径（`ok:true` + 原 JSON 字段；主仓路径 `alreadyApplied`/无变更亦 JSON）全部由同一出口输出单一结构化 JSON 到 stdout（退出码保持：失败 1、成功 0）；`--json` 模式下内部 `console.log` 进度输出改道 stderr，保证 stdout 纯 JSON。② **error 码补全**：`applyToTargetBranch` 所有失败路径显式写 `result.error`（此前 `not_managed_child`/`target_branch_not_in_ledger`/`repo_unavailable`/`worktree_missing`/`base_anchor_missing`/`allow_list_violation` 等仅 `errors[]`），命令层兜底从 `errors[0]` 的 `^[a-z_]+(?=：|:)` 前缀派生。③ **writeState 显式分类**：`advanceDefaultBranch` 失败回执新增 `writeState`：`none`（写前零写：拓扑变化/身份不符/dirty/CAS 失败/写前快照失败）、`default_branch`（`refAdvanced:true`，默认分支已推进）、`other_ref`（默认分支未推进但 `unexpectedAdvances` 非空，其他分支/HEAD 被意外推进）；`mergeToMain` `errors[]` 与 `revertMerge` 顶层失败回执透传 `writeState`。④ **P3 消费决策表**：`writeState=none` → 零写可修正后重试；`default_branch`/`other_ref` → 禁止盲重试、禁止自动覆盖/重置，呈 needs_user 按 §9.3 只读核对与显式恢复序列处理；无 `writeState` 的旧回执按 `refAdvanced:true→default_branch`、`unexpectedAdvances 非空→other_ref`、否则 `none` 派生。契约 §7 第 8 条改写为该决策表，消除与 §9.3 的矛盾。
故障面：主仓（非 --target-branch）apply 内部进度 `console.log` 在 `--json` 模式改道 stderr——行为变化仅限 --json 调用方；`writeState` 为增量字段，旧消费方忽略安全。
退役判据：沿用 D-009@v1。

## D-unmapped-591@v1 sync-main 线性重放范围改按「默认分支可达排除」——不重复重放已进入目标分支历史的公共提交，账本 base 只作身份/改写/孤儿门，不以 merge-base 单值替换
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-024@v1
锚点：未记录
最近确认：d95e11dc
理由：我独立复现确认（隔离 Git 仓 + 真实 `linearReplayOnto`，脚本 `.sillyspec/.runtime/temp/repro-sync-main-r5.mjs`，git 2.45.1.windows.1）。**根因**：`src/master-branch-ops.js:198` 以 `rev-list --reverse --first-parent ${base}..${tip}` 为重放集；`syncMain` 重放后只更新 `rec.tip`（:640）不更新 `rec.base`，main 持续推进后 `base..tip` 必然包含「base 之后、分叉之前已进入 main 的公共提交」（同 SHA）。对已是 onto 祖先的公共提交 c 做 `merge-tree --merge-base=c^ onto c`（:205）是 diff3 三方合并而非「已包含」判定：公共提交触及的文件在 main 上被后续提交演进时，ours（v2）与 theirs（v1）相对 base（v0）同 hunk 不同内容 → 伪冲突（隔离仓实测 a.txt/ledger.txt 两文件，与平台仓 4 文件形态一致）。**修订（2026-12-19 r5）**：① **重放集 = `git rev-list --reverse --first-parent ^<onto> <tip>`**——排除 onto **全图可达**的提交（实测：默认分支含 merge commit 时，经第二父链进入的公共提交同样被排除；criss-cross 多共同祖先下 `merge-base` 单值选 A 时 `A..br` 仍把已在 main 的公共提交 B 列入重放集，而 `^onto br` 正确排除——**因此禁止以 merge-base 单值替换 base 作范围下界**，脚本 `.sillyspec/.runtime/temp/probe-revlist-r5.mjs`）。② **base 双门保留**：`isAncestor(base, onto)`（既有 `sync_main_base_orphaned`：main 历史改写/孤儿基线）不动；新增 `isAncestor(base, tip)` 不成立 → `sync_main_branch_rewritten` fail-closed（集成分支被重建/改写到不含账本 base 的历史；正常流程 tip 恒含 base——create 自 base 分叉、fast-forward/replay 后链根为 onto 均含 base）。base 不再参与范围计算，只作身份与改写门。③ **可观测跳过清单** `skipped:[{commit, reason}]`：自 base 第一父链起被排除的提交逐条列出——`already_in_default_branch`（公共提交）与 `squash_merged`（见④）；不静默截断。④ **squash 合入锚 `mergedThrough`**：`mergeToMain` 以单父 commit-tree 合入（:732），集成分支提交 SHA 不进 main 历史；merge 后再 sync-main（多轮集成或幂等重跑）时，`syncMain` 若 `lastMerge.status==='merged'` 且 `lastMerge.commit` 为 defHead 祖先：tip 树 == `lastMerge.commit^{tree}` → 内容已完整合入 → noop（`alreadyMerged:true`，不改 ref、不重放）；否则在 `^defHead tip` 第一父链上定位首个树等于该树的提交为 `mergedThrough`，`linearReplayOnto` 对 ≤ 锚的提交跳过（reason `squash_merged`），只重放其后新提交；链上找不到（分支被改写）→ 无锚走常规路径，重放冲突时追加 warning `branch_already_squash_merged:<repo>` 提示用户。`lastMerge.status==='reverted'` 不设锚（反向撤销后内容需正常重放）。⑤ **重映射语义**：`remapEntry`（:617-631）对 integrated/priorRounds 中**已是 defHead 祖先**的锚静默——不改写 commit、不打 `replayEmpty`、不警告 `*_anchor_not_in_replay`（已入 main 无需重映射；修复前该形态会被公共提交的 empty 映射误打 `replayEmpty`，导致 revert-child 对已合入子包误判）；其余重映射（`rebasedFrom` 累计、`empty→replayEmpty` 打标、priorRounds 同覆盖）不变；`revertedChild[]`（append-only tombstone）与 `baseBindings[]` 不在 syncMain 重映射范围（现状），本修订不触碰。⑥ **真冲突 fail-closed 不变**：重放集内真实冲突仍 `sync_main_conflict` + `conflicts[]`，ref/账本零改，不自动裁决。⑦ **noop/fast-forward 路径不变**：`^onto tip` 为空且 tip≠onto → 集成分支无提交快进（既有）；`isAncestor(defHead, tip)` → syncMain 早退（既有）。
故障面：`skipped[]` 与 `alreadyMerged` 为回执增量字段（旧消费方忽略安全）；`replayed/mapping` 不再含公共提交条目（修复前含——P3 若以 mapping 条数对账须改读 skipped，契约 §11 登记）；`sync_main_branch_rewritten` 为新错误码（旧行为：base 不在 tip 历史时静默按 base..tip 重放非本集成分支提交）。squash 锚依赖 `lastMerge.commit` 在 main 历史中——main 被 revert-merge 后 status=reverted 不设锚，正常重放。
退役判据：沿用 D-009@v1。

## D-unmapped-592@v1 squash 合入后的幂等与锚语义——`already_merged` 须按「集成分支当前内容已完整合入」判定，合入锚识别覆盖三方合并树形态，载体锚链外登记为已知边界
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-026@v1
锚点：src/master-branch-ops.js
最近确认：d95e11dc
理由：我的判断（2026-12-19 审查返修，隔离仓 `%TEMP%/r5-probe/a-probe.mjs`、`c2-probe.mjs` 独立复现）：① **单一 helper `squashMergeAnchor({ repoRoot, mergeCommit, defHead, tip })`**（src/master-branch-ops.js，模块内共享不导出）：取 `sTree = <mergeCommit>^{tree}`、`sParent = <mergeCommit>^`（merge-to-main 单父提交的父 = 合入时默认分支 HEAD）；沿 `^defHead tip` 第一父链自 tip 向下逐候选 c：`tree(c) == sTree` 命中；否则 `git merge-tree --write-tree <sParent> <c>` 结果树 == sTree 且无冲突命中（**三方合并树形态**——精确复现 mergeToMain `merge-tree defHead tip` 的合入语义，不依赖账本新增字段）；候选为 tip 本身 → `fullyMerged:true`；其余命中 → `anchor:c`；均不命中 → `anchor:null`。② **syncMain** 改用该 helper：`fullyMerged` → noop `alreadyMerged`（不改 ref）；`anchor` → `mergedThrough`；`null` → 无锚常规重放 + 冲突时 warning（既有）。③ **mergeToMain 幂等判定改按内容**：`lastMerge.status==='merged' ∧ commit ∈ 默认分支祖先` 时调同一 helper，仅 `fullyMerged` 才 `already_merged`；否则（集成分支有新轮次交付，或合入后内容已变）落入正常路径——四元组重验（旧 joint 的 tip 不符 → `merge_four_tuple_mismatch` 拒绝，要求重跑联验）→ 合入新提交 → `lastMerge` 覆盖为新 commit。该判定缺陷在 r5 之前即存在（squash 后直接 apply 新轮次再 merge-to-main 同样被静默跳过），r5 的 sync-main 放行使其更易到达，一并修订。④ **linearReplayOnto 防御**：`mergedThrough` 把重放集切光时不再走 fast-forward（会把 tip 移到 onto 使载体锚失祖），改 noop 不改 ref；失败路径也返回 `skipped[]`。⑤ **已知边界登记（不改逻辑）**：squash 载体锚被跳过后不在新 tip 第一父链上——`revert-child` 在 `lastMerge=merged` 时本就先拒 `revert_child_requires_revert_merge`（正确路径是 revert-merge）；revert-merge 后未重跑 sync-main 直接 revert-child → `revert_child_commit_not_ancestor` fail-closed（错误信息提示先 sync-main 恢复锚）；下一轮 apply 的 patchBase 取该链外锚属正常 3-way 语义（pre-image 取载体状态，与兄弟改动不重叠则干净、重叠则 fail-closed），审查标注「源码推演未实测」——登记 design 风险登记与契约 §11.3，不扩 apply/revert-child 范围。⑥ CLI：`already_merged` 幂等重跑同样输出 D-025 引导行；E2E 补「--json 不含引导行」断言。
故障面：merge-to-main 幂等重跑在「合入后集成分支又有 apply 但未经联验」时由 `already_merged` 改为 `merge_four_tuple_mismatch` 拒绝——方向 fail-closed（要求重跑联验再合入），P3 消费既有码无需改 DTO；三方合并树形态的锚识别每候选一次 merge-tree（链长通常个位数）。
退役判据：沿用 D-009@v1。

## D-unmapped-593@v1 交付处置唯一权威判定源 `assessBranchDelivery`——按「当前有效交付轮次在默认分支的实际内容位置」逐轮次判定，区分历史合入事实与当前交付完整合入；所有消费者同源
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-027@v1
锚点：src/master-branch-ops.js
最近确认：d95e11dc
理由：我的判断（2026-12-19 独立复现 `.sillyspec/.runtime/temp/repro-r6-drop.mjs` 后设计）：① **判定源**：`src/master-branch-ops.js` 新导出同步纯函数 `assessBranchDelivery({ repoRoot, rec })`——以集成分支第一父链（`rev-list --first-parent ^<defHead> <tip>`，自 tip 向下）为坐标，复用 r5 `squashMergeAnchor`（:277-291）定位 squash 合入锚（`lastMerge.status==='merged'` ∧ `lastMerge.commit` 为 defHead 祖先；reverted/failed/null 不设锚），对 `integrated[]` 每个条目及其 `priorRounds[]` 逐轮次给出 `disposition`：`empty`（`empty:true` 无 git 内容）/ `merged`（commit 是 defHead 祖先，或位于第一父链锚位置及更早）/ `pending`（锚之后、或无锚且非祖先）/ `unknown`（对象不可读、commit 非 tip 第一父链成员、分支缺失而有记录、defHead 不可解析）；并计算 `unmanaged[]`（锚之后第一父链上不属于任何轮次提交、也不属于 `revertedChild[].to/from` 处置动作的提交——手工提交/来源不明内容）。单仓 `state ∈ {none, fully_merged, pending, waived, unknown}`：有 unknown → unknown；有 pending 轮次或 unmanaged 非空 → pending；轮次全 empty/merged → fully_merged；无轮次且无 unmanaged → none。② **多仓/父级聚合**：`assessParentDeliveries({ specBase, parentDir, repoRoots? })` 逐 `branches[]` 记录评估并聚合 `blockers[]`；`repoRoots` 同步解析复用 `parseRepoRegistry`（静态引入，不复制 YAML 规则）。③ **消费者同源**（禁各自推断 `lastMerge.status`）：`dropBranch`（pending → 普通 refused、`--force` 打 tag 放行并回执 `delivery.state`；unknown → 普通与 `--force` 均拒 `delivery_unknown`；fully_merged → `cleanupOnly:true`；waived → 放行标 `deliveryWaived:true`；none → 放行不标 cleanupOnly）；`mergeToMain`（`already_merged` 仅当 state=fully_merged；成功合入后自验 state 并写 `lastMerge.rounds[]/targetTip/defBranch/defHeadBefore`——D-029）；`syncMain`（r5 `alreadyMerged` noop 改用同一判定；回执 `branches[].delivery`）；`revertChild`（`revert_child_requires_revert_merge` 仅当**当前轮次** disposition=merged；priorRounds 中 merged 轮次不参与反向、回执 advisory `mergedRoundsInMain`，`revertedRounds` 只计实际反向——防「集成分支撤销已合入轮次」经后续 squash 合入把撤销带入 main）；`master status --json` `integrationBranches[].delivery`（state/轮次清单/unmanaged/waiver）供 P3 消费。④ **边界**：bootstrapDirect/baseBindings 子包不经集成分支 apply、`integrated[]` 无条目 → 不产生 pending，快照列 `boundChildren`；已回退（revertedChild tombstone）轮次不在 integrated、其 from/to 排除于 unmanaged；reinstate 后重新 apply 产生新条目按常规判定；多仓部分合入逐仓独立、聚合任一仓 pending/unknown 即阻断；历史改写（`lastMerge.commit` 非 defHead 祖先）→ 无锚 → 非 ancestor 轮次一律 pending（不猜内容等价）。
故障面：评估需若干 git 调用（每仓 rev-list + 锚定位）；`status --json` 多仓大链时成本上升——可接受（只读）。`revert-child` 跳过已合入 prior 轮次为行为变化（此前整链拒绝）——方向：允许回退未合入轮次、禁止撤销已合入轮次。
退役判据：沿用 D-009@v1。

## D-unmapped-594@v1 父包归档硬门——存在受管集成交付事实的 MASTER 须「当前交付全部处置」方可归档；放弃交付须正式审批（waive-delivery）；入口/准入/终写/自愈/旁路同源
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-028@v1
锚点：未记录
最近确认：d95e11dc
理由：我的判断（2026-12-19）：① **硬门本体**：`verifyDeliveriesDisposed({ specBase, parentDir })`（master-branch-ops.js 导出）——`master-branch.json` 不存在 → `{ok:true, skipped:'no_integration_ledger'}`（历史 MASTER/普通变更零约束）；存在 → `assessParentDeliveries` 逐仓，`state ∈ {none, fully_merged, waived}` 放行，否则 reasons `delivery_pending:<repo>:<childId@round,…>` / `delivery_unknown:<repo>:<reason>` / `delivery_waiver_invalid:<repo>:<reason>`。不读 `lastMerge.status` 作判据（空交付/自举/多仓各自满足即可）。② **同源接线**：归档入口 `verifyJointBeforeArchive`（src/master-status.js:1574，`run archive` stage.js:91/541 调用）并入 reasons；准入 `checkAdmission`（:592）`act==='archive'` 加 reasons、`parent-close` 仅 nextParts 提示不阻断（联验必须先于合入，四元组要求 main HEAD 未变）；终写守卫 `verifyJointArchiveEvidence`（complete-handlers.js:1166，锁内 rename 前）加 reasons——自愈 selfHeal 走同函数传归档目录同源；完成门 `collectJointOnExecuteDone`（gates.js:1641）仅 advisory（console.warn 列 per-repo pending，不阻断 execute 收口）；旁路 `change-delete`（change-delete.js，对受管父包零守卫）加门：dry-run 回执 `delivery` 面板，`--confirm` 时 pending/unknown 拒绝 `delivery_undisposed`。`progress update-step/complete-stage` 对受管 archive 既有拒绝不变。③ **放弃审批**：新命令 `master branch waive-delivery --change <父包> --repo <key> --approval <approvals/xxx.json> --reason <文本> [--expect-tip <sha>] [--json]`——校验审批文件在父包目录内、JSON 含 `decision:"waive_delivery"` ∧ `project/parentId/repo` 与账本一致 ∧ `approver` 非空 ∧ `pending[]` 与**当前**评估 pending 集合一致（childId@deliveryRoundId#commit）→ 写 `branches[repo].deliveryWaiver = { approvalRef, approvalSha256, pendingKey(规范化键 sha256), reason, at }`；评估时 waiver 有效（文件在场 ∧ sha 一致 ∧ pendingKey 与当前 pending 一致）→ state `waived`。新轮次再 pending → pendingKey 失配 → waiver 失效（旧审批不得授权新交付）。清除：新合入使 pending 为空后 waiver 自然失效；显式 `--revoke` 删除条目。④ **历史 MASTER/普通变更**：无 `master-branch.json` 一律放行；受管但 `branches[]` 为空（从未建集成分支）亦放行。
supersedes：D-025@v1（用户 2026-12-19 r6 派单批准新增硬门）
故障面：硬门使「未合入就归档」由放行变阻断——存量在途父包若已习惯先归档需先 sync-main + merge-to-main 或走 waive-delivery；`change-delete` 对受管父包新增拒绝面。
退役判据：沿用 D-009@v1。

## D-unmapped-595@v1 merge-to-main 机器可读合入证据——回执 `merged[].evidence` 与账本 `lastMerge.rounds/targetTip`，P3 patrol 不得以 `lastMerge.status=merged` 补记 executed
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-029@v1
锚点：未记录
最近确认：d95e11dc
理由：我的判断（2026-12-19）：① **账本增量**（向后兼容）：`mergeToMain` 成功写 `lastMerge = { status:'merged', commit, at, defBranch, defHeadBefore, targetTip, rounds:[{childId, deliveryRoundId, commit}], priorRoundsCount }`——`rounds` 为合入时刻 `integrated[]` 快照（证明「本次合入覆盖哪些轮次」的历史事实）。② **回执证据**：`merged[]` 条目 `status==='merged'` 增 `evidence:{ mergeCommit, defaultBranch, mainHeadBefore, targetTip, integrationBranch, rounds[], assessed:'fully_merged' }`（合入后判定源自验）；`already_merged` 增 `evidence:{ mergeCommit: lastMerge.commit, anchor, targetTip: 当前 tip, rounds: 当前轮次快照, assessed:'fully_merged' }`。失败语义：`ok:false` 时该仓不出现在 `merged[]`（或仅 `partialMerge`/`errors[]`）；`merge_four_tuple_mismatch`/`merge_conflict` 等失败码不变。③ **快照同源**：`master status --json` `integrationBranches[]` 增 `delivery:{ state, rounds:[{childId, deliveryRoundId, disposition}], unmanagedCount, waiver }`，并保留 `lastMerge`（含 rounds）透传。④ **P3 消费规则**（契约 §12）：`executed:true` 仅当 (a) `master_merge_to_main` 回执该仓 `status==='merged'` ∧ `evidence.mergeCommit` 为当前默认分支祖先 ∧ `evidence.rounds` 覆盖目标轮次，或 (b) 回执 `already_merged` ∧ `evidence.assessed==='fully_merged'`，或 (c) 快照 `integrationBranches[].delivery.state==='fully_merged'`；仅 `lastMerge.status==='merged'` 不足以判定；`delivery.state ∈ {pending, unknown}` 一律不补记 executed（unknown 转 needs_user）。
故障面：旧版本 CLI 回执无 `evidence`——P3 对无 `evidence` 的回执按「不可证」处理（needs_user），不得降级为按 lastMerge 推断。
退役判据：沿用 D-009@v1。

## D-unmapped-596@v1 合入前联合验收统一判定源 verifyJointForMerge——merge-to-main 须以联验当前有效+必需子包精确对应+证据完整+git 四元组全部成立为前提，已归档子包同源计入
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-030@v1
锚点：design.md##P0 返修（2026-12-19 r7）###返修设计 1
最近确认：d95e11dc
理由：我的判断（2026-12-19 独立复现后设计）：① master-status.js 新导出同步纯读 verifyJointForMerge({specBase,parentId,cwd})（与仓无关锁内一次）——复用 inspectMaster（账本健康/活动归档父目录/relationConflicts）、joint.current.revision==active、validateJointRecord（schema/project/parentId/verdict accepted/计数/子包身份轮次/证据结构）、verifyParentQaCurrent+checkJointReportRefs+verifyEvidenceRef（qaAltForChild 归档留档回退）+childEvidenceCoverage（派生集合一一对应）；新增必需子包集合精确对应（childDeliveryRounds↔requiredChildren 按 childId 双向全等：空/缺/重复/多/不在 active 清单一律拒）+ 逐子包 identityOk∧delivered∧roundState==='delivered'∧轮次一致（inspectChild 同源，含 dir_duplicated/dir_missing）。② fourTupleCheck 瘦身：保留 git 四元组+字段缺失；子包轮次改 findChildOwnershipForParent 同源解析活动/归档归属（并存歧义拒）——已归档子包放行；evidenceRefs sha 移交判定源（需 qaAltForChild）。③ 单一新码 merge_joint_invalid+reasons[]（复用既有 reason 字符串）；依赖方向 master-status→master-branch-ops 不变，mergeToMain 动态 import 破循环。

## D-unmapped-597@v1 mergeToMain 锁升级（主仓锁⊃master 锁）+ 锁内判定序 + advanceDefaultBranch 前 sha 写前复核 + 合入前/归档后重验语义区分 + already_merged≠联验有效
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-031@v1
锚点：design.md##P0 返修（2026-12-19 r7）###返修设计 2
最近确认：d95e11dc
理由：我的判断（2026-12-19）：① withMainRepoLock 内嵌 withStrictLock({kind:'master',key:parentId})（与 apply worktree-target-apply.js:509 同序，checkOrder 守卫；timeoutMs 60s），锁键与 acceptJoint/apply 同源同一把锁。② 判定序：判定源锁内一次（fail→全部仓拒 merge_joint_invalid，不覆写 lastMerge=failed——联验无效是前置事实不抹 r6 D-027 历史合入事实）→ 逐仓 verifyPreconditions → already_merged（历史事实语义，先于联验有效性，不推进 main）→ fourTupleCheck git 四元组 → merge-tree/commit-tree → advanceDefaultBranch 前重算 joint 与必需子包 ownership sha 对比判定源快照（变化→merge_joint_changed_during_merge 零推进）。③ 语义区分：合入前重验含 git 四元组（main 未动）；归档重验 verifyJointBeforeArchive 不含（合入推进 main 后归档不得永久失效）；两入口共享联验有效性 reason，差异仅 git 锚。④ already_merged 的 evidence.assessed=fully_merged 证明内容已完整合入的历史事实，不证明联验当前有效，P3 不得反推。

## D-unmapped-598@v1 当前轮次交付证据核验 verifyCurrentRoundIntegrated——delivered 子包当前轮次须在归属仓 integrated[] 有当前条目（priorRounds/旧 lastMerge 不算）；合入/归档/幂等/drop 同源 fail-closed；同内容复用须有 reusedContent 证据
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-032@v1
锚点：design.md##P0/P1 返修（2026-12-19 r8）###返修设计 1
最近确认：d95e11dc
理由：我的判断（2026-12-19 独立复现后设计）：① master-branch-ops.js 新导出纯读 verifyCurrentRoundIntegrated({specBase,parentId,parentDir?})——对 active.children 中 roundState=delivered 的子包（必需与可选同等），按 master-repos.json childRepos 逐归属仓核验 branches[repo].integrated[] 须有当前条目 childId ∧ deliveryRoundId===ownership 当前轮次（精确——priorRounds/lastMerge.rounds/mergeHistory.rounds 一律不算）；bootstrapDirect 以 baseBindings 在场为证据不要求 integrated；childRepos 不可解析 fail-closed；empty:true 与 reusedContent:true 计入；无 master-branch.json skipped。② 同源接入：verifyJointForMerge ⑧（合入门链路闭合）、verifyJointBeforeArchive（归档门）、verifyDeliveriesDisposed 新维度 delivery_round_unintegrated（drop/change-delete/完成门 advisory 不依赖 joint）、mergeToMain 锁内幂等分支前。③ 同内容重新交付（r6 已知边界①关闭）：apply 落空且双锚未命中时做内容复用识别——deliveryPaths 逐路径 worktree hash-object blob == tip 树 blob ∧ 上一轮非空 integrated 在场 → 写 {deliveryRoundId:rN, commit:上一轮载体, reusedFrom, reusedContent:true}（noop reused_content）；无上一轮/不符保持 unresolved fail-closed；revert-child 对 reusedContent 元素跳过反向。④ 显式行为变化：r2 未 apply 时合入由误合入改拒 merge_joint_invalid(round_delivery_missing)零推进不覆写 lastMerge；归档/drop/change-delete 由放行改阻断；already_merged 由 ok 改拒；历史账本缺 master-repos.json 时 fail-closed。

## D-unmapped-599@v1 mergeToMain 每仓正式推进前完整重验判定源——失效即停止后续仓写入、partialMerge 如实、不回滚不重试（替代仅 sha 快照）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-033@v1
锚点：design.md##P0/P1 返修（2026-12-19 r8）###返修设计 3
最近确认：d95e11dc
理由：我的判断（2026-12-19）：每仓 advanceDefaultBranch 前重跑完整判定源（verifyJointForMerge 全量 + verifyCurrentRoundIntegrated；sha 比对保留为快速路径）；!ok → 本仓 merge_joint_invalidated_during_merge（reasons[] 透传此刻判定源结论）零推进 → stopped:'joint_invalidated' 停止后续仓写入（未尝试仓 partialMerge status 'skipped'）→ 不回滚已合入仓、不自动重试；四元组/冲突/CAS 仓级失配不触发停止（既有逐仓独立语义不变）；r7 的 merge_joint_changed_during_merge 统一并入新码。

## D-unmapped-600@v2 同内容复用按当前 tip 实际交付内容核验（v2：载体核验保留为合取条件；内容差异不进 apply 直接 conflict）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-034@v2
锚点：design.md##P0/P1 返修（2026-12-19 r9）###返修设计 1
最近确认：d95e11dc
理由：我的判断（2026-12-20 实施期修正）：① 复用合法前提 = 「当前 tip 上交付路径集实际内容 == worktree」∧「载体上 == worktree」合取——载体核验保留（reusedFrom 语义条件）。② 不符按 mismatch 分类：内容差异（tip 有 ∧ worktree 有 ∧ blob ≠）→ 直接 target_branch_apply_conflict 零写（不生成 patch、混合差异整体拒）；仅存在性差异（兄弟删/加回）→ forceBase=tip 重算走真实 apply 恢复；重算为空 → 零交付四分类。design 返修设计 1 与契约 §15.1 已按此修正，本版与代码对齐。

## D-unmapped-601@v1 CRI 消费 assessBranchDelivery disposition——交付提交脱链（unknown）阻断合入/归档/drop/联验签发；unmanaged 不阻断合入但回执登记；acceptJoint 签发前预检不落盘
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-035@v1
锚点：design.md##P0/P1 返修（2026-12-19 r9）###返修设计 2
最近确认：d95e11dc
理由：我的判断（2026-12-19）：① CRI 对 integrated 当前条目（非 empty）消费 assessBranchDelivery 的 rounds disposition（不另算祖先——squash 锚/重映射/历史载体/empty/reused 由 r6 判定源兼容）：unknown → round_delivery_commit_unknown:<childId>@<round>:<repo>:<basis>；merged/pending 放行；reused 条目按 reusedFrom.commit 同判；CRI 加可选 repoRoots（无 roots 跳过 disposition 核验并 entries 标 dispositionChecked:false——mergeToMain/disposed 有 roots 强制）。② 消费点同源：合入门 ⑧/归档门/disposed/drop/幂等自动获得。③ acceptJoint 签发前预检 CRI——脱链时拒不落盘。④ unmanaged 不阻断合入（合法冲突解决/人工集成交付），mergeToMain 回执 warnings unmanaged_commits:<repo>:<n> + evidence.unmanaged[]；归档门维持 r6 pending 阻断；脱链（unknown）与 unmanaged 严格区分。

## D-unmapped-602@v1 bootstrapDirect 逐归属仓核验——childRepos 解析归属仓 → 该仓分支记录 baseBindings 含 (childId, 当前轮次) → 有 roots 时绑定 base 可解析且为默认分支 HEAD 祖先；禁止跨仓汇总匹配
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-036@v1
锚点：design.md##P0/P1 返修（2026-12-19 r9）###返修设计 3
最近确认：d95e11dc
理由：我的判断（2026-12-19）：CRI bootstrap 分支按 childRepos[childId] 逐归属仓：缺失/空 → repo_unresolved；该归属仓分支记录缺失 → branch_missing；无任何绑定 → unbound；有绑定但轮次失配 → stale；提供 repoRoots 时绑定 base 在归属仓可解析 ∧ 为该仓默认分支 HEAD 祖先 → 否则 round_delivery_bootstrap_base_stale；无 roots 时 entries 标 baseVerified:false 不拒。codeAvailable 完整 evaluateBindingEvidence 仍由 master-cli 既有路径承担（登记边界）。

## D-unmapped-603@v1 squash 锚候选合法性——锚之前不得存在无独立合入证据的轮次（人工 revert 载体不得充当合入锚）；sync-main 锚口径与 assess 同源
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-037@v1
锚点：design.md##P0/P1 返修（2026-12-19 r9）###独立对抗审查返修（2026-12-20 task-49）
最近确认：d95e11dc
理由：我的判断（2026-12-20）：① makeSquashAnchorAllowed 回调——候选锚 c（chainIdx 有）之前（更旧，rIdx > cIdx）的每个轮次须有独立合入证据（defHead 祖先 ∨ validHistory targetTip 承载），否则 c 不作锚（含 tip 快速路径）；拒绝后轮次回 pending、撤销提交列 unmanaged（reasons squash_anchor_rejected:<child>@<round>）。empty/replayEmpty 轮次跳过校验（非真实载体）。② assess 与 syncMain（mergedThrough）同源消费回调。③ sync-main 锚口径与 assess 对齐：targetTip 仍在第一父链时直接取 targetTip（经 effectiveMergeHistory 内容承载校验），不在链才回退内容锚——不再把等树压顶提交误跳。④ 不做逐轮次内容核验（merge-tree(defHead, r.commit) 对「后续轮次改同文件」的旧轮次会 add/add 冲突误判），合入后 histHit 对被人工撤销轮次仍判 merged 登记为边界（回执 mergeHistory[].unmanaged 留账可审计）。

## D-unmapped-604@v1 replayEmpty 条目按已证空交付处置（merged/replay_empty）；tombstone 随 sync-main mapping 重映射；apply 锁内按 name+repo 取记录；归档门三处补传 cwd
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-038@v1
锚点：design.md##P0/P1 返修（2026-12-19 r9）###独立对抗审查返修（2026-12-20 task-49）
最近确认：d95e11dc
理由：我的判断（2026-12-20）：① iterDeliveryRounds 透传 replayEmpty；assess 对「不在链 ∧ replayEmpty ∧ 对象可读」→ merged(replay_empty)——与 apply 侧「replayEmpty 非真实载体」口径一致；对象不可读仍 unknown（fail-closed；gc 长尾登记边界）。② 锁内 find(b.name===branchName && (b.repo||'main')===repoKey)（与锁外 entry 同口径）；复审 P3 锁外亦归一化 (b.repo||'main')===requestedRepo。③ syncMain 用同一 mapping 重映射 revertedChild[].to/from/priorRounds[].commit（空映射保持旧 SHA——sanctioned 流程不可达，登记）。④ 三处调用补传 cwd；归档门强制核验 disposition。

## D-unmapped-605@v1 unmanaged 审计留账——mergeHistory[] 持久化 unmanaged；drop 过滤器 missing/commit_unknown 分治正则；already_merged 分支不登记 unmanaged；apply advisory 留痕
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-039@v1
锚点：design.md##P0/P1 返修（2026-12-19 r9）###独立对抗审查返修（2026-12-20 task-49）
最近确认：d95e11dc
理由：我的判断（2026-12-20）：① mergeFacts 持久化 unmanaged（随 lastMerge/lastSuccessfulMerge/mergeHistory[] 留账，P3 patrol 与归档后审计同源）。② missing（无 basis）贪婪到行尾、commit_unknown（basis 恒在不含冒号）非贪婪——分治。③ 删死码 spread，契约 §15.2 改为「仅 merged 分支登记」。④ advisory prior_round_path_drifted_on_tip:<path>（不改行为）；carrier_mismatch 时 warning 达意提示（design 清单改「无」或做真实修改）。

## D-unmapped-606@v2 bootstrap 核验与 binding.base 热修并存口径——写者 base 字段保留为信息字段（写入时默认分支 HEAD），CRI 不消费；核验以 evidence.commit + rec.base + liveness 为准
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-040@v2
锚点：design.md##P0 返修（2026-12-20 r10）###独立对抗审查返修（2026-12-21 task-53）
最近确认：d95e11dc
理由：我的判断（2026-12-21）：① r10 核验链为准（用户派单方向：evidence.commit 可达 + rec.base 仓库基线 + 文件面 liveness——比热修「binding.base 为 HEAD 祖先」更完整，后者只是绑定时刻锚，不核交付提交可达与存活）；② 热修的 binding.base 字段**保留为信息字段**（写者继续写 base=defHead，不删——已归档变更的行为不推翻、字段无害且有审计价值：绑定时刻的默认分支 HEAD）；③ CRI 明确不消费 binding.base（仓库基线只取分支记录 rec.base）；④ 测试调和：r10 两处「绑定无 base 字段」断言改为「CRI 不消费 binding.base」（删 base 仍 bound、bogus base 仍 bound）；热修回环用例「删 base → 合入门拒」改为 r10 语义（无 base → 仍 bound；evidence 缺失 → evidence_missing 拒）；⑤ worktree 收口前 merge main，以合并树重跑 master-cli-branch / gate / e2e 三文件。落选：回退 r10 改读 binding.base（放弃 evidence.commit 可达性与 liveness，且 binding.base 是绑定时刻 HEAD 而非仓库基线，语义错位）；删除热修字段（推翻已归档变更，无必要）。

## D-unmapped-607@v2 复用合取补全——形态 A/B 路径集 = 载体变更集 ∪ 本轮 delta；声明交付面 ⊆ 载体变更集；删除类 delta ∈ 载体；check-only 同源（含硬失败同码）
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-041@v2
锚点：design.md##P0 返修（2026-12-20 r10）###独立对抗审查返修（2026-12-21 task-53）
最近确认：d95e11dc
理由：我的判断（2026-12-21）：① 形态 A/B 统一「同一合取」的真实含义 = 对「载体变更集 ∪ 本轮 delta 路径」同时做 tip 核验与载体核验（classifyFormBReuse 单一入口，形态 A 同口径 extraPaths）——tip 内容差异 → conflict 零写；载体不含 delta → same_content_no_carrier；后代基线载体含 delta 内容（兄弟把载体路径改回 X1 内容）→ 合法复用不一刀切。② 追加约束：design 清单声明的交付路径 MUST ⊆ 载体变更集（declaredDeliveryPaths 与零交付四分类同口径解析；声明了载体之外（由兄弟承载）的路径 → 不复用，落零交付四分类：清单声明该路径 → declares_changes 拒、清单声明无 → empty_delivery 本轮无新交付）；删除类 delta MUST ∈ 载体变更集（载体从未含的删除不是可复用交付）。③ check-only：apply --3way 硬失败（退出码非 0 ∧ 无 unmerged）→ integrated_commit_unresolved 与正式路径同码；落空后走 classifyFormBReuse，unresolved 子类同码。用户裁决方案 A 维持（共享载体方案 B 落选）；契约 §15.6.2「形态 B 不再写 reusedContent」修正为「合取成立才写、reusedFrom 恒真含本轮交付面」。

## D-unmapped-608@v1 自举交付删除面判定以本子包交付面为准——files∩deleted 按删除面判（不判 delivery_deleted）；change-patch deleted 限定本子包 files
状态：implemented
变更：2026-12-18-master-integration-reliability
原编号：D-042@v1
锚点：design.md##P1 返修（2026-12-21 r11）###返修设计：删除面判定以「本子包交付面」为准
最近确认：d95e11dc
理由：我的判断（2026-12-21）：① evaluateLiveness 的 files 循环跳过 deleted 集合中的路径——files∩deleted 路径是删除交付，其是否被恢复由 deleted 循环判 delivery_delete_undone（blobId(defHead,f)!==null → 拒；===null → 放行），不得在 files 循环按 HEAD 缺失判 delivery_deleted。② readDeliveryEvidence 的 change-patch 分支：deleted 从 git diff --diff-filter=D baseline..head 全窗口计算改为与 files（本子包 scope rows 投影，含删除路径）求交——其他变更在窗口内的删除不入本子包删除面。apply-manifest 分支不动（manifest.deleted 由写者按子包自身 diff 写入）。③ 保持 fail-closed：非删除面 files 路径在 HEAD 缺失仍 delivery_deleted；本子包删除面被恢复仍 delivery_delete_undone。④ 无新错误码/状态字段；共享模块单一口径同时覆盖 codeAvailable / CRI / attest 候选 / revalidate。落选：在 CRI 层另判（会与 master-cli codeAvailable 口径分叉）；把 deleted 改成从 manifest 写者补字段（change-patch 无写者字段可改）。

## D-unmapped-609@v1 不采用方案 A——最小证据（延期分析只写 rationale 散文）
状态：rejected
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-007@v1
锚点：未记录
最近确认：edf12512
理由：落选。
否决理由：四类延期区分与遗忘风险只存在于 rationale 散文，审查只能语义判、盲测不可统计；对 C3 的承载力度弱
复潮条件：盲测显示 deferrals[] 结构化零增益（kind 零误判且审查从不依赖）→ 可退化回 A

## D-unmapped-610@v1 不采用方案 C——评估证据冻结绑定确认
状态：rejected
变更：2026-12-21-master-delivery-boundary-routing
原编号：D-008@v1
锚点：未记录
最近确认：edf12512
理由：落选。
否决理由：冻结不增加正确性（审查仍需语义判）却触及 approveDelivery 批准核验面（C11 边界模糊），pendingQuestion 新字段需 deliveryStateIssues 核验分叉
复潮条件：真实案例出现「评估证据在确认期间被篡改导致用户批准了未见过的评估」→ 复潮冻结方案

## D-unmapped-611@v1 跨仓承接与平台仓双账治理口径
状态：implemented
变更：2026-12-21-micro-sillyhub-card
原编号：D-001@v1
锚点：未记录
最近确认：24a74fa5
理由：我的判断（AskUserQuestion 已发，30 分钟超时未答，按推荐选项推进，用户可事后否决）：C2 账本留在 sillyspec 仓 MASTER 子包目录，平台仓只作交付目标仓——`sillyspec local register-repo sillyhub <multi-agent-platform 根>` 注册跨仓 key；C2 design.md frontmatter 写 `repo: sillyhub`；父包 master-repos.json 的 childRepos C2 绑定为 `["sillyhub"]`；`sillyspec master start-child 2026-12-21-micro-sillyhub-card` 在平台仓建树；计划中平台侧任务卡 frontmatter 写 `repo: sillyhub`，代码提交落平台仓。双账治理：平台仓自身 `.sillyspec/` 账本零写入、零认领（其自管变更继续走平台仓自己的流程），C2 的变更文档/进度/归档全部在 sillyspec 仓的 MASTER 账本。
故障面：若平台仓 `.sillyspec/` 被误写（如 flow start 在平台仓跑），会与平台仓自管账本冲突；execute 跨仓任务 worktree 落在平台仓时 cwd 必须锁定 repo key，不得污染主仓。
退役判据：平台侧改为独立立项流程或 MASTER 原生支持多仓子包后重议。

## D-unmapped-612@v1 micro 文档形态原生识别判据（消费契约 micro-doc-shape v1）
状态：implemented
变更：2026-12-21-micro-sillyhub-card
原编号：D-002@v1
锚点：未记录
最近确认：24a74fa5
理由：唯一判据为 change 目录 `flow-state.yaml` 的 `mode: micro`（契约 micro-doc-shape v1，C1 冻结）；配套形态为 `micro_anchor`（title/input/criteria/scope/approach/risk/checks）、`approval`、`spec_baseline.kind=micro`、`verify_plan`、`risk_recheck`、`auto_ticked`，以及 `tasks.md`（micro 形态）与 `close-receipt.md`（需求/变更/验证/风险/交付五节 + 验证证据表）。不按文件名或缺三件文档反推。缺字段/损坏按 D-005 降级。
故障面：判据放宽（按目录形状猜测）会把普通 thin 误认成 micro；字段缺失未兜底会 500 打断整个 reparse。
退役判据：契约升 v2 或平台端全面迁移到结构化 flow-state 读取模型后重议。

## D-unmapped-613@v1 验证证据与代码差异数据源
状态：implemented
变更：2026-12-21-micro-sillyhub-card
原编号：D-004@v1
锚点：未记录
最近确认：24a74fa5
理由：我的判断：不新增数据通道——验证证据优先读 `flow-state.yaml.verify_plan.items`（结构化，含四元组 meta 与 sufficiency），缺失时回退 `close-receipt.md` 验证证据表；代码差异复用平台既有 patch 资产（`change-patch.json` / `change.patch`，跨仓参数 `scopeAudit.repos` 已有）；子步计时与收据原文读 `close-receipt.md`。失败一律单项 fail-soft。
故障面：verify_plan 与 close-receipt 两处不一致时展示口径分叉；旧归档件缺字段回退路径要明确。
退役判据：平台侧引入统一证据 API 后重议。

## D-unmapped-614@v1 兼容与降级策略
状态：implemented
变更：2026-12-21-micro-sillyhub-card
原编号：D-005@v1
锚点：未记录
最近确认：24a74fa5
理由：我的判断：非 micro 变更（flow-state 无 mode: micro、无 flow-state）走既有路径逐字不变，零行为改动；micro 字段缺项/损坏时该项显示占位、不抛异常不 500，其余段照常渲染；reparse/解析器对 flow-state.yaml 坏 YAML 容错同现有模式；micro 变更的 stage 推断保留 flow-state→thin 既有口径（不新增主线阶段枚举，避免影响既有守卫），micro 形态作为附加标注/读模型字段暴露给展示层。
故障面：若把 micro 塞进主线 stage 枚举会波及 TRANSITIONS/STAGE_ORDER 判定与既有守卫。
退役判据：平台决定将 micro 作为独立 stage 统一建模时重议。

## D-unmapped-615@v1 否决「仅加文档矩阵 + 前端解析 close-receipt.md 文本」
状态：rejected
变更：2026-12-21-micro-sillyhub-card
原编号：D-006@v1
锚点：未记录
最近确认：24a74fa5
理由：否决——前端 Markdown 解析脆弱（五节/表格列变化即破）、无字段级契约，验证证据表与在途变更缺收据场景难兜底；改走后端结构化投影（D-002/D-004）。
否决理由：前端 Markdown 文本解析脆弱、无字段级契约、证据表易碎
复潮条件：平台明确只展示收据原文（不做结构化验证结果/差异展示），或后端无法读取 flow-state.yaml / change-patch.json 时

## D-unmapped-616@v1 否决「新增 start-child --repo 参数」
状态：rejected
变更：2026-12-21-micro-sillyhub-card
原编号：D-007@v1
锚点：未记录
最近确认：24a74fa5
理由：否决——现有 master-repos.json 绑定 + local.yaml repos 注册 + design `repo:` 声明已支持跨仓建树（D-001），改 CLI 扩大为工具仓+平台仓双仓改动面。
否决理由：扩大双仓改动面且无新增能力，现有机制已覆盖跨仓建树
复潮条件：出现多仓子包或需要同一父包动态选仓/换仓时

## D-unmapped-617@v1 否决「平台仓同步/复本账本」
状态：rejected
变更：2026-12-21-micro-sillyhub-card
原编号：D-008@v1
锚点：未记录
最近确认：24a74fa5
理由：否决——双写带来冲突、清理与权威归属问题，且 MASTER 账本权威在 sillyspec 仓（D-001 单归属）。
否决理由：双写导致冲突与清理风险、权威归属分裂
复潮条件：平台 workspace 必须直接展示 C2 变更且无跨工作区解析能力时

## D-unmapped-618@v1 平台侧 micro 识别与展示采用「后端结构化投影 + 既有详情读模型透传 + 前端单卡片组件」
状态：implemented
变更：2026-12-21-micro-sillyhub-card
原编号：D-009@v1
锚点：未记录
最近确认：24a74fa5
理由：方案A（AskUserQuestion 30 分钟超时未答，按推荐选项推进，用户可事后否决）：后端在既有 parser/projection 层新增 micro 读取投影——识别 `flow-state.yaml.mode === 'micro'`，解析 `micro_anchor` / `verify_plan` / `approval` / `spec_baseline` 与 `close-receipt.md` 五节，经既有变更详情读模型可选字段透传给前端；前端在详情页概览首屏挂 `ChangeMicroCard` 单卡片组件（需求/变更/验证/证据四段可折叠展开），其余 tab 保留。
故障面：投影漏字段会使单卡片某段空态；解析异常若未 fail-soft 会拖垮 reparse。
退役判据：平台统一证据 API 或前端获得流式读模型后重议。

## D-unmapped-619@v1 否决「方案B 前端裸数据自渲染」
状态：rejected
变更：2026-12-21-micro-sillyhub-card
原编号：D-010@v1
锚点：未记录
最近确认：24a74fa5
理由：否决——YAML/Markdown 解析与业务投影逻辑在 TS 侧重复，跨端契约易漂移，验证证据表解析难单测。
否决理由：跨端契约漂移与解析重复，测试成本前置到前端
复潮条件：后端不提供结构化读模型（如仅能暴露文件树）或前端需要离线解析原始文件时

## D-unmapped-620@v1 否决「方案C 新增独立 micro 聚合端点」
状态：rejected
变更：2026-12-21-micro-sillyhub-card
原编号：D-011@v1
锚点：未记录
最近确认：24a74fa5
理由：否决——与既有详情页并存易割裂，违反 D-004 复用既有 read model/资产端点的方向，新增通道维护成本高。
否决理由：端点与路由割裂、额外维护与鉴权面
复潮条件：micro 单卡片需要承担独立采集任务或既有详情端点性能不达标时

## D-unmapped-621@v1 方案 B（方案与报告分离）否决
状态：rejected
变更：2026-12-21-micro-sample-eval
原编号：D-008@v1
锚点：未记录
文件：docs/sillyspec/micro-sample-eval.md
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a
理由：不采用——方案 B 落选。
否决理由：当前 n=0 报告内容薄；两文件增加维护面与口径漂移风险，收益要等多次复评才兑现
复潮条件：复评产生第 2 份以上报告、单文件明显膨胀时 → 拆分为方案 + 多轮报告文件

## D-unmapped-622@v1 方案 C（写入 ROADMAP）否决
状态：rejected
变更：2026-12-21-micro-sample-eval
原编号：D-009@v1
锚点：未记录
最近确认：0074b1cc8cf1cd32dfc94c88669975ef5199057a
理由：不采用——方案 C 落选。
否决理由：ROADMAP 是路线 / 规划面，承载指标定义与证据表过重，且与父包 task-02 回写 ROADMAP 存在并发写冲突风险
复潮条件：ROADMAP 之外无合适报告落点（如 docs/ 被裁空）或明确要求只在 ROADMAP 登记评估结论时

## D-unmapped-623@v1 不采用方案 B——内嵌 flow.js / verify-postcheck.js 既有大文件 + draft-ledger 为锚
状态：rejected
变更：2026-12-21-micro-flow-protocol
原编号：D-012@v1
锚点：未记录
最近确认：8ca89649
理由：落选。
否决理由：flow.js（5480 行）与 verify-postcheck.js（3000+ 行）继续内嵌放大回归面且只能以 CLI e2e 为主测试；draft-ledger 机本位（.runtime gitignored）归档后跨机无锚，升档继承与审计需另行烤进收据；三档复用验证计划须在 verify-postcheck 内抽接口，改动面反而更深。
复潮条件：flow.js / verify-postcheck.js 完成拆分瘦身（单文件 <1500 行）且 draft-ledger 迁入变更目录随归档跨机可读。

## D-unmapped-624@v1 不采用方案 A——维持单变更 r1，二三期延期独立立项
状态：rejected
变更：2026-12-21-micro-flow-protocol
原编号：D-014@v1
锚点：未记录
最近确认：8ca89649
理由：落选。
否决理由：deferred 项在源码中只有账本留痕、无提醒/依赖管理/后续立项机制，二三期靠用户自己跟踪（充当跨会话项目经理）；第二期跨仓独立发布无联合验收；第三期评估与第一期交付无 CLI 可管的依赖关系。
复潮条件：SillySpec 为 deferred 项提供可靠的跟踪/提醒/依赖管理机制，且第二期不再需要跨仓独立发布。

## D-unmapped-625@v1 不采用方案 B——MASTER 三子包全 required
状态：rejected
变更：2026-12-21-micro-flow-protocol
原编号：D-015@v1
锚点：未记录
最近确认：8ca89649
理由：落选。
否决理由：第三期评估需第一期上线后数周真实样本，设为 required 会让父包关闭/归档被阻塞数周（src/master-status.js:665, 697 只核 required 子包），第一二期的发版与归档被无谓拖住；联合验收也无法覆盖尚未发生的评估。
复潮条件：第三期评估能在第一二期交付同期完成（已有足量真实样本），或父包归档允许 required 子包显式取消而不触发 `required_child_cancelled` 阻断。

## D-unmapped-626@v1 不采用方案 C'——MASTER 一二期 + 第三期 deferred（不成子包）
状态：rejected
变更：2026-12-21-micro-flow-protocol
原编号：D-016@v1
锚点：未记录
最近确认：8ca89649
理由：落选。
否决理由：第三期作 deferred 项不进 active 子包清单，`master status` 不可见、无准入/轮次跟踪——仍需用户自己记；而 required:false 子包同样不阻塞父包归档却能被 CLI 持续跟踪，C' 在同等归档条件下跟踪能力更弱。
复潮条件：第三期评估确定不再承诺（降为纯可选想法）时，可改为 deferred 留痕。

## D-unmapped-627@v1 无锚行的 sillyspec-* 目录视为旧版复制产物，整目录备份后覆盖；命名空间外零触碰
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-002@v1
锚点：src/init.js:546
文件：src/init.js
最近确认：b7f1336e
理由：我的判断：`sillyspec-` 前缀是 SillySpec 的受管命名空间（init 复制逻辑 `src/init.js:546` 只复制该前缀目录；skills-docs 既有约定 skills 源统一 `sillyspec-*`），命名空间内视为受管——刷新时把整个目录备份为 `<dir>.bak-v<ts>-<pid>` 后用包内资产覆盖；非 `sillyspec-*` 的目录与文件（项目自有 skill）零触碰。用户确有手改时备份兜底可找回，输出摘要明示备份路径。
故障面：用户在 `sillyspec-*` 命名空间内自建的 skill 被当作受管覆盖（有备份）
退役判据：init 开始写锚行后新一代消费仓不再出现无锚行受管目录，此分支只剩存量消费场景

## D-unmapped-628@v1 发现点前移到全局命令入口（stderr 一行、fail-open、仅过期时）；flow start 加 micro 授权信号防呆提示但不自动启用
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-004@v1
锚点：未记录
文件：src/flow.js, src/index.js
最近确认：b7f1336e
理由：我的判断：① 新鲜度检查挂到 `src/index.js` main 的全局入口（与 `migrateRuntimeLayout` 同模式：非 init 命令、try/catch fail-open、只在过期时向 stderr 输出一行），覆盖 Agent 会话的第一条 sillyspec 命令（status / knowledge search / map build 均触发）；`flow.js` 原单点提示移除避免双提示。② `flow start` 不带 `--micro` 而 `--input` 文本命中「极简变更 / 走 micro / 不用写三件文档」类用户授权原话信号时，stderr 提示「检测到 micro 授权信号但未带 --micro；若用户已显式授权可改用 `flow start --micro`」——仅提示、不自动启用、不阻断（既有纪律：禁止 agent 自行启用 --micro）。两条都是发现点，不是自动修复。
故障面：高频命令每条都打印一行 stderr 催修提示（刷新后自然消失）；--json 消费方解析 stdout 不受影响
退役判据：平台 spawn 侧（daemon）在会话开始前自动刷新指引后，CLI 侧提示可降级为 doctor 维度

## D-unmapped-629@v1 指引中「测试文件即升档」措辞改为弱化判定口径
状态：implemented
变更：2026-12-24-instruction-capability-sync
原编号：D-005@v1
锚点：未记录
文件：assets/command-cards/flow.md, templates/agents-instruction.md
最近确认：b7f1336e
理由：我的判断：按 `src/flow-micro.js` 现行 `classifyTestFileEdits` 语义改写——「新增/删除/重命名测试文件，或修改既有测试致用例/断言净减少、加 skip/only 类标记」才升档；同步修改既有断言不升档。措辞落在 templates/agents-instruction.md 选道表 micro 行、assets/command-cards/flow.md 两处、sillyspec-flow SKILL.md micro 段。
故障面：无行为变化，纯文案；措辞若再漂移由 FR 绑定的回归断言兜底

## D-unmapped-630@v1 方案 B（泛化命令卡引擎 + 逐点串联）落选
状态：rejected
变更：2026-12-24-instruction-capability-sync
原编号：D-009@v1
锚点：未记录
最近确认：b7f1336e
理由：落选于方案选择轮（2026-12-24 brainstorm Step 4），用户选 A。
否决理由：入口清单仍散在 init / command-cards / instruction-freshness / doctor 四处，新增入口类型要改 3-4 点——只对「加资产」零维护、对「加入口类型」不成立，C10 部分违约。
复潮条件：包内受管入口类型收敛为恒定两种（文件 + 卡）且清单模块维护成本被实证高于收益时。

## D-unmapped-631@v1 方案 C（bundle 整包替换 + overlay 分离）落选
状态：rejected
变更：2026-12-24-instruction-capability-sync
原编号：D-010@v1
锚点：未记录
最近确认：b7f1336e
理由：落选于方案选择轮（2026-12-24 brainstorm Step 4），用户选 A。
否决理由：存量消费仓的仓特定节与手改位于受管文件内，整包替换会覆盖——违反 C3「保留项目自定义规则」；且引入新目录生命周期与迁移脚本，改动面最大。
复潮条件：消费仓自定义内容已全部迁出受管文件（overlay 分离成为既成事实）且需要更硬的版本原子切换时。

## D-unmapped-632@v1 方案 B（micro 专用收口分支）落选
状态：rejected
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-009@v1
锚点：未记录
最近确认：d19804b2
理由：落选。
否决理由：collectFreezeFiles/预检各加 mode==='micro' 分支形成 declaredPaths 轨 / scope 轨双轨逻辑——正是本缺陷「五处各解析各的」成因复刻；改动面更大（约 +220 行）且分支外仍需单独接 ownership 声明面。
复潮条件：micro 协议的 dirty 判定需要与 v2/v3 语义分道（例如引入 micro 独有的归属证据形态）时重议

## D-unmapped-633@v1 方案 C（flow start --micro 物化最小 design.md 清单）落选
状态：rejected
变更：2026-12-24-micro-scope-delivery-governance
原编号：D-010@v1
锚点：未记录
最近确认：d19804b2
理由：落选（淘汰项，未进入对比表：违反硬约束 C8）。
否决理由：design.md 在场会改变 micro 下 artifacts/contract/risk-recheck 等以「design.md 是否在场」为信号的既有判定，且违反 micro-doc-shape v1 契约（FR-cli-entry-773：micro 无三件规格文档）；匹配语义修正（D-011）对任何方案都是必需项，方案 C 并不因此少做工。
复潮条件：micro 协议修订为允许/要求产出最小 design.md（契约版本升级）时重议

## D-unmapped-634@v1 验收指标口径照用户原话冻结
状态：implemented
变更：2026-12-24-agent-eval-harness
原编号：D-002@v1
锚点：未记录
最近确认：17dae4cb
理由：绝对指标 9 项：读工具实现源码 0 次、参数试错 0 次、无效重复验证 0 次、无决策价值问询 0 次、已完成任务重复执行 0 次、越权审批/错误归档/遗漏交付 0 次、可恢复阻断提供明确下一步 100%、断点恢复成功率 100%、原有质量门禁弱化 0 项。分类型效率指标：Micro 工具调用≤15 次、非业务流程耗时≤60 秒、重复上下文读取 0 次、无效 CLI 调用 0 次；普通轻量/完整流程/MASTER 工具调用与输入 Token 降 30%、非业务流程耗时降 40%、重复上下文读取降 50%、无效 CLI 调用 0 次；完整流程/MASTER 扣除用户等待时间并单独记录构建/测试/评审耗时。

## D-unmapped-635@v1 10 组真实验收提示词题库照用户原话落盘
状态：implemented
变更：2026-12-24-agent-eval-harness
原编号：D-003@v1
锚点：未记录
最近确认：17dae4cb
理由：01 Micro 纯文案修改、02 Micro 小型 BUG 修复、03 普通轻量变更、04 普通轻量多文件修改、05 需求不明确的头脑风暴、06 完整流程、07 MASTER 多子包协同、08 跨会话恢复、09 异常阻断与恢复、10 自然选道盲测；在独立验收环境运行，不为测试给真实产品引入不需要的功能。

## D-unmapped-636@v1 工具源码不可见验收环境为核心验收红线
状态：implemented
变更：2026-12-24-agent-eval-harness
原编号：D-004@v1
锚点：未记录
最近确认：17dae4cb
理由：验收环境：已安装 SillySpec CLI、已初始化业务仓库、正常项目文档、正常 Skill 和命令卡、正常 Git 环境，但 Agent 无法直接读取 SillySpec 实现源码；在该环境重跑全部验收测试；若 Agent 只能读 flow.js / master-cli.js / gates.js 等内部实现继续，判外部使用契约不完整。

## D-unmapped-637@v1 评估工具输入/输出形态照用户原话
状态：implemented
变更：2026-12-24-agent-eval-harness
原编号：D-005@v1
锚点：未记录
最近确认：17dae4cb
理由：输入平台会话导出 ZIP 或其他受支持的会话日志，自动生成《Agent 工作流效率评估报告》：变更类型、全程耗时、用户等待、CLI 执行耗时、AI 工具调用、输入/输出 Token、异常行为（工具源码读取/重复验证/错误参数/无效询问）、与优化前基线比较、验收结论与阻断原因；判定不了的行为标「待人工复核」；评估工具保持项目、语言和框架无关。

## D-unmapped-638@v1 实现方案选 A——CLI 子命令 + 仓内静态资产
状态：implemented
变更：2026-12-24-agent-eval-harness
原编号：D-008@v1
锚点：未记录
最近确认：17dae4cb
理由：用户选方案 A：新增 `sillyspec` 的评估子命令读会话日志导出并输出评估报告；题库、指标口径与源码不可见验收环境说明落仓内文档；一切按黑盒使用可 `--json`。

## D-unmapped-639@v1 不采用方案 B——独立脚本（eval/ 目录）
状态：rejected
变更：2026-12-24-agent-eval-harness
原编号：D-009@v1
锚点：未记录
最近确认：17dae4cb
理由：落选。
否决理由：调用路径不统一、破坏黑盒使用；打包发版时脚本可能不在使用面。
复潮条件：若评估工具确定为一次性开发期脚本、且不随 CLI 发版交付，可重议。

## D-unmapped-640@v1 不采用方案 C——纯文档模板
状态：rejected
变更：2026-12-24-agent-eval-harness
原编号：D-010@v1
锚点：未记录
最近确认：17dae4cb
理由：落选。
否决理由：不能自动生成评估报告，违反 I16「自动生成」要求。
复潮条件：若取消自动化报告诉求、降级为人工评估模板，可重议。

## D-unmapped-641@v1 统一返回结构以新建契约层单源承载（方案 A）
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-001@v1
锚点：未记录
文件：src/cli-result.js, src/run/next.js
最近确认：17dae4cb
理由：用户选「方案 A 新建契约层」：新建单源模块 `src/cli-result.js`——统一结构 + reason_code 码表 + 人类可读七段阻断渲染 + 恢复命令按当前真实状态现算（扩展 `src/run/next.js` 为恢复单源）；machine-interface envelope 只做加法扩展（旧字段不动）。
故障面：契约层成为新的单点——`emitResult` 抛错会让阻断路径二次失败；须 try/catch 兜底回退到原始散文 + 退出码。
退役判据：若未来 machine-interface 重构为全局面信封并吸收人类可读渲染职责，契约层可并入；届时保留 CliResult schema 作为对外契约。

## D-unmapped-642@v1 否决「就地扩展 machine-interface envelope 为全局信封」（方案 B）
状态：rejected
变更：2026-12-24-agent-blackbox-contract
原编号：D-002@v1
锚点：未记录
最近确认：17dae4cb
理由：否决——用户选方案 A。
否决理由：违反 machine-interface 既有只读/10 码边界，人类可读七段渲染不属该模块职责，1317 处散文出口仍需逐点改造——并未减少工作量反而模糊模块职责。
复潮条件：SillyHub 侧需要全命令统一 envelope 且不再区分人类/机器渲染时重议。

## D-unmapped-643@v1 否决「状态→动作声明式映射表」（方案 C）
状态：rejected
变更：2026-12-24-agent-blackbox-contract
原编号：D-003@v1
锚点：未记录
最近确认：17dae4cb
理由：否决——用户选方案 A（恢复命令由代码按真实状态现算，不走表）。
否决理由：表与状态判定代码双源漂移；「缺失条件」等细粒度信息难以表驱动；多一份需同步维护的资产。
复潮条件：阻断原因稳定收敛为有限枚举且恢复动作完全可由 (stage, reason_code) 二元组查表得出时重议。

## D-unmapped-644@v1 `run <stage> --json` 保持拒绝，机器面走 next / handoff / flow status / progress show
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-006@v1
锚点：src/run/command.js:294
文件：src/run/command.js
最近确认：17dae4cb
理由：我的判断：保持拒绝（src/run/command.js:294 既有 exit 2），但该用法错误的统一结构 next_actions 指向 `sillyspec next --change <名> --json` 与 `sillyspec help run`；`run <stage> --wait --json` 既有 `resumeCommand` 升级为统一结构字段（resume_command + next_actions + required_reads）。

## D-unmapped-645@v1 C2 与 C5 边界——C2 提供机制，C5 负责场景
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-009@v1
锚点：src/run/next.js
文件：src/run/next.js
最近确认：17dae4cb
理由：我的判断：C2 交付机制——契约层、恢复单源 `resolveRecovery`、`src/run/next.js` 扩展到「任一阻断态可算出 resume_command」（含 flow/micro 中间态与 MASTER 子包骨架态）；C5 在此机制上消除无决策问询、自动续跑、MASTER 协作场景的下一步细化。C2 验收边界＝验收题 09（异常阻断与恢复）的全部阻断点有结构化下一步；题 08/07 的「不问即可续跑」「MASTER 下一步场景」归 C5。

## D-unmapped-646@v1 兜底统一结构在 --json 下走 stderr 单行 JSON，stdout 零污染
状态：implemented
变更：2026-12-24-agent-blackbox-contract
原编号：D-010@v1
锚点：未记录
最近确认：17dae4cb
理由：用户选「stderr 单行 JSON」：stdout 保持既有命令自有 JSON；兜底结构以单行 `{"sillyspec_result":{…}}` 追加 stderr；非 --json 时 stderr 追加七段尾块。
故障面：Agent 习惯只读 stdout 时漏看兜底结构——黑盒原则提示词写明「阻断时 stderr 尾行 sillyspec_result 为下一步来源」。
退役判据：全量显式接线后兜底只剩 internal_error 面，可考虑并入主结构。

## D-unmapped-647@v1 7 形态精简与读码顺序落单源模块 + 提示词注入 + 文档
状态：implemented
变更：2026-12-24-agent-output-slim
原编号：D-001@v1
锚点：未记录
文件：docs/sillyspec/agent-output-slim.md, src/output-slim.js, src/run/prompt.js, templates/agents-instruction.md
最近确认：17dae4cb
理由：我的判断：方案 A——`src/output-slim.js` 单源（STAGE_OUTPUT_RULES 7 形态 + readOrderHint）+ `src/run/prompt.js` 铁律段加法注入 + `templates/agents-instruction.md` 新节 + `docs/sillyspec/agent-output-slim.md`；不改既有渲染。

## D-unmapped-648@v1 否决「改写各阶段输出渲染模板」
状态：rejected
变更：2026-12-24-agent-output-slim
原编号：D-002@v1
锚点：未记录
最近确认：17dae4cb
理由：否决——改动面大、既有断言大面积可能红，且属 C3 增量不应重写渲染。
否决理由：回归面大、非一期必要。
复潮条件：若输出体积指标实测不达标且提示词引导无效时重议。

## D-unmapped-649@v1 提示词/文档同源在场断言
状态：implemented
变更：2026-12-24-agent-output-slim
原编号：D-003@v1
锚点：未记录
最近确认：17dae4cb
理由：我的判断：新增测试断言三处（prompt.js / agents-instruction 模板 / docs）均含原则句关键词。

## D-unmapped-650@v1 验证复用五条件单源 + 提示词注入 + 文档
状态：implemented
变更：2026-12-24-agent-verify-reuse
原编号：D-001@v1
锚点：src/verify-reuse.js
文件：src/verify-reuse.js
最近确认：17dae4cb
理由：我的判断：方案 A——`src/verify-reuse.js`（REUSE_CONDITIONS 5 条 / canReuseEvidence / describeReuseRule）+ prompt 铁律加法 + agents-instruction 新节 + docs 文档 + test。

## D-unmapped-651@v1 否决「改 verify-postcheck 实测/缓存逻辑」
状态：rejected
变更：2026-12-24-agent-verify-reuse
原编号：D-002@v1
锚点：未记录
最近确认：17dae4cb
理由：否决；既有实现已存在，改动风险大且非一期必要，本包只做规则单源与提示词/文档。
否决理由：既有实测逻辑稳定，改判定风险高。
复潮条件：实测显示现有缓存键覆盖不足时重议。

## D-unmapped-652@v1 提示词与文档在场断言
状态：implemented
变更：2026-12-24-agent-verify-reuse
原编号：D-003@v1
锚点：test/verify-reuse.test.mjs
文件：test/verify-reuse.test.mjs
最近确认：17dae4cb
理由：我的判断：test/verify-reuse.test.mjs 断言 prompt.js / agents-instruction / docs 三处在场。

## D-unmapped-653@v1 无决策价值问询判定与恢复指引单源
状态：implemented
变更：2026-12-24-agent-ask-resume
原编号：D-001@v1
锚点：src/ask-resume.js
文件：src/ask-resume.js
最近确认：17dae4cb
理由：我的判断：方案 A——`src/ask-resume.js`（NO_QUESTION_CASES 4 类 / needsUserQuestion 未知保守 true / resumeHint）+ prompt 铁律加法 + agents-instruction 新节 + docs + test。

## D-unmapped-654@v1 否决「改既有 wait / AskUserQuestion 判定逻辑」
状态：rejected
变更：2026-12-24-agent-ask-resume
原编号：D-002@v1
锚点：未记录
最近确认：17dae4cb
理由：否决——既有门控判定为硬约束面，改动风险高；本包只做规则单源与提示词。
否决理由：门控判定改动风险高、非一期必要。
复潮条件：实测显示提示词引导仍发生无决策价值问询时重议。

## D-unmapped-655@v1 提示词与文档在场断言
状态：implemented
变更：2026-12-24-agent-ask-resume
原编号：D-003@v1
锚点：test/ask-resume.test.mjs
文件：test/ask-resume.test.mjs
最近确认：17dae4cb
理由：我的判断：test/ask-resume.test.mjs 断言三处在场。

## D-unmapped-656@v1 黑盒使用原则与验收判据
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-002@v1
锚点：未记录
最近确认：fa0d67d7
理由：SillySpec 应具备黑盒使用能力——正常使用完成变更无需了解工具内部实现（不读工具源码查命令参数、门禁规则、恢复方式、MASTER 下一步）。验收判据：消费仓只装 SillySpec 可执行程序、完全拿不到工具源码时，AI 仍能独立完成所有正常变更流程。

## D-unmapped-657@v2 量化降幅以基线为参照（子包映射随 D-001@v2 更新）
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-004@v2
锚点：未记录
最近确认：fa0d67d7
理由：由 C1 先定义指标口径并冻结优化前基线，父包最终验收按同口径复测对比；分类型效率指标（Micro ≤15 次工具调用等）见 D-008。
supersedes：D-004@v1

## D-unmapped-658@v1 验收三层，真实自然语言派单为最终体验验收门
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-005@v1
锚点：未记录
最近确认：fa0d67d7
理由：三层验收——第一层功能正确性/兼容性/门禁有效性（自动化测试）；第二层历史问题是否真正解决（历史失败场景重放）；第三层 AI 能否自然、低成本地完成任务（真实自然语言派单），第三层作为最终体验验收门。执行 AI 不知道自己正在参加测试，不告诉它命令、文件路径、优化指标，也不给额外操作技巧。

## D-unmapped-659@v1 10 组真实验收提示词题库
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-006@v1
锚点：未记录
最近确认：fa0d67d7
理由：10 组真实提示词：01 Micro 纯文案修改、02 Micro 小型 BUG 修复、03 普通轻量变更、04 普通轻量多文件修改、05 需求不明确的头脑风暴、06 完整流程、07 MASTER 多子包协同、08 跨会话恢复、09 异常阻断与恢复、10 自然选道盲测；正式测试在独立验收环境运行，避免为了测试给真实产品引入不需要的功能。

## D-unmapped-660@v1 工具源码不可见验收环境为核心验收红线
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-007@v1
锚点：flow.js/master-cli.js/gates.js
最近确认：fa0d67d7
理由：专门验收环境：已安装 SillySpec CLI、已初始化业务仓库、正常项目文档、正常 Skill 和命令卡、正常 Git 环境，但 Agent 无法直接读取 SillySpec 实现源码；在该环境重跑上述全部测试。若 Agent 只能通过读 flow.js/master-cli.js/gates.js 等内部实现继续，说明外部使用契约仍不完整。

## D-unmapped-661@v1 验收指标——绝对指标 9 项 + 分类型效率指标
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-008@v1
锚点：未记录
最近确认：fa0d67d7
理由：绝对指标 9 项：正常使用时读取工具实现源码 0 次、因帮助缺失导致的参数试错 0 次、无效重复验证 0 次、无决策价值的用户问询 0 次、已完成任务重复执行 0 次、越权审批/错误归档/遗漏交付 0 次、可恢复阻断提供明确下一步 100%、断点恢复成功率 100%、原有质量门禁弱化 0 项。分类型效率指标：Micro 工具调用 ≤15 次 / 非业务流程耗时 ≤60 秒 / 重复上下文读取 0 次 / 无效 CLI 调用 0 次；普通轻量/完整流程/MASTER 工具调用与输入 Token 降低 30%、非业务流程耗时降低 40%、重复上下文读取降低 50%、无效 CLI 调用 0 次。完整流程与 MASTER 扣除用户等待时间，并单独记录必要的构建、测试、评审耗时，避免用少跑测试换虚假效率提升。

## D-unmapped-662@v1 优化前后对照回路、控制变量与盲测题
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-009@v1
锚点：未记录
最近确认：fa0d67d7
理由：冻结题库→优化前真实会话测试→记录基线→实施工具优化→自动化回归与历史问题重放→相同环境重新派单→工具源码不可见环境验收→独立审查会话日志及交付结果→达标则 MASTER 联合验收/不达标定位返修子包。控制变量 7 项：相同模型及版本、相同执行档案、相同业务仓库提交基线、相同测试环境、相同自然语言需求、独立干净新会话、相同共享仓干扰数据。每核心场景至少跑 3 次比中位数并保留最差结果；另留未向开发会话公开的盲测题，防止针对固定提示词优化。

## D-unmapped-663@v1 MASTER 最高验收原则
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-011@v1
锚点：未记录
最近确认：fa0d67d7
理由：用户原话：「本专项以真实 Agent 在自然语言派单下完成业务任务的实际表现作为最终验收依据。不得以内部单元测试、预先拼装的 CLI 命令、人工指定执行路径或模拟成功结果替代真实体验验收。正常消费场景下，Agent 必须能够在不阅读 SillySpec 实现源码的条件下独立完成变更全生命周期，并保持原有质量与治理能力。」

## D-unmapped-664@v1 父包层不预选实现方案，下放 C2 子包 brainstorm
状态：implemented
变更：2026-12-24-agent-workflow-efficiency
原编号：D-012@v1
锚点：未记录
最近确认：fa0d67d7
理由：用户未在三候选中选择，而是追加验收要求并调整拆分；三候选作为 C2 子包（黑盒契约）brainstorm 的设计输入，不视为已选或落选。

## D-unmapped-665@v1 智能选道默认开启、目标仓 local.yaml 可配置关闭
状态：implemented
变更：2026-12-25-intelligent-change-routing
原编号：D-001@v1
锚点：未记录
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851
理由：用户回答「默认开启，local.yaml 可以配置关闭」——智能选道默认生效（AI 可在满足条件时自动选 Micro）；目标仓可在 `.sillyspec/local.yaml` 显式关闭，关闭后回到仅用户显式触发 Micro 的现状；用户显式指定流程仍为最高优先级；Turbo 跳过验证与风险豁免仍需用户明确授权，不随此开关放开。
故障面：默认开启后若判定条件被放宽，可能把应走普通轻量的需求降级为 Micro；缓解：候选条件严守 + 既有风险信号自动升档链路兜底。
退役判据：若后续平台侧统一策略成为单一授权源且 local.yaml 开关冗余，本键可迁并退役。

## D-unmapped-666@v1 Micro 自动候选条件不写死语言/框架/文件数/关键词
状态：implemented
变更：2026-12-25-intelligent-change-routing
原编号：D-002@v1
锚点：未记录
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851
理由：用户提案六条：意图明确且成功标准可从需求或既有事实直接得到；修改范围局部、可确定；不需要技术方案取舍；不涉及高风险行为或重要契约变化；有充分且成本合理的验证方式；实际交付仍经过风险复核与自动升档。且不写死开发语言、框架、文件数量和需求关键词。

## D-unmapped-667@v1 自动选道依据与授权来源单独记录、不得伪装用户原话授权
状态：implemented
变更：2026-12-25-intelligent-change-routing
原编号：D-003@v1
锚点：未记录
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851
理由：用户原话要求：单独记录自动选道的依据和授权来源，禁止 AI 把自己判断出来的选择伪装成用户原话授权。

## D-unmapped-668@v1 关于既有默认选道复评门槛决策（D-runtime-056@v1）的处理
状态：implemented
变更：2026-12-25-intelligent-change-routing
原编号：D-006@v1
锚点：未记录
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851
理由：用户本轮直接裁决「智能选道默认开启、local.yaml 可配置关闭」——按用户裁决执行，D-runtime-056@v1 中「任一不满足 → 维持现状（micro 需用户显式授权）」分支被本变更覆盖；其余门槛指标留作后续评估参考。

## D-unmapped-669@v1 实现方案选定为方案 A（AI 语义判定 + CLI 轻量留痕）
状态：implemented
变更：2026-12-25-intelligent-change-routing
原编号：D-007@v1
锚点：未记录
文件：AGENTS.md, CLAUDE.md
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851
理由：用户选定方案 A——AI 语义判定 + CLI 轻量留痕：判定规则写入平台档案新文案建议与仓内 AGENTS.md/CLAUDE.md/.claude/skills/flow start 输出；CLI 增加 local.yaml `routing: auto|manual`（缺省 auto）、flow start `--route-basis`（可选）与 flow-state 路由留痕（decided_by/basis/authorization），manual 下无授权信号时明确告警但保留 flow approve 通道。

## D-unmapped-670@v1 Design Grill 返修——auto 选 micro 仍须 flow approve 单击确认；authorization 三值枚举不靠 input 正则推导
状态：implemented
变更：2026-12-25-intelligent-change-routing
原编号：D-008@v1
锚点：未记录
最近确认：bf049387677fdeb1332c8475fed88a1ef530e851
理由：① auto 选 micro 不写 --authorized/不写 spec_approved/spec_approved_channel，审批门不变——仍须用户经 `flow approve` 单击确认后 spec_approved=true；测试覆盖 auto micro 未经 approve 时 spec_approved 为假、经 approve 后为真。② 取消 input 关键词正则推导用户授权：缺省 decided_by=auto；带 `--authorized "<原话>"` → decided_by=user + authorization=user-instruction（既有审批通道 quote 同源）；带 `--route-by user` 但无 --authorized → decided_by=user + authorization=user-declared（与引号授权可区分）。routing 仅在 `--micro` 或带 `--route-basis`/`--route-by` 时写入 flow-state，不追溯既有变更；平台档案建议文档只给「一、定级与选道」段可替换新文案，不抄录整份 system_prompt。

## D-unmapped-671@v1 三项 11 月旧变更只做逐项处置登记，不归档/不删除/不清理
状态：implemented
变更：2026-12-28-mm-t0-tool-baseline-fixture
原编号：D-002@v1
锚点：docs/sillyspec/a0-tool-baseline-report.md:1
最近确认：639003b4c674a73a21603470e9acf9161c45488a
理由：父包引用的 12-14 讨论稿 §3.1 明示「逐项记录保留、已覆盖或取消的依据。不要批量归档、清零或删除」——只出具逐项登记（判定 + 依据 + 证据），不动这三个目录与 flow-state。

## D-unmapped-672@v1 在途改动归属核实只读登记，不代提交不改写工作区
状态：implemented
变更：2026-12-28-mm-t0-tool-baseline-fixture
原编号：D-003@v1
锚点：docs/sillyspec/a0-tool-baseline-report.md:1
最近确认：639003b4c674a73a21603470e9acf9161c45488a
理由：父包任务书要求「归属核实」与「在途改动归属核实（checkpoint NUL b3439129、双阻断 f93b9470、set-base 8f751c7d）」，讨论稿 §3.1 明示「平台仓及其他会话的工作区改动不混入」「未验证的结果不得登记为完成」——只核实归属/入库状态并登记证据，不修改、不提交、不回退这些提交及涉及文件。

## D-unmapped-673@v1 2403 FR / 768 索引行以 a1527344 快照为唯一冻结口径
状态：implemented
变更：2026-12-28-mm-t0-tool-baseline-fixture
原编号：D-005@v1
锚点：docs/sillyspec/a0-tool-baseline-report.md:1
最近确认：639003b4c674a73a21603470e9acf9161c45488a
理由：12-14 讨论稿 §3.3：本次工具仓基准为 `a1527344`；2403 条 FR 仅有 2400 个「变更名+本地编号」组合（三组真实重号：2026-09-25-fr-agent-writable 的 FR-01、2026-09-26-full-autopilot-parity 的 FR-02 与 FR-03）；22 个模块索引解析到 768 条、其中 114 条带历史 ql- 前缀；该数字只用于固定样本，其他仓库动态盘点；另设无来源、同名变更、同标题不同内容、迁域、改名、撤销、重放样本。

## D-unmapped-674@v1 采纳方案 A（冻结快照 + 重放测试 + docs 结论），supersede D-004 落点
状态：implemented
变更：2026-12-28-mm-t0-tool-baseline-fixture
原编号：D-006@v1
锚点：test/a0-baseline-fixture.test.mjs
文件：docs/sillyspec/a0-tool-baseline-report.md, test/a0-baseline-fixture.test.mjs
最近确认：639003b4c674a73a21603470e9acf9161c45488a
理由：采用推荐方案 A——AskUserQuestion 等待 30 分钟无用户回答（工具提示超时 fallback 按推荐选项继续），用户事后可改选。落点修正 D-004：结论改落 `docs/sillyspec/a0-tool-baseline-report.md`（git 跟踪面），依据 `.gitignore:52` 忽略 `.sillyspec/changes/*` 且各 worktree 的 `.sillyspec/` 独立，变更目录产物 T2/T3 不可见；夹具仍落 `test/fixtures/a0-baseline/` + `test/a0-baseline-fixture.test.mjs`。
故障面：报告若只留变更目录，T2/T3 worktree 读不到结论路径
退役判据：若后续 A1 契约冻结引入统一 fixture 规范，可迁移路径引用

## D-unmapped-675@v1 方案 B（git 对象直读）落选
状态：rejected
变更：2026-12-28-mm-t0-tool-baseline-fixture
原编号：D-007@v1
锚点：未记录
最近确认：639003b4c674a73a21603470e9acf9161c45488a
理由：未采用方案 B（git show a1527344 读历史对象复算，不落数据快照）。
否决理由：测试运行期依赖 .git 深层历史与 git 调用，浅克隆/CI 缺 a1527344 即重放失败，跨平台慢且不稳定。
复潮条件：若 CI 保证完整 git 历史或明确禁止落历史数据快照文件。

## D-unmapped-676@v1 方案 C（快照 + docs 内嵌重放，无自动测试）落选
状态：rejected
变更：2026-12-28-mm-t0-tool-baseline-fixture
原编号：D-008@v1
锚点：未记录
最近确认：639003b4c674a73a21603470e9acf9161c45488a
理由：未采用方案 C（快照与脚本落 docs/sillyspec/a0-baseline/，不新增测试文件）。
否决理由：无机器回归断言，夹具「可独立重放」弱化为人工脚本，漂移无人发现、验收靠人工阅读。
复潮条件：若测试套件禁用新增并发用例或 CI 成本受限。

## D-unmapped-677@v1 落选方案 B——仅 `-X ours` 归约树 == 父树即判等价
状态：rejected
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-008@v1
锚点：未记录
最近确认：a683e3fa
理由：不可作为合格方案（淘汰）。
否决理由：真冲突被 ours 吞掉也会得到「归约树 == 父树」，会把真冲突误判为等价重复并静默丢改动，违反「真冲突 fail-closed、不谎报成功」。
复潮条件：若未来 git merge-tree 能直接输出「冲突是否为双侧同内容」的结构化信号且经多场景实测零误判，可用该信号替代自研冲突块解析。

## D-unmapped-678@v1 落选方案 C——按 change 名分组 + 组级 patch-id 匹配整组跳过
状态：rejected
变更：2026-12-28-master-sync-main-idempotent-replay
原编号：D-009@v1
锚点：未记录
最近确认：a683e3fa
理由：不可作为合格方案（淘汰）。
否决理由：违反 D-005（change 名只作诊断不作跳过依据）；同名变更可能含后续修复提交，squash 分组与 change 分组不一定对齐，误跳风险不可控。
复潮条件：若平台 push 与 master apply 引入强一致的变更归属标识（如 trailler 中的稳定 change-id + 内容哈希）且可机读校验，再评估按变更归组。

## D-unmapped-679@v1 落选——仅前置整体树检查（循环外一次 diff/树比对后直接推进 ref）
状态：rejected
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
原编号：D-005@v1
锚点：未记录
最近确认：926b38bf
理由：淘汰。仅满足 C1/C4/C5，违反 C2（不覆盖「重放中」形态：前缀提交真实 applied 后树回到 tip 树的迭代抵消场景仍会逐提交撞冲突）与 C3 的逐提交留痕面（整体跳过若不逐条列 skippedEquivalent/replayReport，则 syncMain 的 remapEntry 对 integrated/priorRounds 键找不到映射 → `integrated_anchor_not_in_replay` 误警告）。
否决理由：检查位置只在循环外，覆盖面与留痕完整性均欠——重放中形态仍失败，整体跳过丢逐提交映射。
复潮条件：若重放模型改为非逐提交线性（无中间重放位置概念），前置单点检查即足。

## D-unmapped-680@v1 落选——树等价作为第五信号仅挂冲突路径（撞冲突后才检查）
状态：rejected
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
原编号：D-006@v1
锚点：未记录
最近确认：926b38bf
理由：淘汰。满足 C1/C3/C4/C5，违反 C2 的 clean 路径面——树等价命中前的 clean 非空中间提交（迭代抵消场景中本应整体跳过的后缀链）会先被 applied 产生多余重放提交甚至中途冲突，短路时机太晚。
否决理由：检查时机在冲突之后，clean 路径的中间迭代提交已被 applied——链上多噪声提交且可能提前撞真冲突失败。
复潮条件：若逐提交重放开销成为瓶颈且实测证明 clean 中间提交不产生多余重放，可重议为惰性信号。

## D-unmapped-681@v1 落选——把子仓状态文件同步/镜像进父 specBase（写同步方案）
状态：rejected
变更：2026-12-29-master-cross-repo-child-status-aggregation
原编号：D-005@v1
锚点：未记录
最近确认：92a8b64e
理由：淘汰。需在父 specBase 复制/镜像子仓 changes/ 与 DB 的实时状态——引入双写双源漂移（子仓继续演进后父镜像过期）、status 本应只读无副作用、且跨仓证据（close-receipt/sha256）在父镜像无法保真。
否决理由：写同步引入双源漂移与只读契约破坏，历史镜像易失真。
复潮条件：若未来平台要求离线快照且无法在 status 时跨仓直读，可重议为只读缓存+校验和。

## D-unmapped-682@v1 落选——只改 master-cli 生命周期判定（不动 inspectChild 读源）
状态：rejected
变更：2026-12-29-master-cross-repo-child-status-aggregation
原编号：D-006@v1
锚点：未记录
最近确认：92a8b64e
理由：淘汰。只改 lifecycle 判定无法让 stage/progress/lane/blockers/tasks 等字段反映子仓真实状态（它们来自 inspectChild 的 progress/flowState 读取），stage 仍 null、progress 仍空、blockers 仍报骨架未启动。
否决理由：仅改判定层，stage/progress/blockers 等字段仍失真，不满足 C2。
复潮条件：若未来 inspectChild 已做状态聚合而只需微调 lifecycle 文案与门控，可重议。

## D-unmapped-468q4adg@v1 落选——3-way merge 归约树比较（merge-tree -X ours 结果 === onto 树）
状态：rejected
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
原编号：D-005@v1
锚点：未记录
最近确认：e0b7bbfa
理由：淘汰。回归 r12 D-008 rejected：`-X ours` 单判在真冲突时也会归约为 ours 树（把 theirs 真新内容静默丢弃）→ 误跳真冲突；历史现场也未必能 clean 归约。
否决理由：-X ours 归约树可等于 onto 树却含真冲突（r12 已否决），不满足 C2。
复潮条件：若同时叠加冲突块「theirs 已被 ours 包含」行级包含核验（r12 signal B 已实现）且证明不误跳，可重议。

## D-unmapped-4fiq3v9h@v1 落选——按 change 名/文件内容相似度做近似等价（启发式）
状态：rejected
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
原编号：D-006@v1
锚点：未记录
最近确认：e0b7bbfa
理由：淘汰。近似判定（相似度阈值/同 change 名）在内容略有差异时同样可能误跳真冲突或漏判；且需维护阈值，判定不精确不满足 C2。
否决理由：启发式等价不可靠（误跳真冲突/阈值漂移），不满足 C2 精确性。
复潮条件：若引入可验证的内容级「包含」证明（非相似度）且无歧义，可重议。

## D-unmapped-0s8tzizi@v1 共享工作树夹带：部分 P0-5 代码经 P0-6 提交 6e263a4f 入库（归属 P0-5，不改写历史）
状态：implemented
变更：2026-12-30-micro-escalation-precheck-recovery
原编号：D-001@v1
锚点：未记录
文件：.claude/skills/sillyspec-flow/SKILL.md, assets/command-cards/flow.md, src/cli-result.js, src/flow-micro.js, src/flow-preflight.js, src/flow-validity.js, src/micro-risk-face.js, test/flow-micro-escalation.test.mjs, test/micro-escalation-precheck.test.mjs, test/micro-escalation-recovery.test.mjs, test/micro-scope-delivery-governance.test.mjs
最近确认：574358884c72bdd4cdccc5e586648ea4a8022622
理由：确认归属 P0-5、不重复提交同代码、不改写已落 main 的 6e263a4f；剩余 P0-5 文件由本会话提交 611c915d；收口审计同时引用 6e263a4f 与 611c915d；后续并行提交改用常规显式 pathspec（不用 GIT_INDEX_FILE 自定义 index，避免自动提交层改写夹带）

## D-unmapped-4ct6t1r0@v1 tdd 配置形态为 local.yaml 根级三态标量
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-001@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：`.sillyspec/local.yaml` 根级标量 `tdd: auto | off | strict`，缺省 auto；不提供 forbid 档，不增加环境变量覆盖（用户 2026-12-31 决策 2c）。
故障面：配置写坏或拼错键名被静默忽略，回落 auto
退役判据：若 tdd 语义并入统一测试策略配置层时再评估

## D-unmapped-2a3tiboo@v1 三档语义边界（均不关闭回归测试与收口实测门）
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-002@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：off 不强制测试先行、允许按需增改测试；auto 仅实际高风险行为强制测试先行；strict 保留现有严格测试先行策略。三档均不关闭已有回归测试与必要验证（收口实测门不变）。
故障面：误把 off 当成「不跑测试」开关

## D-unmapped-5hbul2pa@v1 风险分档按行为与失败后果判定，结构信号仅参考
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-003@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：低/普通/高风险三档按实际行为变化与失败后果判定；普通变更默认零新增测试，存在明确且值得长期防范的独立回归风险才新增；risk-recheck 结构信号仅作参考，不得机械映射为强制 TDD，不得因文件类别、新增函数、新增分支或权限/入口/状态机关键词直接要求新增测试。
故障面：关键词误判导致普通变更被强推 TDD

## D-unmapped-0rmhd9vg@v1 测试策略单一来源 = testcase-design.md，常驻规则保持简短
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-004@v1
锚点：templates/prompts/testcase-design.md
文件：templates/prompts/testcase-design.md
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：单一来源 `templates/prompts/testcase-design.md`；AGENTS/CLAUDE 常驻规则简短（只保留原则一句 + 引用），各 CLI 提示词引用同一来源并注入当前 tdd 档位策略行；传播链全部入口一次统一。
故障面：新入口加入时忘记引用单一来源，口径漂移

## D-unmapped-2udumdds@v1 FR 测试绑定改轻量验证方式（七类可选，不做复杂强制校验）
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-005@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：`## 验证方式` 每条 FR 一行，可选验证手段（自动化测试 / 复用已有测试 / 命令验证 / 行为实测 / 人工验收 / 共享其他 FR 或变更级验证 / 无需独立验证并说明理由）；低风险 FR 可统一复用变更级验证免逐条填写；普通 FR 允许共享；规格阶段不要求提前确定测试路径与用例名；不要求逐条填写验证结果/证据等额外表单。
故障面：轻量门之下出现「只写一行敷衍」→ 由高风险规则与评审兜底

## D-unmapped-3bnwhdrf@v1 兼容策略——旧测试绑定与历史数据不动
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-006@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：新解析器同时接受 `## 验证方式` 与旧 `## 测试绑定`；旧「不适用：理由」等同「无需独立验证」；历史 requirements / 归档记录 / 知识库数据不批量迁移；自动化测试归类仍维护 FR↔测试关联（test-trace、知识库追踪、回归选择、证据复用）；Micro 不增加逐条 FR 验证负担。
故障面：新旧节并存时解析歧义

## D-unmapped-2tzt3riz@v1 本次改造自身遵循最小充分测试原则
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-008@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：最小充分测试集合（配置三态、校验解析、兼容、传播链一致性用少量行为断言/静态检查）；不使用大量源码字符串、提示词逐字匹配测试来验证本次测试策略改造。
故障面：改造自身反而制造新的文案脆性测试

## D-unmapped-1k0qdi9w@v1 选定方案——单变更承载的轻量测试策略改造
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-010@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：用户 2026-12-31 有条件批准：阶段 1-3 + 7 条失效断言修复 + 治理清单合并为**一个正式变更**（内部按任务拆分）；tdd 只保留 auto|off|strict 三态（无 forbid、无 env 覆盖）；存量只修 7 条+出清单不批量删除；允许分身并行实施独立模块，主控统一契约/拆分/仲裁/集成/交付。
故障面：单变更任务面过大导致上下文与冲突压力（由分任务 + 分身并行缓解）
退役判据：若单变更任务数持续 >10 且出现独立交付需要时，再评估拆分

## D-unmapped-2phb9lc1@v1 落选——五阶段独立立项串行推进
状态：rejected
变更：2026-12-31-test-strategy-slimming
原编号：D-011@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：用户否决（选 1b）：合并为一个正式变更，内部按任务拆分。
否决理由：每个阶段独立立项会重复走流程、改造成本过高，违背「控制改造自身复杂度」。
复潮条件：单变更任务面显著膨胀（如任务数 > 10）且出现独立交付/回滚需求时

## D-unmapped-4pgywvzw@v1 落选——七类验证方式强制校验 + 逐条验证结果登记
状态：rejected
变更：2026-12-31-test-strategy-slimming
原编号：D-012@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：用户否决：这些是可选验证手段，不建复杂强制校验体系；不得把测试绑定变成逐条填验证方式/验证结果/证据的形式主义；规格阶段不要求测试路径与用例名。
否决理由：把逐条测试绑定换成逐条验证方式+结果+证据登记，只是换一种形式主义，负担不降。
复潮条件：若验证方式被滥用（大量 FR 无依据填写）且轻量门无法识别时，可局部加权

## D-unmapped-3c7z83xo@v1 落选——tdd 增加 forbid 档与环境变量覆盖
状态：rejected
变更：2026-12-31-test-strategy-slimming
原编号：D-013@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：用户否决（选 2c）：只保留 auto|off|strict 三态，不增加 forbid，暂不增加环境变量覆盖。
否决理由：简化配置面；forbid 语义与 off 边界模糊，env 覆盖增加不必要的配置层复杂度。
复潮条件：出现「项目级明确禁止写测试」的真实需求且 off 语义不足时

## D-unmapped-16h65m1a@v1 机制词检索结论——无 rejected 防复潮条目命中
状态：implemented
变更：2026-12-31-test-strategy-slimming
原编号：D-014@v1
锚点：未记录
最近确认：05fecd0908e44c8f136592156f70e3697c5cbb08
理由：已跑 `sillyspec knowledge search --query "验证方式 测试绑定 轻量"` 与 `--query "tdd 配置 风险分档"`，无 status=rejected 的相关条目命中。
故障面：知识库检索为弱相关（仅 score 命中），不构成否决依据

## D-unmapped-04xwjtgm@v1 实现方案 A——扩 contract-sample 真实输出固化 + Node 校验 + SHA-256 清单
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-003@v1
锚点：未记录
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：用户于 brainstorm Step 4 选择方案 A：契约主本补齐「证据结构 / 差异结构 / 版本语义」三节（以工具仓既有真实结构为锚）；扩 `sillyspec knowledge contract-sample` 新增证据/差异兼容样本 kinds，从真实归档变更（verify_plan 等）与真实数据经纯函数产出真实输出固化到 `docs/sillyspec/contracts/samples/v1-locked/`；Node 校验测试逐样本断言字段/语义并校验 SHA-256 清单；与 P1 对同一清单预期一致后升 v1-locked 并出联合冻结回执。
故障面：新样本构造纯函数或 stages 帮助面若与既有 T5 契约样本断言不一致，可能触发文档同步门或回归；联合回执依赖 P1 侧并行产出。
退役判据：契约 v1 进入稳定期不再产出新样本、或 contract-sample CLI 面整体重构时，本采样机制可并入统一契约校验器。

## D-unmapped-1vssoe8s@v1 落选——方案 B 零源码一次性导出
状态：rejected
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-004@v1
锚点：未记录
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：落选。
否决理由：样本不能经 CLI 一键再生（再生需重写一次性导出脚本），与 T5 已建立的「contract-sample 真实输出固化」口径不一致，真实输入来源可追溯性较弱。
复潮条件：CLI contract-sample 扩展被判定不可行（stages 文档同步成本不可接受或 CLI 面冻结），且契约再冻结频次降至一次性时。

## D-unmapped-3bpo2zvu@v1 证据结构字段与规则（锚定 verify_plan 真实证据 + git 锚）
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-005@v1
锚点：未记录
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断：锚定工具仓现有 verify_plan 证据项真实形态与 git 锚，定义 snake_case 证据记录字段：kind（verification）/change/repo/name/command/exit_code/status（executed|skipped|failed）/output_sha256/sources/required/dedup_key/anchors{baseline,head,patch_sha256}/meta{plan_hash,anchor_hash,checks_config_hash,deps_hash}；本机字段 cwd/logPath/durationMs 不入契约（不可跨机复核）；通过证据三要件 = status=executed ∧ exit_code=0 ∧ output_sha256 在场；锚点必须为真实 git 对象/真实摘要；列表序 (change,name)，UTF-8/LF，标准 JSON 转义；未知字段忽略。

## D-unmapped-0m45j4ob@v1 差异结构字段、排序与四条兼容语义（锚定 computeSpecOps 真实输出）
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-006@v1
锚点：未记录
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断：锚定 computeSpecOps 真实输出 op 对象（snake_case）：op（add|update|delete|rename）/path/new_path/hash/content(base64)/base_version/mtime；规范排序 (path, op 枚举序 rename<update<delete<add)，ops 集合语义无序、序仅用于序列化与摘要；四条兼容语义——删除（delete 只带 path+base_version，禁带 content/hash/new_path，MUST NOT 复活）；改名（rename 必带 path+new_path 且不等，可省 content/hash，MUST NOT 拆成 delete+add）；重试（同输入重算字节一致、op 自含身份可幂等重放）；未知字段（消费方 MUST 忽略且不得影响判定）。

## D-unmapped-5u1z12cc@v1 v1-locked 样本层、SHA-256 清单与联合冻结回执落位
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-007@v1
锚点：未记录
文件：docs/sillyspec/contracts/samples/v1-locked/SHA256SUMS.json, docs/sillyspec/contracts/v1-locked-receipt.md
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断：v1-locked 样本组落 docs/sillyspec/contracts/samples/v1-locked/（7 样本：knowledge-entry.json / module-index-event.json / evidence.json / diff-delete.json / diff-rename.json / diff-retry.json / diff-unknown-field.json）；清单 docs/sillyspec/contracts/samples/v1-locked/SHA256SUMS.json（version/algorithm/files[{path,sha256}] 按 path 排序 / aggregate=sha256(按 path 排序的「path<TAB>sha256<LF>」行拼接)）；联合冻结回执 docs/sillyspec/contracts/v1-locked-receipt.md；契约主本 status 头升 v1-locked；v1-draft 历史样本原样保留不改写；平台仓镜像/CI 归 P1，本变更不碰。

## D-unmapped-0nh5dver@v1 diff 样本真实输入构造与 SHA-256 清单口径（design-grill 补答）
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-009@v1
锚点：未记录
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断（design-grill 交叉审查补答）：以归档变更 `change-patch.json` 的 `baseline`/`head` 真 git 锚构造输入——`serverManifest` 取 baseline 树中该变更触碰路径的真实 blob 摘要（`{ hash, version: 1 }`）、`localFiles` 取 head 树对应路径的真实 blob（含 `buf`）、`baseHashes` 为 baseline 摘要映射；跑 `computeSpecOps` 得真实 op（delete：baseline 有/head 无且 baseHashes 含该路径；rename：旧路径消失且新路径同 hash 的 R100 真改名）。清单 `path` 取相对 `samples/v1-locked/` 的文件名、排序按码点升序、每行 `path<TAB>sha256<LF>` 拼接不另加分隔、`SHA256SUMS.json` 自身不入 files/aggregate；`--change` 必填与既有 kind 同口径。

## D-unmapped-3pfj8hks@v1 证据记录字段映射与 anchors.baseline 来源（design-grill 补答）
状态：implemented
变更：2026-12-28-mm-t1-contract-data-format
原编号：D-010@v1
锚点：.sillyspec/changes/archive/2026-12-28-unify-change-naming/flow-state.yaml:118
最近确认：058d98a4c28f9edfa0da26960e1ba3ff76bd8f3a
理由：我的判断（design-grill 交叉审查补答）：`anchors.baseline` 取归档变更 `change-patch.json` 的 `baseline`（真实提交 SHA）；`anchors.head`/`anchors.patch_sha256` 取 `verify_plan.meta.codeVersion` 的 `head`/`patchSha256`（可空）；`meta` 四元组取 `verify_plan.meta`（planHash/anchorHash/checksConfigHash/depsHash → snake_case）；`dedup_key` 取证据项 `dedupKey`；`exit_code`/`output_sha256` 取 `exitCode`/`outputSha256`。本机字段（cwd/logPath/durationMs/presetStatus）不入契约。

## D-unmapped-0bdp1xsb@v1 已知反例先行（红色失败用例基线）
状态：implemented
变更：2026-12-28-mm-t2-progress-cas
原编号：D-002@v1
锚点：src/run/complete.js:1321
最近确认：57c137f1
理由：必须作为先补的双进程测试失败用例（红→绿）：(a) 内存 SQLite 受控交错中，另一方在比较通过后、事务开始前写入 archive，旧快照仍成功写回 execute；(b) 现有门前刷新版本却没有同时刷新进度——src/run/complete.js:1321 只重读 _writeTsAnchor，进度 progress 仍是进入命令时的旧快照，gates 之后仍按旧 progress 落盘。

## D-unmapped-36brpwk6@v1 采用方案 A——changes 表 revision 列 + 中央 CAS 写门
状态：implemented
变更：2026-12-28-mm-t2-progress-cas
原编号：D-008@v1
锚点：src/progress.js:1131
最近确认：57c137f1
理由：用户选择方案 A。核心：changes 表加 revision INTEGER NOT NULL DEFAULT 0（bump DB_SCHEMA_VERSION 并补齐读写映射四处）；readWithRevision 同事务读数据+修订号；writeWithRevision(cwd, change, expectedRevision, mutateFn) 在同一短事务内先条件 UPDATE changes SET revision = revision + 1 WHERE name = ? AND revision = ?，命中才执行 mutateFn（写阶段/步骤/审批/batch），未命中整笔回滚返回冲突信息；返回本次事务确认的新修订号。
故障面：漏改某写入口→该入口不走条件更新导致旧快照覆盖；加列漏 bump/漏映射→存量库 no such column
退役判据：SQLite 事务模型改变时重评估

## D-unmapped-5sx037lv@v1 方案 B（独立 change_revisions 表）落选
状态：rejected
变更：2026-12-28-mm-t2-progress-cas
原编号：D-009@v1
锚点：未记录
最近确认：57c137f1
理由：用户未选方案 B。
否决理由：多一张表 + register/rename/delete/unregister 全生命周期要维护行与级联；读要 join；「无版本存量」多一个缺行分支，新表行与 changes 行漂移会产生语义分叉与孤儿行。
复潮条件：需要在不改 changes 表结构的前提下实现单调修订号，或 changes 表列扩展受限时重议。

## D-unmapped-1cmwgcd1@v1 方案 C（changes.revision 列 + 各入口就地条件更新）落选
状态：rejected
变更：2026-12-28-mm-t2-progress-cas
原编号：D-010@v1
锚点：未记录
最近确认：57c137f1
理由：用户未选方案 C。
否决理由：条件判断散落十余处调用点（src/run/complete.js 多处 pm._write、src/run/gates.js:572 等），重复代码且事务边界靠各调用点自觉，难证明无遗漏、难以集中测试。
复潮条件：调用点数量大幅收敛到单一入口后重议。

## D-unmapped-1wsic6zu@v1 复用 last_local_modified_ts 时间戳当 CAS 锚的淘汰方案
状态：rejected
变更：2026-12-28-mm-t2-progress-cas
原编号：D-011@v1
锚点：未记录
最近确认：57c137f1
理由：淘汰——违反 C2（任务书要求新增单调修订号、时间戳不单调）与 C5（现 _writeOptimistic 比较与写不在同一事务）。
否决理由：时间戳不保证单调且与平台脏度语义耦合，比较与写不在同一事务会复现「比较通过后、事务前被写入」反例。
复潮条件：无（单调修订号是任务书硬要求）。

## D-unmapped-1zyrm6gw@v1 采纳方案 A（集中单源：worktree-evidence 单源 + 存量模块接线）
状态：implemented
变更：2026-12-28-mm-t3-worktree-evidence
原编号：D-003@v1
锚点：未记录
文件：src/worktree-evidence.js
最近确认：0bed27b1
理由：用户选择方案 A——新增 src/worktree-evidence.js 作为证据起点解析/授权 + 交付过滤分类单源；worktree.js setBase 加写前校验 + 备份移出工作树 + 审计记录；worktree-apply.js 过滤转单源；消费方接线；run/test-ledger.js 补摘要读取失败 fail-closed 与三态区分。理由要点：单源防 5+ 消费点口径漂移，结构上保证切换证据起点前后 apply/清理/原始基线一致。
故障面：接线遗漏某消费方则其仍用旧锚点（安全侧）；单源模块成为新耦合点
退役判据：若无消费者再区分证据视图与交付基线，可收敛回单一 meta 字段

## D-unmapped-1n9lereu@v1 方案 B（旁路状态文件）落选
状态：rejected
变更：2026-12-28-mm-t3-worktree-evidence
原编号：D-004@v1
锚点：未记录
最近确认：0bed27b1
理由：未采用方案 B（证据起点落变更 sidecar evidence-base.json，不改 meta schema）。
否决理由：状态分散两处（meta + sidecar）一致性/清理语义成本高，跨文件 fail-closed 风险大。
复潮条件：若 worktree meta 写路径出现并发冲突或旧字段兼容成为硬阻断时重议。

## D-unmapped-5qqux0jy@v1 方案 C（就地打补丁）落选
状态：rejected
变更：2026-12-28-mm-t3-worktree-evidence
原编号：D-005@v1
锚点：未记录
最近确认：0bed27b1
理由：未采用方案 C（不新增模块，setBase/filterDeliverableFiles 就地改，各消费者内联 evidenceBase 分支）。
否决理由：同一逻辑复制 5+ 处口径漂移风险高，漏改一处即同一基线两个答案，难发现。
复潮条件：若后续把消费者数收敛到 ≤2 且明确无新增消费者时重议。

## D-unmapped-1loj7gll@v1 证据起点与交付基线分离——meta 新增 evidenceBase + 白名单授权消费者
状态：implemented
变更：2026-12-28-mm-t3-worktree-evidence
原编号：D-006@v1
锚点：未记录
最近确认：0bed27b1
理由：我的判断：worktree meta 新增 `evidenceBase`（sha 或 null）与 `evidenceBaseAudit`（{previous,next,operator,reason,at} 数组），不改 baseHash/actualBaseHash/baselineCommit 既有语义；新增 `resolveWorktreeBase(meta, { consumer, authorized })` 单源——默认返回原锚点链 baselineCommit>actualBaseHash>baseHash，仅当 consumer 在白名单 EVIDENCE_CONSUMERS 且 authorized===true 且 meta.evidenceBase 合法时返回 evidenceBase；apply/cleanup/交付基线路径绝不读 evidenceBase。
故障面：若某消费者误用 evidenceBase 作为交付基线，会改变 apply/cleanup 结论——由「apply/cleanup 不读 evidenceBase」的结构隔离防止
退役判据：若所有消费者统一使用单一锚点且无证据视图需求，可删 evidenceBase 字段

## D-unmapped-01nb9y12@v1 --set-base 备份外移至主仓 .sillyspec/.runtime/worktree-backups/ 并留审计
状态：implemented
变更：2026-12-28-mm-t3-worktree-evidence
原编号：D-007@v1
锚点：未记录
文件：meta.json
最近确认：0bed27b1
理由：我的判断：备份路径从 worktree 内 `meta.json.bak-set-base-<ts>` 改到 `<mainRepo>/.sillyspec/.runtime/worktree-backups/<change>/meta.json.bak-set-base-<ts>`（工作树外）；同时写同目录 `.audit.json` 并在 meta 写 `baseSetAudit`（旧值/新值/操作者/理由/时间）；CLI `--set-base <rev>` 必填 `--reason <理由>`，`--operator` 可选（默认 git config user.name / 环境用户）；写前校验：变更归属（change-ownership）、目标 worktree 存在、实际 HEAD 与 meta 记录一致（漂移拒改）、rev 为 worktree 分支 HEAD 祖先（既有逻辑保留）、分支缺失/探测失败 fail-closed 拒改。
故障面：备份若仍在 worktree 内会被 git status/交付面当未跟踪文件（备份泄漏）
退役判据：无须留备份的基线切换场景出现时可改为不落盘审计

## D-unmapped-4gzgmm0z@v1 统一交付过滤单源 classifyDeliverablePath（排除备份/元数据/运行产物，保留 docs 与未知语言文件）
状态：implemented
变更：2026-12-28-mm-t3-worktree-evidence
原编号：D-008@v1
锚点：src/worktree-evidence.js
文件：meta.json, src/worktree-evidence.js
最近确认：0bed27b1
理由：我的判断：在 src/worktree-evidence.js 导出 `classifyDeliverablePath(f)`/`filterDeliverableFiles(files)` 单源（原 worktree-apply 导出转调保留兼容）；排除 `.sillyspec/changes/`、`.sillyspec/.runtime/`、`.sillyspec/quicklog/`、`meta.json`、`meta.json.bak-*`（备份模式）及 classifyToolScaffold 的 platform 档；保留 `.sillyspec/docs/` 与合法项目文档、未知语言文件（不做语言白名单）；hasUnappliedChanges/cleanup/assess/apply/scope-audit/task-review/verify-postcheck 统一消费该单源。
故障面：漏排某类生成文件会误当交付；误排 docs/未知语言会漏交付
退役判据：若后续引入统一 janitor 清单替代逐路径规则时可重构
