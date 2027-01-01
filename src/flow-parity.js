/**
 * flow-parity.js — 轻量变更资产对齐三件（2026-09-25-thin-parity-assets，能力/资产对照表终核收口）。
 *
 * ① reconcileModuleDocs：模块文档同步对账——厚道 module-impact 死信门的轻量变更等价物（advisory）：
 *    交付文件命中模块图 → 点名模块与文档路径；模块代码变了而文档未动 → 强提示。模块文档是
 *    后续变更 module 命中/门禁收窄/知识注入的原料（verify -68% 那笔账的来源），失供是复利折旧。
 *    （2026-09-27-thin-module-scope-persist：同一计算增加结构化返回面 modules/uncoveredDirs/
 *    moduleMaps，随 change-patch.json 落盘供平台展示轻量变更影响模块范围。）
 * ② renderVerifyReceipt：verify-result 机器回执——人类可读收口结论（实测面/评审/绑定/冻结 sha），
 *    厚道有轻量变更缺的审计资产；机器合成勿手改。
 * ③ harvestSlot4Decision：design 槽4（风险与死路）实质作答收割合成 decisions.md——轻量变更决策
 *    产出为零的补口（死路与风险取舍正是 decisions.md 该记的内容；已有文件不覆盖）。
 * ④ writeCloseTraceArtifacts / buildThinSnapshotRows：收口留痕单套写
 *    （2026-10-09-close-trace-single-set）——thin flow done 与 heavy execute --done 共用
 *    一处只写 change.patch + change-patch.json 两件（对账面并入 scopeAudit 子对象；
 *    此前 2026-10-07-unify-close-trace 的四件双轨形态收口为单套，旧名读侧兼容兜存量）。
 * ⑤⑥⑦ evaluateModuleGate / appendChangeIndexEntries / renderThinDocsDebt
 *    （2026-10-12-thin-module-gate-and-feed 三档）：未登记目录软门判定（拦但可签收）、
 *    命中模块变更索引机械回写（sidecar 优先、幂等）、start 注入面欠账事实行（提示前移）。
 */
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { modulePathMatches } from './modules.js'
import { join, relative, dirname, isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { splitOwnVsForeignDiffFiles, commitAttributionForChange, isForeignByCommit, isOwnCommitForChange, COMMIT_LOG_ARGS, parseCommitLog } from './foreign-declared.js'
import { collectModuleMaps, normalizeMapPath } from './module-resolve.js'
import { computeDocsDebt, spawnDocsDebtWarm } from './docs-debt.js'
import { anchorBackfillCandidate } from './decision-distill.js'
import { writeAtomicSync } from './fs-atomic.js'
import { resolveLocalYaml } from './config-cat.js'
import { readGitNameOnlyZ } from './git-helper.js'
import { snapshotStatusZ, sharedDeletedPaths } from './flow-snapshot.js'
import { withReceipt } from './write-claims.js'
import { computeOwnershipDigest, ownershipHasOwn, workingHunkAnchors, anchorsCoveredBy } from './change-ownership.js'

const toPosixPath = (p) => String(p || '').replace(/\\/g, '/')

/** ownership 快照可用（传入且非 legacyFallback）才走归属口径；否则 null → 调用方旧实现。 */
const activeOwnership = (ownership) => (ownership && ownership.legacyFallback !== true && Array.isArray(ownership.files) ? ownership : null)
import { normalizePath } from './change-list.js'
import { readV2SectionAnswer } from './flow-review.js'
import { DESIGN_QUESTIONS } from './flow-draft.js'
import { pathMatches, scopeEntryMatches } from './change-list.js'
import { classifyToolScaffold, filterDeliverableFiles } from './worktree-apply.js'
import { deriveChangeTitle } from './quicklog.js'

/**
 * 模块文档对账（advisory）+ 结构化落盘面（2026-09-27-thin-module-scope-persist）。
 * @param cwd 仓库根（子项目前缀判定 + specBase→仓根相对换算）
 * @param ownFiles 交付文件（posix；.sillyspec/ 治理面内部滤除——模块命中只对账代码交付面，
 * 否则本变更目录工件会污染未登记清单）
 * @param committedRaw 含 .sillyspec 的原始提交面（仓根相对——模块文档是否随变更更新以此判定）
 * @returns {{lines: string[], hits: number,
 *   modules: Array<{id: string, files: number, doc: string|null, docTouched: boolean, docMissing: boolean}>,
 *   uncoveredDirs: Array<{dir: string, files: number}>, moduleMaps: string[]}}
 *   lines 为空=无命中零输出；结构化三键恒在场（无图/零命中=空数组），随 change-patch.json 落盘。
 * 口径对齐 module-resolve.collectModuleMaps（2026-09-27-thin-module-scope-persist 修复旧实现
 * 四缺陷：js-yaml 顶层迭代不进 modules: 包层致命中恒 0、字母序取首个项目图致多项目仓读错图、
 * 子项目 paths 前缀缺失、docTouched 拿 specBase 相对路径比仓根相对 committedRaw 恒 false）。
 */
export function reconcileModuleDocs({ cwd, specBase, ownFiles, committedRaw }) {
  let maps = []
  try { maps = collectModuleMaps({ cwd: cwd || specBase, specBase }) } catch { maps = [] }
  if (maps.length === 0) return { lines: [], hits: 0, modules: [], uncoveredDirs: [], moduleMaps: [] }
  const deliverables = [...new Set((ownFiles || []).map((f) => String(f).replace(/\\/g, '/')))]
    .filter((f) => !f.startsWith('.sillyspec/'))
  const committed = new Set((committedRaw || []).map((f) => String(f).replace(/\\/g, '/')))
  // specBase 相对 → 仓根相对（docTouched 比对基准：committedRaw 是 git diff 仓根相对输出）
  const specRel = (() => {
    if (!cwd) return ''
    try {
      const r = relative(cwd, specBase).replace(/\\/g, '/')
      if (!r || r === '.') return ''
      return r.replace(/\/+$/, '') + '/'
    } catch { return '' }
  })()
  const lines = []
  const modules = []
  let hits = 0
  for (const map of maps) {
    for (const [modId, entry] of map.entries) {
      const effs = (entry.paths || [])
        .map((pp) => (map.prefix + normalizeMapPath(pp)).replace(/\/+$/, ''))
        .filter(Boolean)
      if (effs.length === 0) continue
      const hitFiles = deliverables.filter((f) => effs.some((e) => modulePathMatches(f, e)))
      if (hitFiles.length === 0) continue
      hits++
      const docRel = entry.doc ? `docs/${map.project}/${String(entry.doc).replace(/^\/+/, '')}` : null
      const docAbs = docRel ? join(specBase, docRel) : null
      const docTouched = docRel ? committed.has(specRel + docRel) : false
      const docMissing = docAbs ? !existsSync(docAbs) : false
      modules.push({ id: modId, files: hitFiles.length, doc: docRel, docTouched, docMissing })
      if (docTouched) lines.push(`   ✓ ${modId}（${hitFiles.length} 文件）——文档 ${docRel} 已同步`)
      else lines.push(`   ⚠️ ${modId}（${hitFiles.length} 文件）——文档${docAbs && existsSync(docAbs) ? ` ${docRel} ` : '（缺失）'}未随变更更新：若行为/接口有变请先补文档（模块文档是后续变更门禁收窄与知识注入的原料）`)
    }
  }
  // 未登记模块目录检测（2026-09-25-thin-fr-quality，R16 实证：observation 新模块不在图 → FR
  // 落伪域 auto-frontend）：交付目录不在任何模块 paths 下时点名提示登记——首个变更把家建好，
  // 后续变更的模块命中/门禁收窄/知识注入才能吃到
  const allPaths = []
  for (const map of maps) {
    for (const entry of map.entries.values()) {
      for (const pp of entry.paths || []) allPaths.push((map.prefix + normalizeMapPath(pp)).replace(/\/+$/, ''))
    }
  }
  const isCovered = (f) => allPaths.some((pp) => pp && modulePathMatches(f, pp))
  const uncoveredMap = new Map()
  for (const f of deliverables) {
    if (isCovered(f)) continue
    const dir = String(f).split('/').slice(0, -1).join('/')
    if (dir) uncoveredMap.set(dir, (uncoveredMap.get(dir) || 0) + 1)
  }
  const uncoveredDirs = [...uncoveredMap.entries()].sort((a, b) => b[1] - a[1]).map(([dir, files]) => ({ dir, files }))
  const topDirs = uncoveredDirs.slice(0, 3)
  const out = [...lines]
  if (hits > 0) out.unshift(`📎 模块文档对账（advisory）：交付面命中 ${hits} 个模块——`)
  if (topDirs.length > 0) {
    out.push(`🗺️ 未登记模块图的交付目录（${topDirs.map((e) => `${e.dir}（${e.files} 文件）`).join('、')}${uncoveredDirs.length > 3 ? ' 等' : ''}）——本变更的 FR 将落伪域 auto-*`)
    out.push(`   建议收口前在模块图（docs/<project>/modules/_module-map.yaml）登记模块条目（模块 id + paths 指向目录 + doc），后续变更的模块命中/门禁收窄/知识注入才能吃到`)
  }
  return { lines: out, hits, modules, uncoveredDirs, moduleMaps: maps.map((m) => `docs/${m.project}/modules/_module-map.yaml`) }
}

/**
 * ⑤ evaluateModuleGate：未登记目录软门判定（2026-10-12-thin-module-gate-and-feed 一档）。
 * 消费 reconcileModuleDocs 结构化面——纯判定零 IO；门语义=拦但可签收（--accept-unmapped 留痕
 * acceptedUnmappedDirs，镜像 acceptedDirtyGap 先例）：未登记目录是直接信号（文件在、图没认），
 * 但存量仓有合法未登记面（根级脚本/配置），误报硬拦会训练忽略报警（docs-gate 既有裁决）——
 * 签收制让每次放行成为审计面可见决策。绿地（无图）不拦：无图时 reconcileModuleDocs 空面短路，
 * 强制登记等于替 scan 做模块划分。
 * @param {{moduleScope: {moduleMaps?: string[], uncoveredDirs?: Array<{dir: string, files: number}>}|null,
 *   ignore?: string[]}} opts ignore=local.yaml module_gate_ignore（目录前缀，posix）
 * @returns {{block: boolean, dirs: Array<{dir: string, files: number}>, maps: string[]}}
 */
export function evaluateModuleGate({ moduleScope, ignore } = {}) {
  const scope = moduleScope || {}
  const maps = Array.isArray(scope.moduleMaps) ? scope.moduleMaps : []
  const ig = (Array.isArray(ignore) ? ignore : [])
    .map((s) => String(s || '').replace(/\\/g, '/').replace(/\/+$/, '').trim()).filter(Boolean)
  const dirs = (Array.isArray(scope.uncoveredDirs) ? scope.uncoveredDirs : [])
    .map((d) => ({ dir: String((d && d.dir) || '').replace(/\\/g, '/').replace(/\/+$/, ''), files: Number(d && d.files) || 0 }))
    .filter((d) => d.dir)
    .filter((d) => !ig.some((p) => d.dir === p || d.dir.startsWith(p + '/')))
  return { block: maps.length > 0 && dirs.length > 0, dirs, maps }
}

/**
 * ⑥-0 motiveFromInput：模块变更索引摘要提取（2026-10-15-title-label-skip）。与变更标题
 * 同源走 deriveChangeTitle——此前 flow.js 裸取 --input 首行，「动机与背景：」段头行整行
 * 入摘要（stages.changelog 实证）。段头行跳过/标签剥离随 deriveChangeTitle 单源；提取为
 * 空回退变更名（可辨识不达意优于空串；appendChangeIndexEntries 侧另有 '轻量变更' 二级兜底）。
 * @returns {string} 摘要（≤50 字）
 */
export function motiveFromInput(input, change = '') {
  let derived = ''
  try { derived = deriveChangeTitle(input) } catch { derived = '' }
  return derived || String(change || '')
}

/**
 * ⑥ appendChangeIndexEntries：命中模块变更索引机械回写（二档）。零语义判断——日期/变更名/
 * 动机首行全是已知量，与 decision-distill 降 noAI 同性质。目标判定遵守 split-changelog 契约
 * （modules.js）：sidecar 在场优先追加 sidecar 勿写回卡；否则卡内「## 变更索引」节（存在才动，
 * 节外逐字保留）；两者皆无跳过。幂等去重=目标文本已含变更名即跳过（断点续跑防双写）。
 * 行形态按目标既有体自适应（表格「| 日期 | 变更名 | 摘要 |」/ 列表「- 变更名 | 摘要」——
 * module-changelog.js CHANGE_NAME_RE 两种都解析；空节按节标题「（表格…）」倾向表格）。
 * @returns {{appended: string[], skipped: Array<{id: string, reason: string}>}} appended=specBase 相对 posix 路径
 */
export function appendChangeIndexEntries({ specBase, modules, change, summary, date } = {}) {
  const appended = []
  const skipped = []
  const receipts = [] // 实际物理写入凭证（2026-12-18-shared-repo-change-ownership task-04 / T39）：真实路径 beforeHash/afterHash
  const safeSummary = String(summary || '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim().slice(0, 60) || '轻量变更'
  for (const m of (Array.isArray(modules) ? modules : [])) {
    try {
      if (!m || !m.id) continue
      if (!m.doc || m.docMissing) { skipped.push({ id: m.id, reason: '无卡（未登记 doc 或卡缺失）' }); continue }
      const cardAbs = join(specBase, String(m.doc).replace(/^\/+/, ''))
      const sidecarAbs = cardAbs.replace(/\.md$/, '.changelog.md')
      const useSidecar = existsSync(sidecarAbs)
      const targetAbs = useSidecar ? sidecarAbs : (existsSync(cardAbs) ? cardAbs : null)
      if (!targetAbs) { skipped.push({ id: m.id, reason: '无卡（doc 指向的文件不存在）' }); continue }
      const text = readFileSync(targetAbs, 'utf8')
      if (!useSidecar && !/^##\s*变更索引/m.test(text)) { skipped.push({ id: m.id, reason: '卡内无「## 变更索引」节' }); continue }
      if (text.includes(change)) { skipped.push({ id: m.id, reason: '已记录（幂等跳过）' }); continue }
      const lines = text.replace(/\r\n/g, '\n').split('\n')
      // 定位插入点与形态：sidecar=整文件体；卡=节内（下一个 ## 或 EOF 前）
      let segStart = 0
      let segEnd = lines.length
      if (!useSidecar) {
        segStart = lines.findIndex((l) => /^##\s*变更索引/.test(l))
        if (segStart < 0) { skipped.push({ id: m.id, reason: '卡内无「## 变更索引」节' }); continue }
        segStart += 1
        segEnd = lines.length
        for (let i = segStart; i < lines.length; i++) {
          if (/^##\s/.test(lines[i])) { segEnd = i; break }
        }
      }
      const body = lines.slice(segStart, segEnd)
      const isTable = body.some((l) => /^\s*\|/.test(l)) || /^##\s*变更索引[^\n]*（表格/.test(lines[segStart - 1] || '')
      const row = isTable ? `| ${date} | ${change} | ${safeSummary} |` : `- ${change} | ${safeSummary}`
      let insertAt = segEnd
      while (insertAt > segStart && lines[insertAt - 1].trim() === '') insertAt -= 1
      // 空节（「（表格，初始为空）」模板）：节标题后空一行再落行
      if (insertAt === segStart && !useSidecar) insertAt = Math.min(segStart + 1, segEnd)
      lines.splice(insertAt, 0, row)
      const nextText = lines.join('\n')
      // 凭证采自实际物理写入点（withReceipt 记 beforeHash/afterHash，与业务 written 列表独立）；
      // 仓根相对路径入账（cli-claims 台账口径：appendCliClaimReceipts 按 repoRoot 解析、与 HEAD 比对，同 decision-distill/fr-index）
      const r = withReceipt(targetAbs, () => { writeFileSync(targetAbs, nextText, 'utf8'); return nextText }, receipts)
      r.path = relative(dirname(specBase), targetAbs).split('\\').join('/')
      appended.push(String(m.doc).replace(/^\/+/, ''))
    } catch (e) {
      skipped.push({ id: (m && m.id) || '?', reason: `回写失败（fail-soft）：${(e && e.message) || e}` })
    }
  }
  return { appended, skipped, receipts }
}

/**
 * ⑥b deriveRecordedChangeIndexTargets：断点续跑路径反查已回写目标（评审 P3 清偿）。distill
 * 已 done 的重入轮次上进程内 changelogAppended 不跨轮——用与回写幂等去重同款判据
 * （目标文本含变更名）从命中模块的卡/sidecar 反推文件集，供 extraDocs 精确入暂存。
 * sidecar 含变更名优先记 sidecar（split-changelog 契约：已拆卡新条目只可能落 sidecar）。
 * @returns {string[]} specBase 相对 posix 路径（与 appendChangeIndexEntries.appended 同口径）
 */
export function deriveRecordedChangeIndexTargets({ specBase, modules, change } = {}) {
  const out = []
  for (const m of (Array.isArray(modules) ? modules : [])) {
    try {
      if (!m || !m.id || !m.doc || m.docMissing) continue
      const docRel = String(m.doc).replace(/^\/+/, '')
      const cardAbs = join(specBase, docRel)
      const sidecarAbs = cardAbs.replace(/\.md$/, '.changelog.md')
      if (existsSync(sidecarAbs)) {
        if (readFileSync(sidecarAbs, 'utf8').includes(change)) out.push(docRel.replace(/\.md$/, '.changelog.md'))
        continue
      }
      if (existsSync(cardAbs)) {
        const txt = readFileSync(cardAbs, 'utf8')
        if (/^##\s*变更索引/m.test(txt) && txt.includes(change)) out.push(docRel)
      }
    } catch { /* 单模块推导失败跳过（best-effort） */ }
  }
  return out
}

/**
 * ⑦ renderThinDocsDebt：flow start 触碰命中模块的欠账事实行（三档——提示前移：动手前看到
 * 「你要动的卡已落后」，比收口时警告有效）。computeDocsDebt（厚道 execute {DOCS_DEBT}）同源
 * 复用；只出 behind>0 或卡从未提交的模块（空债零输出）；behind=null 降级注记不出（代理信号
 * 不配噪音）。git 锚按 projectRoot；平台模式（specBase 在仓外）走 computeDocsDebt 既有降级。
 * @returns {string[]} 空数组=无债/无图/全降级
 */
export function renderThinDocsDebt({ specBase, projectRoot, changedFiles, budgetMs } = {}) {
  const out = []
  let maps = []
  try { maps = collectModuleMaps({ cwd: projectRoot || specBase, specBase }) } catch { return out }
  const rows = []
  // 2026-12-31-flow-start-knowledge-perf FR-04：thin 渲染共享一个时间预算（默认 1500ms）——
  // 冷缓存超预算模块延迟（本次不出行）、computeDocsDebt 记 docs-debt.degrade.json 留痕，
  // 下方触发 detached 后台预热把缓存补热；thin 不需要卡内失效引用行（includeInline:false）。
  const totalBudget = Number.isFinite(budgetMs) && budgetMs >= 0 ? budgetMs : 1500
  const deadline = Date.now() + totalBudget
  const headMemo = new Map()
  let deferredCount = 0
  for (const map of maps) {
    let r = null
    const remaining = Math.max(0, deadline - Date.now())
    try {
      r = computeDocsDebt({ projectRoot: projectRoot || specBase, specBase, projectName: map.project, changedFiles, budgetMs: remaining, includeInline: false, _headMemo: headMemo })
    } catch { continue }
    if (r && Array.isArray(r.deferred) && r.deferred.length > 0) deferredCount += r.deferred.length
    if (!r || !r.ok || !Array.isArray(r.entries)) continue
    for (const e of r.entries) {
      if (!e || !e.module) continue
      if (e.neverCommitted === true) rows.push(`  - ${e.module}：模块卡 ${e.doc || '?'} 从未提交（欠账最重）`)
      else if (Number.isFinite(e.behind) && e.behind > 0) rows.push(`  - ${e.module}：模块卡落后源码 ${e.behind} 个提交${e.doc ? `（${e.doc}）` : ''}`)
    }
  }
  if (deferredCount > 0) {
    try {
      const p = spawnDocsDebtWarm(specBase, projectRoot || specBase, Array.isArray(changedFiles) ? changedFiles : [])
      if (p && typeof p.catch === 'function') p.catch(() => {})
    } catch { /* 预热触发失败不阻断渲染 */ }
  }
  if (rows.length > 0) {
    out.push(`📚 模块卡欠账（behind 计数，advisory——本次若改行为/接口请顺带补卡，收口对账会再提醒）：`)
    out.push(...rows.slice(0, 5))
    if (rows.length > 5) out.push(`   （+${rows.length - 5} 条略）`)
  }
  return out
}

/** 验证证据表（2026-12-21-micro-spec-core）：名称 / 来源 / required / repo / cwd / 命令 / exit / 耗时 / 输出指纹 / 日志路径。 */
function fmtEvidenceTable(items) {
  const rows = Array.isArray(items) ? items : []
  const esc = (v) => String(v ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
  const L = [
    '| 名称 | 来源 | required | repo | cwd | 命令 | exit | 耗时 | 输出指纹 | 日志路径 |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ]
  for (const it of rows) {
    if (!it) continue
    const dur = typeof it.durationMs === 'number' ? `${it.durationMs}ms` : '—'
    const sha = it.outputSha256 ? String(it.outputSha256).slice(0, 12) : '—'
    L.push(`| ${esc(it.name)} | ${esc((it.sources || []).join(','))} | ${it.required === true ? 'true' : 'false'} | ${esc(it.repo)} | ${esc(it.cwd)} | \`${esc(it.command)}\` | ${it.exitCode ?? '—'} | ${dur} | ${sha} | ${esc(it.logPath || '—')} |`)
  }
  return L
}

function fmtMetaLine(meta) {
  if (!meta) return '- **meta**：—'
  const cv = meta.codeVersion || {}
  return `- **meta**：planHash=${meta.planHash || '—'}｜codeVersion.head=${cv.head || '—'}｜patchSha256=${cv.patchSha256 || '—'}｜dirtyFaceHash=${cv.dirtyFaceHash || '—'}｜anchorHash=${meta.anchorHash || '—'}｜checksConfigHash=${meta.checksConfigHash || '—'}`
}

function fmtSubstepTimings(t) {
  const entries = Array.isArray(t)
    ? t.map((x, i) => [x && x.name ? x.name : String(i), x && (x.durationMs ?? x.ms)])
    : Object.entries(t || {})
  const L = ['| 子步 | 耗时 |', '|---|---|']
  for (const [k, v] of entries) {
    const ms = typeof v === 'number' ? v : (v && typeof v === 'object' ? (v.durationMs ?? v.ms) : null)
    L.push(`| ${String(k).replace(/\|/g, '\\|')} | ${typeof ms === 'number' ? `${ms}ms` : '—'} |`)
  }
  return L
}

/**
 * verify-result 机器回执（归档前合成，随变更目录留档）。
 * 2026-12-21-micro-spec-core：可选入参 verifyPlan（含 items / meta / sufficiency）、substepTimings、
 * micro（{ anchor, diffstat, diffClip }）——v3 追加「验证证据」节；micro 输出需求 / 变更 / 验证 / 风险 / 交付五节。
 */
export function pickResumeGateSummary({ stGateSummary = null, backfill = null } = {}) {
  // 当前生效证据优先（2026-12-30-verify-evidence-final-consistency FR-01）：flow-state 的
  // gate_summary 是上一轮成功实测/失败更新的现状；verify-runs 里可能有更早的失败 run 目录，
  // 仅在 flow-state 无记录时才回退（避免旧失败摘要冒充当前实测面）。
  if (typeof stGateSummary === 'string' && stGateSummary.trim()) return `${stGateSummary}（断点续跑回读）`
  if (typeof backfill === 'string' && backfill.trim()) return backfill
  return null
}

function fmtFailureHistorySection(list) {
  if (!Array.isArray(list) || list.length === 0) return []
  const L = ['## 历史验证记录（非当前）', '']
  for (const h of list) {
    if (!h || typeof h !== 'object') continue
    const at = h.at || '—'
    const summary = String(h.summary || '（无摘要）').replace(/\r?\n/g, ' ')
    L.push(`- ${at}：${summary}${h.result_path ? ` 结果：${h.result_path}` : ''}`)
  }
  if (L.length === 2) return []
  L.push('')
  return L
}

function evidenceConclusionLine(evidenceVerdict, { passSuffix = '' } = {}) {
  if (evidenceVerdict == null) return null
  if (evidenceVerdict.ok === true) return `- **结论**：PASS（flow done 2/2 协议调用收口${passSuffix}；验证证据与最终交付一致）`
  if (evidenceVerdict.turbo === true) return '- **结论**：未验证（⚡极速模式：本次收口不含测试客观核验）'
  const reasons = Array.isArray(evidenceVerdict.reasons) && evidenceVerdict.reasons.length > 0
    ? evidenceVerdict.reasons.join('、')
    : '验证证据与最终交付不一致'
  return `- **结论**：未验证 / 需重验（${reasons}）`
}

/**
 * 验收信息行（2027-01-01-closeout-evidence-receipt-gaps FR-05）：flow-state.acceptance →
 * `- **验收**：<mode>`；agent 带证据时 `agent（证据：<path>）`。证据为绝对路径且位于 cwd 仓根下
 * 时相对化为仓根相对正斜杠路径（仓外/跨盘/相对路径保留原样）。无 acceptance 记录返回 null
 * （回执省略该行，旧输出形态逐字不变）。
 */
function formatAcceptanceLine(acceptance, cwd) {
  if (!acceptance || typeof acceptance !== 'object') return null
  const mode = String(acceptance.mode || '').trim()
  if (!mode) return null
  if (mode === 'agent') {
    let ev = acceptance.evidence != null ? String(acceptance.evidence).trim() : ''
    if (ev && cwd && isAbsolute(ev)) {
      try {
        const rel = relative(cwd, ev)
        if (rel && !rel.startsWith('..') && !isAbsolute(rel)) ev = rel.replace(/\\/g, '/')
      } catch { /* 相对化失败保留原值 */ }
    }
    return ev ? `- **验收**：agent（证据：${ev}）` : '- **验收**：agent'
  }
  return `- **验收**：${mode}`
}

export function renderVerifyReceipt({ change, baseline, head, gateSummary, review, traceCount, patchMeta, generatedAt, reviewEvidenceSha256 = null, verifyPlan = null, substepTimings = null, micro = null, evidenceVerdict = null, verifyFailureHistory = null, acceptance = null, cwd = null }) {
  const sha = patchMeta && patchMeta.patchSha256 ? patchMeta.patchSha256.slice(0, 12) : null
  const accLine = formatAcceptanceLine(acceptance, cwd)
  // 空面跨仓冻结（2026-10-19-thin-empty-face-cross-repo-freeze）：JSON-only 留档没有顶级
  // patchSha256，但 scopeAudit.repos[] 内有跨仓 patch 正文——回执须如实报「跨仓 N 仓」，
  // 不能写「无冻结件」（否则平台/归档读者把成功冻结误判成缺件）。
  const repoFrozen = patchMeta && patchMeta.scopeAudit && Array.isArray(patchMeta.scopeAudit.repos)
    ? patchMeta.scopeAudit.repos.filter((r) => r && typeof r.patch === 'string' && r.patch.length > 0)
    : []
  const freezeLine = sha
    ? `change.patch（sha256 ${sha}…）`
    : repoFrozen.length > 0
      ? `跨仓 ${repoFrozen.length} 仓（diff 见 change-patch.json scopeAudit.repos[]；主仓面为空）`
      : '（无冻结件）'
  // 评审证据摘要（七次复核返修）：收据结论与 review_binding、最终归档 review.json 同源于
  // 已确认快照——摘要锚定快照内容，冻结后投递面被覆盖不改变收据证据。
  const reviewLine = review
    ? review.verdict === 'exempt'
      ? '豁免（按需独立评审：默认不要求）'
      : `${review.verdict}（reviewer 见 review.json${Number.isFinite(review.findingsP1) ? `，P1 ${review.findingsP1}` : ''}${reviewEvidenceSha256 ? `；已确认证据快照 sha256 ${String(reviewEvidenceSha256).slice(0, 12)}…（review-evidence.json）` : ''}）`
    : '—'
  const headNote = head && baseline && head === baseline
    ? '（等于基线——交付代码尚未提交，冻结面以交付留档实际内容为准：change.patch 或 change-patch.json repos[]）'
    : ''
  const fade = `${baseline ? baseline.slice(0, 10) : '?'}..${head ? head.slice(0, 10) : '?'}${headNote}`
  if (micro) {
    const anchor = micro.anchor || {}
    const crit = Array.isArray(anchor.criteria) && anchor.criteria.length > 0 ? anchor.criteria.join('；') : '未声明（验收依据仅推断面）'
    const scope = Array.isArray(anchor.scope) && anchor.scope.length > 0 ? anchor.scope.join('、') : '未声明'
    const lines = [
      '---',
      'author: flow-machine-draft',
      `created_at: ${generatedAt}`,
      '---',
      `# 验证回执（flow · micro）— ${change}`,
      '',
      ...(evidenceVerdict != null ? [evidenceConclusionLine(evidenceVerdict), ''] : []),
      '## 需求',
      `- **标题**：${anchor.title || '—'}`,
      `- **需求原文**：${String(anchor.input || '—').replace(/\r?\n/g, ' ')}`,
      `- **成功标准**：${crit}`,
      `- **范围声明**：${scope}`,
      `- **做法**：${anchor.approach || '—'}`,
      `- **风险声明**：${anchor.risk || '—'}`,
      '',
      '## 变更',
      `- **基线..收口时 HEAD**：${fade}`,
      ...(micro.diffstat ? [`- **diffstat**：${micro.diffstat}`] : []),
      ...(micro.diffClip ? ['', '```diff', String(micro.diffClip), '```'] : []),
      '',
      '## 验证',
      `- **实测面**：${gateSummary || '—'}`,
      ...(accLine ? [accLine] : []),
      '',
      '**验证证据表**：',
      ...fmtEvidenceTable(verifyPlan && verifyPlan.items),
      '',
      `- **sufficiency**：${(verifyPlan && verifyPlan.sufficiency) || '—'}`,
      fmtMetaLine(verifyPlan && verifyPlan.meta),
      ...(substepTimings ? ['', '**子步计时**：', ...fmtSubstepTimings(substepTimings)] : []),
      '',
      '## 风险',
      `- **独立评审**：${reviewLine}`,
      `- **风险复核**：${micro.riskNote || '—'}`,
      '',
      ...fmtFailureHistorySection(verifyFailureHistory),
      '## 交付',
      `- **交付冻结**：${freezeLine}`,
      `- **测试绑定**：${traceCount > 0 ? `${traceCount} 行（test-trace.json，已随发号提升）` : '0（无锚行）'}`,
      `- **生成**：${generatedAt}（机器合成，勿手改；明细见 flow-telemetry.jsonl / change-patch.json）`,
      '',
    ]
    return lines.join('\n')
  }
  const lines = [
    `---`,
    `author: flow-machine-draft`,
    `created_at: ${generatedAt}`,
    `---`,
    `# 验证回执（flow）— ${change}`,
    ``,
    evidenceVerdict != null ? evidenceConclusionLine(evidenceVerdict) : '- **结论**：PASS（flow done 2/2 协议调用收口）',
    `- **基线..收口时 HEAD**：${fade}`,
    `- **实测面**：${gateSummary || '—'}`,
    ...(accLine ? [accLine] : []),
    `- **独立评审**：${reviewLine}`,
    `- **测试绑定**：${traceCount > 0 ? `${traceCount} 行（test-trace.json，已随发号提升）` : '0（无锚行）'}`,
    `- **交付冻结**：${freezeLine}`,
    `- **生成**：${generatedAt}（机器合成，勿手改；明细见 flow-telemetry.jsonl / change-patch.json）`,
    ``,
  ]
  if (verifyPlan || substepTimings) {
    lines.push('## 验证证据')
    lines.push(...fmtEvidenceTable(verifyPlan && verifyPlan.items))
    if (verifyPlan) {
      lines.push('')
      lines.push(`- **sufficiency**：${verifyPlan.sufficiency || '—'}`)
      lines.push(fmtMetaLine(verifyPlan.meta))
    }
    if (substepTimings) {
      lines.push('')
      lines.push('**子步计时**：')
      lines.push(...fmtSubstepTimings(substepTimings))
    }
    lines.push('')
  }
  lines.push(...fmtFailureHistorySection(verifyFailureHistory))
  return lines.join('\n')
}

/**
 * design 槽4（风险与死路）收割——已下线（2026-11-02-slot4-harvest-retire）。
 *
 * 历史动机（2026-09-25-thin-parity-assets）：轻量变更决策产出从零到一，合成底稿条目随蒸馏
 * 链进 knowledge。4A 数据对账实证产物全是模板底稿（本仓 47 条、平台 173 条），标题模板化、
 * 无真否决语义——底稿资格门（series-final-cleanup）已解决行为面（不占防复潮席位），本变更
 * 根治数据面：不再合成伪决策条目。风险分析内容保留在 design.md 归档冻结件（信息零丢失）。
 *
 * 函数保留签名与导出（flow.js 调用点已摘除，anchorBackfillCandidate 同文件导出不能删）。
 * @returns {{harvested: boolean, reason: string}} 恒 {harvested:false}
 */
export function harvestSlot4Decision({ changeDir, change }) {
  const decPath = join(changeDir, 'decisions.md')
  if (existsSync(decPath)) return { harvested: false, reason: 'decisions.md 已在场（不覆盖）' }
  return { harvested: false, reason: '底稿收割已下线（2026-11-02-slot4-harvest-retire）——风险分析保留在 design.md 归档件，不再合成伪决策条目' }
}

export default { reconcileModuleDocs, renderVerifyReceipt, pickResumeGateSummary, harvestSlot4Decision, collectFreezeFiles, backfillGateSummary, motiveFromInput }

/**
 * patch 冻结面的提交面过滤（2026-09-27-tool-debt-cleanup 抽出为纯函数供单测锁定）：
 * 非 .sillyspec/ 全留 + .sillyspec/docs/ 交付文档（dogfood 模块卡是交付物——2026-09-27-
 * gate-docs-cleanup 评审 P2 实证旧口径把已提交模块卡漏出审计 patch）。
 * .sillyspec/changes/** 全滤除，含本变更目录（2026-10-12-close-trace-freeze-integrity
 * FR-01：工件随归档目录本体入库，patch 再冻是冗余且污染 totals、掩盖「可归属面为空」
 * 哨兵；口径对齐 execute --done 沉淀资产面投影的 filterDeliverableFiles）。反斜杠归一。
 *
 * 提交事实归属补位（2026-10-05-diff-commit-attribution）：现状「已提交即本变更的」前提是
 * 单会话——多会话共享仓 baseline..HEAD 混入他侧交付（评审 P2 实证：他会话 knowledge-stats
 * hunk 冻进本变更审计件）。在现状过滤后剔除「窗口内全部提交均属他侧变更名」的交付文件。
 * 与否决决策 sentinel-evidence-freeze⑤ 的分界：按提交 message 变更名（既成事实）切，不按
 * 任何变更的声明清单（该决策禁的是陈旧声明的意图抢夺）。best-effort：变更名自 ownPrefix
 * 反解，baseline 自 flow-state.yaml 读取；不可得（非 git 仓/无 flow-state/git 失败/归档后
 * 目录已移走）= 行为与旧版完全一致。保守：被无后缀裸提交触碰过的文件不剔（fail-closed）。
 */
// 工具治理模板（2026-10-19-freeze-filter-tool-scaffold）：各 agent 工具的
// skills/commands/settings 注入面——不是本项目的交付语义，冻结面出现只会刷屏
// 真实交付（消防工作区 4e9eb05b 实证：61 文件里 50 个是 .claude/.codex 模板）。
// AGENTS.md / INSTRUCTIONS.md 是项目级指令（可能是变更的真实交付），保留。
const TOOL_GOVERNANCE_DIRS = ['.claude/', '.codex/', '.gemini/', '.opencode/', '.zcode/', '.cursor/']
const TOOL_GOVERNANCE_FILES = new Set(['CLAUDE.md'])

export function isToolGovernancePath(f) {
  const p = String(f || '').replace(/\\/g, '/')
  if (!p) return false
  return TOOL_GOVERNANCE_FILES.has(p) || TOOL_GOVERNANCE_DIRS.some((d) => p.startsWith(d))
}

export function filterCommittedFace(committedRaw, ownPrefix, opts = {}) {
  // 声明优先（2026-11-30-freeze-declared-governance-face）：design 文件变更清单显式声明的
  // 工具治理路径（如 .claude/skills/**）是真实交付，保留；工具噪音过滤只作用于未声明面。
  const declared = (Array.isArray(opts.declaredPaths) ? opts.declaredPaths : [])
    .map((p) => String(p || '').replace(/\\/g, '/').replace(/^NEW:/, '').trim())
    .filter(Boolean)
  const isDeclared = (p) => declared.length > 0 && declared.some((d) => pathMatches(p, d))
  const base = committedRaw
    .map((f) => String(f).replace(/\\/g, '/'))
    .filter((p) => !isToolGovernancePath(p) || isDeclared(p))
    .filter((p) => !p.startsWith('.sillyspec/') || p.startsWith('.sillyspec/docs/'))
  let afterAttr = base
  // 冻结面剔除留痕（returnExcluded 时随返回值披露；调用方提示/日志用）：含提交归属（他侧具名/纯裸）
  // 与 ownership（无 own 证据）两段剔除——两段都是「无本变更 own 证据」的文件；条目带 reason
  // （committed-by-other | no-own-evidence，Wave4 复审裁决①）
  const excluded = []
  try {
    const cwd = opts.cwd || process.cwd()
    const pm = /^\.sillyspec\/changes\/([^/]+)\/$/.exec(String(ownPrefix || ''))
    if (pm) {
      const specBase = opts.specBase || join(cwd, '.sillyspec')
      const attr = commitAttributionForChange(cwd, specBase, pm[1], opts.baselineCommit || null)
      if (attr) {
        afterAttr = base.filter((p) => {
          // .sillyspec/changes/** 已在现状过滤剔除；.sillyspec/docs/** 是交付文档，与普通交付
          // 同口径按提交归属过滤——窗口内纯他侧提交的模块文档不得混入本变更审计件
          // （2026-11-30-freeze-declared-governance-face FR-02）。
          if (p.startsWith('.sillyspec/') && !p.startsWith('.sillyspec/docs/')) return true
          if (isForeignByCommit(attr.get(p), pm[1])) { excluded.push({ path: p, reason: 'committed-by-other' }); return false }
          return true
        })
      }
    }
  } catch { /* 归属切分不可得 → base 原样 */ }
  // ownership 口径（2026-12-18-shared-repo-change-ownership task-04 / FR-06 冻结面）：只保留含本变更 own
  // 证据的文件（文件级 own 或任一 hunk own 锚点）；快照无记录的文件（治理面/重命名旧路径）不过滤；
  // 被剔除文件随 returnExcluded 返回供 excludedHunks/提示留痕。声明面本身不构成 own。
  const ownership = activeOwnership(opts.ownership)
  const files = ownership
    ? afterAttr.filter((p) => {
      const known = ownership.files.some((f) => f.path === p)
      if (!known || ownershipHasOwn(ownership, p)) return true
      excluded.push({ path: p, reason: 'no-own-evidence' })
      return false
    })
    : afterAttr
  if (opts.returnExcluded === true) return { files, excluded }
  return files
}

/**
 * --accept-dirty-gap 签收覆盖判定（2026-12-18-shared-repo-change-ownership task-04 / FR-06 / T31）：
 * 签收记录含 `hunks[path]`（三元锚点集合）时，当前工作区侧锚点必须全部落在签收集内才算已签收——
 * 新增 hunk 或撤销后异位重现（contentKey/contextKey 相同、lineNo 不同）三元键不同 → 未覆盖、重新进缺口；
 * 仅旧式 files 清单（无锚点记录）按文件级判定（向后兼容）。ownership 不可用时亦按文件级。
 */
export function acceptedGapCovers(accepted, file, ownership = null) {
  if (!accepted) return false
  const files = Array.isArray(accepted.files) ? accepted.files : []
  const hunks = accepted.hunks && typeof accepted.hunks === 'object' ? accepted.hunks : null
  const recorded = hunks && Array.isArray(hunks[file]) ? hunks[file] : null
  const own = activeOwnership(ownership)
  if (recorded && own) return anchorsCoveredBy(recorded, workingHunkAnchors(own, file))
  return files.includes(file)
}

/** 签收锚点外置文件名（变更目录内，随归档整目录搬迁；2026-12-24-dirty-gap-anchors-file）。 */
const DIRTY_GAP_ANCHORS_FILE = 'dirty-gap-anchors.json'

/**
 * --accept-dirty-gap 签收锚点外置写入（2026-12-24-dirty-gap-anchors-file，FR-01）：完整三元锚点写变更目录
 * dirty-gap-anchors.json（temp + rename 原子写），返回 flow-state 用的摘要记录（at/files/by/anchors_file/
 * anchors_sha256/summary）——不再把 hunks 内嵌 flow-state.yaml（实证 115 文件 / 5070 锚点 / 1.08MB 占 99.29%）。
 * 判定侧经 withAcceptedGapHunks 惰性加载回 hunks，acceptedGapCovers 的三元覆盖语义零变化。
 * @returns {{ at: string, files: string[], by: string|null, anchors_file: string, anchors_sha256: string, summary: { files: number, hunks_files: number, anchors: number } }}
 */
export function writeAcceptedGapAnchors({ changeDir, change, files, hunks = {}, by = null, at = null } = {}) {
  const fileList = Array.isArray(files) ? [...files] : []
  const hunkMap = hunks && typeof hunks === 'object' ? hunks : {}
  const hunkFiles = Object.keys(hunkMap).filter((p) => Array.isArray(hunkMap[p]) && hunkMap[p].length > 0)
  const anchorCount = hunkFiles.reduce((n, p) => n + hunkMap[p].length, 0)
  const ts = at || new Date().toISOString()
  const payload = { schemaVersion: 1, change: change || null, at: ts, by: by || null, files: fileList, hunks: Object.fromEntries(hunkFiles.map((p) => [p, hunkMap[p]])) }
  const text = JSON.stringify(payload, null, 1) + '\n'
  const sha256 = createHash('sha256').update(text).digest('hex')
  writeAtomicSync(join(changeDir, DIRTY_GAP_ANCHORS_FILE), text)
  return { at: ts, files: fileList, by: by || null, anchors_file: DIRTY_GAP_ANCHORS_FILE, anchors_sha256: sha256, summary: { files: fileList.length, hunks_files: hunkFiles.length, anchors: anchorCount } }
}

/**
 * 签收记录惰性加载锚点（FR-02/FR-03）：旧式内嵌 hunks / 仅 files 记录原样返回（零变化、不读文件）；
 * 含 anchors_file 的摘要记录 → 读 changeDir/anchors_file 并校验 sha256 → 返回带 hunks 的副本；
 * 缺失 / 损坏 / sha256 不符 → console.warn 留痕并原样返回（acceptedGapCovers 走既有文件级回退——与
 * 「ownership 不可用按文件级」同一条既有降级路径；不静默弱化）。权威门与预检两路同一函数同一口径。
 */
export function withAcceptedGapHunks(accepted, changeDir) {
  if (!accepted || typeof accepted !== 'object') return accepted
  if (accepted.hunks && typeof accepted.hunks === 'object') return accepted
  const fileName = typeof accepted.anchors_file === 'string' && accepted.anchors_file ? accepted.anchors_file : null
  if (!fileName || !changeDir) return accepted
  let text
  try {
    text = readFileSync(join(changeDir, fileName), 'utf8')
  } catch (e) {
    console.warn(`⚠️ 签收锚点文件 ${fileName} 不可用（${(e && e.message) || e}）——按旧式文件级签收判定（新增 hunk 不拦；建议重跑 --accept-dirty-gap 重建）`)
    return accepted
  }
  if (typeof accepted.anchors_sha256 === 'string' && createHash('sha256').update(text).digest('hex') !== accepted.anchors_sha256) {
    console.warn(`⚠️ 签收锚点文件 ${fileName} sha256 与 flow-state 记录不符（可能被改动/错配）——按旧式文件级签收判定（新增 hunk 不拦；建议重跑 --accept-dirty-gap 重建）`)
    return accepted
  }
  try {
    const obj = JSON.parse(text)
    if (!obj || typeof obj.hunks !== 'object' || obj.hunks === null) throw new Error('hunks 缺失')
    return { ...accepted, hunks: obj.hunks }
  } catch (e) {
    console.warn(`⚠️ 签收锚点文件 ${fileName} 不可用（${(e && e.message) || e}）——按旧式文件级签收判定（新增 hunk 不拦；建议重跑 --accept-dirty-gap 重建）`)
    return accepted
  }
}

/**
 * patch 冻结面漂移检测（2026-10-05-disposition-refreeze-drift，主清单 P1）：处置重入审计
 * 时点错位——评审发现处置涉及代码修改后重跑 flow done，patch 子步幂等跳过让 change.patch/
 * review.json 停在处置前时点（2026-10-05-review-promise-negation 先例 905397ef；
 * 2026-10-05-flowdone-lintfail-output 收编活体复现：评审 P1 处置提交后不带 --refreeze 重跑，
 * 归档件缺处置面）。
 *
 * 判定：freezeHead（change-patch.json.head 冻结锚）..HEAD 窗口内存在「本变更提交」即
 * 漂移——归属口径单一源 isOwnCommitForChange（2026-11-24-token-commit-change-dir-attribution；
 * 与 filterCommittedFace 的文件级归属同口径的既成事实切分，非声明抢文件）：具名按名字定；
 * 无名 task 提交按触及的变更目录归属，什么变更目录都不触及则保守 own。他变更名提交、触及
 * 他变更目录的 task 提交、纯裸提交不触发（他侧面归属切分另有防线，裸提交保守不动作）。
 * 检测自身失败按无漂移（退现状幂等跳过行为，fail-safe 不新造阻断面）。
 *
 * 文件面三字段（2026-10-10-drift-review-governance-keep，坑 drift-review-governance-loop）：
 * ownCommits 只答「有没有漂移」，不答「评审结论该不该作废」——调用方（flow.js 漂移分支）
 * 据文件面区分治理面等价（评审保留）与交付/承诺面（隔离重评）：
 *   ownFiles            窗口内本变更提交触及的文件集（--name-only 采集，正斜杠归一；merge 提交
 *                       无 -m 展开不计文件——漏采只可能让 governanceOnly 偏 false，回落隔离
 *                       重评，fail-safe 宁可多评）
 *   governanceOnly      own 提交全在 .sillyspec/** 下且文件集非空（治理文件等价漂移）
 *   touchedPromiseFace  含本变更 requirements.md / design.md（承诺面也是评审对象，破豁免）
 * @param {{ cwd: string, change: string, freezeHead: string|null, changesDirPrefix?: string }} opts changesDirPrefix=变更根在仓内的相对前缀（缺省 .sillyspec/changes/，空串=禁用目录归属）
 * @returns {{ drifted: boolean, ownCommits: string[], head: string|null, ownFiles: string[], governanceOnly: boolean, touchedPromiseFace: boolean }} ownCommits=本变更提交的 subject 列表（截 80 字）
 */
/**
 * 冻结件完整性探针（2026-10-19-thin-empty-face-cross-repo-freeze）：空面跨仓冻结走
 * JSON-only 留档（主仓面为空，`scopeAudit.repos[]` 承载跨仓 patch 正文，无 change.patch）。
 * 存在性复查不能把「无 change.patch」一律判缺件——JSON 在场且 repos 内有 patch 正文即完整。
 * 坏 JSON/读失败按缺件处理（重冻结兜底，fail-safe 不新造静默跳过面）。
 * @returns {{ hasJson: boolean, hasText: boolean, repoPatchCount: number, complete: boolean }}
 */
export function inspectFreezeArtifacts(changeDir) {
  const patchJsonPath = join(changeDir, 'change-patch.json')
  const patchTextPath = join(changeDir, 'change.patch')
  const hasJson = existsSync(patchJsonPath)
  const hasText = existsSync(patchTextPath)
  let repoPatchCount = 0
  let jsonOk = false
  if (hasJson) {
    try {
      const meta = JSON.parse(readFileSync(patchJsonPath, 'utf8'))
      jsonOk = true
      const repos = meta && meta.scopeAudit && meta.scopeAudit.repos
      if (Array.isArray(repos)) {
        repoPatchCount = repos.filter((r) => r && typeof r.patch === 'string' && r.patch.length > 0).length
      }
    } catch { /* 坏 JSON → 按缺件处理（重冻结兜底） */ }
  }
  // jsonOk 与 hasText 必须同时成立：change.patch 在场但 change-patch.json 损坏时，
  // 冻结元数据已不可信（审计面缺锚），不能因正文文件在就判完整。
  return { hasJson, hasText, jsonOk, repoPatchCount, complete: jsonOk && (hasText || repoPatchCount > 0) }
}

/**
 * 冻结缺口标签（存在性复查的调用点共用逻辑，纯函数便于直测）：
 * 完整 → []；否则给出可读缺件清单（坏 JSON 与真缺件区分，防止「正文在就判完整」盲区）。
 * @param {{ hasJson?: boolean, hasText?: boolean, jsonOk?: boolean, repoPatchCount?: number, complete?: boolean }} state
 * @returns {string[]}
 */
export function freezeGapLabels(state) {
  const s = state && typeof state === 'object' ? state : {}
  if (s.complete === true) return []
  const gaps = []
  if (!s.hasJson) gaps.push('change-patch.json')
  else if (!s.jsonOk) gaps.push('change-patch.json（损坏）')
  if (!s.hasText && !(Number(s.repoPatchCount) > 0)) gaps.push('change.patch')
  if (gaps.length === 0) gaps.push('冻结件不完整')
  return gaps
}

/**
 * 冻结缺口标签（目录级入口，flow done 存在性复查的唯一调用面）：
 * 检查（inspect）与标签（freezeGapLabels）一次封装——调用点直接用本函数，
 * 直测本函数即覆盖调用点接线（防「探针修了调用点没接」的回归）。
 * @param {string} changeDir
 * @returns {string[]}
 */
export function missingFreezeLabels(changeDir) {
  return freezeGapLabels(inspectFreezeArtifacts(changeDir))
}

export function detectPatchDrift({ cwd, change, freezeHead, changesDirPrefix, ownAuthors, declaredPaths, ownership = null, frozenDigest = null }) {
  try {
    if (!freezeHead) return { drifted: false, ownCommits: [], head: null, ownFiles: [], governanceOnly: false, touchedPromiseFace: false }
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', timeout: 30000, windowsHide: true }).trim()
    if (!head || head === freezeHead) return { drifted: false, ownCommits: [], head, ownFiles: [], governanceOnly: false, touchedPromiseFace: false }
    const log = execFileSync('git', [...COMMIT_LOG_ARGS, `${freezeHead}..HEAD`], { cwd, encoding: 'utf8', timeout: 30000, windowsHide: true })
    const own = []
    const ownFileSet = new Set()
    for (const c of parseCommitLog(log)) {
      if (!c.subject) continue
      // 归属口径单一源 isOwnCommitForChange（2026-11-24-token-commit-change-dir-attribution）：
      // 具名按名字定；无名 task 提交按触及的变更目录归属（他变更目录的 task 提交不再算本变更
      // ——共享仓并行下旧的「含 task token 即 own」把冻结补丁由 7 文件膨胀到 34 文件并隔离
      // 有效评审）；不触及变更目录的无名 task 提交按作者身份补判（FR-07：调用方给出
      // ownAuthors 且作者不在集内 → 非 own），否则保守 own（坑
      // 2026-11-13-flow-done-patch-refreeze-skip-on-rework 的返工形态）；纯裸提交不算。
      if (isOwnCommitForChange(c, change, changesDirPrefix, ownAuthors)) {
        own.push(c.subject.slice(0, 80))
        for (const f of c.files) ownFileSet.add(f)
      }
    }
    const promiseFace = [`.sillyspec/changes/${change}/requirements.md`, `.sillyspec/changes/${change}/design.md`]
    // own 交付面 digest 口径（2026-12-18-shared-repo-change-ownership task-04 / FR-07）：快照可用且冻结件带
    // ownershipDigest 时，漂移 = own 交付面摘要变化 ∨ 归属不明提交触及本变更 own/声明文件；他侧提交不改 own 行
    // → 不漂移；仅 .sillyspec/** 改动保留 governanceOnly 豁免（digest 本就排除 .sillyspec/**）。旧冻结件缺
    // ownershipDigest 或未传 ownership → 下方旧提交归属判定，行为与现网一致。
    const snapshot = activeOwnership(ownership)
    if (snapshot && typeof frozenDigest === 'string' && frozenDigest) {
      const digestNow = computeOwnershipDigest(snapshot)
      const digestDrifted = digestNow !== frozenDigest
      const ownFace = new Set(snapshot.files.filter((f) => ownershipHasOwn(snapshot, f.path)).map((f) => f.path))
      // 声明面匹配（2026-12-24-micro-scope-delivery-governance D-011@v1 矩阵）：Set.has 精确 → scopeEntryMatches
      // ——目录 scope / design 目录条目（含升档回填）下归属不明提交触及目录内文件同样判漂移
      const declaredList = (Array.isArray(declaredPaths) ? declaredPaths : []).map((p) => toPosixPath(p).replace(/^NEW:/, ''))
      const touchesDeclared = (f) => declaredList.some((d) => scopeEntryMatches(f, d))
      const ambiguousTouches = (snapshot.commits || [])
        .filter((c) => c && c.ownership === 'ambiguous' && (c.files || []).some((f) => ownFace.has(f) || touchesDeclared(f)))
        .map((c) => `[归属不明] ${String(c.subject || c.sha).slice(0, 80)}`)
      const ownFiles = [...ownFileSet]
      const governanceOnly = own.length > 0 && ownFiles.length > 0 && ownFiles.every((f) => f.startsWith('.sillyspec/')) && !digestDrifted
      const touchedPromiseFace = ownFiles.some((f) => promiseFace.includes(f))
      return { drifted: digestDrifted || ambiguousTouches.length > 0, ownCommits: [...own, ...ambiguousTouches], head, ownFiles, governanceOnly, touchedPromiseFace, digestDrifted, frozenDigest, digestNow, ambiguousTouches }
    }
    // 声明面信号（坑 2026-11-25-flow-patch-freeze-before-commit / flow-done-empty-freeze-face-
    // after-late-commit，与 worktree-apply-then-done-empty-freeze-face 同族末路兜底）：提交归属
    // 四信号（具名/变更目录/作者/task token）全失效形态——平台自动提交包装层改写消息（无名
    // 无 token）、交付文件不触变更目录、作者集不含——冻结后 HEAD 前进且 design 声明清单有
    // 文件出现在窗口 diff：声明文件的事实变动即本变更交付面的最强证据，按漂移触发重冻结。
    // 仅在四信号零命中时介入（有任一信号时以信号口径为准，不叠加）。
    let declaredSignal = false
    if (own.length === 0 && Array.isArray(declaredPaths) && declaredPaths.length > 0) {
      const winDiff = readGitNameOnlyZ(cwd, ['diff', '--name-only', '-z', `${freezeHead}..HEAD`], { timeout: 30000 })
      const winFiles = [...new Set((winDiff || []).map((l) => l.replace(/\\/g, '/')).filter(Boolean))]
      // 窗口 diff 文件按 scopeEntryMatches 对账声明条目（目录条目下目录内文件变动同样命中）
      const declaredEntries = [...new Set(declaredPaths.map((p) => String(p).replace(/\\/g, '/')))]
      const hits = winFiles.filter((w) => declaredEntries.some((d) => scopeEntryMatches(w, d)))
      if (hits.length > 0) {
        declaredSignal = true
        own.push(`[声明面信号] ${hits.length} 个 design 声明文件在冻结后窗口 diff（归属四信号全失效——消息被包装层改写/裸提交形态）`)
        for (const f of hits) ownFileSet.add(f)
      }
    }
    const ownFiles = [...ownFileSet]
    const governanceOnly = own.length > 0 && ownFiles.length > 0 && ownFiles.every((f) => f.startsWith('.sillyspec/'))
    const touchedPromiseFace = ownFiles.some((f) => promiseFace.includes(f))
    return { drifted: own.length > 0, ownCommits: own, head, ownFiles, governanceOnly, touchedPromiseFace, declaredSignal }
  } catch { return { drifted: false, ownCommits: [], head: null, ownFiles: [], governanceOnly: false, touchedPromiseFace: false } }
}

/**
 * 交付面锚定判定（2026-10-24-flow-done-review-artifact-drift-loop，坑实证三连循环）：
 * 复审锚（review.json.reviewedAgainst）之后的本变更 own 提交只碰治理文件（.sillyspec/**，
 * 典型形态=review.json 自身的归档前提交）且未触承诺面（requirements/design）→ 评审对象
 * （交付面）自锚点起未变，结论有效。
 *
 * 堵 detectPatchDrift 两保留路径的复合盲区：reviewAnchoredToHead 要求锚==当前 HEAD——锚与
 * HEAD 之间隔着 review.json 提交即恒 false；governanceOnly 看整个冻结窗——窗口内更早的
 * 复审前修复提交（复审 reviewedAgainst 已覆盖）把 ownFiles 拖进交付文件 → 恒 false →
 * 隔离重评 → 重评再提交 review.json 又前移……循环。本判定把「已覆盖」的度量单位从窗口
 * 换成锚点：锚后的 own 提交才是复审未见的面。
 *
 * fail-safe：锚空/非祖先（rebase 重写）/git 失败 → false（宁可多评）。
 * @returns {{ok: boolean, ownCount: number, files: string[], touchedPromiseFace: boolean}}
 */
export function deliveryFaceAnchoredAfter({ cwd, change, anchorSha, changesDirPrefix, ownAuthors, ownership = null, declaredPaths = null }) {
  try {
    const a = String(anchorSha || '').trim().toLowerCase()
    if (!/^[0-9a-f]{7,40}$/.test(a)) return { ok: false, ownCount: 0, files: [], touchedPromiseFace: false }
    // 非零退出码（非祖先/git 失败）由 execFileSync 抛出走 catch fail-safe
    execFileSync('git', ['merge-base', '--is-ancestor', a, 'HEAD'], { cwd, encoding: 'utf8', timeout: 30000, windowsHide: true })
    const log = execFileSync('git', [...COMMIT_LOG_ARGS, `${a}..HEAD`], { cwd, encoding: 'utf8', timeout: 30000, windowsHide: true })
    const files = []
    let ownCount = 0
    // ownership 口径（2026-12-18-shared-repo-change-ownership task-04 / FR-07）：窗口提交按快照三值切分——
    // own 计入；归属不明提交触及本变更 own/声明文件 → 保守计入（评审结论不锚定，宁可多评）；他侧不计。
    const snapshot = activeOwnership(ownership)
    if (snapshot) {
      const bySha = new Map((snapshot.commits || []).map((c) => [String(c.sha || '').toLowerCase(), c]))
      const ownFace = new Set(snapshot.files.filter((f) => ownershipHasOwn(snapshot, f.path)).map((f) => f.path))
      // 声明面匹配同 detectPatchDrift（D-011@v1 矩阵）：目录声明下归属不明提交触及目录内文件 → 不锚定
      const declaredList = (Array.isArray(declaredPaths) ? declaredPaths : []).map((p) => toPosixPath(p).replace(/^NEW:/, ''))
      const touchesDeclared = (f) => declaredList.some((d) => scopeEntryMatches(f, d))
      for (const c of parseCommitLog(log)) {
        if (!c.subject) continue
        const cls = (bySha.get(String(c.sha || '').toLowerCase()) || {}).ownership
        const isOwn = cls === 'own' || (cls !== 'foreign' && isOwnCommitForChange(c, change, changesDirPrefix, ownAuthors))
        const ambiguousTouch = cls === 'ambiguous' && (c.files || []).some((f) => ownFace.has(f) || touchesDeclared(f))
        if (isOwn || ambiguousTouch) {
          ownCount++
          for (const f of c.files) files.push(f)
        }
      }
    } else {
      for (const c of parseCommitLog(log)) {
        if (!c.subject) continue
        // 归属口径与 detectPatchDrift 同源（isOwnCommitForChange，2026-11-24-token-commit-change-dir-attribution）。
        if (isOwnCommitForChange(c, change, changesDirPrefix, ownAuthors)) {
          ownCount++
          for (const f of c.files) files.push(f)
        }
      }
    }
    const promiseFace = [`.sillyspec/changes/${change}/requirements.md`, `.sillyspec/changes/${change}/design.md`]
    const touchedPromiseFace = files.some((f) => promiseFace.includes(f))
    const ok = files.every((f) => f.startsWith('.sillyspec/')) && !touchedPromiseFace
    return { ok, ownCount, files, touchedPromiseFace }
  } catch { return { ok: false, ownCount: 0, files: [], touchedPromiseFace: false } }
}

/**
 * patch 冻结面收集（2026-09-25-thin-r16-patches 修复①，R16 P2：agent 提交晚于 done →
 * 冻结件只有治理件）。committed 提交面为主；exclusive（会话专属 worktree，调用方按
 * gate-snapshot 同款判定注入）时未提交 dirty 交付面一并入冻结——独占树内 dirty 全归属本变更；
 * 共享主仓无法归属 → 不入面只警告（他侧声明的 dirty 连警告都免）。
 */
/**
 * dirty_gate_ignore 读取（2026-10-23-dirty-gate-ignore，module_gate_ignore/readFlowConfig
 * 同款逐键正则防线）：local.yaml 单行逗号串（目录/文件前缀，posix），列表块形态不支持。
 * 三态 fail-soft——未配置/键值非法/local.yaml 不可读 → 空清单（dirty 门行为与现状逐字一致）。
 * 定位：传 cwd 时与 `config cat` 同候选链（spec 根 → cwd 祖先链 → git common-dir，2026-12-25
 * 新工作区实测统一），未命中/异常回落 join(specBase,'local.yaml')；不传 cwd 保持原口径。
 */
export function readDirtyGateIgnore(specBase, cwd = null) {
  try {
    let p = join(specBase, 'local.yaml')
    if (cwd) {
      try {
        const hit = resolveLocalYaml(cwd, { specBase })
        if (hit.exists && hit.path) p = hit.path
      } catch { /* 候选链异常 → 回落 specBase 原路径 */ }
    }
    const raw = readFileSync(p, 'utf8')
    const m = raw.match(/^\s*dirty_gate_ignore\s*:\s*(.+)$/m)
    if (!m) return []
    return m[1].split(',').map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean)
  } catch { return [] }
}

/**
 * 本变更删除面采集（2026-11-19-closeout-noise-fix，负面②）：design 声明清单存在性核验用——
 * 删除类交付（baseline..HEAD 已提交删除 ∪ 工作树未提交删除）主仓不在盘是删除语义而非跨仓
 * 嫌疑。两源并集：① diff --diff-filter=D（已提交删除，committed 冻结面同款窗口）；② status
 * porcelain 状态码含 D 的行（未 stage / 已 stage 未提交删除，rename 箭头取新侧）。fail-safe：
 * git 失败返回空集（删除面缺席 → 调用方回到现状点名，不新造阻断）。
 * @param {string} cwd 仓库根
 * @param {string} [baseline] flow start 基线提交（不可解析 → 只采工作树删除源）
 * @returns {Set<string>} posix 路径集
 */
export function collectDeletedFace(cwd, baseline) {
  const deleted = new Set()
  const okBaseline = baseline && /^[0-9a-f]{4,40}$/i.test(baseline)
  try {
    if (okBaseline) {
      // A5：快照开启时由同一窗口 `--name-status -z -M` 的 D 状态派生（rename R 不计 D）；无快照回退原 --diff-filter=D 调用
      const files = sharedDeletedPaths(cwd, baseline, { timeout: 30000 })
      if (files) for (const p of files) if (p) deleted.add(p)
    }
  } catch { /* 已提交删除源失败 → 只靠工作树源 */ }
  try {
    const entries = snapshotStatusZ(cwd, { timeout: 30000 })
    if (entries) for (const entry of entries) {
      // XY 任一为 D（未 stage 删除「 D」/已 stage「D 」/删+增「AD」）；rename 取新路径
      if (entry.x === 'D' || entry.y === 'D') {
        if (entry.path) deleted.add(entry.path)
      }
    }
  } catch { /* 工作树删除源失败 → 只靠已提交源 */ }
  return deleted
}

export function collectFreezeFiles({ cwd, specBase, change, committed, exclusive, declaredPaths, ownership = null, freezeDirty = false }) {
  const deliverable = (f) => !String(f).replace(/\\/g, '/').startsWith('.sillyspec/')
    && !isToolGovernancePath(f)
  let dirty = []
  try {
    // NUL 分隔 -z --untracked-files=all：逐文件展开防目录折叠，且中文/空格/特殊字符路径
    // 不受 core.quotepath 引号转义影响（P0-1 r3：与 dirtyFaceHash 同源机器解析）。
    const entries = snapshotStatusZ(cwd, { timeout: 30000 })
    for (const entry of entries || []) {
      const path = entry && typeof entry.path === 'string' ? entry.path : ''
      if (path && deliverable(path) && !dirty.includes(path)) dirty.push(path)
    }
  } catch { /* git 失败零 dirty 面 */ }
  // 已知残渣前缀剔除（2026-10-23-dirty-gate-ignore，单一源）：仓主显式声明的残渣面
  // （quicklog/、测试夹具运行库等）不进 dirty 冻结缺口——剔除进 dirtyIgnored 随返回值
  // 留证（权威门打 ℹ️ 留痕行）；预检（flow-preflight.js）经本函数自动同源继承。
  const ignorePrefixes = readDirtyGateIgnore(specBase, cwd)
  const dirtyIgnored = ignorePrefixes.length > 0 ? dirty.filter((f) => ignorePrefixes.some((pfx) => f.startsWith(pfx))) : []
  if (dirtyIgnored.length > 0) dirty = dirty.filter((f) => !dirtyIgnored.includes(f))
  // ownership 分流（2026-12-18-shared-repo-change-ownership task-04 / FR-06）：面内按快照细分 own / ambiguous /
  // foreign——foreign（提交事实他侧）排除并随 dirtyForeign 留痕（调用方一行说明）；own 与 ambiguous 都进既有
  // dirtyWarned 缺口（阻断语义与旧行为一致，非新增门）；声明面本身不构成 own。快照无记录的 dirty 文件按 ambiguous。
  const snapshot = activeOwnership(ownership)
  const dirtyClass = new Map()
  let dirtyForeign = []
  if (snapshot) {
    const byPath = new Map(snapshot.files.map((f) => [f.path, f]))
    const foreign = []
    for (const f of dirty) {
      const cls = (byPath.get(f) || {}).attribution || 'ambiguous'
      dirtyClass.set(f, cls)
      if (cls === 'foreign') foreign.push(f)
    }
    dirtyForeign = foreign
    dirty = dirty.filter((f) => !foreign.includes(f))
  }
  // 归属切分单点：exclusive（worktree/--freeze-dirty）与共享主仓共用——他侧已声明 dirty 永不入冻
  // （评审 P2 修复：--freeze-dirty 承诺「非他侧声明」，全量冻入会造成跨变更审计双计；worktree
  // 下 own 恒为全量，切分无伤）
  let ownDirty = dirty
  try {
    ownDirty = splitOwnVsForeignDiffFiles(cwd, change, dirty, { specBase }).own
  } catch { /* 归属切分失败：exclusive 保留全量（声明即边界），共享主仓退全量警告 */ }
  const declared = Array.isArray(declaredPaths)
    ? declaredPaths.map((p2) => String(p2).replace(/\\/g, '/').replace(/^NEW:/, '')).filter((p2) => p2 && !p2.startsWith('.sillyspec/'))
    : []
  // 面内判定（2026-12-24-micro-scope-delivery-governance D-002@v1 / D-004@v2）：includes 精确 → scopeEntryMatches
  // ——micro 目录 scope（`src/`）与 design 目录条目（含升档回填 `src`）下目录内 dirty 判面内（阻断）、
  // 面外走既有 dirtyOutsideFace advisory；glob 条目不认（pathMatches 去 glob）。其余分支逐字不动。
  const inFace = (f) => declared.some((d) => scopeEntryMatches(f, d))
  // --freeze-dirty 显式声明（ownership 口径，D-004@v4 约束 4 / FR-06）：不再「非他侧声明即全量并入」——
  // own 直接并入；ambiguous 仅声明面内（非 foreign）以 explicit-declaration 并入并随 explicitDeclared
  // 返回（调用方写 flow-state.freeze_dirty 绑定当次内容哈希/锚点；声明后新增修改重新判 ambiguous）；
  // 声明面外 ambiguous 不并入（有声明面 → dirtyOutsideFace advisory；无声明面 → 保守留缺口）。
  if (exclusive && snapshot && freezeDirty) {
    const ownAdd = ownDirty.filter((f) => dirtyClass.get(f) === 'own')
    const ambIn = ownDirty.filter((f) => dirtyClass.get(f) !== 'own' && inFace(f))
    const ambOut = ownDirty.filter((f) => dirtyClass.get(f) !== 'own' && !inFace(f))
    const added = [...new Set([...ownAdd, ...ambIn])]
    return {
      files: [...new Set([...committed, ...added])], dirtyAdded: added,
      dirtyWarned: declared.length > 0 ? [] : ambOut, dirtyIgnored,
      dirtyOutsideFace: declared.length > 0 ? ambOut : [], dirtyForeign, explicitDeclared: ambIn,
    }
  }
  if (exclusive) return { files: [...new Set([...committed, ...ownDirty])], dirtyAdded: ownDirty, dirtyWarned: [], dirtyIgnored, dirtyOutsideFace: [], dirtyForeign, explicitDeclared: [] }
  // 交付面收窄（2026-11-28-dirty-gate-deliverable-scope FR-01~03）：design 文件变更清单非空时，
  // dirty 缺口只保留与声明面有交集的（面内未入冻=本变更交付缺失，照拦）；面外（用户本地其他
  // 工作）归 dirtyOutsideFace 由调用方 advisory 披露、不阻断。清单缺席/为空 = fail-closed 原行为。
  let dirtyWarned = ownDirty
  let dirtyOutsideFace = []
  if (declared.length > 0 && ownDirty.length > 0) {
    dirtyWarned = ownDirty.filter((f) => inFace(f))
    dirtyOutsideFace = ownDirty.filter((f) => !inFace(f))
  }
  return { files: [...committed], dirtyAdded: [], dirtyWarned, dirtyIgnored, dirtyOutsideFace, dirtyForeign, explicitDeclared: [] }
}

/**
 * 会话专属 worktree 孤儿提交面扫描（2026-10-12-close-trace-freeze-integrity FR-02）。
 *
 * 事故形态（multi-agent-platform 2026-10-12-ws-ref-ws-name 取证）：实现提交在会话 worktree
 * 内完成但不在 flow done 时点 HEAD 的祖先链（reset/detach/平行分支）——baseline..HEAD 提交面
 * 与 git status 脏面都看不到，冻结面静默缺实现（+38/-10 实现零留痕、归档后 apply 才找回）。
 *
 * 扫描面：本 worktree 的 HEAD reflog（linked worktree 独立 reflog，会话独占不污染）。取不在
 * HEAD 祖先链、也不在 baseline 祖先链（flow start 前的既有历史不算缺口）的提交；其 patch-id
 * 与 baseline..HEAD 任一提交等价（amend/rebase 残留同内容）视为已覆盖剔除；余者触及交付面
 * 文件（非 .sillyspec/）即入缺口。只读不写，git 全失败返回空面（fail-safe）。
 * 已知边界（钉行为见 test/close-trace-freeze-integrity.test.mjs「merge 提交自身不判」用例）：
 * merge 形态的孤儿提交经 `git show`（combined diff 常空）取不到文件面 → 自身不判；但其
 * 侧支成员提交若发生在 HEAD 轨迹上（checkout 后 commit）reflog 仍可见、照判——盲区不掩盖
 * 成员工作，留披露不静默。
 *
 * @param cwd 会话专属 worktree 根（调用方保证路径判定命中，本函数不复判）
 * @param opts.baseline flow start 基线提交（不可解析时返回空面——区间无法建立）
 * @returns {{ commits: string[], files: string[] }} commits 去重提交 SHA、files 并集交付文件（posix）
 */
export function scanOrphanFace(cwd, { baseline } = {}) {
  const empty = { commits: [], files: [] }
  const git = (args, opts = {}) => {
    try {
      return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true, ...opts }).trim()
    } catch { return null }
  }
  if (!baseline || !/^[0-9a-f]{4,40}$/i.test(baseline)) return empty
  if (git(['cat-file', '-e', `${baseline}^{commit}`]) === null) return empty
  const head = git(['rev-parse', 'HEAD'])
  if (!head) return empty
  // baseline..HEAD 提交集 + 各自 patch-id（等价覆盖面）
  const inRange = String(git(['log', '--no-merges', '--format=%H', `${baseline}..${head}`]) || '')
    .split('\n').map((s) => s.trim()).filter(Boolean)
  const covered = new Set(inRange)
  const patchIdOf = (commit) => {
    const diff = git(['show', '--no-color', '--pretty=format:', '--patch', '--no-merges', commit])
    if (!diff) return null
    const out = git(['patch-id', '--stable'], { input: diff + '\n' })
    return out ? out.split(/\s+/)[0] : null
  }
  const coveredIds = new Set()
  for (const c of inRange) {
    const pid = patchIdOf(c)
    if (pid) coveredIds.add(pid)
  }
  // 本 worktree HEAD reflog 全轨迹（linked worktree 独立）
  const reflogHashes = String(git(['reflog', 'show', '--format=%H', 'HEAD']) || '')
    .split('\n').map((s) => s.trim()).filter(Boolean)
  const isAncestor = (sha, of) => git(['merge-base', '--is-ancestor', sha, of], {}) !== null
  const deliverable = (f) => !String(f).replace(/\\/g, '/').startsWith('.sillyspec/')
    && !isToolGovernancePath(f)
  const orphanCommits = []
  const orphanFiles = new Set()
  for (const h of [...new Set(reflogHashes)]) {
    if (covered.has(h)) continue
    // exit code 0 = ancestor；execFileSync 抛非零 → 返回 null
    if (isAncestor(h, head)) continue
    if (isAncestor(h, baseline)) continue // flow start 前既有历史（worktree 建立期轨迹）
    const pid = patchIdOf(h)
    if (pid && coveredIds.has(pid)) continue // amend/rebase 等价残留
    const files = String(git(['show', '--no-color', '--name-only', '--pretty=format:', '--no-merges', h]) || '')
      .split('\n').map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean).filter(deliverable)
    if (files.length === 0) continue // 只碰治理面的孤儿不入缺口
    orphanCommits.push(h)
    for (const f of files) orphanFiles.add(f)
  }
  return { commits: orphanCommits, files: [...orphanFiles].sort() }
}

/**
 * thin 通道三态行构造（writeCloseTraceArtifacts 的 snapObj.rows 数据源，纯函数）：
 * ownFiles 过 filterDeliverableFiles（与 scope-audit actual 侧同口径——治理工件目录不进
 * 快照行）× design 清单 pathMatches 判三态（planned/unplanned；与主链路三态判定同款）；
 * stats（collectNumstatByPath 产物 Map）缺档落 null 行数（不出伪数据）；planEntries 空/缺省
 * → 实际侧 only 行（无 verdict，与主链路计划侧降级同语义）。清单条目未命中冻结面 →
 * untouched 0/0 补行（跨仓条目带 crossRepo 保持 ⊘ 形态，主链路补行同语义）。
 * crossRepoRows（2026-10-10-cross-repo-patch-freeze D-002@v1 可选第 4 参）：scope-audit
 * reconcileCrossRepoPlan 的跨仓对账行（真实三态或 degraded ⊘，均带 crossRepo 标记）——
 * 提供时带 repo 的声明条目若已被对账行覆盖（crossRepo+pathMatches 双判）不再落 ⊘ 补行
 * （跨仓实改不谎报「未动」）；缺省 undefined → 现行为逐字节零回归（单仓变更/对账失败
 * fail-soft 退路）。
 * @returns {{ rows: Array<object>, totals: { files: number, additions: number, deletions: number } }}
 */
export function buildThinSnapshotRows({ ownFiles, stats, planEntries, crossRepoRows }) {
  const plan = Array.isArray(planEntries) ? planEntries : []
  const crossRows = (Array.isArray(crossRepoRows) ? crossRepoRows : []).filter((r) => r && typeof r === 'object')
  const statMap = stats instanceof Map ? stats : new Map()
  const rowFiles = filterDeliverableFiles([...new Set((Array.isArray(ownFiles) ? ownFiles : [])
    .map((f) => String(f).replace(/\\/g, '/')).filter(Boolean))]).sort()
  const rows = []
  const matched = new Set()
  for (const f of rowFiles) {
    const st = statMap.get(f) || {}
    const row = {
      path: f,
      additions: Number.isFinite(st.additions) ? st.additions : null,
      deletions: Number.isFinite(st.deletions) ? st.deletions : null,
      kind: st.kind || 'modified',
    }
    if (plan.length > 0) {
      const entry = plan.find((e) => e && pathMatches(f, e.path))
      if (entry) {
        matched.add(entry.path)
        row.planned = entry.operation || null
        row.verdict = 'planned'
      } else {
        row.planned = null
        row.verdict = 'unplanned'
        const facility = classifyToolScaffold(f)
        if (facility) row.facility = facility
      }
    }
    rows.push(row)
  }
  for (const e of plan) {
    if (!e || matched.has(e.path)) continue
    // 跨仓对账覆盖判定（D-002@v1）：crossRepoRows 提供且该声明条目已被对账行覆盖（同 repoKey
    // + pathMatches 双判——对账行是真实三态或 degraded ⊘，覆盖即不再补恒 ⊘ 行）；对账行缺失
    // （fail-soft 退路/降级仓无行）→ 照旧补 ⊘ 行
    if (e.repo && crossRows.some((r) => r.crossRepo === e.repo && pathMatches(String(r.path || ''), e.path))) continue
    // 兜底合并（2026-10-13-declared-paren-strip）：declared 路径剥括号残片（normalizePath，
    // 与解析端同源）后与实际行精确等值 → 不补占位行；实际行归因升 planned（取更准一行），
    // totals 按唯一路径计。防他源污染形态致同文件双行/文件数虚高（缺陷档案实证形态的兜底层）。
    const clean = normalizePath(String(e.path || ''))
    const hitRow = clean ? rows.find((r) => r.path === clean && !r.crossRepo) : null
    if (hitRow) {
      matched.add(e.path)
      if (hitRow.verdict !== 'planned') {
        hitRow.planned = e.operation || null
        hitRow.verdict = 'planned'
      }
      continue
    }
    rows.push({
      path: e.path, planned: e.operation || null, additions: 0, deletions: 0,
      kind: 'modified', verdict: 'untouched',
      ...(e.repo ? { crossRepo: e.repo } : {}),
    })
  }
  // 跨仓对账行并入总表（D-002@v1，heavy 通道同款语义——「跨仓行并入后自然计入 totals」）：
  // 主仓行在前、跨仓行按仓追加；真实三态行（实 +/- 行数）替换恒 ⊘ 谎报
  rows.push(...crossRows)
  let additions = 0
  let deletions = 0
  for (const r of rows) {
    if (Number.isFinite(r.additions)) additions += r.additions
    if (Number.isFinite(r.deletions)) deletions += r.deletions
  }
  return { rows, totals: { files: rows.length, additions, deletions } }
}

/**
 * heavy 通道沉淀资产面投影（writeCloseTraceArtifacts 的 files/totals 数据源，纯函数；
 * 2026-10-07-unify-close-trace，评审 P3 覆盖清偿抽纯函数）：rows → 主仓实改行——
 * untouched 0/0 是声明不是改动、crossRepo 行 patch 不在主仓，均不入；verdict 缺失行
 * （计划侧降级形态）按实改保留；null 行数不计合计（不出伪数据）。
 * @returns {{ rows: object[], files: string[], totals: { files: number, additions: number, deletions: number } }}
 */
export function projectTraceFaceRows(rows) {
  const face = (Array.isArray(rows) ? rows : [])
    .filter((r) => r && typeof r === 'object' && !r.crossRepo && r.verdict !== 'untouched')
  let additions = 0
  let deletions = 0
  for (const r of face) {
    if (Number.isFinite(r.additions)) additions += r.additions
    if (Number.isFinite(r.deletions)) deletions += r.deletions
  }
  return { rows: face, files: face.map((r) => r.path), totals: { files: face.length, additions, deletions } }
}

/**
 * 收口留痕单套写（2026-10-09-close-trace-single-set）：thin（flow done）与 heavy
 * （execute --done）统一只落 change.patch + change-patch.json 两件。原对账快照面
 * （scope-audit.json + scope-audit.patch，2026-10-07-unify-close-trace 起与沉淀资产面
 * 双轨并写）停写：对账数据并入 change-patch.json 的 scopeAudit 子对象，顶级键
 * （change/baseline/head/files/totals/savedAt/note/moduleScope 等）原位不动——
 * fr-index/knowledge-graph/flow 漂移检测与平台 assets.py/parser.py 等顶级字段读方零改动。
 * patchText 一次 sha256 锚定 patch 与 patchStatus；patchText 空/null → failed、不落
 * patch 文件。读侧兼容链（scopeAudit 子对象 > 旧 scope-audit.json > .runtime 快照 >
 * thin 回放 > 实时区间）兜存量归档，旧名只读不写。
 *
 * @param {string} changeDir 变更目录（活跃或归档侧——归档竞态由调用方解析）
 * @param {object} snapObj scopeAudit 子对象主体（mode/ok/degradedReason/baseAnchor/
 *   totals/rows/excluded/note[/repos]；closedBy 由调用方携带标收尾通道——读侧回放按它
 *   标注，缺省 'execute --done' 兼容旧快照）
 * @param {object} meta change-patch.json 顶级增量键（note/moduleScope 等，展开在 totals 后）
 * @returns {{ patchStatus: 'ok'|'failed', patchSha256: string|null }}
 */
export function writeCloseTraceArtifacts({ changeDir, change, baseline, head, files, metaTotals, patchText, savedAt, snapObj, meta = {}, patchStatus = null }) {
  const fileList = Array.isArray(files) ? files : []
  const patchOk = typeof patchText === 'string' && patchText.length > 0
  const patchBody = patchOk ? (patchText.endsWith('\n') ? patchText : patchText + '\n') : null
  const patchSha256 = patchBody
    ? createHash('sha256').update(patchBody.replace(/\r\n/g, '\n'), 'utf8').digest('hex')
    : null
  // 显式 patchStatus（2026-10-19-thin-empty-face-cross-repo-freeze）：空面跨仓冻结
  // 没有主仓 patchText，但冻结本身成功——调用方传 'ok' 表达「冻结成功，无主仓 patch」，
  // 不能复用 patchText 判空落 'failed'（平台/归档读者会把成功冻结误判为采集失败）。
  const status = patchStatus === 'ok' || patchStatus === 'failed' ? patchStatus : (patchOk ? 'ok' : 'failed')
  if (patchOk) writeFileSync(join(changeDir, 'change.patch'), patchBody)
  writeFileSync(join(changeDir, 'change-patch.json'), JSON.stringify({
    change,
    baseline: baseline ?? null,
    head: head ?? null,
    files: fileList,
    totals: metaTotals && typeof metaTotals === 'object'
      ? metaTotals
      : { files: fileList.length, additions: 0, deletions: 0 },
    savedAt,
    // T2 2026-12-16-sillyspec-worktree-target-branch D-015@v1 / 父包 D-034@v1③：交付轮次绑定——
    // execute 路径轮次签发（run/gates.js issueChildDeliveryRound）早于本写入，直接命中；
    // thin 路径签发晚于本写入，由 flow.js 签发后 backfillChangePatchRound 回填。非受管/不可读 → null（向后兼容）。
    deliveryRoundId: readOwnershipDeliveryRoundId(changeDir),
    ...meta,
    scopeAudit: { ...snapObj },
    ...(patchSha256 ? { patchSha256 } : {}),
    patchStatus: status,
  }, null, 2) + '\n')
  return { patchStatus: status, patchSha256 }
}

/** 读子包 master-ownership.json 的当前 deliveryRoundId（非受管/缺失/损坏 → null）。 */
function readOwnershipDeliveryRoundId(changeDir) {
  try {
    const own = JSON.parse(readFileSync(join(changeDir, 'master-ownership.json'), 'utf8'))
    return own && typeof own.deliveryRoundId === 'string' && own.deliveryRoundId ? own.deliveryRoundId : null
  } catch { return null }
}

/**
 * thin 路径回填（T2 D-015@v1）：flow done 的 close-trace 写入早于轻量子包轮次签发，
 * 签发后把 deliveryRoundId 回填进 change-patch.json（幂等；文件缺失/损坏 → false 不抛）。
 * @returns {boolean} 是否回填成功
 */
export function backfillChangePatchRound(changeDir, deliveryRoundId) {
  if (!changeDir || !deliveryRoundId) return false
  const p = join(changeDir, 'change-patch.json')
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'))
    if (!j || typeof j !== 'object') return false
    if (j.deliveryRoundId === deliveryRoundId) return true
    j.deliveryRoundId = deliveryRoundId
    writeFileSync(p, JSON.stringify(j, null, 2) + '\n')
    return true
  } catch { return false }
}

/**
 * 实测面回填（修复③：ledger 子步断点续跑 skip 后回执不失忆）——从 verify-runs 最近
 * test-result.json（带 change 键）重建摘要；无匹配返回 null。
 */
export function backfillGateSummary(runtimeRoot, change) {
  try {
    const runsDir = join(runtimeRoot, 'verify-runs')
    if (!existsSync(runsDir)) return null
    for (const d of [...readdirSync(runsDir)].sort().reverse()) {
      const p = join(runsDir, d, 'test-result.json')
      if (!existsSync(p)) continue
      let r
      try { r = JSON.parse(readFileSync(p, 'utf8')) } catch { continue }
      if (r && r.change === change) {
        return `test: ${r.status ?? '?'}${r.command ? ` ← ${r.command}` : ''}${typeof r.duration_ms === 'number' ? `（${(r.duration_ms / 1000).toFixed(1)}s）` : ''} 结果：${p}`
      }
    }
  } catch { /* 回填 best-effort */ }
  return null
}

// 2026-12-30-cli-tick-hint-and-review-prompt-slim own 最终态刷新：本文件属 baseline 后他侧 flow-snapshot-dedup 接线面——隔离验证输入快照按本变更 own 物化时需含 HEAD 版（否则 flow-snapshot 等价性断言 A1/A2/A7 在快照内失效）。
