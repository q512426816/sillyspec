/**
 * decision-renumber.js — 存量决策号一次性迁移（2026-10-14-decision-legacy-renumber）。
 *
 * 背景：epoch 全局化（2026-10-14-decision-global-id-epoch）落地后新蒸馏条目自动发全局号，但存量
 * 701 条 legacy 局部号节段无跨变更承接机制、不会自然退役。用户裁决一次性迁移（翻「存量不回填」
 * 旧案——fr-index D-007 是设计取舍非技术禁忌，翻案理由随本变更蒸馏留痕）。epoch 读面（双形态解析/
 * 原编号字段/originId 匹配）已就位——迁移产物所有消费方零改动即认识。
 *
 * 纯函数两段（CLI 层 src/stages/knowledge.js case 'renumber' 负责 fs 与原子写）：
 *   planRenumber(knowledgeRoot)——扫描全部域文件产出迁移计划：
 *     · legacy 节段（局部号标题 D-\d+ 且无原编号字段）按「文件字母序 × 节段序」发号
 *       D-<域>-NNN（域=所在文件名去 .md；NNN=该域全域既有 epoch 号 max+1 起批内递增）；
 *     · fanout 组（同变更同号同版本跨文件副本）单一身份——全组共用一号，号域=字母序首文件域；
 *     · 无变更行条目不分组（同号无变更 ≠ 同一决策——backend.md 双 D-001@v1 无变更行实证是
 *       两条不同决策），逐节独立发号；
 *     · epoch 形态节段（全局号标题或原编号在场）零触碰——幂等判定面。
 *   applyRenumberPlan(contentByFile, plan)——按计划重写：标题行旧 id → 新全局号、
 *   「原编号：<旧号>」插入变更行后（无变更行则状态行后，再退标题行后）、其余行逐字节保留、
 *   节段次序不变；joinKnowledgeFile 复用既有归一落盘形态。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { splitKnowledgeSections, joinKnowledgeFile } from './decision-distill.js'
import { buildGlobalDecisionIdRegex, buildDecisionNumericIdRegex, buildFrSectionRegex, isGlobalDecisionId, isGlobalFrId, extractFrLocalId, mintHashId } from './knowledge-id.js'

const EPOCH_NUMBER_RE = buildGlobalDecisionIdRegex() // epoch 全局号双形态（域必选；legacy 局部号仍由 LOCAL_NUMBER_RE 判）
const LOCAL_NUMBER_RE = /^D-\d+$/

/** 扫描 decisions 域文件集（files 元素含 splitKnowledgeSections 产物，零写盘） */
function scanDomainFiles(knowledgeRoot) {
  const decisionsDir = join(knowledgeRoot, 'decisions')
  const files = []
  if (!existsSync(decisionsDir)) return files
  for (const f of readdirSync(decisionsDir).sort()) {
    if (!f.endsWith('.md')) continue
    const content = readFileSync(join(decisionsDir, f), 'utf8')
    const { preamble, sections } = splitKnowledgeSections(content)
    files.push({ file: `decisions/${f}`, domain: f.replace(/\.md$/, ''), content, preamble, sections })
  }
  return files
}

/**
 * 纯函数（只读扫描）：产出迁移计划。
 * @param {string} knowledgeRoot knowledge 目录
 * @returns {{ files: Array<{file, domain, content, ops: Array<{secIdx, fromId, toNumber}>}>,
 *   stats: { legacySections, fanoutGroups, fanoutCopies, mintedNumbers, noChangeEntries, untouchedEpoch, perDomainStart: object } }}
 *   perDomainStart = 各发号域的起始号（既有 epoch max+1）；ops 为空的文件也保留（content 供 CLI 指纹校验）
 */
export function planRenumber(knowledgeRoot, opts = {}) {
  if (opts && opts.duplicateOnly) return planDuplicates(knowledgeRoot, opts)
  const files = scanDomainFiles(knowledgeRoot)
  // 各域既有 epoch 号 max（发号起点——不与已发号冲突）
  const domainMax = new Map()
  let untouchedEpoch = 0
  for (const { sections } of files) {
    for (const s of sections) {
      const m = buildDecisionNumericIdRegex().exec(s.number) // numeric 迁移发号 max 扫描只认数字尾
      if (m) domainMax.set(m[1], Math.max(domainMax.get(m[1]) || 0, parseInt(m[2], 10)))
    }
  }
  const isLegacy = (s) => LOCAL_NUMBER_RE.test(s.number) && !s.origin && !EPOCH_NUMBER_RE.test(s.number)
  for (const { sections } of files) for (const s of sections) if (!isLegacy(s)) untouchedEpoch++
  // fanout 分组：同变更（非空）同号同版本跨文件 → 单一身份（组号=字母序首文件域——files 已按文件名排序）
  const groupKeyOf = (s) => `${s.change}#${s.number}@v${s.version}`
  const groups = new Map()
  files.forEach((f) => f.sections.forEach((s) => {
    if (!isLegacy(s) || !s.change) return
    const k = groupKeyOf(s)
    if (!groups.has(k)) groups.set(k, { domain: f.domain, members: [] })
    groups.get(k).members.push({ file: f.file, secIdx: f.sections.indexOf(s) })
  }))
  const fanoutGroups = [...groups.values()].filter((g) => g.members.length >= 2)
  const fanoutCopies = fanoutGroups.reduce((a, g) => a + g.members.length, 0)
  // 组号预分配（确定性：组键排序）
  const minted = new Map()
  const nextFor = (domain) => {
    const cur = Math.max(domainMax.get(domain) || 0, minted.get(domain) || 0) + 1
    minted.set(domain, cur)
    return `D-${domain}-${String(cur).padStart(3, '0')}`
  }
  const groupNumber = new Map()
  for (const k of [...groups.keys()].sort()) {
    const g = groups.get(k)
    if (g.members.length >= 2) groupNumber.set(k, nextFor(g.domain))
  }
  // 逐文件逐节段：组员复用组号，其余 legacy 独立发号（域=所在文件域）
  const perFileOps = new Map()
  let legacySections = 0
  let mintedNumbers = 0
  let noChangeEntries = 0
  for (const f of files) {
    const ops = []
    f.sections.forEach((s, si) => {
      if (!isLegacy(s)) return
      legacySections++
      if (!s.change) noChangeEntries++
      const fromId = `${s.number}@v${s.version}`
      let toNumber
      if (s.change && groups.get(groupKeyOf(s))?.members.length >= 2) {
        toNumber = groupNumber.get(groupKeyOf(s))
      } else {
        toNumber = nextFor(f.domain)
        mintedNumbers++
      }
      ops.push({ secIdx: si, fromId, toNumber })
    })
    perFileOps.set(f.file, ops)
  }
  mintedNumbers += groupNumber.size
  const perDomainStart = {}
  for (const d of new Set([...files.map((f) => f.domain), ...domainMax.keys(), ...minted.keys()])) {
    perDomainStart[d] = (domainMax.get(d) || 0) + 1
  }
  return {
    files: files.map((f) => ({ file: f.file, domain: f.domain, content: f.content, ops: perFileOps.get(f.file) || [] })),
    stats: { legacySections, fanoutGroups: fanoutGroups.length, fanoutCopies, mintedNumbers, noChangeEntries, untouchedEpoch, perDomainStart },
  }
}

/**
 * 纯函数（零 fs）：按计划重写。contentByFile 为计划时点内容（CLI 层先做指纹校验防他侧写入被覆盖）。
 * @param {Map<string,string>} contentByFile file → 全文
 * @param {object} plan planRenumber 产物
 * @returns {Map<string,string>} 仅有 op 的 file → 重写后全文
 */
export function applyRenumberPlan(contentByFile, plan) {
  const out = new Map()
  for (const fe of plan.files) {
    if (!fe.ops || fe.ops.length === 0) continue
    const content = contentByFile.get(fe.file)
    if (content == null) continue
    const isFrFile = fe.kind === 'fr' || fe.ops.some((o) => o.refs !== undefined && (String(o.fromId || '').startsWith('FR-') || fe.kind === 'fr'))
    const { preamble, sections } = isFrFile
      ? splitKnowledgeSections(content, { sectionRegex: buildFrSectionRegex(), buildId: (n) => n })
      : splitKnowledgeSections(content)
    const byIdx = new Map(fe.ops.map((o) => [o.secIdx, o]))
    for (let i = 0; i < sections.length; i++) {
      const op = byIdx.get(i)
      if (!op) continue
      const s = sections[i]
      const isRehash = op.refs !== undefined // 撞号模式 rehash op 带 refs[]（D-011@v4）；legacy op 无
      if (isRehash) {
        // 撞号模式：标题行改号 + 原编号行保留原值 / 缺失则补旧全局号（D-011@v4 / task-07）
        if (isFrFile) {
          s.lines[0] = s.lines[0].replace(op.fromId, op.toNumber)
          s.id = op.toNumber
        } else {
          s.lines[0] = s.lines[0].replace(op.fromId, `${op.toNumber}@v${s.version}`)
          s.id = `${op.toNumber}@v${s.version}`
        }
        const hasOrigin = s.lines.some((l) => /^原编号[：:]/.test(l))
        if (!hasOrigin) {
          let at = 1
          const vi = s.lines.findIndex((l) => /^变更[：:]/.test(l))
          if (vi > -1) at = vi + 1
          else {
            const si = s.lines.findIndex((l) => /^状态[：:]/.test(l))
            if (si > -1) at = si + 1
          }
          s.lines.splice(at, 0, `原编号：${op.fromId}`)
          s.origin = op.fromId
        }
        s.number = op.toNumber
      } else {
        // 存量 legacy 迁移（2026-10-14-decision-legacy-renumber）行为逐字节不变
        // 标题行：首个旧 id 出现即节头 id（其余行不动）
        s.lines[0] = s.lines[0].replace(op.fromId, `${op.toNumber}@v${s.version}`)
        // 原编号行：变更行后 > 状态行后 > 标题行后（不破「文件：紧跟锚点」行序红线）
        let at = 1
        const vi = s.lines.findIndex((l) => /^变更[：:]/.test(l))
        if (vi > -1) at = vi + 1
        else {
          const si = s.lines.findIndex((l) => /^状态[：:]/.test(l))
          if (si > -1) at = si + 1
        }
        s.lines.splice(at, 0, `原编号：${op.fromId}`)
        s.id = `${op.toNumber}@v${s.version}`
        s.number = op.toNumber
        s.origin = op.fromId
      }
    }
    out.set(fe.file, joinKnowledgeFile(preamble, sections))
  }
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// 撞号人工修复计划（2026-12-14-sillyspec-c1-c3-knowledge task-07；D-004 / D-011@v4 / D-013@v2）
// ─────────────────────────────────────────────────────────────────────────────

/** 全局号取域前缀（去掉尾段与可选 @vN）：D-core-011@v1 → D-core；FR-llm_provider-001 → FR-llm_provider */
function domainPrefixOf(globalId) {
  const core = String(globalId || '').replace(/@v\d+$/, '')
  const m = /^(D-.+|FR-.+)-(?:\d+|[a-z0-9]{6,8})$/.exec(core)
  return m ? m[1] : core
}

/** 收集当前 knowledge 全域已存在的号（decisions + fr 的 section.number）——目标号写前查重 */
export function collectExistingNumbers(knowledgeRoot) {
  const nums = new Set()
  for (const f of scanDomainFiles(knowledgeRoot)) for (const s of f.sections) nums.add(s.number)
  for (const f of scanFrDomainFiles(knowledgeRoot)) for (const s of f.sections) nums.add(s.number)
  return nums
}

/**
 * 撞号修复计划（planRenumber duplicateOnly 分支；纯函数只读零写盘）。
 * 口径（D-011@v4 / D-013@v2）：N 方保留方裁决按引用归属（每条引用须能判定归属；任一归属不明 → 整组 manual；
 * 恰好一方被引用 → 该方保留、其余 N-1 方各迁；≥2 方被引用 → 整组 manual；全无引用 → 变更名字典序最小者保留
 * （全 null 变更名组无保留方 → 整组 manual）；变更名为空者恒为被撞）；自动 rehash 必要条件：无引用 / 非 fanout /
 * 非 crossedWithDrift / 局部号可提取 / 目标号不在场且批内互斥 / 非真哈希碰撞；manual 按 op 独立判定不拖累其余 op。
 * @param {string} knowledgeRoot
 * @param {{ mint?: Function }} opts（mint 为 D-017 ⑦ 可测缝，缺省 mintHashId；CLI 不暴露）
 * @returns {{ mode: 'duplicates', files: Array<{file, kind, domain, content, ops: Array<{file, secIdx, fromId, toNumber, refs}>}>, groups: Array, manual: Array, manualOps: Array, stats: object }}
 */
function planDuplicates(knowledgeRoot, opts = {}) {
  const mint = typeof opts.mint === 'function' ? opts.mint : mintHashId
  const decFiles = scanDomainFiles(knowledgeRoot)
  const frFiles = scanFrDomainFiles(knowledgeRoot)
  const allFiles = [
    ...decFiles.map((f) => ({ ...f, kind: 'decision' })),
    ...frFiles.map((f) => ({ ...f, kind: 'fr' })),
  ]
  const existingNumbers = collectExistingNumbers(knowledgeRoot)
  const { duplicates } = findDuplicateGlobalIds({ knowledgeRoot })
  const usedSec = new Set()
  const locate = (m, g) => {
    if (!m.files || m.files.length !== 1) return null
    const fe = allFiles.find((f) => f.file === m.files[0])
    if (!fe) return null
    for (let i = 0; i < fe.sections.length; i++) {
      const s = fe.sections[i]
      if (s.number !== g.number) continue
      if ((s.change || null) !== (m.change || null)) continue
      if (g.version !== '' && String(s.version) !== String(g.version)) continue
      const key = `${fe.file}#${i}`
      if (usedSec.has(key)) continue
      return { fe, secIdx: i, key }
    }
    return null
  }
  const ownerOfRef = (ref, memberChanges) => {
    if (ref.changeQualified) return memberChanges.has(ref.changeQualified) ? ref.changeQualified : null
    if (ref.inChange && memberChanges.has(ref.inChange)) return ref.inChange
    return null
  }
  const batchIssued = new Set()
  const groups = []
  const manual = []
  const manualOps = []
  const opsByFile = new Map()
  for (const g of duplicates) {
    const members = g.sections // 已按变更名字典序（null 垫底）
    const memberChanges = new Set(members.map((m) => m.change).filter(Boolean))
    const groupRefs = g.refs || []
    const attributed = []
    const unattributed = []
    for (const ref of groupRefs) {
      const owner = ownerOfRef(ref, memberChanges)
      if (owner) attributed.push({ ...ref, owner })
      else unattributed.push({ ...ref, owner: null })
    }
    const refsByChange = new Map()
    for (const r of attributed) { if (!refsByChange.has(r.owner)) refsByChange.set(r.owner, []); refsByChange.get(r.owner).push(r) }
    const manualReasons = []
    const manualMessages = []
    const addReason = (code, message) => { if (!manualReasons.includes(code)) { manualReasons.push(code); manualMessages.push(message) } }
    if (g.crossedWithDrift) addReason('crossedWithDrift', '交叉漂移：组内成员与 identity_drift 交叉——整组 manual（identity_drift 优先于撞号修复）')
    if (members.some((m) => (m.files || []).length > 1)) addReason('fanout', 'fanout：任一方为多域多文件副本——整组 manual（writeAtomicSync 仅单文件原子）')
    if (members.some((m) => m.localId == null)) addReason('local_id_null', '局部号 null：局部号不可提取（无「全文：」锚 / 无原编号）——整组 manual')
    if (unattributed.length > 0) addReason('ref_unattributed', `归属不明：${unattributed.length} 处引用无法判定归属（无限定且引用方变更名不匹配任何成员）——整组 manual`)
    const referenced = [...new Set(attributed.map((r) => r.owner))]
    if (referenced.length >= 2) addReason('multi_referenced', `多方被引用：${referenced.length} 方被引用（${referenced.join(' / ')}）——整组 manual`)
    let keepChange = null
    if (!manualReasons.some((c) => c === 'ref_unattributed' || c === 'multi_referenced')) {
      if (referenced.length === 1) {
        keepChange = referenced[0]
      } else {
        const nonNull = members.map((m) => m.change).filter(Boolean).sort((a, b) => a.localeCompare(b, 'en'))
        if (nonNull.length === 0) addReason('all_null_change', '全空变更名组：无可用保留方（变更名为空者恒为被撞）——整组 manual')
        else keepChange = nonNull[0]
      }
    }
    const baseGroup = {
      kind: g.kind, number: g.number, version: g.version || '', crossedWithDrift: !!g.crossedWithDrift,
      refs: groupRefs, keepChange,
    }
    if (manualReasons.length > 0) {
      const entry = {
        ...baseGroup,
        manual: true,
        manualReasons, manualMessages,
        members: members.map((m) => ({
          change: m.change, head: m.head, files: m.files, localId: m.localId, origin: m.origin || null,
          refs: refsByChange.get(m.change) || [],
          role: 'manual', reason: manualReasons[0],
        })),
        suggestions: groupRefs.map((r) => ({
          file: r.file, line: r.line, text: r.text,
          owner: groupRefs.includes(r) ? (attributed.find((x) => x.file === r.file && x.line === r.line)?.owner ?? null) : null,
        })),
        ops: [],
      }
      groups.push(entry)
      manual.push(entry)
      continue
    }
    // 组级自动可行：逐被撞方生成 rehash op（manual 按 op 独立判定，不拖累其余 op）
    const gOps = []
    const gManualOps = []
    const memberRoles = []
    for (let mi = 0; mi < members.length; mi++) {
      const m = members[mi]
      if (m.change && m.change === keepChange) { memberRoles[mi] = { role: 'keep' }; continue }
      const loc = locate(m, g)
      if (!loc) {
        const mo = { kind: g.kind, number: g.number, version: g.version || '', change: m.change, head: m.head, files: m.files, fromId: null, toNumber: null, refs: groupRefs, reason: 'locate_failed', message: '无法定位库内节段——manual' }
        gManualOps.push(mo); manualOps.push(mo); memberRoles[mi] = { role: 'manual', reason: 'locate_failed' }
        continue
      }
      usedSec.add(loc.key)
      const fromId = g.kind === 'decision' ? `${g.number}@v${g.version}` : g.number
      const fromPure = g.number
      let toNumber = null
      let opReason = null
      let opMessage = null
      try {
        const hash = mint(m.change || 'unknown', g.kind, parseInt(m.localId, 10))
        if (typeof hash !== 'string' || !hash) throw new Error('mint 返回空值')
        toNumber = `${domainPrefixOf(fromPure)}-${hash}`
      } catch (e) {
        opReason = 'mint_failed'; opMessage = `发号失败（${e?.message || e}）——manual`
      }
      if (!opReason) {
        if (toNumber === fromPure) { opReason = 'hash_collision'; opMessage = `哈希碰撞：toNumber == fromId（${fromPure}）——manual（确定性发送同号，不写盘）` }
        else if (existingNumbers.has(toNumber)) { opReason = 'target_occupied'; opMessage = `目标号占用：${toNumber} 已在场——manual（不覆盖、不二次撞号）` }
        else if (batchIssued.has(toNumber)) { opReason = 'target_occupied'; opMessage = `目标号占用：同批次 toNumber 互撞（${toNumber}）——后者 manual` }
      }
      if (opReason) {
        const mo = { kind: g.kind, number: g.number, version: g.version || '', change: m.change, head: m.head, files: m.files, fromId, toNumber, refs: groupRefs, file: loc.fe.file, secIdx: loc.secIdx, reason: opReason, message: opMessage }
        gManualOps.push(mo); manualOps.push(mo)
        memberRoles[mi] = { role: 'manual', reason: opReason, message: opMessage }
        continue
      }
      batchIssued.add(toNumber)
      // op 形态严格 { file, secIdx, fromId, toNumber, refs[] }（D-011@v4 / task-07 卡）
      const op = { file: loc.fe.file, secIdx: loc.secIdx, fromId, toNumber, refs: groupRefs }
      gOps.push(op)
      if (!opsByFile.has(loc.fe.file)) opsByFile.set(loc.fe.file, [])
      opsByFile.get(loc.fe.file).push(op)
      memberRoles[mi] = { role: 'migrate', toNumber }
    }
    const entry = {
      ...baseGroup,
      manual: false,
      manualReasons: [], manualMessages: [],
      members: members.map((m, mi) => ({
        change: m.change, head: m.head, files: m.files, localId: m.localId, origin: m.origin || null,
        refs: refsByChange.get(m.change) || [],
        ...(memberRoles[mi] || { role: 'manual' }),
      })),
      ops: gOps,
      manualOps: gManualOps,
    }
    groups.push(entry)
  }
  const files = []
  for (const fe of allFiles) {
    const ops = opsByFile.get(fe.file)
    if (!ops || ops.length === 0) continue
    files.push({ file: fe.file, kind: fe.kind, domain: fe.domain, content: fe.content, ops })
  }
  const autoOps = groups.reduce((a, g) => a + g.ops.length, 0)
  const manualGroups = groups.filter((g) => g.manual).length
  const stats = { mode: 'duplicates', groups: groups.length, autoOps, manualGroups, manualOps: manualOps.length, filesToWrite: files.length }
  return { mode: 'duplicates', files, groups, manual, manualOps, stats }
}

// ─────────────────────────────────────────────────────────────────────────────
// 撞号检出（2026-12-14-sillyspec-c1-c3-knowledge task-06；D-004 / D-011@v4 / D-013@v2）
// ─────────────────────────────────────────────────────────────────────────────

/** 扫 knowledge/fr 域文件集（与 scanDomainFiles 同构；FR 用 buildFrSectionRegex 双形态节头） */
function scanFrDomainFiles(knowledgeRoot) {
  const frDir = join(knowledgeRoot, 'fr')
  const files = []
  if (!existsSync(frDir)) return files
  for (const f of readdirSync(frDir).sort()) {
    if (!f.endsWith('.md')) continue
    const content = readFileSync(join(frDir, f), 'utf8')
    const { preamble, sections } = splitKnowledgeSections(content, { sectionRegex: buildFrSectionRegex(), buildId: (n) => n })
    files.push({ file: `fr/${f}`, domain: f.replace(/\.md$/, ''), content, preamble, sections })
  }
  return files
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const CHANGE_NAME_QUALIFIER_RE = /[（(]\s*((?:\d{4}-\d{2}-\d{2}-|ql-)[A-Za-z0-9_-]+)\s*承接\s*[）)]/

/**
 * 引用扫描（D-011@v4，保留方裁决依据与人工参考共用）——只读、零写盘。
 * 引用面：knowledge/fr/*.md（承接行 / 依据决策行 / 取代链 / superseded_by / supersedes）、knowledge/decisions/*.md
 * （supersedes / impacts / 依据）、条目内「测试绑定：」块、knowledge/INDEX.md 路由行。MUST NOT 扫 changes/archive（冻结快照）。
 * 号以完整 token 匹配（前不接字母数字 / `_`，后不接字母数字——与结束边界同义；允许 `-` / `←` 紧贴前缀），`FR-backend-156` 不会命中 `FR-backend-1560`。
 * @param {{ knowledgeRoot: string, kind: 'decision'|'fr', number: string }} args
 * @returns {Array<{ file: string, line: number, text: string, changeQualified: string|null, inChange: string|null }>}
 *   changeQualified = 引用行显式变更名限定（`（<变更名> 承接）`）；inChange = 引用行所在条目的「变更：」；二者皆 null 时归属不明。
 */
export function scanGlobalIdRefs({ knowledgeRoot, kind, number }) {
  if (!knowledgeRoot || !number) return []
  const token = new RegExp(`(?<![A-Za-z0-9_])${escapeRe(number)}(?![a-z0-9])`)
  const LABEL_RE = /^\s*-?\s*(承接|依据决策|依据|取代链|superseded_by|supersedes|impacts|承接引用)\s*[：:]/
  const ROUTE_RE = /→\s*\[[^\]]*\]\([^)]+\)/
  const refs = []
  const scanFile = (rel, text) => {
    const ls = String(text).replace(/\r\n/g, '\n').split('\n')
    let inChange = null
    let inBindings = false
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i]
      if (/^## /.test(l)) { inChange = null; inBindings = false; continue } // 条目自身节头不是对自身的引用
      const cm = /^变更[：:]\s*(\S+)/.exec(l)
      if (cm) inChange = cm[1]
      if (/^测试绑定[：:]/.test(l)) inBindings = true
      else if (inBindings && /^[A-Za-z\u4e00-\u9fff_][\w\u4e00-\u9fff]*\s*[：:]/.test(l) && !/^(row|tests|status|confirmed_by|discovery|anchor|reason)\s*[：:]/.test(l)) inBindings = false // 新字段标签退出块；- row / 缩进 tests / 注释留在块内
      if (!token.test(l)) continue
      if (!(LABEL_RE.test(l) || ROUTE_RE.test(l) || inBindings)) continue // 只认引用面，正文提及不计
      const q = CHANGE_NAME_QUALIFIER_RE.exec(l)
      refs.push({ file: rel, line: i + 1, text: l.trim().slice(0, 160), changeQualified: q ? q[1] : null, inChange })
    }
  }
  // 决策号与 FR 号均须扫描 decisions / fr / INDEX 的契约引用面（第二轮复核 P0-2：FR「依据决策」引 D、
  // 决策 impacts 引 FR 均属跨 kind 引用——旧实现按 kind 只扫同类目录会漏）。
  // 读取失败 MUST NOT 当作 refs=[] 的安全依据（旧实现 catch 跳过 → 空引用被下游当「无引用可自动迁移」）：
  // 读取异常一律包装后抛出（fail-closed，由调用方中止）。
  const readOrThrow = (rel, filePath) => {
    try { return readFileSync(filePath, 'utf8') } catch (e) {
      throw new Error(`scanGlobalIdRefs: 读取 ${rel} 失败（${e?.message || e}）——拒绝以空引用继续`)
    }
  }
  for (const d of ['decisions', 'fr']) {
    const dir = join(knowledgeRoot, d)
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir).sort()) {
      if (!f.endsWith('.md')) continue
      scanFile(`${d}/${f}`, readOrThrow(`${d}/${f}`, join(dir, f)))
    }
  }
  const indexPath = join(knowledgeRoot, 'INDEX.md')
  if (existsSync(indexPath)) scanFile('INDEX.md', readOrThrow('INDEX.md', indexPath))
  return refs
}

/**
 * 撞号检出口径（D-011@v4 / D-013@v2；只报不修）——只读、零写盘。
 *  · 只认全局形态号（D-<域>-<尾> / FR-<域>-<尾>，双形态尾）；legacy 局部号跨域合法共存不入检测；
 *  · 分组键 = 全局号@版本；同变更同号多域副本（fanout，字节一致）算一段（单一身份，sections[].files 列出）；
 *  · 重复判定 = 同键 ≥2 段且变更名不同（或变更名全空且 ≥2 段）；N 方（≥2）按变更名字典序全量输出不截断；
 *  · sameChangeConflicts：同变更名同号@版本 ≥2 段内容不同（单列，不入重复组、不自动修复）；
 *  · identityDrift：同变更名同局部号（FR 经 extractFrLocalId / 决策取原编号数字）对应 ≥2 个不同全局号——
 *    现状幂等按标题判定的存量漏洞（本仓 3 组 / 平台仓 FR-backend-146·156 同锚 #FR-07），只报清单；
 *  · 重复组任一成员落在 drift 组 → 该重复组 crossedWithDrift: true（供 renumber 整组 manual）。
 * 字段名契约：内部与 --json 一律 camelCase（crossedWithDrift / sameChangeConflicts / identityDrift）；
 * `crossed_with_drift` 仅作人类可读原因码文案。生产者（本函数）与消费者（planRenumber / doctor）MUST 读写同一键。
 * @returns {{ duplicates: Array<{kind:string, number:string, version:string, sections:Array<{files:string[], change:string|null, head:string, origin:string|null, localId:string|null}>, crossedWithDrift:boolean, refs:Array}>,
 *   sameChangeConflicts: Array<{kind:string, number:string, version:string, change:string, files:string[]}>,
 *   identityDrift: Array<{kind:string, change:string, localId:string, numbers:string[]}> }}
 */
export function findDuplicateGlobalIds({ knowledgeRoot }) {
  if (!knowledgeRoot) return { duplicates: [], sameChangeConflicts: [], identityDrift: [] }
  const decisions = scanDomainFiles(knowledgeRoot)
  const frs = scanFrDomainFiles(knowledgeRoot)
  const groups = new Map()     // `${kind} ${number}@v${version}` → entries[]
  const driftSeeds = new Map() // `${kind} ${change} ${localId}` → { kind, change, localId, numbers:Set }
  const absorb = (kind, fe, s, isGlobal, localIdOf) => {
    if (!isGlobal(s.number)) return
    const key = `${kind} ${s.number}@v${Number.isFinite(s.version) ? s.version : ''}` // FR 无 @v → 空版本，不拼 NaN（Wave 3 复核 ①-4）
    if (!groups.has(key)) groups.set(key, [])
    const arr = groups.get(key)
    const bytes = s.lines.join('\n')
    const localId = localIdOf(s)
    // fanout 折叠：同 change 且字节一致 → 同一身份（files 追加）
    const same = arr.find((x) => (x.change || '') === (s.change || '') && x._bytes.has(bytes))
    if (same) { same.files.push(fe.file) } else {
      arr.push({ kind, number: s.number, version: Number.isFinite(s.version) ? String(s.version) : '', files: [fe.file], change: s.change || null, head: (s.title || '').slice(0, 80), origin: s.origin || null, localId, _bytes: new Set([bytes]) })
    }
    if (s.change && localId) {
      const dk = `${kind} ${s.change} ${localId}`
      if (!driftSeeds.has(dk)) driftSeeds.set(dk, { kind, change: s.change, localId, numbers: new Set() })
      driftSeeds.get(dk).numbers.add(s.number)
    }
  }
  for (const fe of decisions) for (const s of fe.sections) absorb('decision', fe, s, isGlobalDecisionId, (x) => {
    const m = /^(?:D-)?(\d+)/.exec(String(x.originNumber || x.origin || '').trim())
    return m ? String(parseInt(m[1], 10)) : null
  })
  for (const fe of frs) for (const s of fe.sections) absorb('fr', fe, s, isGlobalFrId, (x) => extractFrLocalId(x))
  const identityDrift = [...driftSeeds.values()].filter((d) => d.numbers.size >= 2)
    .sort((a, b) => `${a.kind} ${a.change} ${a.localId}`.localeCompare(`${b.kind} ${b.change} ${b.localId}`, 'en'))
    .map((d) => ({ kind: d.kind, change: d.change, localId: d.localId, numbers: [...d.numbers].sort() }))
  const driftSet = new Set(identityDrift.map((d) => `${d.kind} ${d.change} ${d.localId}`))
  const duplicates = []
  const sameChangeConflicts = []
  for (const [key, arr] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    const [kind, numVer] = key.split(' ')
    const at = numVer.lastIndexOf('@v')
    const number = at >= 0 ? numVer.slice(0, at) : numVer
    const version = at >= 0 ? numVer.slice(at + 2) : ''
    const distinctChanges = new Set(arr.map((x) => x.change || ''))
    const dup = arr.length >= 2 && (distinctChanges.size >= 2 || arr.every((x) => x.change === null))
    if (dup) {
      // N 方：按变更名字典序全量输出（变更名为空者垫底），不截断
      const sections = [...arr].sort((a, b) => (a.change || '￿').localeCompare(b.change || '￿', 'en') || a.files[0].localeCompare(b.files[0], 'en'))
        .map(({ _bytes, ...x }) => ({ ...x, files: [...x.files].sort() }))
      const refs = scanGlobalIdRefs({ knowledgeRoot, kind, number })
      const crossedWithDrift = sections.some((x) => x.change && x.localId && driftSet.has(`${kind} ${x.change} ${x.localId}`))
      duplicates.push({ kind, number, version, sections, crossedWithDrift, refs })
    } else if (arr.length >= 2 && distinctChanges.size === 1 && arr[0].change !== null) {
      // 同变更同号@版本 ≥2 段且内容不同（fanout 副本字节不一致 / 同变更自相矛盾）
      const byteSets = new Set(arr.flatMap((x) => [...x._bytes]))
      if (byteSets.size > 1) sameChangeConflicts.push({ kind, number, version, change: arr[0].change, files: [...new Set(arr.flatMap((x) => x.files))].sort() })
    }
  }
  return { duplicates, sameChangeConflicts, identityDrift }
}

export default { planRenumber, applyRenumberPlan, scanGlobalIdRefs, findDuplicateGlobalIds }
