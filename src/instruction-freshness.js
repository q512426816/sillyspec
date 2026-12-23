/**
 * instruction-freshness.js — Agent 指引（AGENTS.md / CLAUDE.md）版本新鲜度与节级合并
 * （2026-12-24-agent-instructions-refresh）。
 *
 * 背景：指引只在 `sillyspec init` 时写入；npm 升级后既无发现点（无 update 命令、doctor 不查版本落后、
 * 日常命令不比对），init 对完整态异版本又只提示「删文件重跑」（会丢仓特定节）——消费仓 AGENTS.md 停在
 * 旧版，用户原话「走极简变更」时 Agent 看不到 micro 选道行。
 *
 * 本模块是 Layer 0 叶模块（仅 fs/path + version.js）：
 *   - parseInstructionState：头注释三态（managed 追加态 / full 完整态 / unmarked 无标记）+ @AGENTS.md 指针识别
 *   - checkInstructionFreshness：逐文件 state ∈ missing | current | outdated | unmarked | legacy-full
 *   - splitInstructionSections：按行首 `## ` 切节，``` / ~~~ 围栏内不切
 *   - mergeInstructionSections：节级合并——与新模板同名的节取新模板，标题不在新模板的节（仓特定节）
 *     与去头/去同名一级标题后的散文 preamble 原样保留、追加在新模板之后
 *   - instructionFreshnessHint：AGENTS.md 版本落后时的一行提示文案（flow start 入口），否则 null
 * 写盘 / 备份 / 版本升级由 init.js 负责（本模块纯读纯算）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getVersion } from './version.js'

const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md']

const REFRESH_CMD = 'sillyspec init --refresh-instructions'

/** 头注释版本与形态：`<!-- SillySpec v<X>`；带 `START` 为追加态受管段；`@AGENTS.md` 为 CLAUDE.md 指针。 */
export function parseInstructionState(text) {
  const t = String(text || '')
  const m = /<!-- SillySpec v(\S+)/.exec(t)
  const claudePointer = /@AGENTS\.md/.test(t)
  if (!m) return { present: true, version: null, mode: 'unmarked', claudePointer }
  const managed = /<!-- SillySpec v\S+\s+START/.test(t)
  return { present: true, version: m[1], mode: managed ? 'managed' : 'full', claudePointer }
}

/**
 * 指引新鲜度（只读）：AGENTS.md / CLAUDE.md 逐文件判定。
 * legacy-full = CLAUDE.md 完整态且无 `@AGENTS.md` 导入（Claude Code 读不到 AGENTS.md；init 不自动迁移）。
 * @param {{ projectDir: string, currentVersion: string, files?: string[] }} opts
 * @returns {{ entries: Array<{ file: string, exists: boolean, state: string, mode?: string, existingVersion: string|null, currentVersion: string }>, outdated: boolean }}
 */
export function checkInstructionFreshness({ projectDir, currentVersion, files = INSTRUCTION_FILES } = {}) {
  const entries = []
  for (const f of files || []) {
    const abs = join(projectDir, f)
    if (!existsSync(abs)) { entries.push({ file: f, exists: false, state: 'missing', existingVersion: null, currentVersion }); continue }
    let text
    try { text = readFileSync(abs, 'utf8') } catch { entries.push({ file: f, exists: true, state: 'unreadable', existingVersion: null, currentVersion }); continue }
    const st = parseInstructionState(text)
    let state
    if (st.version === null) state = 'unmarked'
    else if (st.version === currentVersion) state = 'current'
    else if (f === 'CLAUDE.md' && !st.claudePointer) state = 'legacy-full'
    else state = 'outdated'
    entries.push({ file: f, exists: true, state, mode: st.mode, existingVersion: st.version, currentVersion })
  }
  return { entries, outdated: entries.some((e) => e.state === 'outdated' || e.state === 'legacy-full') }
}

/**
 * 按行首 `## ` 切节（CRLF 归一 LF；``` / ~~~ 围栏内的行不参与切分——仓特定节内代码块里的 `## ` 不是节）。
 * 一级标题 `# ` 与头部注释归 preamble。
 * @returns {{ preamble: string[], sections: Array<{ heading: string, body: string[] }> }}
 */
export function splitInstructionSections(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const preamble = []
  const sections = []
  let cur = null
  let fence = null
  const sink = () => (cur ? cur.body : preamble)
  for (const line of lines) {
    const fm = /^\s*(`{3,}|~{3,})/.exec(line)
    if (fence) {
      sink().push(line)
      if (fm && fm[1][0] === fence[0] && fm[1].length >= fence.length) fence = null
      continue
    }
    if (fm) { fence = fm[1]; sink().push(line); continue }
    const hm = /^## (.+?)\s*$/.exec(line)
    if (hm) { cur = { heading: hm[1], body: [] }; sections.push(cur); continue }
    sink().push(line)
  }
  return { preamble, sections }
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

/**
 * flow start 入口提示（只读、fail-safe 由调用方兜底）：AGENTS.md 版本落后于 CLI → 恰一行文案；其余 → null。
 * 只看 AGENTS.md（跨工具通用指引源）；CLAUDE.md 口径归 doctor 维度。
 * @param {string} projectDir
 * @param {{ currentVersion?: string }} [opts] 缺省取当前包版本
 * @returns {string|null}
 */
export function instructionFreshnessHint(projectDir, { currentVersion = null } = {}) {
  try {
    const version = currentVersion || getVersion()
    const r = checkInstructionFreshness({ projectDir, currentVersion: version, files: ['AGENTS.md'] })
    const e = r.entries[0]
    if (!e || e.state !== 'outdated') return null
    return `⚠️ [sillyspec] 本仓 AGENTS.md 指引头版本 v${e.existingVersion}（当前 CLI v${version}）：可能缺少新版指引能力（如 micro 极简变更选道）——运行 ${REFRESH_CMD} 刷新（自动备份；模板同名节以新版为准，仓特定节保留）`
  } catch {
    return null
  }
}

export default { parseInstructionState, checkInstructionFreshness, splitInstructionSections, mergeInstructionSections, instructionFreshnessHint }
