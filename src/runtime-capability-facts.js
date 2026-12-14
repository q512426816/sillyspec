/**
 * runtime-capability-facts.js — 运行时能力事实 v1（2026-12-14-runtime-capability-facts，子包 A / FR-02）。
 *
 * 职责：在 Agent 作范围判断之前，把「工具能力 / 项目当前配置 / 本次尚未核验的执行条件」作为
 * 三类独立只读事实交给提示渲染与子包 B。缺证据时明确未知，禁止凭配置缺失推断工具不支持。
 *
 * 四条硬边界（design §1-§2 / D-002@v1、D-003@v1、D-004@v1）：
 *   1. 注册权威 = 当前项目根下的 .sillyspec/local.yaml（执行侧，与 execute MultiRepoContext
 *      读侧一致）；仅当项目侧文件明确不存在且规范根与项目根不同才读规范侧 local.yaml——单列
 *      「仅规范侧可见，执行侧未确认」，不探测这些路径、不交给 B 当作已核验注册。项目侧拒读
 *      标未知，绝不回退规范侧。两根异值只采信项目侧（显式空表亦然）。
 *   2. 解析走 plan-postcheck.js 同源解析内核（parseRepoRegistryWithDiagnostics）——不维护第二套
 *      注册解释规则（D-005@v1 已否决外部二次解析）。重复键/缺路径/不支持值/可疑嵌套只降级
 *      该条目，保留无歧义有效项。
 *   3. 路径只做只读目录元数据检查（stat）：目录可见 / 路径缺失 / 非目录 / 权限未知。可见不证明
 *      可写、仓库内容有效或当前任务一定能执行——写权限恒记「未核验」，禁止试写探测。相对路径
 *      从当前项目工作目录解析（与 flow.js 跨仓基线锚同口径），禁止从命令安装目录推断。
 *   4. 事实仅存于本次调用内存：不落盘、不写 flow-state、不碰 cross_baselines（基线=启动时点，
 *      观察=本次读取，互不覆盖）。观察上下文（createFactsContext）只用于同一次合并渲染内
 *      「同一项目只读一次」，调用方退出即释放，独立调用不共享缓存。
 *
 * 安全展示：Fact 不携带绝对路径、配置原文、底层错误文本；renderFacts 对全部字段做控制字符
 * 清洗，超出阈值的键按稳定字典序摘要并注明省略数量与来源（交给 B 的 Fact[] 不截断）。
 *
 * 事实 v1 契约（与总体 MASTER「A → B · 能力事实 v1」及子包 B design 对齐）：
 *   readFacts(project, context) → Fact[]
 *   Fact = { capability, subject, observation, source, observedAt, unknowns, status, ... }
 *   status / pathState / anomalyReasons 为可选结构化附加字段，B 不必解析中文 observation。
 *   单次观察不提供授权字段（无 authorized / writable 之类）。
 */
import { readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { parseRepoRegistryWithDiagnostics } from './stages/plan-postcheck.js'

/** 工具能力事实的依据实现（计划卡 repo 键语义 + 执行侧按任务解析仓归属）——由实际实现提供，不按项目名/业务词猜测。 */
const CROSS_REPO_SUPPORT_SOURCES = ['src/stages/plan.js', 'src/stages/execute.js']

/** 诊断原因码 → 受控中文原因（不带原文、不带行文本；行号单独透出）。 */
const ANOMALY_REASON_TEXT = {
  'entry-duplicate-key': '重复键',
  'entry-missing-path': '缺少路径',
  'entry-value-unsupported': '路径值类型不支持',
  'entry-nested-suspicious': '嵌套结构可疑',
}

/** 展示阈值：注册仓超过该数按稳定字典序列出前 N 个并注明省略数量（Fact[] 本身不截断）。 */
const DEFAULT_MAX_REPOS = 8

/**
 * 文本清洗：剥除控制字符 / 行分隔符 / 零宽与双向控制符，压缩空白——配置键、诊断与任何进入
 * 展示面的字符串都经此函数（防终端转义注入与跨行伪造事实行）。
 * @param {unknown} v
 * @returns {string}
 */
function sanitizeText(v) {
  const s = String(v ?? '')
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    const isCtrl = (c <= 0x1f) || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 ||
      (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2060 && c <= 0x206f)
    out += isCtrl ? ' ' : s[i]
  }
  return out.replace(/\s+/g, ' ').trim()
}

function toIsoNow(now) {
  if (now instanceof Date) return now.toISOString()
  if (typeof now === 'number' && Number.isFinite(now)) return new Date(now).toISOString()
  if (typeof now === 'string' && now.trim() !== '') {
    const t = Date.parse(now)
    if (Number.isFinite(t)) return new Date(t).toISOString()
  }
  return new Date().toISOString()
}

function samePath(a, b) {
  const na = resolve(String(a)).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const nb = resolve(String(b)).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return na === nb
}

/**
 * 观察上下文：同一次渲染（burst 合并渲染逐步 outputStep）内同一项目只读一次。惰性——创建零 IO；
 * 生命期归调用方（renderStageBurst 本次调用），退出即释放；独立调用不传上下文即每次重读。
 * @returns {{ cache: Map<string, import('./runtime-capability-facts.js').Fact[]> }}
 */
export function createFactsContext() {
  return { cache: new Map() }
}

/**
 * 读取本次运行时能力事实（只读、零副作用）。
 *
 * @param {string} project - 执行侧项目根（绝对路径）
 * @param {object} [context]
 * @param {string} [context.cwd] - 当前项目工作目录（相对注册路径的解析基准；缺省=project）
 * @param {string} [context.specBase] - 规范根（.sillyspec 目录本身）；与项目根不同且项目侧文件
 *   明确缺失时才读规范侧 local.yaml
 * @param {Date|string|number} [context.now] - 观察时点（测试可注入；缺省当前时间）
 * @param {ReturnType<createFactsContext>} [context.factsContext] - 观察上下文（同次渲染共享一次读取）
 * @param {{ readFileSync?: Function, statSync?: Function }} [context._fs] - 文件系统注入（测试隔离：
 *   模拟 EACCES 拒读、统计读取次数）
 * @returns {Fact[]}
 */
export function readFacts(project, context = {}) {
  const projectRoot = resolve(String(project))
  const cwd = context.cwd ? resolve(String(context.cwd)) : projectRoot
  const specBase = context.specBase ? resolve(String(context.specBase)) : null
  const fsRead = context._fs?.readFileSync || readFileSync
  const fsStat = context._fs?.statSync || statSync
  const ctx = context.factsContext || null
  const cacheKey = JSON.stringify([projectRoot, cwd, specBase || null])
  if (ctx && ctx.cache.has(cacheKey)) return ctx.cache.get(cacheKey)

  const observedAt = toIsoNow(context.now)
  const facts = []

  // ── 事实一：工具能力（与项目配置无关，恒独立呈现）──
  facts.push({
    capability: 'cross-repo-task',
    subject: 'tool',
    observation: '支持按任务跨仓（计划卡 repo 键声明仓归属，执行侧按任务解析到对应仓工作目录）',
    source: CROSS_REPO_SUPPORT_SOURCES.join('; '),
    observedAt,
    unknowns: [],
    status: 'supported',
  })

  // ── 事实二/三：项目侧注册来源 + 逐仓只读观察 ──
  const projectLocalRel = '.sillyspec/local.yaml'
  const projectLocalPath = join(cwd, '.sillyspec', 'local.yaml')
  let projectText = null
  let projectReadError = null
  try {
    projectText = String(fsRead(projectLocalPath, 'utf8') ?? '')
  } catch (err) {
    projectReadError = err
  }

  if (projectReadError) {
    const code = projectReadError?.code
    const explicitlyMissing = code === 'ENOENT' || code === 'ENOTDIR'
    if (explicitlyMissing) {
      // 项目侧明确不存在：规范根不同且规范侧在场才读（单列，不探测路径）；否则未配置
      if (specBase && !samePath(specBase, join(cwd, '.sillyspec'))) {
        let specText = null
        try {
          specText = String(fsRead(join(specBase, 'local.yaml'), 'utf8') ?? '')
        } catch { specText = null }
        if (specText !== null) {
          facts.push(...buildRegistryFacts(specText, {
            observedAt, side: 'spec', projectRoot, cwd, fsStat,
          }))
        } else {
          facts.push(unconfiguredFact(observedAt, projectLocalRel))
        }
      } else {
        facts.push(unconfiguredFact(observedAt, projectLocalRel))
      }
    } else {
      // 读取被拒/IO 异常：标未知，不回退规范侧，不推断工具不支持；错误文本（常含绝对路径）不进事实
      facts.push({
        capability: 'cross-repo-registry',
        subject: 'project',
        observation: '项目侧配置读取失败，关联仓注册状态未知（未回退规范侧）',
        source: `${projectLocalRel}#repos`,
        observedAt,
        unknowns: ['项目侧 local.yaml 不可读（访问被拒或 IO 异常），当前注册条目无法确认', '不据此推断工具不支持跨仓'],
        status: 'unreadable',
      })
    }
  } else {
    facts.push(...buildRegistryFacts(projectText, {
      observedAt, side: 'project', projectRoot, cwd, fsStat,
    }))
  }

  if (ctx) ctx.cache.set(cacheKey, facts)
  return facts
}

function unconfiguredFact(observedAt, projectLocalRel) {
  return {
    capability: 'cross-repo-registry',
    subject: 'project',
    observation: '未配置关联仓注册（项目侧与规范侧均无 local.yaml）——工具能力不受此影响',
    source: `${projectLocalRel}#repos`,
    observedAt,
    unknowns: [],
    status: 'unconfigured',
  }
}

/**
 * 由 local.yaml 文本构建「注册来源」事实 + 逐仓事实。side='project' 为执行权威；side='spec' 仅在
 * 项目侧明确缺失且规范根不同时进入，条目单列「仅规范侧可见，执行侧未确认」且不探测路径。
 */
function buildRegistryFacts(yamlText, { observedAt, side, projectRoot, cwd, fsStat }) {
  const isProject = side === 'project'
  const srcBase = isProject ? '.sillyspec/local.yaml' : 'spec-base:local.yaml'
  const srcLabel = isProject ? '项目侧' : '规范侧'
  const { registry, diagnostics, section } = parseRepoRegistryWithDiagnostics(yamlText)
  const facts = []

  // 按 key 归并条目级诊断（无 key 的诊断 = 段内无法归属的行，记在配置级）
  const anomalyByKey = new Map()
  const orphanLines = []
  for (const d of diagnostics) {
    if (d.key) {
      if (!anomalyByKey.has(d.key)) anomalyByKey.set(d.key, [])
      anomalyByKey.get(d.key).push(d)
    } else if (d.reason === 'entry-unparsed-line') {
      orphanLines.push(d.line)
    }
  }

  const base = { capability: 'cross-repo-registry', subject: 'project', observedAt, unknowns: [] }
  const src = `${srcBase}#repos`

  if (section === 'suspicious') {
    const line = diagnostics.find((d) => d.reason === 'section-suspicious-header')?.line ?? null
    facts.push({
      ...base,
      observation: `${srcLabel} repos 段头无法识别${line ? `（第 ${line} 行）` : ''}，关联仓注册状态未知`,
      source: src,
      unknowns: ['repos 段书写形态不在当前注册语法内，条目无法解析', '不据此推断工具不支持跨仓'],
      status: 'suspicious',
    })
    return facts
  }

  // 有效键 = 在 registry 中且无任何条目级诊断（重复键/缺路径/不支持值/可疑嵌套均不算无歧义）
  const verifiedKeys = []
  const anomalousKeys = []
  for (const key of registry.keys()) {
    if (anomalyByKey.has(key)) anomalousKeys.push(key)
    else verifiedKeys.push(key)
  }
  // Map 里没有、但诊断点名了的键（缺路径的块式/inline 条目）同样是局部异常
  for (const key of anomalyByKey.keys()) {
    if (!registry.has(key) && !anomalousKeys.includes(key)) anomalousKeys.push(key)
  }

  if (section === 'missing' || (registry.size === 0 && anomalyByKey.size === 0 && orphanLines.length === 0)) {
    // 可确认的空结果：无 repos 段 / 空段 / 显式空表——仅说明「未发现关联注册」，不推出不支持
    facts.push({
      ...base,
      observation: isProject
        ? '项目侧未发现关联注册（local.yaml 可读，repos 段为空或未声明）'
        : '规范侧未发现关联注册（执行侧项目未配置 local.yaml）',
      source: src,
      unknowns: [],
      status: 'empty',
    })
    return facts
  }

  const parts = []
  if (verifiedKeys.length > 0) parts.push(`${verifiedKeys.length} 个可识别`)
  if (anomalousKeys.length > 0) parts.push(`${anomalousKeys.length} 项局部异常`)
  const orphanNote = orphanLines.length > 0 ? `；${orphanLines.length} 行无法解释（第 ${orphanLines.join('、')} 行）` : ''
  const scopeNote = isProject ? '' : '；仅规范侧可见，执行侧未确认'
  const cfgUnknowns = []
  if (anomalousKeys.length > 0) cfgUnknowns.push(`${anomalousKeys.length} 项注册条目存在局部解析异常，不作为已核验可用项`)
  if (orphanLines.length > 0) cfgUnknowns.push(`${orphanLines.length} 行注册内容无法解释，未计入可识别条目`)
  if (!isProject) cfgUnknowns.push('执行侧（项目根）未配置 local.yaml，以上条目未经执行侧确认')
  facts.push({
    ...base,
    observation: `${srcLabel}关联仓注册：${parts.join('，')}${orphanNote}${scopeNote}`,
    source: src,
    unknowns: cfgUnknowns,
    status: isProject ? 'project-registered' : 'spec-only',
  })

  for (const key of registry.keys()) {
    const entrySrc = `${srcBase}#repos.${key}`
    if (anomalyByKey.has(key)) {
      const reasons = [...new Set(anomalyByKey.get(key).map((d) => ANOMALY_REASON_TEXT[d.reason] || '无法解析'))]
      const lines = anomalyByKey.get(key).map((d) => d.line).filter((x) => x != null)
      facts.push({
        capability: 'cross-repo-entry',
        subject: key,
        observation: `注册条目异常（${reasons.join('、')}${lines.length ? `，第 ${lines.join('、')} 行` : ''}），不作为已核验可用项`,
        source: entrySrc,
        observedAt,
        unknowns: [`该条目${reasons.join('、')}，取值不确定`, '未做目录检查（非明确注册项）'],
        status: 'anomaly',
        anomalyReasons: [...anomalyByKey.get(key).map((d) => d.reason)],
      })
      continue
    }
    if (!isProject) {
      // 仅规范侧可见：只报名字，不解析、不探测路径
      facts.push({
        capability: 'cross-repo-entry',
        subject: key,
        observation: '仅规范侧可见，执行侧未确认',
        source: entrySrc,
        observedAt,
        unknowns: ['执行侧项目未配置该仓，路径未解析、目录状态未核验', '不得作为已核验跨仓注册使用'],
        status: 'spec-only',
      })
      continue
    }
    // 项目侧明确注册项：只读目录元数据检查
    const rawPath = registry.get(key)
    const absPath = isAbsolute(rawPath) ? rawPath : resolve(cwd, rawPath)
    const probe = probeDirectory(absPath, fsStat)
    const obsByState = {
      visible: '已注册，目录可见',
      missing: '已注册，路径缺失',
      'not-directory': '已注册，非目录',
      unknown: '已注册，权限未知',
    }
    const unknowns = ['写权限未核验（只读观察，不试写）']
    if (probe.state === 'visible') unknowns.push('仓库内容有效性与当前任务可执行性未核验')
    if (probe.state === 'missing') unknowns.push('注册路径当前不存在（可能未克隆或路径失效）')
    if (probe.state === 'not-directory') unknowns.push('注册路径不是目录，无法作为仓根')
    if (probe.state === 'unknown') unknowns.push('目录访问权限未核验（元数据读取失败）')
    facts.push({
      capability: 'cross-repo-entry',
      subject: key,
      observation: obsByState[probe.state],
      source: entrySrc,
      observedAt,
      unknowns,
      status: 'registered',
      pathState: probe.state,
    })
  }
  // 诊断点名但未入 Map 的键（如缺路径的块式条目）也要有独立异常事实——不静默丢弃
  for (const key of anomalyByKey.keys()) {
    if (registry.has(key)) continue
    const reasons = [...new Set(anomalyByKey.get(key).map((d) => ANOMALY_REASON_TEXT[d.reason] || '无法解析'))]
    const lines = anomalyByKey.get(key).map((d) => d.line).filter((x) => x != null)
    facts.push({
      capability: 'cross-repo-entry',
      subject: key,
      observation: `注册条目异常（${reasons.join('、')}${lines.length ? `，第 ${lines.join('、')} 行` : ''}），不作为已核验可用项`,
      source: `${srcBase}#repos.${key}`,
      observedAt,
      unknowns: [`该条目${reasons.join('、')}，取值不确定`, '未做目录检查（非明确注册项）'],
      status: 'anomaly',
      anomalyReasons: [...anomalyByKey.get(key).map((d) => d.reason)],
    })
  }
  return facts
}

/** 只读目录元数据检查：目录可见 / 路径缺失 / 非目录 / 权限未知。不试写、不建目录。 */
function probeDirectory(absPath, fsStat) {
  let st
  try {
    st = fsStat(absPath)
  } catch (err) {
    const code = err?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { state: 'missing' }
    return { state: 'unknown' }
  }
  if (st && typeof st.isDirectory === 'function' && st.isDirectory()) return { state: 'visible' }
  return { state: 'not-directory' }
}

/**
 * 注册事实的结构化摘要（供 flow 跨仓提示与子包 B 消费，免解析中文 observation）。
 * verifiedKeys 保持 registry 声明顺序；spec-only 与异常项分列，绝不混入 verifiedKeys。
 * @param {Fact[]} facts
 * @returns {{ state: string, verifiedKeys: string[], anomalousKeys: string[], specOnlyKeys: string[] }}
 */
export function summarizeRegisteredRepos(facts) {
  const cfg = (facts || []).find((f) => f.capability === 'cross-repo-registry')
  const entries = (facts || []).filter((f) => f.capability === 'cross-repo-entry')
  const verifiedKeys = entries.filter((f) => f.status === 'registered').map((f) => f.subject)
  const anomalousKeys = entries.filter((f) => f.status === 'anomaly').map((f) => f.subject)
  const specOnlyKeys = entries.filter((f) => f.status === 'spec-only').map((f) => f.subject)
  return { state: cfg?.status || 'unknown', verifiedKeys, anomalousKeys, specOnlyKeys }
}

/**
 * 事实 → 提示文本（同输入同文本）。隐藏绝对路径与原始错误（Fact 本身不携带）；全部字段过
 * 控制字符清洗；注册仓超过 maxRepos 按稳定字典序摘要并注明省略数量与来源。
 * @param {Fact[]} facts
 * @param {{ maxRepos?: number }} [opts]
 * @returns {string}
 */
export function renderFacts(facts, opts = {}) {
  const maxRepos = Number.isInteger(opts.maxRepos) && opts.maxRepos > 0 ? opts.maxRepos : DEFAULT_MAX_REPOS
  const list = Array.isArray(facts) ? facts : []
  const observedAt = sanitizeText(list[0]?.observedAt) || ''
  const tool = list.find((f) => f.capability === 'cross-repo-task')
  const cfg = list.find((f) => f.capability === 'cross-repo-registry')
  const entries = list.filter((f) => f.capability === 'cross-repo-entry')
  const lines = []
  lines.push(`🔎 运行时能力事实（只读观察${observedAt ? ` · ${observedAt}` : ''}；缺证据处标未知，不以配置缺失推断工具不支持）：`)
  if (tool) {
    lines.push(`- 工具能力：${sanitizeText(tool.observation)}。依据：${sanitizeText(tool.source)}。`)
  }
  if (cfg) {
    const src = sanitizeText(cfg.source).replace(/#repos.*$/, '')
    lines.push(`- 项目配置：${sanitizeText(cfg.observation)}（来源：${src === 'spec-base:local.yaml' ? '规范侧 local.yaml' : src}）。`)
  }

  const registered = entries.filter((f) => f.status === 'registered')
  const anomalies = entries.filter((f) => f.status === 'anomaly')
  const specOnly = entries.filter((f) => f.status === 'spec-only')
  if (registered.length > 0) {
    const sorted = [...registered].sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0))
    const shown = sorted.slice(0, maxRepos)
    const omitted = sorted.length - shown.length
    const renderOne = (f) => {
      const stateText = sanitizeText(f.observation).replace(/^已注册，/, '')
      const writeUnknown = (f.unknowns || []).some((u) => String(u).includes('写权限未核验'))
      return `${sanitizeText(f.subject)} 已注册，${stateText}${writeUnknown ? '，写权限未核验' : ''}`
    }
    const body = shown.map(renderOne).join('；')
    const srcRel = sanitizeText(registered[0].source).replace(/#repos\..*$/, '')
    lines.push(omitted > 0
      ? `- 注册仓（${sorted.length} 个，按字典序展示前 ${shown.length} 个，省略 ${omitted} 项；来源：${srcRel}#repos）：${body}。`
      : `- 注册仓（${sorted.length} 个；来源：${srcRel}#repos）：${body}。`)
  }
  if (anomalies.length > 0) {
    const items = [...anomalies].sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0))
      .map((f) => `${sanitizeText(f.subject)}（${sanitizeText(f.observation).replace(/^注册条目异常（/, '').replace(/），不作为已核验可用项$/, '')}）`)
    lines.push(`- 局部异常（不作为已核验可用项）：${items.join('；')}。`)
  }
  if (specOnly.length > 0) {
    const names = [...specOnly].sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0)).map((f) => sanitizeText(f.subject))
    lines.push(`- 仅规范侧可见的关联仓名（执行侧未确认，路径未探测，不得作为已核验注册）：${names.join('、')}。`)
  }

  // 未核验条件汇总：去重后稳定输出（未核验与明确失败可区分——失败走上面的配置/异常行；
  // 异常条目的原因已在「局部异常」行逐项表达，此处不重复罗列）
  const unknownSet = []
  for (const f of list) {
    if (f.status === 'anomaly') continue
    for (const u of (f.unknowns || [])) {
      const t = sanitizeText(u)
      if (t && !unknownSet.includes(t)) unknownSet.push(t)
    }
  }
  if (unknownSet.length > 0) lines.push(`- 未核验条件：${unknownSet.join('；')}。`)
  return lines.join('\n')
}

/**
 * @typedef {object} Fact
 * @property {'cross-repo-task'|'cross-repo-registry'|'cross-repo-entry'} capability
 * @property {string} subject 工具（'tool'）/ 项目（'project'）/ 仓键
 * @property {string} observation 受控中文观察文本（不含绝对路径、原始错误与配置原文）
 * @property {string} source 相对配置位置（.sillyspec/local.yaml#repos[.key]）或支撑能力的实现文件
 * @property {string} observedAt 本次读取时间（ISO）
 * @property {string[]} unknowns 不能下结论的原因
 * @property {string} [status] supported|project-registered|empty|unconfigured|unreadable|suspicious|spec-only|registered|anomaly
 * @property {'visible'|'missing'|'not-directory'|'unknown'} [pathState] 注册项目录元数据状态
 * @property {string[]} [anomalyReasons] 异常条目的诊断原因码
 */
