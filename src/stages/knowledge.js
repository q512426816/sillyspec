/**
 * knowledge.js — agent-safe knowledge 管理命令
 *
 * 设计原则：
 * - 所有输出为 JSON（--json 是默认行为，不需要显式传）
 * - agent 可安全调用，不打开编辑器，不直接覆盖人工区
 * - 失败有明确错误码
 *
 * 子命令：
 *   search   — 关键词搜索知识库
 *   inspect  — 读取单条知识详情
 *   validate — 校验知识库完整性
 *   refresh  — 从 scan 文档刷新自动知识（仅写 generated/）
 *   propose  — 提议新知识（写入 proposed/）
 *   classify — 归类 uncategorized 条目到目标知识文件（动态 import src/knowledge-classify.js，task-02 交付）
 *   stats    — 命中矩阵聚合与死重对照（动态 import src/knowledge-stats.js，task-05 交付）
 */

import { existsSync, readFileSync, readdirSync, mkdirSync, statSync } from 'fs'
import { join, basename, dirname } from 'path'
import { writeAtomicSync } from '../fs-atomic.js'
import { parseKnowledgeIndex, keywordMatchesContext, normalizeAnchorForCompare, matchByRouting } from '../knowledge-match.js'
import { matchKnowledgeHybrid, resultChannel } from '../knowledge-vector.js'

// ── 工具函数 ──

function resolveKnowledgeDir(dir, specDir) {
  const base = specDir || join(dir, '.sillyspec')
  return join(base, 'knowledge')
}

/**
 * 显式 --spec-dir 悬空校验（2026-12-03-knowledge-layering FR-01）：
 * 指向 shared/<层>/ 子树时若目录不存在，禁止静默 mkdir 孤儿树，必须 fail-loud。
 */
function validateExplicitSpecDir(opts) {
  if (opts && opts.specDir && !existsSync(opts.specDir)) {
    output(false, {}, { code: 'spec_dir_missing', path: opts.specDir })
    return false
  }
  return true
}

function output(ok, data, error) {
  const result = { ok, ...data }
  if (error) result.error = error
  console.log(JSON.stringify(result, null, 2))
}

/**
 * 从文件路径生成知识 ID
 * knowledge/conventions.md → conventions
 * knowledge/generated/patterns.md → generated/patterns
 */
function pathToId(basePath, knowledgeDir) {
  let rel = basePath
  if (rel.startsWith(knowledgeDir + '/')) rel = rel.slice(knowledgeDir.length + 1)
  if (rel.endsWith('.md')) rel = rel.slice(0, -3)
  return rel
}

/**
 * 从知识条目提取摘要（取第一段非空非标题文本）
 */
function extractSummary(content, maxLen = 120) {
  const lines = content.split('\n')
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('#')) continue
    if (trimmed.startsWith('---')) continue
    if (trimmed.startsWith('author:') || trimmed.startsWith('created_at:')) continue
    if (trimmed.startsWith('>')) continue
    if (trimmed.startsWith('<!--')) continue
    return trimmed.slice(0, maxLen) + (trimmed.length > maxLen ? '...' : '')
  }
  return ''
}

/**
 * 提取文件标题（第一个 # 标题）
 */
function extractTitle(content) {
  const match = content.match(/^#\s+(.+)$/m)
  return match ? match[1].trim() : ''
}

// ── search ──

// 位置参数取词（2026-11-04-knowledge-search-positional）：--query 缺失时取首个非 flag
// 且非 flag 值的 token 作查询词（AGENTS.md 模板形态 search "<关键词>"）。跳过 '--' 开头
// token 与 --limit 的值 token——防 ['--limit','2'] 的 '2' 被误拾；flag 字面量永不入查询词
// （flag-as-value 坑语义保持：--query 后跟 flag 仍按缺参，不从残参里捡词）。
function positionalQuery(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--limit') { i += 1; continue }
    if (a.startsWith('--')) continue
    return a
  }
  return ''
}

export async function cmdSearch(dir, args, opts = {}) {
  const knowledgeDir = resolveKnowledgeDir(dir, opts.specDir)
  // flag-as-value 防护（坑 knowledge-flag-as-value）：值以 '--' 开头视为漏传（只读命令，
  // 按缺参处理落入既有 required 校验/默认值，不静默拿 flag 字面量当查询词）
  const queryIdx = args.indexOf('--query')
  const queryRaw = queryIdx >= 0 ? args[queryIdx + 1] : ''
  // --query 优先（显式压过位置推断）；缺失时回退位置参数形态
  const query = (queryRaw && !queryRaw.startsWith('--') ? queryRaw : '') || positionalQuery(args)
  const limitIdx = args.indexOf('--limit')
  const limitRaw = limitIdx >= 0 ? args[limitIdx + 1] : ''
  const parsedLimit = limitRaw && !limitRaw.startsWith('--') ? parseInt(limitRaw, 10) : NaN
  const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? parsedLimit : 10

  if (!query) {
    output(false, {}, '--query is required')
    return
  }

  if (!existsSync(knowledgeDir)) {
    output(false, {}, { code: 'knowledge_dir_missing', path: knowledgeDir })
    return
  }

  // 已修复条目显式包含（FR-03，2026-11-02-knowledge-rank-denoise）——默认排除
  const includeResolved = args.includes('--include-resolved')

  // 复用 knowledge-match 引擎（三层 hybrid：路由→平台向量→本地词片，2026-09-29-knowledge-vector-recall）
  const result = await matchKnowledgeHybrid(knowledgeDir, query, { cwd: dir, includeResolved })

  // 本地词面叠加 shared/{global,project}/knowledge（2026-12-03-knowledge-layering FR-05；
  // 2026-12-04 层根对齐平台契约 shared/<层>/knowledge，原 .layers 骨架从未有真实数据）：
  // 目录缺席即跳过，零回归；在场时将层词面命中附带 layer 标注追加到结果。
  const specBase = opts.specDir || join(dir, '.sillyspec')
  const layersRoot = join(specBase, 'shared')
  const layeredExtraEntries = []
  for (const layerName of ['global', 'project']) {
    const layerKDir = join(layersRoot, layerName, 'knowledge')
    if (!existsSync(layerKDir)) continue
    try {
      const lr = matchByRouting(layerKDir, query, { includeResolved })
      if (lr && lr.matched && Array.isArray(lr.entries)) {
        for (const e of lr.entries) {
          layeredExtraEntries.push({ ...e, layer: layerName, _layerKnowledgeDir: layerKDir })
        }
      }
    } catch { /* 层目录读取 fail-soft */ }
  }
  const mergedResult = layeredExtraEntries.length > 0
    ? {
        ...result,
        matched: true,
        entries: [...(result && Array.isArray(result.entries) ? result.entries : []), ...layeredExtraEntries],
      }
    : result

  // 向量开关发现性提示（2026-10-15-vector-switch-discoverability）：平台已连接+开关未开
  // （缺省关）→ hint 键（vectorSwitchHint 单源，flow 注入零命中行同款文案）；其余空串零输出。
  let vectorHint = ''
  try {
    const { vectorSwitchHint } = await import('../knowledge-vector.js')
    vectorHint = vectorSwitchHint(dir)
  } catch { /* 提示 fail-open */ }

  // 停车场过滤披露（FR-01，2026-10-21-knowledge-tier-denoise）：查询命中过 unmapped 停车场
  // 文件但被检索核心滤除且最终零结果时，披露被滤文件——去噪不丢可见性，人工按需直查。
  const parkingFiltered = !mergedResult.matched && Array.isArray(mergedResult.json && mergedResult.json.parkingFiltered)
    ? mergedResult.json.parkingFiltered : []
  const payload = buildSearchPayload(mergedResult, knowledgeDir, limit, query)

  // search 面遥测（FR-05，2026-11-05-knowledge-search-observability）：显式检索此前零落盘
  // ——查询形态/命中率/通道分布是向量层调优（地板值/词表收录）的唯一数据源。fail-soft：
  // 落盘失败不影响检索输出（R-04 纪律）；stats 按 type 严格过滤，type=search 不进既有视图。
  try {
    const { appendKnowledgeHit } = await import('../knowledge-hits.js')
    appendKnowledgeHit(join(dirname(knowledgeDir), '.runtime'), {
      type: 'search',
      query,
      matched: Boolean(result && result.matched),
      channel: resultChannel(result),
      entry_count: (payload.matches || []).length,
      matchedFiles: (payload.matches || []).map((m) => m.id).slice(0, 12),
    })
  } catch { /* 遥测 fail-soft（R-04） */ }

  output(true, {
    query,
    ...payload,
    ...(vectorHint ? { hint: vectorHint } : {}),
    ...(parkingFiltered.length > 0
      ? { parkingFiltered, parkingNote: `停车场文件已过滤（${parkingFiltered.join('、')}）——按需直查文件` }
      : {}),
  })
}

/**
 * search 面输出载荷（matches + routeHits + 已修复披露）——生产与评测共用单一构造。
 * routeHits 承载 fr/decisions 路由行指针：FR-04 要求 search 消费面不静默丢失 implemented
 * 决策/FR 可见性（entries 已移出路由行，只命中路由行的查询不能返回空 matches 了事）。
 */
export function buildSearchPayload(result, knowledgeDir, limit, query) {
  const matches = result && result.matched ? buildSearchMatches(result, knowledgeDir, limit, query) : []
  const routeHits = ((result && result.routeHits) || []).map(e => ({
    file: e.file,
    anchor: e.anchor || '',
    category: e.category || '',
  }))
  const resolvedFiltered = Array.isArray(result && result.json && result.json.resolvedFiltered)
    ? result.json.resolvedFiltered : []
  return {
    matches,
    ...(routeHits.length > 0
      ? { routeHits, routeNote: '决策/FR 路由命中（专用通道，按需 Read）' }
      : {}),
    ...(resolvedFiltered.length > 0
      ? { resolvedFiltered, resolvedNote: `已修复条目已过滤（${resolvedFiltered.join('、')}）——需查看加 --include-resolved` }
      : {}),
  }
}

/**
 * 检索结果 → search 面展示行（title/summary 增强 + 命中数评分）。
 * 导出为单一源：cmdSearch 与评测适配层（eval/knowledge）共用同一构造。
 * score = tags 中实际命中 query 的标签数（keywordMatchesContext 同一判定）——关键词表长
 * 不再冒充命中数（2026-11-02-knowledge-rank-denoise FR-01）。
 * channel 标明命中通道：routing（INDEX 路由）/ fallback（词片回退）/ vector / scope。
 */
export function buildSearchMatches(result, knowledgeDir, limit, query) {
  const ctx = String(query || '').toLowerCase()
  const channel = resultChannel(result)
  return result.entries.slice(0, limit).map((entry) => {
    const baseDir = entry._layerKnowledgeDir || knowledgeDir
    const filePath = join(baseDir, entry.file)
    let title = entry.display
    let summary = ''

    if (existsSync(filePath)) {
      const content = readFileSync(filePath, 'utf8')
      title = extractTitle(content) || entry.display
      summary = extractSummary(content)
    }

    const tags = entry.keywords
    // 向量通道透出真实余弦分（FR-03，2026-11-05-knowledge-search-observability）：
    // keywords∩query 对 vector 通道恒 0（keywords=['vector'] 非查询词）——错值不只是缺值；
    // vectorScore 由 buildResultFromPlatform 挂文件级最高分。其余通道 score 口径不变。
    const vectorScore = channel === 'vector' && typeof entry.vectorScore === 'number' ? entry.vectorScore : null
    return {
      id: pathToId(entry.file, baseDir),
      path: join('knowledge', entry.file),
      title,
      summary,
      score: vectorScore !== null ? Math.round(vectorScore * 1000) / 1000 : tags.filter((k) => keywordMatchesContext(k, ctx)).length,
      tags,
      channel,
      category: entry.category,
      ...(entry.layer ? { layer: entry.layer } : {}),
    }
  })
}

// ── inspect ──

export async function cmdInspect(dir, args, opts = {}) {
  const knowledgeDir = resolveKnowledgeDir(dir, opts.specDir)
  // flag-as-value 防护同 cmdSearch（坑 knowledge-flag-as-value）
  const idIdx = args.indexOf('--id')
  const idRaw = idIdx >= 0 ? args[idIdx + 1] : ''
  const id = idRaw && !idRaw.startsWith('--') ? idRaw : ''

  if (!id) {
    output(false, {}, '--id is required')
    return
  }

  if (!existsSync(knowledgeDir)) {
    output(false, {}, { code: 'knowledge_dir_missing', path: knowledgeDir })
    return
  }

  // ID → 文件路径：conventions → knowledge/conventions.md
  // generated/patterns → knowledge/generated/patterns.md
  const filePath = join(knowledgeDir, id + '.md')

  if (!existsSync(filePath)) {
    output(false, {}, { code: 'not_found', id, path: filePath })
    return
  }

  const content = readFileSync(filePath, 'utf8')
  const title = extractTitle(content)
  const summary = extractSummary(content)

  // 元数据
  const meta = {}
  const authorMatch = content.match(/^author:\s*(.+)$/m)
  const createdAtMatch = content.match(/^created_at:\s*(.+)$/m)
  if (authorMatch) meta.author = authorMatch[1].trim()
  if (createdAtMatch) meta.created_at = createdAtMatch[1].trim()

  // 文件修改时间
  const stat = statSync(filePath)
  meta.updated_at = stat.mtime.toISOString()

  // 分区检测
  let zone = 'manual'
  if (id.startsWith('generated/')) zone = 'generated'
  else if (id.startsWith('proposed/')) zone = 'proposed'

  output(true, {
    entry: {
      id,
      title,
      summary,
      zone,
      path: join('knowledge', id + '.md'),
      meta,
      body: content,
    }
  })
}

// ── validate ──

export async function cmdValidate(dir, args, opts = {}) {
  // 校验失败出口统一（第二轮复核 P1-2）：任何 ok:false 出口（spec_dir_missing / knowledge_dir_missing /
  // errors 非空）在 CLI 入口下都设进程退出码 1；纯 warning（ok:true）保持 exit 0。
  // 仅 CLI 入口（cmdKnowledge 注入 __cli）设 process.exitCode——函数直调不污染宿主进程。
  const cliExit = !!opts.__cli
  const finish = (ok, data, error) => {
    output(ok, data, error)
    if (!ok && cliExit) process.exitCode = 1
  }
  if (!validateExplicitSpecDir(opts)) { if (cliExit) process.exitCode = 1; return }
  const knowledgeDir = resolveKnowledgeDir(dir, opts.specDir)
  const errors = []
  const warnings = []

  if (!existsSync(knowledgeDir)) {
    finish(false, { errors, warnings }, { code: 'knowledge_dir_missing', path: knowledgeDir })
    return
  }

  // 1. INDEX.md 存在
  const indexPath = join(knowledgeDir, 'INDEX.md')
  if (!existsSync(indexPath)) {
    errors.push({ code: 'missing_index', path: 'knowledge/INDEX.md' })
  } else {
    // 2. INDEX.md 引用的文件是否存在
    const entries = parseKnowledgeIndex(knowledgeDir)
    for (const entry of entries) {
      const refPath = join(knowledgeDir, entry.file)
      if (!existsSync(refPath)) {
        errors.push({
          code: 'broken_reference',
          path: join('knowledge', entry.file),
          referenced_in: 'INDEX.md',
          display: entry.display,
        })
      }
    }

    // 2c. 路由行锚点与目标文件标题的一致性（坑 knowledge-hits-anchor-drift T4，2026-09-25
    // 实证：INDEX 锚点与文件标题静默漂移——标题事后被改/emoji 前缀/点号差异使命中落空成
    // 「幽灵锚」，平台知识页不计覆盖）。容错归一比对（剥 emoji/点号/斜杠/中划线/空白 +
    // 小写 + 截断前缀容忍），**不**引入第四套严格 slug 规则（T2 单一源方向是平台侧归一，
    // 此处只做告警不参与命中判定）；漂移只告警不报错（INDEX 手写面，修复由人拍板）。
    for (const entry of entries) {
      if (!entry.anchor) continue
      const refPath = join(knowledgeDir, entry.file)
      if (!existsSync(refPath)) continue // broken_reference 已报，不重复
      const headings = []
      try {
        const content = readFileSync(refPath, 'utf8')
        for (const m of content.matchAll(/^#{1,6}\s+(.+?)\s*$/gm)) headings.push(m[1])
      } catch { /* 读失败留给上层报 */ }
      const target = normalizeAnchorForCompare(entry.anchor)
      if (!target || headings.length === 0) continue
      const hit = headings.some((h) => {
        const hn = normalizeAnchorForCompare(h)
        if (!hn) return false
        if (hn === target) return true
        // 截断容忍（锚点生成侧有 60 字符截断）：短的一方是长方前缀即视为同源
        const [shorter, longer] = hn.length <= target.length ? [hn, target] : [target, hn]
        return shorter.length >= 6 && longer.startsWith(shorter)
      })
      if (!hit) {
        warnings.push({
          code: 'anchor_drift',
          path: join('knowledge', entry.file),
          anchor: entry.anchor,
          display: entry.display,
          hint: '路由行锚点在目标文件无对应标题（标题已改或锚点生成规则漂移）——命中会落空成幽灵锚，按文件现标题修正 INDEX 路由行',
        })
      }
    }

    // 2b. flag 形态关键词（坑 knowledge-flag-as-value）：classify 曾把 flag-as-value 的
    // 字面量 '--file' 写进路由行——目标文件存在、行格式合法，既有检查放行，此处补侦测
    for (const entry of entries) {
      const flagKw = entry.keywords.find(kw => kw.startsWith('--'))
      if (flagKw) {
        warnings.push({
          code: 'flag_like_keyword',
          path: 'knowledge/INDEX.md',
          display: entry.display,
          keyword: flagKw,
        })
      }
    }
  }

  // 3. 扫描所有 .md 文件，检查是否在 INDEX 中注册
  const allMdFiles = scanMdFiles(knowledgeDir, '')
  const indexedFiles = new Set(
    parseKnowledgeIndex(knowledgeDir).map(e => e.file)
  )

  for (const mdFile of allMdFiles) {
    if (mdFile === 'INDEX.md') continue
    // generated/ 和 proposed/ 区不强制要求 INDEX 注册；uncategorized.md 是暂存区（条目归类即迁出，语义上永不注册 INDEX）
    if (mdFile.startsWith('generated/') || mdFile.startsWith('proposed/') || mdFile === 'uncategorized.md') continue
    if (!indexedFiles.has(mdFile)) {
      warnings.push({
        code: 'unregistered_file',
        path: join('knowledge', mdFile),
      })
    }
  }

  // 4. uncategorized.md 条目数（多了提示需清理）。条目行契约是 `## <qlId> | <标题>`
  //（quick 自动候选与手工条目同格式），h3 形态一并兼容；原 `^###` 只数 h3 恒为 0
  const uncategorizedPath = join(knowledgeDir, 'uncategorized.md')
  if (existsSync(uncategorizedPath)) {
    const content = readFileSync(uncategorizedPath, 'utf8')
    const entryCount = (content.match(/^#{2,3}\s+\S/gm) || []).length
    if (entryCount >= 10) {
      warnings.push({
        code: 'too_many_uncategorized',
        count: entryCount,
        path: 'knowledge/uncategorized.md',
      })
    }
  }

  // 5. 空文件检测
  for (const mdFile of allMdFiles) {
    if (mdFile === 'INDEX.md') continue
    const fullPath = join(knowledgeDir, mdFile)
    const content = readFileSync(fullPath, 'utf8')
    if (content.trim().length === 0) {
      errors.push({
        code: 'empty_file',
        path: join('knowledge', mdFile),
      })
    }
  }

  // 6. 全局号撞号检出（2026-12-14-sillyspec-c1-c3-knowledge task-06；D-004 / D-011@v4 / D-013@v2）：
  //    同全局号（数字尾 / 哈希尾）不同变更 = 重复组 → error fail-closed（CI 接线：新撞号即新缺陷）；
  //    identity_drift / same_change_conflicts → warning 只报不红（存量幂等键漏洞归 renumber 人工修）；
  //    legacy 局部号跨域合法共存不入。单一源 = decision-renumber.findDuplicateGlobalIds（与 doctor 同口径）。
  try {
    const { findDuplicateGlobalIds } = await import('../decision-renumber.js')
    const dup = findDuplicateGlobalIds({ knowledgeRoot: knowledgeDir })
    for (const g of dup.duplicates) {
      errors.push({
        code: 'duplicate_global_id',
        kind: g.kind,
        number: g.number,
        version: g.version || '',
        crossedWithDrift: g.crossedWithDrift,
        sections: g.sections.map((s) => ({ files: s.files, change: s.change, head: s.head })),
        refs: g.refs.length,
      })
    }
    for (const c of dup.sameChangeConflicts) warnings.push({ code: 'same_change_conflict', kind: c.kind, number: c.number, version: c.version, change: c.change, files: c.files })
    for (const d of dup.identityDrift) warnings.push({ code: 'identity_drift', kind: d.kind, change: d.change, localId: d.localId, numbers: d.numbers })
  } catch (e) {
    // 撞号检出读失败 fail-closed（第二轮复核 P0-2）：不得降级为 warning 放行——扫描失败无法证明库干净
    errors.push({ code: 'duplicate_scan_failed', message: String((e && e.message) || e) })
  }

  finish(errors.length === 0, { errors, warnings })
}

// ── refresh ──

export async function cmdRefresh(dir, args, opts = {}) {
  if (!validateExplicitSpecDir(opts)) return
  // generated 切块退役（2026-11-07-knowledge-generated-retire）：双仓审计实证切块镜像为
  // 零消费死区（INDEX 零引用、检索四层零进语料、自带 INDEX 零读取方）且是双源漂移源
  // （平台仓同事实矛盾实证）——scan 文档本体在 docs 下项目 scan 目录，保留为唯一真相源，
  // 切块产物退出知识库。子命令入口保留防脚本断链，行为=废弃提示零写盘。
  const knowledgeDir = resolveKnowledgeDir(dir, opts.specDir)
  output(true, {
    deprecated: true,
    message: 'knowledge refresh 已退役（2026-11-07-knowledge-generated-retire）：generated 切块为死区已退库。scan 文档本体在 docs 下的项目 scan 目录，由 scan 流程维护；知识沉淀走 propose → 用户确认后 accept 合并。',
    knowledge_dir: knowledgeDir,
  })
}
// ── propose ──

export async function cmdPropose(dir, args, opts = {}) {
  if (!validateExplicitSpecDir(opts)) return
  const knowledgeDir = resolveKnowledgeDir(dir, opts.specDir)
  const proposedDir = join(knowledgeDir, 'proposed')

  const titleIdx = args.indexOf('--title')
  const title = titleIdx >= 0 && args[titleIdx + 1] ? args[titleIdx + 1] : ''
  const categoryIdx = args.indexOf('--category')
  const category = categoryIdx >= 0 && args[categoryIdx + 1] ? args[categoryIdx + 1] : 'uncategorized'
  const bodyIdx = args.indexOf('--body')
  const body = bodyIdx >= 0 && args[bodyIdx + 1] ? args[bodyIdx + 1] : ''
  // --body-file 文件正文通道（2026-11-06-knowledge-propose-body-file）：中文长正文
  // 经命令行 argv 传递会被策略层分词误杀（「斜杠+中文标点」序列误判路径，2026-11-06
  // 平台会话双 shell 实证），文件通道彻底绕开 argv。相对路径按进程 cwd 解析
  // （readFileSync 直读，不做 specDir 拼接）。
  const bodyFileIdx = args.indexOf('--body-file')
  const bodyFile = bodyFileIdx >= 0 && args[bodyFileIdx + 1] ? args[bodyFileIdx + 1] : ''
  let bodyFromFile = ''
  const fromIdx = args.indexOf('--from')
  const from = fromIdx >= 0 && args[fromIdx + 1] ? args[fromIdx + 1] : ''

  if (!title) {
    output(false, {}, '--title is required')
    return
  }

  // 三类参数错误先于 mkdirSync/writeAtomicSync——错误路径零目录创建零落盘。
  // 互斥按 flag 在场判定（值缺省同算同给，报冲突优于静默择一）。
  if (bodyFileIdx >= 0 && bodyIdx >= 0) {
    output(false, {}, {
      code: 'body_source_conflict',
      message: '--body 与 --body-file 互斥，只能提供一个正文来源',
    })
    return
  }
  if (bodyFileIdx >= 0) {
    if (!bodyFile || bodyFile.startsWith('--')) {
      output(false, {}, '--body-file requires a path')
      return
    }
    if (!existsSync(bodyFile)) {
      output(false, {}, { code: 'body_file_missing', path: bodyFile })
      return
    }
    try {
      // 文件通道逐字快照读：空文件落空正文（不走 argv 通道的 '(no body provided)'
      // 兜底——FR-01 落盘与源文件一致）
      bodyFromFile = readFileSync(bodyFile, 'utf8')
    } catch (err) {
      output(false, {}, {
        code: 'body_file_read_failed',
        path: bodyFile,
        reason: String((err && err.message) || err),
      })
      return
    }
  }
  const hasBodyFile = bodyFileIdx >= 0
  const bodyText = hasBodyFile ? bodyFromFile : body

  mkdirSync(proposedDir, { recursive: true })

  // 生成 slug
  const slug = title.toLowerCase()
    .replace(/[^\w\u4e00-\u9fff]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)

  const fileName = `${slug}.md`
  const propPath = join(proposedDir, fileName)
  const isNew = !existsSync(propPath)

  // 正文首行已是 H1（`# ` 开头，trimStart 后判定；`##` 不算）→ 不再自动加 `# ${title}`
  // （2026-12-02-knowledge-graph-cache-no-ttl FR-03：平台 Step 1 实测正文自带 H1 被再加一行落重复标题）。
  // argv 与文件通道同款；空正文兜底串与 `##` 开头正文不命中，既有自动 H1 行为零变化。
  const bodyStartsWithH1 = /^#[ \t]+\S/.test(String(bodyText || '').trimStart())
  const content = [
    '---',
    `proposed_at: ${new Date().toISOString()}`,
    `category: ${category}`,
    ...(from ? [`source: ${from}`] : []),
    'status: pending_review',
    '---',
    '',
    ...(bodyStartsWithH1 ? [] : [`# ${title}`, '']),
    // argv 通道保持既有空兜底；文件通道逐字（空即空，见上方读取处注释）
    hasBodyFile ? bodyText : (bodyText || '(no body provided)'),
    '',
    '---',
    '> This is a proposed knowledge entry. Review and merge into manual/ or generated/.',
  ].join('\n')

  writeAtomicSync(propPath, content)

  output(true, {
    id: `proposed/${slug}`,
    path: `knowledge/proposed/${fileName}`,
    title,
    category,
    new: isNew,
    action: isNew ? 'created' : 'updated',
  })
}

// ── 辅助函数 ──

function scanMdFiles(baseDir, prefix) {
  const results = []
  const items = readdirSync(baseDir, { withFileTypes: true })
  for (const item of items) {
    const rel = prefix ? `${prefix}/${item.name}` : item.name
    if (item.isDirectory()) {
      if (item.name === 'eval') continue
      results.push(...scanMdFiles(join(baseDir, item.name), rel))
    } else if (item.name.endsWith('.md')) {
      results.push(rel)
    }
  }
  return results
}

function extractSections(content) {
  const lines = content.split('\n')
  const sections = []
  let currentHeading = null
  let currentLines = []
  let currentBody = []

  for (const line of lines) {
    if (line.startsWith('## ')) {
      if (currentHeading) {
        sections.push({
          heading: currentHeading,
          body: currentBody.join('\n').trim(),
          lines: currentLines.length,
        })
      }
      currentHeading = line.slice(3).trim()
      currentLines = [line]
      currentBody = []
    } else if (currentHeading) {
      currentLines.push(line)
      // 跳过 frontmatter 和标题行
      if (!line.startsWith('---') && !line.startsWith('#')) {
        currentBody.push(line)
      }
    }
  }

  if (currentHeading) {
    sections.push({
      heading: currentHeading,
      body: currentBody.join('\n').trim(),
      lines: currentLines.length,
    })
  }

  return sections.filter(s => s.lines >= 3)
}

// ── 入口路由 ──

/**
 * 动态加载 classify / stats 子命令实现（2026-09-14-knowledge-loop-close）。
 *
 * 实现文件由 Wave 2/3 的 task-02（src/knowledge-classify.js）/ task-05（src/knowledge-stats.js）交付，
 * 落地前可能缺席——静态 import 会断链整个 knowledge 命令，故循 index.js case 'knowledge'
 * 先例用动态 import；模块缺席时返回 null 由调用方输出友好错误，其余异常照抛。
 * 实现侧须导出 CLI 入口 cmdKnowledgeClassify / cmdKnowledgeStats(dir, args, opts)，
 * 形态对齐本文件 cmdSearch 等既有子命令。
 *
 * 遥测底座：两命令的归类/命中审计统一经 src/knowledge-hits.js 的
 * appendKnowledgeHit / readKnowledgeHits（KnowledgeHitsAPI 契约，task-02/04/05 消费）。
 */
async function tryImportSubcommandImpl(importPath, moduleName) {
  try {
    return await import(importPath)
  } catch (err) {
    if (err && err.code === 'ERR_MODULE_NOT_FOUND' && String(err.message || '').includes(moduleName)) {
      return null
    }
    throw err
  }
}

// ── contract-sample（v1-locked 证据 / 差异兼容样本，2026-12-28-mm-t1-contract-data-format）──

const CONTRACT_SAMPLE_KINDS = ['knowledge-entry', 'module-index-event', 'evidence', 'diff-delete', 'diff-rename', 'diff-retry', 'diff-unknown-field', 'unknown-field-roundtrip', 'same-name-diff-source', 'same-key-diff-summary']

/**
 * 解析 `git diff --name-status -z` 输出 → [{ status, oldPath, path }]。
 * -z 下：R/C 记录为 `R100\0旧路径\0新路径\0`；其余为 `<状态>\0路径\0`（A 无旧路径、D 无新路径）。
 */
function parseNameStatusZ(text) {
  const parts = String(text || '').split('\0')
  const rows = []
  for (let i = 0; i < parts.length; i++) {
    const status = parts[i]
    if (!status) continue
    const code = status[0]
    if (code === 'R' || code === 'C') {
      rows.push({ status, oldPath: parts[i + 1], path: parts[i + 2] })
      i += 2
    } else {
      rows.push({ status, oldPath: code === 'A' ? null : parts[i + 1], path: code === 'D' ? null : parts[i + 1] })
      i += 1
    }
  }
  return rows
}

/**
 * evidence kind：归档变更 flow-state.yaml 的真实 verify_plan 证据项 + git 锚（D-005 / D-010）。
 * 优先取满足通过证据三要件的项（status=executed ∧ exitCode=0 ∧ outputSha256 在场），否则取首项。
 */
async function buildArchivedEvidenceSample({ archiveDir, changeName }) {
  const fsPath = join(archiveDir, 'flow-state.yaml')
  if (!existsSync(fsPath)) {
    return { error: { code: 'verify_plan_missing', change: changeName, message: '归档变更缺 flow-state.yaml，无 verify_plan 真实证据项可固化' } }
  }
  let state
  try {
    const yaml = (await import('js-yaml')).default
    state = yaml.load(readFileSync(fsPath, 'utf8'))
  } catch (e) {
    return { error: { code: 'flow_state_invalid', change: changeName, message: `flow-state.yaml 不可解析：${String((e && e.message) || e)}` } }
  }
  const plan = state && state.verify_plan
  const items = plan && Array.isArray(plan.items) ? plan.items : []
  if (items.length === 0) {
    return { error: { code: 'verify_plan_missing', change: changeName, message: '归档变更 flow-state.yaml 无 verify_plan.items 真实证据项' } }
  }
  const passed = items.find((it) => it && it.status === 'executed' && it.exitCode === 0 && it.outputSha256)
  const item = passed || items[0]
  let patch = {}
  const patchPath = join(archiveDir, 'change-patch.json')
  if (existsSync(patchPath)) {
    try { patch = JSON.parse(readFileSync(patchPath, 'utf8')) } catch { patch = {} }
  }
  const codeVersion = (plan.meta && plan.meta.codeVersion) || {}
  const anchors = {
    baseline: patch && patch.baseline ? patch.baseline : null,
    head: codeVersion.head ?? null,
    patch_sha256: codeVersion.patchSha256 ?? null,
  }
  const { buildEvidenceSample } = await import('../knowledge-contract-sample.js')
  return { sample: buildEvidenceSample({ change: changeName, repo: item.repo || 'main', verifyItem: item, meta: plan.meta || null, anchors }) }
}

/**
 * diff kinds：归档变更 change-patch.json 的 baseline/head 真 git 对象 → computeSpecOps 输入 → 真实 diff ops（D-006 / D-009）。
 * 仅取 spec 根（`.sillyspec/`）内路径并相对化为契约 §4.2 的 path（spec_root 相对 POSIX 路径）。
 * serverManifest = baseline 树真实 blob 摘要（version=1）/ localFiles = head 树真实 blob（含 buf）/ baseHashes = baseline 摘要映射。
 */
async function buildArchivedDiffSample({ dir, archiveDir, kind, changeName }) {
  const patchPath = join(archiveDir, 'change-patch.json')
  if (!existsSync(patchPath)) {
    return { error: { code: 'change_patch_missing', change: changeName, message: '归档变更缺 change-patch.json——diff 样本真实输入需 baseline/head 真 git 锚' } }
  }
  let patch
  try { patch = JSON.parse(readFileSync(patchPath, 'utf8')) } catch (e) {
    return { error: { code: 'change_patch_invalid', change: changeName, message: `change-patch.json 不可解析：${String((e && e.message) || e)}` } }
  }
  const baseline = patch && patch.baseline
  const head = patch && patch.head
  if (!baseline || !head) {
    return { error: { code: 'change_patch_invalid', change: changeName, message: 'change-patch.json 缺 baseline/head 真 git 锚' } }
  }
  const { git, batchCatFileContent } = await import('../git-helper.js')
  const { computeSpecOps } = await import('../spec-sync.js')
  const helpers = await import('../knowledge-contract-sample.js')

  let nsText
  try {
    nsText = git(dir, ['diff', '--name-status', '-M', '-z', `${baseline}..${head}`], { trim: false, timeout: 30000 })
  } catch (e) {
    return { error: { code: 'git_diff_failed', change: changeName, message: `git diff 失败（baseline..head 真 git 锚不可解析）：${String((e && e.message) || e)}` } }
  }
  const rows = parseNameStatusZ(nsText)
  const PREFIX = '.sillyspec/'
  const olds = Array.from(new Set(rows.filter((r) => r.oldPath && String(r.oldPath).startsWith(PREFIX)).map((r) => r.oldPath)))
  const news = Array.from(new Set(rows.filter((r) => r.path && String(r.path).startsWith(PREFIX)).map((r) => r.path)))
  if (olds.length === 0 || news.length === 0) {
    return { error: { code: 'diff_op_missing', change: changeName, message: '归档变更 baseline..head 在 spec 根（.sillyspec/）内缺真实改动路径，无法产出 diff op 样本' } }
  }
  const refs = [...olds.map((p) => `${baseline}:${p}`), ...news.map((p) => `${head}:${p}`)]
  const blobs = batchCatFileContent(dir, refs)
  const toRel = (p) => String(p).slice(PREFIX.length)
  const serverManifest = {}
  const baseHashes = {}
  for (const p of olds) {
    const buf = blobs.get(`${baseline}:${p}`)
    if (!buf) continue
    const h = helpers.sha256Hex(buf)
    serverManifest[toRel(p)] = { hash: h, version: 1 }
    baseHashes[toRel(p)] = h
  }
  let mtime = 0
  try {
    const ct = git(dir, ['show', '-s', '--format=%ct', head], { timeout: 10000 })
    const n = Number.parseInt(ct, 10)
    if (Number.isFinite(n)) mtime = n
  } catch { /* mtime 仅可选字段：取不到保持 0 */ }
  const localFiles = []
  for (const p of news) {
    const buf = blobs.get(`${head}:${p}`)
    if (!buf) continue
    localFiles.push({ path: toRel(p), hash: helpers.sha256Hex(buf), mtime, buf })
  }
  const ops = computeSpecOps(serverManifest, localFiles, baseHashes)
  if (kind === 'diff-retry') {
    const ops2 = computeSpecOps(serverManifest, localFiles, baseHashes)
    if (JSON.stringify(ops) !== JSON.stringify(ops2)) {
      return { error: { code: 'diff_retry_unstable', change: changeName, message: '同输入两次 computeSpecOps 输出字节不一致（重试兼容语义被破坏）' } }
    }
  }
  const samples = helpers.buildDiffSamplesFromOps({ ops })
  const sample = kind === 'diff-delete' ? samples.delete
    : kind === 'diff-rename' ? samples.rename
      : kind === 'diff-retry' ? samples.retry
        : samples.unknownField
  if (!Array.isArray(sample) || sample.length === 0) {
    return { error: { code: 'diff_op_missing', change: changeName, message: `归档变更 baseline..head 未产出该形态的真实 op（${kind}）——换一个归档变更或核对 --change` } }
  }
  return { sample }
}

/**
 * 在已归档变更的真实蒸馏条目中挑选一条 knowledge-entry 样本来源
 * （knowledge-entry / unknown-field-roundtrip 共用；决策优先 origin 命中原始 decisions.md 的条目）。
 * @returns {Promise<{ chosen: { section: object, knowledgeFile: string }|null, rawDecisionsText: string }>}
 */
async function findArchivedKnowledgeEntry({ specBase, changeName }) {
  const { splitKnowledgeSections } = await import('../decision-distill.js')
  const { buildFrSectionRegex } = await import('../knowledge-id.js')
  const rawPath = join(specBase, 'changes', 'archive', changeName, 'decisions.md')
  const rawDecisionsText = existsSync(rawPath) ? readFileSync(rawPath, 'utf8') : ''
  let rawIds = new Set()
  if (rawDecisionsText) {
    try { rawIds = new Set(splitKnowledgeSections(rawDecisionsText).sections.map((s) => s.id)) } catch {}
  }
  const dirs = [
    { name: 'decisions', kind: 'decision', opts: {} },
    { name: 'fr', kind: 'fr', opts: { sectionRegex: buildFrSectionRegex(), buildId: (n) => n } },
  ]
  let chosen = null
  let fallback = null
  for (const d of dirs) {
    const rootDir = join(specBase, 'knowledge', d.name)
    if (!existsSync(rootDir)) continue
    for (const f of readdirSync(rootDir).sort()) {
      if (!f.endsWith('.md')) continue
      const content = readFileSync(join(rootDir, f), 'utf8')
      const { sections } = splitKnowledgeSections(content, d.opts)
      for (const s of sections) {
        if ((s.change || '') !== changeName) continue
        const cand = { section: s, knowledgeFile: `knowledge/${d.name}/${f}` }
        if (d.kind === 'decision' && s.origin && rawIds.has(s.origin)) { chosen = cand; break }
        if (!fallback) fallback = cand
      }
      if (chosen) break
    }
    if (chosen) break
  }
  return { chosen: chosen || fallback, rawDecisionsText }
}

/** 在模块 changelog（*.changelog.md）中找该归档变更的真实索引行（module-index-event / same-key-diff-summary 共用）。 */
function findArchivedModuleChangelogLine({ specBase, changeName }) {
  const docsDir = join(specBase, 'docs')
  if (!existsSync(docsDir)) return null
  for (const project of readdirSync(docsDir).sort()) {
    const modulesDir = join(docsDir, project, 'modules')
    if (!existsSync(modulesDir)) continue
    for (const f of readdirSync(modulesDir).sort()) {
      if (!f.endsWith('.changelog.md')) continue
      const lines = readFileSync(join(modulesDir, f), 'utf8').split(/\r?\n/)
      const line = lines.find((l) => l.includes(changeName))
      if (line) return { project, module: f.replace(/\.changelog\.md$/, ''), line }
    }
  }
  return null
}

/**
 * same-name-diff-source：以归档变更的蒸馏条目为锚，找仓内同 title 不同源（uid 不同）的真实条目成对输出。
 * 锚优先取该变更中首个有对照侧的真实条目（确定性遍历序）；找不到对照侧 → 明确报错。
 */
async function buildSameNameDiffSource({ specBase, changeName }) {
  const { splitKnowledgeSections } = await import('../decision-distill.js')
  const { buildFrSectionRegex } = await import('../knowledge-id.js')
  const { buildKnowledgeEntrySample, buildSameNameDiffSourceSample } = await import('../knowledge-contract-sample.js')
  const rawPath = join(specBase, 'changes', 'archive', changeName, 'decisions.md')
  const rawDecisionsText = existsSync(rawPath) ? readFileSync(rawPath, 'utf8') : ''
  const dirs = [
    { name: 'decisions', opts: {} },
    { name: 'fr', opts: { sectionRegex: buildFrSectionRegex(), buildId: (n) => n } },
  ]
  const all = []
  for (const d of dirs) {
    const rootDir = join(specBase, 'knowledge', d.name)
    if (!existsSync(rootDir)) continue
    for (const f of readdirSync(rootDir).sort()) {
      if (!f.endsWith('.md')) continue
      const { sections } = splitKnowledgeSections(readFileSync(join(rootDir, f), 'utf8'), d.opts)
      for (const s of sections) all.push({ section: s, knowledgeFile: `knowledge/${d.name}/${f}` })
    }
  }
  const entryOf = (c, raw = '') => buildKnowledgeEntrySample({ section: c.section, rawDecisionsText: raw, knowledgeFile: c.knowledgeFile, projectPrefix: '.sillyspec' })
  for (const a of all) {
    if ((a.section.change || '') !== changeName) continue
    const anchor = entryOf(a, rawDecisionsText)
    const mate = all.find((c) => c !== a && (c.section.title || '') !== '' && c.section.title === a.section.title && entryOf(c).uid !== anchor.uid)
    if (mate) return { sample: buildSameNameDiffSourceSample({ entries: [anchor, entryOf(mate)] }) }
  }
  return { error: { code: 'same_name_counterpart_missing', change: changeName, message: `已归档变更 ${changeName} 的蒸馏条目找不到同 title 不同源的真实对照条目，无法产出 same-name-diff-source 样本` } }
}

/**
 * same-key-diff-summary：真实 module-index-event（来自归档变更 changelog 行）+ 确定性派生对照侧
 * （同 project/module/change 键、异 summary；仓内无现成同键异摘要数据，README 注明构造口径）。
 */
async function buildSameKeyDiffSummary({ specBase, changeName }) {
  const found = findArchivedModuleChangelogLine({ specBase, changeName })
  if (!found) {
    return { error: { code: 'module_index_event_missing', change: changeName, message: '模块 changelog 未找到该变更索引行（same-key-diff-summary 需要真实行作锚）' } }
  }
  const { buildModuleIndexEventSample, buildSameKeyDiffSummarySample } = await import('../knowledge-contract-sample.js')
  const event = buildModuleIndexEventSample(found)
  const derived = { ...event, summary: `[same-key-diff-summary-derived] ${event.summary}` }
  return { sample: buildSameKeyDiffSummarySample({ events: [event, derived] }) }
}

/**
 * @param {string[]} args - filteredArgs.slice(1)（去掉 'knowledge'）
 * @param {string} dir - 项目根目录
 * @param {object} opts - { specDir }
 */
export async function cmdKnowledge(args, dir, opts = {}) {
  // --help/-h 全局拦截（坑：探索型调用 knowledge refresh --help 被当默认参数直接执行
  // ——cmdRefresh 无参即全量重写 generated/，副作用写 34 文件。帮助请求在任何子命令
  // 前消化，危险面子命令不再被误触发）。
  if (args.includes('--help') || args.includes('-h')) {
    const lines = [
      '用法: sillyspec knowledge <子命令> [参数]',
      '',
      '子命令:',
      '  search "<关键词>"     检索知识库（--query 等效；命中自动注入 prompt 的同源面）',
      '  inspect <文件>        查看单个知识文件条目结构',
      '  validate              校验知识库完整性（INDEX 锚点/注册/幽灵条目——纯读）',
      '  digest                治理信号卡（rot/伪域/坏绑定——纯读）',
      '  scope                 知识注入作用域现状与标记语法（always/repo/module/关键词；纯读）',
      '  stats                 覆盖率/死条目统计（纯读）',
      '  refresh               （已退役 2026-11-07）generated 切块死区退库——零写盘废弃提示；scan 本体由 scan 流程维护',
      '  propose --title "..." [--body "<文本>" | --body-file <路径>] [--category <名>] [--from <来源>]   提议新知识（长中文正文用 --body-file 从文件读正文，绕开命令行传参）',
      '  accept --id proposed/<slug> [--file <目标>] [--dry-run]   合并待审提议为正式知识（用户确认后执行；category 有效时可省 --file 自动路由）',
      '  index rebuild  双形态重算 knowledge/INDEX.md 路由行（decisions + FR 需求索引；幂等）',
      '  contract-sample <knowledge-entry|module-index-event|evidence|diff-delete|diff-rename|diff-retry|diff-unknown-field|unknown-field-roundtrip|same-name-diff-source|same-key-diff-summary> --change <已归档变更> [--out <path>]  契约真实样本（knowledge-entry/module-index-event 为 v1-draft 历史层，evidence/diff-* 为 v1-locked 样本，后三者为 knowledge-dual-read 双读补缺样本）',
      '  renumber [--dry-run|--apply] [--duplicates]  存量决策号迁移 / 撞号人工修复（--duplicates：dry-run 出计划，--apply 按文件原子写）',
      '  redomain-unmapped [--face decisions|fr] [--apply]  unmapped 停车场存量批量清偿（文件锚/覆盖面投票目标域；dry-run 先行）',
      '  distill-backfill [--apply] [--change <名>]  对已归档变更完整重跑决策蒸馏（蒸馏规则变更后的存量回填；dry-run 先行）',
      '  fr-rot [--refresh] [--change <名>] [--files a,b]  FR 腐烂提醒的历史覆盖版本化摘要：纯读状态 / --refresh 重建（独立诊断，不在收口前台跑历史回溯）',
      '',
      '写盘面子命令（refresh/propose/classify）先跑同名只读命令确认现状；探索用法先看本帮助。',
    ]
    for (const l of lines) console.log(l)
    output(true, { help: true, subcommands: ['search', 'inspect', 'validate', 'digest', 'refresh', 'propose', 'accept', 'classify', 'inbox', 'graph', 'stats', 'scope', 'redomain-unmapped', 'distill-backfill', 'fr-rot'] })
    return
  }
  const subCommand = args[0] || ''

  switch (subCommand) {
    case 'search':
      return cmdSearch(dir, args.slice(1), opts)
    case 'inspect':
      return cmdInspect(dir, args.slice(1), opts)
    case 'validate':
      // __cli：CLI 入口标记（index.js → cmdKnowledge）——失败时 cmdValidate 才设 process.exitCode；
      // 函数直调（测试 / 库内调用）不污染宿主进程退出码
      return cmdValidate(dir, args.slice(1), { ...opts, __cli: true })
    case 'refresh':
      return cmdRefresh(dir, args.slice(1), opts)
    case 'propose':
      return cmdPropose(dir, args.slice(1), opts)
    case 'accept': {
      // 待审知识收口（2026-11-07-knowledge-accept-channel）：合并 proposed 条目到正式知识
      // 文件——动态 import 同 classify 先例（实现缺席返回友好错误）。
      const mod = await tryImportSubcommandImpl('../knowledge-classify.js', 'knowledge-classify.js')
      if (!mod || typeof mod.cmdKnowledgeAccept !== 'function') {
        output(false, {}, {
          code: 'not_implemented',
          subcommand: 'accept',
          message: '实现未落地（src/knowledge-classify.js cmdKnowledgeAccept）',
        })
        return
      }
      return mod.cmdKnowledgeAccept(dir, args.slice(1), opts)
    }
    case 'redomain-unmapped': {
      // unmapped 停车场存量批量清偿（FR-04，2026-10-21-knowledge-tier-denoise）：decisions 按文件锚
      // / fr 按来源变更覆盖面投票目标域；缺省 dry-run 报告先行，--apply 幂等迁移（不裸删、冲突跳过）。
      const mod = await tryImportSubcommandImpl('../redomain-unmapped.js', 'redomain-unmapped.js')
      if (!mod || typeof mod.cmdRedomainUnmapped !== 'function') {
        output(false, {}, { code: 'not_implemented', subcommand: 'redomain-unmapped' })
        return
      }
      return mod.cmdRedomainUnmapped(dir, args.slice(1), opts)
    }
    case 'distill-backfill': {
      // 存量决策回填（FR-04，2026-11-12-freeze-decision-recall）：蒸馏入选规则变更后，
      // 已归档变更不会自动重蒸——本命令走 full 模式完整蒸馏，幂等键=号+变更（重跑零漂移）。
      const mod = await tryImportSubcommandImpl('../archive-baseline-replay.js', 'archive-baseline-replay.js')
      if (!mod || typeof mod.cmdDistillBackfill !== 'function') {
        output(false, {}, { code: 'not_implemented', subcommand: 'distill-backfill' })
        return
      }
      return mod.cmdDistillBackfill(dir, args.slice(1), opts)
    }
    case 'graph': {
      // 知识图谱查询面（2026-10-08-knowledge-graph）：neighbors/path/impact/orphans/dangling，
      // --edges 边型筛选；全 JSON 出口（与 search/validate 同族）。
      const mod = await tryImportSubcommandImpl('../knowledge-graph.js', 'knowledge-graph.js')
      if (!mod || typeof mod.cmdKnowledgeGraph !== 'function') {
        output(false, {}, { code: 'not_implemented', subcommand: 'graph' })
        return
      }
      return mod.cmdKnowledgeGraph(dir, args.slice(1), opts)
    }
    case 'classify': {
      const mod = await tryImportSubcommandImpl('../knowledge-classify.js', 'knowledge-classify.js')
      if (!mod || typeof mod.cmdKnowledgeClassify !== 'function') {
        output(false, {}, {
          code: 'not_implemented',
          subcommand: 'classify',
          message: '实现未落地（task-02 交付 src/knowledge-classify.js）',
        })
        return
      }
      return mod.cmdKnowledgeClassify(dir, args.slice(1), opts)
    }
    case 'inbox': {
      // 知识收件箱（2026-09-23 可见性 quick）：uncategorized 待审清单+基线状态按需视图，
      // --json 结构化。纯读零副作用——配套 quick --done/归档收尾的收件箱横幅（complete-handlers）。
      const mod = await tryImportSubcommandImpl('../knowledge-classify.js', 'knowledge-classify.js')
      if (!mod || typeof mod.cmdKnowledgeInbox !== 'function') {
        output(false, {}, { code: 'not_implemented', subcommand: 'inbox' })
        return
      }
      return mod.cmdKnowledgeInbox(dir, args.slice(1), opts)
    }
    case 'fr-rot': {
      if (!validateExplicitSpecDir(opts)) return
      const mod = await tryImportSubcommandImpl('../fr-history-summary.js', 'fr-history-summary.js')
      if (!mod || typeof mod.cmdFrRot !== 'function') {
        output(false, {}, {
          code: 'not_implemented',
          subcommand: 'fr-rot',
          message: '实现未落地（src/fr-history-summary.js cmdFrRot）',
        })
        return
      }
      return mod.cmdFrRot(dir, args.slice(1), opts)
    }
    case 'stats': {
      const mod = await tryImportSubcommandImpl('../knowledge-stats.js', 'knowledge-stats.js')
      if (!mod || typeof mod.cmdKnowledgeStats !== 'function') {
        output(false, {}, {
          code: 'not_implemented',
          subcommand: 'stats',
          message: '实现未落地（task-05 交付 src/knowledge-stats.js）',
        })
        return
      }
      return mod.cmdKnowledgeStats(dir, args.slice(1), opts)
    }
    case 'scope': {
      if (!validateExplicitSpecDir(opts)) return
      // 知识注入作用域发现面（2026-10-23-knowledge-scope-discoverability）：机制 2026-10-23-
      // knowledge-scope-inject 落地但零发现面（用户追问「在哪引导配置」）——本命令列四档现状+
      // 标记语法教学（示例与 collectScopedKnowledge 解析同源），空态明示仅关键词档在用。
      // 纯读零写盘；--json 单对象供程序化消费。
      try {
        const { collectScopedKnowledge } = await import('../knowledge-scope.js')
        const knowledgeDir = resolveKnowledgeDir(dir, opts.specDir)
        const scoped = collectScopedKnowledge(knowledgeDir)
        const moduleEntries = Object.entries(scoped.modules)
        const total = new Set([...scoped.always, ...scoped.repo, ...moduleEntries.flatMap(([, v]) => v)].map((e) => e.id)).size
        const guide = [
          '作用域标记（HTML 注释，写在 top-level knowledge/<文件>.md 的 section heading 之下；无标记=关键词命中现状）：',
          '  <!-- scope: always -->              所在树对所有叠加它的仓恒注入（跨仓通用规约）',
          '  <!-- scope: repo -->                本节点所在树恒注入（仓级约束）',
          '  <!-- scope: module:<域>[,<域>] -->   仅当触达该知识域时注入（域 id 与 FR 域同源，逗号多域）',
          '查看现状：sillyspec knowledge scope；flow start 注入块中以 📌 行呈现；机制变更：2026-10-23-knowledge-scope-inject',
        ]
        if (opts.json || args.slice(1).includes('--json')) {
          output(true, { subcommand: 'scope', ...scoped, total, guide })
        } else {
          console.log(`🧭 知识注入作用域现状（${total} 条 scoped；关键词档始终生效）`)
          if (scoped.always.length > 0) {
            console.log('  always（所在树对所有叠加它的仓恒注入）：')
            for (const e of scoped.always) console.log(`    - ${e.id}：${e.summary}`)
          }
          if (scoped.repo.length > 0) {
            console.log('  repo（本节点所在树恒注入）：')
            for (const e of scoped.repo) console.log(`    - ${e.id}：${e.summary}`)
          }
          for (const [d, list] of moduleEntries) {
            console.log(`  module:${d}（触达该域时注入）：`)
            for (const e of list) console.log(`    - ${e.id}：${e.summary}`)
          }
          if (total === 0) console.log('  当前仅关键词档在用（无任何 scoped 标记）——要恒注入的规约/仓级约束按下述标记声明：')
          for (const l of guide) console.log(`  ${l}`)
        }
      } catch (e) {
        output(false, {}, { code: 'scope_failed', message: String((e && e.message) || e) })
      }
      return
    }
    case 'digest': {
      if (!validateExplicitSpecDir(opts)) return
      // 治理信号摘要（2026-09-27-knowledge-digest）：四类沉睡信号（rot 待复核/收件箱积压/
      // 伪域落库/绑定解析失败）超阈才见人——安静即健康态。--json 供平台 RPC 消费（信号卡）。
      const specBase = opts.specDir || join(dir, '.sillyspec')
      const rest = args.slice(1)
      try {
        const { collectKnowledgeDigest, renderKnowledgeDigestText } = await import('../knowledge-digest.js')
        const d = collectKnowledgeDigest({ specBase, projectRoot: dir })
        if (opts.json || rest.includes('--json')) { // --json 是全局旗标（index.js 顶层吞掉），opts.json 为正道，rest 兜底
          output(true, { subcommand: 'digest', ...d }) // digest 进 data 面（第三参是 error 位）
        } else {
          console.log(renderKnowledgeDigestText(d))
        }
      } catch (e) {
        output(false, {}, { code: 'digest_failed', message: String((e && e.message) || e) })
      }
      return
    }
    case 'index': {
      // knowledge index rebuild（2026-12-14-sillyspec-c1-c3-knowledge task-09 / FR-08 / D-005）：
      // 显式重算 INDEX.md 路由行（decisions + FR 需求索引），双形态切段收集条目后调 syncIndexRoutingLines。
      // MUST NOT 复用已退役的 knowledge refresh 命令名（src/stages/knowledge.js refresh 为 2026-11-07 废弃提示）。
      const rest = args.slice(1)
      if (rest[0] !== 'rebuild') {
        output(false, {}, { code: 'unknown_subcommand', subCommand: `index ${rest[0] || ''}`.trim(), available: ['index rebuild'] })
        return
      }
      const specBase = opts.specDir || join(dir, '.sillyspec')
      const knowledgeRoot = join(specBase, 'knowledge')
      try {
        const {
          splitKnowledgeSections, syncIndexRoutingLines,
          DECISIONS_ROUTE_STRIP_TOKENS, FR_ROUTE_STRIP_TOKENS,
        } = await import('../decision-distill.js')
        const { buildFrSectionRegex } = await import('../knowledge-id.js')
        if (!existsSync(knowledgeRoot)) {
          output(false, {}, { code: 'knowledge_dir_missing', path: knowledgeRoot })
          return
        }
        // 双形态切段收集条目（decisions 用默认双形态节头；fr 用 buildFrSectionRegex）——输出域与条目计数
        const faces = [
          { key: 'decisions', dir: 'decisions', opts: {} },
          { key: 'fr', dir: 'fr', opts: { sectionRegex: buildFrSectionRegex(), buildId: (n) => n } },
        ]
        const domains = { decisions: [], fr: [] }
        let sectionCount = 0
        for (const face of faces) {
          const dirPath = join(knowledgeRoot, face.dir)
          if (!existsSync(dirPath)) continue
          for (const f of readdirSync(dirPath).sort()) {
            if (!f.endsWith('.md')) continue
            const content = readFileSync(join(dirPath, f), 'utf8')
            const { sections } = splitKnowledgeSections(content, face.opts)
            domains[face.key].push(f.replace(/\.md$/, ''))
            sectionCount += sections.length
          }
        }
        // 重算路由行（幂等；二次运行零 diff）：decisions 段 + FR 需求索引段各自独立对账
        const decisionsChanged = syncIndexRoutingLines(knowledgeRoot, { stripTokens: DECISIONS_ROUTE_STRIP_TOKENS })
        const frChanged = syncIndexRoutingLines(knowledgeRoot, {
          section: 'FR 需求索引',
          subdir: 'fr',
          stripTokens: FR_ROUTE_STRIP_TOKENS,
          makeLine: (d) => d.startsWith('auto-')
            ? `- ${d}|${d.slice(5)} → [fr/${d}.md](fr/${d}.md)`
            : `- ${d} → [fr/${d}.md](fr/${d}.md)`,
        })
        const changed = !!(decisionsChanged || frChanged)
        console.log(`🧭 knowledge index rebuild：decisions 域 ${domains.decisions.length}｜fr 域 ${domains.fr.length}｜双形态条目 ${sectionCount}｜路由行${changed ? '已重算' : '已是最新（零变化）'}`)
        output(true, {
          subcommand: 'index', action: 'rebuild',
          domains, sectionCount,
          decisionsChanged: !!decisionsChanged, frChanged: !!frChanged, changed,
        })
      } catch (e) {
        output(false, {}, { code: 'index_rebuild_failed', message: String((e && e.message) || e) })
      }
      return
    }
    case 'contract-sample': {
      // 契约 v1-draft 样本（2026-12-14-sillyspec-c1-c3-knowledge task-08 / FR-07 / D-010）：
      // 从已归档变更的真实产物（原始决策 + 蒸馏条目 / 模块 changelog 行）构造样本 JSON。
      const rest = args.slice(1)
      const kind = rest[0]
      const ci = rest.indexOf('--change')
      const changeName = ci >= 0 ? rest[ci + 1] : null
      const oi = rest.indexOf('--out')
      const outPath = oi >= 0 ? rest[oi + 1] : null
      if (!CONTRACT_SAMPLE_KINDS.includes(kind) || !changeName) {
        output(false, {}, { code: 'usage', message: `用法：sillyspec knowledge contract-sample <${CONTRACT_SAMPLE_KINDS.join('|')}> --change <已归档变更名> [--out <path>]` })
        return
      }
      const specBase = opts.specDir || join(dir, '.sillyspec')
      try {
        if (!existsSync(join(specBase, 'changes', 'archive', changeName))) {
          output(false, {}, { code: 'archived_change_missing', change: changeName, message: `样本来源必须是已归档变更（changes/archive/${changeName} 不存在）——MUST NOT 用未归档变更或手造样本` })
          return
        }
        const { buildKnowledgeEntrySample, buildModuleIndexEventSample, buildUnknownFieldRoundtripSample } = await import('../knowledge-contract-sample.js')
        let sample
        if (kind === 'knowledge-entry' || kind === 'unknown-field-roundtrip') {
          const { chosen, rawDecisionsText } = await findArchivedKnowledgeEntry({ specBase, changeName })
          if (!chosen) {
            output(false, {}, { code: 'distilled_entry_missing', change: changeName, message: '知识库未找到该变更的蒸馏条目（样本来源三件齐备要求：原始决策 / 蒸馏条目 / changelog 行）' })
            return
          }
          const entrySample = buildKnowledgeEntrySample({ section: chosen.section, rawDecisionsText, knowledgeFile: chosen.knowledgeFile, projectPrefix: '.sillyspec' })
          sample = kind === 'unknown-field-roundtrip' ? buildUnknownFieldRoundtripSample({ entrySample }) : entrySample
        } else if (kind === 'same-name-diff-source') {
          const r = await buildSameNameDiffSource({ specBase, changeName })
          if (r.error) { output(false, {}, r.error); return }
          sample = r.sample
        } else if (kind === 'module-index-event') {
          const found = findArchivedModuleChangelogLine({ specBase, changeName })
          if (!found) {
            output(false, {}, { code: 'module_index_event_missing', change: changeName, message: '模块 changelog 未找到该变更索引行（样本三件齐备要求）' })
            return
          }
          sample = buildModuleIndexEventSample(found)
        } else if (kind === 'same-key-diff-summary') {
          const r = await buildSameKeyDiffSummary({ specBase, changeName })
          if (r.error) { output(false, {}, r.error); return }
          sample = r.sample
        } else if (kind === 'evidence') {
          const r = await buildArchivedEvidenceSample({ archiveDir: join(specBase, 'changes', 'archive', changeName), changeName })
          if (r.error) { output(false, {}, r.error); return }
          sample = r.sample
        } else {
          const r = await buildArchivedDiffSample({ dir, archiveDir: join(specBase, 'changes', 'archive', changeName), kind, changeName })
          if (r.error) { output(false, {}, r.error); return }
          sample = r.sample
        }
        if (outPath) {
          mkdirSync(dirname(outPath), { recursive: true })
          writeAtomicSync(outPath, JSON.stringify(sample, null, 2) + '\n')
          output(true, { subcommand: 'contract-sample', kind, change: changeName, out: outPath, sample })
        } else if (Array.isArray(sample)) {
          output(true, { subcommand: 'contract-sample', kind, change: changeName, sample })
        } else {
          output(true, sample)
        }
      } catch (e) {
        output(false, {}, { code: 'contract_sample_failed', message: String((e && e.message) || e) })
      }
      return
    }
    case 'renumber': {
      // 存量决策号一次性迁移（2026-10-14-decision-legacy-renumber）：--dry-run 打印计划，
      // --apply 执行重写（快照指纹校验 + 原子写；重跑幂等——原编号在场节段零触碰）。
      // 撞号人工修复（2026-12-14-sillyspec-c1-c3-knowledge task-07）：--duplicates 走 D-011@v4 保守计划。
      const specBase = opts.specDir || join(dir, '.sillyspec')
      const rest = args.slice(1)
      const apply = rest.includes('--apply')
      const duplicates = rest.includes('--duplicates')
      const knowledgeRoot = join(specBase, 'knowledge')
      // 可测缝（D-017 ⑦）：cmdRenumber --apply 的写入经 opts.write（缺省 writeAtomicSync）；mint 透传 planRenumber
      const write = typeof opts.write === 'function' ? opts.write : writeAtomicSync
      try {
        const { planRenumber, applyRenumberPlan, collectExistingNumbers } = await import('../decision-renumber.js')
        const plan = duplicates
          ? planRenumber(knowledgeRoot, { duplicateOnly: true, mint: opts.mint })
          : planRenumber(knowledgeRoot)
        const st = plan.stats
        if (duplicates) {
          console.log(`🗺️ 撞号修复计划：重复组 ${st.groups}｜自动迁移 op ${st.autoOps}｜manual 组 ${st.manualGroups}｜manual op ${st.manualOps}｜待写文件 ${st.filesToWrite}`)
          for (const g of plan.groups) {
            const tag = g.version ? `@v${g.version}` : ''
            console.log(`  • ${g.kind} ${g.number}${tag}（${g.members.length} 方）${g.crossedWithDrift ? '｜crossedWithDrift' : ''}${g.manual ? '｜整组 manual' : ''}`)
            for (const m of g.members) {
              const reason = m.message || m.reason || ''
              console.log(`      - ${m.change || '（无变更）'}「${m.head || ''}」：${m.role}${m.role !== 'keep' && reason ? `（${reason}）` : ''}${m.refs && m.refs.length ? `｜refs ${m.refs.length}` : ''}`)
            }
            if (g.manual) {
              if (g.manualMessages && g.manualMessages.length) console.log(`      ✋ manual 原因：${g.manualMessages.join('；')}`)
              const rs = (g.refs || []).length
              if (rs > 0) console.log(`      ✋ 建议改写清单（${rs} 处引用，人工核对后改写）`)
            }
            for (const op of g.ops) console.log(`      → rehash ${op.fromId} ⇒ ${op.toNumber}（${op.file}#${op.secIdx}）refs=${(op.refs || []).length}`)
            for (const op of g.manualOps || []) console.log(`      ✋ op manual ${op.fromId || '?'}（${op.change || '无变更'}）：${op.message || op.reason}`)
          }
          if (!apply) {
            console.log('（--dry-run 形态——加 --apply 执行重写；git 可回退）')
            output(true, { subcommand: 'renumber', mode: 'duplicates', dryRun: true, stats: st, groups: plan.groups, manual: plan.manual, manualOps: plan.manualOps })
            return
          }
          if (plan.files.every((f) => !f.ops || f.ops.length === 0)) {
            console.log('✅ 无可自动迁移 op（幂等重跑 / 全 manual——零变化）')
            output(true, { subcommand: 'renumber', mode: 'duplicates', filesWritten: 0, stats: st, manual: plan.manual, manualOps: plan.manualOps })
            return
          }
          // TOCTOU 再查（复核 ②-7）：写前重新收集全域已存在号——目标号若已被并发占用 → 整轮拒写（不覆盖）
          const fresh = collectExistingNumbers(knowledgeRoot)
          const occupied = plan.files.flatMap((fe) => fe.ops).filter((o) => fresh.has(o.toNumber))
          if (occupied.length > 0) {
            console.error(`❌ 目标号在写前已被占用（TOCTOU）：${occupied.map((o) => o.toNumber).join(', ')}——整轮拒写，重跑重新计划`)
            process.exitCode = 1
            return
          }
          let filesWritten = 0
          for (const fe of plan.files) {
            if (!fe.ops || !fe.ops.length) continue
            const p = join(knowledgeRoot, fe.file)
            const cur = readFileSync(p, 'utf8')
            if (cur !== fe.content) {
              console.error(`❌ 快照漂移：${fe.file} 在计划后被并行修改——中止不覆盖（重跑重新计划）`)
              process.exitCode = 1
              return
            }
            const next = applyRenumberPlan(new Map([[fe.file, cur]]), plan).get(fe.file)
            if (next == null) continue
            write(p, next) // 按文件原子：同文件多 op 合并为恰一次写（D-011@v4）
            filesWritten++
          }
          console.log(`✅ 撞号修复完成：${filesWritten} 文件重写、${st.autoOps} op 执行（其余 manual 见计划）——重跑 --apply 验证零变化`)
          output(true, { subcommand: 'renumber', mode: 'duplicates', filesWritten, stats: st, manual: plan.manual, manualOps: plan.manualOps })
          return
        }
        console.log(`🗺️ 决策号迁移计划：legacy ${st.legacySections} 节段｜fanout ${st.fanoutGroups} 组（${st.fanoutCopies} 副本→单一身份）｜发号 ${st.mintedNumbers}｜无变更条目 ${st.noChangeEntries}（逐节独立发号）｜epoch 零触碰 ${st.untouchedEpoch}`)
        for (const [dom, n] of Object.entries(st.perDomainStart)) console.log(`   域 ${dom}：号段自 ${String(n).padStart(3, '0')} 起`)
        if (!apply) {
          console.log('（--dry-run 形态——加 --apply 执行重写；git 可回退）')
          output(true, { subcommand: 'renumber', dryRun: true, ...st })
          return
        }
        if (plan.files.every((f) => !f.ops || f.ops.length === 0)) {
          console.log('✅ 无可迁移节段（幂等重跑——零变化）')
          output(true, { subcommand: 'renumber', filesWritten: 0, ...st })
          return
        }
        let filesWritten = 0
        for (const fe of plan.files) {
          if (!fe.ops || !fe.ops.length) continue
          const p = join(specBase, 'knowledge', fe.file)
          const cur = readFileSync(p, 'utf8')
          if (cur !== fe.content) {
            console.error(`❌ 快照漂移：${fe.file} 在计划后被并行修改——中止不覆盖（重跑重新计划）`)
            process.exitCode = 1
            return
          }
          write(p, applyRenumberPlan(new Map([[fe.file, cur]]), plan).get(fe.file))
          filesWritten++
        }
        console.log(`✅ 迁移完成：${filesWritten} 文件重写、${st.mintedNumbers} 号铸出（epoch 形态）——重跑 --apply 验证零变化；平台侧随后 platform sync 推送`)
        output(true, { subcommand: 'renumber', filesWritten, ...st })
      } catch (e) {
        output(false, {}, { code: 'renumber_failed', message: String((e && e.message) || e) })
      }
      return
    }
    default:
      output(false, {}, {
        code: 'unknown_subcommand',
        subCommand: subCommand,
        available: ['search', 'inspect', 'validate', 'refresh', 'propose', 'accept', 'classify', 'inbox', 'stats', 'digest', 'graph', 'renumber', 'contract-sample', 'redomain-unmapped'],  // dump 随 graph 路由面（2026-10-09-graph-dump-layout）
      })
  }
}
