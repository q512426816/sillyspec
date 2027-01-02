## FR-core-engine-001 稳定 FR id 发号与幂等索引
变更：2026-09-18-fr-index-l1
状态：active
摘要：幂等重放；域兜底
场景正文：
- 场景：默认场景 — Given 变更归档（noAI 步）且其 requirements.md 含 FR 块（`### FR-NN: 标题`）；When indexRequirements 执行（域=design 文件清单剥 NEW: 前缀×_module-map，unmapped 兜底）；Then 新 FR 按域计数器 max+1 发全局 id `FR-<域>-NNN` 并写入 knowledge/fr/<域>.md（条目含来源变更/状态 active/摘
- 场景：幂等重放 — Given 同一变更的 indexRequirements 连续执行两次；Then 第二次 written/superseded 均空，索引文件零漂移
- 场景：域兜底 — Given 文件清单无可匹配模块；Then 条目落 knowledge/fr/unmapped.md（可见可迁移，同 decisions 先例）
全文：.sillyspec/changes/archive/2026-09-18-fr-index-l1/requirements.md#FR-01
最近确认：aae25a4

## FR-core-engine-002 承接取代链与写作期注入
变更：2026-09-18-fr-index-l1
状态：active
摘要：取代链完整
场景正文：
- 场景：默认场景 — Given requirements.md FR 块含 `承接: FR-<域>-NNN[, ...]` 行（brainstorm step8 注入清单供引用） brains；When 归档索引执行 step8 prompt 渲染；Then 旧条目状态翻 superseded + superseded_by=新 id + 链注记；承接 id 不存在→warn 留痕不阻断；未引用旧 FR 的删除/修改
- 场景：取代链完整 — Given change B 承接引用 change A 归档发的 FR-x-001；When B 归档；Then FR-x-001 状态 superseded、superseded_by=本次新号、摘要链注记在场
全文：.sillyspec/changes/archive/2026-09-18-fr-index-l1/requirements.md#FR-02
最近确认：aae25a4

## FR-core-engine-003 四类观察指标事件流
变更：2026-09-18-fr-index-l1
状态：active
摘要：本变更自举采样
场景正文：
- 场景：默认场景 — Given 三机制在位（step8 注入/step8 软门/归档承接——护栏②：任一被移除对应指标恒零即实验失真）+删除缺口探针；When 各机制动作发生；Then knowledge-hits.jsonl 落 fr-inject（条数+域）/fr-supersede（from/to/change）/fr-duplicate
- 场景：本变更自举采样 — Given 本变更自身归档（首个 epoch 样本）；Then fr-superseded 与 fr-unreferenced 各至少一条真实事件落盘（verify 读回）
全文：.sillyspec/changes/archive/2026-09-18-fr-index-l1/requirements.md#FR-03
最近确认：aae25a4

## FR-core-engine-004 D14 第四检查与覆盖面边界
变更：2026-09-18-fr-index-l1
状态：active
摘要：自举被抓即机制工作
场景正文：
- 场景：默认场景 — Given doctor archive_integrity 重扫；When 归档日期前缀 ≥ FR_INDEX_EPOCH（2026-09-18）且非 quick/scale:small 豁免面；Then 变更名须在 fr 索引「来源变更」字段在场；其 requirements 含承接行则旧条目 superseded 须已标；违者 warning offender
- 场景：自举被抓即机制工作 — Given 本变更归档时索引写入失败；When D14 重扫；Then 本变更作为 offender 出现（R-05 活证）
全文：.sillyspec/changes/archive/2026-09-18-fr-index-l1/requirements.md#FR-04
最近确认：aae25a4

## FR-core-engine-005 三轴客观定价引擎
变更：2026-09-18-ceremony-risk-pricing
状态：active
摘要：span 封顶防「单测档改半个仓」；agent 自报只升不降
场景正文：
- 场景：默认场景 — Given `src/ceremony-tier.js` 的 `computeCeremonyTier` 接收 blast（detectChangeRisk 输出+显式声明；When 任一分量达到更高档；Then `ceremony_tier = max(blast, span, friction)` 取封顶，档位 ∈ S0/S1/S2/S3（映射既有五档：doc-onl
- 场景：span 封顶防「单测档改半个仓」 — Given detectChangeRisk 判 unit-sufficient（blast=S1）但声明文件数≥8 或模块跨度≥3 或命中 QUICK_RISK_PATH；When 定价；Then tier ≥ S2（span 分量封顶生效），reasons 含 span 命中明细
- 场景：agent 自报只升不降 — Given agent 声明 needs_human_review 或显式 risk_level 升档；When 定价；Then 按升档执行且留痕；任何自报不产生降档（降档唯一通道=D-004 留理由+收口复核）
全文：.sillyspec/changes/archive/2026-09-18-ceremony-risk-pricing/requirements.md#FR-01
最近确认：7c7a85c

## FR-core-engine-006 接管 review-tier 与 plan_level 降级编排化
变更：2026-09-18-ceremony-risk-pricing
状态：active
摘要：任务②同款不再全价
场景正文：
- 场景：默认场景 — Given classifyReviewTier 现行「planLevel 三分支+文件数≤3 启发式」；When 本变更落地后；Then 评审档由 computeCeremonyTier 决定（旧文件数规则降为 S0/S1 内部断路器保兼容）；plan 阶段 plan_level 输出仅为编排标签
- 场景：任务②同款不再全价 — Given risk=unit-sufficient、span 未超阈、无摩擦记录的变更；When 进入 brainstorm Step7 审查与 plan 审查；Then 按档位化菜单执行轻仪（S1），不因「计划写得完整」进入 independent×2
全文：.sillyspec/changes/archive/2026-09-18-ceremony-risk-pricing/requirements.md#FR-02
最近确认：7c7a85c

## FR-core-engine-007 收口双跑对账（预价信声明，结算信事实）
变更：2026-09-18-ceremony-risk-pricing
状态：active
摘要：懒 agent 低报被收口抓获
场景正文：
- 场景：默认场景 — Given verify --done 与 archive confirm 两出口可取实际 diff 文件集（resolveReconcileActualFiles 单点现；When 收口；Then 用实际 diff 重跑 blast+span 得事实档；声明档<事实档 → 硬 flag（verify errors / archive 阻断警告）+ 记摩擦账
- 场景：懒 agent 低报被收口抓获 — Given design 声明面未提风险关键词（blast 判 S1）但实际 diff 命中 auth/migration 路径（事实档 S2+）；When verify --done 双跑；Then mismatch=error 硬 flag，摩擦账留档，次单预价按事实面
全文：.sillyspec/changes/archive/2026-09-18-ceremony-risk-pricing/requirements.md#FR-03
最近确认：7c7a85c

## FR-core-engine-008 friction 阶段门升档与影子期
变更：2026-09-18-ceremony-risk-pricing
状态：active
摘要：影子产物不污染主线
场景正文：
- 场景：默认场景 — Given 四阶段完成门（gate 评估点）读 friction-ledger 累计账；When gate_rollback/review_rejected 超阈；Then tier = min(S3, tier+1) 只升不降，迁移记录写 .runtime/ceremony-tier-<change>.json（withFileL
- 场景：影子产物不污染主线 — Given 影子重评审 verdict=fail 落盘；When 主线 gate 经 getLatestStageReviewRunId 找评审产物；Then 不命中影子命名空间（stage-reviews-shadow/ 隔离），主线不受影子 verdict 阻断
全文：.sillyspec/changes/archive/2026-09-18-ceremony-risk-pricing/requirements.md#FR-04
最近确认：7c7a85c

## FR-core-engine-009 probe8 diff 源替换
变更：2026-09-18-probe8-direct-compare
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given worktree 可用 worktree 缺失（in-place） git 全失败 design 清单有但 diff 无的路径；When collectProbe8DiffFiles 取数 取数 取数 渲染
全文：.sillyspec/changes/archive/2026-09-18-probe8-direct-compare/requirements.md#FR-01
最近确认：

## FR-core-engine-010 代码级字段直比
变更：2026-09-18-probe8-direct-compare
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given .js/.ts/.jsx/.tsx 前端文件 .vue / .wxml .java Controller 前端字段 ∉ backendAllFields（全仓并；Then formData./payload. 字段名 + 请求调用 8 行窗口内 DTO 字面量键 + name 属性 v-model/prop / value绑定/d
全文：.sillyspec/changes/archive/2026-09-18-probe8-direct-compare/requirements.md#FR-02
最近确认：

## FR-core-engine-011 骨架渲染与 advisory 档
变更：2026-09-18-probe8-direct-compare
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given probe8 渲染 文件含 probe8-skip（前端或后端） 非 Java 后端文件；When direct-compare 子段 提取 提取；Then 命中统计行+逐条明细行（文件:行号+说明）；全部 advisory 不阻断；渲染行不误中 verify-postcheck PROBE8 系锚点 跳过+计数 n
全文：.sillyspec/changes/archive/2026-09-18-probe8-direct-compare/requirements.md#FR-03
最近确认：

## FR-core-engine-012 三槽预填引擎
变更：2026-09-18-artifact-prefill
状态：active
摘要：核对改写
场景正文：
- 场景：默认场景 — Given src/prefill.js 三纯函数（清单←target_files 并集/决策表←D-xxx 清单/ids←FR+D 抽取）；When 生成器或 refresh 调用；Then 白名单槽落预填值+来源行内注「(预填：核对后删本注)」；槽外一律不碰；无源文件时空槽+提示行（骨架行为不变）
- 场景：核对改写 — Given task 卡 target_files 已声明六文件；When prefill-refresh 运行；Then design 清单槽出六行（NEW: 保形）带注——agent 核对删注即确认
全文：.sillyspec/changes/archive/2026-09-18-artifact-prefill/requirements.md#FR-01
最近确认：6786025

## FR-core-engine-013 refresh 重放与已确认保护
变更：2026-09-18-artifact-prefill
状态：active
摘要：人工保护
场景正文：
- 场景：默认场景 — Given sillyspec prefill-refresh --change <名>；When 槽内预填注在场；Then 重放预填（幂等）；注已删=已确认→跳过不覆盖人工内容
- 场景：人工保护 — Given 决策追踪表某行被 agent 改写且注已删；When refresh；Then 该槽跳过（confirmed 计数）
全文：.sillyspec/changes/archive/2026-09-18-artifact-prefill/requirements.md#FR-02
最近确认：6786025

## FR-core-engine-014 门禁梯度与对表
变更：2026-09-18-artifact-prefill
状态：active
摘要：注清零校验
场景正文：
- 场景：默认场景 — Given --done 门（brainstorm/plan）与归档前校验；When 白名单槽含未删注；Then --done advisory 提示；归档前 error 阻断（注清零=确认完成）；本变更对表数据（请求/上下文/摩擦 vs 基线 172/249k/9）落 b
- 场景：注清零校验 — Given 归档前 design 清单槽仍有预填注；When verify 探针；Then error——预填未确认
全文：.sillyspec/changes/archive/2026-09-18-artifact-prefill/requirements.md#FR-03
最近确认：6786025

## FR-core-engine-015 covered-service 判定形态满足覆盖等式
变更：2026-09-19-api-matrix-service-coverage
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given verify-result.md 接口验证覆盖矩阵中某端点行判定为 covered-service 且证据列含真实测试锚点（`.test.` / file:li；When verify `--done` 门禁执行 judgeApiCoverageMatrix；Then 该行计入覆盖分子（covered+covered-service == 有效分母时放行），不触发移交联动（partial/uncovered 专用）与 PASS
全文：.sillyspec/changes/archive/2026-09-19-api-matrix-service-coverage/requirements.md#FR-01
最近确认：7438d34

## FR-core-engine-016 测试锚点硬约束与八面文案同源
变更：2026-09-19-api-matrix-service-coverage
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 某端点行判定为 covered-service 而证据列缺测试锚点；When verify 门禁执行；Then error 阻断（与 non-testable 缺理由同 fail-closed 级）；且骨架/指引/模板/门禁错误文案/anchor-check/--init
全文：.sillyspec/changes/archive/2026-09-19-api-matrix-service-coverage/requirements.md#FR-02
最近确认：7438d34

## FR-core-engine-017 四阶段评审材料包契约
变更：2026-09-19-review-material-pack
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 各阶段评审派发（Grill 首轮/plan 审/execute QA/再审）；When prompt 组装；Then 必读清单段替换为材料包注入（grill-first={designDigest,fileList,crossPoints[≤5],snippets[]}；pla
全文：.sillyspec/changes/archive/2026-09-19-review-material-pack/requirements.md#FR-01
最近确认：7438d34

## FR-core-engine-018 再审唯一材料化＋基准面语义
变更：2026-09-19-review-material-pack
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 再审派发（同阶段上一轮 findings 在场）；When {PRIOR_REVIEW_FACTS} 渲染；Then 复审基线段为排他语（本轮唯一基准面）＋上一轮 findings＋对应修复 diff；四阶段评审者首项自检「材料包是否足以逐条作答；不足→cannot_verif
全文：.sillyspec/changes/archive/2026-09-19-review-material-pack/requirements.md#FR-02
最近确认：7438d34

## FR-core-engine-019 机械验收钉
变更：2026-09-19-review-material-pack
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 阶段 prompt 模板；When 回归测试执行；Then grep 断言无「必须读取完整」「素材宁可多读」两原语（全仓命中均在改写面内）；包组装 helper 四阶段形态单测；排他语在场断言。
全文：.sillyspec/changes/archive/2026-09-19-review-material-pack/requirements.md#FR-03
最近确认：7438d34

## FR-core-engine-020 CLI 机械注入接线
变更：2026-09-19-review-material-cli-wiring
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 三阶段评审派发（Grill 首轮/plan 审/execute QA）且 step prompt 含 {REVIEW_TIER}/{REVIEW_MATERIA；When prompt.js tier 注入链渲染；Then {REVIEW_MATERIALS} 被装配结果填充（brainstorm→grill-first、plan→plan-review、execute→execu
全文：.sillyspec/changes/archive/2026-09-19-review-material-cli-wiring/requirements.md#FR-01
最近确认：33fca7f

## FR-core-engine-021 混合组包边界
变更：2026-09-19-review-material-cli-wiring
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 装配函数 assembleStageReviewMaterials；When CLI 半边素材收集；Then grill-first={designDigest（章节行号索引+背景/设计目标节）, fileList（design.md 文件变更清单表路径列）}；plan
全文：.sillyspec/changes/archive/2026-09-19-review-material-cli-wiring/requirements.md#FR-02
最近确认：33fca7f

## FR-core-engine-022 验收钉
变更：2026-09-19-review-material-cli-wiring
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 回归测试执行；When test/review-material-pack.test.mjs 跑；Then 既有组一（两原语绝迹）/组二（包形态+joins≥2+两槽互斥）/组三（排他语）零改动保持绿；新增组四：装配函数三形态非空断言（fixture）＋接线源码钉（主
全文：.sillyspec/changes/archive/2026-09-19-review-material-cli-wiring/requirements.md#FR-03
最近确认：33fca7f

## FR-core-engine-023 span_risk 声明段与装载器
变更：2026-09-19-span-risk-pattern-migration
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given `_module-map.yaml` 顶层含 `span_risk:` 字符串数组段；When `loadSpanRiskPatterns({specBase, project})` / `loadSpanRiskPatternsAllProjects({；Then 返回编译产物 `[{pattern, re}]`（token 转义后编译为现行同款边界锚定正则：前界 `(?:^|[/_-])`、后界 `(?=[/._-]|$
全文：.sillyspec/changes/archive/2026-09-19-span-risk-pattern-migration/requirements.md#FR-01
最近确认：c796534

## FR-core-engine-024 定价消费面切换（ceremony span 轴）
变更：2026-09-19-span-risk-pattern-migration
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given computeCeremonyTier 收到 opts.spanRiskPatterns（声明表编译产物）；When 声明文件命中任一 token；Then span ≥ S2 且 reasons 记 `span=S2（风险路径命中 <token>：<files>）`；opts.spanRiskPatterns 缺省
全文：.sillyspec/changes/archive/2026-09-19-span-risk-pattern-migration/requirements.md#FR-02
最近确认：c796534

## FR-core-engine-025 quick 画像消费面切换
变更：2026-09-19-span-risk-pattern-migration
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given computeGateProfile 收到 opts.riskTable（声明表编译产物）；When 非文档文件命中任一 token；Then riskHits 记 `{pattern, file}`、判级 L2、checks.runtimeEvidence='required'；riskTable 缺
全文：.sillyspec/changes/archive/2026-09-19-span-risk-pattern-migration/requirements.md#FR-03
最近确认：c796534

## FR-core-engine-026 硬退役与自举
变更：2026-09-19-span-risk-pattern-migration
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 本变更合入；Then QUICK_RISK_PATH_PATTERNS 定义/导出/引用全仓零残留；本仓 map 携带 `[migrate, migration, migration
全文：.sillyspec/changes/archive/2026-09-19-span-risk-pattern-migration/requirements.md#FR-04
最近确认：c796534

## FR-core-engine-027 回归钉
变更：2026-09-19-span-risk-pattern-migration
状态：active
摘要：（无场景名）
场景正文：
- 场景：默认场景 — Given 测试套件；When 全量跑；Then 编译等价性钉（六域展开 token 集 vs 旧正则，代表性路径集含 author/booking/lockfile 反例，命中面逐字节相同）绿；modules
全文：.sillyspec/changes/archive/2026-09-19-span-risk-pattern-migration/requirements.md#FR-05
最近确认：c796534

## FR-core-engine-028 依据决策机读链
变更：2026-09-20-fr-index-l2
状态：active
摘要：默认场景
依据决策：D-001@v1
场景正文：
- 场景：默认场景 — Given requirements.md 含决策覆盖矩阵（D-xxx@vN → FR-NN 映射）；When 归档 indexRequirements 执行；Then 条目含「依据决策：」行、digest 条目含 decisions 数组；无矩阵/无命中省略行且不阻断
全文：.sillyspec/changes/archive/2026-09-20-fr-index-l2/requirements.md#FR-01
最近确认：4222a90b

## FR-core-engine-029 模块卡指针显式化
变更：2026-09-20-fr-index-l2
状态：active
摘要：默认场景
依据决策：D-002@v1
场景正文：
- 场景：默认场景 — Given 任一 knowledge/fr/<域>.md 文件写入/更新；When 文件头 blockquote 落盘；Then 含「模块卡：modules/<域>.md」一行
全文：.sillyspec/changes/archive/2026-09-20-fr-index-l2/requirements.md#FR-02
最近确认：4222a90b

## FR-core-engine-030 GWT 场景正文入库
变更：2026-09-20-fr-index-l2
状态：active
摘要：默认场景
依据决策：D-003@v2
场景正文：
- 场景：默认场景 — Given requirements.md 含 Given/When/Then 行；When 归档 indexRequirements 执行；Then 条目含「场景正文：」块（每场景一行，各段截 80 字，≤5 场景）
全文：.sillyspec/changes/archive/2026-09-20-fr-index-l2/requirements.md#FR-03
最近确认：4222a90b

## FR-core-engine-031 存量回填
变更：2026-09-20-fr-index-l2
状态：active
摘要：默认场景
依据决策：D-003@v2
场景正文：
- 场景：默认场景 — Given knowledge/fr 存在 active 条目缺场景正文，且其来源变更归档目录 requirements.md 在场；When sillyspec fr-backfill 执行；Then 按标题匹配补齐正文（幂等：已有正文的条目跳过；匹配失败警告不阻断）
全文：.sillyspec/changes/archive/2026-09-20-fr-index-l2/requirements.md#FR-04
最近确认：4222a90b

## FR-core-engine-032 跨仓条目按仓真实对账
变更：2026-09-20-scope-audit-cross-repo
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 多仓变更（design 清单含跨仓子段/`cross-repo:` 前缀条目，repoKey 已在 local.yaml repos 注册）且变更已进入 exe；When computeChangeScopeAudit 运行；Then 跨仓行携带真实 `verdict`（planned/unplanned/untouched 三态，按该仓 actual × 声明面差集）、`additions/
全文：.sillyspec/changes/archive/2026-09-20-scope-audit-cross-repo/requirements.md#FR-01
最近确认：50c29406

## FR-core-engine-033 锚点分级
变更：2026-09-20-scope-audit-cross-repo
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given collectRepoActual 对某跨仓仓采集；When 依次判定锚点；Then 按优先级取首个可得档：①reviews-range（execute-runs task review 的 base..head 区间文件集并集，有 diffPa
全文：.sillyspec/changes/archive/2026-09-20-scope-audit-cross-repo/requirements.md#FR-02
最近确认：50c29406

## FR-core-engine-034 --json 契约仓库维度（第一交付物，additive）
变更：2026-09-20-scope-audit-cross-repo
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given `scope-audit --change <c> --json`；When 计划侧含跨仓条目且非预执行形态；Then 信封新增 `repos: [{key, repoPath, anchor, totals{files,additions,deletions,planned,u
全文：.sillyspec/changes/archive/2026-09-20-scope-audit-cross-repo/requirements.md#FR-03
最近确认：50c29406

## FR-core-engine-035 预执行与降级形态
变更：2026-09-20-scope-audit-cross-repo
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 变更未进入 execute（主仓三信号全无+四类证据全缺）或某跨仓仓 degraded；When computeChangeScopeAudit 运行；Then 预执行形态跨仓行保持清单视图（untouched+crossRepo 标注，不调内核——B/C 档 status 会捕该仓他人脏文件）；degraded 仓跨仓
全文：.sillyspec/changes/archive/2026-09-20-scope-audit-cross-repo/requirements.md#FR-04
最近确认：50c29406

## FR-core-engine-036 文本表与 --file
变更：2026-09-20-scope-audit-cross-repo
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given renderScopeAuditTable / getFileDiff 消费含跨仓行的结果；When 渲染/查询；Then 跨仓行 label 为真实三态带仓标（如「✓ 计划内 [sub-grid-security]」，degraded 仓保留 ⊘）；表尾出 per-repo 汇总行
全文：.sillyspec/changes/archive/2026-09-20-scope-audit-cross-repo/requirements.md#FR-05
最近确认：50c29406

## FR-core-engine-037 快照与冻结语义
变更：2026-09-20-scope-audit-cross-repo
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given execute --done 落快照 / 查询面读快照；When 结果对象含跨仓真实行与 repos[]；Then 新快照自动冻结（落盘链零改动）；查询面跨仓照快照回放（settled 回放 return 增量透传 snap.repos，旧快照无键不输出）；settled n
全文：.sillyspec/changes/archive/2026-09-20-scope-audit-cross-repo/requirements.md#FR-06
最近确认：50c29406

## FR-core-engine-038 共享内核单一真相源
变更：2026-09-20-scope-audit-cross-repo
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given scope-audit 与 verify-postcheck 两消费方；When 跨仓 per-repo 采集；Then 均消费 collectRepoActual 共享内核（仓解析/路径归一/大小写折叠/porcelain 解析/锚点分级单点实现，行数采集留调用方）；reconc
全文：.sillyspec/changes/archive/2026-09-20-scope-audit-cross-repo/requirements.md#FR-07
最近确认：50c29406

## FR-core-engine-039 buildDepsBatches 的 py 运行器推断保留 cd <dir> &
变更：2026-09-25-deps-cwd-prefix
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 轻量跑道在跑；When flow done 裁决执行；Then buildDepsBatches 的 py 运行器推断保留 cd <dir> && 前缀（首个 pytest 段含链前缀整体提取），且批次内文件路径按该 dir
全文：.sillyspec/changes/archive/2026-09-25-deps-cwd-prefix/requirements.md#FR-01
最近确认：3ab70d08d737b30b488d80e17a1e1288f27a3bd5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-deps-cwd-prefix:flow:FR-01
  tests: test/deps-cwd-prefix.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-deps-cwd-prefix
  status: active

## FR-core-engine-040 无 cd 前缀的模块命令行为不变（裸 pytest 段提取）；无命中模块兜底 p
变更：2026-09-25-deps-cwd-prefix
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 轻量跑道在跑；When flow done 裁决执行；Then 无 cd 前缀的模块命令行为不变（裸 pytest 段提取）；无命中模块兜底 python -m pytest 不变
全文：.sillyspec/changes/archive/2026-09-25-deps-cwd-prefix/requirements.md#FR-02
最近确认：3ab70d08d737b30b488d80e17a1e1288f27a3bd5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-deps-cwd-prefix:flow:FR-02
  tests: test/deps-cwd-prefix.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-deps-cwd-prefix
  status: active

## FR-core-engine-041 buildDepsBatches 导出并新增单测：带 cd 前缀的命令与路径重定
变更：2026-09-25-deps-cwd-prefix
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 轻量跑道在跑；When flow done 裁决执行；Then buildDepsBatches 导出并新增单测：带 cd 前缀的命令与路径重定基/裸命令不变/兜底三态
全文：.sillyspec/changes/archive/2026-09-25-deps-cwd-prefix/requirements.md#FR-03
最近确认：3ab70d08d737b30b488d80e17a1e1288f27a3bd5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-deps-cwd-prefix:flow:FR-03
  tests: test/deps-cwd-prefix.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-deps-cwd-prefix
  status: active

## FR-core-engine-042 flow 系与 test:core 全绿
变更：2026-09-25-deps-cwd-prefix
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given flow 轻量跑道在跑；When flow done 裁决执行；Then flow 系与 test:core 全绿
全文：.sillyspec/changes/archive/2026-09-25-deps-cwd-prefix/requirements.md#FR-04
最近确认：3ab70d08d737b30b488d80e17a1e1288f27a3bd5

## FR-core-engine-043 命中源空回退（module 策略）
变更：2026-09-26-thin-gate-module-source
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 全部改动已提交（thin「先提交再收口」的常态，git diff HEAD 为空）且调用方传入 restrictFiles（会话清单，与快照 overlay 同
全文：.sillyspec/changes/archive/2026-09-26-thin-gate-module-source/requirements.md#FR-01
最近确认：68be9c9edfb43a60e41299015658005435ab9e10

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-thin-gate-module-source:flow:FR-01
  tests: test/verify-gate-restrict-source.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-thin-gate-module-source
  status: active

## FR-core-engine-044 无清单维持 skip 语义（回归保护）
变更：2026-09-26-thin-gate-module-source
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 同仓但调用方未传 restrictFiles，When 模块选择源为空，Then 维持 module-zero-hit-skip：status=skipped、
全文：.sillyspec/changes/archive/2026-09-26-thin-gate-module-source/requirements.md#FR-02
最近确认：68be9c9edfb43a60e41299015658005435ab9e10

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-thin-gate-module-source:flow:FR-02
  tests: test/verify-gate-restrict-source.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-thin-gate-module-source
  status: active

## FR-core-engine-045 deps-auto 缺省收窄分支同款回退
变更：2026-09-26-thin-gate-module-source
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 未配置 test_strategy 的仓、改动已全部提交、restrictFiles 含测试文件，When runVerifyTestCheck 走 deps-
全文：.sillyspec/changes/archive/2026-09-26-thin-gate-module-source/requirements.md#FR-03
最近确认：68be9c9edfb43a60e41299015658005435ab9e10

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-thin-gate-module-source:flow:FR-03
  tests: test/verify-gate-restrict-source.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-thin-gate-module-source
  status: active

## FR-core-engine-046 全量测试与 lint 绿
变更：2026-09-26-thin-gate-module-source
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 本变更合入后，When 执行 npm test（全量）与 npm run lint，Then 全部通过。
全文：.sillyspec/changes/archive/2026-09-26-thin-gate-module-source/requirements.md#FR-04
最近确认：68be9c9edfb43a60e41299015658005435ab9e10

## FR-core-engine-047 JSX 卷运行器推断
变更：2026-09-26-residual-runner-parity
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given .tsx/.jsx 用 node --test 直跑恒败（node 原生不支持 JSX）；When js 卷分拣出 JSX 文件并从命中命令串推断 vitest/jest（与 py 侧 pytest 推断同法） 有运行器则 deps(auto-jsx) 批（v
全文：.sillyspec/changes/archive/2026-09-26-residual-runner-parity/requirements.md#FR-01
最近确认：0c507e2ebe90ac31d847cd319669d4a9b13a3f91

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-residual-runner-parity:flow:FR-01
  tests: test/residual-runner-parity.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-residual-runner-parity
  status: active

## FR-core-engine-048 无运行器整批 skip
变更：2026-09-26-residual-runner-parity
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 命中命令串提不出 vitest/jest；When deps(auto-jsx-skip)（command null） 两消费点不跑不拦、warn+skipped 留痕（漏测可见非静默，转项目运行器执行）
全文：.sillyspec/changes/archive/2026-09-26-residual-runner-parity/requirements.md#FR-02
最近确认：0c507e2ebe90ac31d847cd319669d4a9b13a3f91

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-residual-runner-parity:flow:FR-02
  tests: test/residual-runner-parity.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-residual-runner-parity
  status: active

## FR-core-engine-049 原生批零变化
变更：2026-09-26-residual-runner-parity
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given .ts/.js node 原生可跑（既有行为）；When 分拣后照旧 node --test；Then deps-cwd-prefix ④钉复验通过
全文：.sillyspec/changes/archive/2026-09-26-residual-runner-parity/requirements.md#FR-03
最近确认：0c507e2ebe90ac31d847cd319669d4a9b13a3f91

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-residual-runner-parity:flow:FR-03
  tests: test/deps-cwd-prefix.test.mjs | test/residual-runner-parity.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-residual-runner-parity
  status: active

## FR-core-engine-050 B1 meta 分支锚点第三候选
变更：2026-09-26-reconcile-source-isolation
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 非约定命名分支（如实验分支 r18/sf-full）使 sillyspec/<change> 与审计 tag 均落空；When 扫 worktrees meta 按 changeName 键匹配取 meta.branch（rev-parse 验证 ref 在场） diffRef 命中该分
全文：.sillyspec/changes/archive/2026-09-26-reconcile-source-isolation/requirements.md#FR-01
最近确认：3eb3bfbff3b9962ef5430bd6c75ea299bfda9df5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-reconcile-source-isolation:flow:FR-01
  tests: test/reconcile-source-isolation.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-reconcile-source-isolation
  status: active

## FR-core-engine-051 死锁诊断
变更：2026-09-26-reconcile-source-isolation
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given post-apply 形态 actual 源全空（典型「主仓被并行会话推进」——提交/暂存被他人裸提交扫走）；When parallelAdvanceHint 在场并经 notes 带出 提示含形态说明/明禁暂存物化自救/安全出路（登记分支锚定或按 AGENTS 规则 18 对账
全文：.sillyspec/changes/archive/2026-09-26-reconcile-source-isolation/requirements.md#FR-02
最近确认：3eb3bfbff3b9962ef5430bd6c75ea299bfda9df5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-reconcile-source-isolation:flow:FR-02
  tests: test/reconcile-source-isolation.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-reconcile-source-isolation
  status: active

## FR-core-engine-052 不误报
变更：2026-09-26-reconcile-source-isolation
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 有文件面（porcelain 有行）或有锚定源（diff/apply-pathspec）；When 诊断条件不满足；Then 无 hint；既有源与形态 A 零变化（61 用例零回归）
全文：.sillyspec/changes/archive/2026-09-26-reconcile-source-isolation/requirements.md#FR-03
最近确认：3eb3bfbff3b9962ef5430bd6c75ea299bfda9df5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-26-reconcile-source-isolation:flow:FR-03
  tests: test/reconcile-source-isolation.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-26-reconcile-source-isolation
  status: active

## FR-core-engine-053 新增 tests redomain 子命令：--from <域> --to <域> [--ancho
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 迁移 相关模块就绪；When 新增 tests redomain 子命令：--from <域> --to <域> [--anchor <FR-id>]，干跑缺省列出将迁移条目，--write；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-01
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-01
  tests: test/redomain.test.mjs「⑤ CLI 端到端」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-054 条目 ID 保持不变（单一身份——绑定/supersede 链/最近确认锚全靠 ID，迁域不换号
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 条目 ID 保持不变（单一身份——绑定/supersede 链/最近确认锚全靠 ID，迁域不换号；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-02
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-02
  tests: test/redomain.test.mjs「② 单条迁移」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-055 前缀与域不符属历史痕迹，文档说明）
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 前缀与域不符属历史痕迹，文档说明）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-03
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

## FR-core-engine-056 段切割用 splitKnowledgeSections
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 段切割用 splitKnowledgeSections；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-04
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-04
  tests: test/redomain.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-057 joinKnowledgeFile 单源
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When joinKnowledgeFile 单源；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-05
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-05
  tests: test/redomain.test.mjs「②」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-058 目标域文件缺席则按 loadDomainSections 同款头新建
变更：2026-09-27-redomain
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 目标域文件缺席；Then 按 loadDomainSections 同款头新建
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-06
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-06
  tests: test/redomain.test.mjs「③ 目标新建路径」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-059 目标域无 INDEX 路由行则经 syncIndexRoutingLines 补
变更：2026-09-27-redomain
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 目标域无 INDEX 路由行；Then 经 syncIndexRoutingLines 补
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-07
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-07
  tests: test/redomain.test.mjs「③」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-060 全域迁移后源域文件剩 0 条目时删除源文件（防空壳域）
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 迁移 相关模块就绪；When 全域迁移后源域文件剩 0 条目时删除源文件（防空壳域）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-08
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-08
  tests: test/redomain.test.mjs「③」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-061 anchor 模式精确单条
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When anchor 模式精确单条；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-09
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-09
  tests: test/redomain.test.mjs「①②」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-062 测试：单条迁移/全域迁移/目标文件新建/INDEX 补行/幂等（迁过的不再迁）/干跑不落盘
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 / 迁移 / 幂等 相关模块就绪；When 测试：单条迁移/全域迁移/目标文件新建/INDEX 补行/幂等（迁过的不再迁）/干跑不落盘；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-10
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-redomain:flow:FR-10
  tests: test/redomain.test.mjs「④ 防线」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-redomain
  status: active

## FR-core-engine-063 全仓测试绿
变更：2026-09-27-redomain
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 全仓测试绿；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-redomain/requirements.md#FR-11
最近确认：8b454e10018457d8a73086a3158e51c1a9eb2ad5

## FR-core-engine-064 buildFrozenPatch 的 diff 采集失败必须判采集失败（fail-closed），不得落 patchStatus ok 的伪完整 patch（评审 P1 清偿）
变更：2026-09-27-thin-module-scope-persist
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 冻结 patch 生成时 `git diff <baseRef>` 执行失败（如 core.bare 误写、git 环境异常）；When buildFrozenPatch 被调用；Then 返回 null（调用方 patchStatus=failed 留痕），patch 正文不得只含 untracked 自拼 hunk 而缺全部 tracked 改
全文：.sillyspec/changes/archive/2026-09-27-thin-module-scope-persist/requirements.md#FR-05
最近确认：206278f5f9a71352bff93bdd9857447e6648aaaf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-thin-module-scope-persist:flow:FR-05
  tests: test/flow-parity.test.mjs | test/scope-audit.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-thin-module-scope-persist
  status: active

## FR-core-engine-065 flow done 时模块对账结果以结构化数据落盘进 change-patch.json（受影响模块
变更：2026-09-27-thin-module-scope-persist
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When flow done 时模块对账结果以结构化数据落盘进 change-patch.json（受影响模块 id/命中文件数/文档相对路径/文档是否随变更更新，及未登；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-thin-module-scope-persist/requirements.md#FR-01
最近确认：206278f5f9a71352bff93bdd9857447e6648aaaf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-thin-module-scope-persist:flow:FR-01
  tests: test/flow-parity.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-thin-module-scope-persist
  status: active

## FR-core-engine-066 落盘口径与 console 对账输出口径一致（同一次计算结果，非二次推导）
变更：2026-09-27-thin-module-scope-persist
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 落盘口径与 console 对账输出口径一致（同一次计算结果，非二次推导）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-thin-module-scope-persist/requirements.md#FR-02
最近确认：206278f5f9a71352bff93bdd9857447e6648aaaf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-thin-module-scope-persist:flow:FR-02
  tests: test/flow-parity.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-thin-module-scope-persist
  status: active

## FR-core-engine-067 无模块图或零命中时向后兼容：不写段或写空数组，不报错不阻断收口
变更：2026-09-27-thin-module-scope-persist
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 无模块图或零命中时向后兼容：不写段或写空数组，不报错不阻断收口；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-thin-module-scope-persist/requirements.md#FR-03
最近确认：206278f5f9a71352bff93bdd9857447e6648aaaf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-thin-module-scope-persist:flow:FR-03
  tests: test/flow-parity.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-thin-module-scope-persist
  status: active

## FR-core-engine-068 有测试锁定结构化落盘行为与向后兼容行为
变更：2026-09-27-thin-module-scope-persist
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 有测试锁定结构化落盘行为与向后兼容行为；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-27-thin-module-scope-persist/requirements.md#FR-04
最近确认：206278f5f9a71352bff93bdd9857447e6648aaaf

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-27-thin-module-scope-persist:flow:FR-04
  tests: test/flow-parity.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-27-thin-module-scope-persist
  status: active

## FR-core-engine-069 豁免模式支持锚定式语法：以^开头或以$结尾的模式按正则匹配整行（trim 后），无锚定者维持子串（跨
变更：2026-09-28-known-failures-hardening
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 豁免模式支持锚定式语法：以^开头或以$结尾的模式按正；Then 匹配整行（trim 后），无锚定者维持子串（跨仓向后兼容）
全文：.sillyspec/changes/archive/2026-09-28-known-failures-hardening/requirements.md#FR-01
最近确认：309f6ffaa39f1c07f9592ccfac1b9b0d5f872d8d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-known-failures-hardening:flow:FR-01
  tests: test/verify-postcheck-known-failures.test.mjs「锚定式豁免硬行（✖）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-known-failures-hardening
  status: active

## FR-core-engine-070 硬失败行保护：测试运行器权威失败标记行（含✖、not ok、--- FAIL、failing tes
变更：2026-09-28-known-failures-hardening
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 硬失败行保护：测试运行器权威失败标记行（含✖、not ok、--- FAIL、failing tests、行首 AssertionError 等形态）只能被锚定；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-known-failures-hardening/requirements.md#FR-02
最近确认：309f6ffaa39f1c07f9592ccfac1b9b0d5f872d8d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-known-failures-hardening:flow:FR-02
  tests: test/verify-postcheck-known-failures.test.mjs「M1: 裸 --- 不再吞 go --- FAIL: 行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-known-failures-hardening
  status: active

## FR-core-engine-071 分层入库：新增入库的 .sillyspec/known-failures.yaml 承载工具债类豁免
变更：2026-09-28-known-failures-hardening
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 分层入库：新增入库的 .sillyspec/known-failures.yaml 承载工具债类豁免（先例 redlines.yaml），loader 合并读取；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-known-failures-hardening/requirements.md#FR-03
最近确认：309f6ffaa39f1c07f9592ccfac1b9b0d5f872d8d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-known-failures-hardening:flow:FR-03
  tests: test/verify-postcheck-known-failures.test.mjs「合并装载: 入库文件解析 24 条」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-known-failures-hardening
  status: active

## FR-core-engine-072 既有 27 条逐条审计——陈旧垃圾删除、可锚定者锚定、无法与真实失败区分者加临时注记并注明结构化报告
变更：2026-09-28-known-failures-hardening
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 既有 27 条逐条审计——陈旧垃圾删除、可锚定者锚定、无法与真实失败区分者加临时注记并注明结构化报告落地后删；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-known-failures-hardening/requirements.md#FR-04
最近确认：309f6ffaa39f1c07f9592ccfac1b9b0d5f872d8d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-known-failures-hardening:flow:FR-04
  tests: test/verify-postcheck-known-failures.test.mjs「裁判: 裸子串命中披露收敛提示」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-known-failures-hardening
  status: active

## FR-core-engine-073 裁判输出可审计：豁免通过时逐行标注命中模式与其形态（锚定或裸子串警告），裸子串命中给出收敛提示
变更：2026-09-28-known-failures-hardening
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 裁判输出可审计：豁免通过时逐行标注命中模式与其形态（锚定或裸子串警告），裸子串命中给出收敛提示；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-known-failures-hardening/requirements.md#FR-05
最近确认：309f6ffaa39f1c07f9592ccfac1b9b0d5f872d8d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-known-failures-hardening:flow:FR-05
  tests: test/verify-postcheck-known-failures.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-known-failures-hardening
  status: active

## FR-core-engine-074 既有 known-failures 测试扩展覆盖：锚定式豁免硬行、裸子串不豁免硬行、合并读取、go
变更：2026-09-28-known-failures-hardening
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 既有 known-failures 测试扩展覆盖：锚定式豁免硬行、裸子串不豁免硬行、合并读取、go FAIL 行不被吞四个关键行为；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-known-failures-hardening/requirements.md#FR-06
最近确认：309f6ffaa39f1c07f9592ccfac1b9b0d5f872d8d

## FR-core-engine-075 跨仓零破坏：消费者仓 local.yaml 裸子串模式语义不变（仅新增硬行保护与其收窄）
变更：2026-09-28-known-failures-hardening
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 跨仓零破坏：消费者仓 local.yaml 裸子串模式语义不变（仅新增硬行保护与其收窄）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-known-failures-hardening/requirements.md#FR-07
最近确认：309f6ffaa39f1c07f9592ccfac1b9b0d5f872d8d

## FR-core-engine-076 deps(auto-js) 批改 node:test 双报告器（spec 到 stderr 人读、t
变更：2026-09-28-tap-judge
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When deps(auto-js) 批改 node:test 双报告器（spec 到 stderr 人读、tap 到 stdout 机读），judgeTapOutput；Then 零断裂
全文：.sillyspec/changes/archive/2026-09-28-tap-judge/requirements.md#FR-01
最近确认：bdd45b24cf039b38828e4e58b6d71e0ea2d874d0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-tap-judge:flow:FR-01
  tests: test/tap-judge.test.mjs「TAP 失败：锚定式豁免 1 条 + 未豁免 1 条 → failed 且 remaining 精确到用例行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-tap-judge
  status: active

## FR-core-engine-077 豁免匹配复用 buildExemptPats 与 matchExemptLine 共用单点（锚定式、
变更：2026-09-28-tap-judge
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 豁免匹配复用 buildExemptPats 与 matchExemptLine 共用单点（锚定式、裸子串、泛用停用语义与既有完全一致）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-tap-judge/requirements.md#FR-02
最近确认：bdd45b24cf039b38828e4e58b6d71e0ea2d874d0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-tap-judge:flow:FR-02
  tests: test/verify-postcheck-known-failures.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-tap-judge
  status: active

## FR-core-engine-078 P1 根因修复：runOneModule execSync 剥离 NODE_TEST_CONTEXT
变更：2026-09-28-tap-judge
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When P1 根因修复：runOneModule execSync 剥离 NODE_TEST_CONTEXT（父级 node:test 进程 env 泄漏致内层 nod；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-tap-judge/requirements.md#FR-03
最近确认：bdd45b24cf039b38828e4e58b6d71e0ea2d874d0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-tap-judge:flow:FR-03
  tests: test/tap-judge.test.mjs「集成」用例
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-tap-judge
  status: active

## FR-core-engine-079 local.yaml 豁免 D 组三条按删除条件移除（⑮ 与两条 fixture——根因已修）
变更：2026-09-28-tap-judge
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When local.yaml 豁免 D 组三条按删除条件移除（⑮ 与两条 fixture——根因已修）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-tap-judge/requirements.md#FR-04
最近确认：bdd45b24cf039b38828e4e58b6d71e0ea2d874d0

## FR-core-engine-080 单测六用例含真实双报告器集成（发现并锁定嵌套 env 坑）
变更：2026-09-28-tap-judge
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 单测六用例含真实双报告器集成（发现并锁定嵌套 env 坑）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-tap-judge/requirements.md#FR-05
最近确认：bdd45b24cf039b38828e4e58b6d71e0ea2d874d0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-tap-judge:flow:FR-05
  tests: test/tap-judge.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-tap-judge
  status: active

## FR-core-engine-081 快照增两源：verify-runs 本变更最新实测结论（目录名 status duration 入
变更：2026-09-28-watcher-signal-widen
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 快照增两源：verify-runs 本变更最新实测结论（目录名 status duration 入 snap.gateRun）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-watcher-signal-widen/requirements.md#FR-01
最近确认：5e564b73c4c4eaecec2998f35d504c3429936543

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-watcher-signal-widen:flow:FR-01
  tests: test/watcher.test.mjs「watcher-signal-widen: gate-run 与 config-change 事件」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-watcher-signal-widen
  status: active

## FR-core-engine-082 specBase local.yaml mtime 事实（snap.localConfig，内容不上
变更：2026-09-28-watcher-signal-widen
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When specBase local.yaml mtime 事实（snap.localConfig，内容不上行只留痕）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-watcher-signal-widen/requirements.md#FR-02
最近确认：5e564b73c4c4eaecec2998f35d504c3429936543

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-watcher-signal-widen:flow:FR-02
  tests: test/watcher.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-watcher-signal-widen
  status: active

## FR-core-engine-083 基础事件增两条：gate-run（实测结论变化——停滞判定的活跃信号，计入 lastActivity
变更：2026-09-28-watcher-signal-widen
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 基础事件增两条：gate-run（实测结论变化——停滞判定的活跃信号，计入 lastActivityAt）与 config-change（本地配置有变更事实）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-watcher-signal-widen/requirements.md#FR-03
最近确认：5e564b73c4c4eaecec2998f35d504c3429936543

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-watcher-signal-widen:flow:FR-03
  tests: test/watcher.test.mjs「watcher-signal-widen: 假勾选 pending 消解路径」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-watcher-signal-widen
  status: active

## FR-core-engine-084 假勾选消解：ruleFakeCheck 改带状态——无证据翻格先记 pending 并警告
变更：2026-09-28-watcher-signal-widen
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 假勾选消解：ruleFakeCheck 改带状态——无证据翻格先记 pending 并警告；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-watcher-signal-widen/requirements.md#FR-04
最近确认：5e564b73c4c4eaecec2998f35d504c3429936543

## FR-core-engine-085 后续快照区间新提交或 review mtime 补上证据时发 fake-check-cleared
变更：2026-09-28-watcher-signal-widen
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 后续快照区间新提交或 review mtime 补上证据时发 fake-check-cleared 事件并清 pending（时间线可见消解）；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-watcher-signal-widen/requirements.md#FR-05
最近确认：5e564b73c4c4eaecec2998f35d504c3429936543

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-watcher-signal-widen:flow:FR-05
  tests: test/watcher.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-watcher-signal-widen
  status: active

## FR-core-engine-086 runCrossRepoFullTest 与 runFullCommand 两处 execSync
变更：2026-09-28-watcher-signal-widen
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When runCrossRepoFullTest 与 runFullCommand 两处 execSync 剥离 NODE_TEST_CONTEXT（与 runOneM；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-watcher-signal-widen/requirements.md#FR-06
最近确认：5e564b73c4c4eaecec2998f35d504c3429936543

## FR-core-engine-087 既有 watcher 测试全绿并扩展：新源快照字段、两新事件、pending 消解路径、env 清洗
变更：2026-09-28-watcher-signal-widen
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 既有 watcher 测试全绿并扩展：新源快照字段、两新事件、pending 消解路径、env 清洗单点共用；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-watcher-signal-widen/requirements.md#FR-07
最近确认：5e564b73c4c4eaecec2998f35d504c3429936543

## FR-core-engine-088 查询「穷举」「关键词表」「分类表」等仅出现在理由文本的近义词时，D-001@v1 枚举开放世界死路条
变更：2026-09-28-knowledge-reason-overlap
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 查询「穷举」「关键词表」「分类表」等仅出现在理由文本的近义词时，D-001@v1 枚举开放世界死路条目进 decisionHits 前 5；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-knowledge-reason-overlap/requirements.md#FR-01
最近确认：ebc3ae489dd88b6f5748f0be96e06349d3a0acf0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-reason-overlap:flow:FR-01
  tests: test/knowledge-inject-ranking.test.mjs | test/knowledge-reason-overlap.test.mjs「①近义置顶／②主场景不回归／④真实库钉子」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-reason-overlap
  status: active

## FR-core-engine-089 主场景（标题词如 枚举/开放世界）排序不回归，仍置顶
变更：2026-09-28-knowledge-reason-overlap
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 主场景（标题词如 枚举/开放世界）排序不回归，仍置顶；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-knowledge-reason-overlap/requirements.md#FR-02
最近确认：ebc3ae489dd88b6f5748f0be96e06349d3a0acf0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-reason-overlap:flow:FR-02
  tests: test/knowledge-inject-ranking.test.mjs | test/knowledge-reason-overlap.test.mjs「①近义置顶／②主场景不回归／④真实库钉子」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-reason-overlap
  status: active

## FR-core-engine-090 空标题 rejected 条目在近义查询下不再以文件序压制相关死路条目
变更：2026-09-28-knowledge-reason-overlap
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 空标题 rejected 条目在近义查询下不再以文件序压制相关死路条目；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-knowledge-reason-overlap/requirements.md#FR-03
最近确认：ebc3ae489dd88b6f5748f0be96e06349d3a0acf0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-reason-overlap:flow:FR-03
  tests: test/knowledge-inject-ranking.test.mjs | test/knowledge-reason-overlap.test.mjs「①近义置顶／②主场景不回归／④真实库钉子」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-reason-overlap
  status: active

## FR-core-engine-091 测试钉住近义/主场景/精度三面
变更：2026-09-28-knowledge-reason-overlap
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 测试 相关模块就绪；When 测试钉住近义/主场景/精度三面；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-knowledge-reason-overlap/requirements.md#FR-04
最近确认：ebc3ae489dd88b6f5748f0be96e06349d3a0acf0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-reason-overlap:flow:FR-04
  tests: test/knowledge-inject-ranking.test.mjs | test/knowledge-reason-overlap.test.mjs「①近义置顶／②主场景不回归／④真实库钉子」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-reason-overlap
  status: active

## FR-core-engine-092 npm run test:core 全绿
变更：2026-09-28-knowledge-reason-overlap
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When npm run test:core 全绿；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-knowledge-reason-overlap/requirements.md#FR-05
最近确认：ebc3ae489dd88b6f5748f0be96e06349d3a0acf0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-reason-overlap:flow:FR-05
  tests: test/knowledge-inject-ranking.test.mjs | test/knowledge-reason-overlap.test.mjs「①近义置顶／②主场景不回归／④真实库钉子」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-reason-overlap
  status: active

## FR-core-engine-093 评分只计内容字符（剥除数字与标点后取 bigram），变更名纯数字/ASCII 场景下各条目内容得分
变更：2026-09-28-knowledge-score-denoise
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 评分只计内容字符（剥除数字与标点后取 bigram），变更名纯数字/ASCII 场景下各条目内容得分为零；Then 零分平局
全文：.sillyspec/changes/archive/2026-09-28-knowledge-score-denoise/requirements.md#FR-01
最近确认：decac02868444a405fbbbe613a5599cb0eb00e66

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-score-denoise:flow:FR-01
  tests: test/knowledge-reason-overlap.test.mjs「⑤ ASCII 变更名死路置顶／②主场景／①近义回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-score-denoise
  status: active

## FR-core-engine-094 主场景（枚举/开放世界标题词）与近义场景（穷举/关键词表）排序不回归
变更：2026-09-28-knowledge-score-denoise
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 主场景（枚举/开放世界标题词）与近义场景（穷举/关键词表）排序不回归；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-knowledge-score-denoise/requirements.md#FR-02
最近确认：decac02868444a405fbbbe613a5599cb0eb00e66

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-score-denoise:flow:FR-02
  tests: test/knowledge-reason-overlap.test.mjs「⑤ ASCII 变更名死路置顶／②主场景／①近义回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-score-denoise
  status: active

## FR-core-engine-095 新增用例：ASCII 变更名（unmapped-drill 形态）下 D-001 死路条目置顶
变更：2026-09-28-knowledge-score-denoise
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 新增用例：ASCII 变更名（unmapped-drill 形态）下 D-001 死路条目置顶；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-knowledge-score-denoise/requirements.md#FR-03
最近确认：decac02868444a405fbbbe613a5599cb0eb00e66

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-score-denoise:flow:FR-03
  tests: test/knowledge-reason-overlap.test.mjs「⑤ ASCII 变更名死路置顶／②主场景／①近义回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-score-denoise
  status: active

## FR-core-engine-096 npm test 全量与 test:core 全绿
变更：2026-09-28-knowledge-score-denoise
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When npm test 全量与 test:core 全绿；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-28-knowledge-score-denoise/requirements.md#FR-04
最近确认：decac02868444a405fbbbe613a5599cb0eb00e66

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-28-knowledge-score-denoise:flow:FR-04
  tests: test/knowledge-reason-overlap.test.mjs「⑤ ASCII 变更名死路置顶／②主场景／①近义回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-28-knowledge-score-denoise
  status: active

## FR-core-engine-097 SKILL.md 41 行改为「以 tasks.md 为进度源：做一件→勾一格→继续下一条
变更：2026-09-29-flow-skill-d007-doc
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When SKILL.md 41 行改为「以 tasks.md 为进度源：做一件；Then 勾一格
全文：.sillyspec/changes/archive/2026-09-29-flow-skill-d007-doc/requirements.md#FR-01
最近确认：34c04d9dd9249f261f837cf8072516cae83b3ba2

## FR-core-engine-098 flow status 自愿查看/恢复面（D-007）」口径
变更：2026-09-29-flow-skill-d007-doc
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When flow status 自愿查看/恢复面（D-007）」口径；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-flow-skill-d007-doc/requirements.md#FR-02
最近确认：34c04d9dd9249f261f837cf8072516cae83b3ba2

## FR-core-engine-099 SKILL.md 54 行「节拍器」措辞改自愿查看语义
变更：2026-09-29-flow-skill-d007-doc
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When SKILL.md 54 行「节拍器」措辞改自愿查看语义；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-flow-skill-d007-doc/requirements.md#FR-03
最近确认：34c04d9dd9249f261f837cf8072516cae83b3ba2

## FR-core-engine-100 其余零改动
变更：2026-09-29-flow-skill-d007-doc
状态：active
骨架：thin
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 系统就绪；When 其余零改动；Then 行为符合本条标准描述
全文：.sillyspec/changes/archive/2026-09-29-flow-skill-d007-doc/requirements.md#FR-04
最近确认：34c04d9dd9249f261f837cf8072516cae83b3ba2

## FR-core-engine-101 B4 救赎窗口的 git log 裸计数改为 -n 形态，救赎 note 路径恢复生效且既有 D7 断言转绿
变更：2026-10-04-log-window-arity
状态：active
摘要：分支窗口救赎
场景正文：
- 场景：分支窗口救赎 — Given 主干非 main 命名的仓、变更分支上有 per-task 提交、工作树干净；When reconcileTargetFiles 对账；Then 声明文件经分支 log 窗口命中救赎，notes 含「对账救赎」且未声明文件不误救
全文：.sillyspec/changes/archive/2026-10-04-log-window-arity/requirements.md#FR-01
最近确认：902c07f2bed907e230808d359c78068279008bd4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-04-log-window-arity:flow:测试绑定FR-01
  tests: test/plan-target-files.test.mjs「D7 分支锚定救赎」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-04-log-window-arity
  status: active

## FR-core-engine-102 既有测试回归绿且 lint 零死导出
变更：2026-10-04-log-window-arity
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-04-log-window-arity/requirements.md#FR-02
最近确认：902c07f2bed907e230808d359c78068279008bd4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-04-log-window-arity:flow:测试绑定FR-02
  tests: test/check-syntax.mjs | test/plan-target-files.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-04-log-window-arity
  status: active

## FR-core-engine-103 knowledge stats --json 输出新增 lastEventAt 字段（全量流 max(at) 的 ISO 字符串；无任何遥测记录时为 null）
变更：2026-10-05-knowledge-stats-freshness
状态：active
摘要：多记录乱序取最新；空流为 null
全文：.sillyspec/changes/archive/2026-10-05-knowledge-stats-freshness/requirements.md#FR-01
最近确认：d47d4ee37d52454e11d847f138c36bb8873a0481

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-knowledge-stats-freshness:flow:测试绑定FR-01
  tests: test/knowledge-stats.test.mjs「Test 8: lastEventAt 新鲜度聚合——多记录乱序取最新 / 单记录 / 无遥测 null」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-knowledge-stats-freshness
  status: active

## FR-core-engine-104 人类可读模式在遥测计数行展示数据截至日期（有遥测时）；无遥测时不展示该读数
变更：2026-10-05-knowledge-stats-freshness
状态：active
摘要：有遥测；无遥测
全文：.sillyspec/changes/archive/2026-10-05-knowledge-stats-freshness/requirements.md#FR-02
最近确认：d47d4ee37d52454e11d847f138c36bb8873a0481

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-knowledge-stats-freshness:flow:测试绑定FR-02
  tests: test/knowledge-stats.test.mjs「Test 8: 人类可读数据截至读数——有遥测展示 / 无遥测不展示」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-knowledge-stats-freshness
  status: active

## FR-core-engine-105 单测覆盖三种情形：多记录取最新 at、单记录、无遥测为 null
变更：2026-10-05-knowledge-stats-freshness
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-knowledge-stats-freshness/requirements.md#FR-03
最近确认：d47d4ee37d52454e11d847f138c36bb8873a0481

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-knowledge-stats-freshness:flow:测试绑定FR-03
  tests: test/knowledge-stats.test.mjs「Test 8: lastEventAt 三情形全断言（同用例组收口）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-knowledge-stats-freshness
  status: active

## FR-core-engine-109 collectReviewDeclaredFiles 对 resolver 回退拿到的无戳 run 返回空声明面（不再挂无关 run 的 changedFiles）
变更：2026-10-05-review-declared-unstamped-gate
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-review-declared-unstamped-gate/requirements.md#FR-01
最近确认：a26821acd8caefeee88ae1031526b8564d124a74

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-review-declared-unstamped-gate:flow:测试绑定FR-01
  tests: test/review-declared-unstamped-gate.test.mjs「无戳 run（回退形态）声明面为空」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-review-declared-unstamped-gate
  status: active

## FR-core-engine-110 戳等值命中（run 归属本变更）时声明收集行为不变
变更：2026-10-05-review-declared-unstamped-gate
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-review-declared-unstamped-gate/requirements.md#FR-02
最近确认：a26821acd8caefeee88ae1031526b8564d124a74

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-review-declared-unstamped-gate:flow:测试绑定FR-02
  tests: test/review-declared-unstamped-gate.test.mjs「带戳等值 run 收集行为不变（切片+产物过滤）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-review-declared-unstamped-gate
  status: active

## FR-core-engine-111 resolver 其他消费方（task-done/cross-repo-reconcile）语义零变化（门控只在 collectReviewDeclaredFiles 内）
变更：2026-10-05-review-declared-unstamped-gate
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-review-declared-unstamped-gate/requirements.md#FR-03
最近确认：a26821acd8caefeee88ae1031526b8564d124a74

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-review-declared-unstamped-gate:flow:测试绑定FR-03
  tests: test/review-declared-unstamped-gate.test.mjs「resolver 回退语义不变（无主 run 仍被解析返回）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-review-declared-unstamped-gate
  status: active

## FR-core-engine-112 单测覆盖：无戳 run 空声明/带戳等值收集正常/带戳他变更+无戳并存仍空三形态
变更：2026-10-05-review-declared-unstamped-gate
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-05-review-declared-unstamped-gate/requirements.md#FR-04
最近确认：a26821acd8caefeee88ae1031526b8564d124a74

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-05-review-declared-unstamped-gate:flow:测试绑定FR-04
  tests: test/review-declared-unstamped-gate.test.mjs「带戳他变更+无戳并存仍空（三形态齐备）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-05-review-declared-unstamped-gate
  status: active

## FR-core-engine-113 datetime.js 新增 toWallClock(input)：接受 Date 实例 / epoch 毫秒数 / 可被 Date 解析的时间字符串三类输入，统一输出本地时区 YYYY-MM-DD HH:mm:ss（与 nowWallClock 同形）；无效输入（NaN 时刻/不可解析字符串）抛 TypeError 且信息含输入的字符串形式
变更：2026-10-06-wallclock-entry
状态：active
摘要：主路径；无效输入
全文：.sillyspec/changes/archive/2026-10-06-wallclock-entry/requirements.md#FR-01
最近确认：9946796884354bfe0a55318aeb740575d61f4127

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-wallclock-entry:flow:测试绑定FR-01
  tests: test/datetime-wallclock.test.mjs「toWallClock 三类输入与无效输入」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-wallclock-entry
  status: active

## FR-core-engine-114 scan-facts.js 的 generatedAt 改走 toWallClock，scan facts markdown 头行呈现本地墙钟人读形
变更：2026-10-06-wallclock-entry
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-06-wallclock-entry/requirements.md#FR-02
最近确认：9946796884354bfe0a55318aeb740575d61f4127

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-wallclock-entry:flow:测试绑定FR-02
  tests: test/scan-facts.test.mjs「generatedAt 本地墙钟形回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-wallclock-entry
  status: active

## FR-core-engine-115 测试覆盖：三类输入正确（含时区不偏移断言）、无效输入抛错、scan-facts generatedAt 新形状回归
变更：2026-10-06-wallclock-entry
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-06-wallclock-entry/requirements.md#FR-03
最近确认：9946796884354bfe0a55318aeb740575d61f4127

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-wallclock-entry:flow:测试绑定FR-03
  tests: test/datetime-wallclock.test.mjs「toWallClock 三类输入与无效输入」 | test/scan-facts.test.mjs「generatedAt 本地墙钟形回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-wallclock-entry
  status: active

## FR-core-engine-116 priorityFiles ∪ 变更自身测试文件不再被 CAP 弃置：优先面整跑（组内序保持优先前缀+字母序），帽只界普通 import 依赖（fill 剩余席位）
变更：2026-10-06-fr-regress-cap-drop
状态：active
摘要：优先面超帽；优先面未满帽
场景正文：
- 场景：优先面超帽 — Given js 组 40 个优先文件 + 20 个普通依赖（jsCap=30）；When buildDepsBatches 组卷；Then 实跑 40（全部优先文件），普通依赖 0 席、dropped=20，无任何优先文件被弃
- 场景：优先面未满帽 — Given js 组 5 个优先文件 + 40 个普通依赖（jsCap=30）；When buildDepsBatches 组卷；Then 实跑 30（5 优先 + 25 普通按字母序），dropped=15（全部普通依赖）
全文：.sillyspec/changes/archive/2026-10-06-fr-regress-cap-drop/requirements.md#FR-01
最近确认：dee59107324624cc525f561ac2e42bb1a7a21cd6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-fr-regress-cap-drop:flow:测试绑定FR-01
  tests: test/fr-regress-cap-drop.test.mjs「优先面超帽整跑+未满帽填余」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-fr-regress-cap-drop
  status: active

## FR-core-engine-117 批对象披露计数分列：count=实跑总数、dropped 只计普通依赖弃置、新增优先面计数；控制台「超帽弃」文案只对普通依赖成立，优先面计数在场
变更：2026-10-06-fr-regress-cap-drop
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given FR 关联回归并入 63 个绑定文件（超 30 帽）；When runModuleSubset 组卷执行；Then 日志含优先面计数与「超帽弃 N 普通依赖」，全部 63 个绑定文件进入执行命令
全文：.sillyspec/changes/archive/2026-10-06-fr-regress-cap-drop/requirements.md#FR-02
最近确认：dee59107324624cc525f561ac2e42bb1a7a21cd6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-fr-regress-cap-drop:flow:测试绑定FR-02
  tests: test/fr-regress-cap-drop.test.mjs「批计数分列与控制台披露」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-fr-regress-cap-drop
  status: active

## FR-core-engine-118 既有分组/运行器推断行为不变：.py/tsx/jsx 组、pytest/vitest 推断、e2e 目录过滤、cd 重定基照旧（回归测试钉住）
变更：2026-10-06-fr-regress-cap-drop
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 既有 test/dynamic-test-inference.test.mjs、test/residual-runner-parity.test.mjs、tes；When 应用本变更后重跑；Then 上述测试全部照旧通过
全文：.sillyspec/changes/archive/2026-10-06-fr-regress-cap-drop/requirements.md#FR-03
最近确认：dee59107324624cc525f561ac2e42bb1a7a21cd6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-fr-regress-cap-drop:flow:测试绑定FR-03
  tests: test/dynamic-test-inference.test.mjs「既有 runner 结构推断回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-fr-regress-cap-drop
  status: active

## FR-core-engine-119 直测覆盖三种配额形态：优先面超帽（普通依赖零席位）、优先面未满帽（普通填余）、py/js 混组优先豁免
变更：2026-10-06-fr-regress-cap-drop
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 构造 3+2+40 个测试文件的三组 fixture；When 直测 buildDepsBatches；Then 三种形态的选择结果与计数断言全绿
全文：.sillyspec/changes/archive/2026-10-06-fr-regress-cap-drop/requirements.md#FR-04
最近确认：dee59107324624cc525f561ac2e42bb1a7a21cd6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-fr-regress-cap-drop:flow:测试绑定FR-04
  tests: test/fr-regress-cap-drop.test.mjs「py/js 混组优先豁免」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-fr-regress-cap-drop
  status: active

## FR-core-engine-120 runModuleSubset 的 priorityFiles 传全量 FR 绑定文件（fr.files），与 deps 重叠的绑定文件不再被帽弃（fixture：绑定文件同时在 import 依赖面内、字母序最末，修复后必入执行批）
变更：2026-10-06-fr-priority-overlap
状态：active
摘要：重叠绑定
场景正文：
- 场景：重叠绑定 — When 调 runModuleSubset（changedFiles=[src/lib.js]）；Then 执行批命令包含 test/zz-bound.test.mjs（修复前字母序最末被 30 帽弃置）
全文：.sillyspec/changes/archive/2026-10-06-fr-priority-overlap/requirements.md#FR-01
最近确认：7f921a670bb4e9e4504acb8d5a6863f260db62df

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-fr-priority-overlap:flow:测试绑定FR-01
  tests: test/fr-priority-overlap.test.mjs「① 重叠形态：绑定文件 ∈ deps 且字母序最末 → 必入执行批（修复前被 30 帽弃置）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-fr-priority-overlap
  status: active

## FR-core-engine-121 并集去重与批计数语义不变（depsAll 构造照旧；披露标签如实反映实跑数）
变更：2026-10-06-fr-priority-overlap
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 重叠 fixture；When runModuleSubset 执行；Then 披露标签如实反映实跑与绑定面：帽内时 deps(js N) 的 N=帽值（绑定文件占帽内席位而非加帽）、优先面超帽时 N>帽值；绑定文件禁止被计入弃置数；fr(
全文：.sillyspec/changes/archive/2026-10-06-fr-priority-overlap/requirements.md#FR-02
最近确认：7f921a670bb4e9e4504acb8d5a6863f260db62df

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-fr-priority-overlap:flow:测试绑定FR-02
  tests: test/fr-priority-overlap.test.mjs「① 重叠形态（标签 deps(js30)+fr(1) 如实断言）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-fr-priority-overlap
  status: active

## FR-core-engine-122 直测覆盖重叠形态（绑定文件 ∈ deps）：修复后该文件在执行命令中；无 FR 索引/零绑定时行为与现状一致
变更：2026-10-06-fr-priority-overlap
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given ①② 两组 fixture；When 直测 runModuleSubset；Then 两组断言全绿
全文：.sillyspec/changes/archive/2026-10-06-fr-priority-overlap/requirements.md#FR-03
最近确认：7f921a670bb4e9e4504acb8d5a6863f260db62df

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-fr-priority-overlap:flow:测试绑定FR-03
  tests: test/fr-priority-overlap.test.mjs「① 重叠形态」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-fr-priority-overlap
  status: active

## FR-core-engine-123 src/datetime.js 提供 timeAgo(input) 公共导出：接受 Date/epoch 毫秒/时间字符串（解析面与 toWallClock 同构），无效输入抛 TypeError 且 message 含输入字符串形式
变更：2026-10-06-datetime-timeago
状态：active
摘要：无效输入
全文：.sillyspec/changes/archive/2026-10-06-datetime-timeago/requirements.md#FR-01
最近确认：c886ad61490707995a4a33279c7a4c01ac9cded7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-datetime-timeago:flow:测试绑定FR-01
  tests: test/datetime-timeago.test.mjs「三类输入面（Date / epoch 毫秒 / 时间字符串）与注入时钟」 | test/datetime-timeago.test.mjs「无效输入抛 TypeError 且 message 含输入字符串形式」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-datetime-timeago
  status: active

## FR-core-engine-124 输出形状与 stage-machine 现状逐字一致：刚刚 / N 分钟前 / N 小时前 / N 天前（负差与未来时间按刚刚处理）
变更：2026-10-06-datetime-timeago
状态：active
摘要：档位边界
全文：.sillyspec/changes/archive/2026-10-06-datetime-timeago/requirements.md#FR-02
最近确认：c886ad61490707995a4a33279c7a4c01ac9cded7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-datetime-timeago:flow:测试绑定FR-02
  tests: test/datetime-timeago.test.mjs「timeAgo 档位形状与 stage-machine 现状逐字一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-datetime-timeago
  status: active

## FR-core-engine-125 stage-machine._timeAgo 改为委托 datetime.timeAgo（行为不变），模块内不再手写分钟/小时/天换算
变更：2026-10-06-datetime-timeago
状态：active
摘要：解析失败回退
全文：.sillyspec/changes/archive/2026-10-06-datetime-timeago/requirements.md#FR-03
最近确认：c886ad61490707995a4a33279c7a4c01ac9cded7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-datetime-timeago:flow:测试绑定FR-03
  tests: test/datetime-timeago.test.mjs「stage-machine._timeAgo 委托 datetime.timeAgo 且解析失败回退原串」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-datetime-timeago
  status: active

## FR-core-engine-126 新增回归测试覆盖各档位与无效输入，npm run test:core 全绿
变更：2026-10-06-datetime-timeago
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-06-datetime-timeago/requirements.md#FR-04
最近确认：c886ad61490707995a4a33279c7a4c01ac9cded7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-datetime-timeago:flow:测试绑定FR-04
  tests: test/datetime-timeago.test.mjs「收录 test:core 全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-datetime-timeago
  status: active

## FR-core-engine-127 裸 status 在多活跃（≥2）时列出全部活跃变更名并提示 --change 指定查看，不再出现「未找到进度数据」
变更：2026-10-06-status-multi-active-list
状态：active
摘要：多活跃主路径；活跃行含目录缺失的幽灵
全文：.sillyspec/changes/archive/2026-10-06-status-multi-active-list/requirements.md#FR-01
最近确认：9e0a8c4df213f6b3a1dfb2b66a9f2714e30bafc6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-status-multi-active-list:flow:测试绑定FR-01
  tests: test/status-multi-active-list.test.mjs「②幽灵行标注本地无目录」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-status-multi-active-list
  status: active

## FR-core-engine-128 零活跃或库不存在时维持既有空态引导文案（不回归）
变更：2026-10-06-status-multi-active-list
状态：active
摘要：零活跃；库不在场
全文：.sillyspec/changes/archive/2026-10-06-status-multi-active-list/requirements.md#FR-02
最近确认：9e0a8c4df213f6b3a1dfb2b66a9f2714e30bafc6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-status-multi-active-list:flow:测试绑定FR-02
  tests: test/status-multi-active-list.test.mjs「⑥库丢失后写路径可恢复」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-status-multi-active-list
  status: active

## FR-core-engine-129 只读短路语义不变：不 initChange、不新建 sillyspec.db（库不在场时）、exit 0
变更：2026-10-06-status-multi-active-list
状态：active
摘要：库不在场零副作用
全文：.sillyspec/changes/archive/2026-10-06-status-multi-active-list/requirements.md#FR-03
最近确认：9e0a8c4df213f6b3a1dfb2b66a9f2714e30bafc6

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-06-status-multi-active-list:flow:测试绑定FR-03
  tests: test/status-multi-active-list.test.mjs「⑤多活跃分支只读零落盘（不新增 changes 目录）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-06-status-multi-active-list
  status: active

## FR-core-engine-130 归档 thin 变更（无 scope-audit.json、有 change-patch.json）跑 scope-audit：计划内文件显示「✓ 计划内」+ 冻结时点真实行数，不再恒「计划未动 0/0」；行数自冻结 patch 按段统计（binary/new/deleted 三档对齐既有口径）
变更：2026-10-07-scope-audit-thin-patch-replay
状态：active
摘要：归档 thin 变更查询；patch 采集失败留痕形态
全文：.sillyspec/changes/archive/2026-10-07-scope-audit-thin-patch-replay/requirements.md#FR-01
最近确认：2d63d0471894624eb4c2ce18b93046c90ec57f05

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-scope-audit-thin-patch-replay:flow:测试绑定FR-01
  tests: test/scope-audit-thin-patch-replay.test.mjs「patchStatus=failed：文件集回放 + 行数 null 档不出伪数据」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-scope-audit-thin-patch-replay
  status: active

## FR-core-engine-131 冻结语义：主仓后续演进（新文件/再修改）不进回放表；基点取 meta.baseline；--file 单文件 diff 走冻结 patch 切片（sha256 校验同 A-F01）
变更：2026-10-07-scope-audit-thin-patch-replay
状态：active
摘要：冻结后主仓演进；--file 冻结切片与篡改检测
全文：.sillyspec/changes/archive/2026-10-07-scope-audit-thin-patch-replay/requirements.md#FR-02
最近确认：2d63d0471894624eb4c2ce18b93046c90ec57f05

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-scope-audit-thin-patch-replay:flow:测试绑定FR-02
  tests: test/scope-audit-thin-patch-replay.test.mjs「冻结语义：后续演进不进表 + baseAnchor=meta.baseline + --file 冻结切片与 sha256 篡改拒绝」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-scope-audit-thin-patch-replay
  status: active

## FR-core-engine-132 既有行为不回归：execute 快照在时快照优先；快照与 change-patch 双缺的归档仍走开放区间兜底+漂移警告（既有断言绿）
变更：2026-10-07-scope-audit-thin-patch-replay
状态：active
摘要：快照优先级；双缺兜底不回归
全文：.sillyspec/changes/archive/2026-10-07-scope-audit-thin-patch-replay/requirements.md#FR-03
最近确认：2d63d0471894624eb4c2ce18b93046c90ec57f05

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-scope-audit-thin-patch-replay:flow:测试绑定FR-03
  tests: test/scope-audit-thin-patch-replay.test.mjs「优先级：快照在时快照优先；双缺走开放区间兜底（既有断言口径）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-scope-audit-thin-patch-replay
  status: active

## FR-core-engine-133 multi-agent-platform 旧归档 2026-10-07-taskboard-tasks-md 实测：三个计划内文件（backend/app/modules/task/parser.py 等）显示计划内
变更：2026-10-07-scope-audit-thin-patch-replay
状态：active
摘要：旧归档立即受益
全文：.sillyspec/changes/archive/2026-10-07-scope-audit-thin-patch-replay/requirements.md#FR-04
最近确认：2d63d0471894624eb4c2ce18b93046c90ec57f05

## FR-core-engine-134 全量测试绿（含新增回放夹具测试）
变更：2026-10-07-scope-audit-thin-patch-replay
状态：active
摘要：全量门
全文：.sillyspec/changes/archive/2026-10-07-scope-audit-thin-patch-replay/requirements.md#FR-05
最近确认：2d63d0471894624eb4c2ce18b93046c90ec57f05

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-07-scope-audit-thin-patch-replay:flow:测试绑定FR-05
  tests: test/run-tests.mjs「全量套件（723 既有 + 新增）跑绿，既有断言零改动」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-07-scope-audit-thin-patch-replay
  status: active

## FR-core-engine-135 --fr-only 在场时输出仅含 FR 索引段
变更：2026-10-08-knowledge-stats-fr-only
状态：active
摘要：人类模式过滤；JSON 模式过滤
场景正文：
- 场景：人类模式过滤 — Given 本仓有 FR 索引和知识命中数据；When `sillyspec knowledge stats --fr-only`；Then 输出包含「FR 索引实验」标题但不包含「命中矩阵」或「conventions」相关段落
- 场景：JSON 模式过滤 — Given 同上；When `sillyspec knowledge stats --fr-only --json`；Then `data` 对象有 `frIndex` 键且无 `matrix` 键
全文：.sillyspec/changes/archive/2026-10-08-knowledge-stats-fr-only/requirements.md#FR-01
最近确认：920137ffb776865a0f44eb31da0ce8c9c0abcdb1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-knowledge-stats-fr-only:flow:测试绑定FR-01
  tests: test/knowledge-stats-fr-only.test.mjs「--fr-only 人类模式仅含 FR 索引段」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-knowledge-stats-fr-only
  status: active

## FR-core-engine-136 不带 flag 行为零变化
变更：2026-10-08-knowledge-stats-fr-only
状态：active
摘要：默认路径回归
场景正文：
- 场景：默认路径回归 — Given 未传 --fr-only；When `sillyspec knowledge stats` 或 `sillyspec knowledge stats --json`；Then 输出与改动前完全一致
全文：.sillyspec/changes/archive/2026-10-08-knowledge-stats-fr-only/requirements.md#FR-02
最近确认：920137ffb776865a0f44eb31da0ce8c9c0abcdb1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-knowledge-stats-fr-only:flow:测试绑定FR-02
  tests: test/knowledge-stats-fr-only.test.mjs「不带 flag 行为零变化（字节一致）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-knowledge-stats-fr-only
  status: active

## FR-core-engine-137 --json + --fr-only 组合 envelope 不变
变更：2026-10-08-knowledge-stats-fr-only
状态：active
摘要：envelope 完整性
场景正文：
- 场景：envelope 完整性 — Given --json 模式；When 加 --fr-only；Then 顶层键集不变（schema_version/ok 等），data.frIndex 在场
全文：.sillyspec/changes/archive/2026-10-08-knowledge-stats-fr-only/requirements.md#FR-03
最近确认：920137ffb776865a0f44eb31da0ce8c9c0abcdb1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-knowledge-stats-fr-only:flow:测试绑定FR-03
  tests: test/knowledge-stats-fr-only.test.mjs「--json --fr-only envelope 不变仅过滤 data」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-knowledge-stats-fr-only
  status: active

## FR-core-engine-138 测试覆盖三态
变更：2026-10-08-knowledge-stats-fr-only
状态：active
摘要：三态全绿
场景正文：
- 场景：三态全绿 — Given 测试套件；When 跑 knowledge-stats 相关测试；Then 三种形态断言全过
全文：.sillyspec/changes/archive/2026-10-08-knowledge-stats-fr-only/requirements.md#FR-04
最近确认：920137ffb776865a0f44eb31da0ce8c9c0abcdb1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-knowledge-stats-fr-only:flow:测试绑定FR-04
  tests: test/knowledge-stats-fr-only.test.mjs「三态全覆盖」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-knowledge-stats-fr-only
  status: active

## FR-core-engine-139 图引擎按本体契约解析九面知识为内存派生图
变更：2026-10-08-knowledge-graph
状态：active
摘要：全形态解析；坏行容忍
全文：.sillyspec/changes/archive/2026-10-08-knowledge-graph/requirements.md#FR-01
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-knowledge-graph:flow:测试绑定FR-01
  tests: test/knowledge-graph.test.mjs「②坏行容忍：changelog 三态坏行与侧车缺省 fail-soft」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-knowledge-graph
  status: active

## FR-core-engine-140 knowledge graph 查询面五子命令（文本与 --json 双出口）
变更：2026-10-08-knowledge-graph
状态：active
摘要：impact 强边闭包；边型筛选
全文：.sillyspec/changes/archive/2026-10-08-knowledge-graph/requirements.md#FR-02
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-knowledge-graph:flow:测试绑定FR-02
  tests: test/knowledge-graph.test.mjs「④CLI 分发：knowledge graph 子命令 --json/--edges 热测」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-knowledge-graph
  status: active

## FR-core-engine-141 doctor 六项图完整性检查（全 warning 不阻断）
变更：2026-10-08-knowledge-graph
状态：active
摘要：断链命中；干净面零告警
全文：.sillyspec/changes/archive/2026-10-08-knowledge-graph/requirements.md#FR-03
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-knowledge-graph:flow:测试绑定FR-03
  tests: test/knowledge-graph.test.mjs「⑤doctor 六检查：断链命中与干净面零告警」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-knowledge-graph
  status: active

## FR-core-engine-142 matchKnowledgeHybrid 新增 scope 遍历召回层（防复潮保底）
变更：2026-10-08-knowledge-graph
状态：active
摘要：无 scope 与现状逐字节等价；保底命中；封顶
全文：.sillyspec/changes/archive/2026-10-08-knowledge-graph/requirements.md#FR-04
最近确认：a677be8ad7b448ce17fa8eecea3d6112b0cdfd69

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-knowledge-graph:flow:测试绑定FR-04
  tests: test/knowledge-graph.test.mjs「⑦消费方透传：flow touched 传递与 complete 锚点提取」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-knowledge-graph
  status: active

## FR-core-engine-143 sillyspec knowledge graph summary --json 输出 ok:true + stats 全字段（本仓真实数据：nodes≈4628/edges≈8173 量级，byType/byEdge 分布与 doctor 图完整性检查通过的 nodeCount/edgeCount 一致，四计数与 doctor 六检查同源同值）
变更：2026-10-08-graph-summary-nodes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given buildFixture 九面全形态 specRoot / When graphSummary(g) / Then nodes/edges 等于 g.stats
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-nodes/requirements.md#FR-01
最近确认：a2f725df2eb9b67e6dd7a6e095f0cba9e2bc9e4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-nodes:flow:测试绑定FR-01
  tests: test/knowledge-graph.test.mjs「⑧summary 聚合：规模/分布/doctor 同源计数/clusters 域映射/代表与截断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-nodes
  status: active

## FR-core-engine-144 clusters 每簇带 key/label/count/representatives（≤5 个 GraphNodeRef），FR 最大簇的 representatives 是度数最高节点（可用图查询验证其真实邻边多）
变更：2026-10-08-graph-summary-nodes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given fixture 含 fr:core-engine 簇（belongs-module 域）与 decision:core-engine 簇（域文件名） / Whe
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-nodes/requirements.md#FR-02
最近确认：a2f725df2eb9b67e6dd7a6e095f0cba9e2bc9e4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-nodes:flow:测试绑定FR-02
  tests: test/knowledge-graph.test.mjs「⑧summary 聚合：规模/分布/doctor 同源计数/clusters 域映射/代表与截断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-nodes
  status: active

## FR-core-engine-145 sillyspec knowledge graph nodes --search knowledge --json 返回 id/label 含 knowledge 的节点列表（count≤20），--limit 可调（钳 1-50）
变更：2026-10-08-graph-summary-nodes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given fixture / When graphNodesSearch(g, 'FR-CORE-ENGINE-001', 10) 与 label 中文包含「第一个需求」
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-nodes/requirements.md#FR-03
最近确认：a2f725df2eb9b67e6dd7a6e095f0cba9e2bc9e4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-nodes:flow:测试绑定FR-03
  tests: test/knowledge-graph.test.mjs「⑨nodes 搜索 + CLI 分发 summary/nodes：包含匹配/大小写/limit 钳/usage 错」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-nodes
  status: active

## FR-core-engine-146 nodes --search 空串/缺省返回 usage 错误不崩
变更：2026-10-08-graph-summary-nodes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given fixture / When cmdKnowledgeGraph(root, ['nodes']) / Then ok:false 且 error.code==
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-nodes/requirements.md#FR-04
最近确认：a2f725df2eb9b67e6dd7a6e095f0cba9e2bc9e4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-nodes:flow:测试绑定FR-04
  tests: test/knowledge-graph.test.mjs「⑨nodes 搜索 + CLI 分发 summary/nodes：包含匹配/大小写/limit 钳/usage 错」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-nodes
  status: active

## FR-core-engine-147 现有五子命令回归全绿；新增两子命令进 usage 行
变更：2026-10-08-graph-summary-nodes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 既有 ④CLI 分发用例 / When 回归 / Then 全绿且 usage 文案含七子命令。
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-nodes/requirements.md#FR-05
最近确认：a2f725df2eb9b67e6dd7a6e095f0cba9e2bc9e4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-nodes:flow:测试绑定FR-05
  tests: test/knowledge-graph.test.mjs「④CLI 分发：knowledge graph 子命令 --json/--edges 热测」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-nodes
  status: active

## FR-core-engine-148 lint/test 与仓内惯例一致
变更：2026-10-08-graph-summary-nodes
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 仓内 lint/test 命令 / When 跑 / Then 零失败。
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-nodes/requirements.md#FR-06
最近确认：a2f725df2eb9b67e6dd7a6e095f0cba9e2bc9e4a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-nodes:flow:测试绑定FR-06
  tests: test/check-syntax.mjs | test/knowledge-graph.test.mjs「⑧summary 聚合 + ⑨nodes 搜索」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-nodes
  status: active

## FR-core-engine-149 判定逻辑抽共享 helper（graphModuleDocGaps/graphChangelogDanglings 落 knowledge-graph.js 单一源），doctor 六检查消费 helper（删内联副本），summary 四计数消费 helper——「一处定义两处消费」注释成真
变更：2026-10-08-graph-summary-consistency
状态：active
摘要：单一源对账
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-consistency/requirements.md#FR-01
最近确认：78cb671e6f0c7a5f0027bcabf27d41ab46b1205b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-consistency:flow:测试绑定FR-01
  tests: test/knowledge-graph.test.mjs「⑩doctor↔summary 同源交叉断言：脏 fixture 上四计数逐值相等（单一源契约钉，2026-10-08-graph-summary-consistency）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-consistency
  status: active

## FR-core-engine-150 summary 增 dangling_refs_breakdown { strong_anchors, medium_doc_refs } 附加字段（不动 dangling_refs 既有语义——平台消费面兼容）
变更：2026-10-08-graph-summary-consistency
状态：active
摘要：分桶守恒
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-consistency/requirements.md#FR-02
最近确认：78cb671e6f0c7a5f0027bcabf27d41ab46b1205b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-consistency:flow:测试绑定FR-02
  tests: test/knowledge-graph.test.mjs「⑧summary 聚合：规模/分布/doctor 同源计数/clusters 域映射/代表与截断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-consistency
  status: active

## FR-core-engine-151 测试补齐：module_doc_gaps 正值断言（mini-fixture 无卡模块）、changelog_danglings 双 existsFn 态断言、doctor↔summary 四计数交叉断言（脏 fixture 上解析 doctor finding 计数与 summary 字段逐值相等）
变更：2026-10-08-graph-summary-consistency
状态：active
摘要：脏面对账
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-consistency/requirements.md#FR-03
最近确认：78cb671e6f0c7a5f0027bcabf27d41ab46b1205b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-consistency:flow:测试绑定FR-03
  tests: test/knowledge-graph.test.mjs「⑧summary 聚合」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-consistency
  status: active

## FR-core-engine-152 既有图测试 9 组 + doctor 回归全绿，lint 零告警
变更：2026-10-08-graph-summary-consistency
状态：active
摘要：回归面
全文：.sillyspec/changes/archive/2026-10-08-graph-summary-consistency/requirements.md#FR-04
最近确认：78cb671e6f0c7a5f0027bcabf27d41ab46b1205b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-08-graph-summary-consistency:flow:测试绑定FR-04
  tests: test/knowledge-graph.test.mjs「十组全绿面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-08-graph-summary-consistency
  status: active

## FR-core-engine-153 sillyspec knowledge graph dump --layout --json 输出 ok:true + nodes 数=summary nodes 数 + 坐标全整数
变更：2026-10-09-graph-dump-layout
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-09-graph-dump-layout/requirements.md#FR-01
最近确认：19b2d5dd92c2d8149860d606cf80eeafe9f17685

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-graph-dump-layout:flow:测试绑定FR-01
  tests: test/knowledge-graph.test.mjs「⑩dump --layout：形状/确定性/layout 必带/粗分组视觉」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-graph-dump-layout
  status: active

## FR-core-engine-154 连续两次调用 JSON 逐字节一致（确定性）
变更：2026-10-09-graph-dump-layout
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-09-graph-dump-layout/requirements.md#FR-02
最近确认：19b2d5dd92c2d8149860d606cf80eeafe9f17685

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-graph-dump-layout:flow:测试绑定FR-02
  tests: test/knowledge-graph.test.mjs「⑩dump --layout：形状/确定性/layout 必带/粗分组视觉」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-graph-dump-layout
  status: active

## FR-core-engine-155 dump 不带 --layout 回 layout_required usage 错不崩
变更：2026-10-09-graph-dump-layout
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-09-graph-dump-layout/requirements.md#FR-03
最近确认：19b2d5dd92c2d8149860d606cf80eeafe9f17685

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-graph-dump-layout:flow:测试绑定FR-03
  tests: test/knowledge-graph.test.mjs「⑩dump --layout：形状/确定性/layout 必带/粗分组视觉」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-graph-dump-layout
  status: active

## FR-core-engine-156 USAGE 行与 stages available 收编 dump
变更：2026-10-09-graph-dump-layout
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-09-graph-dump-layout/requirements.md#FR-04
最近确认：19b2d5dd92c2d8149860d606cf80eeafe9f17685

## FR-core-engine-157 同簇节点抽样距离小于跨簇抽样（粗分组视觉成立）
变更：2026-10-09-graph-dump-layout
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-09-graph-dump-layout/requirements.md#FR-05
最近确认：19b2d5dd92c2d8149860d606cf80eeafe9f17685

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-graph-dump-layout:flow:测试绑定FR-05
  tests: test/knowledge-graph.test.mjs「⑩dump --layout：形状/确定性/layout 必带/粗分组视觉」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-graph-dump-layout
  status: active

## FR-core-engine-158 既有 11 用例零回归；lint 零问题
变更：2026-10-09-graph-dump-layout
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-09-graph-dump-layout/requirements.md#FR-06
最近确认：19b2d5dd92c2d8149860d606cf80eeafe9f17685

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-graph-dump-layout:flow:测试绑定FR-06
  tests: test/check-syntax.mjs | test/knowledge-graph.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-graph-dump-layout
  status: active

## FR-core-engine-159 knowledge-graph.js 新导出 impactFromDecisionsMd(graph, decisionsMd)：键=锚点：路径 ∪ 模块域：模块 id（剥 NEW: 前缀，未入图跳过）→ 逐键 graphImpact → rejectedReachable 去重合并，条目带 viaImpact 标记（parseDecisionEntries 原生形态，消费方零重解析）
变更：2026-10-09-brainstorm-impact-antirevival
状态：active
摘要：双键命中；模块键经交付面可达
全文：.sillyspec/changes/archive/2026-10-09-brainstorm-impact-antirevival/requirements.md#FR-01
最近确认：9baab96fea518c5de08e6106909100fb7c5d65ce

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-brainstorm-impact-antirevival:flow:测试绑定FR-01
  tests: test/knowledge-graph.test.mjs「⑫impactFromDecisionsMd：锚点+模块域双结构键 → graphImpact 可达集（2026-10-09-brainstorm-impact-antirevival）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-brainstorm-impact-antirevival
  status: active

## FR-core-engine-160 complete.js 方案步 gate：词面命中（含既有零分不弹过滤）之后并入 impact 可达集——viaImpact 条目绕过 score>0 门槛（结构可达即防复潮先验，与死路同待遇），与词面命中按 file+id+change 去重，过既有已回应不重弹过滤，渲染带 impact 可达注记；图构建 fail-soft
变更：2026-10-09-brainstorm-impact-antirevival
状态：active
摘要：保底进场；fail-soft
全文：.sillyspec/changes/archive/2026-10-09-brainstorm-impact-antirevival/requirements.md#FR-02
最近确认：9baab96fea518c5de08e6106909100fb7c5d65ce

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-brainstorm-impact-antirevival:flow:测试绑定FR-02
  tests: test/knowledge-gate-denoise.test.mjs「（词面过滤与已回应不重弹既有回归面——impact 并入复用同一管线，3 用例全绿）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-brainstorm-impact-antirevival
  status: active

## FR-core-engine-161 测试：⑪ impactFromDecisionsMd 单元面（fixture 锚点+模块域双键命中 rejected 条目 / NEW: 前缀剥除 / 未知模块跳过 / 空文本零返回）+ gate 合并去重路径
变更：2026-10-09-brainstorm-impact-antirevival
状态：active
摘要：回归钉
全文：.sillyspec/changes/archive/2026-10-09-brainstorm-impact-antirevival/requirements.md#FR-03
最近确认：9baab96fea518c5de08e6106909100fb7c5d65ce

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-brainstorm-impact-antirevival:flow:测试绑定FR-03
  tests: test/knowledge-graph.test.mjs「⑫impactFromDecisionsMd」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-brainstorm-impact-antirevival
  status: active

## FR-core-engine-162 全量测试与 lint 零回归；D-004 纪律保持（键全部来自 decisions.md 机器校验字段，不解析自由文本）
变更：2026-10-09-brainstorm-impact-antirevival
状态：active
摘要：纪律面
全文：.sillyspec/changes/archive/2026-10-09-brainstorm-impact-antirevival/requirements.md#FR-04
最近确认：9baab96fea518c5de08e6106909100fb7c5d65ce

## FR-core-engine-163 detectArchiveIntegrity 增 thin 协议归档判别（flow-state.yaml 在场 → plan.md 在场性要求豁免，注记归档形态）；任务未勾检查不豁免（thin 也要全勾）；厚道（无 flow-state.yaml）plan.md 要求不变
变更：2026-10-09-archive-integrity-thin-aware
状态：active
摘要：thin 豁免
全文：.sillyspec/changes/archive/2026-10-09-archive-integrity-thin-aware/requirements.md#FR-01
最近确认：2edde8bd4addf24e870503ff287d587447203d68

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-archive-integrity-thin-aware:flow:测试绑定FR-01
  tests: test/doctor-archive-integrity.test.mjs「14a thin 归档无 plan.md → pass（flow-state.yaml 在场豁免）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-archive-integrity-thin-aware
  status: active

## FR-core-engine-164 测试新增：thin 归档无 plan.md → pass；thin 归档任务未勾 → 仍报（豁免不洗白）
变更：2026-10-09-archive-integrity-thin-aware
状态：active
摘要：豁免不洗白
全文：.sillyspec/changes/archive/2026-10-09-archive-integrity-thin-aware/requirements.md#FR-02
最近确认：2edde8bd4addf24e870503ff287d587447203d68

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-archive-integrity-thin-aware:flow:测试绑定FR-02
  tests: test/doctor-archive-integrity.test.mjs「14b thin 任务未勾 → 仍报（豁免不洗白完成面）」 | test/doctor-archive-integrity.test.mjs「15a-c thin 勾选契约 epoch 三断言」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-archive-integrity-thin-aware
  status: active

## FR-core-engine-165 豁免账本补录剩余历史形态条目（双无远古/quick 形态/纯提案 spike/未勾三份）——本变更即裁决流程（账本纪律：入账须走变更流程）
变更：2026-10-09-archive-integrity-thin-aware
状态：active
摘要：清账终态
全文：.sillyspec/changes/archive/2026-10-09-archive-integrity-thin-aware/requirements.md#FR-03
最近确认：2edde8bd4addf24e870503ff287d587447203d68

## FR-core-engine-166 真图终验：doctor archive_integrity offenders 归零（或仅剩未来新账）；全量测试与 lint 零回归
变更：2026-10-09-archive-integrity-thin-aware
状态：active
摘要：回归面
全文：.sillyspec/changes/archive/2026-10-09-archive-integrity-thin-aware/requirements.md#FR-04
最近确认：2edde8bd4addf24e870503ff287d587447203d68

## FR-core-engine-167 parseChangelogEntries 尾括号后缀剥除（（P2）类；仅当剥离后匹配日期/ql 形态才接受，防剥坏正常名）——changelog_danglings 归零
变更：2026-10-09-graph-docrefs-noise
状态：active
摘要：后缀名
全文：.sillyspec/changes/archive/2026-10-09-graph-docrefs-noise/requirements.md#FR-01
最近确认：524546f45bc4149b101c35a0feda8fcd185bdf04

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-graph-docrefs-noise:flow:测试绑定FR-01
  tests: test/knowledge-graph.test.mjs「②坏行容忍：changelog 三态坏行与侧车缺省 fail-soft」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-graph-docrefs-noise
  status: active

## FR-core-engine-168 graphDangling 文档引用面（doc-refs/scan-refs）口径修正：裸文件名（无 /）不判悬空；跨仓前缀（顶级目录本仓不存在）单独计跨仓引用不计本仓悬空；doctor 文案注记两类构成
变更：2026-10-09-graph-docrefs-noise
状态：active
摘要：真图降噪
全文：.sillyspec/changes/archive/2026-10-09-graph-docrefs-noise/requirements.md#FR-02
最近确认：524546f45bc4149b101c35a0feda8fcd185bdf04

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-graph-docrefs-noise:flow:测试绑定FR-02
  tests: test/knowledge-graph.test.mjs「⑧summary 聚合」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-graph-docrefs-noise
  status: active

## FR-core-engine-169 extractFilePaths/anchorFilePaths 剥后缀产物为空或纯数字时丢弃
变更：2026-10-09-graph-docrefs-noise
状态：active
摘要：噪声守卫
全文：.sillyspec/changes/archive/2026-10-09-graph-docrefs-noise/requirements.md#FR-03
最近确认：524546f45bc4149b101c35a0feda8fcd185bdf04

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-09-graph-docrefs-noise:flow:测试绑定FR-03
  tests: test/knowledge-graph.test.mjs「①解析全形态」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-09-graph-docrefs-noise
  status: active

## FR-core-engine-170 降噪后真图复跑：doc/scan 悬空降到真实数（本仓存在性可判的带路径引用）；平台侧 64 缺卡清单钉进 doctor 输出（已有 graph-module-doc-gap）并对其中本仓可产内容的部分（backend 14 张——scan STRUCTURE 目录职责表在场）补定位级卡片，跨仓不可产的（frontend/daemon 等源码不在本仓）留 doctor advisory 不伪造
变更：2026-10-09-graph-docrefs-noise
状态：active
摘要：双归零
全文：.sillyspec/changes/archive/2026-10-09-graph-docrefs-noise/requirements.md#FR-04
最近确认：524546f45bc4149b101c35a0feda8fcd185bdf04

## FR-core-engine-171 全量测试与 lint 零回归
变更：2026-10-09-graph-docrefs-noise
状态：active
摘要：回归面
全文：.sillyspec/changes/archive/2026-10-09-graph-docrefs-noise/requirements.md#FR-05
最近确认：524546f45bc4149b101c35a0feda8fcd185bdf04

## FR-core-engine-172 isTestFilePath 锚定口径统一：isProbe7TestPath 不再把 spec-sync.ts / respec.ts 等无测试后缀锚定的源码判为测试路径；.test./.spec. 后缀与 tests?/ 目录、test_*.py/*_test.py 照常命中（run-sillyspec-init.test.ts 仍 true）
变更：2026-10-10-dyn-subset-nontest-runner-face
状态：active
摘要：源码文件名含 spec 字样不误判；合法测试形态照常命中
全文：.sillyspec/changes/archive/2026-10-10-dyn-subset-nontest-runner-face/requirements.md#FR-01
最近确认：58257512ae9f8a51f1ef0636897351b3ea7f8356

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-dyn-subset-nontest-runner-face:flow:测试绑定FR-01
  tests: test/probe7-testpath-anchor.test.mjs「合法测试形态照常命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-dyn-subset-nontest-runner-face
  status: active

## FR-core-engine-173 buildDepsBatches 执行侧兜底：非测试形态的 js/py 文件不进 node --test / pytest 执行批，改 skip 批 loud 披露（复用 run-tests.mjs skip 先例，不静默丢弃）
变更：2026-10-10-dyn-subset-nontest-runner-face
状态：active
摘要：FR 绑定面混入源码不进执行批；正常测试文件组卷不受影响
全文：.sillyspec/changes/archive/2026-10-10-dyn-subset-nontest-runner-face/requirements.md#FR-02
最近确认：58257512ae9f8a51f1ef0636897351b3ea7f8356

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-dyn-subset-nontest-runner-face:flow:测试绑定FR-02
  tests: test/dynamic-test-inference.test.mjs「buildDepsBatches：非测试形态文件拆 skip 批不进 node --test / pytest 执行批」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-dyn-subset-nontest-runner-face
  status: active

## FR-core-engine-174 新增钉行为测试 + 既有测试面全绿（收口实测门本变更自证）
变更：2026-10-10-dyn-subset-nontest-runner-face
状态：active
摘要：收口实测门自证
全文：.sillyspec/changes/archive/2026-10-10-dyn-subset-nontest-runner-face/requirements.md#FR-03
最近确认：58257512ae9f8a51f1ef0636897351b3ea7f8356

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-dyn-subset-nontest-runner-face:flow:测试绑定FR-03
  tests: test/probe7-testpath-anchor.test.mjs「isProbe7TestPath 边界表全量」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-dyn-subset-nontest-runner-face
  status: active

## FR-core-engine-175 新默认落位=仓内 .sillyspec/.runtime/worktrees，创建前幂等保障 .git/info/exclude 含 .sillyspec/（仓内落位时），创建后跨仓 git status 干净
变更：2026-10-10-cross-wt-repo-local-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-cross-wt-repo-local-placement/requirements.md#FR-01
最近确认：cb90e30eeb36c5ac9d5b9486ddd9c1a13191df15

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-wt-repo-local-placement:flow:测试绑定FR-01
  tests: test/cross-worktree-placement.test.mjs「缺省落位=仓内 .sillyspec/.runtime/worktrees（repo-local，FR-01/02）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-wt-repo-local-placement
  status: active

## FR-core-engine-176 显式 placement（repos.worktree / worktree.crossPlacement）优先级仍高于新默认；显式配置指向仓根内维持拒绝（手配仓内=误配）；新默认仓内合法（exclude 由系统保障）
变更：2026-10-10-cross-wt-repo-local-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-cross-wt-repo-local-placement/requirements.md#FR-02
最近确认：cb90e30eeb36c5ac9d5b9486ddd9c1a13191df15

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-wt-repo-local-placement:flow:测试绑定FR-02
  tests: test/cross-worktree-placement.test.mjs「repos 条目内联 worktree 落位 + 优先级高于 crossPlacement」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-wt-repo-local-placement
  status: active

## FR-core-engine-177 寻址链 resolveCrossWorktreePath：注册表 > 新公式（仓内，传 repoRoot 时）> 旧公式（主仓 specBase，legacy 兜底）；listCrossWorktreeMetas 扫描注册表∪仓内新默认目录∪旧默认目录，已有老位置 worktree 全链仍可达可清理
变更：2026-10-10-cross-wt-repo-local-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-cross-wt-repo-local-placement/requirements.md#FR-03
最近确认：cb90e30eeb36c5ac9d5b9486ddd9c1a13191df15

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-wt-repo-local-placement:flow:测试绑定FR-03
  tests: test/cross-repo-reconcile-baseline-anchor.test.mjs「B' 档」 | test/cross-worktree-placement.test.mjs「旧默认位置（主仓 specBase）存量 worktree 仍可寻址可清理（legacy 兜底）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-wt-repo-local-placement
  status: active

## FR-core-engine-178 WSL 分裂警告保留（显式配置配错盘仍警告；自动同盘天然不触发）
变更：2026-10-10-cross-wt-repo-local-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-cross-wt-repo-local-placement/requirements.md#FR-04
最近确认：cb90e30eeb36c5ac9d5b9486ddd9c1a13191df15

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-10-cross-wt-repo-local-placement:flow:测试绑定FR-04
  tests: test/cross-worktree-placement.test.mjs「isWslSplit：linux /mnt 命中、非 /mnt 不命中、win32 恒 false」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-10-cross-wt-repo-local-placement
  status: active

## FR-core-engine-179 测试：placement 测试默认断言更新（含 exclude/status 断言、旧位置兼容读取）+ 既有 isolation 系列全绿
变更：2026-10-10-cross-wt-repo-local-placement
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-10-cross-wt-repo-local-placement/requirements.md#FR-05
最近确认：cb90e30eeb36c5ac9d5b9486ddd9c1a13191df15

## FR-core-engine-180 run <stage> 对「活跃目录与 changes/archive/<同名>/ 并存且库内无活跃行」的变更名拒绝注册 exit 2 并给双出口指引；doctor detectArchiveIntegrity 对同形态 pass=false severity=FAILED 给处置指引（test/archived-resurrect-guard.test.mjs 全绿）
变更：2026-10-11-resurrect-guard-verify-hardening
状态：active
摘要：幽灵复活拒绝注册；归档后重开放行；doctor 报 FAILED
场景正文：
- 场景：幽灵复活拒绝注册 — 
- 场景：归档后重开放行 — Given 同名并存但库内有该变更活跃行（恢复场景），When 跑 run verify --change <名>，Then 正常注册放行不拦截。
- 场景：doctor 报 FAILED — Given 同名幽灵并存，When 跑 doctor 归档完整性重扫，Then archive_integrity 检查 pass=false、severity=FAILE
全文：.sillyspec/changes/archive/2026-10-11-resurrect-guard-verify-hardening/requirements.md#FR-01
最近确认：9495da3e50a08a426fc6de415853ca534f1f984a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-11-resurrect-guard-verify-hardening:flow:测试绑定FR-01
  tests: test/archived-resurrect-guard.test.mjs「① 幽灵复活：活跃目录 + archive 同名 + 库无活跃行 → run verify 拒绝注册」 | test/archived-resurrect-guard.test.mjs「② 库内有活跃行的同名并存（归档后重开恢复场景）→ 放行」 | test/archived-resurrect-guard.test.mjs「③ doctor：同名并存 → archive_integrity FAILED + resurrected 清单 + 勿 align」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-11-resurrect-guard-verify-hardening
  status: active

## FR-core-engine-181 verify 对账 diff 面锚点：merge-base(<主分支>,HEAD) 仅为立项点严格后代时采用（窗口只收窄），mb==HEAD、mb==立项点、非后代三形态一律退旧区间（test/verify-reconcile-merge-base.test.mjs 全绿）
变更：2026-10-11-resurrect-guard-verify-hardening
状态：active
摘要：合 main 后只圈本分支提交；未合 main 零变化；主分支不可得退旧区间
场景正文：
- 场景：合 main 后只圈本分支提交 — Given 执行期已把 main 合入本分支（mb 严格晚于立项点），When 解析对账 diff 面，Then 锚采用 mb、diff 面不含主仓并行演进文件。
- 场景：未合 main 零变化 — Given 未合 main（mb==立项点），When 解析对账 diff 面，Then 锚保持立项点、diff 面与旧口径一致。
- 场景：主分支不可得退旧区间 — Given main/master ref 均不可得，When 解析对账 diff 面，Then 退旧区间 <diffBase>..HEAD 不抛错。
全文：.sillyspec/changes/archive/2026-10-11-resurrect-guard-verify-hardening/requirements.md#FR-02
最近确认：9495da3e50a08a426fc6de415853ca534f1f984a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-11-resurrect-guard-verify-hardening:flow:测试绑定FR-02
  tests: test/verify-reconcile-merge-base.test.mjs「① merge main 后：diff 面只含本分支自身提交（并行演进不圈入）」 | test/verify-reconcile-merge-base.test.mjs「② 未合 main：merge-base == 立项点，行为零变化」 | test/verify-reconcile-merge-base.test.mjs「③ main ref 不可得 → 退旧区间（守卫：只窄不宽）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-11-resurrect-guard-verify-hardening
  status: active

## FR-core-engine-182 resolveTestTimeoutMs 与 TEST_TIMEOUT_MS 同口径解析 SILLYSPEC_TEST_TIMEOUT_MS：<10000 按秒×1000，≥10000 按毫秒并告警促改秒
变更：2026-10-11-resurrect-guard-verify-hardening
状态：active
摘要：秒值口径；毫秒兼容告警
场景正文：
- 场景：秒值口径 — 
- 场景：毫秒兼容告警 — 
全文：.sillyspec/changes/archive/2026-10-11-resurrect-guard-verify-hardening/requirements.md#FR-03
最近确认：9495da3e50a08a426fc6de415853ca534f1f984a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-11-resurrect-guard-verify-hardening:flow:测试绑定FR-03
  tests: test/verify-reconcile-merge-base.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-11-resurrect-guard-verify-hardening
  status: active

## FR-core-engine-183 .claude/skills/sillyspec-quick/SKILL.md 存在且描述 run quick 三步生命周期与 --linked-changes 语义；auto/brainstorm SKILL.md 分叉文案指向 quick --linked-changes
变更：2026-10-11-resurrect-guard-verify-hardening
状态：active
摘要：技能面落盘
场景正文：
- 场景：技能面落盘 — Given 仓内 .claude/skills/，When 检查 sillyspec-quick/SKILL.md，Then 含「run quick」「--linked-c
全文：.sillyspec/changes/archive/2026-10-11-resurrect-guard-verify-hardening/requirements.md#FR-04
最近确认：9495da3e50a08a426fc6de415853ca534f1f984a

## FR-core-engine-184 node --test test/doc-ref-check.test.mjs 绿（platform-interface-map.md 零失效）；sillyspec docs check 全量 846 处引用零失效；docs gate 基线=0
变更：2026-10-11-resurrect-guard-verify-hardening
状态：active
摘要：重锚后全绿
场景正文：
- 场景：重锚后全绿 — Given docs check --fix 重锚 16 文件 + 手工修正 2 处（core-engine.md 调用点锚 4310、unmapped.md 裸名补全路径
全文：.sillyspec/changes/archive/2026-10-11-resurrect-guard-verify-hardening/requirements.md#FR-05
最近确认：9495da3e50a08a426fc6de415853ca534f1f984a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-11-resurrect-guard-verify-hardening:flow:测试绑定FR-05
  tests: test/doc-ref-check.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-11-resurrect-guard-verify-hardening
  status: active

## FR-core-engine-185 全量 npm test 零失败（749 文件）
变更：2026-10-11-resurrect-guard-verify-hardening
状态：active
摘要：全量回归
场景正文：
- 场景：全量回归 — When 跑 npm test，Then 通过 749 文件、失败 0。
全文：.sillyspec/changes/archive/2026-10-11-resurrect-guard-verify-hardening/requirements.md#FR-06
最近确认：9495da3e50a08a426fc6de415853ca534f1f984a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-11-resurrect-guard-verify-hardening:flow:测试绑定FR-06
  tests: test/run-tests.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-11-resurrect-guard-verify-hardening
  status: active

## FR-core-engine-186 cleanupCrossWorktrees 清理后以 git worktree list --porcelain 断言注册已消失（对齐 gate-snapshot 双清契约）；prune 失败/断言不过 → result=partial + 落位注册表键保留可重试，不再静默
变更：2026-10-12-cross-wt-ghost-cleanup
状态：active
摘要：目录已删 + 注册悬空（事故形态）；正常清理路径复核
场景正文：
- 场景：目录已删 + 注册悬空（事故形态） — Given 跨仓 worktree 目录已被外部删除、跨仓仓 `.git/worktrees/` 注册残留（未 locked）；When 调用 `cleanupCrossWorktrees`（该变更 meta 可寻址到该 repo）；Then 对跨仓仓执行 `git worktree prune` 后复核注册消失 → result=skipped/cleaned、注册表键回收；prune 失败或复核仍
- 场景：正常清理路径复核 — Given 跨仓 worktree 目录与 meta 健在且无未 apply 交付；When 调用 `cleanupCrossWorktrees`；Then remove 成功后仍执行 list 复核；注册已消失才判 cleaned 并回收注册表键
全文：.sillyspec/changes/archive/2026-10-12-cross-wt-ghost-cleanup/requirements.md#FR-01
最近确认：abb6f86c77aa42200d03f32edb82c31380d869f1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-cross-wt-ghost-cleanup:flow:测试绑定FR-01
  tests: test/cross-worktree-ghost-registration.test.mjs「cleanupCrossWorktrees：目录缺失+meta 可寻址——prune 后复核消失→skipped；locked 复核仍在→partial（评审 P2 直测）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-cross-wt-ghost-cleanup
  status: active

## FR-core-engine-187 locked 幽灵（prune 对 locked 条目静默跳过形态）在 partial 细节中提示 git worktree unlock
变更：2026-10-12-cross-wt-ghost-cleanup
状态：active
摘要：locked 幽灵
场景正文：
- 场景：locked 幽灵 — Given 跨仓 worktree 已 `git worktree lock` 且目录被外部删除；When 调用 `cleanupCrossWorktrees`；Then result=partial，details 含 unlock 命令提示；跨仓仓注册仍残留（prune 跳过 locked），注册表键保留
全文：.sillyspec/changes/archive/2026-10-12-cross-wt-ghost-cleanup/requirements.md#FR-02
最近确认：abb6f86c77aa42200d03f32edb82c31380d869f1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-cross-wt-ghost-cleanup:flow:测试绑定FR-02
  tests: test/cross-worktree-ghost-registration.test.mjs「cleanupCrossWorktrees：locked 幽灵 partial 细节含 git worktree unlock 提示」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-cross-wt-ghost-cleanup
  status: active

## FR-core-engine-188 archiveWorktreeCleanup 主仓清理完成后调用 cleanupCrossWorktrees 兜底跨仓（幂等；跨仓有未 apply 交付时保留并警告，语义与主仓一致；不阻断归档）
变更：2026-10-12-cross-wt-ghost-cleanup
状态：active
摘要：归档兜底清理
场景正文：
- 场景：归档兜底清理 — Given 变更归档时跨仓 worktree 仍残留（apply 侧清理未走到或 partial）；When 归档流程调用 `archiveWorktreeCleanup`；Then 跨仓 worktree 被清理（无未 apply 交付时）或保留+警告（有交付时）；归档流程继续不被阻断
全文：.sillyspec/changes/archive/2026-10-12-cross-wt-ghost-cleanup/requirements.md#FR-03
最近确认：abb6f86c77aa42200d03f32edb82c31380d869f1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-cross-wt-ghost-cleanup:flow:测试绑定FR-03
  tests: test/cross-worktree-ghost-registration.test.mjs「archiveWorktreeCleanup：归档兜底清理跨仓 worktree（无交付→清理；有交付→保留+不阻断）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-cross-wt-ghost-cleanup
  status: active

## FR-core-engine-189 doctor 新增跨仓注册扫描（local.yaml repos 各仓 git worktree list --porcelain 对照实体目录，失效注册列 finding）+ 新增清理动作 flag（dry-run 默认 + --confirm 执行 prune，对齐 --cleanup-ghosts 范式；locked 条目只提示不自动 unlock）
变更：2026-10-12-cross-wt-ghost-cleanup
状态：active
摘要：扫描发现幽灵
场景正文：
- 场景：扫描发现幽灵 — Given 跨仓仓存在指向不存在路径的 worktree 注册（目录已删、注册残留）；When 运行 doctor 诊断（或 --prune-cross-worktrees 不带 --confirm）；Then finding 列出该幽灵注册（locked 与否分别标注）；--confirm 后非 locked 幽灵被 prune 清除、复扫为零，locked 幽灵保留
全文：.sillyspec/changes/archive/2026-10-12-cross-wt-ghost-cleanup/requirements.md#FR-04
最近确认：abb6f86c77aa42200d03f32edb82c31380d869f1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-cross-wt-ghost-cleanup:flow:测试绑定FR-04
  tests: test/cross-worktree-ghost-registration.test.mjs「doctor 跨仓注册扫描 + --prune-cross-worktrees dry-run/confirm（locked 跳过列指引）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-cross-wt-ghost-cleanup
  status: active

## FR-core-engine-190 新增测试覆盖：locked 幽灵夹具（lock+清目录）、归档兜底调用、doctor 扫描/清理 dry-run 与 confirm；全量相关测试绿
变更：2026-10-12-cross-wt-ghost-cleanup
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 测试夹具构造出各缺口对应形态；When 运行 `node --test test/cross-worktree-ghost-registration.test.mjs`；Then 全部用例绿
全文：.sillyspec/changes/archive/2026-10-12-cross-wt-ghost-cleanup/requirements.md#FR-05
最近确认：abb6f86c77aa42200d03f32edb82c31380d869f1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-cross-wt-ghost-cleanup:flow:测试绑定FR-05
  tests: test/cross-worktree-ghost-registration.test.mjs「全文件用例（locked 幽灵/归档兜底/doctor 扫描清理）node --test 全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-cross-wt-ghost-cleanup
  status: active

## FR-core-engine-191 轻量道收口冻结面剔除 .sillyspec/changes/ 全子树（对齐 execute --done 沉淀资产面）
变更：2026-10-12-close-trace-freeze-integrity
状态：active
摘要：thin 归档工件不入 patch；.sillyspec/docs 交付文档保留
场景正文：
- 场景：thin 归档工件不入 patch — Given 变更目录有 design/requirements/tasks/proposal/review 五工件且无其他交付改动 / When flow done / T
- 场景：.sillyspec/docs 交付文档保留 — Given baseline..HEAD 提交含 `.sillyspec/docs/x.md` 与本变更目录工件 / When flow done / Then files
全文：.sillyspec/changes/archive/2026-10-12-close-trace-freeze-integrity/requirements.md#FR-01
最近确认：98192cfeaf00d568f693974ecb80fbced370c125

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-close-trace-freeze-integrity:flow:测试绑定FR-01
  tests: test/close-trace-freeze-integrity.test.mjs「flow 冻结面剔除 .sillyspec/changes 子树保留 docs 交付」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-close-trace-freeze-integrity
  status: active

## FR-core-engine-192 会话专属 worktree 冻结完备性守卫（孤儿提交阻断）
变更：2026-10-12-close-trace-freeze-integrity
状态：active
摘要：孤儿实现提交阻断；amend/rebase 等价重复不误报
场景正文：
- 场景：孤儿实现提交阻断 — 
- 场景：amend/rebase 等价重复不误报 — Given 会话 worktree 内发生过 amend/rebase，reflog 残留旧提交但 patch-id 与 baseline..HEAD 某提交相同 / Wh
全文：.sillyspec/changes/archive/2026-10-12-close-trace-freeze-integrity/requirements.md#FR-02
最近确认：98192cfeaf00d568f693974ecb80fbced370c125

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-close-trace-freeze-integrity:flow:测试绑定FR-02
  tests: test/close-trace-freeze-integrity.test.mjs「孤儿提交触及交付面阻断收口」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-close-trace-freeze-integrity
  status: active

## FR-core-engine-193 worktree apply 后归档锚点回写（主仓可解析）
变更：2026-10-12-close-trace-freeze-integrity
状态：active
摘要：平台仓 ws-ref 类悬空锚回写；锚点已可解析 no-op
场景正文：
- 场景：平台仓 ws-ref 类悬空锚回写 — Given 归档 change-patch.json 记 head=40622e03 在主仓不可解析，主仓存在主题含该变更名的提交链（实现+锚点+归档三笔）/ When p
- 场景：锚点已可解析 no-op — Given change-patch.json head 在主仓可解析 / When patch-reanchor / Then 零改动返回 noop。
全文：.sillyspec/changes/archive/2026-10-12-close-trace-freeze-integrity/requirements.md#FR-03
最近确认：98192cfeaf00d568f693974ecb80fbced370c125

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-close-trace-freeze-integrity:flow:测试绑定FR-03
  tests: test/patch-reanchor.test.mjs「悬空锚按归属提交回写并重冻 patch」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-close-trace-freeze-integrity
  status: active

## FR-core-engine-194 既有测试面全绿，新增直测覆盖上述三组行为
变更：2026-10-12-close-trace-freeze-integrity
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-12-close-trace-freeze-integrity/requirements.md#FR-04
最近确认：98192cfeaf00d568f693974ecb80fbced370c125

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-close-trace-freeze-integrity:flow:测试绑定FR-04
  tests: test/close-trace-freeze-integrity.test.mjs | test/patch-reanchor.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-close-trace-freeze-integrity
  status: active

## FR-core-engine-195 stage-contract.js 覆盖不足报错（约 1305 行）：「不适用端点改 non-testable 并写一句理由」处扩展点名移交场景（构建回执+移交去向写法、该行不计入分母）
变更：2026-10-12-verify-handover-hint
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 矩阵覆盖不足报错触发；When 读 errors；Then non-testable 指引句含「移交」场景写法（构建回执/移交去向/不计入分母三要素至少两项）。
全文：.sillyspec/changes/archive/2026-10-12-verify-handover-hint/requirements.md#FR-01
最近确认：6b494d187421f6c864720d13ff130d44c6afd7e4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-verify-handover-hint:flow:测试绑定FR-01
  tests: test/api-coverage-matrix.test.mjs「覆盖不足报错回归（含新场景句后既有断言全绿）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-verify-handover-hint
  status: active

## FR-core-engine-196 stage-contract.js 证据缺失报错（约 985 行）：修复句的 non-testable 理由处补同一场景括注
变更：2026-10-12-verify-handover-hint
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — When 证据缺失报错触发；Then 修复句含移交场景括注。
全文：.sillyspec/changes/archive/2026-10-12-verify-handover-hint/requirements.md#FR-02
最近确认：6b494d187421f6c864720d13ff130d44c6afd7e4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-verify-handover-hint:flow:测试绑定FR-02
  tests: test/acceptance-matrix-gate.test.mjs「证据缺失报错三口径指引回归（钉死子串保留）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-verify-handover-hint
  status: active

## FR-core-engine-197 verify-probes.js 矩阵骨架口径注记：枚举说明后补 non-testable 移交场景适用句（预填前 agent 可见）
变更：2026-10-12-verify-handover-hint
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — When 矩阵骨架渲染；Then 口径注记含移交场景句。
全文：.sillyspec/changes/archive/2026-10-12-verify-handover-hint/requirements.md#FR-03
最近确认：6b494d187421f6c864720d13ff130d44c6afd7e4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-verify-handover-hint:flow:测试绑定FR-03
  tests: test/verify-probes.test.mjs「矩阵骨架渲染回归（口径注记在场）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-verify-handover-hint
  status: active

## FR-core-engine-198 三处均为纯文案追加：门判定/白名单/算式/锚点校验零变化；既有钉死测试断言的子串全部保留
变更：2026-10-12-verify-handover-hint
状态：active
摘要：零判定变化
场景正文：
- 场景：零判定变化 — When 对照 git diff；Then 仅三处字符串追加，无逻辑行改动；六族回归全绿。
全文：.sillyspec/changes/archive/2026-10-12-verify-handover-hint/requirements.md#FR-04
最近确认：6b494d187421f6c864720d13ff130d44c6afd7e4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-12-verify-handover-hint:flow:测试绑定FR-04
  tests: test/api-coverage-matrix.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-12-verify-handover-hint
  status: active

## FR-core-engine-199 node --test test/worktree-deps-override.test.mjs 3/3 绿（合法覆写双留痕/缺 reason exit 2/非法值 exit 2/meta 缺失 exit 1）
变更：2026-10-13-cli-pit-fix-batch
状态：active
摘要：主路径；用法门；meta 缺失
场景正文：
- 场景：主路径 — Given seed 的 worktree meta.json（depsStatus=failed）；When `worktree deps --set linked --
- 场景：用法门 — Given 同上；When 缺 `--reason` 或 `--set magic`；Then exit 2，stderr 含用法行/「非法」文案，meta.json 保持
- 场景：meta 缺失 — 
全文：.sillyspec/changes/archive/2026-10-13-cli-pit-fix-batch/requirements.md#FR-01
最近确认：34560b18d3dc5f1fff1a6058a391bb3f245cba35

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-cli-pit-fix-batch:flow:测试绑定FR-01
  tests: test/worktree-deps-override.test.mjs「④ meta 缺失：exit 1 + 跨仓 --spec-dir 指引」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-cli-pit-fix-batch
  status: active

## FR-core-engine-200 sillyspec knowledge --help 输出帮助且零写盘副作用
变更：2026-10-13-cli-pit-fix-batch
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given knowledge/generated/ 目录现状任意；When `node src/index.js knowledge --help`；Then stdou
全文：.sillyspec/changes/archive/2026-10-13-cli-pit-fix-batch/requirements.md#FR-02
最近确认：34560b18d3dc5f1fff1a6058a391bb3f245cba35

## FR-core-engine-201 sillyspec tests --redomain 用法门在位（--from/--to/--by-change/--write），fr-index 降级告警引用该命令
变更：2026-10-13-cli-pit-fix-batch
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — When `node --test test/fr-domain-guard-and-redomain-bychange.test.mjs`；Then ④⑥ 用例零失败（
全文：.sillyspec/changes/archive/2026-10-13-cli-pit-fix-batch/requirements.md#FR-03
最近确认：34560b18d3dc5f1fff1a6058a391bb3f245cba35

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-cli-pit-fix-batch:flow:测试绑定FR-03
  tests: test/fr-domain-guard-and-redomain-bychange.test.mjs「⑥ CLI 预览与落盘同口径：--by-change 干跑只列分批子集（坑 redomain-plan-preview-by-change-ignored）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-cli-pit-fix-batch
  status: active

## FR-core-engine-202 lint 全绿 + flow done 实测门零失败
变更：2026-10-13-cli-pit-fix-batch
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — When `npm run lint`；Then 953 文件检查通过、未引用导出 0 项。When `flow done`；Then 实测门零失败放行收口。
全文：.sillyspec/changes/archive/2026-10-13-cli-pit-fix-batch/requirements.md#FR-04
最近确认：34560b18d3dc5f1fff1a6058a391bb3f245cba35

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-cli-pit-fix-batch:flow:测试绑定FR-04
  tests: test/worktree-deps-override.test.mjs「① 合法覆写：状态翻转 + 双留痕（note 含前值与理由）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-cli-pit-fix-batch
  status: active

## FR-core-engine-203 flow start 在注册仓可达时把各仓 HEAD 记入 flow-state cross_baselines（首写者胜：重入不刷新；仓不可达/非 git fail-soft 跳过该仓不阻断 start）
变更：2026-10-13-cross-repo-baseline-anchor
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-cross-repo-baseline-anchor/requirements.md#FR-01
最近确认：ed4434217925b4aea7c8fe1bb6a43a0cd0fcc8b2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-cross-repo-baseline-anchor:flow:测试绑定FR-01
  tests: test/cross-repo-baseline-anchor.test.mjs「e2e：start 记基线（首写者胜）…anchor=flow-start-baseline」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-cross-repo-baseline-anchor
  status: active

## FR-core-engine-204 收口对账 3c 档生效：跨仓多笔交付（两笔提交）全部进对账面（多提交盲区消除）；anchor.source 为 flow-start-baseline
变更：2026-10-13-cross-repo-baseline-anchor
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-cross-repo-baseline-anchor/requirements.md#FR-02
最近确认：ed4434217925b4aea7c8fe1bb6a43a0cd0fcc8b2

## FR-core-engine-205 token 归因：窗口内不含变更名的外来提交被剔除（不出现在 rows）；零 token 命中回退全窗口（外来文件可见为 unplanned）
变更：2026-10-13-cross-repo-baseline-anchor
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-cross-repo-baseline-anchor/requirements.md#FR-03
最近确认：ed4434217925b4aea7c8fe1bb6a43a0cd0fcc8b2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-cross-repo-baseline-anchor:flow:测试绑定FR-03
  tests: test/cross-repo-baseline-anchor.test.mjs「回退面：零 token 命中 → 全窗口（外来可见）；基线 sha 不可达 → 回退 B 档」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-cross-repo-baseline-anchor
  status: active

## FR-core-engine-206 基线 sha 在跨仓不可达（rev-parse --verify 失败）回退既有 B 档；既有 A/B'/B/C 档行为零回归（cross-repo 既有测试零改动全绿）
变更：2026-10-13-cross-repo-baseline-anchor
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-cross-repo-baseline-anchor/requirements.md#FR-04
最近确认：ed4434217925b4aea7c8fe1bb6a43a0cd0fcc8b2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-13-cross-repo-baseline-anchor:flow:测试绑定FR-04
  tests: test/cross-repo-patch-freeze.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-13-cross-repo-baseline-anchor
  status: active

## FR-core-engine-207 e2e：注册跨仓的变更两笔交付+untracked 收口，scopeAudit 跨仓行覆盖全部交付文件、repos[] 锚点为 flow-start-baseline
变更：2026-10-13-cross-repo-baseline-anchor
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-13-cross-repo-baseline-anchor/requirements.md#FR-05
最近确认：ed4434217925b4aea7c8fe1bb6a43a0cd0fcc8b2

## FR-auto-round5-001 幽灵条目补节头修复
变更：2026-09-25-fr-unmapped-repair
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given unmapped.md 有 7 条缺 FR 节头的孤立字段块（外部合回切割损伤）；When 按全文锚点从在场归档恢复标题并补 FR-unmapped-714~720 节头 修复后 readActiveFrDigest 读到全部 7 条（标题非佚失）
全文：.sillyspec/changes/archive/2026-09-25-fr-unmapped-repair/requirements.md#FR-01
最近确认：546685bb9cca3e4b0397f93d9e2bd67da002b5a7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-fr-unmapped-repair:flow:FR-01
  tests: test/fr-unmapped-repair.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-fr-unmapped-repair
  status: active

## FR-auto-round5-002 写入路径健壮性钉
变更：2026-09-25-fr-unmapped-repair
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 幽灵损伤不可能来自本仓写入路径的论断；When indexRequirements 产出经 splitKnowledgeSections 解析；Then preamble 零孤立字段行（变更：/状态：开头）且条目全数成 section
全文：.sillyspec/changes/archive/2026-09-25-fr-unmapped-repair/requirements.md#FR-02
最近确认：546685bb9cca3e4b0397f93d9e2bd67da002b5a7

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-25-fr-unmapped-repair:flow:FR-02
  tests: test/fr-unmapped-repair.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-25-fr-unmapped-repair
  status: active

## FR-core-engine-208 graph summary 输出 dangling_refs_local 与 breakdown.cross_repo，local + cross_repo = total 守恒（真图 2537 = 90 + 2447）
变更：2026-10-15-graph-dangling-crossrepo-split
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-graph-dangling-crossrepo-split/requirements.md#FR-01
最近确认：6226a98eafd4a1ed652bef83b026ca71131e095a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-graph-dangling-crossrepo-split:flow:测试绑定FR-01
  tests: test/knowledge-graph.test.mjs「summary 守恒/分流」组
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-graph-dangling-crossrepo-split
  status: active

## FR-core-engine-209 knowledge graph dangling --local 只列本仓悬空，输出附 cross_repo 分流计数；跨仓条目带〔跨仓注记〕标注
变更：2026-10-15-graph-dangling-crossrepo-split
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-graph-dangling-crossrepo-split/requirements.md#FR-02
最近确认：6226a98eafd4a1ed652bef83b026ca71131e095a

## FR-core-engine-210 既有守恒测试（dangling_refs = strong + medium）零回归，新增分流守恒断言全绿
变更：2026-10-15-graph-dangling-crossrepo-split
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-graph-dangling-crossrepo-split/requirements.md#FR-03
最近确认：6226a98eafd4a1ed652bef83b026ca71131e095a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-graph-dangling-crossrepo-split:flow:测试绑定FR-03
  tests: test/knowledge-graph.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-graph-dangling-crossrepo-split
  status: active

## FR-core-engine-211 平台已配置但未显式开启时 matchKnowledgeHybrid 对平台零网络调用、本地回退无 vector 标记
变更：2026-10-15-vector-gate-tighten
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-gate-tighten/requirements.md#FR-01
最近确认：93fd54a4ca19ba10e9e3edd4ff04d7187f41a1f8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-gate-tighten:flow:测试绑定FR-01
  tests: test/knowledge-vector-recall.test.mjs「⑧ 缺省关（2026-10-15-vector-gate-tighten）：平台已配置但未显式开启 → 平台零调用本地回退」
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c5b1d9a5a6cd83437910253ba0a6ff9ea5dd7904
  source_change: 2026-10-15-vector-gate-tighten
  status: active

## FR-core-engine-212 显式 on 时既有命中/降级/超时行为逐字段不变（测试 ①~⑦ 零回归）
变更：2026-10-15-vector-gate-tighten
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-gate-tighten/requirements.md#FR-02
最近确认：93fd54a4ca19ba10e9e3edd4ff04d7187f41a1f8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-gate-tighten:flow:测试绑定FR-02
  tests: test/knowledge-vector-recall.test.mjs「① 命中面」 | test/knowledge-vector-recall.test.mjs「②③④ 降级三面」 | test/knowledge-vector-recall.test.mjs「⑤⑥ 触发纪律」 | test/knowledge-vector-recall.test.mjs「⑦ 真实库锚点映射」
  reason: spec
  state: active
  discovery: machine
  confirmed_by: agent
  confirmed_at: c5b1d9a5a6cd83437910253ba0a6ff9ea5dd7904
  source_change: 2026-10-15-vector-gate-tighten
  status: active

## FR-core-engine-213 404 后同平台 URL 本进程后续调用零网络请求（死信短路）
变更：2026-10-15-vector-gate-tighten
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-gate-tighten/requirements.md#FR-03
最近确认：93fd54a4ca19ba10e9e3edd4ff04d7187f41a1f8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-gate-tighten:flow:测试绑定FR-03
  tests: test/knowledge-vector-recall.test.mjs「⑨ 404 进程级短路：同平台 URL 首次 404 标记死信，第二次调用零网络请求」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-gate-tighten
  status: active

## FR-core-engine-214 scope 遍历层不受开关门影响（第三层照常工作）
变更：2026-10-15-vector-gate-tighten
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-vector-gate-tighten/requirements.md#FR-04
最近确认：93fd54a4ca19ba10e9e3edd4ff04d7187f41a1f8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-vector-gate-tighten:flow:测试绑定FR-04
  tests: test/knowledge-graph.test.mjs | test/knowledge-inject.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-vector-gate-tighten
  status: active

## FR-core-engine-215 同号自链缺失目标合成幽灵节点（ghost/status=superseded/supersededBy 回指），supersedes 边在场
变更：2026-10-15-supersedes-ghost-nodes
状态：active
摘要：主路径；跨号防护
全文：.sillyspec/changes/archive/2026-10-15-supersedes-ghost-nodes/requirements.md#FR-01
最近确认：74f5700a6f509a7e7400a1a00d645415c97d309e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-supersedes-ghost-nodes:flow:测试绑定FR-01
  tests: test/supersedes-ghost-nodes.test.mjs「①② 幽灵节点+supersedes 边：同号自链缺失合成、在场真边、跨号缺失不合成」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-supersedes-ghost-nodes
  status: active

## FR-core-engine-216 在场目标走真实边零变化；跨号缺失引用零铸造（误连防护既有断言零回归）
变更：2026-10-15-supersedes-ghost-nodes
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-supersedes-ghost-nodes/requirements.md#FR-02
最近确认：74f5700a6f509a7e7400a1a00d645415c97d309e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-supersedes-ghost-nodes:flow:测试绑定FR-02
  tests: test/knowledge-graph.test.mjs「①解析：supersedes 只认同变更——同变更（含双 legacy）建边、跨变更同号不建边」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-supersedes-ghost-nodes
  status: active

## FR-core-engine-217 幽灵有入边非孤儿；真图 supersedes 1→37 且知识文件零 diff
变更：2026-10-15-supersedes-ghost-nodes
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-supersedes-ghost-nodes/requirements.md#FR-03
最近确认：74f5700a6f509a7e7400a1a00d645415c97d309e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-supersedes-ghost-nodes:flow:测试绑定FR-03
  tests: test/supersedes-ghost-nodes.test.mjs「③ summary 计数与孤儿面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-supersedes-ghost-nodes
  status: active

## FR-core-engine-218 全图测试零回归 + 新增 ghost 测试全绿
变更：2026-10-15-supersedes-ghost-nodes
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-supersedes-ghost-nodes/requirements.md#FR-04
最近确认：74f5700a6f509a7e7400a1a00d645415c97d309e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-supersedes-ghost-nodes:flow:测试绑定FR-04
  tests: test/knowledge-graph.test.mjs | test/supersedes-ghost-nodes.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-supersedes-ghost-nodes
  status: active

## FR-core-engine-219 git 可恢复变更的覆盖面经源3 恢复（name-only 文件集、.sillyspec/ 剔除、无匹配为空不编造）
变更：2026-10-15-rot-coverage-git-source
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-rot-coverage-git-source/requirements.md#FR-01
最近确认：963fc06134acde9b492fd4f007e0671f57bd288e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-rot-coverage-git-source:flow:测试绑定FR-01
  tests: test/rot-coverage-git-source.test.mjs「①②③ 覆盖面 git 源：恢复文件、剔 .sillyspec、无匹配为空」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-rot-coverage-git-source
  status: active

## FR-core-engine-220 非 git 目录 fail-soft 不抛；partitionActiveByCoverage 消费后 unknownSources 收敛
变更：2026-10-15-rot-coverage-git-source
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-rot-coverage-git-source/requirements.md#FR-02
最近确认：963fc06134acde9b492fd4f007e0671f57bd288e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-rot-coverage-git-source:flow:测试绑定FR-02
  tests: test/rot-coverage-git-source.test.mjs「④ 非 git 目录 fail-soft」 | test/rot-coverage-git-source.test.mjs「⑤ partition 消费：原 unknown 来源恢复后转 skip/强命中，unknownSources 收敛」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-rot-coverage-git-source
  status: active

## FR-core-engine-221 fr-index 既有 4 测试文件零回归；新增测试 3 组全绿
变更：2026-10-15-rot-coverage-git-source
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-rot-coverage-git-source/requirements.md#FR-03
最近确认：963fc06134acde9b492fd4f007e0671f57bd288e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-rot-coverage-git-source:flow:测试绑定FR-03
  tests: test/fr-index-l2.test.mjs | test/fr-index.test.mjs | test/fr-inject-cap.test.mjs | test/fr-rot-precision.test.mjs | test/rot-coverage-git-source.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-rot-coverage-git-source
  status: active

## FR-core-engine-222 收件箱 1~20 条时 digest 出 info 级 inbox 信号且带 classify 命令建议，healthy 保持 true
变更：2026-10-15-classify-surface
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-classify-surface/requirements.md#FR-01
最近确认：af483d02f69a8e600ccdcb2ae9df4ebe14d03bc2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-classify-surface:flow:测试绑定FR-01
  tests: test/knowledge-digest.test.mjs「① 三信号阈值」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-classify-surface
  status: active

## FR-core-engine-223 收件箱 >20 时仍 warn 级且 healthy=false（既有阈值语义不变）；空收件箱零信号
变更：2026-10-15-classify-surface
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-classify-surface/requirements.md#FR-02
最近确认：af483d02f69a8e600ccdcb2ae9df4ebe14d03bc2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-classify-surface:flow:测试绑定FR-02
  tests: test/knowledge-digest.test.mjs「① 三信号阈值」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-classify-surface
  status: active

## FR-core-engine-224 渲染面 warn/info 分区，既有 digest 测试零回归+新增断言全绿
变更：2026-10-15-classify-surface
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-classify-surface/requirements.md#FR-03
最近确认：af483d02f69a8e600ccdcb2ae9df4ebe14d03bc2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-classify-surface:flow:测试绑定FR-03
  tests: test/knowledge-digest.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-classify-surface
  status: active

## FR-core-engine-225 decisions.md 落 D-xxx@v1 裁决条目（引用四类遥测计数+条款原文依据，状态 implemented）
变更：2026-10-15-fr-chain-l3-adjudication
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-fr-chain-l3-adjudication/requirements.md#FR-01
最近确认：5b6ae428b681159044f74f3ff17c3d685b778149

## FR-core-engine-226 knowledge stats FR 实验区（--fr-only 与全量两渲染位）头行带已裁决注记，裁决候选块替换为冻结注记
变更：2026-10-15-fr-chain-l3-adjudication
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-fr-chain-l3-adjudication/requirements.md#FR-02
最近确认：5b6ae428b681159044f74f3ff17c3d685b778149

## FR-core-engine-227 fr 检索/注入面零变化（fr-inject/域注入/绑定面不动）；既有 stats 测试零回归
变更：2026-10-15-fr-chain-l3-adjudication
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-fr-chain-l3-adjudication/requirements.md#FR-03
最近确认：5b6ae428b681159044f74f3ff17c3d685b778149

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-fr-chain-l3-adjudication:flow:测试绑定FR-03
  tests: test/fr-governance-sweep.test.mjs | test/fr-governance-telemetry.test.mjs | test/knowledge-fr-stats.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-fr-chain-l3-adjudication
  status: active

## FR-core-engine-228 projects/ 登记仓名前缀（含大小写异形）归属登记仓簇；test 面归 _tests；无登记目录 fail-soft 原行为
变更：2026-10-15-graph-registry-domain-split
状态：active
摘要：主路径；fail-soft
全文：.sillyspec/changes/archive/2026-10-15-graph-registry-domain-split/requirements.md#FR-01
最近确认：dc3354f9a381b7883dfc3a973ab5e2a74bb2c4e3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-graph-registry-domain-split:flow:测试绑定FR-01
  tests: test/graph-registry-domain.test.mjs「无 projects 目录 fail-soft：全落 _unmapped 行为不变」 | test/graph-registry-domain.test.mjs「登记仓前缀/大小写不敏感/_tests/真无归属 四态归簇」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-graph-registry-domain-split
  status: active

## FR-core-engine-229 真图 _unmapped 2183→761（frontend/backend/sillyhub-daemon/SillyHub 簇浮出），图谱既有 13 测试零回归
变更：2026-10-15-graph-registry-domain-split
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-graph-registry-domain-split/requirements.md#FR-02
最近确认：dc3354f9a381b7883dfc3a973ab5e2a74bb2c4e3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-graph-registry-domain-split:flow:测试绑定FR-02
  tests: test/knowledge-graph.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-graph-registry-domain-split
  status: active

## FR-core-engine-230 新增四态归簇测试全绿；C5/D3 缓办裁决入 known-issues 且 validate 绿
变更：2026-10-15-graph-registry-domain-split
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-graph-registry-domain-split/requirements.md#FR-03
最近确认：dc3354f9a381b7883dfc3a973ab5e2a74bb2c4e3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-graph-registry-domain-split:flow:测试绑定FR-03
  tests: test/graph-registry-domain.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-graph-registry-domain-split
  status: active

## FR-core-engine-231 modulePathMatches 全形态单测：无 glob 旧语义逐字（===/前缀/目录尾/）、**、/**、*、?、**/*.tsx 组合、括号路径
变更：2026-10-15-module-path-glob-match
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-module-path-glob-match/requirements.md#FR-01
最近确认：13193a27324463c1d173b3a69645c7d73611a5de

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-module-path-glob-match:flow:测试绑定FR-01
  tests: test/module-path-glob-match.test.mjs「① modulePathMatches 全形态：旧语义逐字 + glob 补充」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-module-path-glob-match
  status: active

## FR-core-engine-232 平台仓实测转正：resolveTouchedDomains('backend/app/modules/daemon/router.py') → daemon 真域（修前 auto-backend）；frontend 组件路径命真域
变更：2026-10-15-module-path-glob-match
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-module-path-glob-match/requirements.md#FR-02
最近确认：13193a27324463c1d173b3a69645c7d73611a5de

## FR-core-engine-233 9 消费点接入且既有测试面零回归（fr-index/docs-debt/ceremony-tier/flow-parity/module-impact/design-facts 各面）
变更：2026-10-15-module-path-glob-match
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-module-path-glob-match/requirements.md#FR-03
最近确认：13193a27324463c1d173b3a69645c7d73611a5de

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-module-path-glob-match:flow:测试绑定FR-03
  tests: test/ceremony-tier.test.mjs | test/docs-debt.test.mjs | test/flow-parity.test.mjs | test/fr-index-l2.test.mjs | test/fr-index.test.mjs | test/knowledge-graph.test.mjs | test/scan-diff.test.mjs「Windows 反斜杠模块路径：两侧归一命中 → 归 core」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-module-path-glob-match
  status: active

## FR-core-engine-234 新增端到端测试：glob 形态 map + resolveTouchedDomains 不投伪域、decision impacts 命真域
变更：2026-10-15-module-path-glob-match
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-module-path-glob-match/requirements.md#FR-04
最近确认：13193a27324463c1d173b3a69645c7d73611a5de

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-module-path-glob-match:flow:测试绑定FR-04
  tests: test/module-path-glob-match.test.mjs「② 端到端：glob 形态 map → 域路由命真域（修前投伪域）」 | test/module-path-glob-match.test.mjs「③ 决策 impacts 路径对 glob map 命中真域」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-module-path-glob-match
  status: active

## FR-core-engine-235 plan/apply 双态：段字节保真（标题/字段行/原编号/最近确认随段）、id 不变、路由行补
变更：2026-10-15-decision-redomain
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-decision-redomain/requirements.md#FR-01
最近确认：d1015183e1d971efd8413546dec61e009ffe953f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-decision-redomain:flow:测试绑定FR-01
  tests: test/decision-redomain.test.mjs「①②③ apply：迁两段真域、段字节保真、路由行补、源留余条」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-decision-redomain
  status: active

## FR-core-engine-236 冲突双键：跨变更同号共存不误判、同 id 同变更批内/目标域冲突跳过不覆盖
变更：2026-10-15-decision-redomain
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-decision-redomain/requirements.md#FR-02
最近确认：d1015183e1d971efd8413546dec61e009ffe953f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-decision-redomain:flow:测试绑定FR-02
  tests: test/decision-redomain.test.mjs「④⑤ 跨变更同号共存；目标同 id 同变更冲突跳过不覆盖」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-decision-redomain
  status: active

## FR-core-engine-237 幂等：重跑零命中拒（源空壳删除后源不存在）；空壳删除与 INDEX 失效行清理
变更：2026-10-15-decision-redomain
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-decision-redomain/requirements.md#FR-03
最近确认：d1015183e1d971efd8413546dec61e009ffe953f

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-decision-redomain:flow:测试绑定FR-03
  tests: test/decision-redomain.test.mjs「⑥⑦⑧ 幂等/空壳删除/机器行保真」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-decision-redomain
  status: active

## FR-core-engine-238 平台仓真实库全量迁移实测：436 条迁出+validate ok+digest 伪域 0 留档
变更：2026-10-15-decision-redomain
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-10-15-decision-redomain/requirements.md#FR-04
最近确认：d1015183e1d971efd8413546dec61e009ffe953f

## FR-core-engine-239 chunkByCommandLength 按「前缀+参数拼接总长」分块，maxLen 缺省 6000，单块保持原批名（零回归），多块命名 deps(auto-js|jsx:N/M)
变更：2026-10-15-jsx-batch-cmd-chunk
状态：active
摘要：主路径；主路径；主路径
场景正文：
- 场景：主路径 — Given 优先面含 200 个 tsx 依赖测试（参数总长 ~12k）；When buildDepsBatches 组卷；Then ≥2 个 deps(auto-jsx:
- 场景：主路径 — Given 分块补丁在场；When 运行三件套；Then 25/25 通过、零失败。: flow done 实测门（npm test + npm run lint）通过
- 场景：主路径 — Given 本变更触及 src/verify-postcheck.js 与 test/；When flow done；Then npm test 与 npm run lin
全文：.sillyspec/changes/archive/2026-10-15-jsx-batch-cmd-chunk/requirements.md#FR-01
最近确认：893ae3bcde0054969180971e02536ffd67dd4802

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-15-jsx-batch-cmd-chunk:flow:测试绑定FR-01
  tests: test/dynamic-batch-chunk.test.mjs「js 原生批同款分块：deps(auto-js:1/N) 且 tap 标记保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-15-jsx-batch-cmd-chunk
  status: active

## FR-core-engine-240 部署/文档类条目直接 non-testable，FR 候选池不再灌水
变更：2026-10-16-probe7-prefill-noise-fix
状态：active
摘要：compose 配额验收卡（backend-mem-polling task-09 复现形态）
全文：.sillyspec/changes/archive/2026-10-16-probe7-prefill-noise-fix/requirements.md#FR-01
最近确认：32955910e7d5396cc6b9dd5252dbe85adbf5ba60

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-probe7-prefill-noise-fix:flow:测试绑定FR-01
  tests: test/probe7-fr-prefill.test.mjs「P4 全部署类条目卡不注入 FR 候选池」 | test/probe7-prefill-noise.test.mjs「FR-01 部署类条目 non-testable 且全条目命中卡不注入 FR 池」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-probe7-prefill-noise-fix
  status: active

## FR-core-engine-241 covered 仅测试函数名/用例名级命中，正文命中封顶 partial
变更：2026-10-16-probe7-prefill-noise-fix
状态：active
摘要：docstring 里的 config 字样（假 covered 复现形态）；测试名级命中
全文：.sillyspec/changes/archive/2026-10-16-probe7-prefill-noise-fix/requirements.md#FR-02
最近确认：32955910e7d5396cc6b9dd5252dbe85adbf5ba60

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-probe7-prefill-noise-fix:flow:测试绑定FR-02
  tests: test/probe7-prefill-noise.test.mjs「FR-02 正文命中封顶 partial 且锚点禁关键词行」 | test/probe7-prefill-noise.test.mjs「FR-02 测试名级命中 covered 且锚点指向测试函数行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-probe7-prefill-noise-fix
  status: active

## FR-core-engine-242 同波次新增/修改测试文件零字面命中时 covered+待人工复核
变更：2026-10-16-probe7-prefill-noise-fix
状态：active
摘要：真 covered 误标 partial 复现形态
全文：.sillyspec/changes/archive/2026-10-16-probe7-prefill-noise-fix/requirements.md#FR-03
最近确认：32955910e7d5396cc6b9dd5252dbe85adbf5ba60

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-probe7-prefill-noise-fix:flow:测试绑定FR-03
  tests: test/probe7-prefill-noise.test.mjs「FR-03 同波次新增测试零命中预填 covered+待人工复核」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-probe7-prefill-noise-fix
  status: active

## FR-core-engine-243 候选 >5 交人工，单元格禁止长清单
变更：2026-10-16-probe7-prefill-noise-fix
状态：active
摘要：宽目录候选
全文：.sillyspec/changes/archive/2026-10-16-probe7-prefill-noise-fix/requirements.md#FR-04
最近确认：32955910e7d5396cc6b9dd5252dbe85adbf5ba60

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-probe7-prefill-noise-fix:flow:测试绑定FR-04
  tests: test/pitfall-probe7-noise.test.mjs「FR-10：82 文件截断为 5 + 「共 82 个」 | test/probe7-prefill-noise.test.mjs「FR-04 候选>5 交人工且 hints 跳过」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-probe7-prefill-noise-fix
  status: active

## FR-core-engine-244 判定优先级链固定（新契约单一来源）
变更：2026-10-16-probe7-prefill-noise-fix
状态：active
摘要：门禁 round-trip
全文：.sillyspec/changes/archive/2026-10-16-probe7-prefill-noise-fix/requirements.md#FR-05
最近确认：32955910e7d5396cc6b9dd5252dbe85adbf5ba60

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-probe7-prefill-noise-fix:flow:测试绑定FR-05
  tests: test/acceptance-matrix-probe.test.mjs「门禁 round-trip：预填渲染直过 extractAcceptanceMatrixSlots」 | test/probe7-prefill-noise.test.mjs「FR-05 优先级链固定（七级）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-probe7-prefill-noise-fix
  status: active

## FR-core-engine-245 既有行为零回归
变更：2026-10-16-probe7-prefill-noise-fix
状态：active
摘要：既有探针 7 测试面
全文：.sillyspec/changes/archive/2026-10-16-probe7-prefill-noise-fix/requirements.md#FR-06
最近确认：32955910e7d5396cc6b9dd5252dbe85adbf5ba60

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-16-probe7-prefill-noise-fix:flow:测试绑定FR-06
  tests: test/acceptance-matrix-probe.test.mjs | test/cross-repo-probe7-anchor.test.mjs | test/probe7-anchor-testfile.test.mjs | test/probe7-fr-prefill.test.mjs「P1/P2/P3」 | test/probe7-testpath-anchor.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-16-probe7-prefill-noise-fix
  status: active

## FR-core-engine-246 注册路径不可达的 degradedReason 不再包含绝对路径（改为引用 local.yaml repos 键）
变更：2026-10-19-cross-repo-face-tool-filter
状态：active
摘要：降级原因脱敏
全文：.sillyspec/changes/archive/2026-10-19-cross-repo-face-tool-filter/requirements.md#FR-01
最近确认：6049c3e03f039afa71dde0956f5600407e2ff129

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-cross-repo-face-tool-filter:flow:测试绑定FR-01
  tests: test/thin-empty-face-crosscheck.test.mjs「空面 + 跨仓规范标注且跨仓有交付 → JSON-only 跨仓冻结」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-cross-repo-face-tool-filter
  status: active

## FR-core-engine-247 reconcileCrossRepoPlan 的跨仓文件面（rows/totals/patch）过滤工具治理模板（isToolGovernancePath 同源）
变更：2026-10-19-cross-repo-face-tool-filter
状态：active
摘要：跨仓模板剔除
全文：.sillyspec/changes/archive/2026-10-19-cross-repo-face-tool-filter/requirements.md#FR-02
最近确认：6049c3e03f039afa71dde0956f5600407e2ff129

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-cross-repo-face-tool-filter:flow:测试绑定FR-02
  tests: test/thin-empty-face-crosscheck.test.mjs「空面 + 跨仓规范标注且跨仓有交付 → JSON-only 跨仓冻结」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-cross-repo-face-tool-filter
  status: active

## FR-core-engine-248 新增用例覆盖：跨仓模板不入 repos[].patch、degradedReason 无路径
变更：2026-10-19-cross-repo-face-tool-filter
状态：active
摘要：验证面
全文：.sillyspec/changes/archive/2026-10-19-cross-repo-face-tool-filter/requirements.md#FR-03
最近确认：6049c3e03f039afa71dde0956f5600407e2ff129

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-cross-repo-face-tool-filter:flow:测试绑定FR-03
  tests: test/thin-empty-face-crosscheck.test.mjs「空面 + 跨仓规范标注且跨仓有交付 → JSON-only 跨仓冻结」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-cross-repo-face-tool-filter
  status: active

## FR-core-engine-249 既有跨仓/空面/过滤测试全绿
变更：2026-10-19-cross-repo-face-tool-filter
状态：active
摘要：回归面
全文：.sillyspec/changes/archive/2026-10-19-cross-repo-face-tool-filter/requirements.md#FR-04
最近确认：6049c3e03f039afa71dde0956f5600407e2ff129

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-19-cross-repo-face-tool-filter:flow:测试绑定FR-04
  tests: test/cross-repo-baseline-anchor.test.mjs | test/cross-repo-patch-freeze.test.mjs | test/scope-audit-cross-repo.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-19-cross-repo-face-tool-filter
  status: active

## FR-unmapped-700 探针 7 机械落 candidate 行
变更：2026-09-24-fr-test-bindings
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-bindings/requirements.md#FR-01
最近确认：6ac260bd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-bindings:task-01:acc-0-51d246e4
  tests: src/test-bindings.js | test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-01:acc-1-78043252
  tests: src/test-bindings.js | test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-01:acc-2-e71a53b1
  tests: src/test-bindings.js | test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-01:acc-3-cebdfb96
  tests: src/test-bindings.js | test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-03:acc-0-bcd6deef
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-03:acc-1-3e6bf0f5
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-03:acc-2-a18f4a5f
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-07:acc-0-71a4c768
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-07:acc-1-af4c425d
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active

## FR-unmapped-701 晋升规则（candidate→active）
变更：2026-09-24-fr-test-bindings
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-bindings/requirements.md#FR-02
最近确认：6ac260bd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-bindings:task-04:acc-0-1522f9df
  tests: src/test-bindings.js | test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-04:acc-1-1b2634c8
  tests: src/test-bindings.js | test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-04:acc-2-681ac3ba
  tests: src/test-bindings.js | test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active

## FR-unmapped-702 归档提升（局部锚→全局锚）
变更：2026-09-24-fr-test-bindings
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-bindings/requirements.md#FR-03
最近确认：6ac260bd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-bindings:task-06:acc-0-cd06e5b3
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-06:acc-1-dddeb61c
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-06:acc-2-964247dc
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active

## FR-unmapped-703 字段级所有权（四硬约束）
变更：2026-09-24-fr-test-bindings
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-bindings/requirements.md#FR-04
最近确认：6ac260bd

## FR-unmapped-704 quick --done 落 ql 绑定
变更：2026-09-24-fr-test-bindings
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-bindings/requirements.md#FR-05
最近确认：6ac260bd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-bindings:task-05:acc-0-db654bed
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-05:acc-1-5a6066b6
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-05:acc-2-6c65358e
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active

## FR-unmapped-705 `sillyspec tests` CLI（视图+修理工）
变更：2026-09-24-fr-test-bindings
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-bindings/requirements.md#FR-06
最近确认：6ac260bd

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-bindings:task-02:acc-0-47e78e16
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-02:acc-1-e3b33f8b
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active
- row: 2026-09-24-fr-test-bindings:task-02:acc-2-305ae83e
  tests: test/test-bindings.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-bindings
  status: active

## FR-unmapped-706 锚空间与解析纪律
变更：2026-09-24-fr-test-bindings
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-bindings/requirements.md#FR-07
最近确认：6ac260bd

## FR-unmapped-707 锚点集与残差计算
变更：2026-09-24-fr-test-readside
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-readside/requirements.md#FR-01
最近确认：82002514

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-readside:task-01:acc-0-a6712e34
  tests: src/test-bindings.js | test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-01:acc-1-8c9c98e3
  tests: src/test-bindings.js | test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-01:acc-2-a3b566ec
  tests: src/test-bindings.js | test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-06:acc-0-403c4d5c
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active

## FR-unmapped-708 保守差集
变更：2026-09-24-fr-test-readside
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-readside/requirements.md#FR-02
最近确认：82002514

## FR-unmapped-709 执行矩阵（现选测逐字保留 + 残差加法）
变更：2026-09-24-fr-test-readside
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-readside/requirements.md#FR-03
最近确认：82002514

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-readside:task-03:acc-0-0757aeb5
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-03:acc-1-5fce2602
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-03:acc-2-2bbb616e
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-03:acc-3-ab11fe60
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active

## FR-unmapped-710 runner 解析（复用既有推断面）
变更：2026-09-24-fr-test-readside
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-readside/requirements.md#FR-04
最近确认：82002514

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-readside:task-02:acc-0-ad5bed88
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-02:acc-1-57ffdb67
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-02:acc-2-e9d57f71
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active

## FR-unmapped-711 悬空硬错
变更：2026-09-24-fr-test-readside
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-readside/requirements.md#FR-05
最近确认：82002514

## FR-unmapped-712 披露
变更：2026-09-24-fr-test-readside
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-readside/requirements.md#FR-06
最近确认：82002514

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-readside:task-04:acc-0-26bd3105
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-04:acc-1-085ad9bd
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active

## FR-unmapped-713 账本停复用护栏
变更：2026-09-24-fr-test-readside
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-09-24-fr-test-readside/requirements.md#FR-07
最近确认：82002514

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-09-24-fr-test-readside:task-05:acc-0-28f4e3e3
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active
- row: 2026-09-24-fr-test-readside:task-05:acc-1-f7cdf6ed
  tests: test/verify-trace-residual.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-09-24-fr-test-readside
  status: active

## FR-core-engine-250 fr_regress_cap 配置键与 FR 回归面帽
变更：2026-10-23-fr-regress-cap
状态：active
摘要：超帽截断；off 整层跳过
场景正文：
- 场景：超帽截断 — Given fr.files 含 100 个绑定文件且键=24；When 组面；Then 前 24 个进实测面并保持优先面标记，输出「24/100 进实测面，其余 76 个
- 场景：off 整层跳过 — Given 键=off 且 fr.files 非空；When 组面；Then FR 层零文件进实测面，输出整层跳过披露行；变更测试与 import 依赖层照跑。
全文：.sillyspec/changes/archive/2026-10-23-fr-regress-cap/requirements.md#FR-01
最近确认：5e828bc224a174502b282b04601663787cebd871

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-fr-regress-cap:flow:测试绑定FR-01
  tests: test/fr-regress-cap.test.mjs「①applyFrRegressCap 四态（截断/不截/off/无帽）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-fr-regress-cap
  status: active

## FR-core-engine-251 验收层不动与零回归
变更：2026-10-23-fr-regress-cap
状态：active
摘要：缺省零回归
场景正文：
- 场景：缺省零回归 — Given 未配置键；When 组面（fr.files 100）；Then 100 个全部进实测面（现状），无帽披露行。
全文：.sillyspec/changes/archive/2026-10-23-fr-regress-cap/requirements.md#FR-02
最近确认：5e828bc224a174502b282b04601663787cebd871

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-fr-regress-cap:flow:测试绑定FR-02
  tests: test/fr-regress-cap.test.mjs「②readFrRegressCap 三态 fail-soft」 | test/fr-regress-cap.test.mjs「③既有面零回归（套件零改动全绿）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-fr-regress-cap
  status: active

## FR-core-engine-252 本仓自举落地
变更：2026-10-23-fr-regress-cap
状态：active
摘要：自举收口
场景正文：
- 场景：自举收口 — Given 本仓配置 24 且本变更触达 cli-entry 域 400+ FR；When 本变更 flow done；Then 实测面 fr 分量 ≤24 并有帽披露行。
全文：.sillyspec/changes/archive/2026-10-23-fr-regress-cap/requirements.md#FR-03
最近确认：5e828bc224a174502b282b04601663787cebd871

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-fr-regress-cap:flow:测试绑定FR-03
  tests: test/fr-regress-cap.test.mjs「④本仓 local.yaml 键在场断言」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-fr-regress-cap
  status: active

## FR-core-engine-253 测试矩阵
变更：2026-10-23-fr-regress-cap
状态：active
摘要：矩阵
场景正文：
- 场景：矩阵 — Given 直调各形态；When 分别执行；Then 断言各自成立。
全文：.sillyspec/changes/archive/2026-10-23-fr-regress-cap/requirements.md#FR-04
最近确认：5e828bc224a174502b282b04601663787cebd871

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-23-fr-regress-cap:flow:测试绑定FR-04
  tests: test/fr-regress-cap.test.mjs「①-④」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-23-fr-regress-cap
  status: active

## FR-core-engine-254 嵌套产物目录（packages/x/node_modules、深层 dist 等）不进快照且不计体积护栏（两侧同口径，测试断言）
变更：2026-10-28-cp-review-debt
状态：active
摘要：monorepo 嵌套产物
全文：.sillyspec/changes/archive/2026-10-28-cp-review-debt/requirements.md#FR-01
最近确认：9407cb2f2dc203940baa51efe8854c3d3cdf984c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-28-cp-review-debt:flow:测试绑定FR-01
  tests: test/shadow-checkpoint.test.mjs「嵌套产物目录任意深度排除（快照树不含且护栏不计）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-28-cp-review-debt
  status: active

## FR-core-engine-255 change-delete 在 ref 删除失败（update-ref 被锁占位）时仍完成删除主流程，警告留痕（测试断言）
变更：2026-10-28-cp-review-debt
状态：active
摘要：锁占位失败臂
全文：.sillyspec/changes/archive/2026-10-28-cp-review-debt/requirements.md#FR-02
最近确认：9407cb2f2dc203940baa51efe8854c3d3cdf984c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-28-cp-review-debt:flow:测试绑定FR-02
  tests: test/shadow-checkpoint.test.mjs「ref 删除锁占位失败不阻断 change-delete 且警告留痕」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-28-cp-review-debt
  status: active

## FR-core-engine-256 存档链内校验不再受列表截断影响（独立无上限扫描；显示面截 200 保留并注明全量走 git 直查）
变更：2026-10-28-cp-review-debt
状态：active
摘要：截断解耦
全文：.sillyspec/changes/archive/2026-10-28-cp-review-debt/requirements.md#FR-03
最近确认：9407cb2f2dc203940baa51efe8854c3d3cdf984c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-28-cp-review-debt:flow:测试绑定FR-03
  tests: test/shadow-checkpoint.test.mjs「链内校验解耦显示截断（独立扫描，链外仍拒）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-28-cp-review-debt
  status: active

## FR-core-engine-257 既有 shadow-checkpoint 测试面零回归，零新依赖
变更：2026-10-28-cp-review-debt
状态：active
摘要：回归
全文：.sillyspec/changes/archive/2026-10-28-cp-review-debt/requirements.md#FR-04
最近确认：9407cb2f2dc203940baa51efe8854c3d3cdf984c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-10-28-cp-review-debt:flow:测试绑定FR-04
  tests: test/change-delete.test.mjs | test/shadow-checkpoint.test.mjs「全套回归（48+ 新增用例全绿）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-10-28-cp-review-debt
  status: active

## FR-core-engine-258 工具：redomain-unmapped 加 --map <file>（显式映射 [{id,domain}]，id 精确匹配、过期 id 被精确命中断言拦截；特殊 domain __prune__ 删段原语：精确计数断言、裁空删文件 + syncIndexRoutingLines、prune-only 也调 sync）；--map 模式 apply fail-fast（放弃逐组容错）；守恒断言 apply 时重算段头总数；幂等复跑 0 迁移断言；正文归一化比对与 supersedes 目标留源均作警告输出
变更：2026-11-02-knowledge-redomain-map
状态：active
摘要：过期 id 拦截；裁空删文件
场景正文：
- 场景：过期 id 拦截 — Given 映射表含文件中不存在的 id；When --map dry-run/apply；Then 报错列出未知 id 并中止（不静默漏迁）
- 场景：裁空删文件 — Given 某文件全部条目映射为 __prune__；When apply；Then 源文件删除且 INDEX 对应路由行清除
全文：.sillyspec/changes/archive/2026-11-02-knowledge-redomain-map/requirements.md#FR-01
最近确认：715a73f5f68dae3951de710f0dd8e81e9f0b4f83

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-knowledge-redomain-map:flow:测试绑定FR-01
  tests: test/redomain-unmapped-map.test.mjs「--map 迁移与 __prune__ 契约」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-knowledge-redomain-map
  status: active

## FR-core-engine-259 本仓执行：裁 229 条 duplicate（decisions 21 + fr 208，执行时重新验证清单防 id 漂移）；9 unique 不动不打标（4B 报告给 4A ledger 指针 + 锚点未记录/投票零命中/需人工定域说明）；模板保留原位；fr/unmapped 头注「残余 625 条」失真记 4C
变更：2026-11-02-knowledge-redomain-map
状态：active
摘要：id 漂移防御
场景正文：
- 场景：id 漂移防御 — Given 4A 归档后 unmapped 新增了 1 条模板；When 生成裁剪清单；Then 重新判定而非照抄 4A ledger，新增条目不被误裁（非 duplicate 类）
全文：.sillyspec/changes/archive/2026-11-02-knowledge-redomain-map/requirements.md#FR-02
最近确认：715a73f5f68dae3951de710f0dd8e81e9f0b4f83

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-knowledge-redomain-map:flow:测试绑定FR-02
  tests: test/redomain-unmapped-map.test.mjs「duplicate 重验证与裁剪执行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-knowledge-redomain-map
  status: active

## FR-core-engine-260 平台输出：135 条建议两栏（117 干净胜者直喂 + 18 平票只列候选域集不填 domain）+ 平台 fr/backend.md 无段头孤儿字段块结构破损警告 + 执行时重生成提示；不写平台仓
变更：2026-11-02-knowledge-redomain-map
状态：active
摘要：平票不硬选
场景正文：
- 场景：平票不硬选 — Given 某 id 三路平票 daemon|sillyhub-daemon|agent-detector；When 生成建议；Then 输出候选集（不填 domain）而非字典序硬选
全文：.sillyspec/changes/archive/2026-11-02-knowledge-redomain-map/requirements.md#FR-03
最近确认：715a73f5f68dae3951de710f0dd8e81e9f0b4f83

## FR-core-engine-261 验收：段头守恒（裁后 decisions = 模板+unique+运行时新增、fr = 2、duplicate 清零）+ apply 后幂等复跑 0 迁移 + eval 六探针 GREEN 五面零回归（unmapped 已被检索过滤，预期零变化）+ 显式 pathspec 提交可回滚
变更：2026-11-02-knowledge-redomain-map
状态：active
摘要：检索零变化
场景正文：
- 场景：检索零变化 — Given 裁剪 229 条；When 跑 eval 全量对比 baseline；Then 五面指标逐位一致、六探针 GREEN
全文：.sillyspec/changes/archive/2026-11-02-knowledge-redomain-map/requirements.md#FR-04
最近确认：715a73f5f68dae3951de710f0dd8e81e9f0b4f83

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-knowledge-redomain-map:flow:测试绑定FR-04
  tests: test/redomain-unmapped-map.test.mjs「守恒与幂等复跑」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-knowledge-redomain-map
  status: active

## FR-core-engine-262 测试：--map plan/apply、__prune__ 裁剪、裁到 0 段删文件+INDEX 清行、守恒、幂等、过期 id 报错、supersedes 警告、prune-only INDEX 同步；既有 redomain 三套测试回归
变更：2026-11-02-knowledge-redomain-map
状态：active
摘要：空实现判据
场景正文：
- 场景：空实现判据 — Given 移除 __prune__ 原语的计数断言；When 跑新测试；Then 必须失败
全文：.sillyspec/changes/archive/2026-11-02-knowledge-redomain-map/requirements.md#FR-05
最近确认：715a73f5f68dae3951de710f0dd8e81e9f0b4f83

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-knowledge-redomain-map:flow:测试绑定FR-05
  tests: test/redomain-unmapped-map.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-knowledge-redomain-map
  status: active

## FR-core-engine-263 注入面摘除：execute.js/prompt.js 两处 matchQuicklogContext + renderQuicklogSection 调用与 quicklogIds 遥测字段写入摘除；无 quicklog 时注入段输出与现状逐字节一致（quicklog 段消失是唯一预期差异）
变更：2026-11-02-quicklog-inject-retire
状态：active
摘要：无 quicklog 零变化
场景正文：
- 场景：无 quicklog 零变化 — Given 仓内无 quicklog 命中（当前常态——最后一次 2026-10-09）；When 摘除后跑注入；Then 输出与摘除前逐字节一致（quick 段本来就不渲染）
全文：.sillyspec/changes/archive/2026-11-02-quicklog-inject-retire/requirements.md#FR-01
最近确认：13825bae60785cf4182923729092174238437d59

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-quicklog-inject-retire:flow:测试绑定FR-01
  tests: test/knowledge-inject.test.mjs「注入面回归（quicklog 段摘除后零差异）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-quicklog-inject-retire
  status: active

## FR-core-engine-264 knowledge-quicklog.js：删除 matchQuicklogContext/renderQuicklogSection 导出（无消费后）；保留 parseFlowArchiveEntries 与其余导出（hotpath 测试消费）
变更：2026-11-02-quicklog-inject-retire
状态：active
摘要：导出面收缩
场景正文：
- 场景：导出面收缩 — Given matchQuicklogContext 无 src 消费方；When 删除导出；Then lint 未引用导出检查通过；hotpath-cache 测试仍绿
全文：.sillyspec/changes/archive/2026-11-02-quicklog-inject-retire/requirements.md#FR-02
最近确认：13825bae60785cf4182923729092174238437d59

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-quicklog-inject-retire:flow:测试绑定FR-02
  tests: test/knowledge-hotpath-cache.test.mjs「parseFlowArchiveEntries 保留回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-quicklog-inject-retire
  status: active

## FR-core-engine-265 图谱不变：test-bindings.json 保留（test-binding 强边照常）；quicklog/ 目录不删
变更：2026-11-02-quicklog-inject-retire
状态：active
摘要：图谱零变化
场景正文：
- 场景：图谱零变化 — Given 本变更完成；When buildKnowledgeGraph；Then test-binding 边数与变更前一致
全文：.sillyspec/changes/archive/2026-11-02-quicklog-inject-retire/requirements.md#FR-03
最近确认：13825bae60785cf4182923729092174238437d59

## FR-core-engine-266 测试：knowledge-quicklog.test.mjs 中 matchQuicklogContext 用例摘除、其余保留；execute/prompt 注入测试（knowledge-inject 等）回归绿；hotpath-cache 测试绿
变更：2026-11-02-quicklog-inject-retire
状态：active
摘要：测试面收缩与回归
场景正文：
- 场景：测试面收缩与回归 — Given 功能删除；When 测试适配；Then 已删功能的用例摘除、其余全绿
全文：.sillyspec/changes/archive/2026-11-02-quicklog-inject-retire/requirements.md#FR-04
最近确认：13825bae60785cf4182923729092174238437d59

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-quicklog-inject-retire:flow:测试绑定FR-04
  tests: test/knowledge-quicklog.test.mjs「用例面收缩后其余绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-quicklog-inject-retire
  status: active

## FR-core-engine-267 验收：eval 六探针 GREEN 五面零回归 + lint 绿 + 显式 pathspec 提交
变更：2026-11-02-quicklog-inject-retire
状态：active
摘要：检索零影响
场景正文：
- 场景：检索零影响 — Given quicklog 检索面下线；When 跑 eval；Then 五面指标逐位一致（quicklog 面本就不在 eval 面）
全文：.sillyspec/changes/archive/2026-11-02-quicklog-inject-retire/requirements.md#FR-05
最近确认：13825bae60785cf4182923729092174238437d59

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-02-quicklog-inject-retire:flow:测试绑定FR-05
  tests: test/knowledge-hotpath-cache.test.mjs | test/knowledge-inject.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-02-quicklog-inject-retire
  status: active

## FR-core-engine-268 围栏内 task-N: 行不计入任务集（tick/进度/下一任务指针均不受影响），真实行翻格字节级不受损（含 CRLF 保留）
变更：2026-11-04-fence-aware-task-rows
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-fence-aware-task-rows/requirements.md#FR-01
最近确认：f86ad32ff24f9a928673e58da5662b04ad77eb0d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-fence-aware-task-rows:flow:测试绑定FR-01
  tests: test/md-fence-task-rows.test.mjs「围栏内任务行不计数且不误翻格」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-fence-aware-task-rows
  status: active

## FR-core-engine-269 未闭合围栏给出告警且 fail-safe（开栏后不计行），不崩溃不误报
变更：2026-11-04-fence-aware-task-rows
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-fence-aware-task-rows/requirements.md#FR-02
最近确认：f86ad32ff24f9a928673e58da5662b04ad77eb0d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-fence-aware-task-rows:flow:测试绑定FR-02
  tests: test/md-fence-task-rows.test.mjs「未闭合围栏 fail-safe 告警与行号」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-fence-aware-task-rows
  status: active

## FR-core-engine-270 新增单测覆盖上述边界，既有回归面全绿
变更：2026-11-04-fence-aware-task-rows
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-fence-aware-task-rows/requirements.md#FR-03
最近确认：f86ad32ff24f9a928673e58da5662b04ad77eb0d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-fence-aware-task-rows:flow:测试绑定FR-03
  tests: test/md-fence-task-rows.test.mjs「CRLF 字节级保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-fence-aware-task-rows
  status: active

## FR-core-engine-271 doctor 新增 injection_budget 维度：扫描 AGENTS/CLAUDE/根 SKILL.md 与 .claude/skills/*/SKILL.md 及模板源，任一超 20000 字节 WARN 并给瘦身指引（超线不 FAIL 收口）
变更：2026-11-04-doctor-injection-budget
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-doctor-injection-budget/requirements.md#FR-01
最近确认：cdcce4ca0a02678854dced87f7bb66f7335250a4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-doctor-injection-budget:flow:测试绑定FR-01
  tests: test/doctor-injection-budget.test.mjs「超线 SKILL.md 报 WARNING 附瘦身指引」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-doctor-injection-budget
  status: active

## FR-core-engine-272 预算内回显最大面与预算（可观测）；非 init 仓跳过不误报
变更：2026-11-04-doctor-injection-budget
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-doctor-injection-budget/requirements.md#FR-02
最近确认：cdcce4ca0a02678854dced87f7bb66f7335250a4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-doctor-injection-budget:flow:测试绑定FR-02
  tests: test/doctor-injection-budget.test.mjs「预算内回显最大面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-doctor-injection-budget
  status: active

## FR-core-engine-273 新增单测覆盖超线/预算内/跳过三态，既有回归面零破坏
变更：2026-11-04-doctor-injection-budget
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-04-doctor-injection-budget/requirements.md#FR-03
最近确认：cdcce4ca0a02678854dced87f7bb66f7335250a4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-04-doctor-injection-budget:flow:测试绑定FR-03
  tests: test/doctor-injection-budget.test.mjs「本仓实跑全预算内」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-04-doctor-injection-budget
  status: active

## FR-core-engine-274 纯裸提交（subject 无变更名括号且无 task-NN token）touch 的文件被剔除出 own 面/冻结面/FR 域路由
变更：2026-11-08-bare-commit-attribution-narrow
状态：active
摘要：主路径（坑② 10-28 实证复现）；Merge 提交
场景正文：
- 场景：主路径（坑② 10-28 实证复现） — Given baseline..HEAD 内存在他侧归档变更的 chore 提交（subject 如 `chore: gen release record`，无变更名括号、
- 场景：Merge 提交 — Given 窗口内有 `Merge branch 'x'` 提交 touch 并行分支文件（无 token 无变更名），When 归属切分，Then 该文件判 foreig
全文：.sillyspec/changes/archive/2026-11-08-bare-commit-attribution-narrow/requirements.md#FR-01
最近确认：f7a44cb911a1b61b99d9cd613ead38d7e02946e3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-bare-commit-attribution-narrow:flow:测试绑定FR-01
  tests: test/commit-attribution-split.test.mjs「① 解析纯函数：标题变更名提取与归属聚合（细分断言）+ ② 混窗集成：纯裸剔除/token 保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-bare-commit-attribution-narrow
  status: active

## FR-core-engine-275 带本变更名或含 task-NN token 的提交 touch 的文件恒 own（fail-closed 不变）
变更：2026-11-08-bare-commit-attribution-narrow
状态：active
摘要：本变更交付提交
场景正文：
- 场景：本变更交付提交 — Given 本变更交付提交 subject 为 `feat(x): 摘要 (task-01/02/03)`（无变更名括号），When 归属切分，Then 其 touch 的
全文：.sillyspec/changes/archive/2026-11-08-bare-commit-attribution-narrow/requirements.md#FR-02
最近确认：f7a44cb911a1b61b99d9cd613ead38d7e02946e3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-bare-commit-attribution-narrow:flow:测试绑定FR-02
  tests: test/commit-attribution-split.test.mjs「② 混窗集成：token 裸提交与具名提交文件保留 own」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-bare-commit-attribution-narrow
  status: active

## FR-core-engine-276 误剔兜底面保持——收口「提交面夹带嫌疑 advisory」不改
变更：2026-11-08-bare-commit-attribution-narrow
状态：active
摘要：用户手动裸提交
场景正文：
- 场景：用户手动裸提交 — Given 用户手动提交了一个本变更交付文件但 subject 无 token 无变更名，When 收口，Then 该文件被判 foreign 剔出冻结面，且提交面对账 a
全文：.sillyspec/changes/archive/2026-11-08-bare-commit-attribution-narrow/requirements.md#FR-03
最近确认：f7a44cb911a1b61b99d9cd613ead38d7e02946e3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-bare-commit-attribution-narrow:flow:测试绑定FR-03
  tests: test/commit-attribution-split.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-bare-commit-attribution-narrow
  status: active

## FR-core-engine-277 既有归因测试面按新口径改写后全绿
变更：2026-11-08-bare-commit-attribution-narrow
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given 判定细分落盘，When 运行上述测试文件，Then 全部用例通过。
全文：.sillyspec/changes/archive/2026-11-08-bare-commit-attribution-narrow/requirements.md#FR-04
最近确认：f7a44cb911a1b61b99d9cd613ead38d7e02946e3

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-08-bare-commit-attribution-narrow:flow:测试绑定FR-04
  tests: test/filter-committed-face.test.mjs | test/foreign-own-priority.test.mjs「归因消费面回归」 | test/hunk-gate-commit-attribution.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-08-bare-commit-attribution-narrow
  status: active

## FR-core-engine-278 flow done/complete/change-delete 终态同步不再内联等待:写 pending marker+转后台,命令秒级收尾,exit code 不因终态推送未确认置 1
变更：2026-11-09-terminal-sync-background
状态：active
摘要：终态转后台秒回
场景正文：
- 场景：终态转后台秒回 — Given 平台已连接且本地 DB 该变更为 archived，When flow done 调用终态强校验且后台通道 spawn 成功，Then 命令不等待推送完成即返回
全文：.sillyspec/changes/archive/2026-11-09-terminal-sync-background/requirements.md#FR-01
最近确认：b25433622f64beed7d0cd99ffa7e485beab6375b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-terminal-sync-background:flow:测试绑定FR-01
  tests: test/terminal-sync-strict.test.mjs「终态+后台可用→pending marker+delegated background+不置 exitCode」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-terminal-sync-background
  status: active

## FR-core-engine-279 SILLYSPEC_SYNC_BG=0 逃生阀保留内联强校验旧行为;后台 spawn 异常降级内联
变更：2026-11-09-terminal-sync-background
状态：active
摘要：逃生阀与降级
场景正文：
- 场景：逃生阀与降级 — Given `SILLYSPEC_SYNC_BG=0` 且终态推送通道失败，When 终态强校验执行，Then 行为与改造前完全一致（🚨 + 自救命令 + exitCod
全文：.sillyspec/changes/archive/2026-11-09-terminal-sync-background/requirements.md#FR-02
最近确认：b25433622f64beed7d0cd99ffa7e485beab6375b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-terminal-sync-background:flow:测试绑定FR-02
  tests: test/terminal-sync-strict.test.mjs「SYNC_BG=0 内联旧语义回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-terminal-sync-background
  status: active

## FR-core-engine-280 bg 子进程轮后对 pending marker 补推并按 sync treeOk 写 ok/failed;pending 超 10min 无更新按失败补报
变更：2026-11-09-terminal-sync-background
状态：active
摘要：后台收敛与悬挂自愈
场景正文：
- 场景：后台收敛与悬挂自愈 — Given 存在 pending marker 且 bg 子进程完成主轮同步，When 子进程收敛扫描执行，Then marker 按真实推送结果写 ok/failed；G
全文：.sillyspec/changes/archive/2026-11-09-terminal-sync-background/requirements.md#FR-03
最近确认：b25433622f64beed7d0cd99ffa7e485beab6375b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-terminal-sync-background:flow:测试绑定FR-03
  tests: test/final-sync-marker.test.mjs「bg 收敛按 treeOk 写 ok/failed」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-terminal-sync-background
  status: active

## FR-core-engine-281 下一条命令扫 marker:ok 静默清理;failed/超时 pending 打横幅+自救命令
变更：2026-11-09-terminal-sync-background
状态：active
摘要：补报消费
场景正文：
- 场景：补报消费 — 
全文：.sillyspec/changes/archive/2026-11-09-terminal-sync-background/requirements.md#FR-04
最近确认：b25433622f64beed7d0cd99ffa7e485beab6375b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-terminal-sync-background:flow:测试绑定FR-04
  tests: test/final-sync-marker.test.mjs「ok 静默清理/failed 横幅+自救命令+清理」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-terminal-sync-background
  status: active

## FR-core-engine-282 sillyspec 仓全量测试绿
变更：2026-11-09-terminal-sync-background
状态：active
摘要：全量回归门
场景正文：
- 场景：全量回归门 — Given 改造合入后，When 跑 sillyspec 仓全量测试，Then 退出码 0 零失败。
全文：.sillyspec/changes/archive/2026-11-09-terminal-sync-background/requirements.md#FR-05
最近确认：b25433622f64beed7d0cd99ffa7e485beab6375b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-terminal-sync-background:flow:测试绑定FR-05
  tests: test/run-tests.mjs「sillyspec 全量 node --test 全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-terminal-sync-background
  status: active

## FR-core-engine-283 flow done 终态输出携带归档落库状态：已落库 → 成功行注明；未落库 → 输出末尾（最终可见行）高亮 🚨 与待执行 commit 命令（幂等 pathspec），退出码保持 0（exit≠0 语义已被测试门/收口失败占用，防 fail-closed 消费者误判）
变更：2026-11-09-archive-landing-visibility
状态：active
摘要：主路径（未落库 → 尾部高亮）；已落库
全文：.sillyspec/changes/archive/2026-11-09-archive-landing-visibility/requirements.md#FR-01
最近确认：a2ff988adc92c46be407c9f6d8d4e108b5df424a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-archive-landing-visibility:flow:测试绑定FR-01
  tests: test/archive-landing-epilogue.test.mjs「renderArchiveLandingEpilogue 未落库态尾部含 🚨 与命令、落库态单行确认」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-archive-landing-visibility
  status: active

## FR-core-engine-284 doctor 新增「归档提交残留」检查项：暂存区存在指向 changes/<名>/ 或 changes/archive/<名>/ 的条目且该变更未落 HEAD 树 → WARNING + 修复命令建议（只读 advisory，复用 archiveLandedInHeadTree 判定）
变更：2026-11-09-archive-landing-visibility
状态：active
摘要：主路径（残留命中）；干净/非仓
全文：.sillyspec/changes/archive/2026-11-09-archive-landing-visibility/requirements.md#FR-02
最近确认：a2ff988adc92c46be407c9f6d8d4e108b5df424a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-archive-landing-visibility:flow:测试绑定FR-02
  tests: test/archive-landing-epilogue.test.mjs「detectArchiveCommitResidue 残留命中 WARNING/干净 PASSED/非仓 skipped」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-archive-landing-visibility
  status: active

## FR-core-engine-285 新增测试：终态渲染（落库/未落库两态）与 doctor 检查（残留命中/干净/非仓跳过）；既有 archive-commit-suggest-race 回归全绿
变更：2026-11-09-archive-landing-visibility
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-09-archive-landing-visibility/requirements.md#FR-03
最近确认：a2ff988adc92c46be407c9f6d8d4e108b5df424a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-09-archive-landing-visibility:flow:测试绑定FR-03
  tests: test/archive-commit-suggest-race.test.mjs「既有竞态回归全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-09-archive-landing-visibility
  status: active

## FR-core-engine-286 变更枢纽模块某导出符号时，仅引用模块其他未触达导出的依赖测试不再入 import 依赖回归面
变更：2026-11-11-deps-hub-symbol-narrow
状态：active
摘要：枢纽收敛主路径
全文：.sillyspec/changes/archive/2026-11-11-deps-hub-symbol-narrow/requirements.md#FR-01
最近确认：5bfa52450e168cf326f7037243bfab23133dfd96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-deps-hub-symbol-narrow:flow:测试绑定FR-01
  tests: test/deps-symbol-narrow.test.mjs「枢纽收敛主路径：未触达符号依赖出面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-deps-hub-symbol-narrow
  status: active

## FR-core-engine-287 引用触达符号的依赖测试（命名 import/解构）照常入面
变更：2026-11-11-deps-hub-symbol-narrow
状态：active
摘要：触达符号引用保持
全文：.sillyspec/changes/archive/2026-11-11-deps-hub-symbol-narrow/requirements.md#FR-02
最近确认：5bfa52450e168cf326f7037243bfab23133dfd96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-deps-hub-symbol-narrow:flow:测试绑定FR-02
  tests: test/deps-symbol-narrow.test.mjs「触达符号命名导入/require 解构保持入面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-deps-hub-symbol-narrow
  status: active

## FR-core-engine-288 无法判定引用形态（star import/动态 import/别名/解析失败）时 fail-open 回落模块路径匹配（多跑侧不漏）
变更：2026-11-11-deps-hub-symbol-narrow
状态：active
摘要：fail-open 三态
全文：.sillyspec/changes/archive/2026-11-11-deps-hub-symbol-narrow/requirements.md#FR-03
最近确认：5bfa52450e168cf326f7037243bfab23133dfd96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-deps-hub-symbol-narrow:flow:测试绑定FR-03
  tests: test/deps-symbol-narrow.test.mjs「fail-open：default/动态/无 import 语句三态保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-deps-hub-symbol-narrow
  status: active

## FR-core-engine-289 无符号信息（不可提取/未传 diff）时行为与现状逐字一致，既有测试面推断零回归
变更：2026-11-11-deps-hub-symbol-narrow
状态：active
摘要：参数缺省零回归
全文：.sillyspec/changes/archive/2026-11-11-deps-hub-symbol-narrow/requirements.md#FR-04
最近确认：5bfa52450e168cf326f7037243bfab23133dfd96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-deps-hub-symbol-narrow:flow:测试绑定FR-04
  tests: test/deps-cwd-prefix.test.mjs | test/deps-symbol-narrow.test.mjs「无符号参数与现状逐字一致」 | test/dynamic-deps-comment-edge.test.mjs | test/dynamic-test-inference.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-deps-hub-symbol-narrow
  status: active

## FR-core-engine-290 新增符号提取与收敛判定的纯函数测试跑绿
变更：2026-11-11-deps-hub-symbol-narrow
状态：active
摘要：纯函数边界覆盖
全文：.sillyspec/changes/archive/2026-11-11-deps-hub-symbol-narrow/requirements.md#FR-05
最近确认：5bfa52450e168cf326f7037243bfab23133dfd96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-11-deps-hub-symbol-narrow:flow:测试绑定FR-05
  tests: test/deps-symbol-narrow.test.mjs「extractTouchedExports span×hunk」 | test/deps-symbol-narrow.test.mjs「namedImportEvidence 三态与别名」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-11-deps-hub-symbol-narrow
  status: active

## FR-core-engine-291 writeVerifyFacts 落盘前，若变更目录 verify-result.md 存在，则从 md 重解析并刷新 handover / dbScriptDeclarations / matrixPartialRows 三段（md 为真相源）
变更：2026-11-12-verify-probes-md-facts-refresh
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 变更目录有 verify-result.md（含两行移交项表格）；When 跑 `sillyspec verify-probes --change X`；Then facts.handover.count = 2 且各行 type/severity 正确；md 清空后重跑 → count 归零
全文：.sillyspec/changes/archive/2026-11-12-verify-probes-md-facts-refresh/requirements.md#FR-01
最近确认：53bcb058b7cb3d575eaba9b1b43db1da376f0124

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-12-verify-probes-md-facts-refresh:flow:测试绑定FR-01
  tests: test/verify-facts-v2.test.mjs「writeVerifyFacts md 派生段刷新：verify-result.md 在场时重解析 handover 等三段，缺场时不产段」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-12-verify-probes-md-facts-refresh
  status: active

## FR-core-engine-292 verify-result.md 不存在时行为与现状完全一致（不产新段）
变更：2026-11-12-verify-probes-md-facts-refresh
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 变更目录无 verify-result.md（未 --init 过）；When 跑 verify-probes 命令；Then facts 中无 handover 字段（与改动前一致）
全文：.sillyspec/changes/archive/2026-11-12-verify-probes-md-facts-refresh/requirements.md#FR-02
最近确认：53bcb058b7cb3d575eaba9b1b43db1da376f0124

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-12-verify-probes-md-facts-refresh:flow:测试绑定FR-02
  tests: test/verify-facts-v2.test.mjs「writeVerifyFacts md 派生段刷新：verify-result.md 在场时重解析 handover 等三段，缺场时不产段」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-12-verify-probes-md-facts-refresh
  status: active

## FR-core-engine-293 conclusion 段维持现状（解析器在 stage-contract，分层单向不引入反向 import）
变更：2026-11-12-verify-probes-md-facts-refresh
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given 任意调用路径；When writeVerifyFacts 落盘；Then facts.conclusion 仅来自 prev 保留或 backfill，本命令不解析结论枚举
全文：.sillyspec/changes/archive/2026-11-12-verify-probes-md-facts-refresh/requirements.md#FR-03
最近确认：53bcb058b7cb3d575eaba9b1b43db1da376f0124

## FR-core-engine-294 新增测试覆盖：md 含移交项表格时重跑命令后 facts.handover 反映 md 内容
变更：2026-11-12-verify-probes-md-facts-refresh
状态：active
摘要：主路径
场景正文：
- 场景：主路径 — Given test/verify-facts-v2.test.mjs 新用例「writeVerifyFacts md 派生段刷新」；When `node --test test/verify-facts-v2.test.mjs` 执行；Then 三分支断言（在场解析 / 缺场不产段 / 清空归零）全部通过
全文：.sillyspec/changes/archive/2026-11-12-verify-probes-md-facts-refresh/requirements.md#FR-04
最近确认：53bcb058b7cb3d575eaba9b1b43db1da376f0124

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-12-verify-probes-md-facts-refresh:flow:测试绑定FR-04
  tests: test/verify-facts-v2.test.mjs「writeVerifyFacts md 派生段刷新：verify-result.md 在场时重解析 handover 等三段，缺场时不产段」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-12-verify-probes-md-facts-refresh
  status: active

## FR-core-engine-295 src/verify-probes.js 既有用例候选行有展示帽（前 5 + 「…共 N 个」折叠），单行不超过约 1KB
变更：2026-11-13-probe7-existing-tests-cap
状态：active
摘要：332 项候选；≤5 项候选
全文：.sillyspec/changes/archive/2026-11-13-probe7-existing-tests-cap/requirements.md#FR-01
最近确认：06236b4defccc512597eb3aaf97d8ef97fc0b7e0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-probe7-existing-tests-cap:flow:测试绑定FR-01
  tests: test/pitfall-probe7-noise.test.mjs「既有用例候选行展示帽：前 5 + 共 N 个折叠」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-probe7-existing-tests-cap
  status: active

## FR-core-engine-296 同一变更内多张无归属卡共享同一候选集时，第二张起折叠为「同上（见 task-XX）」不再重复全量
变更：2026-11-13-probe7-existing-tests-cap
状态：active
摘要：两卡共享同一候选集
全文：.sillyspec/changes/archive/2026-11-13-probe7-existing-tests-cap/requirements.md#FR-02
最近确认：06236b4defccc512597eb3aaf97d8ef97fc0b7e0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-probe7-existing-tests-cap:flow:测试绑定FR-02
  tests: test/pitfall-probe7-noise.test.mjs「相邻无归属卡共享候选集折叠为同上」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-probe7-existing-tests-cap
  status: active

## FR-core-engine-297 全量候选写入 verify-facts.json，兑现代码注释承诺
变更：2026-11-13-probe7-existing-tests-cap
状态：active
摘要：探针带 probe7 结果；存量调用方无 probe7
全文：.sillyspec/changes/archive/2026-11-13-probe7-existing-tests-cap/requirements.md#FR-03
最近确认：06236b4defccc512597eb3aaf97d8ef97fc0b7e0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-probe7-existing-tests-cap:flow:测试绑定FR-03
  tests: test/pitfall-probe7-noise.test.mjs「buildVerifyFacts 落 probe7ExistingTests 全量、缺省零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-probe7-existing-tests-cap
  status: active

## FR-core-engine-298 新增测试覆盖上述三条行为，相关测试面绿，既有 verify 相关测试无回归
变更：2026-11-13-probe7-existing-tests-cap
状态：active
摘要：回归面
全文：.sillyspec/changes/archive/2026-11-13-probe7-existing-tests-cap/requirements.md#FR-04
最近确认：06236b4defccc512597eb3aaf97d8ef97fc0b7e0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-13-probe7-existing-tests-cap:flow:测试绑定FR-04
  tests: test/pitfall-probe7-noise.test.mjs「既有用例候选行展示帽：前 5 + 共 N 个折叠」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-13-probe7-existing-tests-cap
  status: active

## FR-core-engine-299 方括号字面路径（含 [id] / [...slug]）在主仓或 worktree 真实存在时，按具体文件扫描，TODO/FIXME 可被命中
变更：2026-11-23-probe1-bracket-path-blind
状态：active
摘要：主仓字面路径；worktree 字面路径
场景正文：
- 场景：主仓字面路径 — Given design 清单含 `src/app/[id]/page.js`，且主仓该文件存在并含 `// TODO: 接线`；When 运行探针 1；Then `matches` 含该路径的命中项，`globEntries` 不含该路径
- 场景：worktree 字面路径 — Given 主仓无该文件、worktree 有且含 TODO；When 运行探针 1；Then 命中来自 worktree 版本且 `worktreeHits` 递增
全文：.sillyspec/changes/archive/2026-11-23-probe1-bracket-path-blind/requirements.md#FR-01
最近确认：526c3adae96fd8de73804c7b83eae41a633d5ab4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-probe1-bracket-path-blind:flow:测试绑定FR-01
  tests: test/verify-probes.test.mjs「探针1 方括号字面路径按具体文件扫描并命中 TODO」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-probe1-bracket-path-blind
  status: active

## FR-core-engine-300 真 glob 路径（含 * 或 ? 通配）仍归入 globEntries，不误扫
变更：2026-11-23-probe1-bracket-path-blind
状态：active
摘要：通配路径
场景正文：
- 场景：通配路径 — Given design 清单含 `src/**/*.js`；When 运行探针 1；Then `globEntries` 含 `src/**/*.js`，`matches` 不含该路径
全文：.sillyspec/changes/archive/2026-11-23-probe1-bracket-path-blind/requirements.md#FR-02
最近确认：526c3adae96fd8de73804c7b83eae41a633d5ab4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-probe1-bracket-path-blind:flow:测试绑定FR-02
  tests: test/verify-probes.test.mjs「探针1 真 glob 路径归入 globEntries 不误扫」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-probe1-bracket-path-blind
  status: active

## FR-core-engine-301 glob 项或跳过项非空且命中为空时，报告不再输出「✅ 无 TODO/FIXME/尚未实现 标记命中」，改为显式 ⚠️ 说明结论不完整
变更：2026-11-23-probe1-bracket-path-blind
状态：active
摘要：有未扫描面；全干净
场景正文：
- 场景：有未扫描面 — Given 探针 1 零命中、存在 1 个 glob 项；When 渲染报告；Then 报告不含「✅ 无 TODO/FIXME/尚未实现 标记命中」，含「结论不完整」的 ⚠️ 行
- 场景：全干净 — Given 零命中且无 glob / 跳过项；When 渲染报告；Then 报告含原 ✅ 全清结论
全文：.sillyspec/changes/archive/2026-11-23-probe1-bracket-path-blind/requirements.md#FR-03
最近确认：526c3adae96fd8de73804c7b83eae41a633d5ab4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-probe1-bracket-path-blind:flow:测试绑定FR-03
  tests: test/verify-probes.test.mjs「探针1 存在未扫描面时报告不输出全清结论」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-probe1-bracket-path-blind
  status: active

## FR-core-engine-302 新增回归测试覆盖方括号字面路径命中、真 glob 不入扫描、报告措辞三态，相关测试全绿
变更：2026-11-23-probe1-bracket-path-blind
状态：active
摘要：测试面
场景正文：
- 场景：测试面 — Given 上述实现完成；When 运行 `node test/verify-probes.test.mjs`；Then 全绿且新增断言覆盖三类路径
全文：.sillyspec/changes/archive/2026-11-23-probe1-bracket-path-blind/requirements.md#FR-04
最近确认：526c3adae96fd8de73804c7b83eae41a633d5ab4

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-23-probe1-bracket-path-blind:flow:测试绑定FR-04
  tests: test/verify-probes.test.mjs「探针 1 三态回归整文件全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-23-probe1-bracket-path-blind
  status: active

## FR-core-engine-303 提交正文中的变更名与 task token 参与归属解析：标题无名、正文含 (<变更名> task-NN) 的提交，其文件经 filterCommittedFace 保留进冻结面
变更：2026-11-25-freeze-face-body-attribution-and-review-base-fallback
状态：active
摘要：正文 footer 归属；正文无名字仍保守
全文：.sillyspec/changes/archive/2026-11-25-freeze-face-body-attribution-and-review-base-fallback/requirements.md#FR-01
最近确认：5c6285ea105e36cbb48dca14e405c6c9703ddd7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback:flow:测试绑定FR-01
  tests: test/commit-attribution-split.test.mjs「正文 footer 的变更名/task token 参与归属（真实 git 仓 + filterCommittedFace）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback
  status: active

## FR-core-engine-304 新增先红后绿复现测试：同一提交旧实现判 foreign / 新实现判 own（parseCommitLog 带回 body）
变更：2026-11-25-freeze-face-body-attribution-and-review-base-fallback
状态：active
摘要：先红后绿
全文：.sillyspec/changes/archive/2026-11-25-freeze-face-body-attribution-and-review-base-fallback/requirements.md#FR-02
最近确认：5c6285ea105e36cbb48dca14e405c6c9703ddd7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback:flow:测试绑定FR-02
  tests: test/commit-attribution-split.test.mjs「先红后绿：标题无名正文带 footer 的提交判 own（parseCommitLog 返回 body）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback
  status: active

## FR-core-engine-305 writeTaskReview 无 worktree meta 时回退 flow-state.yaml 的 baseline_commit 作 base、HEAD 作 head，并按 base..HEAD 自动算 changedFiles
变更：2026-11-25-freeze-face-body-attribution-and-review-base-fallback
状态：active
摘要：worktree 已清理
全文：.sillyspec/changes/archive/2026-11-25-freeze-face-body-attribution-and-review-base-fallback/requirements.md#FR-03
最近确认：5c6285ea105e36cbb48dca14e405c6c9703ddd7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback:flow:测试绑定FR-03
  tests: test/review-write.test.mjs「无 meta 回退 flow-state baseline：base/head/changedFiles 自动代算」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback
  status: active

## FR-core-engine-306 仅给 --changed-files 时不再强制 base/head（两者缺省回退 HEAD 并给出警告）
变更：2026-11-25-freeze-face-body-attribution-and-review-base-fallback
状态：active
摘要：仅 changed-files
全文：.sillyspec/changes/archive/2026-11-25-freeze-face-body-attribution-and-review-base-fallback/requirements.md#FR-04
最近确认：5c6285ea105e36cbb48dca14e405c6c9703ddd7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback:flow:测试绑定FR-04
  tests: test/review-write.test.mjs「仅 --changed-files：base/head 回退 HEAD 并警告」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback
  status: active

## FR-core-engine-307 变更测试面绿、lint 通过
变更：2026-11-25-freeze-face-body-attribution-and-review-base-fallback
状态：active
摘要：收口实测
全文：.sillyspec/changes/archive/2026-11-25-freeze-face-body-attribution-and-review-base-fallback/requirements.md#FR-05
最近确认：5c6285ea105e36cbb48dca14e405c6c9703ddd7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback:flow:测试绑定FR-05
  tests: test/commit-attribution-split.test.mjs | test/review-write.test.mjs「全量」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-25-freeze-face-body-attribution-and-review-base-fallback
  status: active

## FR-core-engine-308 FR-<含下划线域>-NNN 绑定行归档提升不再被拒：FR-tool_gateway-001 形态过 ANCHOR_RE 校验并成功 upsert 进 knowledge/fr/ 机器子块（测试先行红转绿）
变更：2026-11-26-fr-anchor-underscore-domain-align
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-26-fr-anchor-underscore-domain-align/requirements.md#FR-01
最近确认：7cf8089430dc3b19b71d32b80561ba51db7f9445

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-26-fr-anchor-underscore-domain-align:flow:测试绑定FR-01
  tests: test/fr-anchor-underscore.test.mjs「ANCHOR_RE 与 normalizeRow 接受含下划线域锚，upsertFrBindings 成功写入机器子块」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-26-fr-anchor-underscore-domain-align
  status: active

## FR-core-engine-309 对齐后词表两侧同源：FR_SECTION_RE / FR_GLOBAL_ID_RE / frEntryExists 标题扫描 / knowledge-graph FR 节解析均接受含下划线域，知识文件重读不丢带下划线的 FR 节
变更：2026-11-26-fr-anchor-underscore-domain-align
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-26-fr-anchor-underscore-domain-align/requirements.md#FR-02
最近确认：7cf8089430dc3b19b71d32b80561ba51db7f9445

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-26-fr-anchor-underscore-domain-align:flow:测试绑定FR-02
  tests: test/fr-anchor-underscore.test.mjs「FR_SECTION_RE/FR_GLOBAL_ID_RE/标题扫描/knowledge-graph 解析含下划线域节头，重读不丢节」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-26-fr-anchor-underscore-domain-align
  status: active

## FR-core-engine-310 既有不带下划线域与 ql- 形态零回归（既有相关测试全绿）
变更：2026-11-26-fr-anchor-underscore-domain-align
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-11-26-fr-anchor-underscore-domain-align/requirements.md#FR-03
最近确认：7cf8089430dc3b19b71d32b80561ba51db7f9445

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-26-fr-anchor-underscore-domain-align:flow:测试绑定FR-03
  tests: test/fr-anchor-underscore.test.mjs「既有形态零回归：连字符域/FR-NN/ql/null 照常，既有非法形态仍拒」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-26-fr-anchor-underscore-domain-align
  status: active

## FR-core-engine-311 src/test-bindings.js 删除 promoteTraceFromMatrix 导出（函数体+注释），全仓 src 零引用
变更：2026-11-29-verify-deadcode-cleanup
状态：active
摘要：函数体与注释整体删除；共享 helper 不连坐（回归）
全文：.sillyspec/changes/archive/2026-11-29-verify-deadcode-cleanup/requirements.md#FR-01
最近确认：6a0e0892e4eaaec558f4be76f2979e3354815825

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-deadcode-cleanup:flow:测试绑定FR-01
  tests: test/test-bindings.test.mjs「B1/B2/B4 非 B3 用例通过（共享 helper 不连坐）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-deadcode-cleanup
  status: active

## FR-core-engine-312 test/test-bindings.test.mjs 删除 promoteTraceFromMatrix 的 import 与 B3 用例（其余用例不动），跑绿
变更：2026-11-29-verify-deadcode-cleanup
状态：active
摘要：B3 用例删除、其余保留
全文：.sillyspec/changes/archive/2026-11-29-verify-deadcode-cleanup/requirements.md#FR-02
最近确认：6a0e0892e4eaaec558f4be76f2979e3354815825

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-deadcode-cleanup:flow:测试绑定FR-02
  tests: test/test-bindings.test.mjs「删除 B3 用例后文件跑绿、剩余用例数 = 原−1」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-deadcode-cleanup
  status: active

## FR-core-engine-313 templates/prompts/verify-probes.md 删除，全仓无 {{include: verify-probes}} 与脚本读取引用
变更：2026-11-29-verify-deadcode-cleanup
状态：active
摘要：死模板删除且无悬空引用
全文：.sillyspec/changes/archive/2026-11-29-verify-deadcode-cleanup/requirements.md#FR-03
最近确认：6a0e0892e4eaaec558f4be76f2979e3354815825

## FR-core-engine-314 test/test-bindings.test.mjs 与相关测试跑绿，无 dangling import
变更：2026-11-29-verify-deadcode-cleanup
状态：active
摘要：全绿且无悬空 import
全文：.sillyspec/changes/archive/2026-11-29-verify-deadcode-cleanup/requirements.md#FR-04
最近确认：6a0e0892e4eaaec558f4be76f2979e3354815825

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-29-verify-deadcode-cleanup:flow:测试绑定FR-04
  tests: test/test-bindings.test.mjs「全文件跑绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-29-verify-deadcode-cleanup
  status: active

## FR-core-engine-315 buildDepsBatches 接收 specBase 并由 runModuleSubset 与 trace 残差链路透传
变更：2026-11-30-deps-batches-runner-flags-wire
状态：active
摘要：runModuleSubset 动态子集
场景正文：
- 场景：runModuleSubset 动态子集 — Given 变更依赖面非空且 local.yaml 配置 `runner_flags`；When runModuleSubset 组卷依赖批；Then 依赖批命令携带对应 flags（js 置于文件参数之前，py 追加于命令尾）
全文：.sillyspec/changes/archive/2026-11-30-deps-batches-runner-flags-wire/requirements.md#FR-01
最近确认：c119072c7585956dcd9b79d4bf358c6e3df42579

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-deps-batches-runner-flags-wire:flow:测试绑定FR-01
  tests: test/deps-batches-runner-flags.test.mjs「js 批命令含 runner_flags」 | test/deps-batches-runner-flags.test.mjs「py 批命令含 runner_flags」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-deps-batches-runner-flags-wire
  status: active

## FR-core-engine-316 直测：临时 local.yaml 配 runner_flags 时 js/py 批命令含对应 flags；未配置时零回归
变更：2026-11-30-deps-batches-runner-flags-wire
状态：active
摘要：js 与 py 两类别
场景正文：
- 场景：js 与 py 两类别 — When 以 js 测试文件与 py 测试文件调用 buildDepsBatches；Then js 批命令含 `--test-concurrency=1`（文件参数前）、py 批命令含 `-n auto`
全文：.sillyspec/changes/archive/2026-11-30-deps-batches-runner-flags-wire/requirements.md#FR-02
最近确认：c119072c7585956dcd9b79d4bf358c6e3df42579

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-deps-batches-runner-flags-wire:flow:测试绑定FR-02
  tests: test/deps-batches-runner-flags.test.mjs「未配置零注入零回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-deps-batches-runner-flags-wire
  status: active

## FR-core-engine-317 新增回归测试并跑绿，与既有 runner-flags 测试同面
变更：2026-11-30-deps-batches-runner-flags-wire
状态：active
摘要：回归面
场景正文：
- 场景：回归面 — Given 新测试文件 deps-batches-runner-flags.test.mjs；When 运行该文件与 runner-flags-generic；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-deps-batches-runner-flags-wire/requirements.md#FR-03
最近确认：c119072c7585956dcd9b79d4bf358c6e3df42579

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-deps-batches-runner-flags-wire:flow:测试绑定FR-03
  tests: test/deps-batches-runner-flags.test.mjs「三态回归全绿」 | test/runner-flags-generic.test.mjs「runner_flags 解析既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-deps-batches-runner-flags-wire
  status: active

## FR-core-engine-318 全历史一次 git log 索引（%x1e/%x1f 分隔）并按变更名分桶，进程内按 refs 指纹缓存
变更：2026-11-30-fr-index-history-batch
状态：active
摘要：多变更分桶；新提交失效重取
场景正文：
- 场景：多变更分桶 — Given 仓内两次提交分别点名变更 A/B、一次匿名提交；When 分别以 A/B/不存在变更名取覆盖面；Then A/B 各自只拿到本变更提交的文件集合，不存在变更名为空
- 场景：新提交失效重取 — Given 已取过变更 C 的覆盖面（索引已缓存）；When 仓内新增一条点名 C 的提交后再次取用；Then 覆盖面包含新提交的文件（缓存按 refs 指纹失效重建）
全文：.sillyspec/changes/archive/2026-11-30-fr-index-history-batch/requirements.md#FR-01
最近确认：85266f096db15979eec692e082e489f12f25de3c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-fr-index-history-batch:flow:测试绑定FR-01
  tests: test/fr-index-history-batch.test.mjs「一次索引按变更名分桶：多变更互不串台，无匹配为空」 | test/fr-index-history-batch.test.mjs「新提交后指纹失效重取（缓存不陈旧）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-fr-index-history-batch
  status: active

## FR-core-engine-319 源1/2 已有覆盖文件时跳过 git；索引失败 fail-soft 为空
变更：2026-11-30-fr-index-history-batch
状态：active
摘要：design 交付表在场
场景正文：
- 场景：design 交付表在场 — Given 归档目录 design.md 含交付表、历史提交还触及额外文件；When 取用该变更覆盖面；Then 返回值只含设计交付表文件（不并入历史面）
全文：.sillyspec/changes/archive/2026-11-30-fr-index-history-batch/requirements.md#FR-02
最近确认：85266f096db15979eec692e082e489f12f25de3c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-fr-index-history-batch:flow:测试绑定FR-02
  tests: test/fr-index-history-batch.test.mjs「源1（design 交付表）在场时短路，不并入历史面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-fr-index-history-batch
  status: active

## FR-core-engine-320 新增回归：多变更分桶 / 无匹配为空 / git 新提交后缓存失效重取
变更：2026-11-30-fr-index-history-batch
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/fr-index-history-batch.test.mjs；When 运行该测试与 fr-regress-cap-drop 既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-fr-index-history-batch/requirements.md#FR-03
最近确认：85266f096db15979eec692e082e489f12f25de3c

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-fr-index-history-batch:flow:测试绑定FR-03
  tests: test/fr-index-history-batch.test.mjs「多变更分桶 / 短路 / 失效三态全绿」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-fr-index-history-batch
  status: active

## FR-core-engine-321 一次 diff anchor..HEAD + 一次 diff HEAD 按 diff --git 头切分；ls-files 一次兜底
变更：2026-11-30-deps-symbol-batch-diff
状态：active
摘要：脏面多文件
场景正文：
- 场景：脏面多文件 — Given 两个源文件均有未提交内容变化；When collectTouchedExportSymbols；Then 子进程调用数 ≤3 且两文件符号均正确抽取
全文：.sillyspec/changes/archive/2026-11-30-deps-symbol-batch-diff/requirements.md#FR-01
最近确认：cae143a882f90399ea3309fee03ad0661df571f9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-deps-symbol-batch-diff:flow:测试绑定FR-01
  tests: test/deps-symbol-batch-diff.test.mjs「脏面两文件：一次 diff HEAD 完成（子进程 ≤3），符号正确」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-deps-symbol-batch-diff
  status: active

## FR-core-engine-322 子进程调用数从 2N~3N 降到 ≤3（gitFn 计数断言）
变更：2026-11-30-deps-symbol-batch-diff
状态：active
摘要：anchor 提交面
场景正文：
- 场景：anchor 提交面 — Given flow-state baseline_commit 在场且两文件提交面有改动；When collectTouchedExportSymbols；Then 调用数 ≤3 且提交面改动符号正确抽取
全文：.sillyspec/changes/archive/2026-11-30-deps-symbol-batch-diff/requirements.md#FR-02
最近确认：cae143a882f90399ea3309fee03ad0661df571f9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-deps-symbol-batch-diff:flow:测试绑定FR-02
  tests: test/deps-symbol-batch-diff.test.mjs「anchor 提交面：diff anchor..HEAD 批量切分，符号正确且调用数 ≤3」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-deps-symbol-batch-diff
  status: active

## FR-core-engine-323 新增回归覆盖符号抽取正确性与调用数，既有依赖收窄测试面全绿
变更：2026-11-30-deps-symbol-batch-diff
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/deps-symbol-batch-diff.test.mjs；When 运行该测试与 deps-symbol-narrow 既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-deps-symbol-batch-diff/requirements.md#FR-03
最近确认：cae143a882f90399ea3309fee03ad0661df571f9

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-deps-symbol-batch-diff:flow:测试绑定FR-03
  tests: test/deps-symbol-batch-diff.test.mjs「未跟踪新文件：ls-files 兜底后全文件符号（一次调用）」 | test/deps-symbol-narrow.test.mjs「既有收窄面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-deps-symbol-batch-diff
  status: active

## FR-core-engine-324 新增 readEntryBindingsFromText（条目切片解析），readFrBindings 复用之
变更：2026-11-30-bindings-from-text
状态：active
摘要：切片解析
场景正文：
- 场景：切片解析 — Given 域文件文本含 FR-x-1 绑定块与无绑定块的 FR-x-2；When readEntryBindingsFromText 分别取 FR-x-1 / FR-x-2 / 不存在 id；Then 分别返回 1 行绑定 / [] / null
全文：.sillyspec/changes/archive/2026-11-30-bindings-from-text/requirements.md#FR-01
最近确认：57df4d8c4768cedc919dbbbe8e72908d0e4984b1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-bindings-from-text:flow:测试绑定FR-01
  tests: test/bindings-from-text.test.mjs「readFrBindings 复用切片实现：与文本切段结果一致」 | test/bindings-from-text.test.mjs「已有文本切段：命中条目返回绑定、缺失返回 null、条目间不串」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-bindings-from-text
  status: active

## FR-core-engine-325 knowledge-digest 循环改从已读 text 取绑定（O(E×D)→O(E)）
变更：2026-11-30-bindings-from-text
状态：active
摘要：digest 消费面
场景正文：
- 场景：digest 消费面 — Given src/knowledge-digest.js；When 检查实现；Then 使用 readEntryBindingsFromText(text, e.id) 且不调用 readFrBindings
全文：.sillyspec/changes/archive/2026-11-30-bindings-from-text/requirements.md#FR-02
最近确认：57df4d8c4768cedc919dbbbe8e72908d0e4984b1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-bindings-from-text:flow:测试绑定FR-02
  tests: test/bindings-from-text.test.mjs「digest 消费面：源码从已读 text 取绑定（不再逐条目 readFrBindings）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-bindings-from-text
  status: active

## FR-core-engine-326 新增回归覆盖切片解析与 digest 源码契约，跑绿绑定相关测试面
变更：2026-11-30-bindings-from-text
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/bindings-from-text.test.mjs；When 运行该测试与 test-bindings 既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-bindings-from-text/requirements.md#FR-03
最近确认：57df4d8c4768cedc919dbbbe8e72908d0e4984b1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-bindings-from-text:flow:测试绑定FR-03
  tests: test/test-bindings.test.mjs「绑定既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-bindings-from-text
  status: active

## FR-core-engine-327 两处字符串 safe_actions 改对象形态；formatDoctorJson 对字符串条目兜底
变更：2026-11-30-doctor-safe-actions
状态：active
摘要：--json 消费
场景正文：
- 场景：--json 消费 — Given 维度 safe_actions 混有字符串与对象；When formatDoctorJson；Then safe_actions 全部为对象且 action 字段可用、无数字键
全文：.sillyspec/changes/archive/2026-11-30-doctor-safe-actions/requirements.md#FR-01
最近确认：f0052214b9e65756a31f8a6655d0fb49ed681f54

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-doctor-safe-actions:flow:测试绑定FR-01
  tests: test/doctor-safe-actions.test.mjs「--json：字符串条目兜底为对象，无字符索引垃圾」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-doctor-safe-actions
  status: active

## FR-core-engine-328 人类摘要正常渲染
变更：2026-11-30-doctor-safe-actions
状态：active
摘要：摘要
场景正文：
- 场景：摘要 — Given 同上夹具；When renderDoctorSummary；Then 文本含命令且无 `🔧 undefined`
全文：.sillyspec/changes/archive/2026-11-30-doctor-safe-actions/requirements.md#FR-02
最近确认：f0052214b9e65756a31f8a6655d0fb49ed681f54

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-doctor-safe-actions:flow:测试绑定FR-02
  tests: test/doctor-safe-actions.test.mjs「人类摘要：action 正常渲染、无 undefined」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-doctor-safe-actions
  status: active

## FR-core-engine-329 新增回归并跑绿 doctor 既有测试面
变更：2026-11-30-doctor-safe-actions
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/doctor-safe-actions.test.mjs；When 运行该测试与 doctor 既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-doctor-safe-actions/requirements.md#FR-03
最近确认：f0052214b9e65756a31f8a6655d0fb49ed681f54

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-doctor-safe-actions:flow:测试绑定FR-03
  tests: test/doctor-align-execute-progress.test.mjs「doctor 既有面」 | test/doctor-safe-actions.test.mjs「源码契约：不再以字符串 push safe_actions」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-doctor-safe-actions
  status: active

## FR-core-engine-330 frCoverageFiles 接受注入 historyIndex；redomain 两处调用共享一次构建并进程内缓存
变更：2026-11-30-redomain-history-index
状态：active
摘要：注入零 spawn
场景正文：
- 场景：注入零 spawn — Given 非 git 目录作为 archiveRoot + 注入索引；When frCoverageFiles；Then 按变更名从注入索引分桶返回文件（不 spawn git）
全文：.sillyspec/changes/archive/2026-11-30-redomain-history-index/requirements.md#FR-01
最近确认：34faa2e12a7c0a4a2e76b9d1a67a1d73963a0573

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-redomain-history-index:flow:测试绑定FR-01
  tests: test/redomain-history-index.test.mjs「注入历史索引：非 git 目录也能取覆盖面（证明未 spawn git）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-redomain-history-index
  status: active

## FR-core-engine-331 redomain 消费面透传
变更：2026-11-30-redomain-history-index
状态：active
摘要：源码契约
场景正文：
- 场景：源码契约 — Given src/redomain-unmapped.js；When 检查实现；Then 两处理 frCoverageFiles 调用均含 historyIndex，且存在一次构建助手
全文：.sillyspec/changes/archive/2026-11-30-redomain-history-index/requirements.md#FR-02
最近确认：34faa2e12a7c0a4a2e76b9d1a67a1d73963a0573

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-redomain-history-index:flow:测试绑定FR-02
  tests: test/redomain-history-index.test.mjs「redomain-unmapped 消费面：两处 frCoverageFiles 均传 historyIndex，且一次构建缓存」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-redomain-history-index
  status: active

## FR-core-engine-332 新增回归并跑绿 redomain 既有测试面
变更：2026-11-30-redomain-history-index
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/redomain-history-index.test.mjs；When 运行该测试与 redomain 既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-redomain-history-index/requirements.md#FR-03
最近确认：34faa2e12a7c0a4a2e76b9d1a67a1d73963a0573

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-redomain-history-index:flow:测试绑定FR-03
  tests: test/redomain-unmapped-bulk.test.mjs「redomain 批量既有面」 | test/redomain.test.mjs「redomain 既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-redomain-history-index
  status: active

## FR-core-engine-333 行号改每文件一次换行扫描 + 二分查询
变更：2026-11-30-endpoint-scan-fixes
状态：active
摘要：大文件
场景正文：
- 场景：大文件 — Given 800KB 内容与 5000 次查询；When makeLineCounter；Then 总耗时 <200ms
全文：.sillyspec/changes/archive/2026-11-30-endpoint-scan-fixes/requirements.md#FR-01
最近确认：5b2f14d5c4d51af28810165f5c29be79ddd26d82

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-endpoint-scan-fixes:flow:测试绑定FR-01
  tests: test/endpoint-scan-fixes.test.mjs「行号计数器：结果正确且大规模查询亚线性（一次扫描）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-endpoint-scan-fixes
  status: active

## FR-core-engine-334 目录排除收窄；.d.ts 按文件名排除
变更：2026-11-30-endpoint-scan-fixes
状态：active
摘要：latest/contest 与声明文件
场景正文：
- 场景：latest/contest 与声明文件 — Given latest/contest 目录含路由、types.d.ts 含伪路由；When scanBackendEndpoints；Then latest/contest 路由被扫到、.d.ts 不产出
全文：.sillyspec/changes/archive/2026-11-30-endpoint-scan-fixes/requirements.md#FR-02
最近确认：5b2f14d5c4d51af28810165f5c29be79ddd26d82

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-endpoint-scan-fixes:flow:测试绑定FR-02
  tests: test/endpoint-scan-fixes.test.mjs | test/endpoint-scan-fixes.test.mjs「目录排除收窄：latest/contest 不再被 /test/i 误排」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-endpoint-scan-fixes
  status: active

## FR-core-engine-335 新增回归覆盖三态并跑绿 endpoint 既有测试面
变更：2026-11-30-endpoint-scan-fixes
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/endpoint-scan-fixes.test.mjs；When 运行该测试与既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-endpoint-scan-fixes/requirements.md#FR-03
最近确认：5b2f14d5c4d51af28810165f5c29be79ddd26d82

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-endpoint-scan-fixes:flow:测试绑定FR-03
  tests: test/endpoint-extractor.test.mjs「endpoint 既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-endpoint-scan-fixes
  status: active

## FR-core-engine-336 临时索引名加 pid+随机段，匿名并发 tick 不互删
变更：2026-11-30-checkpoint-tick-scope
状态：active
摘要：唯一性
场景正文：
- 场景：唯一性 — Given 同会话两次取临时索引路径；When tmpIndexPathFor；Then 两次不同且含 pid
全文：.sillyspec/changes/archive/2026-11-30-checkpoint-tick-scope/requirements.md#FR-01
最近确认：bd17531d1b36f0bc971863aa7f3334896e6f8eb1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-checkpoint-tick-scope:flow:测试绑定FR-01
  tests: test/checkpoint-tick-scope.test.mjs「临时索引名：pid + 随机段，两次不同（并发匿名会话不互删）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-checkpoint-tick-scope
  status: active

## FR-core-engine-337 显式 pathspec（diff HEAD∪untracked，check-ignore 过滤，分块）替代裸 add -A
变更：2026-11-30-checkpoint-tick-scope
状态：active
摘要：快照内容
场景正文：
- 场景：快照内容 — Given 改 a.txt、新增 b.txt、ignored-dir/c.txt；When createCheckpoint；Then 快照含 a.txt+b.txt（2 文件），ignored 不入
全文：.sillyspec/changes/archive/2026-11-30-checkpoint-tick-scope/requirements.md#FR-02
最近确认：bd17531d1b36f0bc971863aa7f3334896e6f8eb1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-checkpoint-tick-scope:flow:测试绑定FR-02
  tests: test/checkpoint-tick-scope.test.mjs「显式 pathspec 快照：改+未跟踪入快照、ignored 排除、源码无裸 add -A」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-checkpoint-tick-scope
  status: active

## FR-core-engine-338 新增回归并跑绿 checkpoint 既有面
变更：2026-11-30-checkpoint-tick-scope
状态：active
摘要：回归
场景正文：
- 场景：回归 — Given test/checkpoint-tick-scope.test.mjs；When 运行该测试与既有面；Then 全绿
全文：.sillyspec/changes/archive/2026-11-30-checkpoint-tick-scope/requirements.md#FR-03
最近确认：bd17531d1b36f0bc971863aa7f3334896e6f8eb1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-11-30-checkpoint-tick-scope:flow:测试绑定FR-03
  tests: test/checkpoint.test.mjs「checkpoint 既有面」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-11-30-checkpoint-tick-scope
  status: active

## FR-core-engine-339 GRAPH_CACHE_TTL_MS 去除（或 0 表示不限），readHotCache 调用 ttlMs 传 0；既有指纹/version 不匹配仍失效
变更：2026-12-02-knowledge-graph-cache-no-ttl
状态：active
摘要：缓存超过 10min 指纹不变仍命中；version 不匹配仍失效重建；指纹不匹配仍失效重建
场景正文：
- 场景：缓存超过 10min 指纹不变仍命中 — Given 已落盘缓存且其 JSON `savedAt` 被改写为 11 分钟前；When 输入面无变化，再次调用 `buildKnowledgeGraph`；Then 返回缓存图（stats 等价），且缓存文件 `savedAt` 保持旧值（命中不重写——重写即重建证据）
- 场景：version 不匹配仍失效重建 — Given 缓存 JSON `version` 被改写为非当前版本号；When 调用 `buildKnowledgeGraph`；Then 全量重建并把缓存文件 `savedAt` 刷新为当前时刻
- 场景：指纹不匹配仍失效重建 — Given 已落盘缓存；When knowledge/decisions 下新增文件（指纹变化）；Then 全量重建（既有 T7 用例，零变化）
全文：.sillyspec/changes/archive/2026-12-02-knowledge-graph-cache-no-ttl/requirements.md#FR-01
最近确认：655ada92b1edd6080b35f907d018deb7e00d33d1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-knowledge-graph-cache-no-ttl:flow:测试绑定FR-01
  tests: test/knowledge-hotpath-cache.test.mjs「T7: 输入面变化 → 指纹失效重建」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-knowledge-graph-cache-no-ttl
  status: active

## FR-core-engine-340 archive 流程末尾（归档写盘后）异步触发一次 knowledge graph summary 刷缓存，失败 fail-soft 不阻断归档
变更：2026-12-02-knowledge-graph-cache-no-ttl
状态：active
摘要：归档成功后触发预构建；预构建 spawn 异常不阻断归档；逃生阀跳过；真子进程冒烟
场景正文：
- 场景：归档成功后触发预构建 — Given 变更目录与 plan.md 在场；When 调用 `runArchiveChain`（注入假 `graphWarmImpl`）；Then 目录搬移成功、unregisterChange 调用一次，且 `graphWarmImpl` 恰被调用一次、参数等于 specBase
- 场景：预构建 spawn 异常不阻断归档 — Given `graphWarmImpl` 抛异常；When 调用 `runArchiveChain`；Then 归档照常成功（源目录已搬走、归档目录就位），不抛出
- 场景：逃生阀跳过 — Given env `SILLYSPEC_GRAPH_WARM_BG=0`；When 调用 `spawnGraphCacheWarm`；Then 返回 `{ status: 'skipped' }` 且 spawnImpl 零调用
- 场景：真子进程冒烟 — Given 临时 specRoot 含最小 knowledge 面、无进程 env 逃生阀、缓存目录为空；When 调用 `spawnGraphCacheWarm`（真实 spawn）；Then 在限时内 `knowledge-graph.warm.json` marker 出现且 `knowledge-graph.json` 缓存落盘，随后 `buil
全文：.sillyspec/changes/archive/2026-12-02-knowledge-graph-cache-no-ttl/requirements.md#FR-02
最近确认：655ada92b1edd6080b35f907d018deb7e00d33d1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-knowledge-graph-cache-no-ttl:flow:测试绑定FR-02
  tests: test/knowledge-graph-warm.test.mjs「真子进程冒烟：marker 落盘 + 缓存落盘 + 后续 build 命中」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-knowledge-graph-cache-no-ttl
  status: active

## FR-core-engine-341 knowledge propose：body 首行为 H1 井号行时不再自动加 H1
变更：2026-12-02-knowledge-graph-cache-no-ttl
状态：active
摘要：--body-file 首行为 H1 → 标题不重复；--body 首行为 H1 → 同款去重；首行为 H2 不算 H1 → 既有自动 H1 保持；首行非标题 → 既有行为零变化
场景正文：
- 场景：--body-file 首行为 H1 → 标题不重复 — Given body 文件首行为 `# 自带标题`；When `cmdPropose --title 自带标题 --body-file <该文件>`；Then 落盘文件中 `# 自带标题` 恰出现一次，且 frontmatter 结束 `---` 后紧跟该行
- 场景：--body 首行为 H1 → 同款去重 — Given `--body "# 标题甲\n正文"`；When `cmdPropose`；Then 落盘文件中 `# 标题甲` 恰出现一次
- 场景：首行为 H2 不算 H1 → 既有自动 H1 保持 — Given `--body "## 小节\n正文"`；When `cmdPropose`；Then 自动 `# ${title}` 行仍在，`## 小节` 原样保留
- 场景：首行非标题 → 既有行为零变化 — Given `--body "正文"`（既有 T1 用例）；When `cmdPropose`；Then 自动 H1 行存在（既有断言不动的回归）
全文：.sillyspec/changes/archive/2026-12-02-knowledge-graph-cache-no-ttl/requirements.md#FR-03
最近确认：655ada92b1edd6080b35f907d018deb7e00d33d1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-knowledge-graph-cache-no-ttl:flow:测试绑定FR-03
  tests: test/knowledge-propose-body-file.test.mjs「T7: --body 首行 H1 → 同款去重；H2 首行与非标题首行既有行为保持」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-knowledge-graph-cache-no-ttl
  status: active

## FR-core-engine-342 既有 knowledge/graph 相关测试零回归；新增「缓存超过 10min 指纹不变仍命中」用例
变更：2026-12-02-knowledge-graph-cache-no-ttl
状态：active
摘要：变更测试面全绿
场景正文：
- 场景：变更测试面全绿 — Given 本变更全部实现落盘；When 跑上述测试文件；Then 全部通过，失败数 0
全文：.sillyspec/changes/archive/2026-12-02-knowledge-graph-cache-no-ttl/requirements.md#FR-04
最近确认：655ada92b1edd6080b35f907d018deb7e00d33d1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-02-knowledge-graph-cache-no-ttl:flow:测试绑定FR-04
  tests: test/knowledge-graph-warm.test.mjs「node:test 全部 pass」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-02-knowledge-graph-cache-no-ttl
  status: active

## FR-core-engine-343 renderDocTrackingEpilogue 的蒸馏面 commit 命令后追加失效检测两行：执行前核对命令（git diff --cached --name-only -- <cells>）+ 报 pathspec did not match 或 nothing to commit 时的释义与闭环核对命令（git log --oneline -1 -- <cells>）；无蒸馏面时输出不变
变更：2026-12-03-closeout-guidance-polish
状态：active
摘要：主路径；无蒸馏面零变化
全文：.sillyspec/changes/archive/2026-12-03-closeout-guidance-polish/requirements.md#FR-01
最近确认：26a1d5a17222abaaf073a13906eeffd04664089b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-closeout-guidance-polish:flow:测试绑定FR-01
  tests: test/flow-epilogue-doc-tracking.test.mjs「FR-01 无蒸馏面输出不变」 | test/flow-epilogue-doc-tracking.test.mjs「FR-01 蒸馏面指引追加失效检测两行」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-closeout-guidance-polish
  status: active

## FR-core-engine-344 task tick 勾选随交付入库命令自动填候选交付面（工作区改动中非 .sillyspec/ 文件，与 deriveFlowDeliverableFace 同口径）并在命令上方标注「候选面——含他侧文件请删」；候选为空时退回现有占位符形态
变更：2026-12-03-closeout-guidance-polish
状态：active
摘要：主路径（有候选）；无候选退回占位符；候选超限；纯函数解析边界
全文：.sillyspec/changes/archive/2026-12-03-closeout-guidance-polish/requirements.md#FR-02
最近确认：26a1d5a17222abaaf073a13906eeffd04664089b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-closeout-guidance-polish:flow:测试绑定FR-02
  tests: test/task-tick.test.mjs「⑧b 候选交付面自动填充与标注」 | test/task-tick.test.mjs「⑧c 无候选退回占位符」 | test/task-tick.test.mjs「⑧d 候选超限退回」 | test/task-tick.test.mjs「⑧e collectCandidateDeliverables 解析边界」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-closeout-guidance-polish
  status: active

## FR-core-engine-345 checkpoint.js 全部 git 调用 timeout ≥30s 且 ETIMEDOUT 重试一次；task tick 对影子存档 skipped 同变更同原因连续第 2 次起不再输出该行（.runtime/state 留计数，原因变化时重新提示一次）
变更：2026-12-03-closeout-guidance-polish
状态：active
摘要：主路径（同因连续 skip）；原因变化重提示；created/noop 重置；git() retryOnTimeout；源码守卫
全文：.sillyspec/changes/archive/2026-12-03-closeout-guidance-polish/requirements.md#FR-03
最近确认：26a1d5a17222abaaf073a13906eeffd04664089b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-closeout-guidance-polish:flow:测试绑定FR-03
  tests: test/git-helper-injection.test.mjs「用例 6 git() retryOnTimeout」 | test/shadow-checkpoint.test.mjs「created 重置计数」 | test/shadow-checkpoint.test.mjs「原因变化重提示」 | test/shadow-checkpoint.test.mjs「同因连续 skip 第 2 次起静默」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-closeout-guidance-polish
  status: active

## FR-core-engine-346 renderAcceptanceChecklist 中 kind=行为 的 manual 行折叠为一行「☐ 行为契约 N 条需人判（见上方入口表 / 📋 契约对账段）」；符号类 manual 行照旧逐行；行为类为 0 时零新增行
变更：2026-12-03-closeout-guidance-polish
状态：active
摘要：主路径（混合）；零行为类零新增行；flow done 验收门 e2e 回归
全文：.sillyspec/changes/archive/2026-12-03-closeout-guidance-polish/requirements.md#FR-04
最近确认：26a1d5a17222abaaf073a13906eeffd04664089b

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-03-closeout-guidance-polish:flow:测试绑定FR-04
  tests: test/contract-reconcile.test.mjs「renderManualContractLines 行为类折叠」 | test/flow-done-acceptance-gate.test.mjs「⑦d 行为类契约折叠（e2e）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-03-closeout-guidance-polish
  status: active

## FR-core-engine-347 既有相关测试面全绿、lint 零新增
变更：2026-12-03-closeout-guidance-polish
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-03-closeout-guidance-polish/requirements.md#FR-05
最近确认：26a1d5a17222abaaf073a13906eeffd04664089b

## FR-core-engine-348 sillyspec knowledge search 从 shared 子树的 global 与 project 层 knowledge 目录读取词面命中并带 layer 标注
变更：2026-12-04-knowledge-layer-root-shared
状态：active
摘要：shared 子树在场时叠加命中；shared 子树缺席时不叠加
场景正文：
- 场景：shared 子树在场时叠加命中 — Given spec 根下存在 `shared/global/knowledge` 与 `shared/project/knowledge` 且有条目命中查询词；When 执行 `sillyspec knowledge search --query <词>`；Then 返回结果中同时包含带 `layer=global` 与 `layer=project` 的命中项
- 场景：shared 子树缺席时不叠加 — Given spec 根下不存在 `shared` 目录；When 执行 `sillyspec knowledge search`；Then 仅返回本仓 `knowledge/` 结果，不报错
全文：.sillyspec/changes/archive/2026-12-04-knowledge-layer-root-shared/requirements.md#FR-01
最近确认：6ee8aa2894e758ad79e140ffd67f9ff1fa7f8af0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-knowledge-layer-root-shared:flow:测试绑定FR-01
  tests: test/knowledge-layering.test.mjs「FR-05: shared 本地词面检索叠加与 flow start always 通用→项目→本仓注入链」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-knowledge-layer-root-shared
  status: active

## FR-core-engine-349 flow start 的 always 注入链从 shared 子树读取通用层、项目层条目并按通用到项目到本仓排序
变更：2026-12-04-knowledge-layer-root-shared
状态：active
摘要：三层 always 按序拼接
场景正文：
- 场景：三层 always 按序拼接 — Given `shared/global/knowledge`、`shared/project/knowledge`、`knowledge` 均存在 always 作用域条；When flow start 组装注入链；Then 条目 layer 顺序为 `global` → `project` → `workspace`
全文：.sillyspec/changes/archive/2026-12-04-knowledge-layer-root-shared/requirements.md#FR-02
最近确认：6ee8aa2894e758ad79e140ffd67f9ff1fa7f8af0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-knowledge-layer-root-shared:flow:测试绑定FR-02
  tests: test/knowledge-layering.test.mjs「FR-05: shared 本地词面检索叠加与 flow start always 通用→项目→本仓注入链」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-knowledge-layer-root-shared
  status: active

## FR-core-engine-350 shared 子树缺席时静默跳过，不报错、零回归
变更：2026-12-04-knowledge-layer-root-shared
状态：active
摘要：仅本仓 knowledge 时零回归
场景正文：
- 场景：仅本仓 knowledge 时零回归 — Given spec 根下只有 `knowledge/`、没有 `shared/`；When 执行注入链组装与知识搜索；Then 结果与改动前一致，无异常输出
全文：.sillyspec/changes/archive/2026-12-04-knowledge-layer-root-shared/requirements.md#FR-03
最近确认：6ee8aa2894e758ad79e140ffd67f9ff1fa7f8af0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-knowledge-layer-root-shared:flow:测试绑定FR-03
  tests: test/knowledge-layering.test.mjs「FR-05: shared 本地词面检索叠加与 flow start always 通用→项目→本仓注入链」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-knowledge-layer-root-shared
  status: active

## FR-core-engine-351 既有分层测试口径同步为 shared，新增共享根在场与缺席两态用例
变更：2026-12-04-knowledge-layer-root-shared
状态：active
摘要：测试口径与实现一致
场景正文：
- 场景：测试口径与实现一致 — Given 测试夹具按 `shared/{global,project}/knowledge` 建目录；When 跑 `test/knowledge-layering.test.mjs`；Then 全部用例通过，无 `.layers` 残留期望
全文：.sillyspec/changes/archive/2026-12-04-knowledge-layer-root-shared/requirements.md#FR-04
最近确认：6ee8aa2894e758ad79e140ffd67f9ff1fa7f8af0

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-04-knowledge-layer-root-shared:flow:测试绑定FR-04
  tests: test/knowledge-layering.test.mjs「FR-05: shared 本地词面检索叠加与 flow start always 通用→项目→本仓注入链」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-04-knowledge-layer-root-shared
  status: active

## FR-core-engine-352 相关测试全绿
变更：2026-12-04-knowledge-layer-root-shared
状态：active
摘要：回归面全绿
场景正文：
- 场景：回归面全绿 — Given 改动落盘；When 跑相关测试文件；Then 全部通过
全文：.sillyspec/changes/archive/2026-12-04-knowledge-layer-root-shared/requirements.md#FR-05
最近确认：6ee8aa2894e758ad79e140ffd67f9ff1fa7f8af0

## FR-core-engine-353 detectDeclaredOverlaps 枚举跳过 archive 目录下已有正本的变更目录
变更：2026-12-10-archived-residual-overlap-false-positive
状态：active
摘要：归档残留不再报重叠；真活跃变更仍判重叠
全文：.sillyspec/changes/archive/2026-12-10-archived-residual-overlap-false-positive/requirements.md#FR-01
最近确认：191a18143c8d842d75703f2576ac733131e72ea8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-10-archived-residual-overlap-false-positive:flow:测试绑定FR-01
  tests: test/overlap-detect.test.mjs「归档残留目录不进重叠反查表」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-10-archived-residual-overlap-false-positive
  status: active

## FR-core-engine-354 collectForeignDeclaredFiles 的变更清单枚举同样跳过已归档残留
变更：2026-12-10-archived-residual-overlap-false-positive
状态：active
摘要：归档残留不再抢文件；mtime 时效对其余变更照常生效
全文：.sillyspec/changes/archive/2026-12-10-archived-residual-overlap-false-positive/requirements.md#FR-02
最近确认：191a18143c8d842d75703f2576ac733131e72ea8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-10-archived-residual-overlap-false-positive:flow:测试绑定FR-02
  tests: test/foreign-declared-stale-liveness.test.mjs「归档残留目录不抢文件」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-10-archived-residual-overlap-false-positive
  status: active

## FR-core-engine-355 两处判定各有单测覆盖
变更：2026-12-10-archived-residual-overlap-false-positive
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-10-archived-residual-overlap-false-positive/requirements.md#FR-03
最近确认：191a18143c8d842d75703f2576ac733131e72ea8

## FR-core-engine-356 既有 overlap-detect 与 foreign-declared 测试不回归
变更：2026-12-10-archived-residual-overlap-false-positive
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-10-archived-residual-overlap-false-positive/requirements.md#FR-04
最近确认：191a18143c8d842d75703f2576ac733131e72ea8

## FR-core-engine-357 被忽略目录下已跟踪文件的修改能进入影子快照，task tick 不再因 git-error 跳过
变更：2026-12-11-checkpoint-tracked-ignored
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-checkpoint-tracked-ignored/requirements.md#FR-01
最近确认：988b22d0ef0fb3c186a24d4a3befe515c141520d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-11-checkpoint-tracked-ignored:flow:测试绑定FR-01
  tests: test/checkpoint-tick-scope.test.mjs「C3 tracked-under-ignored：已跟踪文件修改入快照」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-11-checkpoint-tracked-ignored
  status: active

## FR-core-engine-358 未跟踪且被忽略的文件仍不入快照（既有 C2 行为不回归）
变更：2026-12-11-checkpoint-tracked-ignored
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-checkpoint-tracked-ignored/requirements.md#FR-02
最近确认：988b22d0ef0fb3c186a24d4a3befe515c141520d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-11-checkpoint-tracked-ignored:flow:测试绑定FR-02
  tests: test/checkpoint-tick-scope.test.mjs「C2 显式 pathspec 快照：改+未跟踪入快照、ignored 排除」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-11-checkpoint-tracked-ignored
  status: active

## FR-core-engine-359 新增 tracked-under-ignored 回归用例，相关 node:test 全绿
变更：2026-12-11-checkpoint-tracked-ignored
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-checkpoint-tracked-ignored/requirements.md#FR-03
最近确认：988b22d0ef0fb3c186a24d4a3befe515c141520d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-11-checkpoint-tracked-ignored:flow:测试绑定FR-03
  tests: test/checkpoint-tick-scope.test.mjs「全部用例」 | test/shadow-checkpoint.test.mjs「全部用例」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-11-checkpoint-tracked-ignored
  status: active

## FR-core-engine-360 只改 checkpoint.js 与其测试，不动其它模块
变更：2026-12-11-checkpoint-tracked-ignored
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-checkpoint-tracked-ignored/requirements.md#FR-04
最近确认：988b22d0ef0fb3c186a24d4a3befe515c141520d

## FR-core-engine-361 collectRepoActual 返回值新增 attributed 布尔字段，各锚点档按上述语义取值
变更：2026-12-11-cross-repo-probe-attribution
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-cross-repo-probe-attribution/requirements.md#FR-01
最近确认：7973023d61cdb224ac27da4a9c7bac4315d475c2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-11-cross-repo-probe-attribution:flow:测试绑定FR-01
  tests: test/thin-empty-face-crosscheck.test.mjs「注册跨仓仅外来未提交改动 → 探测零输出（attribution 过滤）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-11-cross-repo-probe-attribution
  status: active

## FR-core-engine-362 flow done 未标注跨仓探测跳过 attributed=false 的仓，外来未提交脏文件不再告警
变更：2026-12-11-cross-repo-probe-attribution
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-cross-repo-probe-attribution/requirements.md#FR-02
最近确认：7973023d61cdb224ac27da4a9c7bac4315d475c2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-11-cross-repo-probe-attribution:flow:测试绑定FR-02
  tests: test/thin-empty-face-crosscheck.test.mjs「注册跨仓仅外来未提交改动 → 探测零输出（attribution 过滤）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-11-cross-repo-probe-attribution
  status: active

## FR-core-engine-363 带变更名 token 的跨仓交付仍照常点名（2026-10-19-undeclared-cross-repo-probe 行为不回归）
变更：2026-12-11-cross-repo-probe-attribution
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-cross-repo-probe-attribution/requirements.md#FR-03
最近确认：7973023d61cdb224ac27da4a9c7bac4315d475c2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-11-cross-repo-probe-attribution:flow:测试绑定FR-03
  tests: test/thin-empty-face-crosscheck.test.mjs「无清单段 + 注册跨仓有交付 → 窗口探测点名（advisory 不阻断）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-11-cross-repo-probe-attribution
  status: active

## FR-core-engine-364 新增回归用例覆盖「仅外来脏改动零告警」与「token 交付仍点名」，相关 node:test 全绿
变更：2026-12-11-cross-repo-probe-attribution
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-cross-repo-probe-attribution/requirements.md#FR-04
最近确认：7973023d61cdb224ac27da4a9c7bac4315d475c2

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-11-cross-repo-probe-attribution:flow:测试绑定FR-04
  tests: test/cross-repo-baseline-anchor.test.mjs「全部用例」 | test/thin-empty-face-crosscheck.test.mjs「全部用例」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-11-cross-repo-probe-attribution
  status: active

## FR-core-engine-365 只改 cross-repo-reconcile.js、flow.js 与测试
变更：2026-12-11-cross-repo-probe-attribution
状态：active
摘要：主路径
全文：.sillyspec/changes/archive/2026-12-11-cross-repo-probe-attribution/requirements.md#FR-05
最近确认：7973023d61cdb224ac27da4a9c7bac4315d475c2

## FR-core-engine-366 他变更提交与本变更 taskId 相同、提交文件与本变更任务卡 allowed_paths 全量或部分交叠时，execute --done 与 flow done 均不代勾本变更任务
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：跨变更同号 task 文件全量交叠；跨变更同号 task 文件部分交叠
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-01
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-01
  tests: test/autotick-flow-done-attribution.test.mjs「flow done：A 提交不代勾 B 任务（CLI）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-367 变更名存在前缀包含关系时，他变更提交不代勾本变更任务
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：前缀包含两方向
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-02
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-02
  tests: test/autotick-change-attribution.test.mjs「变更名前缀包含两方向不勾」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-368 本变更提交（结构化交付标记、task token、触及文件与 allowed_paths 交叠）仍正常代勾
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：本变更正确提交；本变更 subject token 在场但文件不匹配；无名 token 提交触及且仅触及本变更目录（task tick 指引形态）
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-03
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-03
  tests: test/pitfall-autotick-anchor.test.mjs「FR-08 实现事实锚（配对标记修订版）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-369 提交归属不明或无窗口锚时不代勾，并输出含被拒提交 sha/subject 与解锁写法的诊断
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：归属不明；无窗口锚
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-04
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-04
  tests: test/autotick-change-attribution.test.mjs「归属不明不勾有诊断 / 无窗口锚不扫不勾有诊断」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-370 已勾任务不被自动取消；reopen 轮次锚跨进程持久化，旧轮次提交不代勾新轮次任务
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：已勾不取消；reopen 轮次隔离（跨进程）；已 reopen 但轮次锚失效
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-05
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-05
  tests: test/autotick-execute-done-attribution.test.mjs「跨进程 reopen → 退出 → execute --done 轮次隔离（CLI）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-371 flow done 哨兵的提交证据面同步做归属与配对核验：归属不明提交不单独为已勾任务背书，独立证据可补足
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：他变更提交不背书；归属不明不单独背书、review 补足
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-06
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-06
  tests: test/sentinel-evidence-scope.test.mjs「哨兵归属与配对判据（修订版）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-372 回归测试用真实临时 git 仓复现 A/B 跨变更案例并覆盖 execute --done CLI 收口路径，相关既有测试全绿
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：A/B 案例复现
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-07
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-07
  tests: test/run-complete-step-execute-batch.test.mjs「execute 批量完成既有回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-373 提交归属与任务归属分别核验——token 必须与变更名配对，且证据要素基于同一笔提交
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：多变更联合提交；标题与正文分别出现不同变更身份；多变更目录同时触及的无名 token 提交；跨提交拼凑禁止
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-08
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-08
  tests: test/autotick-change-attribution.test.mjs「联合提交配对 / 标题正文异变更 / 多目录触及不配对 / 跨提交拼凑禁止」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-374 全文 token 提取区分结构化交付标记与散文提及
变更：2026-12-15-autotick-change-attribution
状态：active
摘要：正文散文提及不勾；正文结构化配对标记计入；标题段外 token 不计
全文：.sillyspec/changes/archive/2026-12-15-autotick-change-attribution/requirements.md#FR-09
最近确认：9dfc03d31cdd612ae59a034fb9868cbe2066d989

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-change-attribution:flow:测试绑定FR-09
  tests: test/sentinel-unified-evidence.test.mjs「哨兵证据面：散文 token 不计（修订版）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-change-attribution
  status: active

## FR-core-engine-375 任务 token 具备完整左右边界——subtask-01 / x-task-01 / task-010 不得识别为 task-01，三处扫描共用同一边界口径
变更：2026-12-15-autotick-task-identity-hardening
状态：active
摘要：左边界缺失误匹配（修复前实证）；右边界（既有负向前瞻保持）；连写展开不得制造假 token
全文：.sillyspec/changes/archive/2026-12-15-autotick-task-identity-hardening/requirements.md#FR-01
最近确认：513222002ac176733cc5848517c0a02a7be4c145

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-task-identity-hardening:flow:测试绑定FR-01
  tests: test/autotick-task-identity.test.mjs「哨兵与配对边界同口径（subtask 提交不背书）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-task-identity-hardening
  status: active

## FR-core-engine-376 括号段内有变更名时仅结构化交付协议标记计入，段内自然语言提及不计
变更：2026-12-15-autotick-task-identity-hardening
状态：active
摘要：段内自然语言提及不计；变更名后的非 token 词阻断列表；无名段整段为 token 列表才计；已确认行为保持
全文：.sillyspec/changes/archive/2026-12-15-autotick-task-identity-hardening/requirements.md#FR-02
最近确认：513222002ac176733cc5848517c0a02a7be4c145

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-task-identity-hardening:flow:测试绑定FR-02
  tests: test/autotick-task-identity.test.mjs「段内自然语言提及不计 / 名后非 token 词阻断 / 无名段整段协议 / 已确认行为保持」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-task-identity-hardening
  status: active

## FR-core-engine-377 代勾只按 checkbox 后紧邻的正式任务 ID 定位任务行，复用 tickTasksMd
变更：2026-12-15-autotick-task-identity-hardening
状态：active
摘要：描述引用其他任务勾错行（修复前实证）；同号前缀与无关 checklist；已勾行原样
全文：.sillyspec/changes/archive/2026-12-15-autotick-task-identity-hardening/requirements.md#FR-03
最近确认：513222002ac176733cc5848517c0a02a7be4c145

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-task-identity-hardening:flow:测试绑定FR-03
  tests: test/autotick-task-identity-cli.test.mjs「flow done 代勾行定位（CLI）+ execute --done 行定位（CLI）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-task-identity-hardening
  status: active

## FR-core-engine-378 存量进度库 stages 表补齐 reopen_head 列（schema 版本戳 bump）
变更：2026-12-15-autotick-task-identity-hardening
状态：active
摘要：存量库迁移
全文：.sillyspec/changes/archive/2026-12-15-autotick-task-identity-hardening/requirements.md#FR-04
最近确认：513222002ac176733cc5848517c0a02a7be4c145

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-task-identity-hardening:flow:测试绑定FR-04
  tests: test/autotick-task-identity.test.mjs「存量库 schema 戳 8→9 迁移补 reopen_head 列」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-task-identity-hardening
  status: active

## FR-core-engine-379 真实临时 git 仓复现修复前错误并验证修复后行为；上轮回归与相关既有测试全绿，lint 通过
变更：2026-12-15-autotick-task-identity-hardening
状态：active
摘要：先红后绿
全文：.sillyspec/changes/archive/2026-12-15-autotick-task-identity-hardening/requirements.md#FR-05
最近确认：513222002ac176733cc5848517c0a02a7be4c145

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-task-identity-hardening:flow:测试绑定FR-05
  tests: test/autotick-repro-ab.test.mjs「上轮 A/B 真实复现回归」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-task-identity-hardening
  status: active

## FR-core-engine-380 token 右边界与左边界字符类对称——task-01-extra / task-01_test / task-01a 不得识别为 task-01
变更：2026-12-15-autotick-token-right-boundary
状态：active
摘要：右边界缺失误匹配（修复前实证）；合法尾随保持
全文：.sillyspec/changes/archive/2026-12-15-autotick-token-right-boundary/requirements.md#FR-01
最近确认：e331e2406df2fc204495af714289dfcad6c5eba8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-token-right-boundary:flow:测试绑定FR-01
  tests: test/autotick-token-right-boundary.test.mjs「哨兵与配对同右边界（extra 提交不背书）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-token-right-boundary
  status: active

## FR-core-engine-381 四处 token 正则共用同一右边界常量；连写组内数字同边界，不造假 token
变更：2026-12-15-autotick-token-right-boundary
状态：active
摘要：连写组内数字边界；提交级判定同边界
全文：.sillyspec/changes/archive/2026-12-15-autotick-token-right-boundary/requirements.md#FR-02
最近确认：e331e2406df2fc204495af714289dfcad6c5eba8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-token-right-boundary:flow:测试绑定FR-02
  tests: test/autotick-token-right-boundary.test.mjs「连写组内数字边界：task-01/02a 不展开、task-01/02 照常；提交级判定同边界」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-token-right-boundary
  status: active

## FR-core-engine-382 哨兵判集行锚只认正典任务行 `] task-NN:`（冒号紧邻）
变更：2026-12-15-autotick-token-right-boundary
状态：active
摘要：非正典行不入判集
全文：.sillyspec/changes/archive/2026-12-15-autotick-token-right-boundary/requirements.md#FR-03
最近确认：e331e2406df2fc204495af714289dfcad6c5eba8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-token-right-boundary:flow:测试绑定FR-03
  tests: test/autotick-token-right-boundary.test.mjs「判集行锚：task-01-extra: 不入判集，正典行照常」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-token-right-boundary
  status: active

## FR-core-engine-383 先红后绿；上轮两变更全部回归与 lint 全绿
变更：2026-12-15-autotick-token-right-boundary
状态：active
摘要：先红后绿
全文：.sillyspec/changes/archive/2026-12-15-autotick-token-right-boundary/requirements.md#FR-04
最近确认：e331e2406df2fc204495af714289dfcad6c5eba8

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-15-autotick-token-right-boundary:flow:测试绑定FR-04
  tests: test/autotick-execute-done-attribution.test.mjs | test/autotick-flow-done-attribution.test.mjs「上轮 CLI 回归」 | test/autotick-task-identity-cli.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-15-autotick-token-right-boundary
  status: active

## FR-core-engine-384 A/B 对齐、原始交付保全、单目标零税与双入口漏触发防线
变更：2026-12-14-delivery-boundary-review
状态：superseded
superseded_by：FR-core-engine-437
取代链：FR-core-engine-384 ← FR-core-engine-437（2026-12-21-master-delivery-boundary-routing 承接）
摘要：以已归档 A 真实接口为准消费能力事实；普通单目标与跨仓单目标零税放行；先看事实与全量来源，防止直接缩减原始范围；防止口头建议拆分未形成提案与轻量道拆分拦截
依据决策：D-001@v1、D-003@v1、D-004@v1、D-005@v1、D-006@v1、D-007@v1、D-008@v2、D-010@v1、D-015@v1、D-016@v1
场景正文：
- 场景：以已归档 A 真实接口为准消费能力事实 — Given 已归档子包 A 的 `src/runtime-capability-facts.js` 与 `src/flow.js:collectFlowCapability；When B 在 `assessDelivery` 或 `src/flow.js` 三分支（`adopt`/`resume`/`fresh`）消费能力事实；Then CLI MUST 固定调用 `readFacts(cwd, { cwd, specBase, factsContext })`（第 1 参为执行侧项目根路径），
- 场景：普通单目标与跨仓单目标零税放行 — Given 用户需求仅含单一验收目标（无论单仓或跨仓），且无范围裁剪、延期、取消或拆分意图；When 进入 `brainstorm` 早期筛查或 `flow start`（`adopt`/`resume`/`fresh`）、`flow verify-drafts；Then CLI MUST 保持原有协议零新增必调命令、零新增文件与零多轮问答，MUST NOT 自动生成 `delivery-proposal.json` 或 `del
- 场景：先看事实与全量来源，防止直接缩减原始范围 — Given 需求含多独立验收目标（如 A0～D1），或存在子包 A 提供的能力事实（含 `unknowns` 或仅规范侧可见条目）；When `brainstorm` 到达早期规模筛查前，或轻量 `flow` 三分支读取在场 `delivery-proposal.json` / `delivery-b；Then 系统 MUST 在讨论缩减或早退前展示能力事实并要求先完整回放原始来源与验收目标；CLI MUST 机械对账原始 `sourceRefs` 全集与 `items
- 场景：防止口头建议拆分未形成提案与轻量道拆分拦截 — Given 变更出现结构载体（在场 `delivery-proposal.json` 含 `split-proposal`/`split-child`、`delivery-；When 执行 `brainstorm` 收口或 `flow`（`adopt`/`verify-drafts`/`approve`/`done`，含断点续跑与 `--au；Then CLI MUST 拦截缺失合法 `delivery-boundary.json` 或缺匹配专属批准的推进；轻量道遇拆分态 MUST 硬拦并提示经既有 `--up
全文：.sillyspec/changes/archive/2026-12-14-delivery-boundary-review/requirements.md#FR-01
最近确认：edf12512

## FR-core-engine-385 共享底座单源、三态物理隔离、同源白名单摘要与专属确认绑定
变更：2026-12-14-delivery-boundary-review
状态：active
摘要：B/C 唯一共享底座与 ESM 无环；严格 O_EXCL 短锁同步/异步双形态与防盲偷；跨平台 project 身份与 7 字段白名单规范化 SHA-256 摘要；项目身份独立解析与一致性核验（历史账本不得充当当前环境证明）；三态物理隔离与拒拆保留单变更
依据决策：D-001@v1、D-002@v2、D-003@v1、D-004@v1、D-005@v1、D-006@v1、D-007@v1、D-008@v2、D-011@v1、D-012@v1、D-014@v1、D-015@v1
场景正文：
- 场景：B/C 唯一共享底座与 ESM 无环 — Given 子包 C 与本包共用命名校验、规范化摘要、局部冻结只读与严格短锁；When 任何一方执行目录校验、摘要计算、冻结查询或互斥写
- 场景：严格 O_EXCL 短锁同步/异步双形态与防盲偷 — Given B/C 需要跨进程互斥写（B 边界账本、C 主清单/子包/占用凭据），且 C 存在同步进度方法；When 任一方取锁遇已存在锁文件；Then `delivery-lock.js` MUST 同时导出异步 `withStrictLock`、同步 `withStrictLockSync`（`Atomics
- 场景：跨平台 project 身份与 7 字段白名单规范化 SHA-256 摘要 — Given 同一规范语义清单在不同操作系统、主仓与 git worktree、多项目工作区、键序不同、CRLF/LF 不同、或含额外展示时间戳与省略可选字段时；When B 或 C 调用 `resolveCanonicalProjectIdentity`、`canonicalizeManifest`、`computeManife；Then MUST 产出逐字节一致的 SHA-256 小写 hex（7 顶层语义字段严格白名单投影、可选空值归一 `null`、缺失数组归一 `[]`、对象键与无序集合按
- 场景：项目身份独立解析与一致性核验（历史账本不得充当当前环境证明） — Given 变更目录内的 `delivery-proposal.json` / `delivery-boundary.json` 被复制到规范化身份不同的另一项目目录（或主；When `runBoundaryStageGate`、`ensureDeliveryPendingQuestion` / `interceptDeliveryConfi
- 场景：三态物理隔离与拒拆保留单变更 — Given 用户针对多目标提案选择明确拒绝拆分，或草案尚未获得专属确认；When CLI 处理提案或记录拒拆裁决（完整道 `--wait`/`--done`/`--continue` 或轻量 `flow approve`——渲染、`gate`；Then 提案输入 MUST 仅落 `delivery-proposal.json`（忽略其中手填的任何 `digest`/`approval`/`handoff`/`b
全文：.sillyspec/changes/archive/2026-12-14-delivery-boundary-review/requirements.md#FR-02
最近确认：c313d473

## FR-core-engine-386 B→C 单点受锁交接、只读对账、崩溃自愈与无 C 诚实降级
变更：2026-12-14-delivery-boundary-review
状态：active
摘要：严格动态装配与异常不静默降级；有 C 在场时的无嵌套锁序单点提交、ABA 防护与双崩溃窗口自愈；回执缺失的合法恢复与跨锁交接身份核验；迁移失配与对账恢复的分类边界（旧回执不得放行身份/摘要失配）；B 步骤 3 CAS 失配的跨文件幂等对账
依据决策：D-001@v1、D-002@v2、D-004@v1、D-005@v1、D-006@v1、D-007@v1、D-008@v2、D-009@v1、D-012@v1、D-014@v1、D-015@v1
场景正文：
- 场景：严格动态装配与异常不静默降级 — Given `src/delivery-boundary.js` 通过 `loadMasterContract` 函数内动态加载 `./master-manifest.js；When 目标模块物理不存在，或文件存在但加载报错、次级依赖缺失、缺少 `submitApprovedPending`/`cancelPendingRevision`/`；Then 仅当 `err.code === 'ERR_MODULE_NOT_FOUND'` 且 `!existsSync(new URL('./master-manife
- 场景：有 C 在场时的无嵌套锁序单点提交、ABA 防护与双崩溃窗口自愈 — Given C 的 `submitApprovedPending` 在场且 `approveDelivery` 核验通过；When 执行拆分或修订确认交接；Then B MUST 按「持 B 边界锁核验 → 放锁 → 委托 C 在 `master` 锁内先写 `master.json` `pending` 再写 `appro
- 场景：回执缺失的合法恢复与跨锁交接身份核验 — Given `inspectMasterRevision` 返回 `pending_match` 但 `approvalRef === null`（`pending` 已写；When B 继续交接、迁移或对账回写；Then `pending_match` 缺回执时 B MUST 仅在持有原始有效批准证据（`handoff.pendingApproval` 或 `decisions[
- 场景：迁移失配与对账恢复的分类边界（旧回执不得放行身份/摘要失配） — Given `handoff.status='pending_c_apply'`，C 侧留有同版旧回执，而当前 `delivery-proposal.json` 已被删除、；When 阶段门 `runBoundaryStageGate` 先 `tryMigratePendingHandoff` 失败；Then 仅迁移返回 `revision_conflict`（并发 CAS 冲突）或并发草案形态（`activeDraft.revision > handoff.revi
- 场景：B 步骤 3 CAS 失配的跨文件幂等对账 — Given C `submitApprovedPending` 成功（甚至 `pending` 已升 `active`），但 B 重取边界锁时 `expectedRevis；When 并发会话在步骤 1～3 间修改了 B 账本；Then B MUST 报 `revision_conflict` fail-closed 停止且 MUST NOT 静默覆盖；经 `reconcileHandoffWi
全文：.sillyspec/changes/archive/2026-12-14-delivery-boundary-review/requirements.md#FR-03
最近确认：c313d473

## FR-core-engine-387 对批准的清单自动建包
变更：2026-12-14-master-lifecycle
状态：active
摘要：确认并应用首版；不具备写入条件；单一写者与独立骨架复用
依据决策：D-001@v1、D-002@v1、D-003@v1、D-004@v1、D-006@v1、D-008@v1、D-007@v2
场景正文：
- 场景：确认并应用首版 — Given B 已取得对应项目、父 ID、问题、修订号、摘要的明确拆分确认；When 登记待应用申请并独立保存匹配批准回执后，父包首次通过 brainstorm 末步原有门禁；Then CLI MUST 先校验全案去向、依赖、契约和目录，再为新子包生成含父引用的四件套，全部复核后发布正式关系，成功前 MUST NOT 标记阶段完成；brains
- 场景：不具备写入条件 — Given 只有「继续」、批准对象不符、依赖成环、引用缺失、跨根、目录重名或归属冲突；When 预检或正式收口；Then CLI MUST 列出缺件或冲突，MUST NOT 创建子包、替换正式关系或靠跳过审批参数绕过核验；仅查看或预检 MUST NOT 建包。
- 场景：单一写者与独立骨架复用 — Given master.json 的全部写操作与子包四件套骨架生成；When C 执行登记 pending、记录 intent、发布 active、撤回或建包；Then master.json MUST 由 src/master-manifest.js 唯一写（含 recordApplyIntent/publishApprove
全文：.sillyspec/changes/archive/2026-12-14-master-lifecycle/requirements.md#FR-01
最近确认：e4564e5d

## FR-core-engine-388 父子变更阶段衔接
变更：2026-12-14-master-lifecycle
状态：active
摘要：总体计划完成，子包只有骨架；独立选道和局部依赖；依赖阶段协议与静默失效防护（D-016@v1，外部核查 P0：平台仓已批准清单 phase=build）；真实入口与建议一致；补盖、进度命令及骨架收编
依据决策：D-001@v1、D-002@v1、D-004@v1、D-005@v1、D-006@v1、D-008@v1、D-009@v1、D-010@v1、D-011@v1、D-013@v1、D-014@v1、D-015@v1、D-016@v1、D-007@v2
场景正文：
- 场景：总体计划完成，子包只有骨架 — Given 父包已正式关联清单，子包尚未开始；When 完成父包计划或跨会话查看；Then CLI MUST 列可启动子包、受阻步骤、原因及恢复位置，提示从子包 brainstorm 开始；MUST NOT 自动进入父包 execute、代用户启动子包
- 场景：独立选道和局部依赖 — Given 子包可以走轻量或完整流程，部分依赖仅约束联验；When 开始设计、实施、交付或独立归档；Then CLI MUST 按声明的作用阶段核验前提，仅阻止受影响步骤；MUST NOT 强制全部子包走完整流程或等待父包先执行、归档。
- 场景：依赖阶段协议与静默失效防护（D-016@v1，外部核查 P0：平台仓已批准清单 phase=build） — Given 已批准 master.json 的 dependencies[].phase 取值为工具生命周期阶段（brainstorm|plan|execute|archi；When 提案确认拆分与结构校验（新承诺面），或子包经完成门（brainstorm/plan/execute --done）、archive 入口、auto/burst/；Then 新提案与修订再提交 MUST 对 phase 缺失/非法值结构校验 error（MUST NOT 以合法 JSON 放行；提示词 MUST 写明取值与语义）；消
- 场景：真实入口与建议一致 — Given 任一必需交付缺失、失败、重开、身份存疑或有影响该操作的待决差异；When 查询、显式启动、自动推进、合并步骤或恢复总体执行；Then CLI MUST 列明需补交的子包和证据，阻断尚不具备条件的联验；只读查询 MUST NOT 改阶段，全部必需交付有效且依赖满足才 MAY 在原有权限下进入总体
- 场景：补盖、进度命令及骨架收编 — Given 关联变更缺少正式收尾，或子包尚在创建中；When 恢复补盖、自动选阶段、强制完成阶段、更新最后一步或轻量收编；Then CLI MUST 在写入前核验关系与准入，MUST NOT 强制误标完成或启动未发布子包；受管子包与关联父包的 execute MUST NOT 经 progr
全文：.sillyspec/changes/archive/2026-12-14-master-lifecycle/requirements.md#FR-02
最近确认：e4564e5d

## FR-core-engine-389 并发保护与断点恢复
变更：2026-12-14-master-lifecycle
状态：active
摘要：并发与写入中断；版本、ABA 与跨包契约；批准与清单不一致
依据决策：D-001@v1、D-003@v1、D-004@v1、D-005@v1、D-006@v1、D-008@v1、D-009@v1、D-007@v2
场景正文：
- 场景：并发与写入中断 — Given 同父并发申请、不同父争用同名子目录或应用中途失败；When 获取独占写权或同版重试；Then CLI MUST 重读版本，仅补归属和内容可证明的缺项；无法独占、版本变化、归属不明或在建骨架被修改时 MUST 停止并保留现场；已发布后恢复 MUST NOT
- 场景：版本、ABA 与跨包契约 — Given 首次提交、首版 pending 被撤销后再提、已有 active 的修订提交、并发修订或 B 步骤 3 CAS 失配；When 调用 submitApprovedPending、cancelPendingRevision、inspectMasterRevision；Then 三项契约 MUST 与子包 B 逐字段、逐错误码一致：首次提交（maxSeenRevision === 0）要求 expectedRevision = 0, r
- 场景：批准与清单不一致 — Given 已有独立批准回执但 master.json 丢失或损坏，或已生效清单失去批准依据；When 收口、恢复、推进或归档；Then CLI MUST 提示父 ID、可知版本和缺件，阻断相关写入并要求恢复匹配证据后复核，MUST NOT 当成首次申请、普通变更或从目录倒推关系。
全文：.sillyspec/changes/archive/2026-12-14-master-lifecycle/requirements.md#FR-03
最近确认：e4564e5d

## FR-core-engine-390 联合证据与修订
变更：2026-12-14-master-lifecycle
状态：active
摘要：当前有效父 QA 登记与证据集合派生匹配（D-013@v1，外部核查 P0）；联合验收真实 CLI 写入与归档；联合验收报告引用准入（D-012@v1，外部核查 P1-2）；修订获批增量应用与防误签；重复交付、重开和归档中断
依据决策：D-001@v1、D-002@v1、D-004@v1、D-006@v1、D-009@v1、D-010@v1、D-012@v1、D-013@v1、D-007@v2
场景正文：
- 场景：当前有效父 QA 登记与证据集合派生匹配（D-013@v1，外部核查 P0） — Given 父包 execute QA pass 且联合验收已 accepted，之后经 register-stage-review 追加新的 execute QA 登记（；When 联验采集（collectAndAcceptJoint）、归档预检（verifyJointBeforeArchive 含 archive 阶段入口与崩溃补盖）、终；Then CLI MUST 以当前有效登记（marker ↔ run 目录 ↔ review.json 三件自洽，marker 在场即权威不回退目录扫描，审查身份 rev
- 场景：联合验收真实 CLI 写入与归档 — Given 已正式关联父包执行 run execute --done 且 QA 与实测门通过；When 进入 completeStageGates；Then CLI MUST 自动调用 collectAndAcceptJoint 采集当前 master.json.active、全部必需子包真实终态与证据原字节 SHA
- 场景：联合验收报告引用准入（D-012@v1，外部核查 P1-2） — Given 父包 execute QA 已 pass，父变更目录可能只有四件套（design/requirements/tasks/plan）而无独立联验报告，或存在带 f；When collectAndAcceptJoint / acceptJoint 锁内重验 / verifyJointBeforeArchive / 归档锁内重验；Then CLI MUST 只把带结构化 frontmatter（kind: joint-acceptance-report、schemaVersion、parentId
- 场景：修订获批增量应用与防误签 — Given plan/execute 期间范围复评获批产生新 pending；When 审批当步完成或阶段收口兜底；Then CLI MUST 即时调用 applyApproved 增量应用（仅建新增子包、更新 active、保留旧证据、按依赖传播失效受影响联验）并在传入 comple
- 场景：重复交付、重开和归档中断 — Given 同路径证据变更、重开后重新完成，或移动目录后中断；When 联验或恢复注销；Then CLI MUST 重新核验交付轮次、证据内容摘要及版本，旧结论失效时 MUST NOT 补注销；子包重开（含级联置 execute stale）MUST 同步将
全文：.sillyspec/changes/archive/2026-12-14-master-lifecycle/requirements.md#FR-04
最近确认：e4564e5d

## FR-core-engine-391 sillyspec worktree meta <change> --set-base <rev> 落地并同步改写 baseHash/actualBaseHash，非祖先 rev fail-closed 拒改，测试绿
变更：2026-12-17-worktree-pitfall-closeout
状态：active
摘要：code-first 回退主路径；祖先护栏与非法输入
场景正文：
- 场景：code-first 回退主路径 — Given code-first worktree 的 baseHash 记在 execute 启动时刻、实现提交全部在其后／When 执行 `sillyspec work
- 场景：祖先护栏与非法输入 — Given 传入 rev 不是 worktree 分支 HEAD 祖先／When 执行 --set-base／Then 拒绝改写并报错；空 rev / 不可解析 rev /
全文：.sillyspec/changes/archive/2026-12-17-worktree-pitfall-closeout/requirements.md#FR-01
最近确认：4f3b24e863e49c8e144303f9c63f79eab1c815e1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-17-worktree-pitfall-closeout:flow:测试绑定FR-01
  tests: test/worktree-meta-set-base.test.mjs「set-base 三段 14 断言（code-first 回退主路径 / 祖先护栏拒改+等值放行 / 无 meta·非法 rev·空 rev 拒绝）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-17-worktree-pitfall-closeout
  status: active

## FR-core-engine-392 flow done dirty-gap 输出缺口全集现成 git add/commit 命令（≤20 条），双阻断时追加合并处置序列，测试绿
变更：2026-12-17-worktree-pitfall-closeout
状态：active
摘要：双阻断首跑；单阻断负例
场景正文：
- 场景：双阻断首跑 — Given 共享主仓工作区有未提交交付文件且验收清单未记录／When 首次执行 flow done／Then 输出验收清单与缺口清单、现成提交命令（含变更名消息尾缀）与双阻
- 场景：单阻断负例 — Given 仅 dirty-gap 阻断且已带 --acceptance／When 执行 flow done／Then 输出缺口现成命令但不输出双阻断合并序列行。
全文：.sillyspec/changes/archive/2026-12-17-worktree-pitfall-closeout/requirements.md#FR-02
最近确认：4f3b24e863e49c8e144303f9c63f79eab1c815e1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-17-worktree-pitfall-closeout:flow:测试绑定FR-02
  tests: test/flow-done-acceptance-gate.test.mjs「⑦e 双阻断：现成提交命令 + 合并处置序列一次给全（首跑即终跑素材）」 | test/flow-done-preflight.test.mjs「① dirty 命中：实测未启动 + 一次报全 + 零子步新增标记」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-17-worktree-pitfall-closeout
  status: active

## FR-core-engine-393 verify-postcheck skipped 原因首句含未实测警示，checkpoint.js 无真实 NUL 字节按文本处理，测试绿
变更：2026-12-17-worktree-pitfall-closeout
状态：active
摘要：收口回执跳过行；checkpoint 影子存档
场景正文：
- 场景：收口回执跳过行 — Given 本仓 test_strategy 触发 skipped 或 evidence-auto 跳过／When flow done 渲染回执的 test: skippe
- 场景：checkpoint 影子存档 — Given 工作区变动触发 task tick 影子存档／When 读取 src/checkpoint.js 并执行快照／Then 文件为纯文本（无 NUL 字节）、行为与
全文：.sillyspec/changes/archive/2026-12-17-worktree-pitfall-closeout/requirements.md#FR-03
最近确认：4f3b24e863e49c8e144303f9c63f79eab1c815e1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-17-worktree-pitfall-closeout:flow:测试绑定FR-03
  tests: test/checkpoint-tick-scope.test.mjs「C3 tracked-under-ignored：忽略目录下已跟踪文件的修改入快照（add -f，不再 git-error 跳过）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-17-worktree-pitfall-closeout
  status: active

## FR-core-engine-394 target_files 首尾对称引号剥除放行、反引号/内部引号仍 invalid，plan-target-files 测试可加载且 75/75 通过，改动不夹带并行会话脏面
变更：2026-12-17-worktree-pitfall-closeout
状态：active
摘要：脚本化卡片引号形态；严格口径保留与测试可加载
场景正文：
- 场景：脚本化卡片引号形态 — Given 脚本化生成的 task 卡以 `'NEW:src/x.ts'`、双引号包裹或 `NEW:` 后带引号形态书写 target_files／When plan 解析
- 场景：严格口径保留与测试可加载 — Given target_files 含反引号、内部引号或不对称引号／When parseTargetFiles／Then 仍记 invalid；Given 既有失效导入已
全文：.sillyspec/changes/archive/2026-12-17-worktree-pitfall-closeout/requirements.md#FR-04
最近确认：4f3b24e863e49c8e144303f9c63f79eab1c815e1

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-17-worktree-pitfall-closeout:flow:测试绑定FR-04
  tests: test/plan-target-files.test.mjs「A6 引号新语义 + B2 内部引号非法样例 + 全套 75/75 通过」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-17-worktree-pitfall-closeout
  status: active

## FR-core-engine-395 交付路径判定单源
变更：2026-12-18-master-worktree-delivery-routing
状态：active
摘要：普通变更判 ordinary；受管非自举子包判 integration_branch；自举子包判 bootstrap_direct；MASTER 父包自身判 ordinary 带标注；归属异常判 defect（T07）
依据决策：D-001@v1、D-001@v2
场景正文：
- 场景：普通变更判 ordinary — Given 变更目录无 master-ownership.json 且 identifyManagedRelation 返回 not_managed；When 调用 resolveDeliveryRouting；Then lane=ordinary、managed=false、targetBranch=null
- 场景：受管非自举子包判 integration_branch — Given 子包 master-ownership.json 合法、父 master-repos.json childRepos 登记且 bootstrapDirect 不；When 调用 resolveDeliveryRouting；Then lane=integration_branch、targetBranch{repo,name,tip=实际 rev-parse，ledgerTip=账本 tip
- 场景：自举子包判 bootstrap_direct — Given 子包合法定义且父 master-repos.json bootstrapDirect 含该 childId（且 childRepos 已登记）；When 调用 resolveDeliveryRouting；Then lane=bootstrap_direct、bootstrapDirect=true，后续走普通契约
- 场景：MASTER 父包自身判 ordinary 带标注 — Given identifyManagedRelation 返回 parent_active（本目录持 master.json、无自身 ownership、无角色混用）；When 调用 resolveDeliveryRouting；Then lane=ordinary 且 next 文本注明「MASTER 父包自身变更，走普通交付契约」
- 场景：归属异常判 defect（T07） — Given identifyManagedRelation 返回 mixed_role / child_ownership_corrupted / child_owners；When 调用 resolveDeliveryRouting；Then lane=defect、defects[] 含对应码、readyForApply=false、nextCommand=null、next 指引人工核实账本
全文：.sillyspec/changes/archive/2026-12-18-master-worktree-delivery-routing/requirements.md#FR-01
最近确认：81c1ea7c

## FR-core-engine-396 execute 全链路交付指引导流
变更：2026-12-18-master-worktree-delivery-routing
状态：active
摘要：受管子包就绪时给出预检与正式两条命令（T04）；轮次未签发或失效时禁止提前交付（T06）；未交付工作树在收口与恢复中保留（T11）；归档前置门与就绪度按 lane；完成回执按 lane
依据决策：D-003@v1、D-004@v1
场景正文：
- 场景：受管子包就绪时给出预检与正式两条命令（T04） — Given lane=integration_branch 且 readyForApply=true；When agent 运行 `worktree assess <change>` 或 execute --done 收口打印 pending 指引；Then 输出含预检命令（带 --check-only --json，标注只读）与正式命令（不带 --check-only，标注「正式交付，需轮次已签发」），参数 --t
- 场景：轮次未签发或失效时禁止提前交付（T06） — Given lane=integration_branch 且 roundState ∈ {pending, invalidated, cancelled}；When agent 运行 assess 或 execute --done 收口；Then decision=BLOCKED（或收口文案）明示 roundState 与 roundId、禁止 apply 与 cleanup、指引完成 execute 后
- 场景：未交付工作树在收口与恢复中保留（T11） — Given lane=integration_branch 且未 alreadyIntegrated 且 worktree 有交付改动；When `run execute --done` 收口、或 execute reopen 后重新渲染；Then hasUnappliedChanges 判 hasChanges → worktree 保留并打印 lane 分流文案；重渲染 MUST NOT 触发 clea
- 场景：归档前置门与就绪度按 lane — Given 变更 worktree 在场；When `run archive --done --confirm`（或 flow done 归档子步）与 buildArchiveReadinessReport；Then lane=integration_branch 且 alreadyIntegrated → 放行且就绪度无 pending；lane=integration_b
- 场景：完成回执按 lane — Given formatExecuteSummary 渲染 `Apply:` 行；Then alreadyIntegrated → `integrated (<branch>@<短 commit>)`；integration_branch 未 read
全文：.sillyspec/changes/archive/2026-12-18-master-worktree-delivery-routing/requirements.md#FR-02
最近确认：81c1ea7c

## FR-core-engine-397 执行层防旁路
变更：2026-12-18-master-worktree-delivery-routing
状态：active
摘要：受管子包 assess 不误写 main（T03）；手动普通 apply 全参数组合拒绝（T03/T06/T07）；自举子包原契约放行（T08）；普通变更零回归（T01/T02）
依据决策：D-001@v1、D-004@v1
场景正文：
- 场景：受管子包 assess 不误写 main（T03） — Given lane=integration_branch、worktree 有小规模交付改动；When `worktree assess <change>`；Then 主仓 HEAD、工作区、暂存区三分面与运行前一致，worktree 仍存在；输出「target-branch precheck（只读，不写入）」与命令
- 场景：手动普通 apply 全参数组合拒绝（T03/T06/T07） — Given lane=integration_branch 或 defect；When `worktree apply <change>` 分别带 --force、--merge、--skip-overlap、--stash-dirty、--che；Then 均 ok:false、error 为对应码、errors 含正确命令、主仓与 worktree 零变化
- 场景：自举子包原契约放行（T08） — Given lane=bootstrap_direct；When `worktree assess` / `worktree apply`；Then 与普通变更行为一致（含 SAFE 自动 apply 与 5000 保护），warnings 注明「受管自举子包（bootstrapDirect），按原契约直合默
- 场景：普通变更零回归（T01/T02） — Given lane=ordinary；When assess / apply / 归档门 / cleanup；Then 与改动前行为逐项一致
全文：.sillyspec/changes/archive/2026-12-18-master-worktree-delivery-routing/requirements.md#FR-03
最近确认：81c1ea7c

## FR-core-engine-398 风险审计按交付目标分流
变更：2026-12-18-master-worktree-delivery-routing
状态：active
摘要：普通变更超过 5000 行保护保持（T02）；受管子包超过 5000 行指向集成分支预检（T04）；受管子包 27000+ 行正式路径交付（T05）；预检冲突与前置漂移阻断（T09）；正式集成后三方一致且 main 不受影响（T10）
依据决策：D-003@v1
场景正文：
- 场景：普通变更超过 5000 行保护保持（T02） — Given lane=ordinary 且 diff 规模 >5000 行；When `worktree assess`；Then decision=BLOCKED，reasons 含「超过 5000 硬上限」，不自动 apply
- 场景：受管子包超过 5000 行指向集成分支预检（T04） — Given lane=integration_branch 且 readyForApply 且规模 >5000 行；When `worktree assess`；Then 静态 decision ∈ {SAFE, WARNING}（规模仅 WARNING），命令层预检通过 → 最终 SAFE 并输出预检/正式命令；MUST NOT
- 场景：受管子包 27000+ 行正式路径交付（T05） — Given lane=integration_branch、readyForApply、worktree 含大量测试与生成物（>27000 行）；When `worktree apply <change> --target-branch <b> --repo <r> --expect-tip <tip> --exp；Then ok:true，集成分支 tip 前进，integrated[] 新增 (childId, deliveryRoundId, repo, commit)，回执与
- 场景：预检冲突与前置漂移阻断（T09） — Given lane=integration_branch 且 readyForApply；Then 均零写入（既有 target-apply 前置链，回归验证）
- 场景：正式集成后三方一致且 main 不受影响（T10） — Given T05 正式 apply 成功；When 核对 integrated[] / 回执 / `git log <branch>`，并快照 main HEAD、主仓工作区、暂存区；Then 三方一致；main 与主仓三分面与运行前一致
全文：.sillyspec/changes/archive/2026-12-18-master-worktree-delivery-routing/requirements.md#FR-04
最近确认：81c1ea7c

## FR-core-engine-399 变更规模分类展示
变更：2026-12-18-master-worktree-delivery-routing
状态：active
摘要：四类计数与总数一致；零分类依据时诚实归无法可靠分类；有依据时未命中归其他；脱敏 P3 形态账本副本对照（T12）
依据决策：D-002@v1、D-002@v2、D-003@v1
场景正文：
- 场景：四类计数与总数一致 — Given worktree 相对 diffBase 有 N 个变更文件；When classifyChangeScale 运行（所有 git 调用在 worktreePath 执行，行数统一来自 `git diff --numstat --n；Then files=N，additions/deletions 为 numstat 求和，四类 files 之和=N
- 场景：零分类依据时诚实归无法可靠分类 — Given 仓中无属性命中、无 worktree.scale 配置、meta.supplyFiles 为空；When 分类；Then 所有非二进制文件归 unclassified，sources 标明「none」
- 场景：有依据时未命中归其他 — Given 仓中至少一个分类依据非空（属性/配置/supplyFiles 任一）；When 分类；Then 命中者归 test/generated，未命中的文本文件归 other；二进制（numstat `-\t-`）与未跟踪文件恒归 unclassified 且行数
- 场景：脱敏 P3 形态账本副本对照（T12） — Given test/fixtures/master-ledger-snapshot/ 三文件（ownership invalidated / repos bootstra；When resolveDeliveryRouting 与 classifyChangeScale 对其判定；Then lane=integration_branch、roundState=invalidated、readyForApply=false、alreadyIntegr
全文：.sillyspec/changes/archive/2026-12-18-master-worktree-delivery-routing/requirements.md#FR-05
最近确认：81c1ea7c

## FR-core-engine-400 单一归属来源与两级数据结构
变更：2026-12-18-shared-repo-change-ownership
状态：active
摘要：默认场景；统一入口返回完整结构
依据决策：D-001@v1、D-002@v4、D-006@v1
场景正文：
- 场景：默认场景 — Given 一个活跃或待收口的变更；When 任一消费面需要本变更的文件/hunk 归属面
- 场景：统一入口返回完整结构 — Given 存在 baseline、声明面与提交历史；When 调用 `resolveChangeOwnership`；Then 返回包含 `declarations`、`commits`、`files[].hunks[]`、`snapshot`、`digest` 的快照，且相同输入两次调
全文：.sillyspec/changes/archive/2026-12-18-shared-repo-change-ownership/requirements.md#FR-01
最近确认：c548adb2

## FR-core-engine-401 已提交同文件 hunk 归属区分
变更：2026-12-18-shared-repo-change-ownership
状态：active
摘要：默认场景；双会话不同行
依据决策：D-002@v4、D-006@v1
场景正文：
- 场景：默认场景 — Given 共享仓 `baseline..HEAD` 内同一文件同时包含本变更提交与他侧变更提交的改动；When 解析归属；Then 系统 MUST 按 `git blame` 行归属与 diff hunk 求交，将各 hunk 分别标为 `own`、`foreign` 或 `ambiguou
- 场景：双会话不同行 — Given 本变更改同文件第 1~3 行并提交，他侧改第 20 行并提交；When 解析归属；Then 第 1 个 hunk 为 own（basis=commit-blame），第 2 个 hunk 为 foreign。
全文：.sillyspec/changes/archive/2026-12-18-shared-repo-change-ownership/requirements.md#FR-02
最近确认：c548adb2

## FR-core-engine-402 未提交 hunk 写入声明采集
变更：2026-12-18-shared-repo-change-ownership
状态：active
摘要：默认场景；声明命中与未命中并存；同内容不同位置修改不互相认领；写后态被并行会话污染；同一会话两个变更声明同一文件
依据决策：D-003@v4、D-007@v1
场景正文：
- 场景：默认场景 — Given 会话通过 Write/Edit/MultiEdit 修改项目交付文件；When PreToolUse/PostToolUse 钩子执行；Then 系统 MUST 以 `tool_use_id` 为键记录写前快照，由 tool_input 推导期望写后内容（Write=content；Edit=在 preT
- 场景：声明命中与未命中并存 — Given 同文件工作区 diff 含 hunk1 与 hunk2，本变更 claims 只覆盖 hunk1 的锚点；When 解析归属；Then hunk1 为 own（claim），hunk2 为 ambiguous（unknown）。
- 场景：同内容不同位置修改不互相认领 — Given 同文件第 2 行与第 17 行内容相同，会话 A 改第 2 行、会话 B 改第 17 行为相同新内容；When 解析 A 的归属；Then 仅第 2 行锚点三元匹配为 own，第 17 行不归 A；历史 claim 撤销后同上下文另一位置出现 MUST NOT 匹配（ambiguous）。
- 场景：写后态被并行会话污染 — Given A Pre 读取 V0 → A Edit 写入 V1 → B Edit 写入 V2 → A Post 才执行；When A 的 Post 校验磁盘内容；Then 磁盘 V2 与期望 V1 不一致，A MUST NOT 生成 claim；后续也不得因声明面降级重新认领。
- 场景：同一会话两个变更声明同一文件 — Given 同一 Session 先后为 Change A 与 Change B 修改同一 flow.js（两者均声明该文件），无明确写入期 change 绑定且逆序提升；When 解析归属并提升 claims；Then 无法确定 change 的 claim MUST 判 ambiguous，不得被任一变更永久锁定；两进程并发提升同一 claim 仅一个成功。
全文：.sillyspec/changes/archive/2026-12-18-shared-repo-change-ownership/requirements.md#FR-03
最近确认：c548adb2

## FR-core-engine-403 tick 候选面零夹带
变更：2026-12-18-shared-repo-change-ownership
状态：active
摘要：默认场景；他侧文件被排除
依据决策：D-003@v4、D-004@v4
场景正文：
- 场景：默认场景 — Given 共享主仓工作区存在本变更 own 文件、他侧 dirty 文件与 ambiguous 文件；When 运行 `sillyspec task tick`；Then 候选交付面 MUST 只包含 own 且 working 的非 `.sillyspec` 路径（声明面本身不构成 own）；他侧与 ambiguous 文件 M
- 场景：他侧文件被排除 — Given 本变更 own 文件 A 与他侧 dirty 文件 B；When 执行 task tick；Then 候选面只列 A，不列 B。
全文：.sillyspec/changes/archive/2026-12-18-shared-repo-change-ownership/requirements.md#FR-04
最近确认：c548adb2

## FR-core-engine-404 归档提交清单与蒸馏暂存只含 own 路径
变更：2026-12-18-shared-repo-change-ownership
状态：active
摘要：默认场景；暂存区含他侧文件；蒸馏期间他会话并发写知识文件
依据决策：D-004@v4
场景正文：
- 场景：默认场景 — Given 暂存区同时存在本变更归档/蒸馏产物与他侧变更已暂存文件；When `flow done` 生成归档提交指引或执行 narrowed add；Then pathspec 与 add 清单 MUST 只包含本变更 own 路径；蒸馏归属 MUST 由实际物理写入点生成的凭证（decision-distill/fr
- 场景：暂存区含他侧文件 — Given 暂存区有本变更蒸馏文件 K1 与他侧 K2；When 打印归档提交命令并执行 narrowed add；Then 命令与 add 只含 K1，K2 的暂存状态保持不变。
- 场景：蒸馏期间他会话并发写知识文件 — Given A 执行蒸馏写入 K1 期间 B 写入 K2，A 的写入凭证只含 K1；When 生成 cli-claims 台账；Then 台账只含 K1（不含 K2），目录快照的额外变化只作异常提示。
全文：.sillyspec/changes/archive/2026-12-18-shared-repo-change-ownership/requirements.md#FR-05
最近确认：c548adb2

## FR-core-engine-405 dirty 门与冻结面按归属分流
变更：2026-12-18-shared-repo-change-ownership
状态：active
摘要：默认场景；签收后新增 hunk
依据决策：D-002@v4、D-004@v4
场景正文：
- 场景：默认场景 — Given 工作区 dirty 文件分别属于本变更 own、他侧声明与 ambiguous；When `flow done` 执行 dirty 门与冻结；Then 系统 MUST 先保留既有 deliverable-scope 收窄（面外 dirty 仅作 `dirtyOutsideFace` advisory 不阻断）与
- 场景：签收后新增 hunk — Given 已 `--accept-dirty-gap` 签收 hunk1 锚点，之后同文件出现 hunk2 或撤销后在不同位置重复相同修改；When 重跑 `flow done`；Then 新修改仍被列为缺口（三元锚点不同）。
全文：.sillyspec/changes/archive/2026-12-18-shared-repo-change-ownership/requirements.md#FR-06
最近确认：c548adb2

## FR-core-engine-406 module-impact 与评审漂移改用归属面
变更：2026-12-18-shared-repo-change-ownership
状态：active
摘要：默认场景；他侧提交不误报漂移
依据决策：D-004@v4
场景正文：
- 场景：默认场景 — Given 共享仓存在混合提交（本变更 + 他侧）；When 生成 module-impact 或比较冻结面/评审锚；Then module-impact 输入 MUST 只含 ownership own 文件面（own 面为空时 MUST 沿用返回 null，且 MUST NOT 改动
- 场景：他侧提交不误报漂移 — Given 冻结后他侧会话提交了不含本变更 hunk 的提交；When 检测漂移；Then 判定为未漂移。
全文：.sillyspec/changes/archive/2026-12-18-shared-repo-change-ownership/requirements.md#FR-07
最近确认：c548adb2

## FR-core-engine-407 兼容、降级与不新增门禁
变更：2026-12-18-shared-repo-change-ownership
状态：active
摘要：默认场景；无钩子声明且存在非钩子编辑者
依据决策：D-004@v4、D-005@v1
场景正文：
- 场景：默认场景 — Given 环境无钩子声明、无 baseline、非 git 仓库，或本仓仅此一个活跃变更；When 任一消费面触发归属解析；Then 系统 MUST 不新增阻断门禁：仅当无 git 仓库或无 baseline 时 MUST 标 `legacyFallback=true` 并回退旧逻辑（环境性不
- 场景：无钩子声明且存在非钩子编辑者 — Given git 可用、本仓只有一个活跃变更、另有无 Hook 的编辑者改动文件；When 解析未提交 hunk；Then 无法验证锚点的 hunk 标为 ambiguous，不自动纳入本变更提交候选或冻结面，流程不报错；`--freeze-dirty` 显式声明仍可把声明面内 di
全文：.sillyspec/changes/archive/2026-12-18-shared-repo-change-ownership/requirements.md#FR-08
最近确认：c548adb2

## FR-core-engine-408 master-cli.js 三处新写绑定均含 `base`（= 写入时默认分支 HEAD），revalidate 路径对存量无 base 绑定回填
变更：2026-12-20-bootstrap-binding-base-field
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-bootstrap-binding-base-field/requirements.md#FR-01
最近确认：723daf070999121793bcb38c8c7ee31cc7d5220a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-20-bootstrap-binding-base-field:flow:测试绑定FR-01
  tests: test/master-cli-branch.test.mjs「branch create：命名空间/归属/baseBindings/事件/幂等复用/upsert 保留 T2 字段（main 默认分支）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-20-bootstrap-binding-base-field
  status: active

## FR-core-engine-409 test/master-cli-branch.test.mjs 新增断言：create/rebind/attest 绑定含 base；`assessParentDeliveries` 对 CLI 写出的自举绑定判 bound（不再 base_stale）
变更：2026-12-20-bootstrap-binding-base-field
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-bootstrap-binding-base-field/requirements.md#FR-02
最近确认：723daf070999121793bcb38c8c7ee31cc7d5220a

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-20-bootstrap-binding-base-field:flow:测试绑定FR-02
  tests: test/master-cli-branch.test.mjs「自举绑定 base 字段 × 合入门回环：create 写出的绑定过 verifyCurrentRoundIntegrated；存量无 base 绑定经复用重验回填（2026-12-20-bootstrap-binding-base-field）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-20-bootstrap-binding-base-field
  status: active

## FR-core-engine-410 node --test test/master-cli-branch.test.mjs test/master-branch-ops.test.mjs test/master-cli-start-child.test.mjs 全绿；既有断言零改动语义（只增字段）
变更：2026-12-20-bootstrap-binding-base-field
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-bootstrap-binding-base-field/requirements.md#FR-03
最近确认：723daf070999121793bcb38c8c7ee31cc7d5220a

## FR-core-engine-411 主仓真实 MASTER：重跑 rebind/attest 后 merge-to-main 不再报 round_delivery_bootstrap_base_stale
变更：2026-12-20-bootstrap-binding-base-field
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-20-bootstrap-binding-base-field/requirements.md#FR-04
最近确认：723daf070999121793bcb38c8c7ee31cc7d5220a

## FR-core-engine-412 parseJointAcceptanceReport 接受 children: []（非数组仍拒；条目结构校验不变）
变更：2026-12-21-master-joint-gate-zero-children
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-master-joint-gate-zero-children/requirements.md#FR-01
最近确认：a1773b013028c8e5d217fa20b4ab7a3708e84c7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-master-joint-gate-zero-children:flow:测试绑定FR-01
  tests: test/master-evidence.test.mjs「C-E30 零子包父包（single-change-with-triage）联验」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-master-joint-gate-zero-children
  status: active

## FR-core-engine-413 零子包父包 + 绑定吻合的 children: [] 报告 → collectAndAcceptJoint accepted，joint-acceptance.json 落盘 requiredChildren=0，verifyJointBeforeArchive 通过
变更：2026-12-21-master-joint-gate-zero-children
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-master-joint-gate-zero-children/requirements.md#FR-02
最近确认：a1773b013028c8e5d217fa20b4ab7a3708e84c7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-master-joint-gate-zero-children:flow:测试绑定FR-02
  tests: test/master-evidence.test.mjs「C-E30 零子包父包（single-change-with-triage）联验」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-master-joint-gate-zero-children
  status: active

## FR-core-engine-414 零子包父包 + 报告带任何子包条目 → children_extra 阻断（仍拒伪造子包）
变更：2026-12-21-master-joint-gate-zero-children
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-master-joint-gate-zero-children/requirements.md#FR-03
最近确认：a1773b013028c8e5d217fa20b4ab7a3708e84c7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-master-joint-gate-zero-children:flow:测试绑定FR-03
  tests: test/master-evidence.test.mjs「C-E30 零子包父包（single-change-with-triage）联验」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-master-joint-gate-zero-children
  status: active

## FR-core-engine-415 缺报告时打印的绑定模板对零子包输出 children: []，照抄即可通过
变更：2026-12-21-master-joint-gate-zero-children
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-master-joint-gate-zero-children/requirements.md#FR-04
最近确认：a1773b013028c8e5d217fa20b4ab7a3708e84c7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-master-joint-gate-zero-children:flow:测试绑定FR-04
  tests: test/master-evidence.test.mjs「C-E30 零子包父包（single-change-with-triage）联验」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-master-joint-gate-zero-children
  status: active

## FR-core-engine-416 有子包父包行为不变：test/master-evidence.test.mjs、test/master-joint-merge-gate.test.mjs、test/master-lifecycle-e2e.test.mjs 全绿
变更：2026-12-21-master-joint-gate-zero-children
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-21-master-joint-gate-zero-children/requirements.md#FR-05
最近确认：a1773b013028c8e5d217fa20b4ab7a3708e84c7d

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-21-master-joint-gate-zero-children:flow:测试绑定FR-05
  tests: test/master-evidence.test.mjs | test/master-joint-merge-gate.test.mjs | test/master-lifecycle-e2e.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-21-master-joint-gate-zero-children
  status: active

## FR-core-engine-417 cancel-child 真实失效与终态冻结（派单 #1 / D-001@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-001@v1、D-011@v1、D-015@v1
场景正文：
- 场景：默认场景 — Given 子包 roundState=delivered 且持有有效 deliveryRoundId；When 执行 `master cancel-child <child> --change <父包> --reason <文本> [--expect-round <r>]；Then 持 master 锁内复核 `--expect-round`（不符 `precondition_round_mismatch` 零写）→ 终态冻结守卫（父包归档
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-01
最近确认：d95e11dc

## FR-core-engine-418 revert-child 已集成子包独立回退（派单 #2 / D-002@v1 / D-016@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-002@v1、D-011@v1、D-014@v2、D-015@v1、D-016@v1
场景正文：
- 场景：默认场景 — Given 子包在集成分支 `branches[repo].integrated[]` 有当前轮次记录且 `lastMerge.status≠merged`；When 执行 `master branch revert-child --change <父包> --child <id> --repo <key> [--expect；Then 锁内重验 tip+round（`--expect-round` 严格对照子包当前 `deliveryRoundId`，不符 `precondition_roun
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-02
最近确认：d95e11dc

## FR-core-engine-419 status --json 透传 required（派单 #3 / D-003@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-003@v1、D-015@v1
场景正文：
- 场景：默认场景 — Given `master status --json`；Then `children[]` 每条含 `required: boolean`，值等于 `inspectChild().required`（`child.requir
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-03
最近确认：d95e11dc

## FR-core-engine-420 apply --target-branch 零交付四分类（派单 #4 / D-004@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-004@v1、D-008@v1
场景正文：
- 场景：默认场景 — Given `worktree apply <child> --target-branch <b>` 且 worktree 相对基线零交付面变更；Then 锁内先判 `integrated[]` 同 (childId, deliveryRoundId) 记录在场且 commit 为 tip 祖先 → `noop=a
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-04
最近确认：d95e11dc

## FR-core-engine-421 worktree doctor 可编排（派单 #5 / D-005@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-005@v1
场景正文：
- 场景：默认场景 — Given `worktree doctor [--fix] [--stale-hours N] [--change <name>] [--json]`；Then `--json` 输出 `{issues[], fixed[], unfixable[]}`；stale 判定要求 `ageHours>staleHours ∧
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-05
最近确认：d95e11dc

## FR-core-engine-422 敏感操作执行前置条件与仓范围显式化（派单 #6 / D-006@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-002@v1、D-006@v1、D-007@v1、D-008@v1、D-011@v1、D-016@v1、D-017@v2
场景正文：
- 场景：默认场景 — Given `sync-main | merge-to-main | drop | revert-child | revert-merge | apply --target；Then 在锁内、任何 git/账本写入前 `verifyPreconditions` 重验：不符 → `precondition_tip_mismatch` / `pr
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-06
最近确认：d95e11dc

## FR-core-engine-423 revert-merge 与 drop cleanupOnly（派单 #7 / D-007@v1 / D-017@v2）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-007@v1、D-011@v1、D-017@v2
场景正文：
- 场景：默认场景 — Given `master branch revert-merge --change <父包> --repo <key> --commit <sha> [--expect-；Then 锁内：`lastMerge.status==='reverted'` 时要求 `--commit === lastMerge.reverted`（原 merge
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-07
最近确认：d95e11dc

## FR-core-engine-424 apply 幂等与崩溃恢复（派单 #8 / D-008@v1 / D-014@v2 / D-015@v1 / D-016@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-001@v1、D-004@v1、D-006@v1、D-008@v1、D-010@v1、D-011@v1、D-014@v2、D-015@v1、D-016@v1
场景正文：
- 场景：默认场景 — Given `worktree apply --target-branch` 临界区；Then 改为 `withMainRepoLock` 内嵌 `withStrictLock({kind:'master', key: parentId})`（锁序 mai
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-08
最近确认：d95e11dc

## FR-core-engine-425 复用边界与验证边界（统一约束 / D-009@v1 / D-010@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-001@v1、D-002@v1、D-006@v1、D-007@v1、D-008@v1、D-009@v1、D-010@v1、D-011@v1
场景正文：
- 场景：默认场景 — Given 全部新原语；Then 状态只写 `master-ownership.json` 与 `master-branch.json`；锁只用 `withMainRepoLock` / `wi
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-09
最近确认：d95e11dc

## FR-core-engine-426 revert 后同轮次防自动再集成与受控重新启用（D-015@v1 / 补充核实第 2 项）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-015@v1
场景正文：
- 场景：默认场景 — Given revert-child 已把 `(childId, deliveryRoundId)` 从 integrated[] 移除且 `revertedChild[]；When P3 `integration_pending` 重新派发 `apply --target-branch`，或用户/审批链显式执行 `master branch；Then ① CLI 硬拒：`apply --target-branch` 锁内查 tombstone → `reverted_round_requires_reinst
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-10
最近确认：d95e11dc

## FR-core-engine-427 默认分支检出保护与并发分支身份（D-017@v2 / 补充核实第 4 项 + 外部发现二）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
依据决策：D-017@v2
场景正文：
- 场景：默认场景 — Given `revert-merge` 与 `merge-to-main` 推进默认分支（`defBranch`）至新提交；When 默认分支当前被某工作树检出（含主仓当前检出 main）且有/无未提交改动；或工作树定位后其他会话切到相同 SHA 的其他分支/detached HEAD；Then 统一经 `advanceDefaultBranch({ repoRoot, defBranch, defHead, newCommit, casFailedCo
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-11
最近确认：d95e11dc

## FR-core-engine-428 sync-main 线性重放不重复重放已进入默认分支历史的公共提交（D-024@v1 / D-025@v1 / 2026-12-19 r5 外部复现返修）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 集成分支第一父链上存在「同 SHA 已进入默认分支历史」的公共提交（main 持续推进、集成分支曾被快进/重放吸收公共提交），账本 `branches[].ba；When 执行 `master branch sync-main --change <父包> --repo <key>`（含 `--expect-tip` 锁内重验）；Then ① `linearReplayOnto` 重放集 MUST 为 `git rev-list --reverse --first-parent ^<onto> <
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-12
最近确认：d95e11dc

## FR-core-engine-429 交付处置唯一权威判定源——逐轮次区分「曾合入」与「当前交付完整合入」，drop/revert/merge/sync/快照同源消费（D-027@v1 / 2026-12-19 r6 P0 返修）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 集成分支上 r1 已经 merge-to-main 合入（`lastMerge.status=merged`），之后子包签发新轮次 r2 并 apply 到集成；When 任何消费者需要判定「当前集成交付是否已处置」——`master branch drop`、`revert-child`、`merge-to-main`、`syn；Then ① 判定 MUST 来自唯一权威源 `assessBranchDelivery({repoRoot, rec})`（src/master-branch-ops.
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-13
最近确认：d95e11dc

## FR-core-engine-430 父包归档硬门与放弃交付正式审批——入口/准入/终写/自愈/旁路同源，历史 MASTER 与普通变更零约束（D-028@v1 / 用户 2026-12-19 批准）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — Given 父包为存在受管集成交付事实的 MASTER（`changes/<父包>/master-branch.json` 在场且有 `branches[]` 记录），且某；When 执行归档入口 `verifyJointBeforeArchive`（`run archive`）、准入 `checkAdmission(act=archive)；Then ① 四类入口 MUST 消费同一 `verifyDeliveriesDisposed({specBase, parentDir})`：逐仓 state ∈ {n
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-14
最近确认：d95e11dc

## FR-core-engine-431 merge-to-main 机器可读合入证据——回执 `merged[].evidence` 与账本 `lastMerge.rounds/targetTip`，P3 不得以 `lastMerge.status=merged` 补记 executed（D-029@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — When `master branch merge-to-main --change <父包> --repo <key> --json` 执行；Then ① 成功合入：账本 `lastMerge` MUST 写 `{status:'merged', commit, at, defBranch, defHeadBe
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-15
最近确认：d95e11dc

## FR-core-engine-432 合入前联合验收统一判定源——merge-to-main 须以「联验当前有效 + 必需子包精确对应 + 证据完整 + git 四元组」全部成立为前提，已归档子包不阻断，锁内写前重验（D-030@v1 / D-031@v1 / 2026-12-19 r7 P0 返修）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — When `master branch merge-to-main --change <父包> --repo <key> --json` 执行（任何允许默认分支实际推进的；Then ① 合入前 MUST 消费唯一判定源 `verifyJointForMerge({specBase, parentId, cwd})`（`src/master-
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-16
最近确认：d95e11dc

## FR-core-engine-433 当前轮次交付证据——已签发 delivered 轮次须在归属仓集成分支有当前 integrated 条目；联验/归档/幂等/drop/清理同源 fail-closed；每仓推进前完整重验（D-032@v1 / D-033@v1 / 2026-12-19 r8 P0/P1 返修）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — When 任一入口判定「联合验收有效」或「当前交付已处置」或「已合入」（merge-to-main / already_merged 幂等 / 归档门 verifyJoi；Then ① MUST 消费 `verifyCurrentRoundIntegrated({specBase, parentId, parentDir?})`：对 act
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-17
最近确认：d95e11dc

## FR-core-engine-434 复用须核验当前 tip 实际交付内容；交付提交脱链/bootstrap 跨仓绑定 fail-closed；unmanaged 显式处置（D-034@v1 / D-035@v1 / D-036@v1 / 2026-12-19 r9 P0/P1 返修；task-49 审查返修 D-037@v1 / D-038@v1 / D-039@v1）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — When `worktree apply --target-branch` 判定同内容复用、或任一入口以 integrated 当前条目作为「当前轮次已集成」证据、或 b
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-18
最近确认：d95e11dc

## FR-core-engine-435 bootstrap 证据核验统一生产契约（evidence.commit + 仓库 base + 存活性）；形态 B 同内容复用 fail-closed（D-040@v1 / D-041@v1 / 2026-12-20 r10 P0 返修）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — When bootstrapDirect 子包以 `branches[repo].baseBindings[]` 作为自举交付证据被 `verifyCurrentRoun；Then ① bootstrap 核验 MUST 消费生产契约字段：绑定 `evidence.commit`（交付证据提交）MUST 存在、在归属仓可解析且为该仓默认分支
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-19
最近确认：d95e11dc

## FR-core-engine-436 自举子包删除面判定以本子包交付面为准（D-042@v1 / 2026-12-21 r11 P1 返修）
变更：2026-12-18-master-integration-reliability
状态：active
摘要：默认场景
场景正文：
- 场景：默认场景 — When bootstrapDirect 子包以 change-patch / apply-manifest 作为交付证据被 `evaluateLiveness` 核验存；Then ① 路径同时在 `files` 与 `deleted`（删除交付）时 MUST 由 `deleted` 循环判删除面（`blobId(defHead, f) !
全文：.sillyspec/changes/archive/2026-12-18-master-integration-reliability/requirements.md#FR-20
最近确认：d95e11dc

## FR-core-engine-437 交付架构评估证据块结构校验
变更：2026-12-21-master-delivery-boundary-routing
状态：active
摘要：延期提案缺证据块；交付单元覆盖不全；延期映射不完整；延期分类与触发条件；viable 非法形态静默不展示（用户实证 P2-1）
依据决策：D-001@v2、D-006@v1、D-012@v1
场景正文：
- 场景：延期提案缺证据块 — Given `delivery-proposal.json` 的 items 含 disposition 为 `deferred` 或 `cancelled` 的交付项；When `ensureDeliveryPendingQuestion` 即将挂起新问题（首次 delivery-split 或承诺级变动复评）；Then CLI MUST 抛 `BoundaryError('proposal_invalid')` 且错误明细含 `architecture_assessment_m
- 场景：交付单元覆盖不全 — Given 证据块在场但 `deliveryUnits[].sourceRef` 未覆盖全部 `sourceRefs[].id`；When `validateArchitectureAssessment` 执行；Then MUST 返回 `delivery_units_incomplete`；`independentValue`/`governanceNeed` 非 boolea
- 场景：延期映射不完整 — Given items 中某 `deferred` 项在 `deferrals[]` 无对应条目，或对应多条；When 校验执行；Then MUST 返回 `deferral_mapping_incomplete`
- 场景：延期分类与触发条件 — Given `deferrals[].kind` 非 `committed-followup|excluded|optional-vision|data-dependent；When 校验执行
- 场景：viable 非法形态静默不展示（用户实证 P2-1） — Given `masterAlternative.viable` 为字符串 `"true"`（或缺失 / null）；When `validateArchitectureAssessment` 执行；Then MUST 返回 `master_alternative_invalid`——不得放任到 `renderMasterAlternative` 的 `=== tru
全文：.sillyspec/changes/archive/2026-12-21-master-delivery-boundary-routing/requirements.md#FR-01
最近确认：edf12512

## FR-core-engine-438 MASTER 备选信息展示、校验三处共用与裁决留痕持久化
变更：2026-12-21-master-delivery-boundary-routing
状态：active
摘要：viable=true 展示；确认期间改提案绕过（用户复现 P1-1）；批准前实时复核；留痕三态持久化（用户审查 P1-3）；viable=false 或存量无字段零输出
依据决策：D-002@v1、D-009@v1、D-011@v1
场景正文：
- 场景：viable=true 展示 — Given 证据块 `masterAlternative.viable=true` 且 `summary` 非空；When 挂起新问题；Then question 与账本 `pendingQuestion` MUST 记 `masterAlternativeShown: true` 与 `masterAl
- 场景：确认期间改提案绕过（用户复现 P1-1） — Given 已挂起 delivery-split 问题，等待期间提案被改为含 deferred 且无证据块的版本；When 用户以任意回答触发 `interceptDeliveryConfirmation` 且 digest 失配；Then CLI MUST 在刷新 pendingQuestion **之前**调用 `validateArchitectureAssessment`——`!ok` 则不
- 场景：批准前实时复核 — Given digest 匹配且回答为合法 approve token，但盘上提案此刻缺证据块（①② 之后的 TOCTOU）；When `parseDeliveryDecision` 得 approve；Then CLI MUST 在调 `approveDelivery` 前再次校验——`!ok` 则 blocked 不批准、账本零写入
- 场景：留痕三态持久化（用户审查 P1-3） — Given 挂起时 `masterAlternativeShown=true`、`masterAlternativeSummary` 非空、`masterAlternati；When 提案被批准（`approveDelivery` step1 / step3 完成）；Then 账本 `decisions[]` 的 approved 条目与 `revisions[]` 对应条目 MUST 均含三字段 `masterAlternative
- 场景：viable=false 或存量无字段零输出 — Given `viable=false`，或存量 `pendingQuestion` 无 `masterAlternativeShown` 字段；When 渲染执行；Then MUST 零输出备选块
全文：.sillyspec/changes/archive/2026-12-21-master-delivery-boundary-routing/requirements.md#FR-02
最近确认：edf12512

## FR-core-engine-439 存量在途延期变更兼容
变更：2026-12-21-master-delivery-boundary-routing
状态：active
摘要：baseline 无承诺级变动零触发；承诺级变动复评要求补齐
依据决策：D-004@v1
场景正文：
- 场景：baseline 无承诺级变动零触发 — Given 变更已有批准 baseline 且当前提案相对基线无承诺级变动、无证据块；When `--wait` 路径执行 `ensureDeliveryPendingQuestion`；Then MUST NOT 调用证据块校验，返回 `question: null`（与改动前一致）
- 场景：承诺级变动复评要求补齐 — Given 已有 baseline 的变更提案发生承诺级变动且无证据块；When 即将挂起 `delivery-reassessment`；Then MUST 抛 `proposal_invalid` 要求补齐证据块，不挂起
全文：.sillyspec/changes/archive/2026-12-21-master-delivery-boundary-routing/requirements.md#FR-03
最近确认：edf12512

## FR-core-engine-440 提示词五步分离与分期语义
变更：2026-12-21-master-delivery-boundary-routing
状态：active
摘要：有序五步；三条件文本不变；实施分期与交付分期区分；分期表述语义；四方案比较与四类延期
依据决策：D-006@v1
场景正文：
- 场景：有序五步 — Given `src/stages/brainstorm.js`「加载项目上下文」步「交付边界前置核对」；When 渲染；Then MUST 按序含 ①原始需求范围 ②交付单元识别 ③MASTER 编排必要性 ④本期范围与延期取舍 ⑤执行模式与规模；②的判断对象 MUST 显式为「全部原始项
- 场景：三条件文本不变 — Given D-016@v1 三条件；When 第③步渲染；Then 三条件措辞 MUST 与改动前逐字一致（不降门槛、不增条件）；「仅因工作量/复杂度/文件数/模块数/角色数/页面数/上下文压力/并行开发不得建议 MASTER」
- 场景：实施分期与交付分期区分 — Given 第④步；When 渲染；Then MUST 含「实施分期（同一交付结果分步骤 / 分 Wave，统一验收）」与「交付分期（可独立验收成果 / 不同交付时间或生命周期 / 需后续依赖管理或联合验收
- 场景：分期表述语义 — Given 第③步；When 渲染；Then MUST 含「分期表述（分三期 / 先做第一期 / 后面再做 / 单独立项）不得自动解释为拒绝 MASTER」与「用户明确『本次只做一期，其余不纳入本次整体交付
- 场景：四方案比较与四类延期 — Given 第④步；When 渲染；Then MUST 含四方案比较要求（单变更完整承接 / 单变更 + 明确延期 / MASTER 统一管理分期实施 / MASTER 管确定性交付 + 实验性事项延期——
全文：.sillyspec/changes/archive/2026-12-21-master-delivery-boundary-routing/requirements.md#FR-04
最近确认：edf12512

## FR-core-engine-441 审查清单第三方向、盲测矩阵与真实执行
变更：2026-12-21-master-delivery-boundary-routing
状态：active
摘要：brainstorm checklist 新条目；flow 审查项同步；盲测矩阵在场；盲测真实执行（用户审查 P1-4——矩阵文档 ≠ 实测）
依据决策：D-005@v1、D-013@v1
场景正文：
- 场景：brainstorm checklist 新条目 — Given `REVIEW_CHECKLISTS.brainstorm`；When 读取；Then MUST 含「延期绕过 MASTER 评估」条目，核查点含：证据块在场与全覆盖 / `required=false` 的 rationale 对全部交付单元评估
- 场景：flow 审查项同步 — Given `SCOPE_ITEM_L1` / `SCOPE_ITEM_L2`；When 读取；Then MUST 含延期绕过核查方向（证据块 / kind / viable 对照原始来源）
- 场景：盲测矩阵在场 — Given `docs/sillyspec/flows/master-acceptance.md`；When 读取；Then MUST 含 adr-01～07 防漏触发（含 adr-07 Micro 原文重放）+ adr-08～11 边界样本 + aot01～10 防误触发回归声明；每
- 场景：盲测真实执行（用户审查 P1-4——矩阵文档 ≠ 实测） — Given task-01～06 全部完成；When task-07 执行；Then MUST 以干净上下文子代理、隔离仓、真实 CLI 实跑 21 样本（aot01～10 + adr-01～07 + adr-08～11），每样本落盘四件证据：提
全文：.sillyspec/changes/archive/2026-12-21-master-delivery-boundary-routing/requirements.md#FR-05
最近确认：edf12512

## FR-core-engine-442 轻量道统一前门接入证据块校验
变更：2026-12-21-master-delivery-boundary-routing
状态：active
摘要：轻量道含延期提案被拦（用户实测 P1-2）；轻量道无延期零触及；thin_approved 三态留痕
依据决策：D-010@v1、D-011@v1
场景正文：
- 场景：轻量道含延期提案被拦（用户实测 P1-2） — Given `delivery-proposal.json` items 含 deferred 且无证据块；When `flow start` / `flow approve` / autopilot / 收口任一路径经 `flowBoundaryStructureCheck`；Then violations MUST 含「整体交付架构评估校验失败」前缀的错误明细；`recordThinLaneBoundaryOnApprove` MUST 不写
- 场景：轻量道无延期零触及 — Given 提案 items 全 in-scope / split-child 且无证据块；When 经 `flowBoundaryStructureCheck`；Then `validateArchitectureAssessment` 返回 ok，violations 零新增，start / approve / autopilo
- 场景：thin_approved 三态留痕 — Given 轻量道批准含延期提案（证据块合法）；When `recordThinLaneBoundaryOnApprove` 写账本；Then `thin_approved` decision MUST 记 `masterAlternativeShown`（CLI 是否在 approve 输出渲染备选块
全文：.sillyspec/changes/archive/2026-12-21-master-delivery-boundary-routing/requirements.md#FR-07
最近确认：edf12512

## FR-core-engine-443 文档同步
变更：2026-12-21-master-delivery-boundary-routing
状态：active
摘要：file-lifecycle 登记
依据决策：D-001@v2、D-002@v1
场景正文：
- 场景：file-lifecycle 登记 — Given 新字段落盘；When 读取 `docs/sillyspec/file-lifecycle.md`；Then MUST 登记 `architectureAssessment`（`delivery-proposal.json` 顶层可选键，不进 manifest dige
全文：.sillyspec/changes/archive/2026-12-21-master-delivery-boundary-routing/requirements.md#FR-06
最近确认：edf12512

## FR-core-engine-444 resolveChangeOwnership 不再在文件级或提交级循环内调用 git：已提交面与工作区面的 hunk 解析改为一次全量 diff -U0 后按文件切分，blob 读取改为批量调用（hash-object --stdin-paths / ls-files -s 全量 / cat-file --batch），对 N 个脏文件的仓库 git 子进程调用次数为常数级而非随 N 线性增长
变更：2026-12-24-change-ownership-batch-git
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-change-ownership-batch-git/requirements.md#FR-01
最近确认：f0706a88ecac26e33662c5b36f26a3ccfbeced96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-change-ownership-batch-git:flow:测试绑定FR-01
  tests: test/change-ownership-batch.test.mjs「T04：git 调用次数不随脏文件数线性增长」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-change-ownership-batch-git
  status: active

## FR-core-engine-445 批量化后归属快照的 declarations/commits/files/snapshot/digest/degraded 字段与批量化前对同一仓库态的解析结果一致，既有 test/change-ownership*.test.mjs 与 test/autotick-flow-done-attribution.test.mjs 全部通过且不修改其断言语义
变更：2026-12-24-change-ownership-batch-git
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-change-ownership-batch-git/requirements.md#FR-02
最近确认：f0706a88ecac26e33662c5b36f26a3ccfbeced96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-change-ownership-batch-git:flow:测试绑定FR-02
  tests: test/change-ownership-batch.test.mjs「T05：批量化快照归属语义与 digest 稳定」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-change-ownership-batch-git
  status: active

## FR-core-engine-446 新增回归测试：构造含多个脏文件与多个提交的 fixture 仓，断言 git 调用次数不随文件数增长，并断言 hunk 归属结果与逐文件口径逐字节一致
变更：2026-12-24-change-ownership-batch-git
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-change-ownership-batch-git/requirements.md#FR-03
最近确认：f0706a88ecac26e33662c5b36f26a3ccfbeced96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-change-ownership-batch-git:flow:测试绑定FR-03
  tests: test/change-ownership-batch.test.mjs「T03：hashObjectsBatch 与 lsFilesStageBatch 与逐文件口径一致」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-change-ownership-batch-git
  status: active

## FR-core-engine-447 对当前共享主仓（100+ 范围外 dirty 文件）实测单次 resolveChangeOwnership 墙钟不超过 2 秒（修复前约 34 秒），实测数据记入 design 执行期事实
变更：2026-12-24-change-ownership-batch-git
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-change-ownership-batch-git/requirements.md#FR-04
最近确认：f0706a88ecac26e33662c5b36f26a3ccfbeced96

## FR-core-engine-448 cmdFlowDone 及 flow-preflight 对归属快照的消费口径不变：legacyFallback / degraded / degradedReasons 语义不变，解析失败仍回退 null 走旧口径
变更：2026-12-24-change-ownership-batch-git
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-change-ownership-batch-git/requirements.md#FR-05
最近确认：f0706a88ecac26e33662c5b36f26a3ccfbeced96

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-change-ownership-batch-git:flow:测试绑定FR-05
  tests: test/autotick-flow-done-attribution.test.mjs
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-change-ownership-batch-git
  status: active

## FR-core-engine-449 完整态异版本的 AGENTS.md 可通过 sillyspec init --refresh-instructions 刷新到当前版本模板：与新模板同名的 ## 节以新模板为准，旧文件中标题不在新模板的 ## 节（仓特定节）必须原样保留并追加在新模板之后，刷新前必须在同目录备份旧文件，刷新后重跑同版本必须幂等不写文件
变更：2026-12-24-agent-instructions-refresh
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-agent-instructions-refresh/requirements.md#FR-01
最近确认：e1d4c577a351a885a89d3505bed8ba466f7b8866

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-agent-instructions-refresh:flow:测试绑定FR-01
  tests: test/init-agents-injection.test.mjs「Case 12: --refresh-instructions 完整态异版本 → 同目录备份后合并刷新、重跑同版本幂等不写」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-agent-instructions-refresh
  status: active

## FR-core-engine-450 不带 --refresh-instructions 的 init 对完整态异版本行为不变（仍不覆盖），但提示文案必须给出 sillyspec init --refresh-instructions 命令而非「删文件重跑」；追加态 / 同版本 / 无标记三态行为零变化，既有 init 测试全部通过且不改断言
变更：2026-12-24-agent-instructions-refresh
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-agent-instructions-refresh/requirements.md#FR-02
最近确认：e1d4c577a351a885a89d3505bed8ba466f7b8866

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-agent-instructions-refresh:flow:测试绑定FR-02
  tests: test/init-agents-injection.test.mjs「Case 1: AGENTS.md 无文件 → 写完整模板 + 顶部版本注释」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-agent-instructions-refresh
  status: active

## FR-core-engine-451 版本落后必须有可发现点：sillyspec doctor 对 AGENTS.md 与 CLAUDE.md 指引版本落后于 CLI 版本报 WARN 并在修复动作给出刷新命令；sillyspec flow start 入口在 AGENTS.md 版本落后时打印且仅打印一行提示，检查异常不得阻断命令
变更：2026-12-24-agent-instructions-refresh
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-agent-instructions-refresh/requirements.md#FR-03
最近确认：e1d4c577a351a885a89d3505bed8ba466f7b8866

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-agent-instructions-refresh:flow:测试绑定FR-03
  tests: test/instruction-freshness.test.mjs「T03：instructionFreshnessHint——落后一行文案、当前与缺失为 null」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-agent-instructions-refresh
  status: active

## FR-core-engine-452 刷新产物以 templates/agents-instruction.md 为准必须含 micro 选道行（「micro / 极简 / 不用写三件文档」与 --micro）；最终验收用两个真实需求自然语言重放（不给执行 Agent 任何 CLI 提示）确认能正确进入 --micro，重放为人工/会话验收不进自动化断言
变更：2026-12-24-agent-instructions-refresh
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-agent-instructions-refresh/requirements.md#FR-04
最近确认：e1d4c577a351a885a89d3505bed8ba466f7b8866

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-agent-instructions-refresh:flow:测试绑定FR-04
  tests: test/init-agents-injection.test.mjs「Case 13: 刷新产物含 micro 选道行与 --micro（以当前包模板为准）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-agent-instructions-refresh
  status: active

## FR-core-engine-453 CLAUDE.md 口径：指针态头版本落后照常刷头版本（既有行为）；旧完整态（无 @AGENTS.md 导入）不自动迁移，doctor 报 WARN 并给迁移指引
变更：2026-12-24-agent-instructions-refresh
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-agent-instructions-refresh/requirements.md#FR-05
最近确认：e1d4c577a351a885a89d3505bed8ba466f7b8866

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-agent-instructions-refresh:flow:测试绑定FR-05
  tests: test/doctor-instruction-freshness.test.mjs「T01：detectInstructionFreshness——落后 WARNING 带修复命令 / 当前 PASSED / 无指引跳过 / legacy-full WARNING」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-agent-instructions-refresh
  status: active

## FR-core-engine-454 micro 自动升档对测试文件不再一刀切：仅「修改既有测试文件且无弱化信号」不升档；弱化信号 = 用例数净减少、非空 expect/断言行净减少、新增行含 skip/only/todo/xfail 类标记；新增 / 删除 / 重命名测试文件、或 patch 无法按文件切分时仍升档
变更：2026-12-24-micro-escalation-governance
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-escalation-governance/requirements.md#FR-01
最近确认：09c12285594038c0d2a189405d793dc8329d660e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-escalation-governance:flow:测试绑定FR-01
  tests: test/flow-micro-escalation.test.mjs「classifyTestFileEdits：无弱化的既有断言修改不升档；用例净减 / 断言净减 / skip-only-todo-xfail 标记升档；新增 / 删除 / 重命名 / 不可切分保守升档」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-escalation-governance
  status: active

## FR-core-engine-455 内容信号区分内部实现与对外契约：micro 升档改用独立的收窄信号（仅导出 / 公开声明、入口、权限、不可逆 DDL 与路径原语），非导出的内部函数 / 类型声明不再触发；risk-recheck 等非 micro 消费面所用 DECLARATION_RE 与 PERMISSION_RE 常量与行为零变化
变更：2026-12-24-micro-escalation-governance
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-escalation-governance/requirements.md#FR-02
最近确认：09c12285594038c0d2a189405d793dc8329d660e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-escalation-governance:flow:测试绑定FR-02
  tests: test/risk-recheck.test.mjs「已有文件内声明/入口变化触发 missed，已展开维度不报」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-escalation-governance
  status: active

## FR-core-engine-456 升档骨架回填 micro_anchor：escalateToV3 生成的 proposal / requirements / design 必须含 micro_anchor 的 title / input / criteria / scope / approach / risk（不再是空模板），design 骨架预置四维节与逐字问题原文，flow verify-drafts 对该骨架的结构检查与批准门同判定
变更：2026-12-24-micro-escalation-governance
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-escalation-governance/requirements.md#FR-03
最近确认：09c12285594038c0d2a189405d793dc8329d660e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-escalation-governance:flow:测试绑定FR-03
  tests: test/flow-micro-escalation.test.mjs「escalateToV3：骨架回填 micro_anchor——proposal/requirements/design 含 title/input/criteria/scope/approach/risk，四维节逐字原文在场，verify-drafts 结构通过」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-escalation-governance
  status: active

## FR-core-engine-457 既有 micro 协议测试（flow-micro-escalation / flow-micro-protocol / flow-micro-consumers / close-receipt-micro）与 risk-recheck 相关测试全部通过，不改既有断言语义
变更：2026-12-24-micro-escalation-governance
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-escalation-governance/requirements.md#FR-04
最近确认：09c12285594038c0d2a189405d793dc8329d660e

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-24-micro-escalation-governance:flow:测试绑定FR-04
  tests: test/change-ownership-batch.test.mjs「T01：splitUnifiedDiffByFile 全量切分与逐文件 diff 文本等价」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-24-micro-escalation-governance
  status: active

## FR-core-engine-458 消费仓刷新与自然语言重放验收由用户执行（D-001@v1），本变更不写消费仓
变更：2026-12-24-micro-escalation-governance
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-24-micro-escalation-governance/requirements.md#FR-05
最近确认：09c12285594038c0d2a189405d793dc8329d660e

## FR-core-engine-459 非声明面且无 freeze_dirty 声明的 untracked 文件不构建行级锚点（hunk 保留 range/patchHash/attribution，anchors 置空并留痕 anchorsOmitted），声明面文件与修改态（M）文件锚点行为不变
变更：2026-12-28-ownership-snapshot-slim
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-ownership-snapshot-slim/requirements.md#FR-01
最近确认：6fb03f62ed61fb3b3a0af3ffba530b31a69f83df

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-ownership-snapshot-slim:flow:测试绑定FR-01
  tests: test/change-ownership.test.mjs「untracked 非声明面省略行锚点 + anchorsOmitted 留痕；声明面 untracked 与 M 态文件逐行锚点保留」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-ownership-snapshot-slim
  status: active

## FR-core-engine-460 pzdj 形态场景（约 930 dirty 文件）单次 resolveChangeOwnership 快照序列化体积从 ~47MB 降至 2MB 以内，单次解析墙钟实测记入 design 执行期事实
变更：2026-12-28-ownership-snapshot-slim
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-ownership-snapshot-slim/requirements.md#FR-02
最近确认：6fb03f62ed61fb3b3a0af3ffba530b31a69f83df

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-ownership-snapshot-slim:flow:测试绑定FR-02
  tests: test/change-ownership.test.mjs「批量非声明 untracked 文件快照序列化体积有界（不随行数线性膨胀）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-ownership-snapshot-slim
  status: active

## FR-core-engine-461 ownershipSnapshotSig dirty 内容分量改为逐文件流式哈希，不再构造全文 hex 巨串；签名四分量语义（HEAD/status/dirty 内容+index blob/claims）不变
变更：2026-12-28-ownership-snapshot-slim
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-ownership-snapshot-slim/requirements.md#FR-03
最近确认：6fb03f62ed61fb3b3a0af3ffba530b31a69f83df

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-ownership-snapshot-slim:flow:测试绑定FR-03
  tests: test/flow-done-preflight.test.mjs「ownershipSnapshotSig 内容分量逐文件哈希：同输入签名一致、dirty 内容变化则 contentSha 变化」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-ownership-snapshot-slim
  status: active

## FR-core-engine-462 patch 子步内部分段计时（签名比对/重解析/冻结计算/补丁构建）落盘可回看，收口耗时段可定位
变更：2026-12-28-ownership-snapshot-slim
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-ownership-snapshot-slim/requirements.md#FR-04
最近确认：6fb03f62ed61fb3b3a0af3ffba530b31a69f83df

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-ownership-snapshot-slim:flow:测试绑定FR-04
  tests: test/flow-micro-protocol.test.mjs「flow done micro e2e：自动翻格 + 11 子步 done + close-receipt 五节 + 归档」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-ownership-snapshot-slim
  status: active

## FR-core-engine-463 既有 ownership 消费面（own 判定/digest/dirty 签收/freeze_dirty 匹配/own hunk 补丁）行为不回归，相关既有测试全绿；新增省略规则边界单测
变更：2026-12-28-ownership-snapshot-slim
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-ownership-snapshot-slim/requirements.md#FR-05
最近确认：6fb03f62ed61fb3b3a0af3ffba530b31a69f83df

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: 2026-12-28-ownership-snapshot-slim:flow:测试绑定FR-05
  tests: test/change-ownership-consumers.test.mjs「消费面回归（workingHunkAnchors/anchorsCoveredBy/ownershipHasOwn）」
  reason: spec
  state: candidate
  discovery: machine
  confirmed_by: null
  confirmed_at: null
  source_change: 2026-12-28-ownership-snapshot-slim
  status: active

## FR-core-engine-464 micro 单文件文档交付 + 100 范围外 dirty 实测 flow done 收口耗时（扣除验证命令）≤10 秒，实测数据记入 design 执行期事实
变更：2026-12-28-ownership-snapshot-slim
状态：active
摘要：（无场景名）
全文：.sillyspec/changes/archive/2026-12-28-ownership-snapshot-slim/requirements.md#FR-06
最近确认：6fb03f62ed61fb3b3a0af3ffba530b31a69f83df

## FR-core-engine-465 等价已应用提交的识别与跳过（skipped_equivalent）
变更：2026-12-28-master-sync-main-idempotent-replay
状态：active
摘要：主路径
依据决策：D-001@v1、D-002@v1、D-003@v1、D-005@v1、D-007@v1、D-008@v1、D-009@v1、D-010@v1
场景正文：
- 场景：主路径 — Given 集成分支第一父链上的重放提交 c，其改动已等价存在于当前重放父 P（默认分支 HEAD）：① 主分支独有提交与 c 的 patch-id 相等；② c 相对 P；When 执行 `linearReplayOnto`（含 `master branch sync-main` 调用方）重放 c
全文：.sillyspec/changes/archive/2026-12-28-master-sync-main-idempotent-replay/requirements.md#FR-01
最近确认：a683e3fa

## FR-core-engine-466 真新内容正常应用与真冲突 fail-closed 诊断
变更：2026-12-28-master-sync-main-idempotent-replay
状态：active
摘要：新内容应用；真冲突
依据决策：D-001@v1、D-003@v1、D-005@v1、D-007@v1、D-008@v1、D-010@v1
场景正文：
- 场景：新内容应用 — Given 提交 c 含默认分支尚未包含的新内容且与默认分支不冲突；When 重放 c
- 场景：真冲突 — Given 提交 c 含默认分支尚未包含的新内容且与默认分支冲突（theirs 侧增删未被 ours 侧包含，或存在非 content 冲突，或等价解析异常——一律按真冲突；When 重放 c；Then MUST fail-closed 返回 `sync_main_conflict`（MUST NOT 改 ref/账本）；`conflicts[]` MUST 给
全文：.sillyspec/changes/archive/2026-12-28-master-sync-main-idempotent-replay/requirements.md#FR-02
最近确认：a683e3fa

## FR-core-engine-467 既有正常场景行为与输出契约兼容
变更：2026-12-28-master-sync-main-idempotent-replay
状态：active
摘要：无重复历史
依据决策：D-003@v1
场景正文：
- 场景：无重复历史 — Given 无「同变更不同 SHA」重复历史的既有 sync-main 场景；When 重放；Then 既有行为 MUST 逐项不变：公共提交（同 SHA 已入默认分支）仍按 `skipped[]` 留痕不重放；squash 合入锚（`mergedThrough`
全文：.sillyspec/changes/archive/2026-12-28-master-sync-main-idempotent-replay/requirements.md#FR-03
最近确认：a683e3fa

## FR-core-engine-468 不变式与交付处置一致性
变更：2026-12-28-master-sync-main-idempotent-replay
状态：active
摘要：任意重放路径
依据决策：D-002@v1、D-004@v1
场景正文：
- 场景：任意重放路径 — Given 任意重放路径（全部跳过 / 部分跳过 / 全部新内容 / 冲突）；When 执行完整重放；Then MUST NOT 使用 force / reset --hard / 丢弃提交；MUST NOT 重写已存在集成分支历史（仅在所有提交处理成功后一次 CAS `
全文：.sillyspec/changes/archive/2026-12-28-master-sync-main-idempotent-replay/requirements.md#FR-04
最近确认：a683e3fa

## FR-core-engine-469 平台侧问题仅标注不改动（本仓边界）
变更：2026-12-28-master-sync-main-idempotent-replay
状态：active
摘要：平台 retry 失效核查
依据决策：D-006@v1
场景正文：
- 场景：平台 retry 失效核查 — Given 平台 `resolve_conflict` 的 retry 依赖 `rearm_integration_op(constraints, conflict_id_；When 用户对 `merge:` 前缀冲突选择 retry；Then 平台 `rearmed=false`（`op["opKey"] == conflict_id_s` 不成立）；本仓 MUST NOT 修改平台代码，MUST 在
全文：.sillyspec/changes/archive/2026-12-28-master-sync-main-idempotent-replay/requirements.md#FR-05
最近确认：a683e3fa

## FR-core-engine-470 树等价短路的判定与整体跳过
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
状态：active
摘要：重放前整体树等价（真实现场形态）；重放中树等价（迭代抵消形态）；判定优先级与开销
依据决策：D-001@v1、D-003@v1、D-004@v1
场景正文：
- 场景：重放前整体树等价（真实现场形态） — Given 集成分支 tip 树与 onto（默认分支 HEAD）树相同（如「同变更多次迭代被 push 压扁成一笔」：分支留迭代链、main 是终版 squash，逐提交；When 执行 `linearReplayOnto`（含 `master branch sync-main` 调用方）；Then 在第一个重放提交处理前 MUST 命中树等价短路：全部重放集提交判等价跳过（不执行 merge-tree、不进冲突路径）；MUST 返回 `ok:true`；`
- 场景：重放中树等价（迭代抵消形态） — Given 重放进行中，前缀提交经等价跳过或真实 applied 后，当前重放位置（parent）树恰好等于分支 tip 树（剩余提交累积净效果为零）；When 处理下一提交前；Then MUST 命中同一短路：当前及其后剩余提交整体判 `tree_equivalent` 跳过并终止循环；最终 newTip 的树 MUST 等于原分支 tip 树
- 场景：判定优先级与开销 — Given 任意重放调用；When 树等价检查执行；Then MUST 优先于 merge-tree 与 r12 四信号执行（每提交至多一次 `rev-parse ^{tree}`，tip 树单次调用内缓存）；`rev-p
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalence-shortcut/requirements.md#FR-01
最近确认：926b38bf

## FR-core-engine-471 ref 移动沿既有 CAS 语义与锚保护
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
状态：active
摘要：短路后分支推进；mergedThrough 锚交互
依据决策：D-002@v1、D-004@v1
场景正文：
- 场景：短路后分支推进 — Given 树等价短路命中且重放集非空；When `linearReplayOnto` 收尾；Then ref 移动 MUST 完全复用既有尾部三态逻辑：`parent !== tip` 时末尾一次 CAS `update-ref`（old=tip）线性推进——全
- 场景：mergedThrough 锚交互 — Given `mergedThrough` 锚存在；When 短路命中；Then 既有锚语义 MUST 不变：`commits.length===0 && anchorApplied` 的 noop 保护（D-026@v1 ④ 锚失祖保护）原
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalence-shortcut/requirements.md#FR-02
最近确认：926b38bf

## FR-core-engine-472 树不等价场景零行为变化（兼容不变式）
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
状态：active
摘要：两树不全等
依据决策：D-002@v1、D-003@v1、D-005@v1、D-006@v1
场景正文：
- 场景：两树不全等 — Given 分支 tip 树与 onto 树不同（含 r12 四信号能判的等价跳过、真新内容 applied、真冲突 fail-closed 全部既有构型）；When 执行重放；Then 检查 MUST NOT 命中、行为逐项不变：r12 四信号与真冲突诊断原样；`noop` / `fastForward` / `alreadyMerged` 语
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalence-shortcut/requirements.md#FR-03
最近确认：926b38bf

## FR-core-engine-473 留痕字段与账本处置一致性
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
状态：active
摘要：tree_equivalent 条目与账本锚；CLI 输出
依据决策：D-003@v1、D-004@v1
场景正文：
- 场景：tree_equivalent 条目与账本锚 — Given 树等价跳过的提交；When 结果透传与账本重映射；Then `skippedEquivalent[]` 条目 MUST 为 `{commit, reason: 'tree_equivalent'}`（与 empty_di
- 场景：CLI 输出 — Given `master branch sync-main` 命中树等价；When 输出文本与 --json；Then 文本行 MUST 含 `skippedEquivalent=N` 与 tree_equivalent 可读说明（分支树已与默认分支一致）；`--json` MU
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalence-shortcut/requirements.md#FR-04
最近确认：926b38bf

## FR-core-engine-474 隔离复验与真实父包操作步骤（本仓边界）
变更：2026-12-29-master-sync-main-tree-equivalence-shortcut
状态：active
摘要：隔离 clone 复验；验收报告交付
依据决策：D-004@v1
场景正文：
- 场景：隔离 clone 复验 — Given 修复完成（2026-12-29 真实现场：main=926b38bf / 集成分支=6cbbb627，两树 04462253…）；When 以 `git clone --shared --no-checkout` 隔离副本构造真实 SHA 形态执行修复后 CLI `master branch syn；Then MUST `ok:true`、`skippedEquivalent` 6 条全 `tree_equivalent`、克隆内分支推进到 onto、`rev-lis
- 场景：验收报告交付 — When 本变更收口；Then 验收报告 `sync-main-tree-equivalence-acceptance.md` MUST 落变更目录，含：根因证据、修复契约、验收命令与结果、提
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalence-shortcut/requirements.md#FR-05
最近确认：926b38bf

## FR-core-engine-475 跨仓子包有效 specBase 解析与读面切换
变更：2026-12-29-master-cross-repo-child-status-aggregation
状态：active
摘要：跨仓子包读子仓 specBase；父 specBase 保留归属与身份
依据决策：D-001@v1、D-004@v1
场景正文：
- 场景：跨仓子包读子仓 specBase — When `inspectChild` / `master status` 读取该子包状态；Then MUST 以子仓 `.sillyspec` 为「有效 specBase」读取变更面：`changes/<dir>` / `changes/archive/<di
- 场景：父 specBase 保留归属与身份 — Given 同上跨仓子包；When 读取 ownership/identity；Then MUST 仍从父 specBase 的子包目录读 `master-ownership.json`（roundState/deliveryRoundId 权威）；
全文：.sillyspec/changes/archive/2026-12-29-master-cross-repo-child-status-aggregation/requirements.md#FR-01
最近确认：92a8b64e

## FR-core-engine-476 跨仓子包交付正式信号与 lifecycle
变更：2026-12-29-master-cross-repo-child-status-aggregation
状态：active
摘要：子仓归档后父快照识别 delivered；缺证据不放行；子仓进行中识别 in_progress 与 stage
依据决策：D-002@v1、D-004@v1
场景正文：
- 场景：子仓归档后父快照识别 delivered — Given 跨仓子包在子仓真实 specBase 已归档且证据齐备（lightweight：archive 目录 + flow-state 子步全 done + close；When `master status` 产出快照；Then 该 child MUST `delivered===true`、`lifecycle==='delivered'`（master-cli lifecycle 判
- 场景：缺证据不放行 — Given 跨仓子包归档证据不全（缺 close-receipt / change-patch / flow-state 未全 done）或 identity 失败或父 r；Then `delivered` MUST 为 false（不得伪报）；依赖 `dependency_unmet:<上游>` 的 phase 门禁规则 MUST 不变（`
- 场景：子仓进行中识别 in_progress 与 stage — Given 跨仓子包在子仓 `.sillyspec/changes/<dir>` 处于 active，子仓进度库有行（如 current_stage=brainstorm）；When `master status`；Then child `lifecycle==='in_progress'`、`stage` === 子仓 DB current_stage、`progress.curr
全文：.sillyspec/changes/archive/2026-12-29-master-cross-repo-child-status-aggregation/requirements.md#FR-02
最近确认：92a8b64e

## FR-core-engine-477 fail-closed 诊断与历史账本兼容
变更：2026-12-29-master-cross-repo-child-status-aggregation
状态：active
摘要：跨仓路径不可达；无跨仓上下文回退旧行为
依据决策：D-003@v1、D-005@v1、D-006@v1
场景正文：
- 场景：跨仓路径不可达 — Given `childRepos[childId]` 含非 main 仓 key 但 `repoRoots[repoKey]` 未注册 / 路径不存在 / 子仓 `.si；When `inspectChild`；Then MUST `blockers` 含 `cross_repo_specbase_unavailable:<repo>:<path>`、`delivered` MU
- 场景：无跨仓上下文回退旧行为 — Given 无 `master-repos.json` / `childRepos` 无该 child / 无 repoRoots；When `inspectChild`；Then 行为 MUST 与变更前逐项一致（只读父 specBase）；非跨仓子包零变化
全文：.sillyspec/changes/archive/2026-12-29-master-cross-repo-child-status-aggregation/requirements.md#FR-03
最近确认：92a8b64e

## FR-core-engine-478 测试与兼容回归
变更：2026-12-29-master-cross-repo-child-status-aggregation
状态：active
摘要：隔离双仓 CLI 测试
场景正文：
- 场景：隔离双仓 CLI 测试 — Given 新增 `test/master-cross-repo-child-status.test.mjs`（真实隔离双仓：父仓 + 子仓 + 工作树）；Then MUST 覆盖：子仓归档→父快照 delivered；子仓进行中→in_progress+stage；路径缺失诊断；非跨仓/历史账本零变化；且既有回归面（mas
全文：.sillyspec/changes/archive/2026-12-29-master-cross-repo-child-status-aggregation/requirements.md#FR-04
最近确认：92a8b64e

## FR-core-engine-479 文档与验收报告
变更：2026-12-29-master-cross-repo-child-status-aggregation
状态：active
摘要：文档与报告
依据决策：D-004@v1
场景正文：
- 场景：文档与报告 — When 收口归档；Then `core-engine.md` 追加 r14 增量契约行 + changelog 追加本变更行；验收报告 `cross-repo-child-status-a
全文：.sillyspec/changes/archive/2026-12-29-master-cross-repo-child-status-aggregation/requirements.md#FR-05
最近确认：92a8b64e

## FR-core-engine-1ldai63p 历史树精确匹配短路
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
状态：active
摘要：main 前进后分支内容已在 main 历史；当前树相等（r13 原路径）
依据决策：D-001@v1、D-002@v1、D-004@v1
场景正文：
- 场景：main 前进后分支内容已在 main 历史 — Given 集成分支 tip 树 === onto 可达历史某提交的树（如 926b38bf 是 main 祖先且 tree(926b38bf)===tree(6cbbb6；When 执行 `linearReplayOnto` / `master branch sync-main`；Then 在第一次重放提交前 MUST 命中短路：`commits.slice(idx)` 整体判 `tree_equivalent`——mapping 空映射栈 `{f
- 场景：当前树相等（r13 原路径） — Given tip 树 === 当前 parent 树（r13 原判据）；Then 行为 MUST 与 r13 逐项一致（reason `tree_equivalent`；无证据字段亦可）
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut/requirements.md#FR-01
最近确认：e0b7bbfa

## FR-core-engine-2jeg1ssc fail-closed 与严格相等边界
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
状态：active
摘要：无历史同树；git log 异常
依据决策：D-003@v1、D-005@v1、D-006@v1
场景正文：
- 场景：无历史同树 — Given 两树不等且 onto 可达历史中无 tree===tipTree 的提交；Then MUST NOT 短路（走既有逐提交路径）；真冲突仍 `sync_main_conflict` fail-closed 零写；不得用 `-X ours` 归约树
- 场景：git log 异常 — Given `git log --format=%H %T <onto>` 退出非 0 / 输出空 / 解析异常；Then `tipTreeHistoryMatch` MUST 为 null → 不短路（走既有逐提交路径）
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut/requirements.md#FR-02
最近确认：e0b7bbfa

## FR-core-engine-1h6a0m9a 字段兼容与文档
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
状态：active
摘要：旧字段与 CLI
依据决策：D-002@v1
场景正文：
- 场景：旧字段与 CLI — Given 任意命中/未命中路径；Then 旧字段（skipped/replayed/mapping/noop/fastForward/behindMain/diverged/conflicts）MUST
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut/requirements.md#FR-03
最近确认：e0b7bbfa

## FR-core-engine-1xxxcvg1 测试与回归
变更：2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut
状态：active
摘要：隔离仓测试
依据决策：D-004@v1
场景正文：
- 场景：隔离仓测试 — Given 扩 test/master-sync-main-tree-equivalence.test.mjs；Then MUST 覆盖历史树包含命中（复刻现场：main 祖先同树 + 之后叠新提交）+ 无历史同树负例；既有 5 用例 + r12 13 + branch-ops/c
全文：.sillyspec/changes/archive/2026-12-29-master-sync-main-tree-equivalent-in-history-shortcut/requirements.md#FR-04
最近确认：e0b7bbfa

## FR-core-engine-2ex1busm merge driver 行类（INDEX / changelog）冲突阻断
变更：2026-12-28-mm-t5-knowledge-gap
状态：active
摘要：三侧分歧报冲突；add-add 与 delete-modify 报冲突；非冲突语义保持
依据决策：D-001@v1、D-004@v1
场景正文：
- 场景：三侧分歧报冲突 — Given INDEX 路由行或 changelog 变更行在同键上 base 有原值、ours 与 theirs 各自改为不同 payload/摘要；When 调用 `mergeKnowledgeSections({ kind: 'index'|'changelog', base, ours, theirs })`
- 场景：add-add 与 delete-modify 报冲突 — Given 集群中同一键在 base 不存在且双侧各自新增不同 payload；或 base 存在该键、一侧删除而另一侧内容≠base；When 执行行类三方合并
- 场景：非冲突语义保持 — Given 同键一方等于 base 另一方修改；或 base 无单侧新增；或单侧删除且对侧等于 base；或三侧字节相同；When 执行行类三方合并；Then MUST 取修改侧 / 保留新增 / 取删除 / 逐字透传，`conflicts` MUST 为空且输出与既有行为逐字节一致
全文：.sillyspec/changes/archive/2026-12-28-mm-t5-knowledge-gap/requirements.md#FR-01
最近确认：9a13947d

## FR-core-engine-3e96mxu6 共享样本扩展——contract-sample 3 个新 kinds 与独立样本组
变更：2026-12-28-mm-t5-knowledge-gap
状态：active
摘要：未知字段往返样本；同名不同源 / 同键异摘要样本；冻结样本不受影响
依据决策：D-002@v1、D-003@v1
场景正文：
- 场景：未知字段往返样本 — Given 已归档变更存在蒸馏 knowledge-entry 条目；When 运行 `sillyspec knowledge contract-sample unknown-field-roundtrip --change <已归档变更>；Then 输出 MUST 为真实样本字段序 + 尾部 `x_contract_ext` 未知字段，与 `v1-locked/knowledge-entry.json` 同
- 场景：同名不同源 / 同键异摘要样本 — Given 仓内存在真实同名不同源条目对（如 `D-unmapped-636@v1` 与 `D-unmapped-660@v1`）；When 运行 `contract-sample same-name-diff-source` / `same-key-diff-summary`；Then MUST 输出两条成对样本 JSON（同名条目同 title 不同 uid/change；同键事件同键异 summary），并由 `SHA256SUMS.jso
- 场景：冻结样本不受影响 — Given `docs/sillyspec/contracts/samples/v1-locked/` 既有 7 样本与 `SHA256SUMS.json`；When 本变更完成后复算 v1-locked 清单；Then MUST 与 `v1-locked-receipt.md` 的 aggregate 一致、逐字节未变；`docs/sillyspec/spec-sync-con
全文：.sillyspec/changes/archive/2026-12-28-mm-t5-knowledge-gap/requirements.md#FR-02
最近确认：9a13947d

## FR-core-engine-5z3t7psj 共享样本验证工具侧消费者与真实 Git 驱动/无驱动校验
变更：2026-12-28-mm-t5-knowledge-gap
状态：active
摘要：共享样本驱动双形态消费者；真实 Git 驱动命中；无驱动时独立校验兜底
依据决策：D-002@v1、D-004@v1
场景正文：
- 场景：共享样本驱动双形态消费者 — Given knowledge-dual-read 与 v1-locked 样本（含数字尾与哈希尾 UID）；When 各工具侧消费者解析样本条目；Then 身份（uid/change）与引用目标 MUST 一致解析，图谱边/绑定/迁域结果 MUST 保持原 uid，不得因双形态误判或丢边
- 场景：真实 Git 驱动命中 — Given 临时 git 仓库通过 `installMergeDriver` 安装驱动并提交基线；When `git check-attr merge` 查询四类路径并执行真实 `git merge`；Then 四类路径 MUST 命中 `sillyspec-knowledge` / `sillyspec-index` / `sillyspec-changelog`；干
- 场景：无驱动时独立校验兜底 — Given 临时 git 仓库不注册 `merge.*.driver`（无驱动环境）；When 真实 `git merge` 走默认文本合并后运行 `sillyspec knowledge validate` 与 doctor；Then `knowledge validate` MUST 报出异常并以非零退出码阻断；doctor MUST 报驱动未注册（三查状态）；无驱动场景证据与驱动命中场景分
全文：.sillyspec/changes/archive/2026-12-28-mm-t5-knowledge-gap/requirements.md#FR-03
最近确认：9a13947d

## FR-core-engine-5adr1xpw T02 / T08 补证与证据报告
变更：2026-12-28-mm-t5-knowledge-gap
状态：active
摘要：T02 两机 100+100；T08 空缓存重建两遍一致；证据报告可复跑
依据决策：D-002@v1、D-004@v1
场景正文：
- 场景：T02 两机 100+100 — Given 两侧各 100 个不同变更名的确定性哈希 UID decision/FR 条目（由真实 mintHashId 计算）；When `mergeKnowledgeSections` 正反双向合并，并重复同向合并一次；Then 输出身份集合 MUST 恰为 200 条、无冲突；重复合并输出 MUST 逐字节零增量（幂等）；证据报告 MUST 含双侧操作摘要与重建摘要 sha256
- 场景：T08 空缓存重建两遍一致 — Given A0 固定夹具 `test/fixtures/a0-baseline/module-index-snapshot.json`（768 条 / 114 条 `ql；When 连续两遍执行可重建路径（index rebuild / knowledge-graph 空缓存构建 / parseChangelogEntries）；Then 两遍归一化输出 MUST 逐字节一致；768 条与 114 条历史 `ql-` 行 MUST 逐条保全、人工摘要内容 MUST 不丢；证据报告 MUST 含逐条
- 场景：证据报告可复跑 — Given 新测试文件 `test/knowledge-gap-shared-samples.test.mjs` / `knowledge-gap-driver-ci.te；When 按证据报告列出的复现命令执行；Then 测试 MUST 全绿且报告摘要 MUST 与复算一致
全文：.sillyspec/changes/archive/2026-12-28-mm-t5-knowledge-gap/requirements.md#FR-04
最近确认：9a13947d
