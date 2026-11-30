/**
 * 三 stage 审查清单单一来源（2026-09-10-review-dispatch task-01 / FR-05 / D-001@1）
 *
 * 条目从 stages/{brainstorm,plan,execute}.js 的 prompt 文本逐字迁移（2026-09-10）——
 * 文字/标点/全半角/markdown 记号零改动：下游 plan-postcheck、review-dispatch
 * worker_prompt（task-03）等可能字面引用，改写即漂移。
 * 一致性由 test/stage-review-checklist.test.mjs 钉死（内嵌迁移前快照逐条比对）。
 *
 * 条目为纯文本，不含序号/checkbox/缩进等结构性前缀（渲染层负责前缀形态）：
 * - brainstorm：前 3 条 =「交叉审查模型」三层检查（prompt 内渲染为「N. 」序号行），
 *   后 8 条 =「交叉点抽取」（渲染为「- 」列表行）；
 * - plan：渲染为「- [ ] 」checkbox 行（审查清单段）；
 * - execute：渲染为 2 空格缩进的「N. 」序号行（QA 段「以下三项始终必查」）；
 * - verify（2026-09-17-api-coverage-smoke task-06 / FR-07 新增键）：smoke 纪律条目，
 *   渲染为「输出验证报告」步「### 操作」第 8 条下的 3 空格缩进「- 」列表行；
 *   命中条件以条目文本内嵌说明（local.yaml 配 commands.smoke 或判级 critical 时生效——
 *   review-dispatch worker_prompt 单独消费条目，无 prompt 上下文，须自含）。
 */
export const REVIEW_CHECKLISTS = {
  brainstorm: [
    '**定义层**：模糊概念是否有可测试定义。例如"高可用""异常数据""本地缓存""重试"。',
    '**一致性层**：跨章节/跨产物是否打架。例如数据流 vs 容错策略、schema vs 输入格式、非目标 vs tasks。',
    '**可行性层**：关键假设是否有来源。例如 P99 延迟、上游 SLA、缓存 TTL、数据量、权限模型、兼容旧配置。',
    '模块 A 依赖模块 B 的实体/状态/接口',
    'requirements.md 的 FR 与 design.md 的数据模型/API/状态机',
    'design.md 的容错策略与数据流、缓存、重试、回滚',
    'tasks.md 的执行范围与 design.md 的非目标',
    'decisions.md 的 D-xxx@vN 与 design.md 当前说法',
    'scan/module docs 或源码中的真实约束与 design.md 假设',
    '涉及角色/权限/字典类数据时，实证不能只看静态定义：须以生产查询口径可解析到目标结果——用真实租户/库下可执行的查询（如按 enname+tenant 查询）确认返回非空，仅 enname 存在不算通过',
    '涉及新页面/前端路由时，用户入口 × 菜单/注册 DML 对账：入口路由与菜单表、角色-权限注册 DML 逐一对账——能点到的入口必有对应菜单与授权注册行，菜单/注册 SQL 必须出现在交付清单（design.md 文件变更清单或 db/ 脚本）',
    '**承诺可兑现性**：design 的每个可测承诺（如 at-least-once / 不重不漏 / 恒定窗口）逐条过最坏输入四维——乱序到达、并发写、会话或变更切换、多工作区作用域——实现能否兑现？不能兑现则降级承诺文案或改取简方案（如全量重拉结构性消灭整类时序缺陷），禁止立兑现不了的承诺（R14/R15 对撞 5 个 P1 全落此维，pytest 覆盖不到）',
    '**三方对齐**：spec 文本、design、实现三者的取舍矛盾必须二选一对齐——不许"实现跟 design、spec 跟 design"各说各话（增量 vs 全量、有上限 vs 无上限是归档审计翻出的主型）；design 拒绝备选方案的理由不得同样适用于自选方案（自我论证矛盾）',
    '**清单外开放发现**：清单逐条作答之外，独立回答三问并给证据锚点——(a) 是否已有被现有模块/知识库覆盖的方案（查模块文档或知识检索，点名锚点）；(b) 是否存在显著更简单的实现路径（重复造轮子/过度设计）；(c) 清单之外本设计最大的风险面是什么？三问各答「有/无 + 依据」，有发现进 Unresolved Blockers 或推荐修正',
  ],
  plan: [
    'task 编号与 Wave checkbox 格式正确，execute 依赖此格式解析任务',
    'plan_level 档位与实际复杂度匹配（none/light/full 没选错）',
    '跨任务契约：task-A 的产出（接口/DTO/响应）被 task-B 消费时，consumer 是否在 TaskCard expects_from 声明所需字段、provider 是否在 provides 承诺、两边字段一致？（plan-postcheck 会硬校验，此处是独立视角复查）',
    '文件覆盖：design.md 文件变更清单中的每个源码文件，是否都被至少一个 task 的 allowed_paths 覆盖？（漏覆盖 = execute 必然漏改。跨仓变更对账口径：design 清单按「## <repo-key> 仓变更」分段、路径相对各仓根，task 卡 repo: + 同口径相对路径匹配——allowed_paths 带仓库名前缀或绝对路径 = 永不命中、对账不上）',
    '不存在 P0/P1 unresolved blocker 残留',
    '没有实现细节泄漏到 plan.md（接口签名/代码示例应在 tasks/task-NN.md）',
    '关键路径与 Wave 依赖合理（无循环依赖、无遗漏前置）',
    'Wave 分组说明：依赖方向违规（depends_on 同 Wave / 后置 Wave）在 --done 时会按拓扑**自动修复**（提案经一致性+文件面验证后落盘）；共享文件的手工分 Wave 串行是合法安全模式，不会被自动改写',
    '连带测试归属：本批改动是否会导致既有测试断言失效（改共享/被多 task 依赖源文件、改被测试精确匹配的值如 UI 文案/按钮文本/错误信息/常量/枚举字面量、改函数签名或返回结构等单文件场景）？此类 task 是否在 related_tests 声明了失效测试、且路径在 allowed_paths 内（或由独立测试 task 覆盖）？（漏声明 = execute 阶段测试债、主代理事后兜底）',
    'acceptance 字段对照实际 schema/类型源文件核验存在性与形态，不凭 design.md 文字臆断（plan-postcheck best-effort grep 会给 allowed_paths 源文件未命中的 snake_case/camelCase 标识符提 warning，此处是语义层复查；臆断 = execute 阶段返工）',
  ],
  execute: [
    '跨 task 交界（A 产出的接口/数据结构与 B 的消费是否对得上）',
    'design.md 整体对照（最终实现拼起来是否仍符合设计意图，而非仅各 task 局部合规）',
    '组装行为（全量测试/构建/启动通过——单 task 测试全绿 ≠ 组装正确）',
  ],
  // verify 键（2026-09-17-api-coverage-smoke task-06 / FR-07）：smoke 纪律四段，逐字照 design §6 ①~④；
  // 首条内嵌命中条件说明（worker_prompt 单独消费条目，须自含）；②③④段尾分号/句号照 design 原文保留。
  verify: [
    'smoke 纪律（命中条件：local.yaml 配置 commands.smoke 或本变更判级 integration/deployment-critical 时生效）——①断言派生表：design 接口表每行 ≥1 happy-path（含出参形状断言）/ 权限矩阵每行 ≥1 反例（非授权操作应拒）/ 契约表必填每项 ≥1 空值反例 / 转移表每边 ≥1 状态断言 / 需求字面（单号格式等）→ 格式断言；',
    '②负向下界：每写端点 ≥1 权限反例（E4 类）+ 全链 ≥1 注错全量回滚断言（E5 类）；',
    '③执行口径：脚本后台起服+轮询就绪+finally 杀（墙钟增量≈冒烟本体）、DB 会话自设严格 sql_mode、载荷从消费端构造点导出（手写正确字段的测试抓不住字段漂移）；',
    '④断言锚点注释（每步挂依据 ID）与矩阵行一一对应。',
  ],
}
