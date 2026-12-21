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
