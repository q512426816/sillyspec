import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import path from 'path'
import { buildContractMatrix, buildConsumerInjection, buildContractFieldInjection } from '../contract-matrix.js'
import { getRule } from '../stage-contract-spec.js'
import { renderDispatchInstruction } from '../dispatch/strategy.js'
import { isPathASupported } from '../dispatch/backends/sillyhub-mcp.js'
import { readMcpConfig } from '../sillyhub-mcp/config.js'
import { gitQuiet } from '../git-helper.js'
import { REVIEW_CHECKLISTS } from '../stage-review-checklist.js'
import { parseRepo, collectCardBatchFacts, recommendWaveGroups } from './plan-postcheck.js'
// 模块卡分级解析（token 成本优化 P0a）。注意：module-resolve.js 反向 import 本文件的
// parseTaskRegistry（注册表同口径）——双向引用均为函数声明 + 调用时解引（无模块初始化期
// 交叉求值），ESM live binding 下安全；两边都是纯读函数，无副作用序问题。
import { resolveChangeModuleCards } from '../module-resolve.js'
// 决策锚点触碰事实（2026-08-24-decision-touch-cli-drift task-01，W-A 主渲染点 D-003）：
// changedFiles 口径与 {DOCS_DEBT} 现算同源（collectExecuteChangedFiles 唯一实现，勿双写）
import { collectExecuteChangedFiles, computeDecisionTouches, renderDecisionTouchFacts } from '../docs-debt.js'
// Wave 粒度机械知识注入（2026-09-14-knowledge-loop-close task-04，FR-04）：两模块均为 fs/path
// 叶子，无环。为什么不 import run/prompt.js 的 buildKnowledgeInjection：prompt.js → stages/index.js
// → 本文件的既有依赖方向（run 编排 stages），本文件反向静态 import 会在「本文件作模块图入口」
// （test 直 import 本文件皆此形态）触发 stages/index.js 顶层 stageRegistry 对本文件 definition
// const 的 TDZ 求值（ESM 环实证 2026-09-14）。此处为同格式本地孪生，漂移由
// test/knowledge-inject.test.mjs 格式等价断言锁定——改 prompt.js 版必同步改此处。
import { matchKnowledge, resultChannel } from '../knowledge-match.js'
import { matchKnowledgeWithScope, graphPathCandidates, scopeTelemetryRefs } from '../knowledge-graph.js'
import { appendKnowledgeHit } from '../knowledge-hits.js'
// 词汇通道（mattpocock-absorb ticket-02）：Wave 面复用票 01 阶段级同一 readVocabSection
// （fs/path 叶子纯函数，静态 import 无环），词汇读取与段渲染禁止第二套实现——同源锁见
// test/knowledge-vocab-channel.test.mjs 第 7 节。
import { readVocabSection } from '../knowledge-vocab.js'

// 机械知识注入限额（与 run/prompt.js KNOWLEDGE_INJECT_MAX_FILES/MAX_LINES 同值孪生，R-02 膨胀控制）
const KNOWLEDGE_INJECT_MAX_FILES = 3
const KNOWLEDGE_INJECT_MAX_LINES = 40

/**
 * task 卡机器键解析（2026-11-02-knowledge-fusion 评审 P1）：target_files / allowed_paths
 * 三形态——内联列表 `[a, b]`、inline `a, b`、块列表（字段行后 `- item` 行）；剥 NEW: 前缀
 * 与反引号/引号。旧实现用单行正则 + \s* 跨行，块列表只捕获首项且带 `- ` 前缀。
 */
export function parseTaskCardPaths(text) {
  const out = []
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:target_files|allowed_paths)\s*[：:]\s*(.*)$/.exec(lines[i])
    if (!m) continue
    const inline = m[1].trim()
    if (inline) {
      const cleaned = inline.replace(/^\[|\]$/g, '')
      for (const part of cleaned.split(/[,，\s]+/)) if (part) out.push(part)
      continue
    }
    // 块列表：后续 `- item`（缩进可选），遇到非列表行停止
    for (let j = i + 1; j < lines.length; j++) {
      const lm = /^\s*-\s+(.+)$/.exec(lines[j])
      if (!lm) break
      out.push(lm[1].trim())
    }
  }
  return out.map((p) => String(p)
    .replace(/^NEW:\s*/i, '')
    .replace(/^`+|`+$/g, '')
    .replace(/^['"]|['"]$/g, '')
    .trim())
    .filter(Boolean)
}

/**
 * Wave 粒度机械知识注入段（task-04，FR-04 / D-002@v1 总体方案 D）：用本 Wave 各 task 标题拼接
 * 串跑 matchKnowledge，命中文件正文以纯文本段注入 buildWavePrompt 输出（**禁止 {{include:}} 形式**
 * ——execute-testcase-design-include.test.mjs:74 include 计数恰为 1 的断言约束）。未命中知识段为
 * ''（零字节零变化）。命中同时 appendKnowledgeHit 落 hits.jsonl 一条 type:inject 记录。
 *
 * 词汇基准段旁路（mattpocock-absorb ticket-02）：knowledge/glossary.md 在场时本段恒追加
 * 「📖 词汇基准」小节（复用票 01 readVocabSection 同一读取与渲染，禁止第二套实现）——
 * 零命中 Wave 也在场（旁路独立于匹配层，不占 top-3、不进命中分母、不产生遥测），子代理
 * 与主代理共享同一套域语言；缺失/全空白恒 ''（proceed silently，Wave prompt 与无本特性时
 * 逐字一致）。拼装序与阶段级一致：命中知识段 → 空行 → 词汇段。
 * best-effort：任何异常返回 ''，不阻断 Wave prompt 组装（INDEX/knowledge 缺失时 matchKnowledge
 * 本就返回 matched:false，brownfield no-op）。
 */
function buildWaveKnowledgeSection(changeDir, wave) {
  if (!changeDir) return ''
  try {
    const specBase = path.dirname(path.dirname(changeDir))
    const knowledgeDir = path.join(specBase, 'knowledge')
    // 词汇基准段（ticket-02）：旁路读取独立于匹配结果——在场恒注入、缺失恒 '' 零告警
    const vocabSection = readVocabSection(knowledgeDir)
    // Wave 任务名串：本 Wave 各 task 标题拼接（buildWavePrompt 唯一稳定的 Wave 级任务语料）
    const query = (Array.isArray(wave && wave.tasks) ? wave.tasks : [])
      .map(t => String((t && t.name) || '')).filter(Boolean).join(' ')
    if (!query.trim()) return vocabSection ? vocabSection + '\n' : ''
    // scope 键（2026-11-02-knowledge-fusion FR-04）：Wave 用 task 卡 target_files/allowed_paths
    // （机器键）→ graphPathCandidates 规整为图内精确文件路径；无卡/无声明不编造
    const scopeFiles = graphPathCandidates((wave.tasks || []).flatMap((t) => {
      const file = t && (t.file || (t.index ? path.join('tasks', `task-${String(t.index).padStart(2, '0')}.md`) : ''))
      if (!file) return []
      try {
        return parseTaskCardPaths(readFileSync(path.join(changeDir, file), 'utf8'))
      } catch { return [] }
    }))
    const result = matchKnowledgeWithScope(knowledgeDir, query, { scopeFiles })
    const humanEntries = result.entries || []
    const routeHits = result.routeHits || []
    const scopeEntries = result.scopeEntries || []
    if (humanEntries.length === 0 && routeHits.length === 0 && scopeEntries.length === 0) {
      // 零命中：知识段零字节（既有口径不变），词汇段仍恒注入（旁路独立路径）
      return vocabSection ? vocabSection + '\n' : ''
    }
    const lines = []
    if (humanEntries.length > 0 || routeHits.length > 0 || scopeEntries.length > 0) {
    // ── 以下与 run/prompt.js renderKnowledgeInjectSection 同格式孪生（含段头文案/截断标记）──
    const ref = e => (e.anchor ? `${e.file}#${e.anchor}` : e.file)
    lines.push(`### 📚 命中知识（CLI 按 Wave 任务名机械匹配，top-${KNOWLEDGE_INJECT_MAX_FILES}——勿自行重跑 INDEX 匹配）`)
    if (humanEntries.length > 0) {
    lines.push(`Status: matched | Entries: ${humanEntries.length} | Sources:`)
    for (const e of humanEntries) lines.push(` - ${ref(e)}`)
    lines.push(`（命中清单如上；正文按相关度注入前 ${KNOWLEDGE_INJECT_MAX_FILES} 个不同文件，单文件首 ${KNOWLEDGE_INJECT_MAX_LINES} 行截断——未注入条目需要时按 Sources 路径自行读取）`)
    const seen = new Set()
    const picked = []
    for (const e of humanEntries) {
      if (seen.has(e.file)) continue
      seen.add(e.file)
      picked.push(e)
      if (picked.length >= KNOWLEDGE_INJECT_MAX_FILES) break
    }
    for (const e of picked) {
      lines.push('')
      lines.push(`── ${ref(e)}${e.display ? `（${e.display}）` : ''} ──`)
      let body = ''
      try {
        body = readFileSync(path.join(knowledgeDir, e.file), 'utf8').replace(/\r\n?/g, '\n')
      } catch (err) {
        lines.push(`（文件不可读：${err && err.message ? err.message : err}）`)
        continue
      }
      const bodyLines = body.split('\n')
      if (bodyLines.length > KNOWLEDGE_INJECT_MAX_LINES) {
        lines.push(bodyLines.slice(0, KNOWLEDGE_INJECT_MAX_LINES).join('\n'))
        lines.push('…（截断）')
      } else {
        lines.push(body.replace(/\n+$/, ''))
      }
    }
    }
    if (routeHits.length > 0) {
      lines.push(`🧭 决策/FR 路由命中（专用通道，按需 Read）：${routeHits.slice(0, 3).map(ref).join('；')}`)
    }
    if (scopeEntries.length > 0) {
      lines.push(`📚 触达文件关联手工条目（scope，按需 Read）：${scopeEntries.slice(0, 3).map(ref).join('；')}`)
    }
    }
    try {
      // channel 单源记录（FR-04，2026-11-05-knowledge-search-observability）——画像/调优数据地基
      appendKnowledgeHit(path.join(specBase, '.runtime'), {
        type: 'inject',
        change: path.basename(changeDir),
        query,
        channel: resultChannel(result),
        matchedFiles: result.matched ? [...humanEntries, ...routeHits].map(e => (e.anchor ? `${e.file}#${e.anchor}` : e.file)) : [],
        ...(result.matched ? (() => {
          const scopeMatchedFiles = scopeTelemetryRefs(result, { includeRejected: false })
          return scopeMatchedFiles.length > 0 ? { scopeMatchedFiles } : {}
        })() : {}),
      })
    } catch { /* 遥测 fail-soft（R-04） */ }
    // 组装（ticket-02）：命中知识段（既有字节）→ 空行 → 词汇段；词汇缺失时返回值与
    // 既有实现逐字一致（零膨胀）。段尾统一 '\n'，与调用点模板行衔接。
    const knowledgeBlock = lines.join('\n') + '\n'
    return vocabSection ? `${knowledgeBlock}\n${vocabSection}\n` : knowledgeBlock
  } catch {
    return ''
  }
}

/**
 * 任务注册表解析（2026-08-20-task-truth-unify D-001@v1：tasks.md 唯一任务真相）。
 * 行契约：`- [ ] task-01: 名称 [model:xxx] (depends_on: task-01,02)`——标注均可选；
 * ql-xxx 等 task-XX 前缀之外的行（quick 挂载条目）与注册表正交，不收。
 * @param {string} tasksContent - tasks.md 文件内容
 * @returns {Array<{index:number, id:string, name:string, done:boolean, model:string|null, dependsOn:string[], file:string, steps:string, reference:string}>}
 */
export function parseTaskRegistry(tasksContent) {
  const tasks = []
  if (!tasksContent) return tasks
  for (const line of String(tasksContent).split('\n')) {
    const m = line.match(/^[-*]\s*\[([ xX])\]\s*task-(\d+)\b[:：]?\s*(.*)/)
    if (!m) continue
    let name = (m[3] || '').trim()
    let model = null
    const modelMatch = name.match(/\[model:([^\]]+)\]/i)
    if (modelMatch) { model = modelMatch[1].trim(); name = name.replace(modelMatch[0], '').trim() }
    let dependsOn = []
    const depMatch = name.match(/\(depends_on:\s*([^)]+)\)/i)
    if (depMatch) {
      dependsOn = depMatch[1].split(/[,，]/).map(s => s.trim().replace(/^task-/i, '')).filter(Boolean).map(n => `task-${n.padStart(2, '0')}`)
      name = name.replace(depMatch[0], '').trim()
    }
    // 兼容行尾 (文件路径) 尾注（旧 plan 内联习惯在 tasks.md 沿用时同样收容）
    let file = ''
    const fileMatch = name.match(/\(([^()]+)\)$/)
    if (fileMatch) { file = fileMatch[1].trim(); name = name.replace(/\([^()]+\)$/, '').trim() }
    tasks.push({
      index: parseInt(m[2], 10),
      id: `task-${m[2].padStart(2, '0')}`,
      name,
      done: (m[1] === 'x' || m[1] === 'X'),
      model,
      dependsOn,
      file,
      steps: '',
      reference: ''
    })
  }
  return tasks
}

/**
 * 校验 tasks.md（任务注册表）× plan.md（Wave ID 引用）是否满足 execute 执行契约。
 * 新契约（D-001@v1）：任务清单唯一真相在 tasks.md；plan.md Wave 段下为纯 ID 引用行
 * （`- task-01`，不重抄任务名），交叉校验存在性/覆盖恰一次/编号连续。
 * @param {string} tasksContent - tasks.md 文件内容
 * @param {string} planContent - plan.md 文件内容
 * @returns {{ ok: boolean, errors: string[], warnings: string[], tasks: object[], waves: object[] }}
 */
export function validatePlanForExecute(tasksContent, planContent) {
  const errors = []
  const warnings = []
  const plan = String(planContent || '')
  const registry = parseTaskRegistry(tasksContent)

  if (!plan.trim() && !String(tasksContent || '').trim()) {
    return { ok: false, errors: ['plan.md 与 tasks.md 内容均为空'], warnings, tasks: [], waves: [] }
  }

  // 检查 0: Wave 编号带字母后缀（如 "## Wave 2b"）→ 显式报错（坑 plan-wave-letter-suffix）
  const letterSuffixWaves = [...plan.matchAll(/^#+\s*Wave\s+(\d+)([a-z])(?![a-z0-9])/gim)]
  for (const m of letterSuffixWaves) {
    errors.push(
      `Wave 编号带字母后缀：${m[0].trim()}（"${m[1]}${m[2]}"）不被支持。` +
      `解析器只认纯数字编号（"## Wave N"），字母后缀会被截断为 "${m[1]}" 与显式 Wave ${m[1]} 静默合并强制并行。` +
      `解法：改顺序纯数字编号（Wave 3/4…）或并入相邻 Wave`
    )
  }

  // 检查 0.5: 旧格式残留——plan.md 内出现任务名级 checkbox 行（任务清单旧家）→ 指路迁移
  const legacyCheckbox = [...plan.matchAll(/^[-*]\s*\[[ xX]\]\s*task-\d+\b[:：]/gim)]
  if (legacyCheckbox.length > 0) {
    errors.push(
      `plan.md 含 ${legacyCheckbox.length} 处旧格式任务 checkbox 行（"- [ ] task-XX: 名称"）。` +
      `新契约（2026-08-20-task-truth-unify）：任务清单唯一真相在 tasks.md，plan.md Wave 段下只写纯 ID 引用行。` +
      `迁移：把任务 checkbox 行移入 tasks.md（保留 [model:xxx]/(depends_on: …) 行内标注），plan.md Wave 段改为 "- task-XX" 引用行`
    )
  }

  const waves = parseWavesFromPlan(plan, registry)
  const allTasks = registry

  // 检查 0.6: plan_level 锚点缺失（2026-08-21 审查 CLI-5）：plan_level 是 review tier 的
  // 判定主锚（classifyReviewTier）——漏写时静默退文件数启发式，full 级大变更会被降级成
  // self 自审且无人报错（降级方向比 fail 更危险）。与 gates 读侧同口径：任意行 plan_level:。
  const fmLine = plan.split('\n').find(l => l.trim().startsWith('plan_level:'))
  if (!fmLine) {
    errors.push(
      `plan.md 缺 plan_level 锚点。brainstorm 的规模判定落盘（frontmatter 写 plan_level: none|light|full）是 review 分级的主锚，` +
      `漏写会静默退文件数启发式——full 级变更可能被降级自审。修复：在 plan.md frontmatter 补一行，如 plan_level: full`
    )
  } else {
    const planLevelValue = fmLine.split(':')[1].trim()
    if (!['none', 'light', 'full'].includes(planLevelValue)) {
      errors.push(
        `plan_level 值非法：${JSON.stringify(planLevelValue)}（合法值 none|light|full）。` +
        `非法值在 review 分级中被当作无锚点处理，同样会静默退文件数启发式`
      )
    }
  }

  // 检查 0.8: Wave 标题格式不对（W1/波次1 等）→ 引用行不被收容，静默退化隐式单 Wave
  // 串行执行——Wave 分组意图丢失且无提示（原「标题格式不对」诊断的新契约承接）。仅在确有疑似标题
  // 且无任何显式 Wave 被解析时报，正常 Wave 10/带括号标题不误伤。
  const hasExplicitWave = waves.some(w => !w.implicit)
  const waveLikeHeading = /^#+\s*(?:wave\s*\d+|w\d+|波次\s*\d+)/im
  if (!hasExplicitWave && waveLikeHeading.test(plan)) {
    errors.push(
      `Wave 标题格式不对：必须字面 "## Wave N"（Wave + 空格 + 数字），"## W1" / "## Wave1" / "## 波次1" 都不被识别。` +
      `其下的 "- task-XX" 引用行不会被收容——所有任务将退化为单个隐式 Wave 串行执行（Wave 分组意图丢失，无法按组并行/验收）`
    )
  }
  // 检查 0.9（坑 wave-heading-undercount，2026-08-21 实证）：部分 Wave 被识别 + 部分
  // wave-like 标题漏识别（6 标题解析 5 个）→ 漏掉 Wave 的任务静默落入后续步骤，收尾靠
  // 批量完成兜住才没出事。逐个点名漏网标题，plan --done 即阻断修复。
  if (hasExplicitWave) {
    const strictRe = /^#+\s*Wave\s*\d+/i
    const missed = plan.split('\n')
      .map(l => l.replace(/\r$/, ''))
      .filter(l => waveLikeHeading.test(l) && !strictRe.test(l))
    if (missed.length > 0) {
      errors.push(
        `存在 ${missed.length} 个「疑似 Wave 标题但未被识别」的行（其余 Wave 已正常解析，这 ${missed.length} 个段的任务会漏进后续步骤）：` +
        missed.slice(0, 5).map(l => `"${l.trim().slice(0, 50)}"`).join('、') +
        `。必须字面 "## Wave N" 格式（Wave+空格+数字），修正后重跑 plan --done`
      )
    }
  }

  // 检查 1: 注册表非空（tasks.md 无 task-XX checkbox → 三类根因诊断）
  if (allTasks.length === 0) {
    const diags = diagnoseNoTaskRegistry(tasksContent, plan)
    errors.push('tasks.md 中没有找到 task-XX checkbox（任务注册表为空，格式: "- [ ] task-XX: 任务名"）')
    for (const d of diags) errors.push(`  诊断：${d}`)
    return { ok: false, errors, warnings, tasks: allTasks, waves }
  }

  // 检查 2: task id 唯一性（tasks.md 内重复行）
  const idCounts = {}
  for (const task of allTasks) idCounts[task.id] = (idCounts[task.id] || 0) + 1
  for (const [id, count] of Object.entries(idCounts)) {
    if (count > 1) errors.push(`task id 重复: ${id} 在 tasks.md 出现 ${count} 次`)
  }

  // 检查 3: task id 连续性（从 1 开始；ids[0]!==1 时整体跳过 = 兼容旧变更编号不从 1 起，
  // 契约由 test/plan-execute-contract.test.mjs Case 10 钉死，勿改）
  const ids = allTasks.map(t => t.index).sort((a, b) => a - b)
  if (ids.length > 0 && ids[0] === 1) {
    for (let i = 0; i < ids.length; i++) {
      if (ids[i] !== i + 1) {
        errors.push(getRule('plan.task-id-continuity').failMessage.replaceAll('${expected}', String(i + 1).padStart(2, '0')).replaceAll('${actual}', String(ids[i]).padStart(2, '0')))
        break
      }
    }
  }

  // 检查 4: task name 非空（注册表行）
  for (const task of allTasks) {
    if (!task.name || !task.name.trim()) {
      errors.push(`${task.id}: 任务名为空（tasks.md 行格式 "- [ ] ${task.id}: 一句话任务名"）`)
    }
  }

  // 交叉校验：plan.md Wave 引用 × tasks.md 注册表（仅显式 Wave 结构参与；隐式 Wave 由
  // parseWavesFromPlan 从注册表整体合成，天然全覆盖）
  const explicitWaves = waves.filter(w => !w.implicit)
  if (explicitWaves.length > 0) {
    const refCount = {}
    for (const wave of explicitWaves) {
      for (const task of wave.tasks) {
        refCount[task.id] = (refCount[task.id] || 0) + 1
        if (task.dangling) {
          errors.push(`plan.md Wave ${wave.index} 引用的 ${task.id} 不存在于 tasks.md 注册表（悬空引用）`)
        }
      }
    }
    // 覆盖恰一次：注册表每个 id 必须被引用（缺失）且只被一个 Wave 引用（重复）
    for (const task of allTasks) {
      const n = refCount[task.id] || 0
      if (n === 0) errors.push(`${task.id} 未被任何 Wave 引用（plan.md Wave 段缺 "- ${task.id}" 引用行——未引用的任务不进 execute 步骤）`)
      if (n > 1) errors.push(`${task.id} 被多个 Wave 重复引用 ${n} 次（一个任务只属一个 Wave；跨 Wave 依赖用 (depends_on: …) 声明）`)
    }
    // Wave 段空引用诊断
    const emptyWave = explicitWaves.find(w => w.tasks.length === 0)
    if (emptyWave) {
      errors.push(`plan.md Wave ${emptyWave.index} 段下没有任何 "- task-XX" 引用行（新契约 Wave 段只收 ID 引用行）`)
    }
  }

  return { ok: errors.length === 0, errors, warnings, tasks: allTasks, waves }
}

export const definition = {
  name: 'execute',
  title: '波次执行',
  description: '子代理并行 + 按 TDD 档位的测试策略 + 两阶段审查',
  steps: [] // 动态构建，由 buildExecuteSteps() 生成
}

// 固定前缀步骤定义
const fixedPrefix = [
  {
    name: '进度确认',
    migratedFrom: ['状态检查'],
    // noAI 化（2026-09-07）：快照复述/阶段检查机械化（progressConfirm 补 tasks 勾选计数）；
    // 执行范围是会话层信息（$ARGUMENTS 不经 CLI），以用户会话指定为准。步骤名不变。
    noAI: true,
    _cliAction: 'progressConfirm',
    prompt: '',
    outputHint: '当前状态 + 执行范围（CLI 快照输出）',
    optional: false
  },
  {
    name: '加载上下文',
    prompt: `加载计划、设计和代码库上下文。

### 操作
1. 读取 tasks.md（任务注册表与勾选唯一真相；plan.md 只提供 Wave 分组/依赖结构——Wave 段下为纯 ID 引用行）
2. 读取 design.md（技术方案）
3. 读取 CONVENTIONS.md、ARCHITECTURE.md
4. 构建命令（CLI 自 local.yaml 注入，勿再读文件；未配置时按注入说明跑 local detect）：
{LOCAL_COMMANDS}
5. 加载项目总览 \`.sillyspec/docs/<project>/scan/PROJECT.md\`（如存在）

### 模块文档加载（细粒度卡优先——CLI 已按 tasks 卡 allowed_paths 级联匹配）
6. 读取下方注入的 per-task 模块卡表（{MODULE_RESOLVE_TABLE}）——跨全部 _module-map.yaml 最长前缀匹配，子项目细粒度卡优先于根层大卡
7. 主代理与子代理**只读表中命中的卡**：细粒度卡整卡可读（体量小、语义近）；仅粗粒度大卡命中时**按节读**——只读「契约摘要」「注意事项」「定位」，跳过「变更索引」「人工备注」等历史累积段
8. 实现代码时遵循模块卡中描述的接口约定、数据流和依赖关系
9. **利用模块索引快速定位源码**：
    - 用 entrypoints 字段直接找到模块对外 API 的源码位置
    - 用 main_symbols 字段找到核心类/函数的定义位置
    - 子代理优先读模块卡片理解语义，再读 entrypoints/main_symbols 对应的源码
10. 表查询命令同源可复跑：\`sillyspec modules resolve --change <change-name>\`（任务卡改动后重跑刷新表）

### 符号影响面扩展检查
11. **符号影响面扫描**（Critical — execute 前必做）：
    - **重入沿用（省重复消耗）**：若 symbol-impact.md 已存在、结论完整且其文件头「tasks.md 内容指纹」与当前 tasks.md 一致（中断续跑/阶段重开场景），直接复核沿用既有结论，**不重做调用点扫描**
    - **报告骨架勿手写**：先跑 \`sillyspec symbol-impact --change <change-name>\`——CLI 从 tasks.md 生成逐 task \`<!--TODO-->\` 骨架（gate 拦截时也会自动落一份）；把每行占位替换为真实结论（**未替换的 TODO 占位会被 gate 拒绝**，骨架不能直接过门）
    - 读取所有 tasks/task-NN.md，提取每个任务涉及的修改文件
    - 对每个修改文件，检查是否涉及以下变更类型：
      - class 构造函数参数变更（新增/删除/修改参数）
      - 接口（interface）定义变更
      - DTO / 类型定义变更
      - API client 方法签名变更
      - 函数/方法签名变更（参数增删改）
    - 如果涉及上述变更类型，执行调用点搜索（用于补骨架外的调用点证据，不是生成报告的方式）：
      \`\`\`bash
      rg "new ClassName\(" src/
      rg "ClassName\(" src/
      rg "methodName\(" src/
      rg "import.*from.*filePath" src/
      \`\`\`
    - 将搜索到的调用点与 plan.md 和 tasks/task-NN.md 的 allowed_paths 对比
    - **发现调用点不在任何 task 的 allowed_paths 中 → 直接阻断 execute**
    - **报告落盘（CLI 硬校验）**：结论写入 \`{SPEC_ROOT}/changes/<change-name>/symbol-impact.md\`，每个 task 一行结论（task-XX: 变更类型 + 受影响调用点 + 是否在范围内；无签名级变更也要显式写「无签名级变更」）。\`--done\` 时 CLI 校验该文件存在且覆盖 plan.md 全部 task，缺失或不覆盖会阻断完成
    - 如果调用点不在范围内但任务明确写了"不改原因"，记录但不阻断

### 输出
已加载的上下文摘要（含模块文档 + 源码锚点）+ 符号影响面结论摘要`,
    outputHint: '上下文摘要 + 符号影响面结论',
    optional: false
  },
  {
    name: '确认 worktree 路径',
    prompt: `确认当前 worktree 状态（meta 已由 CLI 注入，勿再跑 worktree meta）。

### worktree 快照（CLI 注入）
{WORKTREE_META}

### 操作
1. **确认工具链可用**：worktree 内项目工具链（lint/format/test 二进制，如 ruff / prettier / uv）可能不全——对本次会用到的工具先跑一次 \`--version\` 确认；缺失则按项目方式安装（Python 项目 \`uv tool install ruff\` / \`uv sync\`，Node 项目 node_modules 已由 CLI 链接主仓）。不要等到 commit 才发现二进制不在 PATH 被 hook 拦。**Python 项目注意**：worktree 自建 .venv 只含 pyproject 声明依赖，pytest 等 dev 工具可能缺失——优先在 worktree 内补装（\`uv sync --group dev\` / \`uv pip install pytest\`），**不要回退用主仓 venv 跑测试**（主仓 venv 加载的可能是主仓代码而非 worktree 代码，环境不一致会掩真 bug）
2. **涉及后端端点的变更拍基线**：跑 \`sillyspec endpoints baseline --change <change-name>\` 拍变更前基线（幂等，已拍过会跳过；在 worktree 内跑即可——CLI 自动把扫描根与落点锚定主仓）——归档时用于计算端点增删

### 铁律
- **worktree 已由 CLI 在 execute 阶段启动时自动创建，不要自行创建或跳过**
- **后续所有子代理的 cwd 必须设为快照中的 worktreePath**
- 快照显示 meta 不可读（说明创建失败）→ 停止并报错
- **不要自行检查 git dirty/uncommitted 状态来判断是否可以进入 worktree，CLI 已自动处理**

### 输出
worktree 路径 + 分支名 + 模式

`,
    outputHint: 'worktree 路径 + 分支名 + 模式',
    optional: false
  },
  {
    name: '确认执行范围',
    prompt: `解析任务，确认执行范围和确认模式。

### 操作
1. 从 plan 中解析 Wave 分组和任务列表
2. 模型档位：若 tasks.md 中某 task 标注了 [model:xxx]，启动该 task 子代理时按标签选模型（档位由 plan 阶段或用户在 tasks.md 显式标注，execute 不在此自动建议——关键词→档位无统一映射，自动建议反而易误导）
3. 确认频率：默认每个 Wave 完成后展示结果（wave 模式）；用户口头指定按 Task 展示或全自动时遵从
4. 知识库：CLI 已按任务上下文机械匹配（changeName + tasks.md 任务行）——命中时下方「知识命中报告」段直接含命中文件正文（top-3 截断），勿自行重跑 INDEX 匹配；无命中且确有需要时才读 \`.sillyspec/knowledge/INDEX.md\`

### 知识命中报告
{KNOWLEDGE_HIT_REPORT}

命中条目正文已由 CLI 机械注入如上（INDEX 行序 top-3 不同文件、单文件截断）——直接阅读获取项目约定与已知模式；Sources 清单中未注入正文的其他命中条目，需要时按路径自行读取。
如无命中条目（Status: no matches），跳过本节。

### 模块文档欠账（CLI 算事实）
{DOCS_DEBT}

如上为 CLI 用 git 事实算出的本变更触及模块文档欠账（无输出=无欠账或归属数据缺失）。
欠账处理：Wave 收尾时顺手同步对应模块卡，不必为此停下。变更索引类条目追加到卡同目录 \`<module>.changelog.md\` sidecar（无则创建；可先跑 \`sillyspec modules split-changelog\` 迁出历史段）——勿把历史条目堆回模块卡正文（卡是子代理的读取税）。
⚠️ **铁律：模块卡 / sidecar 一律写主仓绝对路径 \`{SPEC_ROOT}/docs/<project>/modules/\`（CLI 已替换为绝对路径）**——在 worktree 内执行时**绝不**写 worktree checkout 出来的 \`.sillyspec\` 副本（该副本随 worktree cleanup 整目录蒸发，主仓永远读不到；2026-09-10 实证 task-13 子代理写副本、归档阶段被迫 checkout 补救）。

### 交付边界（变更目录在场 delivery-proposal.json / delivery-boundary.json 时，2026-12-14-delivery-boundary-review / FR-04）
- 执行期只改实现文件 → 零触发（CLI 不以散文正则猜范围）；若需改交付承诺（增删/转移交付项、改验收、改依赖边或作用阶段、改跨包契约或版本）→ 先更新 \`{SPEC_ROOT}/changes/<变更名>/delivery-proposal.json\` → CLI 判承诺级变动置 \`reassessment=pending_review\`（只冻结 affectedChildIds 内子包与总体关闭，无关子包与已完成证据放行）→ \`--wait\` 挂起复评专属确认 → 用户受控裁决（approve token / 「确认修订」/「拒绝修订」）；普通「继续/确认」不授权。批准后由 C 增量应用（C 缺席保持 \`pending_c_apply\` 明示待处理，不谎报生效）；「拒绝修订」保留旧版基线与证据，旧批准不得用于新版。
- 每个 Wave 收尾核对账本：\`handoff=pending_c_apply\` 明示待 C 应用；\`reassessment=pending_review\` / 待确认问题未裁决 → 阶段收口被 gate 阻断（不得跳过、不得手改账本）。

### 歧义裁决权限（非破坏性自行裁决+记录，破坏性停人）
执行中撞到 plan/design 歧义或冲突（任务描述与代码现实不符、两任务契约打架、design 未覆盖的边界情况）时按破坏性分级处理，不要一律停下等用户、也不要静默猜测（外部实测：可控歧义一律停人导致执行会话停摆 9 小时）：
- **非破坏性歧义**（可逆、局部、不改既有 D-xxx 决策语义、不越 allowed_paths 边界、不删不改他人模块）：自行裁决继续干。裁决落盘 \`{SPEC_ROOT}/changes/<变更名>/decisions.md\` 新条目（接续既有最大编号，格式 \`## D-xxx@v1: <短标题>\`，正文含歧义描述/选择/理由/影响 task），并在该 Wave 完成输出中披露「执行期裁决 N 条：D-xxx…」——review/verify 据此对账。⚠️ decisions.md 一律写**主仓** \`{SPEC_ROOT}\` 绝对路径（CLI 已替换），勿写 worktree checkout 的 \`.sillyspec\` 副本（随 cleanup 蒸发，同模块卡铁律）。
- **破坏性/不可逆动作**（删数据/重写他人模块、改共享配置或门禁、跳过测试、扩大 allowed_paths 边界、推翻既有 D-xxx 决策、跨仓联动）：禁止自行裁决，\`sillyspec run execute --wait --reason "<冲突描述>" --options "<裁决A>,<裁决B>,需要更多上下文"\` 停人。
- 拿不准是否破坏性 → 按破坏性处理（fail-closed）；同一歧义重复出现 → 引用既有 D-xxx，不重复裁决。

### 铁律
- **不要询问用户确认频率**，默认 wave 模式；用户已明确口头指定时遵从其指定`,
    outputHint: 'Wave 分组 + 模型分配',
    optional: false
  }
]

// 全局验收步骤定义
const acceptanceSteps = [
  {
    name: '对照设计检查',
    mode: 'acceptance',
    prompt: `对照 design.md 检查所有实现是否与设计一致。

### 执行方式（CLI 按变更规模判定，占位符由 run.js 注入）
tier: {REVIEW_TIER}（{REVIEW_TIER_REASON}）
- tier=self（默认按需独立评审）：当前 agent 汇总执行（对照 design.md 逐项检查 + 偏差说明）；S2/S3 风险档按需默认仅出非阻断提示，不强制独立评审
{{include: review-unsupervised-exempt}}
- tier=independent（仅用户显式要求：local.yaml ceremony.force_tier 为 S2/S3，或 MASTER 子包）：必须用 Agent tool 启动一个独立的 QA 子代理（独立上下文，不共享实现者的分析），子代理对照 design.md 逐项检查实现一致性并输出 review.json。review.json 产物契约（CLI Stage Review Gate 将硬校验，schema + 完整示例 + docHash 算法如下，照抄改值；reviewedFiles 除主文档 design.md 外可追加 git diff 涉及的源码文件）:
{PRIOR_REVIEW_FACTS}
{REVIEW_JSON_CONTRACT}
  该 acceptance review 同时覆盖"代码审查"视角（风格/bug/安全/冗余），后续代码审查步骤仅需轻量复审。

  **审查范围（Task Review 层已退役 2026-09-26——task 粒度不再有前置 review.json 可分层）**：QA 子代理对照 design×实际 diff 逐 task 核验实现一致性（含改动文件与 allowed_paths 对照），以下三项始终必查（task 粒度无前置评审兜底，全靠本层）：
${REVIEW_CHECKLISTS.execute.map((item, index) => '  ' + (index + 1) + '. ' + item).join('\n')}
  **交付边界对账（变更目录在场 \`delivery-proposal.json\` / \`delivery-boundary.json\` 时必查，2026-12-14-delivery-boundary-review / FR-04）**：实际交付是否覆盖提案全部 items（split-child 子包归属正确、无静默缩减）；执行期提案若发生承诺级变动，核对是否经 CLI 复评专属确认（\`reassessment\` 不得停在 \`pending_review\`）；\`handoff=pending_c_apply\` 只能写成「待 C 应用」，不得写成已生效。
  **反例测试核对**（R5 接线，2026-09-26 起随 Task Review 退役自 task 级评审铁律移驻本层）：本次变更新增守卫/门控/校验分支且配有测试时，核对配套反例断言——「守卫不该生效的场景确实不生效」（如：特性关闭时零写盘/无 spec 根零目录创建）。坑实证（R5 batch2 W1）：写盘分支守卫写成死赋值，三轮污染实证才修对——有反例一轮抓死。
  **变异造红自证**（mattpocock diagnosing-bugs Phase 5 同款纪律）：通过临时改代码/fixture 强制造红验证测试灵敏度时，必须 diff 干净副本确认变异真实生效后再信该红——变异未落盘/未生效时红来自别处，属假灵敏度，一轮骗过。

  **产物唯一化（省重复消耗）**：本步逐项对照结论**只落盘一份**——直接写进 review.json 的 \`checklist\` 数组（item=设计要点/FR/决策，note=实现状态 ✅/⚠️/❌ + 偏差说明 + commit 锚点），reviewerNotes 写汇总。**不要**另写独立的 design-check.md 长文（同一份 design×diff 二次消费；2026-08-22 实测该重复一遍 ≈8 分钟全量重读）。
  **执行纪律（坑 review-subagent-stall，2026-09-15 wp EHS 会话实证）**：brainstorm/plan 阶段已实证的结论（既往 stage-review checklist pass 项、file:line 锚点）直接引用勿重验；必读材料读完即逐条出结论落盘，仅结论存疑时定向补证，禁止循环扩大核验面（连续读文件 10+ 次仍零结论 = 基于已读材料立即收敛）。QA 子代理{{include: review-subagent-discipline}}
  **gate 重试修复**：review.json 落盘后若 design.md 又有改版，gate 会**自动机械重算 docHash 放行**（verdict/checklist 保留，结论是否仍适用于新文档需人工确认）——**不要重做审查**（重做=同一材料第三遍）；主文档路径错/缺失不会被自动修复，按 gate 报错修正 reviewedFiles[0]，或跑 \`sillyspec register-stage-review --change <变更名> --stage execute --refresh-hash\`。
  **审查经济学三律（2026-09-20 对撞实验驱动，同 brainstorm/plan 审查步）**：①请求预算硬钳——QA 子代理请求上限 **15 次**（材料包+抽查 task 的 diff 文件+全量重审 task 的核心文件），到达即出 verdict；②FAIL 后增量复审——resume 原 QA 子代理只发修复说明+diff 验证阻断项（不全文重审，5 倍差实证），checklist 追加增量复核行；③并行化——tier=independent 时 run_in_background: true 派发后主代理继续下一知识库审阅步骤，回收在即将 --done 代码审查步骤前；④**审查只读纪律**——QA 子代理工具面只读（Read/Grep/只读 Bash），禁止 Edit/Write 被审产物（源码/四件套/review.json 之外的生成物），唯一可写 review.json——发现问题写 checklist/blockers 由主代理/对应 task 修复（2026-09-20 实证 Grill 越权改 design 15 处：独立性破坏+责任链断裂+回合爆炸；③并行化下同文件双写竞态的前置防线）。

### 操作（材料包口径——2026-09-19-review-material-cli-wiring）
1. **评审材料包（基准面）**：CLI 已机械组装注入下方（src/review-material-pack.js assembleStageReviewMaterials('execute-qa')：diff 摘要＋design 热区＋验收清单）——{{include: material-pack-baseline}}审查范围按上方「审查范围」整段执行；tier=independent 时把整包贴进 QA 子代理派发 prompt：
{REVIEW_MATERIALS}
2. 逐一对照 design.md 中的设计要点与实际代码实现
3. 检查接口签名、数据结构、模块划分是否一致
4. 记录偏差项（偏差 ≠ 错误，可能是合理的实现调整）

### 输出
review.json 已落盘（checklist=逐项核验表）+ checklist 摘要与偏差说明；无独立长文产物`,
    outputHint: '设计对照检查清单',
    optional: false
  },
  {
    name: '运行测试',
    mode: 'acceptance',
    prompt: `运行受本次改动影响的测试面，验证代码质量。

### 执行方式
本步骤由当前 agent 执行，不需要启动独立子代理。

### 操作
1. 构建命令（CLI 自 local.yaml 注入，勿再读文件；未配置时按注入说明跑 local detect）：
{LOCAL_COMMANDS}
2. 运行受本次改动影响的测试面（本变更测试文件 + 直接受影响既有面；全量归 CI 与门禁；验证手段按 requirements 验证方式——自动化测试 / 命令验证 / 行为实测 / 人工验收）
3. 运行 lint 检查 **+ 格式化**：凡变更涉及的源码，既跑 lint check 也跑 formatter（如 \`ruff format\` / \`prettier --write\` / \`black\`），不要只跑 check——只 check 不 format 会把格式问题留到 commit 时被 pre-commit hook 拦截
4. 如果有测试失败 → 分析原因，标注是代码问题还是测试本身的问题
5. 汇总测试结果

### 铁律
- **写完不回读**——写出的代码/文档落盘即可，收口门禁（archive 前置 / flow done）机械校验，回读是纯上下文税
{{include: foreground-sync}}
- **长输出跑批纪律（token 减负，R9 实证 verify 段 13.8M 输入中 4-6M 是裸输出摄取）**：全量/多文件测试与 lint 的输出重定向落文件（如 \`> .runtime/test-out.log 2>&1\`），上下文只回看尾部摘要与失败段（\`tail -50\` / \`grep -E "FAIL|✗|Error"\`）——长输出全文进上下文是单会话 token 累积大头；CLI 门禁自跑的测试已是摘要输出，不受本条约束
- **临时调试日志唯一前缀**：插桩排查的临调日志必须带 \`[DEBUG-<id>]\` 前缀（如 \`[DEBUG-a4f2]\`，一次排查一个 id）——收尾按前缀 grep 清零再交付；未带前缀的临调日志无人能系统性清除（带标的日志能死，无标的必残留）

### 输出
测试结果摘要：通过/失败/跳过数量 + 失败项分析`,
    outputHint: '测试结果摘要',
    optional: false
  },
  {
    name: '代码审查',
    mode: 'acceptance',
    prompt: `对本次变更进行代码审查。

### 执行方式
本步骤由当前 agent 或一个 QA agent 汇总执行，不需要为每个文件启动独立子代理。

### 操作
1. 检查 git diff 查看所有变更
2. 审查要点：
   - 是否有明显的 bug 或安全漏洞
   - 是否有未处理的 TODO/FIXME
   - 错误处理是否完善
   - 是否有冗余代码或可简化的逻辑
   风格/规范类发现按三层优先级定级：
   - **第一层：仓内文档化规范优先**（CONVENTIONS.md / ARCHITECTURE.md）——仓规背书的写法即使踩中通用 smell 也不报（仓规覆盖基线）
   - **第二层：通用 smell 基线**（仓规未覆盖处适用：重复代码/魔法值/死代码/过长函数等）——只作 judgement call 标注（「疑似 X」），不作硬违反
   - **第三层：工具已拦不人工报**——lint/formatter/pre-commit/CI 已机械拦截的项（格式、命名规范类）不再进人工报告
3. 对照 ARCHITECTURE.md 检查架构合规性

### 输出
审查结果：问题列表（严重程度 + 建议修复方式）+ 总体评价`,
    outputHint: '代码审查结果',
    optional: true
  }
]

// 固定后缀步骤定义
const fixedSuffix = [
  {
    name: '知识库审阅',
    prompt: `检查本轮执行产生的新知识。

### 操作
1. 检查 \`.sillyspec/knowledge/uncategorized.md\` 中待确认条目
2. 如有 → 提示用户审阅
3. 用户确认后改为 [已确认]，可归类到专题文件

### 输出
新知识条目数量 + 审阅提示（或"无新知识"）`,
    outputHint: '知识条目数量',
    optional: true
  },
  {
    name: '完成确认',
    prompt: `所有任务完成后的收尾。

先检查当前 worktree 的隔离模式：
\`\`\`bash
sillyspec worktree meta <change-name>
\`\`\`
（CLI 子命令，输出 meta.json 的 mode / worktreePath 字段；无 meta 输出 no meta）

### 操作（mode = worktree，SillySpec 创建的隔离 worktree）

**自动审计流程（不需要用户确认代码）：**

1. 运行 \`sillyspec worktree assess <change-name>\` 自动风险审计
2. 系统按**交付目标**自动分流（CLI 读 master-ownership.json / 父包账本判定，输出 \`Delivery:\` 行），再检查：
   - patch --check 是否通过
   - 变更是否在 allowed_paths 内
   - 主工作区是否有未提交 dirty（拦截；已提交推进交 --3way 自动三路合并）
   - 是否有高风险文件（lockfile/migration/配置/入口）
   - diff 规模是否异常（普通变更 >5000 行硬上限；MASTER 受管子包规模只作 WARNING 提示）
3. 输出 Apply Decision：

\`\`\`
Worktree Apply Decision
────────────────────────
Decision: SAFE | WARNING | BLOCKED
Delivery: ordinary | integration_branch (<childId> → <branch> [repo] round=<state>:<roundId>) | bootstrap_direct | defect
Changed files: N
Additions: +N  Deletions: -N
Scale:       N 文件 +N/-N｜测试 … ｜生成物 … ｜其他 … ｜未分类 …
Precheck:    ✅ 通过（只读，未写入） | 🚫 未通过        ← 仅 integration_branch 出现
Action: auto-applying | target-branch precheck（只读，不写入） | blocked
\`\`\`

4. **Delivery = ordinary**（普通变更）：**SAFE** → 自动 \`sillyspec worktree apply <change-name>\` + cleanup；**WARNING** → 自动 apply + cleanup；**BLOCKED** → 不 apply，输出原因，提示用户检查（\`sillyspec worktree diff\` / \`cleanup\` 丢弃 / \`--merge\` 降级）
5. **Delivery = integration_branch**（MASTER 受管子包，交付目标是集成分支）：assess **只做目标分支预检、不写入**——按 \`Action\` 行给出的命令执行，不要自行拼参数：
   - 预检命令（带 \`--check-only --json\`，只读）：\`sillyspec worktree apply <change-name> --target-branch <branch> --repo <repo> --expect-tip <tip> --expect-round <round> --check-only --json\`
   - 预检通过 → 正式交付（去掉 \`--check-only\`，写入集成分支与 integrated[]；需父包已签发 deliveryRoundId）
   - **不要运行普通 \`worktree apply\`，不要运行 \`cleanup\`**（未集成前禁止清理；CLI 会拒绝并指路）
   - 轮次未签发/已失效（roundState=pending/invalidated/cancelled）→ 不可 apply：先完成 \`sillyspec run execute --done\`，由父包签发轮次后再预检/交付
6. **Delivery = bootstrap_direct**（受管自举子包）：与普通变更同款（assess SAFE/WARNING 自动 apply + cleanup）
7. **Delivery = defect**（归属/目标账本异常）：禁止 apply 与 cleanup，人工核实 master-ownership.json 与父包 master.json / master-repos.json / master-branch.json
8. 建议下一步：\`sillyspec run archive\`

### 操作（mode = native-worktree，用户已有的 linked worktree）
1. 同上自动审计流程
2. SAFE/WARNING（且 Delivery = ordinary / bootstrap_direct）→ \`sillyspec worktree apply <change-name>\`
3. **不要运行 cleanup**
4. 输出 Worktree: kept
5. 建议下一步：\`sillyspec run archive\`

### 操作（mode = in-place-fallback，降级模式无隔离目录）
1. 展示本次执行摘要（\`git diff\` 查看变更）
2. 跳过 apply 和 cleanup
3. 输出 Worktree: none
4. 建议下一步：\`sillyspec run archive\`

### 输出
Apply Decision + 下一步建议

### 注意
- 完成后运行 \`sillyspec run execute --done\` 即可自动推进阶段`,
    outputHint: 'apply 结果',
    optional: false
  }
]

/**
 * 诊断任务注册表为空的根因（坑 plan-md-format-contract-hidden 延续：笼统报错逼 agent 试错）。
 * 三类根因：tasks.md 无 task-XX checkbox / plan.md Wave 段无 ID 引用 / 旧格式（任务 checkbox 还在 plan.md）。
 * @param {string} tasksContent
 * @param {string} planContent
 * @returns {string[]}
 */
function diagnoseNoTaskRegistry(tasksContent, planContent) {
  const diags = []
  const tc = String(tasksContent || '')
  const pc = String(planContent || '')
  const hasTaskCheckboxInTasks = /^[-*]\s*\[[ xX]\]\s*task-\d+/im.test(tc)
  const hasQlLines = /^[-*]\s*\[[ xX]\]\s*ql-/im.test(tc)
  const hasLegacyInPlan = /^[-*]\s*\[[ xX]\]\s*task-\d+\b[:：]/im.test(pc)
  const hasWaveHeading = /^#+\s*Wave\s+\d+/im.test(pc)
  const hasRefLine = /^[-*]\s+task-\d+\s*$/im.test(pc)

  if (hasLegacyInPlan) {
    diags.push('任务 checkbox 还在 plan.md（旧格式）：请移入 tasks.md（行格式 "- [ ] task-XX: 一句话任务名"，[model:xxx]/(depends_on: …) 标注随行），plan.md Wave 段改为 "- task-XX" 纯 ID 引用行')
  } else if (!tc.trim()) {
    diags.push('tasks.md 内容为空或缺失：plan 阶段应把展开后的任务清单写回 tasks.md（brainstorm 骨架只是名字级占位）')
  } else if (!hasTaskCheckboxInTasks && hasQlLines) {
    diags.push('tasks.md 只有 ql-xxx 行（quick 挂载条目），没有 task-XX 任务行——完整流程变更的任务清单尚未写入')
  } else if (!hasTaskCheckboxInTasks) {
    diags.push('tasks.md 无 "- [ ] task-XX:" 格式的任务行：检查行首格式（- 空格 [ ] 空格 task-XX: 英文冒号）')
  }
  if (hasTaskCheckboxInTasks && hasWaveHeading && !hasRefLine) {
    diags.push('plan.md 有 Wave 段但没有 "- task-XX" 引用行：新契约 Wave 段只收纯 ID 引用行（如 "- task-01"），未引用的任务不进 execute')
  }
  return diags
}

/**
 * 从 plan 解析 Wave 分组（新契约：Wave 段下纯 ID 引用行 `- task-XX`，任务详情在 tasks.md 注册表）。
 * @param {string} planContent
 * @param {Array<object>} registry - parseTaskRegistry 产物（id → 任务详情富化源）
 */
function parseWavesFromPlan(planContent, registry = []) {
  const waves = []
  const regById = new Map(registry.map(t => [t.id, t]))
  let currentWave = null
  // Wave 标题正则（坑 wave-heading-undercount，2026-08-21 实证：plan 6 个 Wave 只解析出 5 个，
  // 末 Wave 任务静默落入「运行测试」验收步靠批量完成兜住）。空格可选（"Wave6"/"Wave 6"）、
  // 编号后缀任意（"## Wave 6（测试）"）——解析侧宁可多收（字母后缀重复编号的硬拦仍在
  // validatePlanForExecute），不可静默丢。
  const WAVE_HEADING_RE = /^#+\s*Wave\s*(\d+)/i

  for (const line of String(planContent || '').split('\n')) {
    const waveMatch = line.match(WAVE_HEADING_RE)
    if (waveMatch) {
      currentWave = { index: parseInt(waveMatch[1]), tasks: [] }
      waves.push(currentWave)
      continue
    }
    // 任何非 Wave 的标题行退出当前 Wave 段（「## 自检」段的行不收，与旧解析同守卫）
    if (/^#{1,6}\s+/.test(line)) { currentWave = null; continue }
    const refMatch = line.match(/^[-*]\s+task-(\d+)\s*$/i)
    if (refMatch && currentWave) {
      const id = `task-${refMatch[1].padStart(2, '0')}`
      const reg = regById.get(id)
      currentWave.tasks.push(reg
        ? { ...reg }
        : { index: parseInt(refMatch[1], 10), id, name: '', done: false, model: null, dependsOn: [], file: '', steps: '', reference: '', dangling: true })
    }
  }

  // wave-like 漂移告警（坑 wave-heading-undercount 运行时防线）：比解析正则更宽的「像 Wave
  // 标题」形态（波次/W+数字等）若未被收容，说明该 Wave 段的任务会被静默漏进后续步骤——
  // execute 启动即 warn（agent 当场修 plan），而非收尾才发现步骤表缺 Wave。
  try {
    const likeRe = /^#{1,6}\s*(?:wave|w|波次)\s*\d+/i
    const likeHeadings = String(planContent || '').split('\n')
      .map(l => l.replace(/\r$/, ''))
      .filter(l => likeRe.test(l) && !WAVE_HEADING_RE.test(l))
    if (likeHeadings.length > 0) {
      console.warn(`⚠️ plan 存在 ${likeHeadings.length} 个「疑似 Wave 标题但未被识别」的行（其任务会漏进后续步骤）：`)
      for (const h of likeHeadings.slice(0, 5)) console.warn(`   ${h.trim().slice(0, 60)}（须字面 "## Wave N" 格式）`)
    }
  } catch { /* 告警失败不阻断解析 */ }

  // 无显式 Wave 结构但注册表非空（light 级：任务全在 tasks.md、plan.md 只留策略）→
  // 合成单隐式 Wave 收容全部任务（与旧 light `## Tasks` 隐式收容语义对齐，单 Wave 串行
  // 执行——现为真实行为：buildWavePrompt 对 implicit Wave 下发串行调度指令，2026-09-17-feedback-hardening D-003@v1）
  if (waves.length === 0 && registry.length > 0) {
    waves.push({ index: 1, implicit: true, tasks: registry.map(t => ({ ...t })) })
  }
  return waves
}

/**
 * 同步判定派发后端模式（不发网络，零回归关键）— task-07
 *
 * stub 下 isPathASupported()=false → 有配置也只 local-fallback（加提示），不注入完整 SillyHub 指令。
 * 现有测试套件不设 SILLYHUB_MCP_URL/TOKEN 且无 local.yaml mcp 段 → readMcpConfig 返回 null → 默认 'local' → buildWavePrompt 不注入派发段，
 * 输出与改前字节一致（零回归，D-005）。
 *
 * @returns {'local' | 'local-fallback' | 'sillyhub'}
 *   - local：无 MCP 配置（零回归，与现状一致）
 *   - local-fallback：有配置但路径A 未落地（isPathASupported()=false），派发仍走 Local + 短提示
 *   - sillyhub：有配置且路径A 落地（isPathASupported()=true），注入完整 SillyHub 派发指令
 */
export function getDispatchMode() {
  const hasConfig = !!readMcpConfig(process.cwd())
  if (!hasConfig) return 'local'
  return isPathASupported() ? 'sillyhub' : 'local-fallback'
}

/**
 * 解析 task 卡的 repo 归属（W3 task-08，D-012）。
 * 读 changeDir/tasks/task-<num>.md 的 frontmatter `repo:` 字段；缺省/无卡/'main' → 'main'。
 * 单仓 change（无 repo: 字段）恒返 'main'，零回归。
 *
 * @param {{ index?: number, name?: string }} task - wave.tasks 元素
 * @param {string|null} changeDir - change 目录绝对路径
 * @returns {string} repoKey，'main' 或 parseRepo 返回值
 */
function resolveTaskRepo(task, changeDir) {
  if (!changeDir || !task || task.index == null) return 'main'
  const num = String(task.index).padStart(2, '0')
  const taskFile = path.join(changeDir, 'tasks', `task-${num}.md`)
  if (!existsSync(taskFile)) return 'main'
  try {
    const content = readFileSync(taskFile, 'utf8')
    const repo = parseRepo(content)
    return repo || 'main'
  } catch {
    return 'main'
  }
}

/**
 * 把 commit 锡点（base_commit/head_commit）写入 task 卡 frontmatter（W3 task-08，D-010；
 * head 侧 2026-08-21 审计项③ 补对称）。
 *
 * 策略：幂等写——frontmatter 有该字段行则就地替换，无则按 D-010 协议顺序插入：
 * head_commit 跟在 base_commit 行后；base_commit 跟在 repo 行后；均无则插 frontmatter
 * 首部。仅改 frontmatter 不动正文。已存在相同值不重复写。
 *
 * @param {string} taskFilePath - task-NN.md 绝对路径
 * @param {'base_commit'|'head_commit'} field - 锚点字段名
 * @param {string} commit - commit sha
 * @param {{keepExisting?: boolean}} [opts] - keepExisting=true 时已有非空锚点不覆写（先写先得，
 *   R5 对撞实证 F1：Wave 派发循环重入防 base 锚点漂移，见 round5/r5-collision-ehs-attribution.md P4/N5）
 * @returns {boolean} 是否实际写入（false = 文件不存在 / 写失败 / 值未变 / keepExisting 跳过）
 */
export function writeCommitAnchorToTaskCard(taskFilePath, field, commit, opts = {}) {
  if (!taskFilePath || !commit || (field !== 'base_commit' && field !== 'head_commit')) return false
  if (!existsSync(taskFilePath)) return false
  let content
  try {
    content = readFileSync(taskFilePath, 'utf8')
  } catch {
    return false
  }
  // CRLF 归一（坑 base-commit-crlf-frontmatter，plan-postcheck.js 同款）：跨仓 task 卡被
  // 编辑器/子代理写成 CRLF 后 `^---\n` 匹配失败 → 锚点静默不落盘，而 Wave
  // prompt 仍声称「CLI 已落盘」。归一后按 LF 写回（taskcard 生成侧本就强制 LF）。
  content = content.replace(/\r\n?/g, '\n')
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (!fmMatch) return false
  const fm = fmMatch[1]
  const lineRe = new RegExp(`^${field}:\\s.*$`, 'm')
  let newFm
  if (lineRe.test(fm)) {
    const existing = (fm.match(lineRe) || [''])[0]
    if (existing === `${field}: ${commit}`) return false // 值未变，幂等跳过
    // 先写先得（F1）：keepExisting 下已有非空锚点不覆写；空值锚点（占位残留）仍允许补值
    if (opts.keepExisting) {
      const existingVal = existing.replace(new RegExp(`^${field}:\\s*`), '').trim()
      if (existingVal !== '') return false
    }
    newFm = fm.replace(lineRe, `${field}: ${commit}`)
  } else {
    // 插入锚点（D-010 协议顺序 repo→base_commit→head_commit）：head 跟 base 后，
    // base 跟 repo 后，都无则 frontmatter 首字段
    const anchor = `${field}: ${commit}`
    const prevField = field === 'head_commit' ? 'base_commit' : 'repo'
    const prevRe = new RegExp(`^${prevField}:\\s.*$`, 'm')
    if (prevRe.test(fm)) {
      newFm = fm.replace(prevRe, m => m + '\n' + anchor)
    } else {
      newFm = anchor + '\n' + fm
    }
  }
  const newContent = content.replace(/^---\n[\s\S]*?\n---/, `---\n${newFm}\n---`)
  if (newContent === content) return false
  try {
    writeFileSync(taskFilePath, newContent)
    return true
  } catch {
    return false
  }
}

export function writeBaseCommitToTaskCard(taskFilePath, baseCommit) {
  // keepExisting：base 锚点先写先得——Wave 派发循环重入（--done 后重渲染）时不再用实时
  // HEAD 覆写既有锚点（F1）；显式刷新走 writeCommitAnchorToTaskCard 不带 opt 的旧通道。
  return writeCommitAnchorToTaskCard(taskFilePath, 'base_commit', baseCommit, { keepExisting: true })
}

/**
 * 跨仓 task head_commit 锡点自动落盘（2026-08-21 agent-手工产出审计项③，D-010 补对称）。
 *
 * base_commit 已在派发时 CLI 落盘，head_commit 此前靠主 agent 按 Wave prompt 指引手跑
 * `rev-parse` 手写（漏抄/抄错直接炸原 Task Review Gate 真实性校验——该门已随
 * 2026-09-26-task-review-retire 退役，本函数随之无活路径调用方，保留导出作历史回放兼容）。本函数在 execute
 * --done 时机补齐另一半：扫描 task 卡，跨仓 task（repo≠main）缺 head_commit 的，实时
 * `git -C <跨仓仓根> rev-parse HEAD` 幂等写入（**已存在不覆盖**——agent 手写的精确锚点优先）。
 *
 * best-effort：MultiRepoContext 构造失败 / git 不可达 → 跳过该 task 记 reason，绝不抛。
 *
 * @param {{ changeName: string, cwd: string, specBase?: string, platformOpts?: object }} opts
 * @returns {Promise<{ stamped: number, stampedTasks: string[], skipped: number, reasons: string[] }>}
 */
export async function stampCrossRepoHeadCommits({ changeName, cwd, specBase, platformOpts = {} }) {
  const base = specBase || platformOpts.specRoot || path.join(cwd, '.sillyspec')
  const reasons = []
  const stampedTasks = []
  if (!changeName) {
    return { stamped: 0, stampedTasks, skipped: 0, reasons: ['无 changeName'] }
  }
  const tasksDir = path.join(base, 'changes', changeName, 'tasks')
  if (!existsSync(tasksDir)) {
    return { stamped: 0, stampedTasks, skipped: 0, reasons: ['无 tasks/ 目录（单 task 变更，无跨仓锡点）'] }
  }
  let ctx = null
  try {
    const { getOrCreateMultiRepoContext } = await import('../run/shared.js')
    ctx = await getOrCreateMultiRepoContext({ cwd, changeName, platformOpts })
  } catch (e) {
    return { stamped: 0, stampedTasks, skipped: 0, reasons: [`MultiRepoContext 构造失败: ${e.message}`] }
  }
  let stamped = 0
  let skipped = 0
  // 同仓多 task 只 spawn 一次 rev-parse（Windows 单次 spawn 30-100ms，N task × 同仓纯浪费）
  const headCache = new Map()
  for (const f of readdirSync(tasksDir).filter(n => /^task-\d+\.md$/.test(n)).sort()) {
    const taskFile = path.join(tasksDir, f)
    let content
    try {
      content = readFileSync(taskFile, 'utf8')
    } catch {
      skipped++
      continue
    }
    if (/^head_commit:/m.test(content)) continue // 已有（手写或前次落盘）不覆盖
    const repoKey = parseRepo(content)
    if (!repoKey || repoKey === 'main') continue // 主仓 task 锚 meta，无 head_commit 字段
    const entry = ctx && ctx.resolve ? ctx.resolve(repoKey) : null
    if (!entry || !entry.gitDir) {
      skipped++
      reasons.push(`${f}: repo "${repoKey}" 无法解析 gitDir（local.yaml repos 未注册？）`)
      continue
    }
    if (!headCache.has(entry.gitDir)) headCache.set(entry.gitDir, gitQuiet(entry.gitDir, ['rev-parse', 'HEAD']))
    const head = headCache.get(entry.gitDir)
    if (!head) {
      skipped++
      reasons.push(`${f}: git rev-parse HEAD 失败（${entry.gitDir}）`)
      continue
    }
    if (writeCommitAnchorToTaskCard(taskFile, 'head_commit', head)) {
      stamped++
      stampedTasks.push(f.replace(/\.md$/, ''))
    }
  }
  return { stamped, stampedTasks, skipped, reasons }
}

/**
 * 为 Wave 生成 prompt（强制子代理执行）
 *
 * W3 task-08（D-012 per-task workdir）：签名加可选 `ctx`（MultiRepoContext）参数。
 * - 无 ctx（单仓 change / 旧调用方）→ 退化为单 worktreePath 单值 worktreeSection（零回归）
 * - 有 ctx → 按 task 逐个解析 repo 归属，构造 per-task workdir 多值表，跨仓 task 派发前
 *   落 base_commit 锡点（D-010），注入跨仓 task commit 指引 + head_commit 落盘指引。
 * 同 Wave 允许主仓+跨仓 task 混合（各独立 Task 调用各传 workdir，不强制同 Wave 同 repo）。
 */
export function buildWavePrompt(wave, waveIndex, changeDir, worktreePath, options = {}) {
  const ctx = options.ctx || null
  // 跨 Wave 共享缓存（性能收敛 O(W×T) → O(T)）：一次 buildExecuteSteps 期间 plan/契约矩阵/
  // task 卡/模块卡表/design 行集不变，每 Wave 重读重解析是纯浪费（6-8 Wave × 15 task 的
  // full 级变更 = 数百次冗余 fs + 契约矩阵全卡重扫）。缓存对象由 buildExecuteSteps 创建传入；
  // 直接调用（tests / 单 Wave）不传 _execCache 时全部退化为即时计算，行为不变
  const cache = options._execCache || null
  const memo = (slot, compute) => {
    if (!cache) return compute()
    if (!(slot in cache)) cache[slot] = compute()
    return cache[slot]
  }
  const memoMap = (slot, key, compute) => {
    if (!cache) return compute()
    if (!cache[slot]) cache[slot] = new Map()
    if (!cache[slot].has(key)) cache[slot].set(key, compute())
    return cache[slot].get(key)
  }
  // ── Contract Matrix：检查是否有 provider/consumer 契约需要注入 ──
  let contractInjection = ''
  let prototypeInjection = ''
  if (changeDir) {
    try {
      const planFile = path.join(changeDir, 'plan.md')
      if (existsSync(planFile)) {
        const planContent = memo('plan', () => readFileSync(planFile, 'utf8'))
        // 收集本 wave 所有 task（端点注入与字段注入共用）
        const waveTasks = wave.tasks.map((t, ti) => {
          const num = String(t.index || (ti + 1)).padStart(2, '0')
          return `task-${num}`
        })

        // 1) 端点级契约（provider/consumer via buildContractMatrix）
        const contracts = memo('contracts', () => buildContractMatrix(planContent, changeDir))
        const relevantContracts = contracts.filter(c => waveTasks.includes(c.consumer))
        if (relevantContracts.length > 0) {
          contractInjection = `
### API Contract Matrix
本 Wave 存在跨 task 契约（provider → consumer）：
${relevantContracts.map(c => `- **${c.consumer}** 消费 **${c.provider}** 产出的 API`).join('\n')}
`
          for (const taskName of waveTasks) {
            const injection = buildConsumerInjection(changeDir, path.join(changeDir, '..', '..'), taskName, contracts)
            if (injection) {
              contractInjection += `
### 子代理 ${taskName} 的端点契约注入
为 ${taskName} 启动子代理时，在子代理 prompt 末尾追加以下内容：

<contract-injection>
${injection}
</contract-injection>
`
            }
          }
        }

        // 2) 字段级契约（expects_from ↔ provides）
        // 命中「provider 漏字段、consumer fallback 编造 → 运行时 403/500」这类 bug：
        // 把 consumer 期望字段 vs provider 承诺字段显式注入子代理 prompt
        for (const taskName of waveTasks) {
          const fi = memoMap('fieldInjections', taskName, () => buildContractFieldInjection(changeDir, taskName))
          if (fi) {
            contractInjection += `
### 子代理 ${taskName} 的字段契约注入
为 ${taskName} 启动子代理时，在子代理 prompt 末尾追加以下内容：

<contract-field-injection>
${fi}
</contract-field-injection>
`
          }
        }
      }
    } catch (e) {
      // 契约注入是 best-effort：失败不阻断 execute，只记录
      console.warn(`  ⚠️ 契约注入跳过: ${e?.message || e}`)
    }

    // 原型引用注入：brainstorm 阶段的 HTML 原型（确认过的布局/组件/交互），
    // 让 execute 实现前端/UI task 时参考原型，而非凭 design 文字重新发明（避免原型浪费）。
    try {
      const prototypes = readdirSync(changeDir).filter(f => /^prototype-.*\.html$/i.test(f))
      if (prototypes.length > 0) {
        const protoRelDir = `.sillyspec/changes/${path.basename(changeDir)}`
        prototypeInjection = `
### 📐 原型参考（brainstorm 可视化确认）
本次变更有 HTML 原型（brainstorm 阶段确认过的视觉/交互），实现前端/UI 相关 task 时参考：
${prototypes.map(p => `- \`${path.join(protoRelDir, p)}\``).join('\n')}

照原型的布局/组件/交互实现，不要凭 design.md 文字重新发明。纯后端/无 UI 的 task 忽略本节。
`
      }
    } catch {}
  }

  // ── execution_mode 通道（M4 / FR-04，2026-09-21-r5-efficiency-batch2 task-04，D-004@v1；
  // 2026-09-23 R8 对撞后缺省翻转）：plan.md frontmatter `execution_mode: main | dispatch`，
  // **缺省不写/非法值一律 main**（主代理直写）。翻转依据：对撞双实证派发对清晰输入任务是
  // 纯税（R7：A 组直写进码 7′ vs B 组派发 70′；R8：execute 80′（6 子代理+编排）vs 单上下文
  // 同规模任务进码 14′——派发税 3.6×，来源=子代理冷启动上下文重建 887 万 token + 伪并行 +
  // 小任务全额派发开销）。**显式 `execution_mode: dispatch` 才走子代理派发**（判据：任务真可
  // 并行 × 单任务规模大 × 上下文需分片，三者齐备才值得付派发税）。main 时：执行方式段换直写
  // 指引、派发段/子代理工作目录强制段/并发帽段/M3 推荐分组段全抑制；worktree 隔离/写入守卫/
  // 收口门禁（archive 前置 / flow done）与勾选指引全保留（只换执行宿主，不换防线）。
  // best-effort：plan 缺失/读取失败 = 缺省 main。严格小写（大小写漂移视为非法回退缺省）。
  let executionMode = 'main'
  try {
    if (changeDir) {
      const emPlanPath = path.join(changeDir, 'plan.md')
      if (existsSync(emPlanPath)) {
        const emPlanText = memo('plan', () => readFileSync(emPlanPath, 'utf8'))
        const emFm = emPlanText.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/)
        if (emFm) {
          const emVal = emFm[1].match(/^execution_mode:[ \t]*(\S+)[ \t]*(?:#.*)?$/m)
          if (emVal && emVal[1] === 'dispatch') executionMode = 'dispatch'
        }
      }
    }
  } catch { /* execution_mode 解析 best-effort：失败保持缺省 main */ }
  const mainMode = executionMode === 'main'

  // ── 模块卡分级（P0a）：本 Wave per-task 最优卡表，细卡优先——治「根层大卡被每个子代理
  // 整读」（multi-agent-platform backend.md 58KB 实测单卡一项 20 万+ tokens/全流程）。
  // best-effort：解析失败/无 map 不注入（零回归），可经 `sillyspec modules resolve` 手查。
  let moduleSection = ''
  try {
    if (changeDir) {
      const specBase = path.dirname(path.dirname(changeDir))
      // repo root 推导：默认 spec 布局（<repo>/.sillyspec/changes/<change>）从 specBase 反推，
      // 平台模式（specRoot 异位）回退 process.cwd()——子项目目录前缀判定用，误差只降级匹配粒度
      const repoRoot = path.basename(specBase) === '.sillyspec' ? path.dirname(specBase) : process.cwd()
      const waveTaskIds = new Set(wave.tasks.map((t, ti) => `task-${String(t.index || (ti + 1)).padStart(2, '0')}`))
      // 模块卡表与 Wave 无关（按 change 全量解析后本 Wave 过滤）：memo 跨 Wave 共享
      const { hasMaps, rows } = memo('moduleCards', () => resolveChangeModuleCards({
        cwd: repoRoot,
        specBase,
        changeName: path.basename(changeDir),
      }))
      const hits = rows.filter(r => waveTaskIds.has(r.taskId) && r.moduleId)
      if (hasMaps && hits.length > 0) {
        const kb = n => (n > 0 ? `${(n / 1024).toFixed(1)}KB` : '?')
        const cardLines = hits.map(r =>
          `- ${r.taskId} → \`${r.cardPath}\`（${r.moduleId}，${r.granularity === 'fine' ? '细卡' : '粗卡'} ${kb(r.cardBytes)}：${r.advice}）`
        ).join('\n')
        moduleSection = `
### 模块卡分级（本 Wave 子代理按表引用，勿按目录漫游 / 整读根层大卡）

${cardLines}

细粒度卡整卡读；粗粒度大卡只读「契约摘要/注意事项/定位」节（跳过变更索引/人工备注历史段）。为子代理写 prompt 时把对应卡路径直接写入。
`
      }
    }
  } catch { /* 模块卡分级是 best-effort：失败不注入不阻断 */ }

  // ── design.md 热区（P1a）：Wave 前置只需「非目标/兼容策略」两节，CLI 提取直供——免每
  // Wave 整读全文（28KB 级 design × 8 Wave 重复读）。无 design.md / 无对应节 → 不注入零回归。
  let designHotzone = ''
  let hasDesignHotzone = false
  try {
    if (changeDir) {
      const designPath = path.join(changeDir, 'design.md')
      if (existsSync(designPath)) {
        const SECTION_CHAR_LIMIT = 2400
        const dLines = memo('designLines', () => readFileSync(designPath, 'utf8').replace(/\r\n/g, '\n').split('\n'))
        const sections = []
        let cur = null
        dLines.forEach((l, i) => {
          const m = l.match(/^##\s+(.+)$/)
          if (m) {
            if (cur) cur.end = i
            cur = { title: m[1].trim(), start: i, end: dLines.length }
            sections.push(cur)
          }
        })
        const grab = kwRe => {
          const s = sections.find(s => kwRe.test(s.title))
          if (!s) return null
          const body = dLines.slice(s.start + 1, s.end).join('\n').trim()
          if (!body) return null
          return { title: s.title, body: body.length > SECTION_CHAR_LIMIT ? body.slice(0, SECTION_CHAR_LIMIT) + '\n…（超长截断，原文见 design.md）' : body }
        }
        const nonGoals = grab(/非目标/)
        const compat = grab(/兼容/)
        if (nonGoals || compat) {
          hasDesignHotzone = true
          const fmt = s => (s ? `#### ${s.title}\n${s.body}\n` : '')
          const indexLines = sections.map(s => `- L${s.start + 1} ## ${s.title}`).join('\n')
          designHotzone = `
### design.md 热区（CLI 提取——Wave 前置只读这两节，勿整读全文）

${fmt(nonGoals)}${fmt(compat)}
### design.md 章节行号索引（需要其余章节时按行号精准读，Read offset/limit）

${indexLines}
`
        }
      }
    }
  } catch { /* 热区提取 best-effort：失败不注入 */ }

  // ── 全局硬约束段（ql-20260917-002，Superpowers v6.0 writing-plans 采纳④）：plan.md
  // 「## 全局硬约束」段机械提取，作为子代理 prompt 要点第 9 条逐字下发——实现者子代理
  // 只读自己的任务卡 + 本段，不重读 design 全文；designHotzone 只达 Wave 协调者层，本段
  // 补齐子代理触达。advisory：段缺省/空体/提取失败零注入零阻断（对齐 hotzone 模式）；
  // 超 2400 字截断（全文让子代理读 plan.md 该段）。
  let globalConstraintsBlock = ''
  try {
    if (changeDir) {
      const planLines = memo('planLines', () => {
        const pp = path.join(changeDir, 'plan.md')
        return existsSync(pp) ? readFileSync(pp, 'utf8').replace(/\r\n/g, '\n').split('\n') : []
      })
      const gcStart = planLines.findIndex(l => /^##\s*全局硬约束/.test(l))
      if (gcStart >= 0) {
        const gcEnd = planLines.findIndex((l, i) => i > gcStart && /^##\s+/.test(l))
        const gcBody = planLines.slice(gcStart + 1, gcEnd < 0 ? planLines.length : gcEnd).join('\n').trim()
        if (gcBody) {
          const capped = gcBody.length > 2400 ? gcBody.slice(0, 2400) + '\n…（超 2400 字截断，全文读 plan.md 该段）' : gcBody
          globalConstraintsBlock = `\n9. **全局硬约束（plan.md 逐字下发，每个子代理必须遵守——与本 task 蓝图冲突时以本段为准并上报主代理）**：\n\n${capped}\n`
        }
      }
    }
  } catch { /* 全局硬约束提取 best-effort：失败不注入 */ }

  // ── 决策锚点触碰事实（W-A 主渲染点，D-003）：changedFiles 口径与 run/prompt.js {DOCS_DEBT}
  // 现算同源——collectExecuteChangedFiles（porcelain 未提交 ∪ baseline..HEAD）唯一实现，勿双写。
  // 单过流程前缀第 4 步渲染 {DOCS_DEBT} 时 changedFiles 恒空，Wave 步（重入/续跑时已含前置
  // Wave 已提交变更）才是触碰事实的主呈现时机。advisory：无触碰 section=''（模板字节不变，
  // 零输出零阻断）；≤5 条截断（R-05）。best-effort：失败不注入不阻断。
  let decisionTouchSection = ''
  try {
    if (changeDir) {
      const dtSpecBase = path.dirname(path.dirname(changeDir))
      const { changedFiles } = collectExecuteChangedFiles({
        specBase: dtSpecBase,
        changeName: path.basename(changeDir),
        cwd: options.cwd || process.cwd(),
      })
      const dtFacts = renderDecisionTouchFacts(computeDecisionTouches(changedFiles, path.join(dtSpecBase, 'knowledge')).touches)
      if (dtFacts) {
        decisionTouchSection = `\n### 决策锚点触碰（CLI 算，advisory——改到锚定文件时复核对应决策）\n\n${dtFacts}\n`
      }
    }
  } catch { /* 触碰事实 best-effort：失败不注入不阻断 */ }

  // ── Wave 粒度机械知识注入（task-04，FR-04）：Wave 任务名串匹配 → 命中正文纯文本段（未命中 ''，
  // Wave prompt 与无知识库时字节一致）。pure text 注入，禁 {{include:}}（include 计数测试约束）。──
  const waveKnowledgeSection = buildWaveKnowledgeSection(changeDir, wave)

  // 子代理要点 4 / Wave 开始前第 1 条：模块表 / 热区存在时换成「按注入内容执行」版文案，
  // 否则保留原文（零回归——无 map / 无 design 的项目 prompt 不变）
  const moduleDocPoint = moduleSection
    ? '4. **模块卡分级**：把上方「模块卡分级」表中该 task 命中的卡路径写进子代理 prompt（细卡整读；粗大卡只读「契约摘要/注意事项/定位」节）——勿让子代理按目录漫游或整读根层大卡'
    : '4. 如存在模块文档（{SPEC_ROOT}/docs/*/modules/），按需读取涉及模块的 <module>.md 参考接口约定和数据流——读主仓路径（CLI 已替换为绝对路径），不要读 worktree 副本'
  const waveStartItem1 = hasDesignHotzone
    ? '1. 「非目标」「兼容策略」两节已由 CLI 提取附在上方「design.md 热区」——**不要再整读 design.md**；需要其余章节时按热区下方行号索引精准读取（Read offset/limit）。确保子代理不超范围、不破坏旧逻辑'
    : '1. 读取 design.md 的「非目标」与「兼容策略」章节（如存在），确保子代理不超范围、不破坏旧逻辑'

  // 构建任务摘要（不再内联完整蓝图，减少上下文污染）。
  // 任务卡路径用 {SPEC_ROOT} 占位符（坑 worktree-spec-artifact-misplace）：子代理 cwd=worktree 时
  // 相对路径会解析到 worktree 的 .sillyspec 副本；占位符经 CLI 替换为主仓绝对路径。
  const taskSummary = wave.tasks.map((t, ti) => {
    const taskNum = String(t.index || (ti + 1)).padStart(2, '0')
    const taskRelPath = changeDir
      ? `{SPEC_ROOT}/changes/${path.basename(changeDir)}/tasks/task-${taskNum}.md`
      : `task-${taskNum}.md`
    const fileInfo = t.file ? ` (${t.file})` : ''
    return `task-${taskNum}: ${t.name}${fileInfo} → ${taskRelPath}`
  }).join('\n')

  const taskList = wave.tasks.map((t, ti) => {
    const taskNum = String(t.index || (ti + 1)).padStart(2, '0')
    let s = `- [ ] ${t.name}`
    if (t.file) s += ` (${t.file})`
    return s
  }).join('\n')

  // ── per-task workdir 解析（W3 task-08，D-012）──
  // 无 ctx（单仓 change）→ 全 task workdir=主仓 worktreePath，沿用旧单值逻辑（零回归）。
  // 有 ctx → 按 task 卡 repo: 字段逐个解析：主仓 task workdir=主仓 worktreePath，跨仓 task
  // workdir=ctx.resolve(repo).worktreePath（跨仓仓根）。同 Wave 允许主仓+跨仓混合。
  const taskRepos = wave.tasks.map(t => ctx ? resolveTaskRepo(t, changeDir) : 'main')
  const hasCrossRepoWave = ctx ? taskRepos.some(r => r !== 'main') : false

  // per-task workdir 映射（用于多值 worktreeSection + 跨仓 commit 指引）
  // 无 ctx 或无跨仓 task → 不构造（沿用旧单值 worktreePath 注入）
  let perTaskWorkdirs = null
  let crossRepoCommitSection = ''
  let baseCommitWrites = [] // [{ taskNum, repo, taskFile, written }] 跨仓 task base 锡点落盘记录
  if (ctx && hasCrossRepoWave) {
    perTaskWorkdirs = wave.tasks.map((t, ti) => {
      const taskNum = String(t.index || (ti + 1)).padStart(2, '0')
      const repo = taskRepos[ti]
      const entry = ctx.resolve(repo)
      const workdir = entry ? entry.worktreePath : (worktreePath || '')
      return { taskNum, repo, workdir }
    })

    // D-010 跨仓 task base 锡点：派发前落 task 卡 base_commit
    // 仅对跨仓 task（repo≠'main'）落盘，主仓 task 锚 meta.baseHash（MultiRepoContext 已处理）。
    // worktree 模式（跨仓 worktree 隔离，坑 cross-repo-no-worktree-isolation）优先 entry.baseCommitHint
    //（= meta.baseHash 创建时快照）——worktree HEAD 会随子代理 commit 推进，rev-parse HEAD 当 base
    // 会把 Wave 内前序 task 的交付错算进后续 task 的 base；legacy 直写模式沿用跨仓根实时 HEAD。
    const baseCommitCache = new Map() // 同仓多 task 只 spawn 一次
    for (const item of perTaskWorkdirs) {
      if (item.repo === 'main') continue
      const entry = ctx.resolve(item.repo)
      if (!entry) continue
      if (!baseCommitCache.has(entry.gitDir)) {
        baseCommitCache.set(entry.gitDir, entry.baseCommitHint || gitQuiet(entry.gitDir, ['rev-parse', 'HEAD']))
      }
      const baseCommit = baseCommitCache.get(entry.gitDir)
      if (!baseCommit) continue // git 不可达已由 MultiRepoContext 构造时 fail-closed 拦截，此处置防御
      const taskFile = changeDir
        ? path.join(changeDir, 'tasks', `task-${item.taskNum}.md`)
        : null
      const written = taskFile ? writeBaseCommitToTaskCard(taskFile, baseCommit) : false
      baseCommitWrites.push({ taskNum: item.taskNum, repo: item.repo, taskFile, written, baseCommit })
    }

    // 跨仓 task commit 指引 + head_commit 落盘指引（D-010 回收时机）。
    // worktree 模式（跨仓 worktree 隔离）：子代理在跨仓 worktree 分支改+commit，apply 阶段 CLI
    // 统一 patch 回跨仓主工作区（与主仓同构）；legacy 直写模式保留原文案（commit 直落跨仓主干）。
    const crossWorktreeItems = perTaskWorkdirs.filter(i => {
      const e = i.repo !== 'main' ? ctx.resolve(i.repo) : null
      return e && e.isWorktree
    })
    const crossLegacyItems = perTaskWorkdirs.filter(i => i.repo !== 'main' && !crossWorktreeItems.some(w => w.taskNum === i.taskNum))
    const crossLines = perTaskWorkdirs
      .filter(i => i.repo !== 'main')
      .map(i => {
        const e = ctx.resolve(i.repo)
        return `- task-${i.taskNum} → repo \`${i.repo}\`，workdir=\`${i.workdir}\`${e && e.isWorktree ? '（worktree 隔离）' : ''}`
      })
      .join('\n')
    const crossWorktreeSection = crossWorktreeItems.length > 0 ? `

**跨仓 worktree task（repo 已建 worktree 隔离）——像主仓 task 一样工作：**
- 子代理在 workdir（跨仓 worktree）内改+commit（git add + git commit 到 worktree 当前分支），**不要碰跨仓主工作副本**。
- apply 阶段 CLI 统一把各跨仓 worktree 的交付 patch 回对应跨仓主工作区（勿手工 apply）。
- base 已锚 worktree meta.baseHash（创建时快照）；task 卡锡点供归档回放/对账解析。` : ''
    const crossLegacySection = crossLegacyItems.length > 0 ? `

**派发跨仓 task 前（base 锡点，CLI 已在 prompt 构造时落盘）：**
- 跨仓 task 卡 frontmatter 的 \`base_commit\` 已由 CLI 实时 \`git -C <跨仓仓根> rev-parse HEAD\` 锁定（base 锡点，约束①）。子代理在此 HEAD 上改+commit，不受同 Wave 其他 task 推进 HEAD 影响。

**跨仓 task 子代理 prompt 必须注入（legacy 直写模式）：**
> 该 task 改的是 \`<repo>\` 仓，workdir=\`<跨仓仓根>\`。**直接在该仓主干工作区改+commit（git add + git commit 到该仓主干），不经主仓 worktree、不建分支。** commit 到该仓主干即落盘，apply 阶段对跨仓 task 为 no-op（design §5.4 G1）。
> task 卡 allowed_paths 是相对**该仓根**的路径（如 \`src/routes/x.js\`）——不带仓库名前缀（\`<repo>/src/...\` ❌）、不是绝对路径；在 workdir 下直接按相对路径定位文件。` : ''
    crossRepoCommitSection = `
### 跨仓 task 派发与双锡点

${crossLines}${crossWorktreeSection}${crossLegacySection}

**回收跨仓 task（Task Review 层已退役，2026-09-26）：**
- 子代理完成 commit 后，手动勾选 tasks.md 对应 checkbox（完成=实现+测试绿+wt-commit 即勾，同 thin 工作单元语义）。
- head 锡点自动落盘已随 enforceReviewJsonGate 退役移除；跨仓 task 卡如需 \`head_commit:\` 锚点（归档回放/对账用）可手写 \`git -C <跨仓仓根> rev-parse HEAD\`（base 锡点仍在派发时由 CLI 落盘）。
`
  }

  // 工作目录「注意」尾段（单仓口径，M4 抽出共享）：主代理直写变体与子代理派发变体逐字
  // 共用——蓝图主仓路径指引 / spec 产物主仓铁律 / Python 导入链陷阱与执行宿主无关。
  const worktreeNoticeSingle = `### 注意
蓝图文件（tasks.md / design.md / proposal.md / requirements.md）在主工作区 {SPEC_ROOT}/changes/<change>/ 下（CLI 已替换为主仓绝对路径），它们可能不在 worktree 中。读取蓝图时使用主工作区路径，不要拼接到 worktree 路径下。

⚠️ **铁律：spec 流程产物只写主仓 {SPEC_ROOT}，绝不写进 worktree 副本**——包括 module-impact.md / knowledge 条目 / 模块卡与 \`<module>.changelog.md\` sidecar。在 worktree 内发现 \`.sillyspec/\` 目录是 checkout 副本，写进去的任何内容都会随 worktree cleanup 整目录蒸发（2026-09-10 实证：模块文档写副本、归档被迫 checkout 补救）。子代理 prompt 中涉及此类产物时，必须原样带上主仓绝对路径。

⚠️ **Python 导入链陷阱（venv editable install，2026-09-18 实证）**：worktree 内跑任何 \`import <项目包>\` / dump_openapi / 代码生成类命令时，若用的是主仓 venv（junction 链接或裸调主仓 python），其 editable install（\`_editable_impl_*.pth\`）指向**主仓**绝对路径——项目包 import 会静默解析到主仓旧代码，产出旧 schema/旧行为且零报错（看似「改动没生效」）。**跑生成链前设 \`PYTHONPATH=<worktree>/<项目源码根>\`**（PYTHONPATH 优先于 .pth），或用 worktree 自建 venv；\`sillyspec worktree doctor\` 的 editable-install-escape 检查可提前暴露。`

  // worktreeSection：无 ctx / 无跨仓 task → 旧单值（零回归）；有 ctx 含跨仓 task → per-task 多值表
  let worktreeSection
  if (mainMode && worktreePath && !(ctx && hasCrossRepoWave && perTaskWorkdirs)) {
    // M4 main 单仓直写变体：无子代理 workdir JSON（无子代理），注意尾段与派发变体逐字共享。
    // 跨仓 + main 仍走下方 per-task 表（跨仓 workdir 归属信息与执行宿主无关；M4 判据=清晰
    // 输入 × 文件正交，跨仓 ctx 场景罕见，本批不扩面）。
    worktreeSection = `
### 工作目录（主代理直写）

本变更在隔离 worktree 内实现：\`${worktreePath}\`——你（主代理）直接在该 worktree 内改代码并逐任务 commit（\`sillyspec wt-commit --change <change-name> -- <task-files>\`），不经子代理派发。

${worktreeNoticeSingle}
`
  } else if (ctx && hasCrossRepoWave && perTaskWorkdirs) {
    const workdirLines = perTaskWorkdirs.map(i =>
      `  - task-${i.taskNum} (repo: ${i.repo}) → workdir: "${i.workdir}"`
    ).join('\n')
    worktreeSection = `
### task 进行中标记（中断续跑的半成品归属，2026-09-12 起）

每个 task **开工/完工各跑一条命令**（低摩擦，主代理或子代理均可）：开工「sillyspec task start --change {CHANGE_NAME} --task task-NN --note 一句话在做什么」；完工「sillyspec task finish --change {CHANGE_NAME} --task task-NN」。中断续跑时主代理用「sillyspec task list --change {CHANGE_NAME}」点名接管（>2h 标红为中断遗留），不再靠翻 git 工作区猜哪个半成品是谁的。

### 工作目录（per-task）

调用 Task 工具启动子代理时，**workdir 参数是强制必传的**，且本 Wave 内不同 task 的 workdir 不同（主仓 task vs 跨仓 task）。

**per-task workdir 表（每个子代理按其 task 对应的 workdir 启动）：**

${workdirLines}

不传 workdir 或传错 workdir 会导致：主仓 task 写到跨仓仓 / 跨仓 task 写到主仓 worktree，破坏隔离与 apply 归属。

\`\`\`json
{
  "subagent_type": "general",
  "workdir": "<按上方 per-task 表选>",
  "prompt": "在此编写任务描述..."
}
\`\`\`

### 注意
蓝图文件（tasks.md / design.md / proposal.md / requirements.md / tasks/task-XX.md）在主工作区 {SPEC_ROOT}/changes/<change>/ 下（CLI 已替换为主仓绝对路径），它们不在跨仓仓也不在 worktree 中。读取蓝图时使用主工作区路径，不要拼接到 worktree / 跨仓仓路径下。
`
  } else {
    worktreeSection = (worktreePath)
      ? `
### 工作目录

调用 Task 工具启动子代理时，**workdir 参数是强制必传的**。
不传 workdir 会导致子代理把文件写到主工作区而非 worktree，破坏隔离。

\`\`\`json
{
  "subagent_type": "general",
  "workdir": "${worktreePath}",
  "prompt": "在此编写任务描述..."
}
\`\`\`

${worktreeNoticeSingle}
`
      : ''
  }

  // ── 派发后端段注入（task-07，D-006 / D-007 / D-008 接入）──
  // 同步判定（不发网络，零回归关键）：local（无 MCP 配置）→ dispatchSection='' → 本 prompt 与改前
  // 字节一致；sillyhub（配置 + 路径A 落地）→ 注入完整 SillyHub 派发指令（一 Wave 一 mission /
  // dispatch_worker / 轮询 list_workers / 超时 kill lease 防双写 / 回收 + Local 兜底）；local-fallback
  // （配置但路径A 未落地）→ 短提示，派发仍走 Local（与默认行为一致）。worktreePath 为空时不注入
  // （无 worktree 无谓派发指令）。测试/调用方可经 options.dispatchMode 覆盖，避免 env 污染。
  const dispatchMode = options.dispatchMode || getDispatchMode()
  let dispatchSection = ''
  if (!mainMode && worktreePath && dispatchMode === 'sillyhub') {
    // 路径A 落地后：注入完整 SillyHub 派发指令（renderDispatchInstruction 已含 Local 兜底全文）
    const contract = {
      brief: '本 Wave 任务（见上方任务摘要与 tasks/task-XX.md）',
      worktreePath,
      branch: options.branch || '<未提供 branch>',
      allowedPaths: [],
      readOnly: false,
      runId: '{EXECUTE_RUN_ID}',   // 占位符，prompt.js 注入阶段替换为真实 run id
    }
    const { instruction } = renderDispatchInstruction(contract, { available: true })
    dispatchSection = `\n### 派发后端：SillyHub MCP（探测可用，一 Wave 一 mission）\n\n本次 Wave 派发经 SillyHub MCP。按以下派发指令执行（含 create_mission / dispatch_worker / 轮询 list_workers / 超时 kill lease 防双写 / 回收 + Local 兜底）：\n\n${instruction}\n`
  } else if (!mainMode && worktreePath && dispatchMode === 'local-fallback') {
    // 有 MCP 配置但路径A 未落地：加短提示，派发仍走 Local（与默认行为一致）
    dispatchSection = `\n### 派发后端提示：SillyHub MCP 已配置但路径A 未落地\n\n检测到 local.yaml mcp 段或 env 配置，但 SillyHub \`dispatch_worker\` 尚不支持 \`worktree_path\`（路径A 跨仓未落地）。本次派发走 Local（本机 Agent tool），与默认行为一致——上方「执行方式」与「工作目录」段适用。\n`
  }
  // dispatchMode === 'local'（无配置）或 worktreePath 为空 → dispatchSection = '' → 输出与改前字节一致（零回归）

  // ── 任务材料包引用行（2026-09-21-r5-efficiency-batch1 task-02，B-④）：options.materials 为
  // taskId → 材料包路径映射（调用方用 assembleExecuteTaskMaterials 落盘后传入；execute 主链
  // 暂不主动生成——接线最小化，生成调用留待后续）。无映射或本 Wave 无命中 → ''（零回归：
  // prompt 与改前字节一致）。编号：全局硬约束恒为第 9 条（既有钉），材料包无冲突时占 9、
  // 并存时顺延 10——两条路径（有/无 gc）编号均单调。
  // （插在派发段之后：docs/sillyspec/platform-interface-map.md 锚 execute.js:1246 关键词窗口
  // 止于上方 dispatchMode 判定行——本块置于其后不推移该锚。）
  const materialsMap = options.materials || {}
  const waveMaterialHits = wave.tasks.map((t, ti) => {
    const taskNum = String(t.index || (ti + 1)).padStart(2, '0')
    const p = materialsMap[`task-${taskNum}`]
    return p ? `task-${taskNum} → \`${String(p)}\`` : null
  }).filter(Boolean)
  let materialsPoint = ''
  if (waveMaterialHits.length > 0) {
    const itemNo = globalConstraintsBlock ? '10.' : '9.'
    materialsPoint = `\n${itemNo} **任务材料包（CLI 预装配，稳定段先行）**：${waveMaterialHits.join('；')}——先读材料包，按锚点回源核对；材料包只摘不译，冲突以源文件为准`
  }

  // ── 推荐分组（M3 / FR-03，2026-09-21-r5-efficiency-batch2 task-03，D-003@v1）：CLI 按
  // 第 1 批三条件机械预计算本 Wave 推荐分组，注入派发段——派发交接单位从 task 升组，摊平
  // per-task 子代理的重复上下文重建（P13/GSD）。两道零回归门：
  //   ① dispatchMode === 'sillyhub' 零注入（一 Wave 一 mission，分组语义不适用——与下方
  //      「SillyHub 派发互斥」行同口径；local / local-fallback 实际派发走 Local 照注入）；
  //   ② recommendWaveGroups 无 ≥2 组（无可并/卡缺失不可判/护栏预算 0）→ recommendBlock=''
  //      → 模板插入位相邻字节形态不变，输出与改前逐字节一致。
  //   ③ execution_mode=main 零注入（M4：无派发即无分组语义，Grill P3-2——与 SillyHub 互斥
  //      同款模式互斥口径）。
  // facts 逐卡 memoMap（一次 buildExecuteSteps 期间卡内容不变，跨 Wave 共享）；分组本体与
  // plan-postcheck checkBatchAdvisory 判定①共用 recommendWaveGroups 纯函数（无二源）。──
  let recommendBlock = ''
  if (changeDir && dispatchMode !== 'sillyhub' && !mainMode) {
    try {
      const groupTasks = wave.tasks.map((t, ti) => {
        const id = `task-${String(t.index || (ti + 1)).padStart(2, '0')}`
        const facts = memoMap('batchFacts', id, () => {
          const cardPath = path.join(changeDir, 'tasks', `${id}.md`)
          if (!existsSync(cardPath)) return null
          return collectCardBatchFacts(readFileSync(cardPath, 'utf8'))
        })
        return {
          id,
          files: facts && facts.fileSet ? [...facts.fileSet] : null,
          deps: facts ? facts.deps : [],
          expectsProviders: facts ? facts.expectsProviders : [],
        }
      })
      const recGroups = recommendWaveGroups(groupTasks)
      if (recGroups.some(g => g.length >= 2)) {
        const display = recGroups.map(g => `[${g.join(',')}]`).join(' / ')
        recommendBlock = `\n**推荐分组（CLI 已按上述三条件预计算）**：${display}\n按推荐分组派发与回收（组内逐 task 审查照旧、勾选手动，主代理按组一次回收）；可偏离推荐分组，但偏离须在 Wave 完成摘要中披露理由——机械建议不夺裁决权。\n`
      }
    } catch { /* 推荐分组 fail-open：计算失败零注入，不阻断 Wave prompt 组装 */ }
  }

  // ── 派发契约（2026-09-21-r5-efficiency-batch1 task-03，FR-03 / B-⑥ + C-1）：轮数纪律三行 +
  // 子代理返回契约，无条件常驻注入（与要点 1-8 同级，不随材料包/硬约束缺位消失）。编号接在
  // 材料包之后保持单调：全局硬约束恒 9（既有钉）→ 材料包在位占 10 → 本两条顺延；缺位前移，
  // 四种组合（gc×材料包在否）编号均单调不撞车。轮数纪律打「轮数 × 上下文」的轮数乘数——验靶
  // 实证新鲜内容仅 3.2%，逐处小 Edit / TodoWrite 连发 / 逐文件跑测是轮数膨胀三大源头。──
  const roundDisciplineNo = 9 + (globalConstraintsBlock ? 1 : 0) + (waveMaterialHits.length > 0 ? 1 : 0)
  const roundDisciplinePoint = `\n${roundDisciplineNo}. **轮数纪律（省 token 铁律）**：相邻同文件的多个改动合并为一次 Edit 批量提交（不逐处小改）；TodoWrite 只在阶段边界用、实现中途不连发；测试验证合并单次 Bash 跑完（多查一条命令串联），不逐文件逐轮跑`
  const returnContractPoint = `\n${roundDisciplineNo + 1}. **返回契约**：子代理最终返回 ≤25 行结构化摘要——verdict（done|blocked）/ 触碰文件数 / 测试一行结果 / 偏差说明；实现细节不贴正文，落盘文件按需 Read`

  // ── 隐式 Wave 串行化（2026-09-17-feedback-hardening D-003@v1）：plan.md 无显式 Wave 划分时
  // parseWavesFromPlan 合成的 implicit Wave 未做过文件正交/契约链核查，并行不安全——prompt 层
  // 下发串行调度指令（头标注 + 角色清单 + 调度要求铁律 + batch 条件 2 括注收敛，防同 prompt
  // 自相矛盾）。显式 Wave 走原文条件变量，输出与改前逐字节一致（零回归）。
  const implicit = wave.implicit === true
  const waveHeader = implicit
    ? `## Wave ${waveIndex}（隐式合成——plan.md 无显式 Wave 划分，串行执行）: 执行以下任务`
    : `## Wave ${waveIndex}: 执行以下任务`
  const batchCond2 = implicit
    ? `- 组内任意两个 task 之间无 provides / expects_from 契约链（契约 task 禁止同批——串行实现会读到半成品，契约 task 由独立子代理逐个（串行）处理或落在不同批次）`
    : `- 组内任意两个 task 之间无 provides / expects_from 契约链（契约 task 禁止同批——串行实现会读到半成品，契约 task 由独立子代理并行处理或落在不同 Wave）`
  const roleItem1 = implicit
    ? `1. 为每个任务启动一个子代理（Agent tool），或按上述三条件把多个任务合并为一个 batch 子代理，逐个完成（串行——启动一个、等它完成并审查后再启动下一个，见「调度要求」串行铁律）`
    : `1. 为每个任务启动一个子代理（Agent tool），或按上述三条件把多个任务合并为一个 batch 子代理，同 Wave 内可并行——但同时在飞子代理 ≤3（见「调度要求」并发帽，超出的 batch 排队错峰）`
  const scheduleItem1 = mainMode
    ? `1. **主代理直写纪律（execution_mode: main）**：逐任务串行闭环（读 task 卡 → worktree 内实现 → 跑该 task verify 命令 → wt-commit 逐任务提交 → 手动勾 tasks.md checkbox → 下一任务），不派子代理、不并行——直写模式串行是本通道契约；防线（worktree 隔离/写入守卫/收口门禁）与模式无关恒在。`
    : implicit
      ? `1. **隐式 Wave 串行铁律**：本 Wave 由 plan.md 无显式 Wave 划分时合成——任务一律逐个完成（单子代理串行逐个实现，或逐个启动子代理并等待其完成再启动下一个），**禁止并行启动**（未做过文件正交/契约链核查，并行不安全；需要并行收益请在 plan.md 显式划分 Wave）。`
      : `1. **同一 Wave 的多个子代理（独立或 batch）并行启动、batch 内部串行，且同时在飞 ≤3**（batch 分组仅按文件正交 / 无契约链判定，不改变 Wave 依赖语义——Wave 定义=无依赖可并行；有依赖应在 plan.md 的不同 Wave 中。并发帽 3：Wave 内子代理超 3 个时分两批错峰——首批完成后回收槽位再派第二批；4 路齐发实证触发平台额度/限流耗尽，整 Wave 中断 17 分钟由用户手动恢复，得不偿失）。`

  // ── M4 模式段变体（2026-09-21-r5-efficiency-batch2 task-04）：dispatch 分支为既有模板
  // 逐字移植（缺省/非法回退 dispatch → 输出与改前逐字节一致，零回归由改动前后黄金快照
  // diff + 既有钉测试双保证）；main 分支为直写指引——派发段/子代理工作目录强制段/并发帽
  // 段/M3 分组段全抑制，防线与勾选指引全保留（只换执行宿主，不换防线）。──
  const mainExecSection = `## 执行方式

**主代理直写（execution_mode: main）——你直接实现，不派子代理。**

逐任务闭环（串行，完成一个再下一个）：读 task 卡（路径见下方任务摘要）→ 在 worktree 内实现（先读后写；测试先行规则按当前 TDD 档位——{TDD_POLICY}；判据见「测试用例设计」）→ 跑该 task 卡 verify 命令 → **本 task 的全部文件编辑攒到 task 完成时合并为一次提交**（不要每改一个文件就 wt-commit——合并提交省协议轮次，消息一次带全 task token）→ \`sillyspec wt-commit --change <change-name> -- <task-files>\` 逐任务提交 → 手动勾选 tasks.md 对应 checkbox（完成=实现+测试绿+wt-commit 即勾，2026-09-26 Task Review 退役起勾选回归 agent 手动，同 thin 工作单元语义）→ 下一任务。

worktree 隔离 / 写入守卫（allowed_paths）/ 收口门禁（archive 前置）全部保留——只换执行宿主，不换任何防线。

**评审派发保留（2026-09-23 R9 教训）**：直写只免「实现」的子代理派发——Stage Review（tier=independent，仅用户显式要求独立评审时）仍须派独立子代理执行（harness 有 Agent/Task 类工具必派：小上下文干重读活，省主会话 token 且保审查实效，R8 基线实证审查抓过真缺口）；确实无派发工具的环境按上方评审豁免处理（写 review-unsupervised.md 声明，不自审表演）。`

  const dispatchExecSection = `## 执行方式

**默认每个任务由独立子代理执行，你不要自己写代码。**

可选 batch（合并实现）：同一 Wave 内，若一组任务同时满足以下三个条件，可把它们合并为一个 batch（最多 3 个 task），交给单个子代理串行逐个完成实现：
- 组内任意两个 task 的 allowed_paths 无交集（文件正交）
${batchCond2}
- 组大小不超过 3 个 task
${recommendBlock}
任一条件不满足，该 task 走独立子代理（默认形态）；拿不准就不合并。无论独立还是 batch，实现一律由子代理完成，你不要自己写代码。

你的角色是调度者 + 审查者（batch 只合并实现、不合并审查）：
${roleItem1}
2. 子代理完成后审查结果——batch 子代理只做实现与自验，task 审查与 checkbox 勾选仍归你（主 agent），在子代理返回后逐 task 进行；审查 batch 报告时逐 task 对照 allowed_paths 检查改动文件清单有无越权
3. 完成一个任务（子代理返回+审查通过+测试绿+wt-commit）即手动勾选 tasks.md 对应 checkbox（2026-09-26 Task Review 退役起勾选回归 agent 手动；勾选是批量完成与中断续跑的事实锚）
4. 记录改动文件和测试结果`

  // main 模式无派发——SillyHub 互斥行随派发段一同抑制（无 batch 分组语义可互斥）
  const sillyhubMutexLine = mainMode ? '' : '**SillyHub 派发互斥**：SillyHub 派发模式下按派发段执行（一 Wave 一 mission），不按 batch 分组；batch 分组指导仅适用于本地 Agent tool 派发。'

  // 任务摘要引导行 + 要点块的模式变体（M4）：dispatch 分支逐字原文；main 分支去子代理
  // 语境（无 prompt 组装、无 batch 协议），铁律/模块卡/测试设计/增量落盘/边界铁律五条保留。
  const summaryIntroLine = mainMode
    ? '逐任务实现前先读该 task 卡（目标/边界/验收都在卡上，按需再读 design 对应节）：'
    : '为每个任务启动子代理时，**只需告知任务目标和蓝图文件路径，让子代理按需读取**：'

  const modulePointMain = moduleSection
    ? '**模块卡分级**：按上方「模块卡分级」表读该 task 命中的卡（细卡整读；粗大卡只读「契约摘要/注意事项/定位」节）——勿按目录漫游或整读根层大卡'
    : '如存在模块文档（{SPEC_ROOT}/docs/*/modules/），按需读取涉及模块的 <module>.md 参考接口约定和数据流——读主仓路径（CLI 已替换为绝对路径），不要读 worktree 副本'

  const mainPointsSection = `实现要点：
1. 编码铁律：先读后写、遵守当前 TDD 档位的测试策略（见下方「测试用例设计」）、不编造方法、只做蓝图里写的事、遵守边界处理规则、不超出 allowed_paths
2. ${modulePointMain}
3. 任务含测试代码时，按下方「测试用例设计」整节设计测试用例
4. **增量落盘与中断接手指引**：每完成一个可见产出（代码/测试/文档），立即写盘并执行一次最小验证（如语法检查、单跑相关测试）。工作过程中如被 429/API 配额/会话中断，应在最终回复里输出「已完成清单」（含文件路径、测试命令、当前卡点），不要只输出结论——续跑时依据磁盘产物和该清单判断哪些已完成，避免重做已落盘的工作
   **中间验证定向优先：node --test <本任务测试文件>；全量归 CI 与门禁（pre-push 为 lint+docs gate），任务内不重复跑全量**
   **输出纪律**：测试/安装/构建类长输出命令一律重定向落盘（\`> {SPEC_ROOT}/.runtime/logs/<名>.log 2>&1\`，CLI 已替换为绝对路径）后 \`tail -n 50\` 回看结论、按需 grep——勿把全量输出读进上下文（长输出逐轮回放是 execute 段 token 膨胀主源，R12 对撞实证均轮 134K vs 其他 181-234K）
5. **任务边界铁律**：严格只实现本 task 的 \`allowed_paths\` 内文件；若 design.md/plan.md 明确指定了接口/回调/钩子接入位置，必须逐字遵守；不允许顺手实现其他 task 的内容。发现必须改其他 task 文件才能继续，先停下回到 plan 层重分任务边界，禁止私自越界`

  const subagentPointsSection = `子代理 prompt 要点：
1. 任务目标（简短描述）
2. 蓝图文件路径（让子代理自行读取详情）
3. 编码铁律：先读后写、TDD、不编造方法、只做蓝图里写的事、遵守边界处理规则、不超出 allowed_paths
4. ${moduleDocPoint}
5. 任务含测试代码时，把下方「测试用例设计」整段复制进子代理 prompt，要求子代理按此设计测试用例
6. **增量落盘与中断接手指引**：每完成一个可见产出（代码/测试/文档），立即写盘并执行一次最小验证（如语法检查、单跑相关测试）。工作过程中如被 429/API 配额/会话中断，应在最终回复里输出「已完成清单」（含文件路径、测试命令、当前卡点），不要只输出结论——主代理会依据磁盘产物和该清单判断哪些部分已完成，哪些需接手补做，避免重做已落盘的工作
   **中间验证定向优先：node --test <本任务测试文件>；全量归 CI 与门禁（pre-push 为 lint+docs gate），任务内不重复跑全量**（测选路引导，2026-09-18-preflight-slimming task-04 立项、2026-12-19-test-guidance-slimming 口径统一：全量 npm test 归 CI test job——pre-push 已于 2026-10-16 降级为 lint+docs gate，与 flow-review 复跑口径同源）
7. **任务边界铁律**：严格只实现本 task 的 \`allowed_paths\` 内文件；若 design.md/plan.md 明确指定了接口/回调/钩子接入位置，必须逐字遵守；不允许顺手实现其他 task 的内容（如 task-01 不要把 task-02 的接入也做了）。如发现必须改其他 task 文件才能继续，先回到主代理由主代理决定是否重分 Wave 或调整 plan，禁止子代理私自越界
8. **batch 子代理协议**（仅当按「执行方式」节条件合并 batch 时附加进该子代理 prompt）：按 batch 内 task 顺序逐个完成实现闭环——读取 tasks/task-N.md → 实现 → 跑该 task 的 verify 命令 → 记录该 task 报告（改动文件清单 / verify 结果 / 卡点）→ 才开始下一个 task；最终回复输出逐 task 报告清单。禁止勾选 tasks.md checkbox——task 审查与勾选归主 agent，在子代理返回后逐 task 进行。越权即停：发现必须改 batch 内其他 task 或任何 batch 外 task 的 allowed_paths 文件 → 立即停止本 task 及后续，报告冲突文件与卡点，回主 agent 裁决（重分 Wave / 调整 plan / 回退独立子代理）。第 7 条任务边界铁律在 batch 语境下的「本 task」= 当前正在实现的 task`

  return `${waveHeader}

${mainMode ? mainExecSection : dispatchExecSection}

${worktreeSection}${crossRepoCommitSection}${dispatchSection}
${sillyhubMutexLine}
${moduleSection}
### 任务摘要（按需读取完整蓝图）
${summaryIntroLine}

${taskSummary}

${mainMode ? mainPointsSection : subagentPointsSection}
${globalConstraintsBlock}${materialsPoint}${roundDisciplinePoint}${returnContractPoint}
{{include: testcase-design}}

${designHotzone}${decisionTouchSection}${waveKnowledgeSection}
### Wave 开始前
${waveStartItem1}
2. 读取 plan.md 了解全局任务划分和依赖关系
3. 确认本 Wave 的输入/输出契约（前置 Wave 产出了什么，本 Wave 需要消费什么）
4. 检查前置 Wave 的产出是否完整（文件是否存在、测试是否通过）
5. **上下文分层加载**：
   - 🔥 热上下文：design.md 非目标/兼容策略 + 当前 Wave 任务（必须加载）
   - 🌡️ 温上下文：CONVENTIONS.md + ARCHITECTURE.md（需要时加载）
   - ❄️ 冷上下文：其他变更的 design.md、历史 plan.md（不要主动加载，除非明确需要）

### 歧义裁决（撞到 plan/design 歧义或冲突时）
非破坏性歧义（可逆、局部、不越界、不推翻 D-xxx）→ 主代理自行裁决继续：裁决写主仓 \`{SPEC_ROOT}/changes/<变更名>/decisions.md\` 新条目（\`## D-xxx@v1: <短标题>\` 接续编号，正文=歧义/选择/理由/影响 task），本 Wave 完成输出披露「执行期裁决 N 条」；review/verify 据此对账。破坏性/不可逆（删数据/重写他人模块、改共享配置或门禁、跳过测试、扩 allowed_paths、推翻既有决策、跨仓联动）→ \`sillyspec run execute --wait\` 停人。拿不准 → 按破坏性（fail-closed）；重复歧义引用既有 D-xxx。子代理报告的冲突（越界类）回主代理裁决，**子代理不自行记 decisions**。

### 中断续跑（如曾中断恢复）
execute 按 Wave 持久化进度，task 级进度靠 tasks.md checkbox 勾选。若本 Wave 曾因 429/API 配额/崩溃中断：
- tasks.md 中**已勾选 \`- [x]\` 的 task 已完成，跳过不重跑**（子代理也可能在完成前中断，重跑前先确认该 task 产出文件是否完整）
- 用 \`sillyspec status\` 查当前进度，重新 \`sillyspec run execute\` 会回到当前 Wave step 继续，**不要从零重置或重跑已完成 Wave**
- 本 Wave 已完成但不完整（产出缺文件）的 task 补做，不牵连其他 task

${contractInjection}${prototypeInjection}
### 本 Wave 任务
${taskList}

### 调度要求
${scheduleItem1}
2. **Reverse Sync**：子代理报告实现与 design.md 不一致时，先检查是代码错了还是文档有遗漏
3. **不要频繁编译！** 编译很慢，只在以下情况运行：
   - 写了大量代码后需要验证语法正确性
   - 最后一个 Wave 完成后做一次全量编译验证
   - 用户明确要求编译时
4. 每个任务完成后：
   - **使用 \`sillyspec wt-commit --change <change-name> -- <task-files>\` 串行提交**（坑 wt-parallel-commit-race：同一 Wave 多子代理共享 worktree，裸 \`git add -A\` 互卷 WIP / 撞 index.lock；\`git add -A\` 还会把并行子代理未提交的半成品一并暂存——**禁 \`git add -A\`**；sillyspec wt-commit 自动处理分支切换与序列化，无需手动 git 操作；未 commit 的新文件不在 base commit 也不在 index，apply --3way 报 "does not exist in index"）
   - commit 后 base..HEAD diff 完整、apply 顺畅（apply 与对账都吃真实提交面）
   - **手动勾选 tasks.md 对应 checkbox**（完成=实现+测试绿+wt-commit 即勾；勾选是批量完成与中断续跑的事实锚）
   - **任务边界上报（每任务一次，主仓根目录）**：勾选 checkbox 后跑一次 \`sillyspec platform sync --change <change-name>\`——以任务粒度把「最后信号」（last_pushed_at）与 tasks.md 勾选状态推上平台（变更中心「进行中」可见性）；未连接平台时该命令静默跳过，无需先检查连接状态
   - **既跑 lint check 也跑 formatter**：凡变更涉及的源码跑项目的 lint 检查 **和** 格式化（如 \`ruff format\` / \`prettier --write\`），不要只跑 check——只 check 不 format 会把格式问题留到 commit 时被 pre-commit hook 拦截（worktree 内二进制可能缺失，先 \`which <bin>\` 确认，缺则 \`uv tool install\` / \`uv sync\`）
   - 记录改动文件和测试结果
5. 遇到 BLOCKED → 记录原因，选择：重试/跳过/停止

### module-impact.md 更新（主代理在本 Wave 所有 task 完成后汇总）
本 Wave 内所有 task 完成、checkbox 勾好后，**由你（主代理/调度者）**汇总本 Wave 的实际代码变更，更新 {SPEC_ROOT}/changes/<change>/module-impact.md（plan 阶段已生成首版）：
- 基于本 Wave 各 task 的实际 git diff（不是计划）+ {SPEC_ROOT}/docs/<project>/modules/_module-map.yaml 对照
- 更新受影响模块的影响类型/说明（实际改动可能与 plan 首版预估不同，据实修正）
- **不由各 task 子代理分别改**（同 Wave 并行子代理改同一文件会互相覆盖）——只由主代理在 Wave 收尾统一更新一次
- 无 _module-map.yaml 时跳过模块匹配，仅按文件清单更新 unmapped 部分
这是可选更新（不阻断 execute 完成），但保持 module-impact 与实际变更一致利于 archive 终审（死信校验归 archive 前置）。

### 知识沉淀（主代理在本 Wave 收尾，与 module-impact.md 同批）
本 Wave 各 task 子代理报告里若提到**真正的项目特有坑**（跨变更可复用、未来 agent 可能再次踩到、且不是本任务专属细节），由你在 Wave 收尾统一追加到 \`{SPEC_ROOT}/knowledge/uncategorized.md\`：
- 条目格式：\`## <一句话标题>\` + 一段说明（坑的来龙去脉 + 规避/解法），末尾标注来源（task-XX）
- 不由各 task 子代理分别写（并行改同一文件会互相覆盖），只由主代理在 Wave 收尾统一追加——与 module-impact.md 同一收尾节奏
- 不要为了完成任务而硬凑条目；纯新增/纯样式/单点 bug 修复/临时绕过不写；拿不准时不写，宁缺毋滥
- execute 末步「知识库审阅」会检查待确认条目并提示用户归类

### 完成后
1. 为每个后端 router task 生成 API 端点 artifact——**用 CLI 命令，勿手扫装饰器手写（易漏 endpoint）**：
   - 聚合一次跑全：sillyspec endpoints extract --change <change> --all-tasks（逐 task 卡 allowed_paths 各自提取落盘，<change> = 当前变更名；供 sillyspec validate-artifacts 契约面校验消费）
   - CLI 静态扫描变更文件（FastAPI @router.* / Express router.* / Spring @*Mapping）生成
     {SPEC_ROOT}/.runtime/contract-artifacts/<task-name>/endpoints.json
   - 格式: { "task": "task-XX", "type": "backend_endpoints", "endpoints": [{ "method": "GET", "path": "/api/ppm/xxx" }] }（CLI 已按此格式写好，sillyspec validate-artifacts 直接消费）
   - 只提单 task（--task task-NN）会让探针 5 用局部端点集对账放大假 missing——多 task 变更必用 --all-tasks
`
}

/**
 * 动态构建 execute 步骤列表
 * @param {string|null} planFilePath - plan 文件路径，null 则用默认 3 Wave
 * @param {{ worktreePath?: string, noWorktree?: boolean }} options
 * @returns {Array} 步骤列表
 */
export function buildExecuteSteps(planFilePath = null, options = {}) {
  const noWorktree = !!options.noWorktree
  let waves
  let changeDir = null

  if (planFilePath && existsSync(planFilePath)) {
    const planContent = readFileSync(planFilePath, 'utf8')
    // 新契约（D-001@v1）：任务注册表在 tasks.md（与 plan.md 同目录），Wave 结构在 plan.md
    const tasksPath = path.join(path.dirname(planFilePath), 'tasks.md')
    const tasksContent = existsSync(tasksPath) ? readFileSync(tasksPath, 'utf8') : ''
    const registry = parseTaskRegistry(tasksContent)
    waves = parseWavesFromPlan(planContent, registry)
    changeDir = path.dirname(planFilePath)
  }

  // 没解析出 Wave（plan 不存在或不含可识别 task）→ 默认 3 Wave（向后兼容）
  if (!waves || waves.length === 0) {
    waves = []
    for (let i = 1; i <= 3; i++) {
      waves.push({ index: i, tasks: [{ name: `默认任务 ${i}`, file: 'TBD' }] })
    }
  }

  // 尝试获取 worktree 路径（可能由前缀步骤创建）
  const worktreePath = options.worktreePath || null

  // W3 task-08：ctx 由 execute 启动入口（task-09）透传，进程级单例贯穿 execute/apply/verify
  // （D-013）。缺省=null → buildWavePrompt 退化为单仓单 worktreePath（零回归）。
  const ctx = options.ctx || null

  // 跨 Wave 共享缓存：plan/契约矩阵/task 卡字段注入/模块卡表/design 行集在一次步骤表
  // 构建期间不变，逐 Wave 重读重算是 O(W×T) 纯浪费（见 buildWavePrompt 内 memo 注释）
  const execCache = {}

  const waveSteps = waves.map((wave, i) => ({
    name: `Wave ${i + 1} 执行`,
    mode: 'implementation',
    // 前置失败清单声明（2026-09-18-preflight-slimming task-04，D-001@v1）：任务步预留键位——
    // allowed_paths 越界速查（allowed-paths-scan）留 v2 扩展点（run/prompt.js PREFLIGHT_VALIDATORS
    // 未收录键安全跳过），本期显式空声明锚定 shape，渲染行为与未声明同态（恒空清单零注入）。
    preflightValidators: [],
    prompt: buildWavePrompt(wave, i + 1, changeDir, worktreePath, { dispatchMode: options.dispatchMode, branch: options.branch, ctx, _execCache: execCache }),
    outputHint: `Wave ${i + 1} 执行结果`,
    optional: false
  }))

  return [...fixedPrefix, ...waveSteps, ...acceptanceSteps, ...fixedSuffix]
}
