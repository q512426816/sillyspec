/**
 * instruction-freshness.js — Agent 指引新鲜度（只读）与节级合并（2026-12-24-agent-instructions-refresh；
 * 2026-12-24-instruction-capability-sync 扩展为按清单逐入口）。
 *
 * 背景：指引只在 `sillyspec init` 时写入；npm 升级后既无发现点（无 update 命令、doctor 不查版本落后、
 * 日常命令不比对），init 对完整态异版本又只提示「删文件重跑」（会丢仓特定节）——消费仓 AGENTS.md 停在
 * 旧版，用户原话「走极简变更」时 Agent 看不到 micro 选道行。
 *
 * 本模块是 Layer 0 叶模块（fs/path + instruction-assets.js 常量；写盘归 init.js / instruction-assets.js writer）：
 *   - parseInstructionState：头注释三态（managed 追加态 / full 完整态 / unmarked 无标记）+ @AGENTS.md 指针识别
 *   - checkInstructionFreshness({ deep })：按清单逐入口判定——AGENTS.md 版本头 / CLAUDE.md 指针态（独占行判定，先判
 *     指针态再判版本，D-003@v2）/ 各在场落点 skills 的 SKILL.md 锚（无锚 unanchored / 版本≠当前 outdated /
 *     深档 sha≠锚 modified）/ 带锚卡版本。浅档只比锚版本（全局钩子用）；深档同 writer 一样 sha 先行
 *     （手改优先于 outdated，D-012@v1）。outdated 谓词 = outdated ∪ unanchored ∪ legacy-full；modified 归 doctor。
 *   - mergeInstructionSections：节级合并（与新模板同名的节取新模板，仓特定节与散文原样保留追加）——零变化
 *   - instructionFreshnessHint：全局命令入口提示（2026-12-24-instruction-capability-sync 起：多入口摘要，stderr 一行）
 *   - microAuthorizationHint：flow start 防呆——用户原话含 micro 授权信号但未带 --micro 时提示（不自动启用）
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { getVersion } from './version.js'
import { INSTRUCTION_TARGETS, BAK_EXCLUDE_RE, SKILL_PREFIX, SKILL_ANCHOR_RE, CARD_ANCHOR_RE, POINTER_LINE_RE, skillTreeSha, splitInstructionSections, listInstructionAssets } from './instruction-assets.js'

export { splitInstructionSections } from './instruction-assets.js'

const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md']
const REFRESH_CMD = 'sillyspec init --refresh-instructions'
const MICRO_SIGNAL_RE = /极简变更|走\s*micro|不用写三件文档/

/** 文本是否含 micro 授权信号（极简变更 / 走 micro / 不用写三件文档）——flow start 守卫与防呆共用。 */
export function hasMicroSignal(text) {
  return MICRO_SIGNAL_RE.test(String(text || ''))
}

/** 头注释版本与形态：`<!-- SillySpec v<X>`；带 `START` 为追加态受管段；`@AGENTS.md` 为 CLAUDE.md 指针（独占行）。 */
export function parseInstructionState(text) {
  const t = String(text || '')
  const m = /<!-- SillySpec v(\S+)/.exec(t)
  const claudePointer = POINTER_LINE_RE.test(t)
  if (!m) return { present: true, version: null, mode: 'unmarked', claudePointer }
  const managed = /<!-- SillySpec v\S+\s+START/.test(t)
  return { present: true, version: m[1], mode: managed ? 'managed' : 'full', claudePointer }
}

const canonicalCard = (raw) => raw.replace(/\r\n/g, '\n').replace(/\s+$/, '') + '\n'

/**
 * 指引新鲜度（只读）：按清单逐入口判定（AGENTS.md / CLAUDE.md / 各在场落点 skills / 带锚卡）。
 * legacy-full = CLAUDE.md 有版本标记但无独占行 `@AGENTS.md`（不论版本是否等于当前）。
 * @param {{ projectDir: string, currentVersion: string, files?: string[], deep?: boolean }} opts
 * @returns {{ entries: Array<{ file: string, kind: string, tool?: string, exists: boolean, state: string, mode?: string, existingVersion: string|null, currentVersion: string }>, outdated: boolean, summary: string }}
 */
export function checkInstructionFreshness({ projectDir, currentVersion, files = INSTRUCTION_FILES, deep = false } = {}) {
  const entries = []
  for (const f of files || []) {
    const abs = join(projectDir, f)
    const kind = f === 'AGENTS.md' ? 'instruction' : 'pointer'
    if (!existsSync(abs)) { entries.push({ file: f, kind, exists: false, state: 'missing', existingVersion: null, currentVersion }); continue }
    let text
    try { text = readFileSync(abs, 'utf8') } catch { entries.push({ file: f, kind, exists: true, state: 'unreadable', existingVersion: null, currentVersion }); continue }
    const st = parseInstructionState(text)
    let state
    if (st.version === null) state = 'unmarked'
    else if (f === 'CLAUDE.md' && !st.claudePointer) state = 'legacy-full'
    else state = st.version === currentVersion ? 'current' : 'outdated'
    entries.push({ file: f, kind, exists: true, state, mode: st.mode, existingVersion: st.version, currentVersion })
  }
  // skills：各在场落点目录下的 sillyspec-*（跳过 .bak-v；只判包内清单内的受管名——退役件归退役检测报告，
  // 不算过期，否则刷新到当前版本后退役件仍触发催促提示永不消音）
  let managedSkillNames = null
  let managedCardNames = null
  try {
    const assets = listInstructionAssets()
    managedSkillNames = new Set(assets.filter((a) => a.kind === 'skill').map((a) => a.name))
    managedCardNames = new Set(assets.filter((a) => a.kind === 'card').map((a) => a.name))
  } catch { /* 清单不可读 → 不按名过滤（保守全判） */ }
  for (const [tool, relDir] of Object.entries(INSTRUCTION_TARGETS.skill)) {
    const dir = join(projectDir, relDir)
    if (!existsSync(dir)) continue
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory() || !d.name.startsWith(SKILL_PREFIX) || BAK_EXCLUDE_RE.test(d.name)) continue
      if (managedSkillNames && !managedSkillNames.has(d.name)) continue
      const rel = `${relDir}/${d.name}/SKILL.md`
      const skillDir = join(dir, d.name)
      const skillMd = join(skillDir, 'SKILL.md')
      if (!existsSync(skillMd)) { entries.push({ file: rel, kind: 'skill', tool, exists: false, state: 'missing', existingVersion: null, currentVersion }); continue }
      const m = SKILL_ANCHOR_RE.exec(readFileSync(skillMd, 'utf8').replace(/\r\n/g, '\n'))
      let state
      if (!m) state = 'unanchored'
      else if (deep) state = skillTreeSha(skillDir).sha !== m[2] ? 'modified' : (m[1] === currentVersion ? 'current' : 'outdated')
      else state = m[1] === currentVersion ? 'current' : 'outdated'
      entries.push({ file: rel, kind: 'skill', tool, exists: true, state, existingVersion: m ? m[1] : null, currentVersion })
    }
  }
  // cards：各在场落点目录下带锚卡（无锚外来卡不受管，不判）
  for (const [tool, relDir] of Object.entries(INSTRUCTION_TARGETS.card)) {
    const dir = join(projectDir, relDir)
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.md') || BAK_EXCLUDE_RE.test(f)) continue
      if (managedCardNames && !managedCardNames.has(f.replace(/\.md$/, ''))) continue
      let text
      try { text = readFileSync(join(dir, f), 'utf8') } catch { continue }
      const m = CARD_ANCHOR_RE.exec(text)
      if (!m) continue
      let state = m[1] === currentVersion ? 'current' : 'outdated'
      if (deep && state === 'current' && createHash('sha256').update(canonicalCard(text.slice(0, m.index)), 'utf8').digest('hex') !== m[2]) state = 'modified'
      entries.push({ file: `${relDir}/${f}`, kind: 'card', tool, exists: true, state, existingVersion: m[1], currentVersion })
    }
  }
  const outdated = entries.some((e) => e.state === 'outdated' || e.state === 'unanchored' || e.state === 'legacy-full')
  return { entries, outdated, summary: summarizeFreshness(entries, currentVersion) }
}

function summarizeFreshness(entries, currentVersion) {
  const pick = (k) => entries.filter((e) => e.kind === k)
  const instr = pick('instruction').find((e) => e.exists)
  const parts = []
  if (instr && instr.state === 'outdated') parts.push(`AGENTS.md v${instr.existingVersion}`)
  if (instr && instr.state === 'unmarked') parts.push('AGENTS.md 无版本标记')
  const legacy = pick('pointer').find((e) => e.state === 'legacy-full')
  if (legacy) parts.push(`CLAUDE.md 旧完整态 v${legacy.existingVersion}`)
  const skills = pick('skill')
  const unanchored = skills.filter((e) => e.state === 'unanchored').length
  const sOutdated = skills.filter((e) => e.state === 'outdated').length
  if (unanchored) parts.push(`skills ${unanchored} 个无版本锚`)
  if (sOutdated) parts.push(`skills ${sOutdated} 个旧版`)
  const cOutdated = pick('card').filter((e) => e.state === 'outdated').length
  if (cOutdated) parts.push(`命令卡 ${cOutdated} 个旧版`)
  return parts.length ? `（当前 CLI v${currentVersion}）：${parts.join('、')}` : ''
}

/**
 * 全局命令入口提示（只读、fail-safe 由调用方兜底）：任一入口 outdated ∪ unanchored ∪ legacy-full → 恰一行文案；
 * 否则 null。浅档只比锚版本（每 skill 读 1 个 SKILL.md）。
 * @param {string} projectDir
 * @param {{ currentVersion?: string }} [opts] 缺省取当前包版本
 * @returns {string|null}
 */
export function instructionFreshnessHint(projectDir, { currentVersion = null } = {}) {
  try {
    const version = currentVersion || getVersion()
    const r = checkInstructionFreshness({ projectDir, currentVersion: version, deep: false })
    if (!r.outdated) return null
    return `⚠️ [sillyspec] 本仓指引落后于 CLI v${version}${r.summary}——可能缺少新版指引能力（如 micro 极简变更选道）；运行 ${REFRESH_CMD} 刷新（全入口：AGENTS.md / CLAUDE.md / skills / 命令卡；自动备份，仓特定节与手改保留）`
  } catch {
    return null
  }
}

/**
 * flow start 防呆（D-004@v1）：用户原话含 micro 授权信号但未带 --micro → 一行提示；仅提示、不自动启用、不阻断。
 * @param {string} input
 * @param {{ micro?: boolean }} [opts]
 * @returns {string|null}
 */
export function microAuthorizationHint(input, { micro = false } = {}) {
  if (micro || !input || !hasMicroSignal(input)) return null
  return '⚠️ [sillyspec] --input 含 micro 授权信号（「极简变更 / 走 micro / 不用写三件文档」）但未带 --micro：若用户已显式授权极简变更，可改用 flow start --micro 重跑（带 --authorized "<原话摘要>" 留痕；智能选道自动选 micro 时带 --route-basis "<判定依据>"）。'
}

// 用户显式指定非 micro 流程的窄信号（D-025@v1 归因 fail-closed；指令形态才命中，普通描述性提及不拦）
const EXPLICIT_THIN_RE = /按标准轻量变更流程|标准轻量变更流程|不要用\s*micro|别用\s*micro|不要走\s*micro|不用极简变更|不要极简变更/
const EXPLICIT_FULL_RE = /走完整流程|完整流程四阶段|完整流程\s*（?brainstorm/
const EXPLICIT_MASTER_RE = /用\s*MASTER|MASTER 编排|MASTER 拆分/

/**
 * D-025@v2 契约维度自判（task-34）：auto 选 micro 的 --route-basis 必须显式作答契约维度——
 * 「需求明确」与「变更风险低」是两个独立维度：数值/参数明确只说明无需讨论数值，不排除
 * 外部可观察行为变化（cov9 实证：分页默认值/上限/超限响应变化被判 micro）。形态校验
 * （无法验真伪，真伪由收口 risk-recheck 兜底）：basis 须含契约评估段；自认有契约变化
 * 还选 micro 属自相矛盾 → 建议改走 thin。
 * @returns {{ ok: boolean, missing: 'basis_absent'|'no_contract_answer'|'declares_contract_change' }}
 */
export function contractBasisCheck(basis) {
  const t = String(basis ?? '').trim()
  if (!t) return { ok: false, missing: 'basis_absent' }
  const hasContractWord = /契约|接口|API|行为变化|外部可观察/.test(t)
  const negates = /无契约|不涉及契约|契约不变|不改.{0,6}(契约|接口|行为)|不改变.{0,6}(契约|接口|行为)|无接口变化|无.{0,4}API.{0,4}变化|无行为变化|不涉及.{0,6}(接口|API|行为)/.test(t)
  const declares = /有契约变化|契约变化|改变.{0,4}(契约|接口|行为)|重要契约|接口.{0,4}(变化|变更)/.test(t)
  if (declares && !negates) return { ok: false, missing: 'declares_contract_change' }
  if (!hasContractWord || (!negates && !/契约评估|契约.{0,6}(维度|项|答)/.test(t))) return { ok: false, missing: 'no_contract_answer' }
  return { ok: true, missing: null }
}

/** 文本命中的显式流程指定信号（thin/full/master；无命中 null）。 */
export function explicitFlowSignal(text) {
  const t = String(text || '')
  if (EXPLICIT_THIN_RE.test(t)) return 'thin'
  if (EXPLICIT_FULL_RE.test(t)) return 'full'
  if (EXPLICIT_MASTER_RE.test(t)) return 'master'
  return null
}

/**
 * 显式流程指定缺归因通道的提示文本（D-025@v1）：flow start 在 routing 落盘前判定——
 * 用户原话显式指定了流程但 agent 未走结构化归因通道（--route-by user / --authorized）时，
 * 首写者胜会把用户指定记录成 auto-default（归因造假）。返回 null = 不拦。
 */
export function flowDeclarationHint(input, { routeBy = null, micro = false, authorized = null, thick = false } = {}) {
  if (micro || thick || routeBy === 'user' || authorized) return null
  const signal = explicitFlowSignal(input)
  if (!signal) return null
  return `❌ [sillyspec] --input 含用户显式流程指定信号（${signal === 'thin' ? '标准轻量变更' : signal === 'full' ? '完整流程' : 'MASTER'}）但未走结构化归因通道——直接立项会把用户指定记录成 auto-default（归因失真，首写者胜不可补写）。请重跑：thin → flow start --route-by user --route-basis "<用户原话摘要>"；full/master → 完整流程不经 flow start（run brainstorm，frontmatter authorization: user-instruction）。`
}

/**
 * 节级合并（纯函数）：新文件 = header + 新模板全文 + 旧文件中标题不在新模板的 `## ` 节（按原顺序，节内行逐字）
 * + 旧 preamble 中去掉旧头注释与「与新模板同名的一级标题」后剩余的散文（仓特定说明不丢）。
 * 旧文件以 CRLF 为主时产出 CRLF（换行风格保持，避免整文件 diff）；否则 LF。
 * 与新模板同名的节一律取新模板（用户在模板节内的手改被替换——init.js 负责备份与替换清单输出）。
 * @param {{ currentText: string, templateText: string, header: string }} opts
 * @returns {{ text: string, keptSections: string[], replacedSections: string[] }}
 */
export function mergeInstructionSections({ currentText, templateText, header } = {}) {
  const cur = splitInstructionSections(currentText)
  const tpl = splitInstructionSections(templateText)
  const tplHeadings = new Set(tpl.sections.map((s) => s.heading))
  const tplH1 = new Set(tpl.preamble.filter((l) => /^#\s/.test(l)).map((l) => l.trim()))
  const kept = cur.sections.filter((s) => !tplHeadings.has(s.heading))
  const replaced = cur.sections.filter((s) => tplHeadings.has(s.heading))
  const extraProse = cur.preamble
    .filter((l) => !/^<!--\s*SillySpec v/.test(l.trim()))
    .filter((l) => !tplH1.has(l.trim()))
    .join('\n')
    .trim()
  const parts = [String(header || '').trimEnd(), String(templateText || '').replace(/\r\n/g, '\n').trimEnd()]
  if (extraProse) parts.push(extraProse)
  for (const s of kept) parts.push([`## ${s.heading}`, ...s.body].join('\n').trimEnd())
  let text = parts.join('\n\n') + '\n'
  // 换行风格保持（2026-12-24 消费仓副本 dry-run 实证：CRLF 指引刷新后整文件变 LF，git diff 每行都变）——
  // 旧文件以 CRLF 为主时产出同样 CRLF（仓特定节"原样保留"含换行风格；模板节随文件风格）
  const src = String(currentText || '')
  const crlfCount = (src.match(/\r\n/g) || []).length
  const lfOnlyCount = (src.replace(/\r\n/g, '').match(/\n/g) || []).length
  if (crlfCount > lfOnlyCount) text = text.replace(/\n/g, '\r\n')
  return { text, keptSections: kept.map((s) => s.heading), replacedSections: replaced.map((s) => s.heading) }
}

export default { parseInstructionState, checkInstructionFreshness, instructionFreshnessHint, microAuthorizationHint, flowDeclarationHint, explicitFlowSignal, mergeInstructionSections }
