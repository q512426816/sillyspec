# ROADMAP（路线登记——工具工作区）

> **位置裁决**（D-002，2026-11-22 用户裁决）：路线/规划类资产归工具工作区 `.sillyspec/docs/`（与 scan 文档同域），不放项目 docs/——工具工作区是长期项目资产区；闭环三环=拒绝概念走 knowledge 决策通道（机器检索注入）、批次状态随归档回写、立项指引可按行引用。
> **状态回写纪律**：每批变更归档后回写本表「状态」列（一行 Edit）；拒绝概念/否决记录一律走变更内 `decisions add`（收口蒸馏进 knowledge），不写死文档。
> 来源：2026-11-21 mattpocock/skills 四视角调研（生态分发/架构复用/方法论盲维/提示词微设计）。

## Agent 使用效率专项路线（2026-12-24-agent-workflow-efficiency，MASTER 受管）

> 立项形态：MASTER 父包 + 五子包（C1 评估工具/题库/基线 → C2 黑盒契约/阻断恢复 → C3 输出精简 → C4 验证复用 → C5 问询/恢复）；状态列随各子包归档回写（2026-12-25 父包 task-03 登记）。最高验收原则：真实 Agent 自然语言派单实际表现为最终验收依据。

| 期 | 子包 | 立项形态 | 依赖 | 状态 |
|---|---|---|---|---|
| 第一批 | C1 `2026-12-24-agent-eval-harness` | 完整流程（MASTER 受管子包，main 仓） | 无 | ✅ 已交付 archived（r1-8753a2c5；集成 89a89b21） |
| 第二批 | C2 `2026-12-24-agent-blackbox-contract` | 完整流程（MASTER 受管子包，main 仓） | C1 | ✅ 已交付 archived（r1-528e92f8；集成 a17fde11） |
| 第二批 | C3 `2026-12-24-agent-output-slim` | 完整流程（MASTER 受管子包，main 仓） | C1、C2 | ✅ 已交付 archived（r1-1f07d7bd；集成 d7d797aa） |
| 第二批 | C4 `2026-12-24-agent-verify-reuse` | 完整流程（MASTER 受管子包，main 仓） | C1、C2 | ✅ 已交付 archived（r1-89aa205a；集成 0e5b40cf） |
| 第三批 | C5 `2026-12-24-agent-ask-resume` | 完整流程（MASTER 受管子包，main 仓） | C1、C2、C3、C4 | ✅ 已交付 archived（r1-1b69b663；集成 7592ed9d） |
| 最终 | 父包最终验收 `2026-12-24-agent-workflow-efficiency` | MASTER 父包 | C1–C5 全交付 | ✅ 已归档（merge-to-main fa0d67d7；联验 accepted；第一/二层通过，第三层真实派单门待工具源码不可见环境执行） |
| 合并后返修 | `2026-12-25-agent-efficiency-review-fix` | 完整流程（独立变更，父包原始 FR 口径） | 父包 merge-to-main fa0d67d7 | ✅ 已归档（apply 到 main 80fe94ec 基线；P0-1 导出适配/无输入不 pass、P0-2 查表分类+项目派生+交叉验证、P0-3 按项复用接入实际执行路径 e2e ABC、P1-1 七形态分栏+实测对照、P1-2 授权谓词三处真实路径；第三层真实派单盲测待安排，不宣称专项最终验收通过） |

## Micro 极简变更三期路线（2026-12-21-micro-flow-protocol，MASTER 受管）

> 立项形态：MASTER 父包 + 三子包（C1/C2 完整流程、C3 轻量评估）；状态列随各子包归档回写（2026-12-23 父包 task-02 登记）。

| 期 | 子包 | 立项形态 | 依赖 | 状态 |
|---|---|---|---|---|
| 第一期 | C1 `2026-12-21-micro-spec-core` | 完整流程（MASTER 受管子包，main 仓） | 无 | ✅ 已交付 r4-1eb145bc（集成分支 a5e3290e；r3=验证真实性两 P0 返修 D-042/D-043，r4=冻结补丁路径歧义返修 D-044） |
| 第二期 | C2 `2026-12-21-micro-sillyhub-card` | 完整流程（跨仓子包 repo: sillyhub，双账治理 D-001@v1） | C1 契约 micro-doc-shape v1 | ✅ 已交付 r2-b1e75f9a（集成分支 7ec6dbb9；r2=真实归档双字段契约返修 D-013，真实夹具 E2E 纪律） |
| 第三期 | C3 `2026-12-23-micro-sample-eval` | 轻量评估（required:false） | C1 交付后真实样本积累 | ⏸ 待样本（n=0 条件性报告已出，默认选道保留；不阻塞父包） |

## mattpocock/skills 吸收路线

总判断：纪律拓扑两家同构（需求拷问→spec→任务图→TDD→审查→交接），差距在我们 prompt 数据源面的文本工程质量——吸收其文本工程纪律，不动机器护栏内核。**全量照搬流程形态已否决**：见 knowledge 决策 D-001（变更 2026-11-22-roadmap-loop-closure，八条不抄理由在决策正文）。

### 批次表

| 批次 | 内容 | 建议变更名（以实际立项为准） | 立项形态 | 依赖 | 状态 |
|---|---|---|---|---|---|
| 批 0 | 方案+调研清单落盘 ROADMAP（本章节前身） | 2026-11-21-mattpocock-absorb-roadmap | 轻量变更 | 无 | ✅ 已归档（交付 cc71c394／归档 0fd5fbac） |
| 批 1 | 一行级吸收包：seam 约定/三层审查优先级/「是」=推荐/DEBUG 前缀+变异自证/回退门+爆炸半径/out-of-scope 沉淀位 | 2026-11-21-prompt-microdesign-pack | 轻量变更 | 无 | ✅ 已归档（交付 23af3e55／归档 436ef561）；out-of-scope 沉淀位后被 D-002 撤销归 knowledge 通道 |
| 批 2 | 诊断环 skill：red-capable 复现命令硬前置五阶段 gated（.claude/skills/sillyspec-diagnose/） | 2026-11-22-diagnose-skill | 轻量变更 | 无 | ✅ 已归档（交付 fc09622b／归档 2eebe7de） |
| 批 3a | 纪律原语盘点（不动码）→ docs/sillyspec/prompt-primitives-survey.md（25 候选/高优 8 条） | 2026-11-22-prompt-primitive-survey | 轻量变更 | 批 1 合入后 | ✅ 已归档（交付 dddf86ff／归档 bf252852） |
| 批 3b | include 参数化：resolvePromptIncludes 增 {{include:name\|focus=x}}；按 survey 施工顺序抽高优 2+5 直抽、后 4/9 参数化——每批跑金档再生+include 计数测试 | 2026-11-22-include-param-primitives | 轻量或小完整流程 | 3a（已就绪） | ✅ 已归档（2026-11-23 恢复续干：参数化管道+高 2/5 直抽 ×5 位+高 4/9 逐字共性段 ×5 位；计数测试 8 族零回归；归档 9c580296。实际抽取面=逐字共性零参模板——三律骨架各阶段形态差异大不强抽、brainstorm 高 9 展开形态同，budget/pack 参数消费面留批 3c） |
| 批 3c | 指令层/证据层分离：实证引用外移 knowledge，prompt 正文留纯指令（execute.js 1668 行根治） | 待 3b 试点后定名 | 完整流程 | 3b 试点验证 | ⬜ 待立项 |
| 批 4 | knowledge 词汇通道：常读词汇旁路（glossary 类无条件注入）+ ADR 三条件门 | 2026-11-22-knowledge-vocab-channel | 轻量变更（倒推收口：实现经 mattpocock 链路交付后登记） | 无（实际先于 3b 交付——2026-11-22 用户拍板差距矩阵 T1+T2） | ✅ 已归档（5 票 implement-spec 并行+双轴 code-review 修复；integration/vocab-channel 合回 main；归档 44ba191b；体验复盘见吸收工作树 .scratch/mattpocock-absorb/retro-report.md） |
| 批 5① | 上架 Claude 插件市场：.claude-plugin/marketplace.json+plugin.json+版本同步 check | 待用户拍板后定名 | 轻量变更 | 用户决策 | ⬜ 待拍板 |
| 批 5② | init/config 三段式交互（先探测后问/每问带推荐/已定跳过） | 2026-11-22-init-config-three-phase | 轻量变更 | 用户决策（2026-11-22 优化起手序拍板） | ✅ 已归档（推荐依据锚随单 A 同源织入；归档 7cba9e69） |

### 搁置区（不立项，攒证据后重评）

| 条目 | 观察方式 | 重评触发条件 |
|---|---|---|
| wayfinder 跨会话决策票图 | 下一个多阶段大工程先手工按「决策图+票」方式管理 | 手工用出频率证明价值，再考虑做成 skill |
| ~~retro 环境轴~~ → **已转正候选（2026-11-22）**：重评条件提前满足——mattpocock 链路 retro 阶段完成首次手工审视，产出 2 条 mechanical finding（A1 提取器路径锚定/A2 再生 diff 提示），见 retro-report.md；建议形态=收口 distill 前加环境问句+A1 随小修带入 | 已做一次（retro-report.md） | 已满足 |
| SKILL.md frontmatter 最小校验 | 随批 1 顺带评估是否并入（CI 或 flow done 顺带） | 批 1 已归档——未并入，独立小变更候选 |

### 新增候选（2026-11-22 mattpocock 链路实测沉淀，来源 retro-report.md）

| 条目 | 实证 | 建议形态 |
|---|---|---|
| ~~T4 中途纠正协议~~ ✅ 已交付（2026-11-22-recommend-anchor-recorrect，wait 两注入点+autoMeta 分支不注入） | 本会话用户两次方向性纠偏（「你没听懂吗」/「纯 matt 流程」） | 已落：prompt 纪律行 |
| ~~轻量 tasks 可选 blocked-by 行~~ ✅ 已交付（2026-11-22-tasks-blocked-by：标注解析/软门警告/frontier 指针） | 5 票并行的 frontier 加派节奏收益 | 已落：task-tick 识别+flow 横幅语法说明 |
| 推荐依据锚（决策问推荐必附一手锚，无依据降级开放问）——brainstorm 分型协议增量 | Q1 无依据推荐被用户识破实证 | 已落：随 2026-11-22-recommend-anchor-recorrect 织入 brainstorm 分型协议 |
| 评审任务书双轴分报（Standards/Spec 并行不合并不重排） | 双轴评审抓到 2 硬违规+1 缺口且各归其位 | 评审任务书模板吸收（轻量）——⬜ 未开工 |
| ~~A1 提取器路径锚定~~ ✅ 已交付（2026-11-22-recommend-anchor-recorrect：sanitizeDemoPath+main-guard，产物环境无关） | 票 04/05 各撞一次路径噪音 | 已落：mechanical 修复 |
| **stage-review `--refresh-hash` 语义门缺口**（2026-12-20 T5 四轮用户复核实证）：主文档实质性修订（写入原子性 / 裁决规则 / 失败恢复语义）后，`register-stage-review --refresh-hash` 机械把旧 review 结论绑定到新 hash，gate 放行且审查正文仍停留在旧版口径（design/plan 两份 review 均出现「哈希匹配 ✅ / 正文覆盖新版 ❌」） | 用户直接读 review.json 对账：docHash 匹配但正文仍认可已被取代的「每 op 写一次」 | 轻量变更：①refresh 时按 diff 信号判级——design「总体方案 / 接口定义」节或 decisions 版本升版（supersedes 新增）命中即要求显式复审，否则 reviewerNotes 自动追加「机械对齐·语义未复审」并在 gate 输出 ⚠️；②reviewScope 增 `staleAgainst: [D-xxx@vN]` 让 coveredItems 与当前决策版本对账，版本不匹配降为 cannot_verify 级警示 |
| **findDuplicateGlobalIds 引用扫描按组重扫（3.8s / 平台仓 126 组）**（2026-12-21 T5 Wave 3 复核 gap）：每重复组调一次 scanGlobalIdRefs 全目录重扫（≈30ms×126），doctor / CI validate 每次承担 | 复核 V6 度量实测 3.8s | 轻量变更：一次遍历按号集合批量扫描（行内 token 抽取 + Set 成员判定）→ ~30ms；scanGlobalIdRefs 单号 API 保留为批量函数的单元素特例 |

### 明确不抄清单

见 knowledge 决策 **D-001**（变更 2026-11-22-roadmap-loop-closure）：frontier 整轮齐发、spec 禁写文件路径、双轴并行子代理评审、triage 状态机、Skill-tool 互调机制、GLOSSARY 取代 knowledge、配置落盘 docs/agents、不发 npm/PR 关门/newsletter 漏斗——八条各附与内核冲突点，重复提案检索命中即引用关掉。
