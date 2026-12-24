/**
 * instruction-assets.js — 受管指引入口清单 + 刷新引擎（2026-12-24-instruction-capability-sync）。
 *
 * 背景：指引只在 `sillyspec init` 时写入；npm 升级后 AGENTS.md / CLAUDE.md / skills / 命令卡四类消费入口
 * 各自为政——skills 无版本标记无法判新旧、CLAUDE.md 旧完整态无迁移路径、退役产物无人收、发现点只在
 * flow start。本模块是全部受管入口的**唯一数据源**（D-008@v1）：init 复制 / `--refresh-instructions` /
 * freshness / doctor 四处同源消费。
 *
 * Layer 0 叶模块（仅 node:fs / node:path / node:crypto + fs-atomic.js；splitInstructionSections 已搬入本模块，
 * instruction-freshness.js 反向 import 并 re-export——单向依赖零循环）：
 *   - INSTRUCTION_TARGETS：工具 → 落点目录映射单源（吸收 init.js skillToolDirs 与 command-cards.js COMMAND_CARD_TARGETS）
 *   - listInstructionAssets：readdirSync 动态枚举包内四类资产（instruction / pointer / skill / card），
 *     跳过 .bak-v 备份条目（D-011@v1）；不硬编码任何项目名 / 语言 / 框架
 *   - skillTreeSha：skill 目录聚合 sha——剥 SKILL.md 尾锚后对目录内全部 .md（相对路径排序、CRLF 归一）计算，
 *     只改 references/ 的版本也能传播（D-001@v2）
 *   - SKILL_ANCHOR_RE / formatSkillAnchor / stripSkillAnchor：尾锚 `<!-- sillyspec-skill: v<ver> sha256=<64hex> files=<n> -->`
 *   - 四 writer（syncInstruction / syncPointer / syncSkill）+ 退役检测（detectRetired）+ 刷新引擎
 *     （refreshInstructionAssets）：三态幂等、同路径守卫、手改保护、退役默认只报告（D-001@v2 / D-002@v1 /
 *     D-003@v2 / D-006@v1 / D-011@v1）
 * 写盘统一 writeAtomicSync（no-op 路径不调它，mtime 不动）；目录复制与 AGENTS.md 注入、命令卡注入均经参数
 * 注入（init.js / command-cards.js import 本模块，反向不 import——零循环）。
 */
import { existsSync, readdirSync, readFileSync, copyFileSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { writeAtomicSync, renameSyncRetry } from './fs-atomic.js'

/**
 * 按行首 `## ` 切节（CRLF 归一 LF；``` / ~~~ 围栏内的行不参与切分——仓特定节内代码块里的 `## ` 不是节）。
 * 一级标题 `# ` 与头部注释归 preamble。原在 instruction-freshness.js（2026-12-24-agent-instructions-refresh），
 * 搬到本叶模块供 pointer writer 复用并消除循环 import；instruction-freshness.js re-export 保持既有导入方不变。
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

export const SKILL_PREFIX = 'sillyspec-'
/** 备份产物统一排除：清单枚举 / 目标三态扫描 / 退役检测三处共用（D-011@v1）。 */
export const BAK_EXCLUDE_RE = /\.bak-v/
/** skill 尾锚（files 段可选，向后兼容无 files 的首版锚）。 */
export const SKILL_ANCHOR_RE = /<!-- sillyspec-skill: v(\S+) sha256=([0-9a-f]{64})(?: files=(\d+))? -->\s*$/
/** 命令卡尾锚（与 command-cards.js 同款；退役检测只认带锚的卡）。 */
export const CARD_ANCHOR_RE = /\n?<!-- sillyspec-card: v(\S+) sha256=([0-9a-f]{64}) -->\s*$/
/** CLAUDE.md 指针态判据：独占行 `@AGENTS.md`（D-003@v2——散文提及不算）。 */
export const POINTER_LINE_RE = /^\s*@AGENTS\.md\s*$/m
export const REFRESH_CMD = 'sillyspec init --refresh-instructions'
/** 工具 → 落点目录映射单源（skill 与 card 两张表）。 */
export const INSTRUCTION_TARGETS = Object.freeze({
  skill: Object.freeze({ claude: '.claude/skills', codex: '.codex/skills', openclaw: '.openclaw/skills', opencode: '.opencode/skills', zcode: '.zcode/skills' }),
  card: Object.freeze({ zcode: '.zcode/commands/sillyspec', claude: '.claude/commands/sillyspec' }),
})

const canonical = (t) => String(t || '').replace(/\r\n/g, '\n').trimEnd()
const pkgRoot = () => resolve(fileURLToPath(new URL('..', import.meta.url)))

// ───────────── 锚与聚合 sha ─────────────

export function formatSkillAnchor(version, sha, files = null) {
  return `<!-- sillyspec-skill: v${version} sha256=${sha}${files == null ? '' : ` files=${files}`} -->`
}

/** 剥离 SKILL.md 尾锚（CRLF 归一 LF）；无锚原样。 */
export function stripSkillAnchor(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(SKILL_ANCHOR_RE, '')
}

/** 枚举目录内全部受管 .md（递归；跳过 node_modules / .git / .bak-v），返回按相对路径排序的 [rel, abs] 列表。 */
function listManagedMd(dir) {
  const out = []
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git' || BAK_EXCLUDE_RE.test(e.name)) continue
      const abs = join(d, e.name)
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(abs, r)
      else if (e.name.endsWith('.md')) out.push([r, abs])
    }
  }
  if (existsSync(dir)) walk(dir, '')
  out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return out
}

/**
 * skill 目录聚合 sha：剥 SKILL.md 尾锚 → 对目录内全部 .md（相对路径排序、CRLF 归一）逐文件喂 sha256。
 * @param {string} dir
 * @returns {{ sha: string, files: number }}
 */
export function skillTreeSha(dir) {
  const files = listManagedMd(dir)
  const h = createHash('sha256')
  for (const [rel, abs] of files) {
    let text
    try { text = readFileSync(abs, 'utf8') } catch { continue }
    if (rel === 'SKILL.md') text = stripSkillAnchor(text)
    h.update(rel); h.update('\0'); h.update(canonical(text)); h.update('\0')
  }
  return { sha: h.digest('hex'), files: files.length }
}

// ───────────── 清单枚举 ─────────────

/**
 * 受管资产清单（唯一数据源）：instruction（templates/agents-instruction.md → AGENTS.md）、pointer（CLAUDE.md 指针，
 * 代码生成）、skill（.claude/skills/sillyspec-*）、card（assets/command-cards/*.md）。跳过 .bak-v。
 * @param {{ packageRoot?: string }} [opts]
 * @returns {Array<{ kind: string, name: string, sourcePath: string|null, toolTargets: Array<{ tool: string, relDir: string }> }>}
 */
export function listInstructionAssets({ packageRoot = pkgRoot() } = {}) {
  const root = resolve(packageRoot)
  const assets = []
  const tpl = join(root, 'templates', 'agents-instruction.md')
  if (existsSync(tpl)) assets.push({ kind: 'instruction', name: 'agents-instruction', sourcePath: tpl, toolTargets: [{ tool: '*', relDir: '.' }] })
  assets.push({ kind: 'pointer', name: 'claude-pointer', sourcePath: null, toolTargets: [{ tool: 'claude', relDir: '.' }] })
  const skillsDir = join(root, '.claude', 'skills')
  if (existsSync(skillsDir)) {
    for (const d of readdirSync(skillsDir, { withFileTypes: true })) {
      if (!d.isDirectory() || !d.name.startsWith(SKILL_PREFIX) || BAK_EXCLUDE_RE.test(d.name)) continue
      assets.push({ kind: 'skill', name: d.name, sourcePath: join(skillsDir, d.name), toolTargets: Object.entries(INSTRUCTION_TARGETS.skill).map(([tool, relDir]) => ({ tool, relDir })) })
    }
  }
  const cardsDir = join(root, 'assets', 'command-cards')
  if (existsSync(cardsDir)) {
    for (const f of readdirSync(cardsDir)) {
      if (!f.endsWith('.md') || BAK_EXCLUDE_RE.test(f)) continue
      assets.push({ kind: 'card', name: f.replace(/\.md$/, ''), sourcePath: join(cardsDir, f), toolTargets: Object.entries(INSTRUCTION_TARGETS.card).map(([tool, relDir]) => ({ tool, relDir })) })
    }
  }
  return assets
}

// ───────────── 备份与写辅助 ─────────────

/** 备份命名：`<path>.bak-v<旧版本|unknown>-<yyyyMMdd-HHmmss>-<pid>`（与 init.js 既有格式一致）。 */
export function backupPath(path, oldVersion = 'unknown', now = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`
  return `${path}.bak-v${oldVersion || 'unknown'}-${stamp}-${process.pid}`
}

/** 旧文件以 CRLF 为主时产出 CRLF（换行风格保持，避免整文件 diff）。 */
function keepEol(text, src) {
  const crlf = (String(src).match(/\r\n/g) || []).length
  const lf = (String(src).replace(/\r\n/g, '').match(/\n/g) || []).length
  return crlf > lf ? text.replace(/\n/g, '\r\n') : text
}

const pointerText = (version) => `<!-- SillySpec v${version} — CLAUDE.md 指针：内容统一维护在 AGENTS.md（@ 导入），可自由编辑 -->\n\n@AGENTS.md\n`
const pointerAppendBlock = (version) => `<!-- SillySpec v${version} START — 由 sillyspec init 注入，勿手动编辑此段 -->\n@AGENTS.md\n<!-- SillySpec END -->`

/** 把带锚 SKILL.md 写成「剥锚正文 + 新锚」——sha 与 files 均取目标目录实算（锚永远记录目标实际状态，自洽）。 */
function writeAnchoredSkill(targetDir, version) {
  const skillMd = join(targetDir, 'SKILL.md')
  const body = stripSkillAnchor(readFileSync(skillMd, 'utf8')).trimEnd()
  const t = skillTreeSha(targetDir)
  writeAtomicSync(skillMd, `${body}\n${formatSkillAnchor(version, t.sha, t.files)}\n`)
}

/**
 * 清理目标目录中不在源目录的受管 .md（QA 边界修正，D-015@v1）：copyDir 覆盖不清空目标——包新版本删除 / 重命名
 * 某个 references 文件时目标残留该文件，下一轮聚合 sha ≠ 锚记录会被误判「用户手改」永久跳过。只删受管 .md，
 * 非 .md 用户文件零触碰；失败留痕不抛。
 */
function pruneStaleManagedFiles(sourceDir, targetDir) {
  const keep = new Set(listManagedMd(sourceDir).map(([rel]) => rel))
  for (const [rel, abs] of listManagedMd(targetDir)) {
    if (keep.has(rel)) continue
    try { unlinkSync(abs) } catch { /* 只读 / 占用 → 下轮 sha 判定兜底 */ }
  }
}

// ───────────── 四 writer ─────────────

/**
 * instruction writer：AGENTS.md 节级合并复用 init.js 既有 4b-refresh（注入避免循环 import）。
 * @param {{ projectDir: string, injectAgents: (dir: string, opts: { refreshInstructions: boolean }) => void }} opts
 */
export function syncInstruction({ projectDir, injectAgents }) {
  if (typeof injectAgents !== 'function') return { action: 'skipped', target: join(projectDir, 'AGENTS.md'), detail: '未注入 AGENTS.md 注入函数' }
  injectAgents(projectDir, { refreshInstructions: true })
  return { action: 'synced', target: join(projectDir, 'AGENTS.md'), detail: '节级合并（init.js injectFullInstructions 4b-refresh）' }
}

/**
 * pointer writer：CLAUDE.md——不存在写指针 / 无标记追加受管指针块 / 指针态刷版本号 /
 * legacy-full（有版本标记、无独占行 @AGENTS.md）→ refresh=true 时备份后迁移为「指针 + 仓特定节」（D-003@v2）。
 * @param {{ projectDir: string, version: string, refresh?: boolean, templatePath?: string|null }} opts
 */
export function syncPointer({ projectDir, version, refresh = false, templatePath = null }) {
  const filePath = join(projectDir, 'CLAUDE.md')
  if (!existsSync(filePath)) {
    writeAtomicSync(filePath, pointerText(version))
    return { action: 'written', target: filePath, detail: '指针文件' }
  }
  const content = readFileSync(filePath, 'utf8')
  const markMatch = content.match(/<!-- SillySpec v(\S+)/)
  if (!markMatch) {
    const body = content.trimEnd() === '' ? pointerAppendBlock(version) : keepEol(content.replace(/\r\n/g, '\n').trimEnd() + '\n\n' + pointerAppendBlock(version) + '\n', content)
    writeAtomicSync(filePath, body)
    return { action: 'written', target: filePath, detail: '追加受管指针块' }
  }
  const existingVersion = markMatch[1]
  if (POINTER_LINE_RE.test(content)) {
    if (existingVersion === version) return { action: 'kept', target: filePath, detail: 'current' }
    writeAtomicSync(filePath, content.replace(`<!-- SillySpec v${existingVersion}`, `<!-- SillySpec v${version}`))
    return { action: 'updated', target: filePath, detail: `指针版本 v${existingVersion} → v${version}` }
  }
  if (!refresh) return { action: 'skipped', target: filePath, detail: `旧完整态（v${existingVersion}）——仅 --refresh-instructions 迁移` }
  const bak = backupPath(filePath, existingVersion)
  copyFileSync(filePath, bak)
  let tplHeadings = new Set()
  try { if (templatePath && existsSync(templatePath)) tplHeadings = new Set(splitInstructionSections(readFileSync(templatePath, 'utf8')).sections.map((s) => s.heading)) } catch { /* 模板不可读 → 全部节视为仓特定 */ }
  const cur = splitInstructionSections(content)
  const kept = cur.sections.filter((s) => !tplHeadings.has(s.heading))
  const replaced = cur.sections.filter((s) => tplHeadings.has(s.heading))
  const legacyH1 = new Set(['# Agent 指引', '# Claude Code 指引'])
  const extraProse = cur.preamble.filter((l) => !/^<!--\s*SillySpec v/.test(l.trim()) && !legacyH1.has(l.trim()) && !/^#\s/.test(l.trim())).join('\n').trim()
  const parts = [pointerText(version).trimEnd()]
  if (extraProse) parts.push(extraProse)
  for (const s of kept) parts.push([`## ${s.heading}`, ...s.body].join('\n').trimEnd())
  writeAtomicSync(filePath, keepEol(parts.join('\n\n') + '\n', content))
  return { action: 'migrated', target: filePath, backupPath: bak, detail: `旧完整态 v${existingVersion} → 指针；保留仓特定节 ${kept.length} 个${kept.length ? `（${kept.map((s) => s.heading).join('、')}）` : ''}；替换模板同名节 ${replaced.length} 个${replaced.length ? `（${replaced.map((s) => s.heading).join('、')}，原文在备份）` : ''}` }
}

/**
 * skill writer：三态幂等（D-001@v2 / D-002@v1 / D-011@v1）。
 * source==target → kept（dogfood 包源零写零备份）；目标无 SKILL.md → 写；无锚 → 整目录备份后覆盖；
 * 有锚即算目标目录聚合 sha（版本号只作提示）：sha≠锚记录 → 手改（无论版本）skipped，force 才覆盖；
 * sha==锚记录 → 完好：与新资产相同且同版本 kept，否则 updated（含跨版本）。
 * @param {{ projectDir: string, tool: string, asset: { name: string, sourcePath: string }, version: string, force?: boolean, copyDir: (src: string, dst: string) => void }} opts
 */
export function syncSkill({ projectDir, tool, asset, version, force = false, copyDir }) {
  const targetDir = join(projectDir, INSTRUCTION_TARGETS.skill[tool], asset.name)
  const sourceDir = asset.sourcePath
  if (resolve(sourceDir) === resolve(targetDir)) return { action: 'kept', target: targetDir, detail: 'source==target（dogfood 包源，零写零备份）' }
  if (typeof copyDir !== 'function') return { action: 'skipped', target: targetDir, detail: '未注入 copyDir' }
  const srcSha = skillTreeSha(sourceDir)
  const skillMd = join(targetDir, 'SKILL.md')
  if (!existsSync(skillMd)) {
    copyDir(sourceDir, targetDir)
    pruneStaleManagedFiles(sourceDir, targetDir)
    writeAnchoredSkill(targetDir, version)
    return { action: 'written', target: targetDir }
  }
  const m = SKILL_ANCHOR_RE.exec(readFileSync(skillMd, 'utf8').replace(/\r\n/g, '\n'))
  if (!m) {
    const bak = backupPath(targetDir, 'unknown')
    renameSyncRetry(targetDir, bak)
    copyDir(sourceDir, targetDir)
    pruneStaleManagedFiles(sourceDir, targetDir)
    writeAnchoredSkill(targetDir, version)
    return { action: 'backup-and-replaced', target: targetDir, backupPath: bak, detail: '无锚行旧复制件 → 整目录备份后覆盖' }
  }
  const cur = skillTreeSha(targetDir)
  if (cur.sha !== m[2]) {
    if (!force) return { action: 'skipped', target: targetDir, detail: `用户手改（锚 sha 不符，锚版本 v${m[1]}）——保留改动；--force-cards 可覆盖` }
    copyDir(sourceDir, targetDir)
    pruneStaleManagedFiles(sourceDir, targetDir)
    writeAnchoredSkill(targetDir, version)
    return { action: 'updated', target: targetDir, detail: '--force-cards 覆盖了本地手改' }
  }
  if (cur.sha === srcSha.sha && m[1] === version) return { action: 'kept', target: targetDir, detail: 'current' }
  copyDir(sourceDir, targetDir)
  pruneStaleManagedFiles(sourceDir, targetDir)
  writeAnchoredSkill(targetDir, version)
  return { action: 'updated', target: targetDir, detail: `v${m[1]} → v${version}` }
}

// ───────────── 退役检测与刷新引擎 ─────────────

/**
 * 退役检测：按 INSTRUCTION_TARGETS 落点目录在场即扫（不绑 detectTools）——sillyspec-* 目录名不在清单、
 * 带锚卡名不在清单 → retired[]；跳过 .bak-v。默认只报告。
 */
export function detectRetired({ projectDir, assets = listInstructionAssets() }) {
  const skillNames = new Set(assets.filter((a) => a.kind === 'skill').map((a) => a.name))
  const cardNames = new Set(assets.filter((a) => a.kind === 'card').map((a) => a.name))
  const retired = []
  for (const [tool, relDir] of Object.entries(INSTRUCTION_TARGETS.skill)) {
    const dir = join(projectDir, relDir)
    if (!existsSync(dir)) continue
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory() || !d.name.startsWith(SKILL_PREFIX) || BAK_EXCLUDE_RE.test(d.name) || skillNames.has(d.name)) continue
      retired.push({ kind: 'skill', tool, path: join(dir, d.name) })
    }
  }
  for (const [tool, relDir] of Object.entries(INSTRUCTION_TARGETS.card)) {
    const dir = join(projectDir, relDir)
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.md') || BAK_EXCLUDE_RE.test(f) || cardNames.has(f.replace(/\.md$/, ''))) continue
      let text = ''
      try { text = readFileSync(join(dir, f), 'utf8') } catch { continue }
      if (!CARD_ANCHOR_RE.test(text)) continue
      retired.push({ kind: 'card', tool, path: join(dir, f) })
    }
  }
  return retired
}

/** 退役件备份后删除（--prune-retired）：rename 为备份即删除；失败留痕不抛。 */
export function pruneRetiredItem(path) {
  const bak = backupPath(path, 'unknown')
  try { renameSyncRetry(path, bak); return { path, backupPath: bak } } catch (e) { return { path, error: e && e.message ? e.message : String(e) } }
}

/**
 * 刷新引擎：遍历清单逐项调 writer → 退役检测 → 可选 prune。tools 决定 skills 写入落点与 CLAUDE.md 指针
 * （不给未安装工具投放资产）；退役扫描按落点在场即扫；card 走既有 injectCommandCards（注入）。
 * @returns {Promise<{ results: Array, retired: Array, pruned: Array }>}
 */
export async function refreshInstructionAssets({ projectDir, tools = [], pruneRetired = false, noSkills = false, force = false, version, copyDir, injectAgents, injectCommandCards, packageRoot }) {
  const assets = listInstructionAssets({ packageRoot })
  const results = []
  const instr = assets.find((a) => a.kind === 'instruction')
  results.push({ kind: 'instruction', ...syncInstruction({ projectDir, injectAgents }) })
  if (tools.includes('claude')) results.push({ kind: 'pointer', ...syncPointer({ projectDir, version, refresh: true, templatePath: instr ? instr.sourcePath : null }) })
  if (!noSkills && typeof copyDir === 'function') {
    for (const tool of tools) {
      if (!INSTRUCTION_TARGETS.skill[tool]) continue
      for (const a of assets.filter((x) => x.kind === 'skill')) results.push({ kind: 'skill', tool, name: a.name, ...syncSkill({ projectDir, tool, asset: a, version, force, copyDir }) })
    }
  }
  if (typeof injectCommandCards === 'function') {
    const r = await injectCommandCards(projectDir, { tools: tools.filter((t) => INSTRUCTION_TARGETS.card[t]), force, version })
    for (const n of r.written) results.push({ kind: 'card', action: 'written', target: n, detail: '' })
    for (const n of r.updated) results.push({ kind: 'card', action: 'updated', target: n, detail: '' })
    for (const w of r.warnings) results.push({ kind: 'card', action: 'warning', target: '', detail: w })
  }
  const retired = detectRetired({ projectDir, assets })
  const pruned = []
  if (pruneRetired) for (const item of retired) pruned.push({ ...item, ...pruneRetiredItem(item.path) })
  return { results, retired, pruned }
}

export default { SKILL_PREFIX, BAK_EXCLUDE_RE, SKILL_ANCHOR_RE, CARD_ANCHOR_RE, POINTER_LINE_RE, INSTRUCTION_TARGETS, REFRESH_CMD, splitInstructionSections, formatSkillAnchor, stripSkillAnchor, skillTreeSha, listInstructionAssets, backupPath, syncInstruction, syncPointer, syncSkill, detectRetired, pruneRetiredItem, refreshInstructionAssets }
