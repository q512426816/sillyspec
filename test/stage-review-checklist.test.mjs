/**
 * 三 stage 审查清单单源一致性测试（2026-09-10-review-dispatch task-01 / FR-05）
 *
 * 锁两件事：
 * 1. src/stage-review-checklist.js 的 REVIEW_CHECKLISTS 与 2026-09-10 迁移前
 *    stages/{brainstorm,plan,execute}.js prompt 内嵌清单逐字一致——内嵌迁移前
 *    快照逐条比对，钉死「迁移=逐字」（文字/标点/全半角/markdown 记号零改动），防未来漂移；
 * 2. 三 stage prompt 渲染产物包含该 stage 全部条目字面（前缀/缩进形态还原）——
 *    review-dispatch worker_prompt 与 stage prompt 同源的前置保证（事前给的 == 事后查的）。
 *
 * 期望块由「迁移前快照 + 迁移前前缀形态」构造，不引用常量渲染（防自证）。
 * 【2026-09-17-api-coverage-smoke task-06 / FR-07】verify 键随行：smoke 纪律四段
 * 新增键（非迁移——迁移前无此键），快照逐字照 design §6 ①~④，渲染为「输出验证报告」
 * 步「### 操作」第 8 条下 3 空格缩进「- 」列表行。
 */
import { REVIEW_CHECKLISTS } from '../src/stage-review-checklist.js'
import { definition as brainstormDefinition } from '../src/stages/brainstorm.js'
import { buildPlanSteps } from '../src/stages/plan.js'
import { buildExecuteSteps } from '../src/stages/execute.js'
// verify 阶段已退役（2026-11-26-verify-stage-retire 删除阶段文件）——verify 键常量
// 与快照断言保留（常量仍在），渲染面断言随阶段删除。

let passed = 0
let failed = 0
function assert(cond, msg) {
  if (cond) { console.log(`✅ ${msg}`); passed++ }
  else { console.error(`❌ ${msg}`); failed++ }
}
function assertDeepEqual(actual, expected, msg) {
  const a = JSON.stringify(actual, null, 2)
  const e = JSON.stringify(expected, null, 2)
  if (a === e) { console.log(`✅ ${msg}`); passed++ }
  else {
    console.error(`❌ ${msg}\n--- expected ---\n${e}\n--- actual ---\n${a}`)
    failed++
  }
}

// ═══ 内嵌迁移前快照：2026-09-10 自 stages 三件 prompt 原文字节级摘录（单源化当日基线）═══
// brainstorm =「交叉审查模型」三层检查（渲染为「N. 」序号行）+「交叉点抽取」（渲染为「- 」列表行）
// 【快照随 2026-09-17-pass-cap-semantics task-06 / FR-11 同步更新】交叉点自 6 条扩 8 条：
// 新增「角色/字典生产查询口径」与「新页面 × 菜单/注册 DML 对账」两条（stages prompt 源同步）。
const SNAPSHOT_BRAINSTORM_LAYERS = [
  '**定义层**：模糊概念是否有可测试定义。例如"高可用""异常数据""本地缓存""重试"。',
  '**一致性层**：跨章节/跨产物是否打架。例如数据流 vs 容错策略、schema vs 输入格式、非目标 vs tasks。',
  '**可行性层**：关键假设是否有来源。例如 P99 延迟、上游 SLA、缓存 TTL、数据量、权限模型、兼容旧配置。',
]
const SNAPSHOT_BRAINSTORM_CROSS_POINTS = [
  '模块 A 依赖模块 B 的实体/状态/接口',
  'requirements.md 的 FR 与 design.md 的数据模型/API/状态机',
  'design.md 的容错策略与数据流、缓存、重试、回滚',
  'tasks.md 的执行范围与 design.md 的非目标',
  'decisions.md 的 D-xxx@vN 与 design.md 当前说法',
  'scan/module docs 或源码中的真实约束与 design.md 假设',
  '涉及角色/权限/字典类数据时，实证不能只看静态定义：须以生产查询口径可解析到目标结果——用真实租户/库下可执行的查询（如按 enname+tenant 查询）确认返回非空，仅 enname 存在不算通过',
  '涉及新页面/前端路由时，用户入口 × 菜单/注册 DML 对账：入口路由与菜单表、角色-权限注册 DML 逐一对账——能点到的入口必有对应菜单与授权注册行，菜单/注册 SQL 必须出现在交付清单（design.md 文件变更清单或 db/ 脚本）',
  // 【快照随 R16 减负批次 2026-09-24 同步更新】交叉点自 8 条扩 10 条：新增「承诺可兑现性」
  // 与「三方对齐」两条（R14/R15 对撞 5 个 P1 的成因维度前移到设计期评审——R15-F-01 at-least-once
  // 破产、R14-P1-3/OS 审计③ spec 与实现矛盾均为此型）。
  '**承诺可兑现性**：design 的每个可测承诺（如 at-least-once / 不重不漏 / 恒定窗口）逐条过最坏输入四维——乱序到达、并发写、会话或变更切换、多工作区作用域——实现能否兑现？不能兑现则降级承诺文案或改取简方案（如全量重拉结构性消灭整类时序缺陷），禁止立兑现不了的承诺（R14/R15 对撞 5 个 P1 全落此维，pytest 覆盖不到）',
  '**三方对齐**：spec 文本、design、实现三者的取舍矛盾必须二选一对齐——不许"实现跟 design、spec 跟 design"各说各话（增量 vs 全量、有上限 vs 无上限是归档审计翻出的主型）；design 拒绝备选方案的理由不得同样适用于自选方案（自我论证矛盾）',
  // 【快照随 2026-11-30-review-open-finding 同步更新】交叉点自 10 条扩 11 条：新增「清单外开放发现」
  // （EGM 零上下文评审的发散视角——更简单做法/既有覆盖/清单外风险，补清单式评审「清单外无激励」盲区）。
  '**清单外开放发现**：清单逐条作答之外，独立回答三问并给证据锚点——(a) 是否已有被现有模块/知识库覆盖的方案（查模块文档或知识检索，点名锚点）；(b) 是否存在显著更简单的实现路径（重复造轮子/过度设计）；(c) 清单之外本设计最大的风险面是什么？三问各答「有/无 + 依据」，有发现进 Unresolved Blockers 或推荐修正',
  // 【快照随 2026-12-14-delivery-boundary-review task-03 同步更新】交叉点自 11 条扩 12 条：新增「交付范围完整性」
  // （独立语义审查层——对照 review-material-pack 直采的真实用户原始来源核查多独立目标/隐式缩减/口头拆分未提案；
  //   缺源或仅确认类回答 → gap/cannot_verify，禁止假装通过。D-010@v1 / FR-04）。
  '**交付范围完整性**：对照上方「用户原始需求来源」独立核查是否存在多个独立验收目标、隐式缩减、遗漏交付项或口头建议拆分但未落盘 delivery-proposal.json；原始来源缺失或仅采集到确认类回答时必须标 gap/cannot_verify，禁止假装通过',
  // 【快照随 D-016@v1 同步更新】交叉点自 12 条扩 13 条：新增「MASTER 防误触发」——拆分默认关闭，
  // 仅用户明确要求或同时满足三条件并说明保持单变更的具体问题与拆分收益；多验收标准/多需求/多模块可单变更完整承接。
  '**MASTER 防误触发**：拆分提案/建议是否仅在用户明确要求或同时满足三条件（存在多个具有独立价值且可分别验收的交付结果；存在分别交付、验收、发布、归档、回滚或独立治理的真实需要；单变更 + Wave/批量/跨仓机制无法合理满足交付治理需要）时提出，并说明保持单变更会产生的具体问题与拆分获得的实际收益；仅因工作量/复杂度/文件数/模块数/角色数/页面数/上下文压力/并行开发需要而建议拆分应标 gap；多验收标准/多项需求/多个实现模块可单变更完整承接，范围保全、范围取舍、规模判断与 MASTER 拆分不得混为一谈；普通单变更不得新增必填长表/必调命令/额外确认轮次或要求用户主动声明「不拆分」',
  // 【快照随 2026-12-21-master-delivery-boundary-routing 同步更新】交叉点自 13 条扩 14 条：第三方向
  // 「延期绕过 MASTER 评估」（D-001@v2 / D-006@v1 / D-012@v1）——对照用户原始来源复核证据块语义真伪。
  '**延期绕过 MASTER 评估**：对照上方「用户原始需求来源」核查——存在 deferred/cancelled 项时 architectureAssessment 是否在场且 deliveryUnits 覆盖全部原始项；masterNecessity.required=false 的 rationale 是否对全部交付单元评估（而非仅 in-scope 子集）；deferrals[].kind 是否与用户原话一致（承诺后续交付不得标 optional-vision 或 excluded）；masterAlternative.viable 双向复核——true 须已在确认卡展示备选，false 须属实（summary 所写不可行原因对照原始来源成立）；分期表述（分三期 / 先做第一期 / 后面再做 / 单独立项）不得作为拒绝 MASTER 的依据；任一缺口标 gap',
]
// plan =「审查清单（读取 plan.md 的 plan_level，逐条核对）」下方条目（渲染为「- [ ] 」checkbox 行）
const SNAPSHOT_PLAN = [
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
]
// execute = QA 段「以下三项始终必查」（渲染为 2 空格缩进「N. 」序号行）
const SNAPSHOT_EXECUTE = [
  '跨 task 交界（A 产出的接口/数据结构与 B 的消费是否对得上）',
  'design.md 整体对照（最终实现拼起来是否仍符合设计意图，而非仅各 task 局部合规）',
  '组装行为（全量测试/构建/启动通过——单 task 测试全绿 ≠ 组装正确）',
]
// verify = smoke 纪律四段（2026-09-17-api-coverage-smoke task-06 / FR-07 新增键，逐字照 design §6 ①~④；
// 首条内嵌命中条件说明——review-dispatch worker_prompt 单独消费条目须自含；渲染为「### 操作」第 8 条下 3 空格缩进「- 」列表行）
const SNAPSHOT_VERIFY = [
  'smoke 纪律（命中条件：local.yaml 配置 commands.smoke 或本变更判级 integration/deployment-critical 时生效）——①断言派生表：design 接口表每行 ≥1 happy-path（含出参形状断言）/ 权限矩阵每行 ≥1 反例（非授权操作应拒）/ 契约表必填每项 ≥1 空值反例 / 转移表每边 ≥1 状态断言 / 需求字面（单号格式等）→ 格式断言；',
  '②负向下界：每写端点 ≥1 权限反例（E4 类）+ 全链 ≥1 注错全量回滚断言（E5 类）；',
  '③执行口径：脚本后台起服+轮询就绪+finally 杀（墙钟增量≈冒烟本体）、DB 会话自设严格 sql_mode、载荷从消费端构造点导出（手写正确字段的测试抓不住字段漂移）；',
  '④断言锚点注释（每步挂依据 ID）与矩阵行一一对应。',
]

console.log('=== 常量形态（task-03 消费契约：四键非空 string[]）===')
{
  assert(REVIEW_CHECKLISTS != null && typeof REVIEW_CHECKLISTS === 'object', 'REVIEW_CHECKLISTS 是对象')
  const keys = Object.keys(REVIEW_CHECKLISTS).sort().join(',')
  assert(keys === 'brainstorm,execute,plan,verify', `四键齐全且无多余键（实际: ${keys}）`)
  for (const stage of ['brainstorm', 'plan', 'execute', 'verify']) {
    const items = REVIEW_CHECKLISTS[stage]
    assert(Array.isArray(items) && items.length > 0, `${stage}: 非空 string[]（条目数 ${Array.isArray(items) ? items.length : 'N/A'}）`)
    assert(items.every(it => typeof it === 'string' && it.trim().length > 0), `${stage}: 每条为非空字符串`)
    assert(items.every(it => !it.includes('\n') && !it.includes('\r')), `${stage}: 条目为单行（无换行/CR，Windows 兼容）`)
    assert(items.every(it => !it.startsWith('- [ ] ') && !it.startsWith('- ') && !/^\s/.test(it)), `${stage}: 条目不含结构性前缀/缩进（渲染层负责前缀，防双前缀）`)
  }
}

console.log('\n=== 内嵌迁移前快照逐条比对（钉死「迁移=逐字」，防漂移）===')
{
  assertDeepEqual(
    REVIEW_CHECKLISTS.brainstorm,
    [...SNAPSHOT_BRAINSTORM_LAYERS, ...SNAPSHOT_BRAINSTORM_CROSS_POINTS],
    'brainstorm: 常量 == 迁移前三层检查(3) + 交叉点(14) 快照（逐字；task-06/FR-11 两条 + R16 减负批次两条 + 2026-11-30 开放发现一条 + 2026-12-14 交付范围完整性一条 + D-016 MASTER 防误触发一条 + 2026-12-21 延期绕过 MASTER 评估一条同步在册）'
  )
  // FR-11 两条新条目字面钉住（角色/字典→生产查询口径；新页面→菜单/注册 DML 对账）
  assert(REVIEW_CHECKLISTS.brainstorm.some(it => it.includes('以生产查询口径可解析到目标结果') && it.includes('enname+tenant')),
    'FR-11: 清单含「以生产查询口径可解析到目标结果」条目（角色/权限/字典命中场景）')
  assert(REVIEW_CHECKLISTS.brainstorm.some(it => it.includes('用户入口 × 菜单/注册 DML 对账') && it.includes('菜单/注册 SQL')),
    'FR-11: 清单含「用户入口 × 菜单/注册 DML 对账」条目（新页面/前端路由场景）')
  // R16 减负批次（2026-09-24）：承诺可兑现性 + 三方对齐两条字面钉住
  assert(REVIEW_CHECKLISTS.brainstorm.some(it => it.includes('承诺可兑现性') && it.includes('最坏输入四维')),
    'R16: 清单含「承诺可兑现性」条目（乱序/并发/切换/作用域四维，R14/R15 5 个 P1 成因前移）')
  assert(REVIEW_CHECKLISTS.brainstorm.some(it => it.includes('三方对齐') && it.includes('自我论证矛盾')),
    'R16: 清单含「三方对齐」条目（spec/design/实现矛盾二选一对齐）')
  // open-finding（2026-11-30-review-open-finding）：清单外开放发现条目字面钉住（EGM 发散视角）
  assert(REVIEW_CHECKLISTS.brainstorm.some(it => it.includes('清单外开放发现') && it.includes('显著更简单的实现路径') && it.includes('有/无 + 依据')),
    'open-finding: 清单含「清单外开放发现」条目（既有覆盖/更简单路径/清单外风险三问，有/无+依据）')
  // 交付范围完整性（2026-12-14-delivery-boundary-review task-03 / D-010@v1）：独立语义审查层条目字面钉住，
  // 且位于 slice(3)「交叉点抽取」段（末条）——核对 brainstorm.js 渲染无前 3 条索引切分遗漏
  assert(REVIEW_CHECKLISTS.brainstorm.length === 17 && REVIEW_CHECKLISTS.brainstorm[14].startsWith('**交付范围完整性**'),
    'delivery-scope: 清单第 15 条 =「交付范围完整性」')
  assert(REVIEW_CHECKLISTS.brainstorm.some(it => it.includes('交付范围完整性') && it.includes('口头建议拆分但未落盘 delivery-proposal.json') && it.includes('gap/cannot_verify') && it.includes('禁止假装通过')),
    'delivery-scope: 条目含多独立目标/隐式缩减/口头拆分未提案四查 + 缺源 gap/cannot_verify 禁假装通过')
  // MASTER 防误触发（D-016@v1）：交叉点抽条第 2 末条；拆分默认关闭 + 三条件 + 具体问题/收益说明 + 禁止规模等理由
  assert(REVIEW_CHECKLISTS.brainstorm.length === 17 && REVIEW_CHECKLISTS.brainstorm[15].startsWith('**MASTER 防误触发**'),
    'anti-over-trigger: 清单第 16 条 =「MASTER 防误触发」')
  assert(REVIEW_CHECKLISTS.brainstorm[15].includes('同时满足三条件') && REVIEW_CHECKLISTS.brainstorm[15].includes('拆分获得的实际收益') && REVIEW_CHECKLISTS.brainstorm[15].includes('不得新增必填长表'),
    'anti-over-trigger: 条目含三条件/收益说明/单变更零额外负担')
  // 延期绕过 MASTER 评估（2026-12-21-master-delivery-boundary-routing / D-001@v2 / D-006@v1 / D-012@v1）：交叉点抽取末条
  assert(REVIEW_CHECKLISTS.brainstorm.length === 17 && REVIEW_CHECKLISTS.brainstorm[16].startsWith('**延期绕过 MASTER 评估**'),
    'defer-bypass: 清单第 17 条（交叉点抽取末条）=「延期绕过 MASTER 评估」')
  assert(REVIEW_CHECKLISTS.brainstorm[16].includes('architectureAssessment') && REVIEW_CHECKLISTS.brainstorm[16].includes('viable 双向复核') && REVIEW_CHECKLISTS.brainstorm[16].includes('而非仅 in-scope 子集') && REVIEW_CHECKLISTS.brainstorm[16].includes('不得作为拒绝 MASTER 的依据'),
    'defer-bypass: 条目含证据块覆盖/全部交付单元评估/viable 双向/分期表述不作拒绝依据')
  assertDeepEqual(REVIEW_CHECKLISTS.plan, SNAPSHOT_PLAN, 'plan: 常量 == 迁移前审查清单(10 条) 快照（逐字）')
  assertDeepEqual(REVIEW_CHECKLISTS.execute, SNAPSHOT_EXECUTE, 'execute: 常量 == 迁移前三项必查(3 条) 快照（逐字）')
  // FR-07（task-06）：verify 键新增形态——快照逐字照 design §6 四段，首条内嵌命中条件
  assertDeepEqual(REVIEW_CHECKLISTS.verify, SNAPSHOT_VERIFY, 'verify: 常量 == smoke 纪律四段(4 条) 快照（逐字照 design §6，task-06/FR-07 新增键）')
  assert(REVIEW_CHECKLISTS.verify.some(it => it.includes('local.yaml 配置 commands.smoke') && it.includes('integration/deployment-critical')),
    'FR-07: verify 首条内嵌命中条件说明（commands.smoke 配置或判级 critical 时生效）')
}

console.log('\n=== 四 stage prompt 渲染产物含全部条目字面（期望块由快照构造，防自证）===')
{
  const grill = brainstormDefinition.steps.find(s => s.name === 'Design Grill 交叉审查')
  const planReview = buildPlanSteps(null).find(s => s.name === '审查计划')
  const acceptance = buildExecuteSteps(null).find(s => s.name === '对照设计检查')
  assert(!!grill && typeof grill.prompt === 'string', 'brainstorm: 定位「Design Grill 交叉审查」step')
  assert(!!planReview && typeof planReview.prompt === 'string', 'plan: 定位「审查计划」step')
  assert(!!acceptance && typeof acceptance.prompt === 'string', 'execute: 定位「对照设计检查」step')

  const layerBlock = SNAPSHOT_BRAINSTORM_LAYERS.map((it, i) => `${i + 1}. ${it}`).join('\n')
  const crossBlock = SNAPSHOT_BRAINSTORM_CROSS_POINTS.map(it => `- ${it}`).join('\n')
  assert(grill.prompt.includes('### 交叉审查模型\n按三层检查并输出 cross-check matrix：\n' + layerBlock), 'brainstorm prompt: 三层检查紧跟章节头（序号行形态，逐字）')
  assert(grill.prompt.includes('### 交叉点抽取\n重点找这些交叉点：\n' + crossBlock), 'brainstorm prompt: 交叉点紧跟章节头（列表行形态，逐字）')

  const planBlock = SNAPSHOT_PLAN.map(it => '- [ ] ' + it).join('\n')
  assert(planReview.prompt.includes('### 审查清单（读取 plan.md 的 plan_level，逐条核对）\n' + planBlock), 'plan prompt: 审查清单 10 条紧跟章节头（checkbox 形态，逐字）')
  assert(planReview.prompt.split(planBlock).length - 1 === 1, 'plan prompt: 清单块恰好出现一次（无双重渲染）')

  const execBlock = SNAPSHOT_EXECUTE.map((it, i) => `  ${i + 1}. ${it}`).join('\n')
  assert(acceptance.prompt.includes('以下三项始终必查'), 'execute prompt: 含「以下三项始终必查」引入语')
  assert(acceptance.prompt.includes(execBlock), 'execute prompt: 三项必查齐全（2 空格缩进序号行形态，逐字）')
  assert(acceptance.prompt.split(execBlock).length - 1 === 1, 'execute prompt: 三项块恰好出现一次（无双重渲染）')

  // verify 阶段退役后渲染面断言删除（阶段文件不存在）；常量形态断言保留（常量仍在）
  assert(REVIEW_CHECKLISTS.verify[0].includes('①') && ['②', '③', '④'].every((n, i) => REVIEW_CHECKLISTS.verify[i + 1].startsWith(n)),
    'verify 四段编号形态：①嵌于首条（命中条件说明后）、②③④各段段首（照 design §6 ①~④ 分段）')
  assert(REVIEW_CHECKLISTS.verify.slice(0, 3).every(it => it.endsWith('；')) && REVIEW_CHECKLISTS.verify[3].endsWith('。'),
    'verify 段尾标点形态：前三段以；收尾、末段以。收尾（design §6 原文标点，条目自含语义完整）')

  // 常量侧逐条字面断言：REVIEW_CHECKLISTS 每条都在对应 stage prompt 里
  for (const it of REVIEW_CHECKLISTS.brainstorm) {
    assert(grill.prompt.includes(it), `brainstorm prompt 含条目字面: ${it.slice(0, 16)}...`)
  }
  for (const it of REVIEW_CHECKLISTS.plan) {
    assert(planReview.prompt.includes(it), `plan prompt 含条目字面: ${it.slice(0, 16)}...`)
  }
  for (const it of REVIEW_CHECKLISTS.execute) {
    assert(acceptance.prompt.includes(it), `execute prompt 含条目字面: ${it.slice(0, 16)}...`)
  }
}

console.log(`\n${failed === 0 ? '✅ 全部通过' : `❌ ${failed} 项失败`}`)
if (failed > 0) throw new Error(`${failed} test(s) failed`)
