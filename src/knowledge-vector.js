/**
 * knowledge-vector.js — 平台向量召回层（CLI 侧，2026-09-29-knowledge-vector-recall）
 *
 * 检索四层（2026-10-08-knowledge-graph 起）：路由 tag 命中 →（零命中）平台向量召回（本模块，
 * 已连接平台时）→ scope 遍历召回（knowledge-graph.js，scopeFiles 在场时）→ 本地词片复现窗口
 * （knowledge-match.js fallbackByQueryShingles）→ 空。
 *
 * 原则（用户裁决 2026-09-29）：平台只做语义召回——返回「哪个文件哪个条目」的候选
 * （spec_path＋anchor＋score）；条目 status/deathPath/回显资格等全部策略面在本地解析
 * （本地文件是真相源，向量结果不携带策略语义）。CLI 本地零模型约束不变。
 *
 * 端点契约（SillyHub 侧实现规格，测试夹具按此 mock）：
 *   POST {platform.url}/api/spec/knowledge/vector-search
 *   Headers: Authorization: Bearer <token>; Content-Type: application/json
 *   Body:    { "query": "<检索文本>", "limit": 10 }
 *   200 →    { "ok": true, "results": [
 *              { "spec_path": "knowledge/decisions/unmapped.md", "anchor": "D-001@v1",
 *                "change": "2026-09-26-thin-agent-tasks", "score": 0.83 } ] }
 *   anchor = 决策条目 id（## D-xxx@vN）；change = 条目「变更：」字段——同号条目跨变更常见
 *   （runtime.md 七个 D-001@v1 先例），change 在场时消歧；缺省时同号条目全量带回（候选诚实）。
 *   epoch 注记（2026-10-14-decision-global-id-epoch）：新蒸馏条目 anchor 为全局号形态
 *   D-<域>-NNN@vN——等值匹配语义不变；平台重建索引窗口内向量召回对新形态条目降级
 *   （本地词面回退不受影响），重索引后恢复。
 *
 * 降级纪律：任何失败（未连接/开关关闭/网络/404/5xx/超时/响应形态不符）静默降级本地层
 * ——检索是 advisory 面且高频（每方案步 --done），失败刷屏即狼来了；debug 排障可设
 * SILLYSPEC_KNOWLEDGE_VECTOR_DEBUG=1 打单行stderr。
 *
 * 开关契约（2026-10-15-vector-capability-autodetect 终态；前身 vector-gate-tighten 缺省关是
 * 「端点不存在+无发现机制」时代的正确补丁，平台端点落地后 auto 成为诚实缺省）：
 * 缺省（未写键/auto）跟随平台能力自动探测——能力缓存 .runtime/vector-capability.json
 * （404→unavailable 重试窗 1h 内跳过；成功→available；按平台 URL 匹配；跨进程持久），
 * 平台部署端点后最迟 1h 全仓自动启用，消费仓零配置。local.yaml on=强制开跳过探测、
 * off=强制关（用户逃生阀）；env SILLYSPEC_KNOWLEDGE_VECTOR 同语义强制。
 * 404 另有进程级死信短路（端点死信不再空转探测）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { runtimeStatePath } from './runtime-paths.js'
import { join, dirname } from 'path'
import { readPlatformConfig } from './sync.js'
import { matchByRouting, fallbackByQueryShingles, fallbackByBodyShingles, parseDecisionEntries, isParkingFile, resultChannel } from './knowledge-match.js'

export { resultChannel }

/** 向量召回 HTTP 预算（ms）。缺省 5000 覆盖平台 embedding worker 冷启 1~3s + 查询嵌入
 *  （2026-11-04-knowledge-vector-async-refresh 平台侧修复的配套议题——旧缺省 3000 在
 *  worker 闲置自灭后的首查必超时白降级一次）；env SILLYSPEC_KNOWLEDGE_VECTOR_TIMEOUT_MS
 *  正整数覆盖，非法值回落缺省（2026-11-05-knowledge-search-observability FR-01）。 */
const VECTOR_TIMEOUT_MS_DEFAULT = 5000

export function resolveVectorTimeoutMs(env = process.env) {
  const raw = Number(env.SILLYSPEC_KNOWLEDGE_VECTOR_TIMEOUT_MS)
  return Number.isFinite(raw) && Number.isInteger(raw) && raw > 0 ? raw : VECTOR_TIMEOUT_MS_DEFAULT
}

const ENDPOINT_PATH = '/api/spec/knowledge/vector-search'
/** 能力缓存重试窗：unavailable 记录 1h 内不再探测（平台部署后最迟 1h 自动启用）。 */
const CAPABILITY_RETRY_MS = 60 * 60 * 1000

// ── 平台能力探测缓存（2026-10-15-vector-capability-autodetect）────────────────
// .runtime/ 已 gitignored 且被 daemon spec 上传排除（UPLOAD_EXCLUDE_TOP_BASE），是仓内
// 机器态的标准落点（knowledge-hits 同款）。写盘全 fail-soft；按平台 URL 匹配（换平台即失效）。

function capabilityCachePath(cwd) {
  return runtimeStatePath(join(cwd, '.sillyspec', '.runtime'), 'vector-capability.json')
}

function readCapabilityCache(cwd) {
  try {
    const obj = JSON.parse(readFileSync(capabilityCachePath(cwd), 'utf-8'))
    const cfg = readPlatformConfig(cwd)
    if (!cfg || !cfg.url) return null
    if (obj.url !== String(cfg.url).replace(/\/+$/, '')) return null // 换平台 → 缓存失效
    if (typeof obj.available !== 'boolean' || typeof obj.probedAt !== 'number') return null
    return { available: obj.available, probedAt: obj.probedAt }
  } catch { /* 无缓存/坏 JSON = 未探测 */ }
  return null
}

function writeCapabilityCache(cwd, platformUrl, available) {
  try {
    const p = capabilityCachePath(cwd)
    const cur = readCapabilityCache(cwd)
    if (cur && cur.available === available && Date.now() - cur.probedAt < CAPABILITY_RETRY_MS) return // 值未变且未过期：零写盘
    const dir = join(p, '..')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(p, JSON.stringify({ url: platformUrl, available, probedAt: Date.now() }), 'utf-8')
  } catch { /* 缓存写失败不影响检索本体（fail-soft） */ }
}

/** local.yaml knowledge.vector_search 开关（行级扫描 knowledge: 段下 vector_search 值；
 *  未写键/无 yaml → null=未表态——2026-10-15-vector-gate-tighten 起缺省关，显式落盘才启用）。 */
function vectorSwitchFromLocalYaml(cwd) {
  try {
    const lines = readFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'utf-8').split(/\r?\n/)
    let inKnowledge = false
    for (const line of lines) {
      const top = line.match(/^([A-Za-z_][\w-]*):\s*$/)
      if (top) { inKnowledge = top[1] === 'knowledge'; continue }
      if (!inKnowledge) continue
      const kv = line.match(/^\s+vector_search\s*:\s*(\S+)/)
      if (kv) return kv[1].toLowerCase()
    }
  } catch { /* 无 local.yaml = 未表态 */ }
  return null
}

/**
 * 向量层开关（2026-10-15-vector-capability-autodetect 终态契约；前身 2026-10-15-vector-gate-tighten
 * 缺省关是「端点不存在+无发现机制」时代的正确补丁，端点落地后 auto 成为诚实缺省）：
 *   env SILLYSPEC_KNOWLEDGE_VECTOR=on|auto → 强制启用；off（其他值保守视为 off）→ 强制关；
 *   local.yaml knowledge.vector_search: on → 强制启用；off → 强制关（用户显式逃生阀）；
 *   auto/未写键 → **跟随平台能力自动探测**：读能力缓存（.runtime/vector-capability.json，
 *   {url,available,probedAt}）——unavailable 未过重试窗（1h）=关，否则乐观试（探测结果由
 *   platformVectorRecall 落缓存，404→unavailable / 成功→available；跨进程持久）。
 * 「端点部署本身就是开关」——平台部署后最迟 1h 内全仓自动启用，消费仓零配置。
 */
function vectorEnabled(cwd) {
  const env = String(process.env.SILLYSPEC_KNOWLEDGE_VECTOR || '').toLowerCase()
  if (env === 'on' || env === 'auto') return true
  if (env) return false
  const sw = vectorSwitchFromLocalYaml(cwd)
  if (sw === 'off') return false
  if (sw === 'on') return true
  // absent/auto → 能力缓存判定（无平台配置=没得探测=关）
  if (!readPlatformConfig(cwd)) return false
  const cap = readCapabilityCache(cwd)
  if (cap && !cap.available && Date.now() - cap.probedAt < CAPABILITY_RETRY_MS) return false
  return true
}

/**
 * 向量能力提示（2026-10-15-vector-capability-autodetect 语义随迁；前身 vector-switch-discoverability
 * 的「未开请配置」提示随缺省 auto 退役——auto 模式下没有可执行配置，提示转为信息性）：
 * 仅当 auto 模式（无显式键/键=auto）且能力缓存记 unavailable 时给一行信息——「平台部署后
 * 自动启用，无需本仓配置」。强制关（yaml off/env off=用户显式选择）与已启用 → ''（零噪音）。
 * 平台未连接 → ''。
 */
export function vectorSwitchHint(cwd) {
  if (!readPlatformConfig(cwd)) return ''
  if (vectorEnabled(cwd)) return ''
  const cap = readCapabilityCache(cwd)
  if (cap && !cap.available) {
    return `ℹ️ 平台向量语义检索未就绪（自动探测缓存生效中）——平台部署 vector-search 端点后最迟 1 小时内本仓自动启用，无需配置`
  }
  return ''
}

/** 404 死信端点（进程级，按平台 URL 记）：端点未实现=今天真实平台状态，标记后本进程不再
 *  对同 URL 空转探测（CLI 短进程生命周期天然重置；测试各用独立端口互不污染）。 */
const vectorDeadEndpoints = new Set()

/**
 * 平台向量召回（纯 HTTP 层）。未连接/失败/形态不符 → null（调用方降级）。
 * @returns {Promise<{results: Array<{spec_path: string, anchor: string, score: number}>}|null>}
 */
export async function platformVectorRecall({ cwd, query, limit = 10, timeoutMs = resolveVectorTimeoutMs() }) {
  const cfg = readPlatformConfig(cwd)
  if (!cfg || !cfg.url || !cfg.token) return null
  const base = String(cfg.url).replace(/\/+$/, '')
  if (vectorDeadEndpoints.has(base)) return null
  const q = String(query || '').trim().slice(0, 4000)
  if (!q) return null
  try {
    const res = await fetch(`${base}${ENDPOINT_PATH}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, limit }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) {
      if (res.status === 404) {
        vectorDeadEndpoints.add(base) // 端点未实现——本进程短路后续探测
        writeCapabilityCache(cwd, base, false) // 跨进程持久：重试窗内不再探测（平台部署后自动启用）
      }
      if (process.env.SILLYSPEC_KNOWLEDGE_VECTOR_DEBUG) console.error(`[knowledge-vector] ${res.status} ${ENDPOINT_PATH}——降级本地`)
      return null
    }
    writeCapabilityCache(cwd, base, true) // 端点在场——缓存 available（后续进程零探测直用）
    const body = await res.json().catch(() => null)
    const results = body && Array.isArray(body.results)
      ? body.results.filter((r) => r && typeof r.spec_path === 'string' && typeof r.anchor === 'string')
      : []
    return results.length > 0 ? { results } : null
  } catch {
    if (process.env.SILLYSPEC_KNOWLEDGE_VECTOR_DEBUG) console.error(`[knowledge-vector] 请求失败/超时——降级本地`)
    return null
  }
}

/** 层级中文标签（2026-12-03-knowledge-layering FR-02）。 */
export function layerLabel(layer) {
  if (layer === 'global') return '通用层'
  if (layer === 'project') return '项目层'
  if (layer === 'workspace') return '工作区层'
  return ''
}

/** 从 spec_path 推断层级（仅用于带 shared/<层>/knowledge/ 前缀的跨层路径）。 */
function inferLayerFromSpecPath(specPath) {
  const norm = String(specPath || '').replace(/\\/g, '/')
  const m = norm.match(/(?:^|\/)shared\/(project|global)\/knowledge\//i)
  return m ? m[1].toLowerCase() : null
}

/** spec_path（knowledge/decisions/x.md）→ INDEX 相对 file（decisions/x.md）。 */
function specPathToFile(specPath) {
  return String(specPath).replace(/\\/g, '/').replace(/^knowledge\//, '')
}

/** 平台候选 → matchKnowledge 同构结果（策略面全本地解析）。导出供测试（FR-01 停车场
 *  候选丢弃断言；策略面全在本地解析的契约不变；2026-12-03-knowledge-layering 放宽带 layer
 *  与 shared/<层>/knowledge/ 跨层结果的前缀过滤并保留来源层标注，无 layer 零回归）。 */
export function buildResultFromPlatform(indexDir, pvResults) {
  const byFile = new Map()
  const layeredItems = []
  for (const r of pvResults) {
    const explicitLayer = typeof r.layer === 'string' && r.layer.trim() ? r.layer.trim().toLowerCase() : null
    const inferredLayer = inferLayerFromSpecPath(r.spec_path)
    const effectiveLayer = explicitLayer || inferredLayer
    const isCrossLayer = Boolean(effectiveLayer && effectiveLayer !== 'workspace') || Boolean(inferredLayer)

    if (isCrossLayer) {
      layeredItems.push({ ...r, _layer: effectiveLayer || 'project' })
      continue
    }

    const file = specPathToFile(r.spec_path)
    if (!file.startsWith('decisions/')) continue
    if (isParkingFile(file)) continue // 停车场候选丢弃（FR-01）——平台向量语料含 unmapped，策略面本地滤
    if (!byFile.has(file)) byFile.set(file, [])
    byFile.get(file).push(explicitLayer ? { ...r, _layer: explicitLayer } : r)
  }
  if (byFile.size === 0 && layeredItems.length === 0) return null
  const all = byFile.size > 0 ? parseDecisionEntries(indexDir) : []
  const entries = []
  const decisionHits = []
  for (const [file, rs] of byFile) {
    const wanted = new Set(rs.map((r) => r.anchor))
    const fileEntries = all.filter((h) => h.file === file && wanted.has(h.id))
    if (fileEntries.length === 0) continue
    for (const r of rs) {
      // 同号消歧：change 在场取精确条目；缺省同号全量带回（跨变更同号是已知形态）
      const matched = r.change
        ? fileEntries.filter((e) => e.id === r.anchor && e.change === r.change)
        : fileEntries.filter((e) => e.id === r.anchor)
      for (const h of matched.length > 0 ? matched : []) {
        decisionHits.push({
          ...h,
          score: typeof r.score === 'number' ? r.score : 1,
          ...(r._layer ? { layer: r._layer } : {}),
        })
      }
    }
    const entryLayer = rs.find((r) => r._layer)?._layer
    const tag = entryLayer ? `[${layerLabel(entryLayer)}] ` : ''
    entries.push({
      category: 'Decisions',
      keywords: ['vector'],
      file,
      anchor: rs[0].anchor,
      display: `${tag}${file}（平台向量召回）`,
      ...(entryLayer ? { layer: entryLayer } : {}),
      // search 面真实分透出（FR-03）：该文件命中的最高余弦分——buildSearchMatches
      // 对 vector 通道用它替代 keywords∩query 计数（原先恒 0 是错值不只是缺值）
      vectorScore: Math.max(...rs.map((r) => (typeof r.score === 'number' ? r.score : 1))),
    })
  }
  for (const r of layeredItems) {
    const normPath = String(r.spec_path).replace(/\\/g, '/')
    const lbl = layerLabel(r._layer)
    const score = typeof r.score === 'number' ? r.score : 1
    entries.push({
      category: 'Layered',
      keywords: ['vector'],
      file: normPath,
      anchor: r.anchor,
      display: `${lbl ? `[${lbl}] ` : ''}${r.anchor || normPath}（平台向量召回）`,
      layer: r._layer,
      vectorScore: score,
    })
    decisionHits.push({
      id: r.anchor || normPath,
      file: normPath,
      title: r.anchor || normPath,
      status: 'implemented',
      change: r.change || '',
      score,
      layer: r._layer,
    })
  }
  if (decisionHits.length === 0) return null
  // 跨文件同键去重（FR-02，2026-11-05-knowledge-search-observability）：epoch 迁移/蒸馏
  // fanout 遗留同 (id, change) 条目在多个域文件存副本（实测 798 条中 104 重复槽位，top10
  // 曾被 5 条副本挤占）——键含 change||''（无 change 的同号跨变更是诚实形态不误并），保分高
  const byKey = new Map()
  for (const h of decisionHits) {
    const key = `${h.id}\u0000${h.change || ''}`
    const cur = byKey.get(key)
    if (!cur || h.score > cur.score) byKey.set(key, h)
  }
  decisionHits.length = 0
  decisionHits.push(...byKey.values())
  decisionHits.sort((a, b) =>
    (b.score - a.score) ||
    (((b.status === 'rejected' || b.deathPath) ? 1 : 0) - ((a.status === 'rejected' || a.deathPath) ? 1 : 0))
  )
  // 缺 change 的同号锚点全量带回可放大（unmapped 实测 65 个 D-001@v1）——score 序封顶 20
  if (decisionHits.length > 20) decisionHits.length = 20
  return {
    matched: true,
    entries: entries.slice(0, 3),
    report: `Status: platform-vector matched (${decisionHits.length} entries)`,
    json: {
      matched: true, entry_count: Math.min(entries.length, 3), vector: true,
      entries: entries.slice(0, 3).map((e) => ({
        file: e.file,
        anchor: e.anchor,
        keywords: e.keywords,
        category: e.category,
        ...(e.layer ? { layer: e.layer } : {}),
      })),
    },
    decisionHits,
  }
}

/**
 * base（路由/向量结果）+ scopeFiles → 融合结果（2026-11-02-knowledge-engine-tail FR-01）。
 * 路由命中与向量命中两条路径共用本实现（消除「同一 early-return 病只修一半」）：
 * scopeFiles 经 graphPathCandidates 规整；scope 构建/遍历失败返回 base 原对象（fail-soft）。
 */
async function fuseBaseWithScope(base, indexDir, scopeFiles, graphOpts = {}) {
  if (!base || !base.matched) return base
  const raw = Array.isArray(scopeFiles) ? scopeFiles.filter(Boolean) : []
  if (raw.length === 0) return base
  try {
    const { graphPathCandidates, getKnowledgeGraph, scopeRecall, fuseScopeRecall } = await import('./knowledge-graph.js')
    const files = graphPathCandidates(raw)
    if (files.length === 0) return base
    const specRoot = String(indexDir).replace(/[\\/]knowledge[\\/]?$/, '')
    const graph = getKnowledgeGraph(specRoot, graphOpts)
    if (!graph) return base // 2026-12-31-flow-start-knowledge-perf：图谱冷/超预算降级跳过 scope 融合（已留痕）
    return fuseScopeRecall(base, scopeRecall(graph, files)) || base
  } catch { return base }
}

/**
 * 路由命中结果的正文词片并联融合（2026-11-06-knowledge-body-recall FR-02）：弱命中不短路
 * 的根因修复——路由命中（哪怕泛词 tag 撞词的弱命中）此前直接 return，正文写了相关词的普通
 * 知识文件段落永久不可见。body 兜底命中按 `file#anchor` 键去重后**追加**顶层 entries 尾部
 * （路由命中原序不动；`json.entries` 不同步——全仓零消费点，仅在 json 面挂 bodyFallback 判
 * 定键）；本路径零网络（「路由命中零网络」契约保持）。fail-soft：body 兜底异常原样返回 base。
 */
function fuseRoutingWithBodyFallback(base, indexDir, taskContext) {
  try {
    const body = fallbackByBodyShingles(indexDir, taskContext)
    if (!body) return base
    const seen = new Set(base.entries.map((e) => `${String(e.file || '').replace(/\\/g, '/')}#${e.anchor || ''}`))
    const additions = body.entries.filter((e) => {
      const key = `${String(e.file || '').replace(/\\/g, '/')}#${e.anchor || ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (additions.length === 0) return base
    base.entries = [...base.entries, ...additions]
    base.json = { ...(base.json || {}), bodyFallback: true }
    return base
  } catch { return base }
}

/**
 * 异步三层检索入口（四消费方使用：flow 注入段／complete 门／prompt {DECISION_HITS}／
 * knowledge search CLI）：路由 → 平台向量（已连接且开关开）→ scope 遍历 → 本地词片 → 空。
 * opts.cwd = 仓根（平台配置与 local.yaml 定位用）；缺省由 indexDir 上推两级。
 * opts.scopeFiles（2026-10-08-knowledge-graph，FR-04 承接 FR-cli-entry-234）：变更触碰文件集
 * ——机器算的图查询键（D-004：flow 注入段传 touched、complete 门传 decisions.md 锚点提取）。
 * 缺省/空数组 → 遍历层整体跳过，行为与不携带该参数的旧行为逐字段一致（回归钉死）。
 */
export async function matchKnowledgeHybrid(indexDir, taskContext, opts = {}) {
  const r = matchByRouting(indexDir, taskContext, opts)
  const scopeFiles = Array.isArray(opts.scopeFiles) ? opts.scopeFiles.filter(Boolean) : []
  if (r.matched) {
    // 融合（2026-11-02-knowledge-fusion）：路由命中后仍跑 scope——热文件触达的 rejected/手工条目
    // 原先被 early-return 永久遮住。只追加 scopeDecisionHits/scopeEntries（不重排路由结果）；
    // scope 构建失败原样返回路由结果；仍不跑平台向量（路由命中零网络）。
    // 正文词片并联（2026-11-06-knowledge-body-recall FR-02）：同一 early-return 也遮正文——
    // body 兜底先行并联（零网络），scope 融合照旧。
    return fuseBaseWithScope(fuseRoutingWithBodyFallback(r, indexDir, taskContext), indexDir, scopeFiles, opts.graphOpts)
  }
  const cwd = opts.cwd || dirname(dirname(String(indexDir)))
  if (vectorEnabled(cwd)) {
    const pv = await platformVectorRecall({ cwd, query: taskContext, limit: opts.limit || 10 })
    const built = pv ? buildResultFromPlatform(indexDir, pv.results) : null
    // 向量命中路径同样融合（FR-01 对称性）：平台向量自动探测开启、词面弱、路由零命中时，
    // scope 增量不应因向量 early-return 丢失。
    if (built) return fuseBaseWithScope(built, indexDir, scopeFiles, opts.graphOpts)
  }
  // scope 遍历层（第三层）：只在 scope 非空且向量零命中后接管；fail-soft（图构建异常静默降级词片）
  if (scopeFiles.length > 0) {
    try {
      const { getKnowledgeGraph, scopeRecall, buildScopeRecallResult } = await import('./knowledge-graph.js')
      const specRoot = String(indexDir).replace(/[\\/]knowledge[\\/]?$/, '')
      const graph = getKnowledgeGraph(specRoot, opts.graphOpts)
      if (graph) {
        const built = buildScopeRecallResult(scopeRecall(graph, scopeFiles))
        if (built) return built
      }
    } catch { /* 图构建 fail-soft——降级词片层 */ }
  }
  const fb = fallbackByQueryShingles(indexDir, taskContext)
  // 零命中链末端补跑（FR-01）：decisions 词片回退优先，无果时普通文件正文兜底接管
  return fb || fallbackByBodyShingles(indexDir, taskContext) || r
}
