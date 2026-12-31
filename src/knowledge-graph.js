/**
 * knowledge-graph.js — 知识图谱引擎（2026-10-08-knowledge-graph）
 *
 * 设计锚：.sillyspec/changes/2026-10-08-knowledge-graph/design.md（本体表=核心契约）。
 * 原则（D-003 墓碑切割）：md/yaml 是唯一真相源，图是 buildKnowledgeGraph() 解析时内存派生
 * ——不落盘任何缓存文件、无刷新机制；只读不改任何知识文件。
 *
 * 本体（10 节点 / 16 边 / 三档强度）：
 *   节点：entry | decision | fr | module | file | test | change | ql | doc | project
 *   边（强度 strong=可传播 / medium=仅展示 / weak=仅展示与自检；可传递仅 supersedes、module-dep）：
 *     anchors / supersedes / from-change / belongs-module / module-dep / module-files /
 *     deliverables / change-modules / test-binding / describes / changelog-of /
 *     changelog-entry / doc-refs / scan-refs / route / entry-link（预留，本模块不采集）
 *
 * 解析纪律：字段契约复用既有 parser import 不复制——decisions 走 knowledge-match
 * parseDecisionEntries（去重键 file+id+change，跨变更同号不折叠）、INDEX 路由走
 * parseKnowledgeIndex、模块图走 modules.parseModuleMapSimple。fr/changelog/文档引用为本
 * 模块域内解析（沿 fr-index renderFrLines / module-changelog 行形态的机械契约）。
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { parseKnowledgeIndex, parseDecisionEntries, anchorFilePaths, normalizeAnchorForCompare, matchKnowledge, isRecallRelevant } from './knowledge-match.js'
import { modulePathMatches, parseModuleMapSimple } from './modules.js'
import { readHotCache, writeHotCache, dirStamp, fileDirStamp } from './hot-cache.js'
import { writeAtomicSync } from './fs-atomic.js'
import { ensureGraphRefresh } from './knowledge-graph-warm.js'
import { buildDecisionWithVersionRegex, buildFrSectionRegex, buildFrIdFindAllRegex } from './knowledge-id.js'

// ── 本体常量（design.md 总体方案 §1 的代码化） ──

export const EDGE_STRENGTH = {
  'anchors': 'strong', 'supersedes': 'strong', 'from-change': 'strong',
  'belongs-module': 'strong', 'module-dep': 'strong', 'module-files': 'strong',
  'deliverables': 'strong', 'change-modules': 'strong', 'test-binding': 'strong',
  'describes': 'strong', 'changelog-of': 'strong', 'changelog-entry': 'strong',
  'doc-refs': 'medium', 'scan-refs': 'medium',
  'route': 'weak', 'entry-link': 'weak',
}
// 可传递边（推理规则：其余强边一跳、传递边沿链）
export const TRANSMISSIVE_EDGES = new Set(['supersedes', 'module-dep'])

const ANCHOR_RE = /[\w./-]+\.(?:mjs|cjs|jsx|tsx|js|ts|py|go|java|rs|yaml|yml|json|md)/g

/** POSIX 归一（Windows 反斜杠/尾斜杠）。 */
const posix = (p) => String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '')

/** 文本中的代码路径 token 提取（doc-refs/scan-refs 采集器——中强度引用边）。
 *  与 knowledge-match anchorFilePaths 同款剥法，但面向正文全量文本；cap 限边数防噪。
 *  产物守卫（2026-10-09-graph-docrefs-noise）：剥 :line/:sym 后缀后的空串/纯数字丢弃
 *  （`413.js` 形 token 剥出数字段、`.js` 裸扩展段——解析噪声不建边）。 */
function extractFilePaths(text, cap = 15) {
  const raw = String(text || '').replace(/\r\n/g, '\n').match(ANCHOR_RE) || []
  const out = []
  for (const t of raw) {
    const stripped = t.replace(/:(?:\d+(?:-\d+)?|[A-Za-z_$][A-Za-z0-9_$]*)$/, '').replace(/^\/+/, '')
    if (!stripped || /^\d+$/.test(stripped) || stripped.startsWith('.')) continue
    const p = posix(stripped)
    if (p && !out.includes(p)) out.push(p)
    if (out.length >= cap) break
  }
  return out
}

/** section 切分：按 `## ` 标题切段（标题到文末；无子标题的整篇为一个无标题段）。 */
function splitSections(text) {
  const out = []
  let cur = null
  for (const line of text.split('\n')) {
    const m = /^##\s+(.+)$/.exec(line)
    if (m) {
      cur = { title: m[1].trim(), body: '' }
      out.push(cur)
      continue
    }
    if (cur) cur.body += `${line}\n`
  }
  return out
}

/** section 级正文路径提取（2026-11-02-scope-recall FR-01）：用归一化锚点匹配 section 标题
 *  （长度≥6 的双向前缀容忍，兼容 INDEX slug 与 heading 的 emoji/标点差异），只对命中 section
 *  的文本跑路径提取——全文档粒度实测噪声不可接受（单路径最多挂 65 个条目）。
 *  无锚点条目退化为整篇（保守）。文件读取按次缓存。 */
function sectionFilePaths(knowledgeDir, ent, cache) {
  const file = posix(ent.file)
  if (!file.endsWith('.md')) return []
  let text = cache.get(file)
  if (text === undefined) {
    try { text = readFileSync(join(knowledgeDir, file), 'utf8').replace(/\r\n?/g, '\n') } catch { text = null }
    cache.set(file, text)
  }
  if (!text) return []
  const key = normalizeAnchorForCompare(ent.anchor)
  if (!key) return extractFilePaths(text, 15).filter((p) => p.includes('/')) // 无锚点整篇回退同样过滤裸名词
  const hit = splitSections(text).find((s) => {
    const hn = normalizeAnchorForCompare(s.title)
    return hn === key || (hn.length >= 6 && key.length >= 6 && (hn.startsWith(key) || key.startsWith(hn)))
  })
  // 裸名词过滤（2026-11-02-knowledge-engine-tail FR-03）：section 正文常含 Next.js/Node.js/
  // local.yaml/model.py 这类技术名 token——纯词法规则「必须含 /」才建边（存在性判断会让图依赖
  // 构建时文件系统状态、破坏缓存确定性；只改 section 级，模块卡/scan 采集不动）
  return hit ? extractFilePaths(hit.body, 15).filter((p) => p.includes('/')) : []
}

// ── 构建器 ──

function buildKnowledgeGraphFresh(specRoot, opts = {}) {
  const nodes = new Map()
  const edges = []
  const byEdgeType = new Map()
  // 2026-12-31-flow-start-knowledge-perf：去重从 byEdgeType 线性 some 扫描（53k 边实证占构建 63%）
  // 改 O(1) Set；supersedeTargetIds 等价承载「已有指向 t 的 supersedes 边」判定。
  const edgeKeys = new Set()
  const supersedeTargetIds = new Set()
  // 时间预算检查（2026-12-31-flow-start-knowledge-perf）：getKnowledgeGraph 热路径无旧缓存时
  // 带 deadline 尝试同步构建，超时抛 GRAPH_BUILD_BUDGET_EXCEEDED 由调用方降级（不截断输出）。
  const deadline = Number.isFinite(opts.deadline) ? opts.deadline : null
  const checkBudget = () => {
    if (deadline !== null && Date.now() >= deadline) {
      const err = new Error('知识图谱同步构建超出时间预算')
      err.code = 'GRAPH_BUILD_BUDGET_EXCEEDED'
      throw err
    }
  }

  const addNode = (id, type, label, attrs = {}) => {
    const key = String(id)
    if (!nodes.has(key)) nodes.set(key, { id: key, type, label: label || key, attrs })
    return nodes.get(key)
  }
  const addEdge = (s, t, type, note = '') => {
    if (!nodes.has(String(s)) || !nodes.has(String(t))) return false
    if (s === t) return false
    const key = `${s}|${t}|${type}`
    if (edgeKeys.has(key)) return false
    edgeKeys.add(key)
    if (type === 'supersedes') supersedeTargetIds.add(String(t))
    const e = { s: String(s), t: String(t), type, note: String(note || '') }
    edges.push(e)
    if (!byEdgeType.has(type)) byEdgeType.set(type, [])
    byEdgeType.get(type).push(e)
    return true
  }

  const knowledgeDir = join(specRoot, 'knowledge')
  const docsDir = join(specRoot, 'docs')
  const changesDir = join(specRoot, 'changes')
  const archiveRoot = join(changesDir, 'archive')

  // ── ① INDEX 手册条目（弱边 route；INDEX 行不建 keyword 节点——防图爆炸，路由行由
  //      INDEX 文档节点挂接） ──
  const indexEntries = existsSync(join(knowledgeDir, 'INDEX.md')) ? parseKnowledgeIndex(knowledgeDir) : []
  let routeCount = 0
  if (existsSync(join(knowledgeDir, 'INDEX.md'))) {
    addNode('doc:INDEX', 'doc', 'knowledge/INDEX.md', { kind: 'manual-index' })
    const docCache = new Map()
    for (const ent of indexEntries) {
      checkBudget()
      if (/^(decisions|fr|proposed)\//.test(posix(ent.file))) continue // 决策/FR 有自己的节点面
      const id = ent.anchor ? `entry:${ent.file}#${ent.anchor}` : `entry:${ent.file}`
      addNode(id, 'entry', ent.display || ent.anchor || ent.file, {
        file: ent.file,
        keywords: ent.keywords,
        category: ent.category || '',
        anchor: ent.anchor || '',
        display: ent.display || '',
      })
      if (addEdge('doc:INDEX', id, 'route', ent.keywords[0] || '')) routeCount++
      // section 级 doc-refs（FR-01，2026-11-02-scope-recall）：手工条目标题路径 → file 边
      // （medium 强度——scope 层显式消费，graphPath/impact 不受影响）
      for (const p of sectionFilePaths(knowledgeDir, ent, docCache)) {
        addNode(p, 'file', p.split('/').pop())
        addEdge(id, p, 'doc-refs', '手工条目 section 路径')
      }
    }
  }

  // ── ② 决策库（parseDecisionEntries：去重键 file+id+change 跨变更同号不折叠） ──
  const decisionHits = existsSync(join(knowledgeDir, 'INDEX.md')) ? parseDecisionEntries(knowledgeDir) : []
  const supersedesRefs = []
  for (const h of decisionHits) {
    checkBudget()
    const id = `decision:${h.file}#${h.id}${h.change ? `@${h.change}` : ''}`
    addNode(id, 'decision', `${h.id} ${h.title || ''}`.trim(), {
      // attrs 保留 parseDecisionEntries 全量字段——scopeRecall 构造 decisionHits 时零重解析
      hit: h, status: h.status || '', domain: String(h.file || '').replace(/^decisions\//, '').replace(/\.md$/, ''),
    })
    for (const p of anchorFilePaths(h.anchor || '')) {
      addNode(p, 'file', p.split('/').pop())
      addEdge(id, p, 'anchors', String(h.anchor || '').slice(0, 40))
    }
    // 「文件：」字段（matchDecisionsByFiles 语义同源）
    for (const p of h.files || []) {
      addNode(p, 'file', p.split('/').pop())
      addEdge(id, p, 'anchors', '文件：')
    }
    if (h.change) {
      if (/^ql-/.test(h.change)) addNode(h.change, 'ql', h.change)
      else addNode(h.change, 'change', h.change)
      addEdge(id, h.change, 'from-change')
    }
    // supersedes：同域 D-id 解析（「supersedes：无（…）」等非 id 值被正则白名单滤掉）。目标必须同变更
    // （「变更：」行一致，含双方均无该行的 legacy 同源）——D 号是变更内局部序号，跨变更同号互不相干；
    // v2 蒸馏落地时同变更 v1 段已被就地替换，此时无目标即不建边（2026-10-14-supersedes-mislink-and-change-display：
    // 旧「再退同文件首个」回退几乎必然连到他变更同号条目，实测 33 条误连，回退已除）。epoch 形态段
    // （2026-10-14-decision-global-id-epoch）id 为全局号——局部号引用经「原编号」字段匹配（originId）。
    const supIds = String(h.supersedesText || '').split(/[,，、\s]+/).filter((s) => buildDecisionWithVersionRegex().test(s))
    for (const sid of supIds) {
      const target = decisionHits.find((x) => (x.id === sid || x.originId === sid) && x.file === h.file && (x.change || '') === (h.change || ''))
      if (target) {
        supersedesRefs.push([id, `decision:${target.file}#${target.id}${target.change ? `@${target.change}` : ''}`])
        continue
      }
      // 幽灵版本节点（2026-10-15-supersedes-ghost-nodes）：同号版本取代是蒸馏就地替换（旧段被删，
      // 跨文件同谓词同删），自身旧版本引用的目标从不在场——真实库实证 39 条引用 0 条可解析、
      // 703 决策节点全图仅 1 条 supersedes 边（边体系闲置根因）。合成口径**只限自身版本链**：
      // sid 基号 === 本条目 id 基号（legacy 同号自链）或 === originId 基号（epoch 原编号自链，
      // 迁移后真实库 36/36 全为此形态）；跨号/跨变更缺失引用不合成（2026-10-14-supersedes-mislink
      // 的跨变更误连防护不因幽灵形态复活：为他号凭空铸造节点=误连换皮）。ghost 只带 supersedes
      // 入边（非孤儿）、不参与 anchors/dangling 面（supersedes 不在悬空检测边型集），impact 闭包
      // 经传递边自然延伸。
      const ghostBase = (s) => (buildDecisionWithVersionRegex().exec(String(s || '')) || [])[1]
      const selfBase = ghostBase(h.id)
      const originBase = h.originId ? ghostBase(h.originId) : null
      const sidBase = ghostBase(sid)
      if ((selfBase && sidBase === selfBase) || (originBase && sidBase === originBase)) {
        const gid = `decision:${h.file}#${sid}${h.change ? `@${h.change}` : ''}`
        if (!nodes.has(gid)) {
          addNode(gid, 'decision', `${sid}（已被 ${h.id} 取代）`, {
            ghost: true, status: 'superseded', supersededBy: h.id,
            domain: String(h.file || '').replace(/^decisions\//, '').replace(/\.md$/, ''),
          })
        }
        supersedesRefs.push([id, gid])
      }
    }
  }
  // 目标节点可能晚于引用者定义（同文件行序）——addEdge 要求两端节点在场，引用者先行遍历会静默丢边；
  // 边统一在节点面建齐后补挂（2026-10-14-supersedes-mislink-and-change-display 测试实证）
  for (const [s, t] of supersedesRefs) addEdge(s, t, 'supersedes')

  // ── ③ FR 索引（fr/<域>.md：变更/状态/superseded_by/取代链/测试绑定子块） ──
  const frDir = join(knowledgeDir, 'fr')
  const frRows = []
  if (existsSync(frDir)) {
    for (const f of readdirSync(frDir)) {
      checkBudget()
      if (!f.endsWith('.md')) continue
      const domain = f.replace(/\.md$/, '')
      const content = readFileSync(join(frDir, f), 'utf8').replace(/\r\n/g, '\n')
      let cur = null
      const flush = () => { if (cur) frRows.push(cur); cur = null }
      for (const line of content.split('\n')) {
        const h = line.match(buildFrSectionRegex())
        if (h) { flush(); cur = { domain, id: h[1], title: h[3].trim(), change: '', supersedes: [], supersededBy: '', tests: [] }; continue } // buildFrSectionRegex 三组：id / 可选版本 / 标题
        if (!cur) continue
        let m
        if ((m = line.match(/^变更\s*[：:]\s*(\S+)/))) cur.change = m[1]
        else if ((m = line.match(/^superseded_by\s*[：:]\s*(\S+)/))) cur.supersededBy = m[1]
        else if ((m = line.match(/^取代链\s*[：:]\s*(.*)$/))) {
          // 「FR-x-001, FR-x-002 ← 本条目（变更 承接）」——箭头左侧为被取代 id 列表
          cur.supersedes = (m[1].split('←')[0].match(buildFrIdFindAllRegex()) || []) // 含结束边界：FR-core-123abcde 不截成 -123
        } else if ((m = line.match(/^\s+tests\s*[：:]\s*([^\s「]+)/))) {
          // 剥 #锚后缀（tests: test/x.test.mjs#① ——# 起是用例名注记非路径）
          cur.tests.push(posix(m[1].replace(/#.*$/, '')))
        }
      }
      flush()
    }
  }
  // FR 节点先建齐再挂边（2026-12-14-sillyspec-c1-c3-knowledge task-02 执行期裁决 D-015：addEdge 要求
  // 两端节点已在场，而取代链目标行排在引用行之后时（含哈希尾 FR）节点尚未 addNode → 边静默丢失；
  // 与决策面「边统一在节点面建齐后补挂」同口径，addNode 幂等，先全量注册再建边）
  for (const r of frRows) addNode(r.id, 'fr', `${r.id} ${r.title}`.trim(), { domain: r.domain, status: r.supersededBy ? 'superseded' : 'active' })
  const frIdSet = new Set(frRows.map((x) => x.id))
  for (const r of frRows) {
    checkBudget()
    if (r.domain) { addNode(r.domain, 'module', r.domain, { fromFrDomain: true }); addEdge(r.id, r.domain, 'belongs-module') }
    if (r.change) { addNode(r.change, 'change', r.change); addEdge(r.id, r.change, 'from-change') }
    for (const old of r.supersedes) {
      if (frIdSet.has(old)) addEdge(r.id, old, 'supersedes', '取代链')
    }
    if (r.supersededBy && frIdSet.has(r.supersededBy) && !supersedeTargetIds.has(String(r.id))) {
      addEdge(r.supersededBy, r.id, 'supersedes', 'superseded_by 反向补链')
    }
    for (const t of r.tests.slice(0, 3)) { addNode(t, 'test', t.split('/').pop()); addEdge(r.id, t, 'test-binding') }
  }

  // 归档交付面解析记忆化（2026-12-31-flow-start-knowledge-perf）：原实现每个项目循环重读
  // 该仓全部归档 design.md/change-patch.json（平台仓 5 项目 × 1660 归档，profile 占 16.5%）。
  // 结果对项目无关，按 change id 缓存原始文件列表（项目内仍各自 addFile 建项目相关边）。
  const archiveDeliverablesCache = new Map()
  const readArchiveDeliverables = (changeId) => {
    if (archiveDeliverablesCache.has(changeId)) return archiveDeliverablesCache.get(changeId)
    const dir = join(archiveRoot, changeId)
    const out = []
    const dp = join(dir, 'design.md')
    if (existsSync(dp)) {
      for (const line of readFileSync(dp, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\|\s*(?:新增|修改|删除)\s*\|\s*(?:NEW:)?([^\s|]+)\s*\|/)
        if (m) out.push(m[1])
      }
    }
    const pp = join(dir, 'change-patch.json')
    if (existsSync(pp)) {
      try {
        const j = JSON.parse(readFileSync(pp, 'utf8'))
        for (const f of (Array.isArray(j?.files) ? j.files : [])) out.push(f)
      } catch { /* 坏 JSON fail-soft */ }
    }
    archiveDeliverablesCache.set(changeId, out)
    return out
  }

  // ── ④ 模块图 + 模块卡 + changelog（docs/<项目>/modules/） ──
  if (existsSync(docsDir)) {
    for (const proj of readdirSync(docsDir, { withFileTypes: true })) {
      checkBudget()
      if (!proj.isDirectory()) continue
      const mapDir = join(docsDir, proj.name, 'modules')
      const mapPath = join(mapDir, '_module-map.yaml')
      const projectNode = `project:${proj.name}`
      addNode(projectNode, 'project', proj.name, {})
      if (!existsSync(mapPath)) continue
      const mods = parseModuleMapSimple(readFileSync(mapPath, 'utf8'))
      // 模块 paths 扁平索引（change-modules 最长前缀派生用）
      const modulePathIndex = []
      for (const [modId, mod] of Object.entries(mods || {})) {
        checkBudget()
        const mid = `module:${modId}`
        addNode(mid, 'module', modId, { project: proj.name })
        for (const p of (mod.paths || []).map(posix)) {
          // glob 形态（docs/** 等）不建边不判存在——模式非文件（2026-10-09-graph-docrefs-noise）
          if (/[?*[{]/.test(p)) continue
          addNode(p, 'file', p.endsWith('/') ? p : p.split('/').pop(), { isDir: p.endsWith('/') })
          addEdge(mid, p, 'module-files')
          modulePathIndex.push([mid, p])
        }
        for (const d of (mod.depends_on || []).map(posix)) { addNode(`module:${d}`, 'module', d); addEdge(mid, `module:${d}`, 'module-dep') }
        if (mod.doc) {
          const cardId = `doc:card:${proj.name}/${modId}`
          addNode(cardId, 'doc', mod.doc.split('/').pop(), { kind: 'module-card', project: proj.name })
          addEdge(cardId, mid, 'describes', 'doc: 字段')
          // doc: 字段相对 docs/<项目>/（值形如 modules/core.md），非相对 modules/ 目录
          const cardPath = join(docsDir, proj.name, posix(mod.doc))
          if (existsSync(cardPath)) {
            for (const p of extractFilePaths(readFileSync(cardPath, 'utf8'), 15)) {
              addNode(p, 'file', p.split('/').pop())
              addEdge(cardId, p, 'doc-refs', '卡片正文路径')
            }
          }
        }
        const clPath = join(mapDir, `${modId}.changelog.md`)
        if (existsSync(clPath)) {
          const clId = `doc:chlog:${proj.name}/${modId}`
          addNode(clId, 'doc', `${modId}.changelog.md`, { kind: 'module-changelog', project: proj.name })
          addEdge(clId, mid, 'changelog-of')
          for (const name of parseChangelogEntries(readFileSync(clPath, 'utf8'))) {
            if (/^ql-/.test(name)) addNode(name, 'ql', name)
            else addNode(name, 'change', name)
            addEdge(clId, name, 'changelog-entry')
          }
        }
      }
      // 扫描文档（docs/<项目>/scan/*.md——中强度引用边，project 归属进节点属性非边）
      const scanDir = join(docsDir, proj.name, 'scan')
      if (existsSync(scanDir)) {
        for (const f of readdirSync(scanDir)) {
          checkBudget()
          if (!f.endsWith('.md')) continue
          const sid = `doc:scan:${proj.name}/${f}`
          addNode(sid, 'doc', `${proj.name}/scan/${f}`, { kind: 'scan', project: proj.name })
          for (const p of extractFilePaths(readFileSync(join(scanDir, f), 'utf8'), 12)) {
            addNode(p, 'file', p.split('/').pop())
            addEdge(sid, p, 'scan-refs', '正文路径提取')
          }
        }
      }
      // ⑤ 变更交付面（deliverables 双源：design.md 交付表 ∪ change-patch.json files——D-005）
      //    + change-modules（deliverables ∩ 模块 paths 最长前缀派生）
      if (existsSync(archiveRoot)) {
        modulePathIndex.sort((a, b) => b[1].length - a[1].length)
        const moduleOfCache = new Map()
        const moduleOf = (p) => {
          const v = posix(p)
          if (moduleOfCache.has(v)) return moduleOfCache.get(v)
          let hit = null
          for (const [mid, mp] of modulePathIndex) {
            // 模块 paths 目录/glob 语义——modulePathMatches 统一入口（**/*.tsx 等扫描卡形态可命中）
            if (modulePathMatches(v, mp)) { hit = mid; break }
          }
          moduleOfCache.set(v, hit)
          return hit
        }
        for (const n of [...nodes.values()].filter((n) => n.type === 'change')) {
          checkBudget()
          const addFile = (f) => {
            // 剥反引号与 NEW: 前缀（fr-index deliverableFilesFromDesignText 同款契约——29.4% 厚道条目带壳）
            // + 尾部中文括号注记（`test/x.test.mjs`（或同名）形态）；glob 形态（docs/** 等）跳过——
            // 模式非文件，存在性判定必假悬空（2026-10-09-graph-docrefs-noise）
            const v = posix(String(f || '')
              .replace(/^`+|`+$/g, '')
              .replace(/^NEW:/, '')
              .replace(/[（(][^（）()]*[）)]\s*$/, ''))
            if (!v || v.startsWith('.sillyspec/') || /[?*[{]/.test(v)) return
            addNode(v, 'file', v.split('/').pop())
            addEdge(n.id, v, 'deliverables')
            const mid = moduleOf(v)
            if (mid) { addNode(mid, 'module', mid.replace(/^module:/, '')); addEdge(n.id, mid, 'change-modules') }
          }
          for (const f of readArchiveDeliverables(n.id)) addFile(f)
        }
      }
    }
  }

  // ── ⑥ quicklog 测试绑定侧车（真源②：ql 锚 → tests） ──
  const tbPath = join(specRoot, 'quicklog', 'test-bindings.json')
  if (existsSync(tbPath)) {
    try {
      const rows = JSON.parse(readFileSync(tbPath, 'utf8')).rows || {}
      for (const arr of Object.values(rows)) {
        checkBudget()
        for (const r of (Array.isArray(arr) ? arr : [])) {
          if (!r || r.status === 'superseded') continue
          for (const t of (Array.isArray(r.tests) ? r.tests : []).slice(0, 3)) {
            const tp = posix(t)
            addNode(tp, 'test', tp.split('/').pop())
            if (r.anchor) { addNode(r.anchor, 'ql', r.anchor); addEdge(r.anchor, tp, 'test-binding') }
          }
        }
      }
    } catch { /* 坏 JSON fail-soft */ }
  }

  const stats = {
    nodeCount: nodes.size,
    edgeCount: edges.length,
    byNodeType: [...nodes.values()].reduce((a, n) => (a[n.type] = (a[n.type] || 0) + 1, a), {}),
    byEdgeType: edges.reduce((a, e) => (a[e.type] = (a[e.type] || 0) + 1, a), {}),
  }
  return { root: specRoot, nodes, edges, byEdgeType, stats }
}

// ── 跨进程缓存（FR-03，2026-10-21-knowledge-tier-denoise）──
// 图召回是四层检索的第三层 advisory 保底（fail-soft）；构建成本随归档线性（逐变更读
// design.md+change-patch.json），flow start/知识门/doctor 热路径上无缓存重付。D-003 墓碑
// 切割原则不变：md/yaml 仍是唯一真相源——缓存只存派生图、键在输入指纹上，不构成第二
// 真相源；任何失配全量重建。
// 失效闸门＝指纹+版本两闸，无 TTL（2026-12-02-knowledge-graph-cache-no-ttl）：指纹含
// dirStamp(changes/archive)，本仓日均归档 5～10 次——每次归档指纹必变、缓存必失效，再叠
// 10min 硬过期是多余的第三道失效；全量重建 ~40s 超 daemon 30s 超时，平台图谱页冷启动
// 必超时（2026-12-01 实测 summary 冷 40.7s / 热缓存 6.4s）。
// 陈旧边界（有意接受）：指纹感知本目录文件级变化与目录增删，但 docs 树深层就地重写若
// 未触及被 stat 的文件面则漏——由归档后预构建（knowledge-graph-warm.js 子侧调
// rebuildKnowledgeCache 强制全量重建）收敛到「两次归档间隔」内；逃生阀 SILLYSPEC_HOT_CACHE=
// off 恒 miss 随时强制重建；advisory 面有界陈旧可接受。

const GRAPH_CACHE_VERSION = 4

function statSignature(p) {
  try { const s = statSync(p); return `${s.mtimeMs}:${s.size}` } catch { return null }
}

/** 输入面指纹：knowledge（INDEX+decisions+fr）＋ docs 各项目（modules+scan 文件级）＋
 *  归档根（dirStamp）＋ quicklog test-bindings。键序固定、数组排序——JSON 稳定比较。
 *  各面缺席记 null（合法形态：无 docs/ 的小仓、无 fr 库）——缺席本身是指纹的一部分。 */
function knowledgeGraphFingerprint(specRoot) {
  const knowledgeDir = join(specRoot, 'knowledge')
  const docsDir = join(specRoot, 'docs')
  let projects = []
  try {
    projects = readdirSync(docsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => [
        d.name,
        fileDirStamp(join(docsDir, d.name, 'modules')),
        fileDirStamp(join(docsDir, d.name, 'scan')),
      ])
  } catch { /* docs/ 缺席 = 无项目面（合法形态）*/ }
  return {
    index: statSignature(join(knowledgeDir, 'INDEX.md')),
    // 手工文档 stat（FR-01）：section doc-refs 依赖 INDEX 引用的手工文档正文——编辑必须触发重建
    manualDocs: existsSync(join(knowledgeDir, 'INDEX.md'))
      ? parseKnowledgeIndex(knowledgeDir)
        .filter((e) => !/^(decisions|fr|proposed)\//.test(posix(e.file)))
        .map((e) => [e.file, statSignature(join(knowledgeDir, e.file))])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      : null,
    decisions: fileDirStamp(join(knowledgeDir, 'decisions')),
    fr: fileDirStamp(join(knowledgeDir, 'fr')),
    projects,
    archive: dirStamp(join(specRoot, 'changes', 'archive')),
    testBindings: statSignature(join(specRoot, 'quicklog', 'test-bindings.json')),
  }
}

/** 缓存载荷 → 图对象（nodes Map 按 payload 序重建保迭代序一致；byEdgeType/stats 复算）。 */
function reviveGraph(payload, specRoot) {
  const nodes = new Map(payload.nodes.map((n) => [String(n.id), n]))
  const edges = payload.edges.map((e) => ({ s: String(e.s), t: String(e.t), type: e.type, note: String(e.note || '') }))
  const byEdgeType = new Map()
  for (const e of edges) {
    if (!byEdgeType.has(e.type)) byEdgeType.set(e.type, [])
    byEdgeType.get(e.type).push(e)
  }
  const stats = {
    nodeCount: nodes.size,
    edgeCount: edges.length,
    byNodeType: [...nodes.values()].reduce((a, n) => (a[n.type] = (a[n.type] || 0) + 1, a), {}),
    byEdgeType: edges.reduce((a, e) => (a[e.type] = (a[e.type] || 0) + 1, a), {}),
  }
  return { root: payload.root || specRoot, nodes, edges, byEdgeType, stats }
}

/** 构建入口（缓存包装，签名与返回结构不变）：指纹+版本两闸（ttlMs 传 0＝不限时），命中零全量重扫。 */
export function buildKnowledgeGraph(specRoot) {
  const fingerprint = knowledgeGraphFingerprint(specRoot)
  if (fingerprint) {
    const cached = readHotCache(graphCachePath(specRoot), { version: GRAPH_CACHE_VERSION, fingerprint, ttlMs: 0 })
    if (cached && Array.isArray(cached.nodes) && Array.isArray(cached.edges)) return reviveGraph(cached, specRoot)
  }
  const graph = buildKnowledgeGraphFresh(specRoot)
  writeGraphCache(specRoot, fingerprint, graph)
  return graph
}

function graphCachePath(specRoot) {
  return join(specRoot, '.runtime', 'cache', 'knowledge-graph.json')
}

function writeGraphCache(specRoot, fingerprint, graph) {
  if (!fingerprint) return
  writeHotCache(graphCachePath(specRoot), {
    version: GRAPH_CACHE_VERSION,
    fingerprint,
    payload: { root: graph.root, nodes: [...graph.nodes.values()], edges: graph.edges },
  })
}

/** 读旧缓存（指纹失配也返回——stale-while-revalidate 用；版本/形状两闸仍严）。
 *  逃生阀 SILLYSPEC_HOT_CACHE=off → null（与 readHotCache 同纪律）。 */
function readStaleGraphCache(specRoot) {
  if (process.env.SILLYSPEC_HOT_CACHE === 'off') return null
  try {
    const obj = JSON.parse(readFileSync(graphCachePath(specRoot), 'utf-8'))
    if (!obj || obj.version !== GRAPH_CACHE_VERSION) return null
    const p = obj.payload
    if (!p || !Array.isArray(p.nodes) || !Array.isArray(p.edges)) return null
    return p
  } catch { return null }
}

const GRAPH_DEGRADE_TRACE_FILENAME = 'knowledge-graph.degrade.json'
const GRAPH_BUILD_BUDGET_MS = 2500

function graphDegradeTracePath(specRoot) {
  return join(specRoot, '.runtime', 'cache', GRAPH_DEGRADE_TRACE_FILENAME)
}

/** 降级留痕（2026-12-31-flow-start-knowledge-perf FR-01）：无旧缓存且预算内未能同步构建完时
 *  记一笔（count + last{at,reason,specRoot}），原子写 fail-soft 不阻断调用方降级返回。 */
function recordGraphDegrade(specRoot, reason) {
  try {
    const p = graphDegradeTracePath(specRoot)
    let prev = null
    try { prev = JSON.parse(readFileSync(p, 'utf8')) } catch { /* 首次或坏文件按 0 */ }
    const next = {
      schemaVersion: 1,
      count: (prev && Number.isFinite(prev.count) ? prev.count : 0) + 1,
      last: { at: new Date().toISOString(), reason: String(reason || ''), specRoot: String(specRoot || '') },
    }
    writeAtomicSync(p, JSON.stringify(next, null, 2) + '\n')
  } catch { /* 留痕失败不阻断降级 */ }
}

/** 后台刷新触发（fire-and-forget，detached 子进程单飞锁见 ensureGraphRefresh；不 await 不拖进程）。 */
function triggerBackgroundGraphRefresh(specRoot, opts = {}) {
  try {
    const p = ensureGraphRefresh(specRoot, opts)
    if (p && typeof p.catch === 'function') p.catch(() => {})
  } catch { /* 后台刷新触发失败不阻断 */ }
}

/**
 * 强制全量重建并写缓存（不读热缓存）：归档后预构建与运维重建入口。
 * 2026-12-31-flow-start-knowledge-perf FR-02（修 warm 与归档写盘竞态）：构建前后各算一次
 * 输入面指纹，仅两次一致才写缓存；不一致重试（默认共 2 次尝试），仍不稳定不写盘（不得把
 * 按旧指纹构建的图写入新指纹缓存/覆盖新缓存）。返回图对象与原契约一致；opts.withMeta=true
 * 时返回 { graph, attempts, converged, fingerprint }（子侧 marker 用）。
 */
export function rebuildKnowledgeCache(specRoot, opts = {}) {
  const maxAttempts = Number.isInteger(opts.maxAttempts) && opts.maxAttempts > 0 ? opts.maxAttempts : 2
  const fpOf = typeof opts.fingerprint === 'function' ? opts.fingerprint : knowledgeGraphFingerprint
  let attempts = 0
  let lastGraph = null
  let converged = false
  let finalFingerprint = null
  for (let i = 0; i < maxAttempts; i++) {
    attempts++
    const before = fpOf(specRoot)
    const graph = buildKnowledgeGraphFresh(specRoot)
    const after = fpOf(specRoot)
    lastGraph = graph
    if (before && after && JSON.stringify(before) === JSON.stringify(after)) {
      writeGraphCache(specRoot, after, graph)
      converged = true
      finalFingerprint = after
      break
    }
  }
  if (opts.withMeta) return { graph: lastGraph, attempts, converged, fingerprint: finalFingerprint }
  return lastGraph
}

/** changelog 三态行解析（表格行 ∪ 列表行 ∪ 标题态——backend 侧主形态；坏行跳过 fail-soft）。 */
export function parseChangelogEntries(content) {
  const out = []
  const seen = new Set()
  // 名字归一（2026-10-09-graph-docrefs-noise）：先剥尾括号段再验形态（（P2）/（quick）类注记后缀；
  // 旧实现前缀校验放行了「日期名（P2）」整串——归档名查存在性必假悬空。变更名合法字符集不含括号，
  // 剥离优先安全；仅当剥离后匹配日期/ql 形态才接受，原样形态兜底防误剥。
  const push = (raw) => {
    const raw0 = String(raw || '').trim()
    const stripped = raw0.replace(/[（(][^（）()]*[）)]\s*$/, '').trim() || raw0
    for (const n0 of [stripped, raw0]) {
      const n = n0.replace(/[（(]quick[）)]/, '').trim()
      if (!n || seen.has(n)) continue
      if (/^ql-/.test(n) || /^\d{4}-\d{2}-\d{2}-/.test(n)) { seen.add(n); out.push(n); return }
    }
  }
  for (const line of String(content || '').replace(/\r\n/g, '\n').split('\n')) {
    let m
    if ((m = line.match(/^\|\s*\d{4}-\d{2}-\d{2}\s*\|\s*([^|]+?)\s*\|/))) push(m[1]) // 表格行
    else if ((m = line.match(/^-\s+(ql-[\w-]+|\d{4}-\d{2}-\d{2}-[\w.-]+)/))) push(m[1]) // 列表行
    else if ((m = line.match(/^-\s+(.+?)\s*\|/))) push(m[1]) // 列表行带注记后缀（- 名（P2） | 摘要）
    else if ((m = line.match(/^##\s+\d{4}-\d{2}-\d{2}\s*[—-]\s+.*[（(](\d{4}-\d{2}-\d{2}-[\w.-]+)(?:\s+task-\d+)?[）)]/))) push(m[1]) // 标题态（backend 主形态）
  }
  return out
}

// ═══════════════════════════════════════════════════════════════
// 查询面（task-02）——遍历类只在强边子集上扩展（推理规则，D-002）
// ═══════════════════════════════════════════════════════════════

/** 锚点模糊解析：节点 id 精确 → basename/label 尾段匹配 → FR/D 裸号匹配（CLI 人用入口）。 */
export function resolveGraphNode(graph, key) {
  const k = String(key || '').trim()
  if (!k) return null
  if (graph.nodes.has(k)) return graph.nodes.get(k)
  const bare = k.replace(/^.*\//, '')
  for (const n of graph.nodes.values()) {
    if (n.id.endsWith('/' + bare) || n.label === k) return n
  }
  // 裸号形态：D-001@v1 / D-001@v1@变更 / FR-域-NNN / 变更名 / ql-id
  for (const n of graph.nodes.values()) {
    if (n.type === 'decision' && (n.attrs.hit?.id === k || n.id.endsWith(`#${k}`))) return n
    if (n.type === 'fr' && n.id === k) return n
  }
  return null
}

function edgesOf(graph, { edgeClass = 'all', edgeType } = {}) {
  if (edgeType) return graph.byEdgeType.get(edgeType) || []
  if (edgeClass === 'strong') return graph.edges.filter((e) => EDGE_STRENGTH[e.type] === 'strong')
  return graph.edges
}

/** 一跳（或多跳）邻域。depth>1 沿限定边集扩展；返回 {nodes, edges}（含起点）。 */
export function graphNeighbors(graph, key, { depth = 1, edgeClass = 'all', edgeType } = {}) {
  const start = resolveGraphNode(graph, key)
  if (!start) return { found: false, nodes: [], edges: [] }
  const es = edgesOf(graph, { edgeClass, edgeType })
  const nset = new Set([start.id])
  const eset = new Set()
  let front = [start.id]
  for (let d = 0; d < depth && front.length; d++) {
    const nf = []
    for (const id of front) {
      for (const e of es) {
        let other = null
        if (e.s === id && graph.nodes.has(e.t)) other = e.t
        else if (e.t === id && graph.nodes.has(e.s)) other = e.s
        if (other === null || other === id) continue
        eset.add(e)
        if (!nset.has(other)) { nset.add(other); nf.push(other) }
      }
    }
    front = nf
  }
  return {
    found: true,
    nodes: [...nset].map((id) => graph.nodes.get(id)),
    edges: [...eset],
  }
}

/** 强边 BFS 寻路（中/弱边不参与——推理规则）。不可达显式 found:false。 */
export function graphPath(graph, keyA, keyB) {
  const a = resolveGraphNode(graph, keyA), b = resolveGraphNode(graph, keyB)
  if (!a || !b) return { found: false, reason: !a ? `起点未命中：${keyA}` : `终点未命中：${keyB}`, hops: [] }
  const strong = graph.edges.filter((e) => EDGE_STRENGTH[e.type] === 'strong')
  const prev = new Map([[a.id, null]])
  const q = [a.id]
  while (q.length) {
    const id = q.shift()
    if (id === b.id) break
    for (const e of strong) {
      let nx = null
      if (e.s === id && graph.nodes.has(e.t)) nx = e.t
      else if (e.t === id && graph.nodes.has(e.s)) nx = e.s
      if (nx && !prev.has(nx)) { prev.set(nx, { from: id, e }); q.push(nx) }
    }
  }
  if (!prev.has(b.id)) return { found: false, reason: '强边子集上不可达（中/弱边不参与寻路）', hops: [] }
  const hops = []
  let cur = b.id
  while (prev.get(cur)) { const p = prev.get(cur); hops.unshift(p.e); cur = p.from }
  return { found: true, hops }
}

/** 强边闭包（impact）：深度≤2 为设计契约上限；supersedes/module-dep 传递例外沿链多追一跳。
 *  返回 {closure, modules, decisionsAndFrs, rejectedReachable}——防复潮计数为 rejected ∪ 死路可达集。 */
export function graphImpact(graph, key) {
  const start = resolveGraphNode(graph, key)
  if (!start) return { found: false }
  const strong = graph.edges.filter((e) => EDGE_STRENGTH[e.type] === 'strong')
  // 主闭包：深度 2
  const closure = new Set([start.id])
  let front = [start.id]
  for (let d = 0; d < 2 && front.length; d++) {
    const nf = []
    for (const id of front) for (const e of strong) {
      let nx = null
      if (e.s === id && graph.nodes.has(e.t)) nx = e.t
      else if (e.t === id && graph.nodes.has(e.s)) nx = e.s
      if (nx && !closure.has(nx)) { closure.add(nx); nf.push(nx) }
    }
    front = nf
  }
  // 传递例外：闭包内节点上的 supersedes/module-dep 边再沿一跳（版本链/依赖闭包语义）
  for (const id of [...closure]) {
    for (const e of strong) {
      if (!TRANSMISSIVE_EDGES.has(e.type)) continue
      let nx = null
      if (e.s === id && closure.has(e.t)) continue
      if (e.s === id) nx = e.t
      else if (e.t === id) nx = e.s
      if (nx && !closure.has(nx)) closure.add(nx)
    }
  }
  const nodesOf = (type) => [...closure].filter((id) => graph.nodes.get(id)?.type === type).map((id) => graph.nodes.get(id))
  const rejectedReachable = [...closure]
    .map((id) => graph.nodes.get(id))
    .filter((n) => n?.type === 'decision' && (n.attrs.status === 'rejected' || n.attrs.hit?.deathPath))
  return {
    found: true,
    closure: [...closure],
    modules: nodesOf('module').map((n) => n.id),
    decisionsAndFrs: [...closure].filter((id) => ['decision', 'fr'].includes(graph.nodes.get(id)?.type)).map((id) => graph.nodes.get(id)),
    rejectedReachable,
  }
}

/** 孤儿检测：零度节点 + entry 型无路由无强边（doctor: graph-orphan-entry 消费）。 */
export function graphOrphans(graph) {
  const deg = new Set()
  for (const e of graph.edges) { deg.add(e.s); deg.add(e.t) }
  const out = []
  for (const n of graph.nodes.values()) {
    if (n.type === 'project') continue // project 恒零度（归属在 doc 节点属性，非边）
    if (n.type === 'entry') {
      const hasRoute = graph.edges.some((e) => e.t === n.id && e.type === 'route')
      const hasStrong = graph.edges.some((e) => (e.s === n.id || e.t === n.id) && EDGE_STRENGTH[e.type] === 'strong')
      if (!hasRoute && !hasStrong) out.push({ node: n, kind: 'entry-no-route-no-strong' })
    } else if (!deg.has(n.id)) {
      out.push({ node: n, kind: 'zero-degree' })
    }
  }
  return out
}

/** 悬空检测：路由/引用/锚点边指向不存在文件（doctor: graph-*-dangling-* 消费）。 */
/**
 * 悬空检测（doctor 消费）。口径（2026-10-09-graph-docrefs-noise 分层）：
 *  - 文档引用面（doc-refs/scan-refs，中强度）：裸文件名（无 /）不判——文档短引用合法且
 *    438 种裸名中 304 种多义不可盲连（config.py 各模块同名）；跨仓前缀（顶级目录本仓不存在，
 *    如 backend/frontend——平台代码在独立仓）单独计 crossRepo 不计本仓悬空。
 *  - 结构面（anchors/deliverables/test-binding/module-files，强边）：保持全判（跨仓目标
 *    aggregated 计入——锚点是机器声明，跨仓也有对账价值），但顶级目录不存在时标 crossRepo
 *    供 doctor 文案分流。
 * 返回条目 { edge, missing, strength, crossRepo }。
 */
export function graphDangling(graph, { existsFn = existsSync } = {}) {
  const out = []
  const rootDir = String(graph.root || '')
  const topExists = (p) => {
    const top = String(p).split('/')[0]
    if (!top || top === '.') return true
    return existsFn(join(rootDir, top)) || existsFn(top)
  }
  for (const e of graph.edges) {
    if (!['route', 'doc-refs', 'scan-refs', 'anchors', 'deliverables', 'test-binding', 'module-files'].includes(e.type)) continue
    const t = graph.nodes.get(e.t)
    const s = graph.nodes.get(e.s)
    const target = t?.type === 'file' || t?.type === 'test' ? t : (s?.type === 'file' ? s : null)
    if (!target) continue
    if (target.attrs?.isDir) continue
    const id = String(target.id)
    const isDocRef = e.type === 'doc-refs' || e.type === 'scan-refs'
    if (isDocRef && !id.includes('/')) continue // 裸文件名短引用：文档语境合法，不判悬空
    const crossRepo = !topExists(id)
    if (isDocRef && crossRepo) continue // 跨仓文档引用：目标活在独立仓，不计本仓悬空
    if (!existsFn(join(rootDir, id)) && !existsFn(id)) {
      out.push({ edge: e, missing: id, strength: EDGE_STRENGTH[e.type], crossRepo })
    }
  }
  return out
}

// ═══ 2026-10-08-graph-summary-nodes：summary 聚合 + nodes 搜索（平台仓阶段三依赖契约）═══
// 平台侧（multi-agent-platform 2026-10-08-platform-knowledge-graph）经 daemon RPC 直采本面。
// doctor 同源三判定（2026-10-08-graph-summary-consistency 收敛为真单一源）：graphModuleDocGaps /
// graphChangelogDanglings / graphOrphans+graphDangling 的判定逻辑只在 knowledge-graph.js 定义，
// doctor 六检查与 summary 四计数消费同一函数——「口径一处定义两处消费」由测试交叉断言钉死。

/** 模块文档缺口判定（doctor graph-module-doc-gap 单一源）：map 模块缺 describes 或 changelog-of 入边。 */
export function graphModuleDocGaps(graph) {
  const hasDescribes = new Set((graph.byEdgeType.get('describes') || []).map((e) => e.t))
  const hasChlog = new Set((graph.byEdgeType.get('changelog-of') || []).map((e) => e.t))
  const mapModules = [...graph.nodes.values()].filter((n) => n.type === 'module' && n.attrs.project && !n.attrs.fromFrDomain)
  return mapModules.filter((n) => !hasDescribes.has(n.id) || !hasChlog.has(n.id))
}

/** changelog 行悬空判定（doctor graph-changelog-dangling 单一源）：日期名目标不在 archive/ 也不在
 *  活跃 changes/（ql 目标豁免——quicklog 条目无目录形态，其家在 QUICKLOG md 文件）。 */
export function graphChangelogDanglings(graph, { existsFn = existsSync } = {}) {
  const specRoot = String(graph.root || '')
  const out = []
  for (const id of new Set((graph.byEdgeType.get('changelog-entry') || []).map((e) => e.t))) {
    if (/^\d{4}-\d{2}-\d{2}-/.test(id) && !existsFn(join(specRoot, 'changes', 'archive', id)) && !existsFn(join(specRoot, 'changes', id))) out.push(id)
  }
  return out
}

/** 登记仓前缀（graph 惰性缓存）：<specRoot>/projects/*.yaml 的 name: 字段——本 spec 树管理
 *  多仓时（register-repo 机制），跨仓交付路径（backend/**、frontend/**…）按前缀归到登记仓名下，
 *  不再落 _unmapped 大簇（2026-10-15-graph-registry-domain-split：真图 2183 未挂模块文件节点
 *  实测 1220 为跨仓前缀、421 为本仓 test 面）。无 projects 目录/解析失败 = 空集（fail-soft）。 */
function registryProjectPrefixes(graph) {
  if (graph._projPrefixes) return graph._projPrefixes
  const out = []
  try {
    const dir = join(String(graph.root || ''), 'projects')
    if (existsSync(dir)) {
      for (const f of readdirSync(dir)) {
        if (!f.endsWith('.yaml')) continue
        const m = /^name:\s*([\w-]+)\s*$/m.exec(readFileSync(join(dir, f), 'utf8'))
        if (m) out.push(m[1])
      }
    }
  } catch { /* projects 缺席/不可读 = 无登记前缀 */ }
  graph._projPrefixes = out
  return out
}

/** 节点 → 簇域（lite 总览聚类键 type×domain；缺省占位防散簇）。 */
function graphNodeDomain(graph, n) {
  switch (n.type) {
    case 'fr': case 'decision':
      return n.attrs.domain || '_unmapped'
    case 'file': {
      // module-files 精确挂接反查（多挂取最长模块 id——窄域优先）
      const mods = graph.edges.filter((e) => e.type === 'module-files' && e.t === n.id).map((e) => e.s.replace(/^module:/, ''))
      if (mods.length > 0) return mods.sort((a, b) => b.length - a.length)[0]
      // 登记仓前缀归属（2026-10-15-graph-registry-domain-split）：跨仓交付路径按 projects 登记
      // 名归簇（最长前缀优先、大小写不敏感——登记名 SillyHub vs 路径 sillyhub/ 实证）；本仓
      // 测试面归 _tests——残余 _unmapped 只剩真无归属面（module-map 覆盖缺口，可行动）
      const id = String(n.id)
      const idLower = id.toLowerCase()
      let best = ''
      for (const p of registryProjectPrefixes(graph)) {
        const pl = p.toLowerCase()
        if (idLower.startsWith(`${pl}/`) && pl.length > best.length) best = p
      }
      if (best) return best
      if (/^(test|tests)\//.test(id)) return '_tests'
      return '_unmapped'
    }
    case 'module':
      return n.id.replace(/^module:/, '')
    case 'doc':
      return n.attrs.kind || 'doc'
    case 'entry':
      return n.attrs.file || '_unmapped'
    case 'test': {
      const fr = graph.edges.find((e) => e.type === 'test-binding' && e.t === n.id)
      return (fr && graph.nodes.get(fr.s)?.attrs?.domain) || '_tests'
    }
    default: // project/change/ql：id 即域
      return n.id
  }
}

/** 全图聚合：规模/分布 + doctor 同源四计数 + clusters 簇代表（度数 top-5，度=全边入+出）。
 *  clustersLimit>0 时仅返回 count 前 N 簇（真图 800+ 簇，平台 lite 画布摆不下——消费方按需截断）。 */
export function graphSummary(graph, { existsFn = existsSync, clustersLimit = 0 } = {}) {
  const orphans = graphOrphans(graph).length
  const dangling = graphDangling(graph, { existsFn })
  const danglingRefs = dangling.length
  // 跨仓口径分流（2026-10-15-graph-dangling-crossrepo-split）：知识库集中管理仓、代码分仓存放
  // 是本体系常态拓扑——跨仓强边锚点（顶级目录本仓不存在）永不可在本仓解析却全数计入 dangling_refs，
  // 健康数字长期失真（本仓实证 2537 中 2472 为跨仓注记）。主计数与守恒口径不动（消费方零回归），
  // 增加分流字段：breakdown.cross_repo=跨仓注记数、dangling_refs_local=本仓可行动悬空数。
  const danglingCrossRepo = dangling.filter((d) => d.crossRepo).length
  // 分强度计数（附加字段——dangling_refs 是两类之和，消费方对账 doctor 时按 breakdown 拆）
  const danglingBreakdown = dangling.reduce((a, d) => {
    if (EDGE_STRENGTH[d.edge.type] === 'strong') a.strong_anchors++
    else if (EDGE_STRENGTH[d.edge.type] === 'medium') a.medium_doc_refs++
    return a
  }, { strong_anchors: 0, medium_doc_refs: 0 })
  danglingBreakdown.cross_repo = danglingCrossRepo
  const moduleDocGaps = graphModuleDocGaps(graph).length
  const changelogDanglings = graphChangelogDanglings(graph, { existsFn }).length
  // clusters：type×domain 聚簇，representatives 度数 top-5（同度按 id 字典序稳序）
  const deg = new Map()
  for (const e of graph.edges) {
    deg.set(e.s, (deg.get(e.s) || 0) + 1)
    deg.set(e.t, (deg.get(e.t) || 0) + 1)
  }
  const buckets = new Map()
  for (const n of graph.nodes.values()) {
    const key = `${n.type}:${graphNodeDomain(graph, n)}`
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(n)
  }
  const allClusters = [...buckets.entries()].map(([key, ns]) => ({
    key,
    label: key.slice(key.indexOf(':') + 1),
    count: ns.length,
    representatives: [...ns]
      .sort((a, b) => (deg.get(b.id) || 0) - (deg.get(a.id) || 0) || a.id.localeCompare(b.id))
      .slice(0, 5)
      .map((n) => ({ id: n.id, type: n.type, label: n.label })),
  })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
  const clusters = clustersLimit > 0 ? allClusters.slice(0, clustersLimit) : allClusters
  return {
    nodes: graph.stats.nodeCount,
    edges: graph.stats.edgeCount,
    byType: graph.stats.byNodeType,
    byEdge: graph.stats.byEdgeType,
    orphans,
    module_doc_gaps: moduleDocGaps,
    changelog_danglings: changelogDanglings,
    dangling_refs: danglingRefs,
    // 本仓可行动悬空（附加字段，跨仓口径分流）：dangling_refs − 跨仓注记——治理动作只看这个数
    dangling_refs_local: danglingRefs - danglingCrossRepo,
    // dangling_refs 构成（附加字段，向后兼容）：doctor graph-dangling-anchor（强）+ graph-doc-dangling-ref（中）之和；
    // cross_repo=跨仓注记数（顶级目录本仓不存在——目标活在独立仓，单列不对账）
    dangling_refs_breakdown: danglingBreakdown,
    clusters,
  }
}

/** 全图粗分组（原型 prototype-data-gen.cjs comm() 逐行移植——2026-10-09-knowledge-graph-fullmap Grill F-01 钉死口径：
 *  decision/fr 按域、module/doc 单组、file 按顶级目录、change、ql、其余"其他"；星系数=comm() 实际分组数（真图实测 150-175，原型视觉即如此）。
 *  禁用 summary 细簇（883 簇会把主环撑到 ~8900px 退化均匀散点）。 */
function graphCommunity(n) {
  if (n.type === 'decision') return '决策域/' + (n.attrs.domain || '_unmapped')
  if (n.type === 'fr') return 'FR域/' + (n.attrs.domain || '_unmapped')
  if (n.type === 'module') return '模块'
  if (n.type === 'file') return '文件/' + (n.id.includes('/') ? n.id.split('/')[0] : '.')
  if (n.type === 'doc') return '文档'
  if (n.type === 'change') return '变更'
  if (n.type === 'ql') return 'quicklog'
  return '其他'
}

/** 全图确定性布局（原型 sunflower 摆位逐行移植，常量固化）：
 *  簇按 count 降序（同数按组名字典序稳序）；主环半径 sqrt(gi+1)*300、簇相位 gi*2.39999；
 *  簇内半径 16*sqrt(j+1)（j=节点序）、角 j*2.39999+gi；坐标 Math.round。
 *  确定性为硬约束（同输入逐位一致）；与原型生成器逐位等价非约束（稳序差异）。 */
export function layoutFullGraph(graph) {
  const groups = new Map()
  for (const n of graph.nodes.values()) {
    const k = graphCommunity(n)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(n)
  }
  const gArr = [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  const pos = new Map()
  gArr.forEach(([k, arr], gi) => {
    const gc = Math.sqrt(gi + 1) * 300, ga = gi * 2.39999
    const cx = Math.cos(ga) * gc, cy = Math.sin(ga) * gc
    arr.forEach((n, j) => {
      const r = 16 * Math.sqrt(j + 1), a = j * 2.39999 + gi
      pos.set(n.id, { x: Math.round(cx + Math.cos(a) * r), y: Math.round(cy + Math.sin(a) * r) })
    })
  })
  return { pos, groups: gArr.map(([k, a]) => [k, a.length]) }
}

/** 节点搜索：id/label 不区分大小写包含匹配，limit 钳 1-50（平台锚点自动补全数据源）。 */
export function graphNodesSearch(graph, search, limit = 20) {
  const q = String(search || '').toLowerCase()
  const n = Math.min(Math.max(Number.isInteger(limit) ? limit : 20, 1), 50)
  const nodes = []
  if (q) {
    for (const node of graph.nodes.values()) {
      if (node.id.toLowerCase().includes(q) || node.label.toLowerCase().includes(q)) {
        nodes.push({ id: node.id, type: node.type, label: node.label })
        if (nodes.length >= n) break
      }
    }
  }
  return { count: nodes.length, nodes }
}

// ═══════════════════════════════════════════════════════════════
// scope 遍历召回（task-03，FR-04 承接 FR-cli-entry-234）
// 层序：路由 → 平台向量 → scope 遍历 → 本地词片 → 空。
// 入口键=机器算（D-004）：scope 文件集由调用方传（变更面 touched / decisions.md 锚点提取），
// 不解析 agent 自由文本。三闸（D-006）：scope 缺省/空→整层跳过；只走强边；decisionHits≤20、entries≤3。
// ═══════════════════════════════════════════════════════════════

/** scope 文件集 → 可达知识集（decisionHits 形态 + entries 素材）。
 *  遍历：file ←anchors← decision/FR（直连，score=2）；supersedes 链一跳；
 *  file ←doc-refs← 手工条目（section 级正文路径，medium 直证边 → entries）；
 *  两跳防复潮：file ←deliverables← change ←from-change← rejected/deathPath 决策（score=1）。
 *  排序：rejected/死路优先 → direct>two-hop → 变更名日期降序 → id。引擎 cap 20。 */
export function scopeRecall(graph, scopeFiles) {
  const scopes = [...new Set((Array.isArray(scopeFiles) ? scopeFiles : [scopeFiles]).map(posix).filter(Boolean))]
  if (scopes.length === 0) return null
  const scopeSet = new Set(scopes)
  const strong = graph.edges.filter((e) => EDGE_STRENGTH[e.type] === 'strong')
  const reachable = new Set()
  // 一跳：文件 ←anchors← 决策/FR
  for (const e of strong) {
    if (e.type === 'anchors' && scopeSet.has(posix(e.t))) reachable.add(e.s)
    // 变更维：scope 命中变更交付面（scope 可能传变更名而非文件——调用方宽松契约）
    if (e.type === 'deliverables' && scopeSet.has(posix(e.s))) reachable.add(e.t)
  }
  // supersedes 链一跳（版本链追新/旧）
  for (const id of [...reachable]) {
    for (const e of strong) {
      if (e.type !== 'supersedes') continue
      if (e.s === id && graph.nodes.has(e.t)) reachable.add(e.t)
      else if (e.t === id && graph.nodes.has(e.s)) reachable.add(e.s)
    }
  }
  // 手工条目 doc-refs（FR-01）：medium 边显式消费——不进 strong 集，graphPath/impact 语义不动
  const entryReachable = new Set()
  for (const e of graph.edges) {
    if (e.type !== 'doc-refs' || !scopeSet.has(posix(e.t))) continue
    const n = graph.nodes.get(e.s)
    if (n && n.type === 'entry') entryReachable.add(e.s)
  }
  // 两跳防复潮（FR-02）：file ←deliverables← change ←from-change← 决策，只收 rejected/deathPath
  const changesOf = new Set()
  for (const e of graph.edges) {
    if (e.type === 'deliverables' && scopeSet.has(posix(e.t))) changesOf.add(e.s)
  }
  const twoHop = new Set()
  for (const e of graph.edges) {
    if (e.type !== 'from-change' || !changesOf.has(e.t)) continue
    const n = graph.nodes.get(e.s)
    if (!n || n.type !== 'decision') continue
    const h = n.attrs.hit || {}
    if (h.status === 'rejected' || h.deathPath) twoHop.add(e.s)
  }
  const decisions = []
  for (const id of reachable) {
    const n = graph.nodes.get(id)
    if (!n) continue
    if (n.type === 'decision') decisions.push(n)
    // 注：FR 不参与 scope 两跳（图中无内部 anchors/deliverables 边指向 FR 节点；FR 召回由
    // 域路由 digest（readActiveFrDigest + rankFrDigestForInjection）承载——
    // 2026-11-02-knowledge-engine-tail 删除恒 0 的 frCount 字段）
  }
  // decisionHits：parseDecisionEntries 原生形态（attrs.hit 直出）+ score（direct=2/two-hop=1，
  // 渲染面 h.status==='rejected' && score>0 过滤器依赖）
  const changeDate = (c) => {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(c || ''))
    return m ? m[1] : ''
  }
  const hits = []
  const seen = new Set()
  const pushHit = (n, score, via) => {
    const base = n.attrs.hit || {}
    // 幽灵/畸形过滤（2026-11-02-knowledge-fusion FR-02）：supersedes 链上的 ghost 决策节点
    // 无 attrs.hit——真实库已复现 {file:undefined,id:undefined} 的畸形 hit 扩散到消费面
    if (n.attrs.ghost || !base.file || !base.id) return
    // 去重键含 change（2026-11-02-scope-recall 评审 P2）：D-id 是变更内局部号，跨变更同号常见——
    // 只按 file#id 去重会让 implemented 直连条目抢先占用键、吞掉 rejected 两跳（渲染面失效）
    const key = `${base.file}#${base.id}#${base.change || ''}`
    if (seen.has(key)) return
    seen.add(key)
    hits.push({ ...base, file: base.file, score, via })
  }
  for (const n of decisions) pushHit(n, 2, 'direct')
  for (const id of twoHop) {
    const n = graph.nodes.get(id)
    if (n) pushHit(n, 1, 'two-hop')
  }
  const death = (h) => h.status === 'rejected' || h.deathPath
  hits.sort((a, b) => (Number(death(b)) - Number(death(a)))
    || (b.score - a.score)
    || (changeDate(b.change) > changeDate(a.change) ? 1 : changeDate(b.change) < changeDate(a.change) ? -1 : 0)
    || String(a.id).localeCompare(String(b.id)))
  if (hits.length > 20) hits.length = 20
  // 手工条目（FR-01）：doc-refs 命中的 entry 节点，cap 3
  const entries = [...entryReachable].map((id) => {
    const n = graph.nodes.get(id)
    const a = n.attrs || {}
    const file = a.file || String(id).replace(/^entry:/, '').split('#')[0]
    return { category: a.category || 'Scoped', keywords: ['scope'], file, anchor: a.anchor || '', display: a.display || n.label }
  }).slice(0, 3)
  return { decisionHits: hits, entries, scopeSize: scopes.length }
}

/** scopeRecall → matchKnowledge 同构四键返回（knowledge-vector 消费——策略面全本地解析）。
 *  entries-only 场景（只命中手工条目、无决策）也必须返回——不得因 decisionHits 空整层短路。 */
export function buildScopeRecallResult(recall) {
  if (!recall || (recall.decisionHits.length === 0 && recall.entries.length === 0)) return null
  return {
    matched: true,
    entries: recall.entries,
    report: `Status: scope-traversal matched (${recall.decisionHits.length} decisions, ${recall.entries.length} entries from ${recall.scopeSize} scope files)`,
    json: {
      matched: true, entry_count: recall.entries.length, scope: true,
      entries: recall.entries.map((e) => ({ file: e.file, anchor: e.anchor, keywords: e.keywords, category: e.category })),
    },
    decisionHits: recall.decisionHits,
  }
}

// ═══════════════════════════════════════════════════════════════
// 检索融合（2026-11-02-knowledge-fusion）
// 路由命中原先 early-return，scope 层（热文件触达的 rejected/手工条目）永远不可达。
// 契约（子代理审查修正版）：只追加不重排——base 的 decisionHits/entries 原对象原序不动，
// scope 独有命中进 scopeDecisionHits/scopeEntries（带 via provenance）；不做跨通道 score
// 排序（路由 Jaccard / scope 2/1 / 向量 / 词片尺度不可比）；空 scope/零命中返回 base 原对象。
// ═══════════════════════════════════════════════════════════════

/** 融合纯函数：base 路由结果 + recall（scopeRecall）→ 追加字段的新对象；无可追加时返回 base。 */
export function fuseScopeRecall(base, recall) {
  if (!base || !base.matched || !recall) return base
  const dKey = (h) => `${h.file}#${h.id}#${h.change || ''}`
  const eKey = (e) => (e.anchor ? `${e.file}#${e.anchor}` : e.file)
  const seenD = new Set((base.decisionHits || []).map(dKey))
  const seenE = new Set((base.entries || []).map(eKey))
  const addD = []
  for (const h of recall.decisionHits || []) {
    if (!h || !h.file || !h.id) continue // 畸形命中过滤（ghost 已在 scopeRecall 侧滤）
    const k = dKey(h)
    if (seenD.has(k)) continue
    seenD.add(k)
    addD.push({ ...h, via: h.via || 'scope' })
    if (addD.length >= 20) break
  }
  const addE = []
  for (const e of recall.entries || []) {
    if (!e || !e.file) continue
    const k = eKey(e)
    if (seenE.has(k)) continue
    seenE.add(k)
    addE.push({ ...e, via: 'scope' })
    if (addE.length >= 3) break
  }
  if (addD.length === 0 && addE.length === 0) return base
  return {
    ...base,
    ...(addD.length > 0 ? { scopeDecisionHits: addD } : {}),
    ...(addE.length > 0 ? { scopeEntries: addE } : {}),
    scopeFused: { decisions: addD.length, entries: addE.length },
  }
}

/** 键规整：机器键（design 交付清单/allowed_paths/target_files）→ 图内精确文件路径。
 *  过滤 glob、目录前缀（尾斜杠）、无扩展名形态；POSIX 归一去重。宁空不造（不猜前缀展开）。 */
export function graphPathCandidates(files) {
  const out = []
  const seen = new Set()
  for (const raw of Array.isArray(files) ? files : [files]) {
    const p = String(raw || '').trim().replace(/\\/g, '/').replace(/^\.\//, '')
    if (!p || /[?*[{\]]/.test(p)) continue
    if (p.endsWith('/')) continue
    if (!/\.[A-Za-z0-9]{1,10}$/.test(p)) continue
    if (seen.has(p)) continue
    seen.add(p)
    out.push(p)
  }
  return out
}

/** 进程级图 memo（CLI 短进程生命周期）：路由命中后的融合每次多付 ~45ms 图读取，
 *  同进程多次调用（多 Wave）复用同一图对象。
 *  注（2026-11-02-knowledge-engine-tail FR-03）：本 memo 无失效机制——长驻消费方（daemon 等）
 *  需自行调用 buildKnowledgeGraph 或注入失效；standalone 分支保持 buildKnowledgeGraph 指纹缓存。
 *  2026-12-31-flow-start-knowledge-perf FR-01：热路径入口改 stale-while-revalidate——指纹失配
 *  但存在版本匹配旧缓存时立即返回旧图并后台异步刷新；无旧缓存时预算内尝试同步构建，超预算
 *  降级返回 null（调用方跳过 scope 融合）、写 knowledge-graph.degrade.json 留痕并后台刷新，
 *  不无界阻塞（平台仓冷全量 ~75s 实测）。SILLYSPEC_HOT_CACHE=off 保持旧同步构建语义。 */
const graphMemo = new Map()
export function getKnowledgeGraph(specRoot, opts = {}) {
  const key = String(specRoot || '')
  if (graphMemo.has(key)) return graphMemo.get(key)
  if (process.env.SILLYSPEC_HOT_CACHE === 'off') {
    const g = buildKnowledgeGraph(specRoot)
    graphMemo.set(key, g)
    return g
  }
  const fingerprint = knowledgeGraphFingerprint(specRoot)
  if (fingerprint) {
    const cached = readHotCache(graphCachePath(specRoot), { version: GRAPH_CACHE_VERSION, fingerprint, ttlMs: 0 })
    if (cached && Array.isArray(cached.nodes) && Array.isArray(cached.edges)) {
      const g = reviveGraph(cached, specRoot)
      graphMemo.set(key, g)
      return g
    }
  }
  // stale-while-revalidate：版本匹配旧缓存（指纹失配）立即服务 + 后台刷新
  const stale = readStaleGraphCache(specRoot)
  if (stale) {
    const g = reviveGraph(stale, specRoot)
    graphMemo.set(key, g)
    triggerBackgroundGraphRefresh(specRoot, opts)
    return g
  }
  // 无旧缓存：预算内尝试同步构建（小仓即时完成；大仓超预算降级跳过 scope 融合并留痕）
  const budgetMs = Number.isFinite(opts.budgetMs) && opts.budgetMs >= 0 ? opts.budgetMs : GRAPH_BUILD_BUDGET_MS
  try {
    const g = buildKnowledgeGraphFresh(specRoot, { deadline: Date.now() + budgetMs })
    const after = knowledgeGraphFingerprint(specRoot)
    if (fingerprint && after && JSON.stringify(fingerprint) === JSON.stringify(after)) {
      writeGraphCache(specRoot, after, g)
    }
    graphMemo.set(key, g)
    return g
  } catch (e) {
    if (e && e.code === 'GRAPH_BUILD_BUDGET_EXCEEDED') {
      recordGraphDegrade(specRoot, 'budget-exceeded')
      try { console.warn('⚠️ 知识图谱冷缓存同步构建超时——本次跳过 scope 融合（已触发后台重建）') } catch { /* 输出失败无碍降级 */ }
      triggerBackgroundGraphRefresh(specRoot, opts)
      return null
    }
    throw e
  }
}

/** 同步融合入口：matchKnowledge（路由+词片回退）→ scope 融合 → 失败原样返回路由结果。
 *  execute step / Wave 的同步注入路径使用；不改 matchKnowledge 默认语义。 */
export function matchKnowledgeWithScope(indexDir, query, opts = {}) {
  const base = matchKnowledge(indexDir, query, { includeResolved: opts.includeResolved })
  const scopeFiles = graphPathCandidates(opts.scopeFiles || [])
  if (!base || !base.matched || scopeFiles.length === 0) return base
  try {
    const specRoot = String(indexDir).replace(/[\\/]knowledge[\\/]?$/, '')
    const graph = getKnowledgeGraph(specRoot, opts.graphOpts)
    if (!graph) return base // 降级：跳过 scope 融合（图谱冷/超预算）
    const recall = scopeRecall(graph, scopeFiles)
    return fuseScopeRecall(base, recall) || base
  } catch {
    return base // fail-soft：scope 构建失败不掉词片回退（FR-05）
  }
}

/** scope 展示面遥测引用（2026-11-02-knowledge-engine-tail FR-02）：三处注入点统一口径——
 *  只记实际展示子集（scope 否决 rejected/deathPath top3 + scopeEntries top3），按 ref 去重。
 *  独立字段 scopeMatchedFiles，不并入 matchedFiles（否则 knowledge-stats 的 neverHit 失真）。
 *  includeRejected：flow 有否决独立小节 → true；prompt/execute 渲染器只展示 scopeEntries → false
 *  （评审 P2-2：遥测必须与实际渲染面对齐，不得记录未展示的条目）。 */
export function scopeTelemetryRefs(result, { includeRejected = true } = {}) {
  const shown = [
    ...(includeRejected
      ? ((result && result.scopeDecisionHits) || []).filter((h) => isRecallRelevant(h)).slice(0, 3)
      : []),
    ...((result && result.scopeEntries) || []).slice(0, 3),
  ]
  return [...new Set(shown.map((x) => {
    if (!x) return ''
    if (x.id) return `${x.file}#${x.id}`
    return x.anchor ? `${x.file}#${x.anchor}` : x.file
  }).filter(Boolean))]
}

/** 变更 decisions.md（九字段形态）「锚点：」字段 → scope 文件集（complete 门的需求期机器键，D-004）。
 *  兼容列表行（`- 锚点：src/x.js:12`）与裸行（`锚点：src/x.js`——归档蒸馏域文件形态）。 */
export function scopeFromDecisionsMd(text) {
  const out = new Set()
  for (const m of String(text || '').replace(/\r\n/g, '\n').matchAll(/^(?:-\s*)?锚点\s*[：:]\s*(.+)$/gm)) {
    for (const p of anchorFilePaths(m[1])) out.add(p)
  }
  return [...out]
}

/** decisions.md「模块域：」字段 → 模块 id 集（剥 NEW: 前缀——规划中模块按裸名入键，未入图由调用方跳过）。 */
function moduleIdsFromDecisionsMd(text) {
  const out = new Set()
  for (const m of String(text || '').replace(/\r\n/g, '\n').matchAll(/^(?:-\s*)?模块域\s*[：:]\s*(.+)$/gm)) {
    for (const raw of m[1].split(/[,，、]/)) {
      const v = raw.trim().replace(/^NEW:/, '')
      if (v) out.add(v)
    }
  }
  return [...out]
}

/** 方案步防复潮可达集（2026-10-09-brainstorm-impact-antirevival）：decisions.md 结构键
 *  （锚点：路径 ∪ 模块域：模块 id——均为 CLI 校验字段，D-004 机器键纪律）→ 逐键 graphImpact
 *  闭包 → rejected∪死路 条目去重合并。条目=parseDecisionEntries 原生形态 + viaImpact:true
 *  （消费方零重解析；结构可达即防复潮先验，与词面 score 无关）。键未入图（NEW: 未落地模块/
 *  幻路径）静默跳过；空文本/零可达 → []。 */
export function impactFromDecisionsMd(graph, text) {
  const keys = [...new Set([...scopeFromDecisionsMd(text), ...moduleIdsFromDecisionsMd(text).map((m) => `module:${m}`)])]
  const out = []
  const seen = new Set()
  for (const k of keys) {
    const node = resolveGraphNode(graph, k)
    if (!node) continue
    const imp = graphImpact(graph, node.id)
    for (const n of imp.rejectedReachable || []) {
      const dedupe = `${n.attrs.hit?.file}#${n.attrs.hit?.id}#${n.attrs.hit?.change || ''}`
      if (seen.has(dedupe)) continue
      seen.add(dedupe)
      out.push({ ...n.attrs.hit, viaImpact: true, impactKey: k })
    }
  }
  return out
}

// ═══════════════════════════════════════════════════════════════
// CLI 子命令（task-02）——stages/knowledge.js 懒加载（classify 同款）。
// 输出沿知识命令族全 JSON 约定（{ok,...data}）；人类可读摘要行内嵌 summary 字段。
// ═══════════════════════════════════════════════════════════════

const GRAPH_USAGE = '用法：sillyspec knowledge graph <summary|nodes|dump|neighbors|path|impact|orphans|dangling> [锚点...] [--search <模糊>] [--limit N] [--edges <边型>] [--depth N] [--local]；dump 需 --layout；dangling --local 只列本仓悬空（跨仓注记单列不对账）'

export async function cmdKnowledgeGraph(dir, args, opts = {}) {
  const out = (ok, data, error) => console.log(JSON.stringify({ ok, ...(data || {}) , ...(error ? { error } : {}) }, null, 2))
  const rest = Array.isArray(args) ? args.filter((a) => !String(a).startsWith('--')) : []
  const flag = (name) => {
    const i = args.indexOf(name)
    return i >= 0 && args[i + 1] && !String(args[i + 1]).startsWith('--') ? args[i + 1] : null
  }
  const sub = rest[0] || ''
  const edgeType = flag('--edges')
  const depth = parseInt(flag('--depth') || '1', 10)
  // resolveKnowledgeDir 同款口径（stages/knowledge.js）：specDir 优先，缺省 <cwd>/.sillyspec
  const specRoot = opts.specDir || join(dir, '.sillyspec')
  const knowledgeDir = join(specRoot, 'knowledge')

  if (!['summary', 'nodes', 'dump', 'neighbors', 'path', 'impact', 'orphans', 'dangling'].includes(sub)) {
    out(false, {}, { code: 'graph_usage', usage: GRAPH_USAGE, subcommand: sub })
    return
  }
  const graph = buildKnowledgeGraph(specRoot)
  const brief = (n) => `${n.type}  ${n.label}`

  if (sub === 'summary') {
    const cl = parseInt(flag('--clusters') || '0', 10)
    const s = graphSummary(graph, { clustersLimit: Number.isInteger(cl) && cl > 0 ? cl : 0 })
    return out(true, {
      query: { sub, clusters: s.clusters.length },
      stats: s,
      summary: [
        `节点 ${s.nodes} · 边 ${s.edges}`,
        `孤儿 ${s.orphans} · 模块文档缺口 ${s.module_doc_gaps} · changelog 悬空 ${s.changelog_danglings} · 悬空引用 ${s.dangling_refs}（本仓 ${s.dangling_refs_local} · 跨仓注记 ${s.dangling_refs_breakdown.cross_repo}——目标仓不在本仓，单列不对账）`,
        `簇 ${s.clusters.length} 个（最大 ${s.clusters[0]?.key ?? '—'} × ${s.clusters[0]?.count ?? 0}）`,
      ],
    })
  }
  if (sub === 'dump') {
    if (!args.includes('--layout')) return out(false, {}, { code: 'layout_required', usage: GRAPH_USAGE })
    const { pos, groups } = layoutFullGraph(graph)
    const stats = graphSummary(graph)
    return out(true, {
      query: { sub, layout: true },
      nodes: [...graph.nodes.values()].map((n) => {
        const p = pos.get(n.id)
        return { id: n.id, type: n.type, label: n.label, x: p.x, y: p.y }
      }),
      edges: graph.edges.map((e) => ({ s: e.s, t: e.t, type: e.type, strength: EDGE_STRENGTH[e.type] })),
      stats,
      summary: [`节点 ${stats.nodes} · 边 ${stats.edges}`, `星系 ${groups.length} 个（最大 ${groups[0]?.[0] ?? '—'} × ${groups[0]?.[1] ?? 0}）`],
    })
  }
  if (sub === 'nodes') {
    const search = flag('--search')
    const limit = parseInt(flag('--limit') || '20', 10)
    if (!search) return out(false, {}, { code: 'search_required', usage: GRAPH_USAGE })
    const r = graphNodesSearch(graph, search, limit)
    return out(true, {
      query: { sub, search, limit: Math.min(Math.max(Number.isInteger(limit) ? limit : 20, 1), 50) },
      count: r.count,
      summary: r.nodes.slice(0, 5).map((n) => `→ ${brief(n)}`),
      nodes: r.nodes,
    })
  }
  if (sub === 'neighbors') {
    const key = rest[1]
    if (!key) return out(false, {}, { code: 'anchor_required', usage: GRAPH_USAGE })
    const r = graphNeighbors(graph, key, { depth: Number.isInteger(depth) && depth > 0 ? Math.min(depth, 3) : 1, edgeType: edgeType || undefined })
    if (!r.found) return out(false, {}, { code: 'node_not_found', key })
    return out(true, {
      query: { sub, key, edges: edgeType || 'all' },
      summary: r.nodes.slice(1).map((n) => `→ ${brief(n)}`),
      nodes: r.nodes.map((n) => ({ id: n.id, type: n.type, label: n.label })),
      edges: r.edges.map((e) => ({ s: e.s, t: e.t, type: e.type, strength: EDGE_STRENGTH[e.type] })),
    })
  }
  if (sub === 'path') {
    const a = rest[1], b = rest[2]
    if (!a || !b) return out(false, {}, { code: 'two_anchors_required', usage: GRAPH_USAGE })
    const r = graphPath(graph, a, b)
    return out(true, {
      query: { sub, from: a, to: b },
      found: r.found,
      reason: r.reason || '',
      hop_count: r.hops.length,
      summary: r.found ? r.hops.map((e, i) => `${i === 0 ? resolveGraphNode(graph, a)?.label ?? a : ''} —${e.type}→ ${graph.nodes.get(e.t)?.label ?? e.t}`) : [r.reason],
      hops: r.hops.map((e) => ({ s: e.s, t: e.t, type: e.type })),
    })
  }
  if (sub === 'impact') {
    const key = rest[1]
    if (!key) return out(false, {}, { code: 'anchor_required', usage: GRAPH_USAGE })
    const r = graphImpact(graph, key)
    if (!r.found) return out(false, {}, { code: 'node_not_found', key })
    return out(true, {
      query: { sub, key, rule: '强边闭包 深度≤2 + supersedes/module-dep 传递例外' },
      summary: [
        `闭包 ${r.closure.length} 节点`,
        `触及模块：${r.modules.map((m) => m.replace(/^module:/, '')).join('、') || '—'}`,
        `锚定决策/FR ${r.decisionsAndFrs.length}`,
        `防复潮可达（rejected∪死路）${r.rejectedReachable.length}`,
      ],
      closure: r.closure,
      modules: r.modules,
      decisions_and_frs: r.decisionsAndFrs.map((n) => ({ id: n.id, type: n.type, status: n.attrs.status || n.attrs.hit?.status || '' })),
      rejected_reachable: r.rejectedReachable.map((n) => ({ id: n.id, title: n.label, reason: (n.attrs.hit?.reason || '').slice(0, 80) })),
    })
  }
  if (sub === 'orphans') {
    const list = graphOrphans(graph)
    return out(true, {
      query: { sub },
      count: list.length,
      summary: list.map((f) => `⚠️ ${f.kind}  ${f.node.label}`),
      orphans: list.map((f) => ({ id: f.node.id, type: f.node.type, kind: f.kind })),
    })
  }
  // dangling（--local 过滤跨仓注记：治理动作只看本仓可解析面——跨仓目标活在独立仓）
  const localOnly = args.includes('--local')
  const allDangling = graphDangling(graph)
  const crossRepoCount = allDangling.filter((d) => d.crossRepo).length
  const list = localOnly ? allDangling.filter((d) => !d.crossRepo) : allDangling
  return out(true, {
    query: { sub, local: localOnly || undefined },
    count: list.length,
    summary: list.map((d) => `⚠️ ${d.edge.type}（${d.strength}） ${d.edge.s} → ${d.missing}${d.crossRepo ? ' 〔跨仓注记〕' : ''}`),
    dangling: list.map((d) => ({ edge: d.edge, missing: d.missing, strength: d.strength })),
    // 口径分流（附加字段）：本仓可行动数 + 跨仓注记数单列不对账；--local 时 count 即本仓数
    dangling_refs_local: allDangling.length - crossRepoCount,
    cross_repo: crossRepoCount,
  })
}
