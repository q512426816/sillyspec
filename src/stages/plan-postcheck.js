/**
 * Plan Postcheck 模块
 *
 * 从 run.js 和 plan.js 拆出的确定性校验逻辑：
 * - 拓扑排序（topoSortWaves）
 * - 蓝图一致性校验（validateBlueprintConsistency）
 * - plan 产物校验（validatePlanArtifacts）
 * - 执行入口（executePlanPostcheck）
 *
 * 这些都是 noAI 步骤，不需要 LLM 参与。
 */
import { existsSync, readFileSync as _readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'fs'
// 归一化行尾为 LF：Windows 下 python/编辑器文本模式写 .md 会产生 CRLF，致本模块多处
// frontmatter/字段正则（`^---\n`、`allowed_paths:\s*\n…`、`^goal:` 等）失配，报「缺 frontmatter
// /缺字段」假错误（见缺陷 windows-python-crlf-taskcard）。读取时统一转 LF，一处覆盖全部正则。
const readFileSync = (filePath, encoding) => _readFileSync(filePath, encoding).replace(/\r\n/g, '\n')
import { join as pJoin, basename } from 'path'
import { tmpdir } from 'os'
import jsYaml from 'js-yaml'
import { parseFileChangeList, pathMatches, REPO_SECTION_HEADER_RE } from '../change-list.js'
import { getRule } from '../stage-contract-spec.js'
import { TASKCARD_PLACEHOLDERS } from '../taskcard-placeholders.js'
import { validateScriptCommands } from './cmd-existence.js'
import { parseTaskFrontmatter, diagnoseTaskYamlError } from '../taskcard-frontmatter.js'

// ═══════════════════════════════════════════════════════════════
// 解析工具（从 plan.js 迁移）
// ═══════════════════════════════════════════════════════════════

/**
 * 从 task-NN.md frontmatter 解析 depends_on 字段
 * @param {string} content - task 文件内容
 * @returns {string[]}
 */
function parseDependsOn(content) {
  content = content.replace(/\r\n/g, '\n') // 外部调用方（worktree-apply 等）原生 readFileSync 喂 CRLF 时 ^---\n 锚点失配
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (!fmMatch) return []
  const fm = fmMatch[1]
  const inlineMatch = fm.match(/depends_on:\s*\[([^\]]*)\]/)
  if (inlineMatch) {
    return inlineMatch[1].split(',').map(s => s.trim().replace(/['"]/g, '')).filter(Boolean)
  }
  // 块列表：列表项允许顶格或缩进（[ \t]*，坑6——原 \s* 贪婪吃掉换行与前导空白，
  // 顶格 `depends_on:\n- task-01` 标准 YAML 写法永远失配，静默判「无依赖」）
  const blockMatch = fm.match(/depends_on:[ \t]*\n((?:[ \t]*-[ \t]+.+\n?)+)/)
  if (blockMatch) {
    return blockMatch[1].match(/[ \t]*-[ \t]+(.+)/g)?.map(s => s.replace(/^[ \t]*-[ \t]+/, '').trim().replace(/['"]/g, '')) || []
  }
  return []
}

/**
 * 解析 task-NN.md 的 task id（从 frontmatter 或文件名）
 * @param {string} content - task 文件内容
 * @param {string} filename - 文件名
 * @returns {string|null}
 */
function parseTaskId(content, filename) {
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (fmMatch) {
    const idMatch = fmMatch[1].match(/^id:\s*(.+)/m)
    if (idMatch) return idMatch[1].trim()
  }
  const fileMatch = filename.match(/(task-\d+)/i)
  return fileMatch ? fileMatch[1] : null
}

/**
 * 解析 task-NN.md 的 allowed_paths
 * @param {string} content
 * @returns {string[]}
 */
export function parseAllowedPaths(content) {
  content = content.replace(/\r\n/g, '\n') // 同 parseDependsOn：入口归一，保护喂原始 CRLF 内容的外部调用方
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (!fmMatch) return []
  const fm = fmMatch[1]
  const inlineMatch = fm.match(/allowed_paths:\s*\[([^\]]*)\]/)
  if (inlineMatch) {
    return inlineMatch[1].split(',').map(s => s.trim().replace(/['"`]/g, '')).filter(Boolean)
  }
  // 块列表：列表项允许顶格或缩进（坑6①——原 `\s*\n` 的 \s 贪婪匹配换行+前导空白，
  // 标准 YAML 块列表 `allowed_paths:\n- src/a.js`（顶格）永远失配，静默判「缺 allowed_paths」；
  // 缩进式 \s+- 恰可命中是巧合幸存。改 [ \t]*（不吃换行）+ 行内 [ \t]*-[ \t]+ 顶格缩进通吃）
  const blockMatch = fm.match(/allowed_paths:[ \t]*\n((?:[ \t]*-[ \t]+.+\n?)+)/)
  if (blockMatch) {
    // 剥首尾成对反引号（坑7 家族：`src/a.js` 整项以反引号开头时 js-yaml/正则路径带 ` 匹配失败报未覆盖；
    // 与 change-list.js 的 cell 归一化同语义——剥两端包裹引号，不动路径内部字符）
    return blockMatch[1].match(/[ \t]*-[ \t]+(.+)/g)?.map(s => {
      let raw = s.replace(/^[ \t]*-[ \t]+/, '').trim()
      // 双横线归一化（2026-10-15-zcode-engine-appserver 归档期实证：手编辑残留 "-   - path"
      // 嵌套子弹，剥一层外子弹后仍带 "- " 前缀 → 幽灵路径进 allow 面 → apply 越权误拦）。
      // 循环剥除连续子弹前缀（"- " / "-   " 等任意空白形态）。
      while (/^-[ \t]+/.test(raw)) raw = raw.replace(/^-+[ \t]+/, '').trim()
      return raw.replace(/^`([^`]*)`$/, '$1').replace(/^['"]|['"]$/g, '').trim()
    }).filter(Boolean)
      .filter((v, i, arr) => arr.indexOf(v) === i) // 去重（同卡重复条目不产生重复 allow 项）
  }
  return []
}

/**
 * 解析 task-NN.md frontmatter 的 target_files 字段（对账意图声明，design 总体方案 Wave 1 / X-10）。
 *
 * 与 parseAllowedPaths 同族的列表解析（inline [] + 顶格/缩进块列表双形态、CRLF 入口归一），
 * 但语义相反——**严格模式**：allowed_paths 是 worktree 写入守卫的白名单（目录前缀 / glob /
 * 引号皆合法、pathMatches 容差匹配）；target_files 是 verify 对账（task-04 reconcileTargetFiles）
 * 用的逐文件精确意图声明——白名单容差若用于对账，目录前缀会把整目录算成「预期」使 scope
 * creep 检出恒空（D-002）。故此处不剥引号、不放行通配，非法形态记入 entry.invalid 交
 * validateTargetFiles 报 ERROR。解析器纯函数无 IO、不 throw——依赖链已核实无环
 * （verify-postcheck → plan-postcheck 单向），供对账侧跨文件 import 复用。
 *
 * 条目格式：`[NEW:]<仓根相对精确文件路径>`，NEW: 前缀 = 当前不存在的待建文件。
 * 非列表形态（标量 / 未闭合）与 parseAllowedPaths 家族同口径视同未声明（missing），
 * 走调用方的汇总 WARNING 信号，不在解析器内造第三种状态。
 *
 * @param {string} content - task 文件内容（同 parseAllowedPaths：frontmatter 自提取）
 * @returns {{ entries: Array<{raw: string, isNew: boolean, path: string, invalid: string|null}>, missing: boolean }}
 *   raw = 条目原文（含 NEW: 前缀）；path = 剥 NEW: 与 ./ 前缀、反斜杠归一正斜杠的路径；
 *   invalid = 非法形态原因（null = 合法）；missing = 字段缺失或空列表（存量卡兼容口径）
 */
export function parseTargetFiles(content) {
  content = content.replace(/\r\n/g, '\n') // 同 parseAllowedPaths：入口归一，保护喂原始 CRLF 的外部调用方（task-04）
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (!fmMatch) return { entries: [], missing: true }
  const fm = fmMatch[1]
  let raws = null
  const inlineMatch = fm.match(/target_files:[ \t]*\[([^\]]*)\]/)
  if (inlineMatch) {
    raws = inlineMatch[1].split(',').map(s => s.trim()).filter(Boolean)
  } else {
    // 块列表 [ \t]*\n 不吃换行（坑6① 家族教训：\s* 贪婪吞顶格列表导致静默判空）
    const blockMatch = fm.match(/target_files:[ \t]*\n((?:[ \t]*-[ \t]+.+\n?)+)/)
    if (blockMatch) {
      raws = blockMatch[1].match(/[ \t]*-[ \t]+(.+)/g)
        ?.map(s => s.replace(/^[ \t]*-[ \t]+/, '').trim()).filter(Boolean) || []
    }
  }
  if (raws === null || raws.length === 0) return { entries: [], missing: true }

  // 剥 YAML 合法的首尾对称包裹引号（坑 2026-12-15-execute-dispatch-frictions ②）：
  // 本解析器是正则提取保原文，而脚本化生成的卡片（js-yaml dump 等）把 'NEW:src/x.ts'
  // 写成带引号标量——YAML 层等价，旧严格口径整批误拦。只剥首尾对称 ' / " 包裹；
  // 反引号（非 YAML 标量引用形态）、内部/不对称引号仍走严格口径拦（对账字面保护不变）。
  const stripWrappingQuotes = (s) => (s.length >= 2 && (s[0] === "'" || s[0] === '"') && s[s.length - 1] === s[0]
    ? s.slice(1, -1).trim()
    : s)

  const entries = raws.map(raw => {
    let path = stripWrappingQuotes(raw)
    let isNew = false
    if (path.startsWith('NEW:')) { isNew = true; path = stripWrappingQuotes(path.slice('NEW:'.length).trim()) }
    // 路径归一正斜杠（design 数据流标注）——UNC `\\srv\x` 归一后 `//srv/x` 恰落入下方绝对路径判定
    path = path.replace(/\\/g, '/')
    // 剥 ./ 前缀（P1 修复，2026-09-07）：声明 `./src/a.js` vs actual `src/a.js` 曾字面失配落②类假红
    // （normalizeReconcilePath 只归一 actual 侧）——此处的单源归一同时覆盖 plan 校验与 verify 对账。
    // (\./)+ 贪婪多层：`././src/a.js` 双前缀也归一到层底（对抗复审 Q-1，actual 侧 git 路径永远干净）。
    path = path.replace(/^(\.\/)+/, '')
    // 严格形态判定（X-10：每条 = 精确文件路径，禁 glob/目录前缀/引号/绝对路径）。
    // 只记原因不 throw：解析器供对账复用，非法条目的处置（ERROR）归 plan-postcheck 校验层
    let invalid = null
    if (path === '') invalid = '剥 NEW: / ./ 前缀后为空'
    else if (/[*?]/.test(path)) invalid = '含通配符（* 或 ?）——target_files 须逐文件精确声明，禁 glob（目录级覆盖会令 verify 对账的 scope creep 检出失效）'
    else if (path.endsWith('/')) invalid = '以 / 结尾（目录前缀）——须精确到文件'
    else if (/["'`]/.test(path)) invalid = '含引号/反引号——须裸路径书写（严格口径拒容差，防对账字面不匹配）'
    else if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) invalid = '是绝对路径——须写仓根相对路径'
    return { raw, isNew, path, invalid }
  })
  return { entries, missing: false }
}

/**
 * 从 task-NN.md frontmatter 解析标量字段（repo / base_commit / head_commit）。
 * 复用 parseTaskContracts 的 frontmatter 提取 + js-yaml load 模式（标量可选字段，正则对引号/空值脆弱）。
 *
 * design §7.2 跨仓 task 卡 frontmatter 协议：
 *   repo: sillyspec          # 可选，缺省='main'（调用方视 null 为 main）
 *   base_commit: <sha>       # 可选，CLI 锡点写入（派发前落盘 base）
 *   head_commit: <sha>       # 可选，CLI 锡点写入（回收 review 前落盘 head）
 *
 * 缺省 / 空值 / 无 frontmatter → null（向后兼容旧 task 卡）。
 * @param {string} content - task 文件内容
 * @param {string} field - frontmatter 字段名
 * @returns {string|null}
 */
function parseFrontmatterScalar(content, field) {
  content = content.replace(/\r\n/g, '\n') // 同 parseAllowedPaths：入口归一 CRLF
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (!fmMatch) return null
  let fm
  try {
    fm = jsYaml.load(fmMatch[1]) || {}
  } catch {
    return null
  }
  const v = fm[field]
  if (v == null) return null
  const s = String(v).trim()
  return s === '' ? null : s
}

/**
 * 解析 task-NN.md frontmatter 的 repo 字段（跨仓 task 声明）。
 * 缺省=null（=main，调用方按主仓处理）。design §7.2 / D-001。
 * @param {string} content
 * @returns {string|null}
 */
export function parseRepo(content) {
  return parseFrontmatterScalar(content, 'repo')
}

/**
 * 解析 task-NN.md frontmatter 的 base_commit 字段（CLI 派发跨仓 task 前落盘的 base 锡点）。
 * 缺省=null（未锡点 / 单仓 task）。design §7.2 / D-010。
 * @param {string} content
 * @returns {string|null}
 */
export function parseBaseCommit(content) {
  return parseFrontmatterScalar(content, 'base_commit')
}

/**
 * 解析 task-NN.md frontmatter 的 head_commit 字段（CLI 回收 review 前落盘的 head 锡点）。
 * 缺省=null（未锡点 / 单仓 task）。design §7.2 / D-010。
 * @param {string} content
 * @returns {string|null}
 */
export function parseHeadCommit(content) {
  return parseFrontmatterScalar(content, 'head_commit')
}

/**
 * frontmatter 顶层键重复检测（纯函数，无 IO，2026-09-16-friction5-hardening FR-02 / D-004@v1）。
 *
 * 坑锚定（用户 2026-09-16 驾驭小结②）：taskcard 骨架双来源反填 depends_on（tasks.md 行内
 * 注解 + plan.md Wave 兜底）后 agent 又重复手填同键——js-yaml 4 对重复映射键 throw，本文件
 * 四处 jsYaml.load 的 catch 全部静默降级（blueprint 契约空 / repo=null / 命令不校验 /
 * Wave proposal best-effort 跳过 = 吞字段），parseDependsOn 正则又只取首个命中——重复键在
 * 下游全链路静默失真，只能在 feasibility 入口单点拦截。行首 ^key: 顶格锚定：块列表项
 * （- x）与缩进子键天然不匹配；goal: > 折叠块的缩进续行不匹配（顶格续行属罕见畸形，
 * 宁报错不漏报——fail-closed）。
 * @param {string} fmText frontmatter 文本（--- 之间的内容；CRLF 入口归一，同 parseDependsOn 惯例）
 * @returns {Array<{key: string, lines: number[]}>} 出现 ≥2 次的顶层键及其行号（1-based，相对 fmText）
 */
export function detectDuplicateTopKeys(fmText) {
  const keyLines = new Map()
  String(fmText || '').replace(/\r\n/g, '\n').split('\n').forEach((line, idx) => {
    const m = line.match(/^([A-Za-z_][\w-]*):/)
    if (!m) return
    if (!keyLines.has(m[1])) keyLines.set(m[1], [])
    keyLines.get(m[1]).push(idx + 1)
  })
  return [...keyLines.entries()]
    .filter(([, lines]) => lines.length >= 2)
    .map(([key, lines]) => ({ key, lines }))
}

/**
 * 从 local.yaml 文本解析 repos: 段（跨仓 workspace 注册表）。
 * 与 parseLocalYamlModules 同风格（轻量行扫描，不引 yaml 依赖），结构 Map<repoKey, absolutePath>。
 *
 * design §7.3 local.yaml repos schema：
 *   repos:
 *     sillyspec: C:/Users/qinyi/IdeaProjects/sillyspec
 *     # main 不用注册（隐式 = cwd / specRoot 父目录）
 *
 * 无 repos 段 / 空段 / 入参空 → 空 Map（单仓 change 不读，向后兼容）。
 *
 * **职责边界**：本函数只 parse local.yaml 文本，不读 local.yaml 文件（文件读取入口归
 * execute 启动 / task-09）。本函数不校验 declaredRepos ⊆ registry（D-007 fail-closed
 * 校验在 MultiRepoContext 构造时做）。
 * @param {string} yamlText
 * @returns {Map<string, string>} repoKey → absolutePath
 */
export function parseRepoRegistry(yamlText) {
  return _parseRepoEntries(yamlText, 'path')
}

/**
 * 同源解析 repos: 段并附带诊断（2026-12-14-runtime-capability-facts FR-01 / D-004@v1）。
 * 与 parseRepoRegistry 复用同一解析循环（_parseRepoEntriesCore），绝不维护第二套 YAML 规则，
 * 不改变 registry 的条目、顺序或重复键优先级。诊断仅记录逻辑位置（1-based line）、可用仓键与
 * 原因码，不带原始行文本或路径值。
 *
 * section 取值：
 *   - 'present'    ：识别到标准顶层 `repos:` 段头
 *   - 'empty'      ：未识别到有效条目但为显式空段（通过 diagnostics 中的 section-empty 区分；
 *                    对外保持 section='present' + diagnostics 含 section-empty，或段头在场）
 *   - 'missing'    ：文本为空或全篇未发现 repos 段头（且无可疑段头）
 *   - 'suspicious' ：未命中标准顶层 `repos:`，但存在 `repos :` / `repos: {...}` / 缩进 repos 等可疑段头
 * @param {string} yamlText
 * @returns {{ registry: Map<string, string>, diagnostics: Array<{ line: number|null, key: string|null, reason: string }>, section: 'present'|'missing'|'suspicious' }}
 */
export function parseRepoRegistryWithDiagnostics(yamlText) {
  return _parseRepoEntriesCore(yamlText, 'path', true)
}

/**
 * repos 段条目的 worktree 子键 → Map<repoKey, 落位根目录>（坑 cross-wt-toolchain-split 配置
 * 简化，2026-10-10 用户反馈：独立 worktree.crossPlacement 段与仓注册分居两处形态重——落位
 * 直接内联在注册条目上）。
 *
 * 只认对象形态条目的 worktree 子键；字符串条目（值即路径）无落位语义不入 Map。清洗规则
 * （CRLF/行内注释/引号）与 parseRepoRegistry 同源。
 * @param {string} yamlText
 * @returns {Map<string, string>} repoKey → 落位根目录（未配置的仓不在 Map）
 */
export function parseRepoWorktreePlacements(yamlText) {
  return _parseRepoEntries(yamlText, 'worktree')
}

/**
 * repos 段统一解析内核：subkey='path' → 注册表（字符串条目值即 path）；subkey='worktree' →
 * 落位内联（仅对象条目）。条目三形态：
 *   urgent: /mnt/e/repo                                # 字符串（值即 path，worktree 不适用）
 *   urgent: {path: /mnt/e/repo, worktree: /mnt/e/wt}   # inline flow 对象
 *   urgent:                                            # 块式对象
 *     path: /mnt/e/repo
 *     worktree: /mnt/e/wt
 * @returns {Map<string, string>}
 */
function _parseRepoEntries(yamlText, subkey) {
  return _parseRepoEntriesCore(yamlText, subkey, false).registry
}

/**
 * 同源解析内核（collectDiag=false 零诊断开销；true 时在同一循环内同步记录诊断，不改 reg 写入语义）。
 * @param {string} yamlText
 * @param {'path'|'worktree'} subkey
 * @param {boolean} collectDiag
 */
function _parseRepoEntriesCore(yamlText, subkey, collectDiag) {
  const reg = new Map()
  const diagnostics = []
  const record = (line, key, reason) => {
    if (collectDiag) diagnostics.push({ line, key, reason })
  }
  if (!yamlText) {
    record(null, null, 'section-missing')
    return { registry: reg, diagnostics, section: 'missing' }
  }
  // CRLF 归一（坑 register-repo-crlf-idempotent-loop，2026-08-23 实证：Windows 下 agent Write
  // 工具/编辑器写出的 local.yaml 带 \r——条目正则 `(.*)$` 的 `.` 不匹配 \r、`$` 又要求真串尾，
  // 行尾残留 \r 时整条失配 → 空 Map → MultiRepoContext fail-closed 报「未注册」→ register-repo
  // 幂等跳过不落盘 → 死循环。同文件 parseAllowedPaths/parseDependsOn/parseBaseCommit 均有此
  // 归一，本函数是唯一缺口）
  const lines = String(yamlText).replace(/\r\n?/g, '\n').split('\n')
  const cleanVal = (v) => String(v || '').replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '')
  let startIdx = -1
  let explicitEmptyLine = null
  let suspiciousHeaderLine = null
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]
    if (/^repos:\s*(?:#.*)?$/.test(ln)) { startIdx = i; break }
    if (collectDiag && explicitEmptyLine === null && /^repos:\s*\{\s*\}\s*(?:#.*)?$/.test(ln)) {
      explicitEmptyLine = i + 1
      continue
    }
    if (collectDiag && suspiciousHeaderLine === null && /^\s*repos\s*:/.test(ln)) {
      suspiciousHeaderLine = i + 1
    }
  }
  if (startIdx === -1) {
    if (explicitEmptyLine !== null && suspiciousHeaderLine === null) {
      record(explicitEmptyLine, null, 'section-empty')
      return { registry: reg, diagnostics, section: 'present' }
    }
    if (suspiciousHeaderLine !== null) {
      record(suspiciousHeaderLine, null, 'section-suspicious-header')
      return { registry: reg, diagnostics, section: 'suspicious' }
    }
    record(null, null, 'section-missing')
    return { registry: reg, diagnostics, section: 'missing' }
  }
  const seenKeys = collectDiag ? new Set() : null
  let sawEntryOrNoise = false
  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i]
    // 遇到新的顶层 key（行首非空格且非注释）→ repos 段结束
    if (line.length > 0 && !line.startsWith(' ') && !line.startsWith('\t') && !line.startsWith('#') && line.trim() !== '') break
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    // 条目格式：  <key>: <value>（key 限 [A-Za-z0-9_.\-]，与 parseLocalYamlModules 对齐）
    const entry = line.match(/^\s+([A-Za-z0-9_.\-]+):\s*(.*)$/)
    if (!entry) {
      sawEntryOrNoise = true
      record(i + 1, null, 'entry-unparsed-line')
      continue
    }
    sawEntryOrNoise = true
    const key = entry[1]
    const indent = line.length - line.trimStart().length
    const rawValue = (entry[2] || '').trim()
    if (collectDiag) {
      if (seenKeys.has(key)) record(i + 1, key, 'entry-duplicate-key')
      else seenKeys.add(key)
    }

    if (rawValue !== '' && !rawValue.startsWith('#')) {
      if (rawValue.startsWith('{') && rawValue.endsWith('}')) {
        // inline flow 对象：拆逗号取目标子键（值内逗号不支持——路径含逗号请用块式）
        let hit = null
        let sawValidPair = false
        let sawBadPair = false
        const inner = rawValue.slice(1, -1).trim()
        if (inner !== '') {
          for (const part of inner.split(',')) {
            const idx = part.indexOf(':')
            if (idx === -1) { sawBadPair = true; continue }
            sawValidPair = true
            if (part.slice(0, idx).trim() === subkey) {
              const v = cleanVal(part.slice(idx + 1))
              if (hit === null) hit = v
            }
          }
        }
        if (hit) reg.set(key, hit)
        if (collectDiag && subkey === 'path') {
          if (sawBadPair || (inner !== '' && !sawValidPair)) record(i + 1, key, 'entry-value-unsupported')
          else if (!hit) record(i + 1, key, 'entry-missing-path')
        }
      } else if (subkey === 'path') {
        // 字符串条目：值即 path（worktree 子键语义不适用于字符串形态）
        const cleaned = cleanVal(rawValue)
        if (cleaned !== '') reg.set(key, cleaned)
        if (collectDiag) {
          // 标量值以未闭合花括号/方括号/YAML 特殊复合起头时按不支持的值诊断，同时不改 reg 原写入
          const stripComment = rawValue.replace(/\s+#.*$/, '').trim()
          const isUnquoted = !(
            (stripComment.startsWith('"') && stripComment.endsWith('"')) ||
            (stripComment.startsWith("'") && stripComment.endsWith("'"))
          )
          if (isUnquoted && (/^[{[]/.test(stripComment) || /^[|>]/.test(stripComment))) {
            record(i + 1, key, 'entry-value-unsupported')
          } else if (cleaned === '') {
            record(i + 1, key, 'entry-missing-path')
          }
        }
      }
      continue
    }

    // 块式对象条目（value 空）：消费整个子键块（缩进更深的连续行），取目标子键首个命中——
    // 整块消费防子键行（path:/worktree:）被外层循环误当条目再匹配（'path'/'worktree' 混进
    // registry 污染 Map）
    let j = i + 1
    let expectedSubIndent = null
    let blockHitPath = false
    let blockNestedSuspicious = false
    let blockUnparsed = false
    for (; j < lines.length; j++) {
      const l = lines[j]
      if (l.trim() === '' || l.trim().startsWith('#')) continue
      const subIndent = l.length - l.trimStart().length
      if (subIndent <= indent) break // 离开本条目块（下一条目或段结束）
      if (collectDiag) {
        if (expectedSubIndent === null) expectedSubIndent = subIndent
        else if (subIndent > expectedSubIndent) blockNestedSuspicious = true
      }
      const sub = l.match(/^\s+([A-Za-z0-9_.\-]+):\s*(.*)$/)
      if (!sub) {
        if (collectDiag) blockUnparsed = true
        continue
      }
      if (sub[1] === subkey) {
        const cleaned = cleanVal(sub[2])
        if (cleaned !== '' && !cleaned.startsWith('#')) {
          if (!reg.has(key)) reg.set(key, cleaned)
          blockHitPath = true
        }
      }
    }
    if (collectDiag && subkey === 'path') {
      if (blockNestedSuspicious) record(i + 1, key, 'entry-nested-suspicious')
      if (blockUnparsed) record(i + 1, key, 'entry-unparsed-line')
      if (!blockHitPath) record(i + 1, key, 'entry-missing-path')
    }
    i = j - 1 // 整块已消费；外层 ++ 落在块尾后第一行（下一条目或段边界）
  }
  if (collectDiag && !sawEntryOrNoise) {
    record(startIdx + 1, null, 'section-empty')
  }
  return { registry: reg, diagnostics, section: 'present' }
}

/**
 * 检查 task-NN.md 是否包含验收标准章节
 * @param {string} content
 * @returns {boolean}
 */
function hasAcceptanceCriteria(content) {
  // 新模板把 goal/implementation/acceptance/verify/constraints 放在 frontmatter
  // （acceptance: 作为 fm 字段），老格式或人工写的卡片可能用 body 章节。
  // 两种都认，避免「模板格式」与「postcheck 判定」不一致导致卡片过不了校验。
  if (/^acceptance:/m.test(content)) return true
  return /##\s*验收标准/.test(content) || /##\s*Acceptance/.test(content)
}

/**
 * 检查 task-NN.md 是否包含 TDD/验证步骤
 * @param {string} content
 * @returns {boolean}
 */
function hasTddOrVerify(content) {
  // 同 hasAcceptanceCriteria：新模板用 frontmatter 的 verify: 字段，老格式用 body 章节。
  if (/^verify:/m.test(content)) return true
  return /##\s*TDD/.test(content) || /##\s*验证/.test(content) || /##\s*Verify/.test(content)
}

/**
 * 解析 task-NN.md 的跨任务契约字段 provides / expects_from
 * 解析归一 taskcard-frontmatter.js 单一源（2026-09-20-taskcard-yaml-hardgate：此前本函数与
 * verify-probes 各自提取+吞错，坏 YAML 冒充「无契约字段」致 [plan.cross-task-contract] 空真过门）。
 * provides/expects_from 为可选字段；缺失返回空（不阻断）；frontmatter 非法 YAML 返回空 +
 * yamlError 显式降级键（不冒充无字段——YAML 合法性由 validatePlanFeasibility 步骤 0b 硬拦，
 * D-001@v2 单点拦截先例；yamlError 供独立消费方判读）。
 * @param {string} content - task 文件内容
 * @returns {{ provides: Array<{contract, fields}>, expectsFrom: Record<string, Array<{contract, needs}>>,
 *   yamlError: {message: string, line: number, column: number}|null }}
 */
export function parseTaskContracts(content) {
  const parsed = parseTaskFrontmatter(content)
  if (!parsed.hasFrontmatter) return { provides: [], expectsFrom: {}, yamlError: null }
  if (!parsed.ok) return { provides: [], expectsFrom: {}, yamlError: parsed.error }
  const fm = parsed.fm

  const provides = Array.isArray(fm.provides)
    ? fm.provides.map(p => ({
        contract: String(p?.contract || ''),
        fields: Array.isArray(p?.fields) ? p.fields.map(String) : [],
      })).filter(p => p.contract)
    : []

  const expectsFrom = {}
  if (fm.expects_from && typeof fm.expects_from === 'object' && !Array.isArray(fm.expects_from)) {
    for (const [providerTask, contracts] of Object.entries(fm.expects_from)) {
      if (!Array.isArray(contracts)) continue
      expectsFrom[providerTask] = contracts
        .map(c => ({
          contract: String(c?.contract || ''),
          needs: Array.isArray(c?.needs) ? c.needs.map(String) : [],
        }))
        .filter(c => c.contract)
    }
  }

  return { provides, expectsFrom, yamlError: null }
}

// ═══════════════════════════════════════════════════════════════
// 核心逻辑
// ═══════════════════════════════════════════════════════════════

/**
 * 拓扑排序：根据 depends_on 计算波次
 * @param {Map<string, string[]>} depMap - taskId → depends_on list
 * @returns {{ waves: string[][], error: string|null }}
 */
export function topoSortWaves(depMap) {
  const tasks = [...depMap.keys()]
  const waves = []
  const assigned = new Set()
  const visited = new Set()

  // 先做循环依赖检测（DFS）
  function hasCycle(task, path) {
    if (path.has(task)) return true
    if (visited.has(task)) return false
    path.add(task)
    const deps = depMap.get(task) || []
    for (const dep of deps) {
      if (!depMap.has(dep)) continue // 依赖不存在（可能是外部引用），跳过
      if (hasCycle(dep, path)) return true
    }
    path.delete(task)
    visited.add(task)
    return false
  }
  for (const task of tasks) {
    if (hasCycle(task, new Set())) {
      return { waves: [], error: `检测到循环依赖，涉及 task: ${task}` }
    }
  }

  // 逐层分配 Wave
  while (assigned.size < tasks.length) {
    const currentWave = []
    for (const task of tasks) {
      if (assigned.has(task)) continue
      const deps = (depMap.get(task) || []).filter(d => depMap.has(d))
      if (deps.every(d => assigned.has(d))) {
        currentWave.push(task)
      }
    }
    if (currentWave.length === 0) {
      const remaining = tasks.filter(t => !assigned.has(t))
      return { waves: [], error: `无法解析依赖关系，剩余 task: ${remaining.join(', ')}` }
    }
    for (const task of currentWave) {
      assigned.add(task)
    }
    waves.push(currentWave)
  }

  return { waves, error: null }
}

/**
 * 解析 plan.md 显式 Wave 分组 → Map<taskId, waveIndex>。
 *
 * Wave 口径与 execute.js parseWavesFromPlan 一致（execute 的真实并行单元，非 topoSort 建议值）：
 *   - `## Wave N` 标题下的 task-XX checkbox 归入 Wave N；
 *   - 非 Wave 标题行（## 自检 等）退出当前 Wave 段，避免其 checkbox 混入。
 * 返回 null = plan.md 不存在或无显式 Wave 标题 → execute 会把所有 task 放进单个隐式 Wave
 * 串行执行（共享文件安全，2026-09-17-feedback-hardening D-003@v1），调用方据此降为 warning
 * （显式划分 Wave 才有按组并行收益；同 Wave 内共享文件仍 error）。
 *
 * @param {string} planPath - plan.md 绝对路径
 * @returns {Map<string, number>|null} taskId → waveIndex；null = 无显式 Wave
 */
function parseTaskWavesFromPlan(planPath) {
  if (!existsSync(planPath)) return null
  const content = readFileSync(planPath, 'utf8')
  if (!/^#+\s*Wave\s+\d+/im.test(content)) return null
  const map = new Map()
  let currentWave = null
  for (const line of content.split('\n')) {
    const wm = line.match(/^#+\s*Wave\s+(\d+)/i)
    if (wm) { currentWave = parseInt(wm[1], 10); continue }
    if (/^#+\s/.test(line)) { currentWave = null; continue } // 非 Wave 标题退出当前 Wave 段
    // 2026-08-20-task-truth-unify：Wave 段下为纯 ID 引用行（- task-XX）；旧 checkbox 行同收
    // （旧变更读侧兼容——新格式由 validatePlanForExecute 拦旧形态，此处不重复把关）
    const tm = line.match(/^[-*]\s+(?:\[[ x]\]\s*)?(task-\d+)\s*[:：\s]*$/i)
      || line.match(/^[-*]\s*\[[ x]\]\s*(task-\d+)\b/i)
    // id 归一补零（与卡片/注册表 task-01 口径一致，坑 wave-ref-unpadded）：plan.md 写
    // `- task-1` 时裸用捕获原文做 key，永远匹配不到卡片 id task-01 → 被判「未列入任何
    // Wave」，同 Wave 共享文件检测静默跳过。execute.js parseWavesFromPlan 已补零，对齐。
    if (tm && currentWave !== null) map.set(String(tm[1]).replace(/^task-(\d+)$/i, (_, n) => `task-${n.padStart(2, '0')}`), currentWave)
  }
  return map
}

/**
 * 收集任务卡 depends_on → Map<taskId, deps>（Wave 重排 / plan-adopt-waves 共用）。
 * taskId 优先取卡内 frontmatter id:（与文件名解耦——文件名 task-01 但 id 改写过时以 id 为准）。
 * @param {string} tasksDir - changes/<name>/tasks 目录
 * @returns {Map<string, string[]>}
 */
export function collectTaskDepMap(tasksDir) {
  const depMap = new Map()
  if (!existsSync(tasksDir)) return depMap
  for (const file of readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))) {
    const content = readFileSync(pJoin(tasksDir, file), 'utf8')
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
    let taskId = file.replace('.md', '')
    if (fmMatch) {
      const idMatch = fmMatch[1].match(/^id:\s*(.+)/m)
      if (idMatch) taskId = idMatch[1].trim()
    }
    depMap.set(taskId, parseDependsOn(content))
  }
  return depMap
}

/**
 * 本地一致性校验器
 * @param {string} changeDir - 变更目录
 * @param {{ repoRegistry?: Map<string,string> }} [opts]
 *   repoRegistry：local.yaml repos: 段解析结果（executePlanPostcheck 传入）。提供时启用两类
 *   跨仓口径校验：① task 卡 repo: 键未注册 → error（提前到 plan 期拦，不等 execute fail-closed）；
 *   ② allowed_paths 带其他注册键前缀 → warning。缺省（plan-adopt-waves / 单仓旧调用）只做
 *   无注册表依赖的形态校验（绝对路径 / 自仓前缀），零回归。
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateBlueprintConsistency(changeDir, opts = {}) {
  const errors = []
  const warnings = []
  const repoRegistry = opts.repoRegistry instanceof Map ? opts.repoRegistry : null

  const tasksDir = pJoin(changeDir, 'tasks')
  if (!existsSync(tasksDir)) {
    return { ok: false, errors: ['tasks/ 目录不存在'], warnings }
  }

  const taskFiles = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))
  if (taskFiles.length === 0) {
    return { ok: false, errors: ['tasks/ 目录下没有 task-NN.md 文件'], warnings }
  }

  // task 卡片基础字段文案从 manifest 同源(plan.task-card-structure);${id} 由下方 `${taskId} (${file})` 替换。
  const bsRule = getRule('plan.task-card-structure')
  const taskInfo = new Map()
  // pathOwners 按 (repo, path) 二元组聚合（design §5.3 约束③ / D-008）：键 = `${repo}|${path}`，
  // repo 缺省='main'（parseRepo 返 null → main）。跨仓 task 与主仓 task 同名物理路径分属不同 repo
  // → 二元组键不同 → 不误判同 Wave 冲突（如主仓 src/task-review.js vs sillyspec src/task-review.js）。
  // ⚠️ 键分隔符 `|` 假设 repo 名与 path 均不含 `|`（repo 名约束 [A-Za-z0-9_.\-]、path 含 / \，极低概率含 |）。
  // value 结构 { repo, path, owners }：冲突文案对外仍显示纯 path（用户体验），内部按二元组判冲突。
  const pathOwners = new Map()

  for (const file of taskFiles) {
    const filePath = pJoin(tasksDir, file)
    const content = readFileSync(filePath, 'utf8')
    const taskId = parseTaskId(content, file)
    if (!taskId) {
      errors.push(`${file}: 无法解析 task id`)
      continue
    }

    const dependsOn = parseDependsOn(content)
    const allowedPaths = parseAllowedPaths(content)
    const hasAcceptance = hasAcceptanceCriteria(content)
    const hasTdd = hasTddOrVerify(content)
    // repo 缺省='main'（parseRepo 返 null → 单仓 task，与既有行为零回归）
    const repo = parseRepo(content) || 'main'

    taskInfo.set(taskId, { dependsOn, allowedPaths, hasAcceptance, hasTdd, file })

    if (allowedPaths.length === 0) {
      errors.push(bsRule.data.messageAllowedPaths.replaceAll('${id}', `${taskId} (${file})`))
    }
    if (!hasAcceptance) {
      errors.push(bsRule.data.messageAcceptance.replaceAll('${id}', `${taskId} (${file})`))
    }
    if (!hasTdd) {
      warnings.push(bsRule.data.messageTdd.replaceAll('${id}', `${taskId} (${file})`))
    }

    // ── 跨仓路径口径校验（坑 cross-repo-allowed-path-base，2026-08-26 实证）──
    // allowed_paths 的统一口径 = task 卡 repo: 声明仓的**仓根相对路径**（review 归属按
    // `git -C <仓根> diff` 产出的仓根相对路径匹配、design 覆盖对账按「## <repo> 仓变更」
    // 段内相对路径匹配）。agent 生成跨仓 task 卡时易把仓库名前缀 / 绝对盘符路径写进
    // allowed_paths（如 sub-grid-security/src/...），两种对账都永不命中——task 改完却判
    // 「无归属」、design 报「未被覆盖」，错误信号在下游且误导。此处前置拦根因：
    //   绝对路径 / 自仓前缀（repo: X + 路径以 X/ 开头）→ error 硬拦（无合法布局）；
    //   其他注册键前缀 → warning（主仓内与 repo 同名目录的罕见合法布局不阻断）。
    for (const p of allowedPaths) {
      const isAbsoluteShape = p.startsWith('/') || p.startsWith('\\\\') || /^[A-Za-z]:[\\/]/.test(p)
      if (isAbsoluteShape) {
        errors.push(
          `${taskId} (${file}): allowed_paths 含绝对路径「${p}」——必须写 repo 声明仓的仓根相对路径（如 src/routes/x.js）。` +
          `绝对路径在 review 归属对账（git -C <仓根> diff 产仓根相对路径）与 design 覆盖对账中永不命中，task 改完会被判「无归属」。`
        )
        continue
      }
      const firstSeg = p.split(/[\\/]/)[0]
      if (repo !== 'main' && firstSeg === repo) {
        errors.push(
          `${taskId} (${file}): allowed_paths「${p}」带了自仓前缀「${repo}/」——该 task 已声明 repo: ${repo}，子代理 workdir 即该仓根，` +
          `路径应为仓根相对（${p.slice(repo.length + 1)}），去掉前缀「${repo}/」。带前缀路径在两种对账中永不命中。`
        )
      } else if (repoRegistry && firstSeg !== 'main' && repoRegistry.has(firstSeg)) {
        warnings.push(
          `${taskId} (${file}): allowed_paths「${p}」首段「${firstSeg}」是 local.yaml repos: 注册键——` +
          `若本 task 属于该跨仓仓：补 repo: ${firstSeg} 并去掉路径前缀（仓根相对）；` +
          `若主仓内确有同名目录（罕见合法布局）：忽略本警告。`
        )
      }
    }

    // repo: 键注册校验（仅注册表可用时；execute 启动 MultiRepoContext 也会 fail-closed 拦，
    // 此处提前到 plan --done，报错即给注册命令，不等 execute 才发现）
    if (repoRegistry && repo !== 'main' && !repoRegistry.has(repo)) {
      errors.push(
        `${taskId} (${file}): repo: ${repo} 未在 local.yaml repos: 段注册——先跑 ` +
        `\`sillyspec local register-repo ${repo} <${repo} 仓根路径>\` 注册（main 隐式不用注册），` +
        `否则 execute 启动 fail-closed 阻断。`
      )
    }

    for (const p of allowedPaths) {
      const key = `${repo}|${p}`
      if (!pathOwners.has(key)) pathOwners.set(key, { repo, path: p, owners: [] })
      pathOwners.get(key).owners.push(taskId)
    }
  }

  // 路径冲突（Wave 感知）：同 repo 同 Wave 内 >1 task 共享 allowed_path → execute 强制并行（execute.js:603）
  // 子代理会互相覆盖该文件 → error。跨 Wave 同文件 → 串行执行安全 → warning。
  // 按 (repo, path) 二元组判冲突（约束③）：跨仓 task 与主仓 task 同名路径不误判（不同 repo → 不同键）。
  // Wave 口径 = plan.md 显式 `## Wave N`（parseTaskWavesFromPlan，与 execute 同源，非 topoSort 建议值）；
  // plan.md 无显式 Wave → execute 按单个隐式 Wave 串行执行（2026-09-17-feedback-hardening
  // D-003@v1，共享文件安全）→ warning（显式划分 Wave 可获并行收益；同 Wave 内共享仍 error）。
  const waveOfTask = parseTaskWavesFromPlan(pJoin(changeDir, 'plan.md'))
  for (const [, { repo, path: p, owners }] of pathOwners) {
    if (owners.length < 2) continue
    if (waveOfTask === null) {
      warnings.push(
        `路径 ${p} 被 ${owners.length} 个 task 修改: ${owners.join(', ')} — plan.md 无显式 Wave 划分，` +
        `execute 将按单个隐式 Wave 串行执行（共享文件安全）。` +
        `显式划分 Wave 可获并行收益（同 Wave 内仍禁止共享文件）；或合并为单个 task`
      )
      continue
    }
    // 显式 Wave：按 wave 分组 owners，找同 Wave 冲突
    const byWave = new Map()
    for (const t of owners) {
      const w = waveOfTask.get(t)
      if (w === undefined) continue // 未列入任何 Wave → execute 不执行，不参与冲突判定
      if (!byWave.has(w)) byWave.set(w, [])
      byWave.get(w).push(t)
    }
    for (const [w, ts] of byWave) {
      if (ts.length > 1) {
        errors.push(
          `路径 ${p} 被 Wave ${w} 内 ${ts.length} 个 task 修改: ${ts.join(', ')} — 同 Wave 任务 execute 强制并行（execute.js:603），` +
          `子代理会互相覆盖该文件。解法：把它们拆到不同 Wave（串行）——手工拆易踩编号/依赖坑（非合法 Wave 号→伪并行串行链），` +
          `推荐 sillyspec plan-adopt-waves --change <变更名> 按 depends_on 拓扑一键重排（重排后同波文件面有交集会被拒绝，再手工拆分那一个）。` +
          `（注：quick 阶段对同文件并发只提示不阻断——那是轻量流程无并行子代理、最坏后果 git 可分离；` +
          `此处硬拦是因并行覆盖不可自动恢复，两阶段宽严不同是设计使然）`
        )
      }
    }
    // 跨 Wave 共享：串行安全，仅提示
    if (byWave.size > 1) {
      warnings.push(`路径 ${p} 跨 Wave 被修改: ${owners.join(', ')}（不同 Wave 串行执行，安全；确认是否有意共享）`)
    }
  }

  // 任务声明 ↔ tasks/ 卡片双向对账（债单 D-2b；2026-08-20-task-truth-unify：声明源迁 tasks.md 注册表）：
  // 注册表列 17 任务只出 12 卡（尾部文档同步类任务漏卡）时，无卡任务不进 Wave、
  // 不受 execute 审计 → 零失败信号漏做。口径与 execute.js parseTaskRegistry 一致
  // （`- [ ] task-NN` checkbox 行；file 命名 task-NN.md + 卡内 id task-NN 均取，缺一即漏卡）。
  const planMdPath = pJoin(changeDir, 'plan.md')
  const declaredIds = new Set()
  const tasksMdPath = pJoin(changeDir, 'tasks.md')
  if (existsSync(tasksMdPath)) {
    for (const line of readFileSync(tasksMdPath, 'utf8').split('\n')) {
      const m = line.match(/^[-*]\s*\[[ x]\]\s*(task-\d+)\b/i)
      if (m) declaredIds.add(m[1].toLowerCase())
    }
  }
  if (declaredIds.size === 0 && existsSync(planMdPath)) {
    // 兼容读侧：tasks.md 缺失/无声明时回退解析 plan.md 旧 checkbox 声明（旧归档变更）
    for (const line of readFileSync(planMdPath, 'utf8').split('\n')) {
      const m = line.match(/^[-*]\s*\[[ x]\]\s*(task-\d+)\b/i)
      if (m) declaredIds.add(m[1].toLowerCase())
    }
  }
  if (declaredIds.size > 0) {
    const tprRule = getRule('plan.task-plan-reconciliation')
    const cardIds = new Set([...taskInfo.keys()].map(id => id.toLowerCase()))
    const missing = [...declaredIds].filter(id => !cardIds.has(id))
    if (missing.length > 0) {
      errors.push(
        tprRule.data.messageMissingCards
          .replaceAll('${declared}', declaredIds.size)
          .replaceAll('${missing}', missing.join(', '))
      )
    }
    const orphans = [...cardIds].filter(id => !declaredIds.has(id))
    if (orphans.length > 0) {
      errors.push(
        tprRule.data.messageOrphanCards.replaceAll('${orphans}', orphans.join(', '))
      )
    }
  }
  // declaredIds.size === 0：注册表无 task 声明（极端格式）→ 跳过对账，
  // 由 validatePlanArtifacts/validatePlanForExecute 把关，不在此误伤。

  // 拓扑排序 + 循环依赖
  const depMap = new Map()
  for (const [taskId, info] of taskInfo) {
    depMap.set(taskId, info.dependsOn)
  }
  const { error: topoError } = topoSortWaves(depMap)
  if (topoError) {
    errors.push(topoError)
  }

  return { ok: errors.length === 0, errors, warnings }
}

/**
 * 跨任务契约校验器：对账 consumer.expects_from ↔ provider.provides
 *
 * 修复场景：consumer task 声明期望 provider 产出某 DTO 的某字段，
 * 但 provider 的 provides 未承诺（或字段缺失）→ plan 阶段阻断，
 * 避免到 execute/verify 才暴露（典型表现：前端 fallback 错误字段 → 403/500）。
 *
 * provides / expects_from 均为可选字段：未声明时不校验（向后兼容）。
 * @param {string} changeDir - 变更目录
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateCrossTaskContracts(changeDir) {
  const errors = []
  const warnings = []

  const tasksDir = pJoin(changeDir, 'tasks')
  if (!existsSync(tasksDir)) {
    return { ok: true, errors, warnings }
  }

  const taskFiles = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))
  if (taskFiles.length === 0) {
    return { ok: true, errors, warnings }
  }

  // 第一遍：收集每个 task 的 provides（taskId → Map(contract → Set(fields))）
  const providesByTask = new Map()
  for (const file of taskFiles) {
    const content = readFileSync(pJoin(tasksDir, file), 'utf8')
    const taskId = parseTaskId(content, file)
    if (!taskId) continue
    const { provides } = parseTaskContracts(content)
    const contractMap = new Map()
    for (const p of provides) {
      contractMap.set(p.contract, new Set(p.fields))
    }
    providesByTask.set(taskId, contractMap)
  }

  // 第二遍：校验每个 consumer 的 expects_from 是否被 provider.provides 覆盖。
  // 3 种断裂文案(unknown-provider / undeclared / missing-fields)从 manifest 同源
  // (plan.cross-task-contract.data),${consumer}/${provider}/${contract}/${needs}/${available} replaceAll。
  const ctRule = getRule('plan.cross-task-contract')
  const renderCtMsg = (tmpl, consumer, provider, contract, needs, available) => tmpl
    .replaceAll('${consumer}', consumer)
    .replaceAll('${provider}', provider)
    .replaceAll('${contract}', contract)
    .replaceAll('${needs}', needs)
    .replaceAll('${available}', available)
  for (const file of taskFiles) {
    const content = readFileSync(pJoin(tasksDir, file), 'utf8')
    const consumerId = parseTaskId(content, file)
    if (!consumerId) continue
    const { expectsFrom } = parseTaskContracts(content)

    for (const [providerTask, contracts] of Object.entries(expectsFrom)) {
      if (!providesByTask.has(providerTask)) {
        for (const c of contracts) {
          errors.push(renderCtMsg(ctRule.data.messageUnknownProvider, consumerId, providerTask, c.contract, c.needs.join(', '), ''))
        }
        continue
      }

      const providerContracts = providesByTask.get(providerTask)
      for (const c of contracts) {
        const providerFields = providerContracts.get(c.contract)
        if (providerFields === undefined) {
          errors.push(renderCtMsg(ctRule.data.messageUndeclaredContract, consumerId, providerTask, c.contract, c.needs.join(', '), ''))
          continue
        }
        const missing = c.needs.filter(f => !providerFields.has(f))
        if (missing.length > 0) {
          errors.push(renderCtMsg(ctRule.data.messageMissingFields, consumerId, providerTask, c.contract, missing.join(', '), [...providerFields].join(', ')))
        }
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings }
}

/**
 * 从 local.yaml 文本解析 modules 块（monorepo 子包定位）。
 *
 * 与 verify-postcheck.extractModules 同风格（轻量行扫描，不引 yaml 依赖），不复用是为避免
 * plan-postcheck → verify-postcheck → contract-matrix → plan-postcheck 的循环导入。
 * 只取 path 字段（test 字段此处用不到），结构 { name: { path } }。
 *
 *   modules:
 *     backend: { path: "backend/", test: "cd backend && uv run pytest" }
 *
 * @param {string} yamlText
 * @returns {Record<string, {path:string}>|null} 无 modules 块或无有效条目 → null
 */
export function parseLocalYamlModules(yamlText) {
  if (!yamlText) return null
  const lines = yamlText.split('\n')
  let startIdx = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^modules:\s*(?:#.*)?$/.test(lines[i])) { startIdx = i; break }
  }
  if (startIdx === -1) return null
  const modules = {}
  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i]
    const entry = line.match(/^([ \t]+)([A-Za-z0-9_.\-]+):\s*(.*)$/)
    if (!entry) {
      // 遇到新的顶层 key（行首非空格且非注释）→ modules 块结束
      if (line.length > 0 && !line.startsWith(' ') && !line.startsWith('#') && line.trim() !== '') break
      continue
    }
    // 条目缩进放宽为「任意非零空白」（坑 modules-indent-hardcoded）：此前硬编码恰 2 空格，
    // 4 空格/Tab 缩进的条目不匹配且不触发块结束 → 被静默跳过 → modules 丢失 →
    // validateScriptCommands 退化为只查根 package.json，monorepo 子包命令被误报不存在。
    const rest = entry[3] || ''
    // path 值：带引号或不带引号（flow mapping），取第一个匹配
    const pathMatch = rest.match(/path:\s*"([^"]+)"/) || rest.match(/path:\s*([^,\s}]+)/)
    if (pathMatch) modules[entry[2]] = { path: pathMatch[1] }
  }
  return Object.keys(modules).length > 0 ? modules : null
}

/**
 * TaskCard 命令存在性校验器（调共享 validateScriptCommands，硬阻断）。
 *
 * 修复场景（design D-04 / 问题 3）：TaskCard verify/implementation 写 `pnpm gen:types`
 * 但根 package.json 无此 script（实际在 monorepo 子包 packages 目录下），plan 阶段零校验
 * → execute 子代理跑死命令。scan-postcheck 的命令校验只看 local.yaml 且维持 warning；
 * 本函数对 TaskCard 升 error（同 helper、严重度由调用方定）。
 *
 * modules 从 local.yaml 提取（monorepo 子包感知）：无 modules 块时仅查根 package.json
 * （与 scan-postcheck 历史行为一致）；有 modules 块时多候选子包 package.json 任一命中即通过。
 *
 * 跨仓卡基准根切换（坑 verify-cmd-cross-repo-root，2026-09-15 wp 会话实证）：卡片声明
 * repo: <key> 时其 verify/implementation 里的路径相对**该仓**根——此前恒用主仓 projectRoot，
 * 跨仓卡的 `cd src && npm run lint`（src 在跨仓里）解析到主仓 → 误报死命令。repoRegistry
 * 命中该 key 时以跨仓根为该卡的 projectRoot（modules 是主仓 local.yaml 的相对子包路径，
 * 跨仓卡不适用，置 null）；repo 未注册时由检查 1 的注册校验报错，此处维持主仓根不重复报。
 *
 * @param {string} changeDir - 变更目录
 * @param {string} projectRoot - 项目根目录（package.json 查找基准）
 * @param {object|null} modules - local.yaml modules 块（{ name: { path } }），可选
 * @param {Map<string,string>|null} [repoRegistry=null] - local.yaml repos: 段（跨仓卡基准根解析）
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateTaskCommands(changeDir, projectRoot, modules = null, repoRegistry = null) {
  const errors = []
  const warnings = []

  const tasksDir = pJoin(changeDir, 'tasks')
  if (!existsSync(tasksDir)) {
    return { ok: true, errors, warnings }
  }
  const taskFiles = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))
  if (taskFiles.length === 0) {
    return { ok: true, errors, warnings }
  }

  for (const file of taskFiles) {
    const content = readFileSync(pJoin(tasksDir, file), 'utf8')
    const taskId = parseTaskId(content, file) || file
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
    if (!fmMatch) continue // feasibility 已报 frontmatter 缺失，不重复
    let fm
    try {
      fm = jsYaml.load(fmMatch[1]) || {}
    } catch {
      continue // 非法 YAML 由 feasibility 处理，不重复
    }

    // 合并 verify + implementation 文本（命令可能出现在任一字段）。
    // 字段两形态都收（坑 taskcard-block-list-noop）：规范格式（taskcard.js 骨架 / plan 模板）的
    // verify/implementation 是 YAML 块列表 → js-yaml 解析为数组；此前只收 string，规范卡片
    // 恒落空 → 「命令存在性校验」（hard-error）对合规 TaskCard 整体 no-op，只有违规写成
    // 纯标量的卡片才被校验。数组按行 join 回文本，与标量同管道。
    const toCmdText = (v) => Array.isArray(v) ? v.map(String).join('\n') : (typeof v === 'string' ? v : '')
    const verifyText = toCmdText(fm.verify)
    const implText = toCmdText(fm.implementation)
    const text = `${verifyText}\n${implText}`
    if (!text.trim()) continue

    // 跨仓卡基准根切换（坑 verify-cmd-cross-repo-root）：repo: 命中注册表 → 该卡命令以跨仓
    // 根解析；modules（主仓相对子包路径）对跨仓卡不适用置 null
    const cardRepo = parseRepo(content)
    let cardRoot = projectRoot
    let cardModules = modules
    if (cardRepo && cardRepo !== 'main' && repoRegistry && repoRegistry instanceof Map && repoRegistry.has(cardRepo)) {
      cardRoot = repoRegistry.get(cardRepo)
      cardModules = null
    }
    const { invalid } = validateScriptCommands(text, { projectRoot: cardRoot, modules: cardModules })
    for (const inv of invalid) {
      errors.push(`${taskId}: ${inv.cmd} 命令不存在（${inv.reason}）`)
    }
  }

  return { ok: errors.length === 0, errors, warnings }
}

// 路径容差匹配（normalizePath / globMatch / pathMatches）复用自 change-list.js，
// design 清单解析与 allowed_paths 对账共用同一套匹配语义，避免两处逻辑漂移。

/**
 * 「<repo> 仓变更」段头识别（D-014）：`## <repo> 仓变更`（如 `## sillyspec 仓变更`）。
 * 正则已上移 change-list.js 导出（单一源，2026-10-13-h2-repo-heading-parse——thin 收口
 * 对账解析器同步消费该段头形态），此处 import 使用；容忍语义见 change-list.js 处注释。
 */

/**
 * 疑似段头宽匹配：标题行含「<token> 仓变更」字样（token 与仓变更间有空白）。
 * 宽匹配命中而严格式（REPO_SECTION_HEADER_RE）不命中 = 段头意图明确但格式解析不了
 * （repo-key 含中文等非法字符 / 仓变更后接自由文本）。此时该段文件会被错记到上一段仓
 * （或 main）→ 覆盖对账整段错位，validateDesignFileCoverage 据此点名报错，
 * 不让用户对着「未覆盖」清单反推是段头问题。
 */
const REPO_SECTION_HEADER_LOOSE_RE = /^#{2,3}\s+(?:\d+[.)]\s*)?\S+\s+仓变更/

/**
 * design §6 文件清单章节标题（与 change-list.js FILE_LIST_SECTION_RE 同源，避免 import 私有常量）。
 * 容忍可选编号前缀（`## 6. 文件变更清单`），与 change-list 解析口径一致。
 */
const FILE_LIST_SECTION_RE = /^#{2,3}\s*(?:\d+[.)]\s*)?(文件变更清单|变更文件清单|文件清单|File Changes|Files to Change)/im

/**
 * 按 repo 解析 design §6 文件清单（约束③ / D-014）。
 *
 * 支持 design §6 按仓分段：`## <repo> 仓变更` 段头下的路径归该 repo；无段头时整章节归 'main'
 * （向后兼容单仓 design，与原 parseFileChangeList 行为等价）。段内路径解析复用 parseFileChangeList
 * （表格列定位 / exclude 子段 / 占位符过滤 / CRLF 容错全部继承，零漂移）——方法是：把每段内容包成
 * 临时 design 文件（前置标准 `## 文件变更清单` 标题），写 OS tmp 调 parseFileChangeList，立即清理。
 *
 * 为什么不复用单次 parseFileChangeList：change-list.js 的通用 parser 把段头 `## <repo> 仓变更`
 * 当成「下一个 ## 章节」截断主章节（line 173 `^##\s`），跨仓段路径会丢——这正是 task-03 要修的。
 *
 * 返回值结构（与 pathOwners 二元组对齐）：
 *   Map<repo, Set<path>> —— 每个 repo 的 design 清单路径集
 *   外加 _hasSegmentHeader 标记（调用方据此决定是否走分段对账路径）
 *
 * @param {string} designPath - design.md 绝对路径
 * @returns {{ byRepo: Map<string, Set<string>>, hasSegmentHeader: boolean, allFiles: string[], malformedHeaders: string[] }}
 */
export function parseDesignCoverageByRepo(designPath) {
  const byRepo = new Map()
  const allFiles = []
  const malformedHeaders = []
  if (!designPath || !existsSync(designPath)) {
    return { byRepo, hasSegmentHeader: false, allFiles, malformedHeaders }
  }
  const content = readFileSync(designPath, 'utf8')

  const sectionMatch = content.match(FILE_LIST_SECTION_RE)
  if (!sectionMatch) {
    return { byRepo, hasSegmentHeader: false, allFiles, malformedHeaders }
  }

  // 主章节起点（match index）→ 扫描到下一个非段头的 `## ` 标题或文件末尾。
  // 段头 `## <repo> 仓变更` 是 h2 但属本章节的子分段，不应触发章节结束。
  const lines = content.slice(sectionMatch.index).split('\n')
  // 先扫一遍：本章节内是否含至少一个段头（决定 hasSegmentHeader / 走分段路径 vs 退化路径）
  let hasSegmentHeader = false
  const sectionLines = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (i > 0 && /^##\s/.test(line) && !REPO_SECTION_HEADER_RE.test(line)) {
      // 遇到非段头的 h2 标题（如 `## 7. 接口定义`）→ 主章节结束。
      // 但若它疑似仓变更段头（宽匹配命中），先记格式错误再结束——静默截断会让
      // 该段文件整段脱离对账基准，比报错更危险。
      if (REPO_SECTION_HEADER_LOOSE_RE.test(line)) malformedHeaders.push(line.trim())
      break
    }
    if (REPO_SECTION_HEADER_RE.test(line)) hasSegmentHeader = true
    else if (REPO_SECTION_HEADER_LOOSE_RE.test(line)) malformedHeaders.push(line.trim())
    sectionLines.push(line)
  }

  if (!hasSegmentHeader) {
    // 无段头 → 整章节归 main（等价原 parseFileChangeList 行为）。
    // keepSillyspecDocs=true：.sillyspec/docs/ 模块文档 = 交付物，与 apply 阶段
    // resolveApplyAllowSet 口径一致（债单 D-2）——design 声明的模块文档更新必须被 task 认领。
    const main = new Set(parseFileChangeList(designPath, { keepSillyspecDocs: true }))
    if (main.size > 0) byRepo.set('main', main)
    for (const p of main) allFiles.push(p)
    return { byRepo, hasSegmentHeader: false, allFiles, malformedHeaders }
  }

  // 有段头 → 按 repo 切片，每段构造临时 design 调 parseFileChangeList
  // 当前 repo：段头之前的内容（主章节标题到第一个段头之间）归 'main'
  let currentRepo = 'main'
  const segments = new Map() // repo -> 行数组（含表格/列表，不含段头本身）
  let beforeFirstHeader = [] // 段头之前的 main 段内容
  let seenHeader = false
  for (const line of sectionLines.slice(1)) { // 跳过主章节标题行（sectionLines[0]）
    const hdr = line.match(REPO_SECTION_HEADER_RE)
    if (hdr) {
      currentRepo = hdr[1]
      seenHeader = true
      if (!segments.has(currentRepo)) segments.set(currentRepo, [])
      continue
    }
    if (!seenHeader) {
      beforeFirstHeader.push(line)
    } else {
      segments.get(currentRepo).push(line)
    }
  }

  // 段头之前的 main 段（若有内容）也要对账
  if (beforeFirstHeader.filter(l => l.trim()).length > 0) {
    segments.set('main', beforeFirstHeader)
  }

  const tmpDir = mkdtempSync(pJoin(tmpdir(), 'design-cov-seg-'))
  try {
    for (const [repo, segLines] of segments) {
      // 把段内容包成完整 design md（前置主章节标题，让 parseFileChangeList 识别章节起点）
      const virtualDesign = ['## 文件变更清单', '', ...segLines, ''].join('\n')
      const tmpPath = pJoin(tmpDir, `${repo}.md`)
      writeFileSync(tmpPath, virtualDesign)
      const segFiles = [...parseFileChangeList(tmpPath, { keepSillyspecDocs: true })]
      if (segFiles.length === 0) continue
      const set = byRepo.get(repo) || new Set()
      for (const p of segFiles) { set.add(p); allFiles.push(p) }
      byRepo.set(repo, set)
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }

  return { byRepo, hasSegmentHeader: true, allFiles, malformedHeaders }
}

/**
 * design.md 文件变更清单 → tasks allowed_paths 覆盖对账
 *
 * 修复场景：design.md 声明要改某源码文件（如 access-guide UI），但没有任何 task 的
 * allowed_paths 覆盖它 → execute 子代理被 allowed_paths 锁死不能碰它 → UI 没改
 * （「页面还是错的」），而 verify 一路对照 task 卡片循环验证照样 PASS。
 *
 * 在 plan-postcheck（execute 前）确定性拦截：design 清单中每个源码文件必须被
 * 至少一个 task 的 allowed_paths 覆盖（前缀 / glob 容差匹配）。
 *
 * 跨仓分段对账（约束③ / D-014）：design §6 支持 `## <repo> 仓变更` 段头按仓分段，
 * task allowed_paths 按 (repo, path) 二元组归属——跨仓 task 的 allowed_paths 只覆盖
 * 对应 repo 段的 design 清单，不与主仓段交叉误判。无段头时整章节归 main（零回归）。
 *
 * fail-open 边界（不阻断）：design.md 不存在、无 task 卡片（none 级别）、
 * task 卡片均无 allowed_paths（由 validatePlanFeasibility 把关）。
 * 阻断边界：有 task 卡片但 design 缺清单章节（light/full 已生成 task → design 必有清单）、
 * 清单文件未被任何 task 的 allowed_paths 覆盖。
 *
 * @param {string} changeDir - 变更目录
 * @returns {{ ok: boolean, errors: string[], warnings: string[], designFiles: string[], uncovered: string[] }}
 */
export function validateDesignFileCoverage(changeDir) {
  const errors = []
  const warnings = []

  const designPath = pJoin(changeDir, 'design.md')
  if (!existsSync(designPath)) {
    return { ok: true, errors, warnings, designFiles: [], uncovered: [] }
  }

  const tasksDir = pJoin(changeDir, 'tasks')
  const taskFiles = existsSync(tasksDir)
    ? readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))
    : []

  // 无 task 卡片（plan_level=none 或老变更）→ 无对账对象，fail-open
  if (taskFiles.length === 0) {
    return { ok: true, errors, warnings, designFiles: [], uncovered: [] }
  }

  // 按仓分段解析 design §6（约束③）：段头 `## <repo> 仓变更` → 段内路径归该 repo；无段头 → 全 main
  const {
    byRepo: designByRepo, hasSegmentHeader, allFiles: designFiles, malformedHeaders,
  } = parseDesignCoverageByRepo(designPath)
  // 两种断裂文案(缺清单章节 / 文件未覆盖)从 manifest 同源(plan.design-file-coverage.data)。
  const dcRule = getRule('plan.design-file-coverage')
  // 疑似仓变更段头但格式解析不了 → 点名报错（manifest 同源文案）。不拦的话该段文件被错记
  // 到别的仓，下方未覆盖对账整段错位，报错又不指向段头本身（用户实证 2026-08-29：排查靠猜）。
  for (const h of malformedHeaders) {
    errors.push(dcRule.data.messageMalformedHeader.replaceAll('${line}', h))
  }
  if (designFiles.length === 0) {
    // 走到 plan-postcheck 说明已生成 task 卡片（light/full），brainstorm 模板规定清单必填。
    // 无清单 = design↔execute 偏差温床（覆盖对账无从对起），阻断，不让它静默放过。
    errors.push(dcRule.data.messageMissingList)
    return { ok: false, errors, warnings, designFiles: [], uncovered: [] }
  }

  // task allowed_paths 也按 (repo, path) 二元组收集（与 pathOwners 同口径，约束③）：
  // 跨仓 task 的 allowed_paths 只覆盖对应 repo 的 design 段，不与主仓段交叉误判。
  const taskAllowedByRepo = new Map() // repo -> string[]
  let totalAllowed = 0
  for (const file of taskFiles) {
    const content = readFileSync(pJoin(tasksDir, file), 'utf8')
    const repo = parseRepo(content) || 'main'
    const allowed = parseAllowedPaths(content)
    if (allowed.length === 0) continue
    totalAllowed += allowed.length
    const arr = taskAllowedByRepo.get(repo) || []
    arr.push(...allowed)
    taskAllowedByRepo.set(repo, arr)
  }
  if (totalAllowed === 0) {
    return { ok: true, errors, warnings, designFiles, uncovered: [] }
  }

  // 对账：design 的每条 (repo, path) 必须被同 repo 的 task allowed_paths 覆盖。
  // 无分段（单仓）时 byRepo 只含 main，taskAllowedByRepo 也只含 main → 退化原扁平对账（零回归）。
  const uncovered = []
  for (const [repo, paths] of designByRepo) {
    const allowed = taskAllowedByRepo.get(repo) || []
    for (const df of paths) {
      // 同 repo 无 task 声明 → 整段无覆盖；或有 task 但无 pathMatches → 未覆盖
      if (!allowed.some(ap => pathMatches(df, ap))) {
        uncovered.push(hasSegmentHeader ? `[${repo}] ${df}` : df)
      }
    }
  }
  if (uncovered.length > 0) {
    errors.push(
      dcRule.data.messageUncovered
        .replaceAll('${count}', uncovered.length)
        .replaceAll('${files}', uncovered.map(f => `     • ${f}`).join('\n'))
    )
  }

  return { ok: errors.length === 0, errors, warnings, designFiles, uncovered }
}

// acceptance 标识符 grep 停用词：工具域/格式名词——acceptance 行文高频出现但不是代码实体，
// 不排除会给几乎每张卡稳定制造一条误报（宁漏不噪，漏一条提示的代价远低于满屏噪音淹没人）。
const ACCEPT_IDENT_STOPWORDS = new Set([
  'snake_case', 'camelCase', 'kebab_case', // 格式名词（acceptance 常写「输出 snake_case 格式」）
  'allowed_paths', 'related_tests', 'depends_on', 'expects_from', 'title_zh', // TaskCard 字段名
])

/**
 * 流程产物前缀（target_files 不该声明的路径域）。
 * 与 worktree-apply filterDeliverableFiles 同口径硬编码——不 import 复用是因为
 * worktree-apply → plan-postcheck 已有依赖边（line 21 parseAllowedPaths），反向 import 成环。
 * 注意 .sillyspec/docs/ 不在此列：dogfood 模块文档 = 交付物（D-2 keepSillyspecDocs），
 * 声明它是合法的（verify 对账也保留 docs 路径）。
 */
const TARGET_FILES_PROCESS_PREFIXES = ['.sillyspec/changes/', '.sillyspec/.runtime/', '.sillyspec/quicklog/']

/**
 * task 卡 target_files 声明核验器（plan-postcheck 第 7 项检查，P3a Wave 1 / X-10 / X-13）。
 *
 * 修复场景（design 背景）：plan 侧「计划动了不存在的文件」类幻觉此前零核验，agent 写出
 * 幻觉路径要到 execute 子代理落盘失败才暴露。此处逐条机器核验意图声明，把幻觉/格式问题
 * 拦在 plan --done；同时为 task-04 verify 对账提供可信的声明侧（对账复用 parseTargetFiles）。
 *
 * 分级口径：
 *   ERROR：格式非法（glob/目录前缀/引号/绝对路径——parseTargetFiles.invalid）；幻觉路径
 *          （repoRoot 下不存在且未加 NEW: 前缀）。
 *   WARNING（不阻断，存量兼容）：字段缺失**每变更汇总一条**（X-13：每卡一条会被存量卡
 *          噪音淹没）；已存在文件带 NEW: 前缀（应去前缀）；流程产物路径；越出该卡
 *          allowed_paths 白名单（提前暴露到 apply Gate1 才发现的越权，X-5）；design 清单外
 *          路径（声明与 design 漂移提示）；跨仓卡剔除提示（路径相对其声明仓根，主仓核验
 *          恒假误报，与对账侧 D-004 同口径剔除）。
 *
 * fail-open 边界：tasks/ 目录缺失或无卡（同既有检查行为）；design.md 缺失/无清单章节
 * （缺清单 error 归 validateDesignFileCoverage 把关，不重复）；卡无 allowed_paths
 * （feasibility 已报 error，跳过交叉防双重噪音）；repoRoot 缺省（纯函数测试场景）跳过存在性。
 *
 * @param {string} changeDir - 变更目录（读 tasks/ 卡与 design.md 清单）
 * @param {string|null} [repoRoot=null] - 主仓根目录（target_files 存在性基准）
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateTargetFiles(changeDir, repoRoot = null) {
  const errors = []
  const warnings = []

  const tasksDir = pJoin(changeDir, 'tasks')
  if (!existsSync(tasksDir)) {
    return { ok: true, errors, warnings }
  }
  const taskFiles = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))
  if (taskFiles.length === 0) {
    return { ok: true, errors, warnings }
  }

  // design 清单交叉用清单（双交叉之一）：与 validateDesignFileCoverage 同源解析（含按仓分段、
  // .sillyspec/docs 交付物口径），design 缺失/无清单 → 空列表 → 交叉自动跳过。检查间不共享
  // 解析结果（各检查独立只读 changeDir 产物），重复解析是聚合架构的既定代价。
  const designFiles = parseDesignCoverageByRepo(pJoin(changeDir, 'design.md')).allFiles

  let missingCount = 0
  for (const file of taskFiles) {
    const content = readFileSync(pJoin(tasksDir, file), 'utf8')
    if (!/^---\n([\s\S]*?)\n---/.test(content)) continue // feasibility 已报 frontmatter 缺失，不重复
    const taskId = parseTaskId(content, file) || file
    const label = `${taskId} (${file})`

    // 跨仓卡剔除：其 target_files 相对声明仓根，主仓 repoRoot 下 existsSync 恒假 → 全员
    // 误报幻觉路径。verify 对账（task-04）同口径剔除（D-004），此处只提示不核验
    const repo = parseRepo(content)
    if (repo) {
      warnings.push(`${label}: 跨仓卡（repo: ${repo}）不参与主仓 target_files 核验——跨仓对账不在本变更范围，声明留待后续分期`)
      continue
    }

    const { entries, missing } = parseTargetFiles(content)
    if (missing) { missingCount++; continue }

    const allowedPaths = parseAllowedPaths(content)
    for (const e of entries) {
      if (e.invalid) {
        errors.push(`${label}: target_files「${e.raw}」格式非法——${e.invalid}。修复：改写为仓根相对的精确文件路径；当前不存在的文件加 NEW: 前缀（如 NEW:src/new.js）`)
        continue
      }
      // 流程产物：声明了也对不上账（verify 对账 filterDeliverableFiles 同口径会滤掉），
      // 且 changes/ 下路径属流程自产文件、不该是对账意图。提示后跳过后续核验（存在性/交叉
      // 对流程产物无意义，只会叠加噪音）
      if (TARGET_FILES_PROCESS_PREFIXES.some(p => e.path.startsWith(p)) || e.path === 'meta.json') {
        warnings.push(`${label}: target_files「${e.raw}」是流程产物路径——流程产物不进 target_files 声明（verify 对账同口径会将其滤掉，声明了也对不上账）`)
        continue
      }
      // 存在性：非 NEW 且不存在 = 幻觉路径（ERROR，本检查核心价值）；NEW 且已存在 = 前缀误用（WARNING）
      if (repoRoot) {
        const fileExists = existsSync(pJoin(repoRoot, e.path))
        if (!e.isNew && !fileExists) {
          errors.push(`${label}: target_files「${e.raw}」在仓库中不存在且未加 NEW: 前缀——幻觉路径。修复：核对真实路径；确属新建文件则写 NEW:${e.path}`)
          continue // 路径本身不成立，allowed_paths/design 交叉对它无意义
        }
        if (e.isNew && fileExists) {
          warnings.push(`${label}: target_files「${e.raw}」已存在于仓库——NEW: 前缀仅用于当前不存在的文件，应去前缀`)
        }
      }
      // allowed_paths 交叉（双交叉之二，X-5）：声明文件不在该卡白名单 → execute worktree
      // 写入守卫（apply Gate1）才暴露越权，此处提前到 plan 提示补白名单（容差匹配：目录
      // 前缀/glob 的 allowed_paths 可覆盖精确 target_file，与 coverage 对账同 pathMatches 语义）
      if (allowedPaths.length > 0 && !allowedPaths.some(ap => pathMatches(e.path, ap))) {
        warnings.push(`${label}: target_files「${e.path}」不在本卡 allowed_paths 白名单内——execute 写入守卫会拦（apply Gate1 才暴露越权）。修复：补进 allowed_paths（目录前缀/glob 写法均可）或修正 target_files`)
      }
      // design 清单交叉：声明与 design 漂移提示（design 清单是覆盖对账的基准，target_files
      // 声明清单外文件 = 两份意图清单分叉的早期信号）
      if (designFiles.length > 0 && !designFiles.some(dp => pathMatches(e.path, dp))) {
        warnings.push(`${label}: target_files「${e.path}」不在 design.md 文件变更清单内——请对齐（补 design 清单条目或修正声明），防声明与 design 漂移`)
      }
    }
  }

  // 字段缺失汇总（X-13）：每变更一条而非每卡一条——存量卡大量无此字段，每卡一条 WARNING
  // 会淹没真正有价值的交叉警告；汇总粒度保信号可见又不阻断存量变更
  if (missingCount > 0) {
    warnings.push(`${missingCount} 张 task 卡未声明 target_files（存量卡可忽略——verify 对账将跳过；新卡请补：每条为仓根相对精确文件路径，不存在的文件加 NEW: 前缀）`)
  }

  return { ok: errors.length === 0, errors, warnings }
}

/**
 * Plan 可行性校验器（本地代码证明 execute 前置条件）
 * 检查 TaskCard 的完整性和可行性
 * @param {string} changeDir - 变更目录
 * @param {string} projectRoot - 项目根目录（用于检查 allowed_paths 是否存在）
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validatePlanFeasibility(changeDir, projectRoot = null) {
  const errors = []
  const warnings = []

  const tasksDir = pJoin(changeDir, 'tasks')
  if (!existsSync(tasksDir)) {
    return { ok: true, errors, warnings } // none/light 可能没有 tasks/
  }

  const taskFiles = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f)).sort()
  if (taskFiles.length === 0) {
    return { ok: true, errors, warnings }
  }

  // task 卡片完整 schema 文案从 manifest 同源(plan.task-card-schema);${id} 随检查点取 ${file} / ${taskId || file} / ${taskId}。
  const fsRule = getRule('plan.task-card-schema')
  const allTaskIds = []
  const depMap = new Map()

  // acceptance grep 降噪依据：design.md 全文——标识符已在 design 声明 = 本次计划要新增的
  // 字段/函数（此刻自然不在源码里），不是噪音（用户实证 2026-08-29：15 卡 20+ 条 warning
  // 全是这类误报）。无 design.md（none/light）→ 空串退化为纯源码 grep。
  let designText = ''
  try {
    designText = readFileSync(pJoin(changeDir, 'design.md'), 'utf8')
  } catch {
    // design.md 不存在 → 跳过该降噪门，行为退化为只有源码 grep
  }

  for (const file of taskFiles) {
    const content = readFileSync(pJoin(tasksDir, file), 'utf8')
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
    if (!fmMatch) {
      // 漏闭合 --- 高频坑细化：只报「缺少 YAML frontmatter」不具体，用户须逐轮试错。
      // 有开头 --- 无闭合 / 完全无 --- 分开报并附修复动作（manifest messageFrontmatter 保持
      // 基础句，细化文案内联——同 title_zh 内联先例）。骨架命令从源头保闭合 + LF。
      const firstLine = (content.split('\n')[0] || '').trim()
      errors.push(
        firstLine === '---'
          ? `${file}: frontmatter 未闭合——有开头 --- 但缺少结尾 ---。修复：补一行 --- 闭合（frontmatter 以 --- 行开始并以 --- 行结束），或 sillyspec taskcard <change> --task <task-id> 重新生成安全骨架后填充`
          : `${fsRule.data.messageFrontmatter.replaceAll('${id}', file)}——文件必须以 --- 行开始。修复：sillyspec taskcard <change> --task <task-id> 生成安全骨架后填充`
      )
      continue
    }
    const fm = fmMatch[1]
    const body = content.slice(fmMatch[0].length)

    // 0. 顶层键重复检测（FR-02 / D-004@v1，坑见 detectDuplicateTopKeys jsdoc：骨架反填
    // depends_on 后 agent 重复手填 → js-yaml throw 被四处 catch 静默吞字段，只能在入口拦截）。
    // 先于必要字段检查——重复键会令下游 jsYaml.load 全链路失真，属最高优先级形态错误。
    const dupTaskId = (fm.match(/^id:\s*(.+)/m)?.[1] || '').trim()
    const dupKeys = detectDuplicateTopKeys(fm)
    for (const dup of dupKeys) {
      errors.push(`${dupTaskId || file}: frontmatter 顶层键 ${dup.key} 重复出现 ${dup.lines.length} 次（L${dup.lines.join('、L')}）——骨架已自动反填的键（如 depends_on）勿重复手填，保留正确一处删除其余`)
    }

    // 0b. frontmatter YAML 合法性硬校验（2026-09-20-taskcard-yaml-hardgate FR-02 / D-001@v2——
    // D-004@v1 重复键拦截的同类泛化：jsYaml 抛错族错误只能在 feasibility 入口单点拦截，
    // 否则下游 4 处 catch 静默降级令 [plan.cross-task-contract] 空真过门。双报豁免（双维度
    // 同信号须豁免惯例）：message 含 duplicated mapping key 且 dupKeys 非空时跳过——上方 0
    // 已用键名+行号精确上报；嵌套重复键（detectDuplicateTopKeys 顶格正则够不到）仍由此兜底。
    const fmParse = parseTaskFrontmatter(content)
    if (!fmParse.ok) {
      const isDupReported = dupKeys.length > 0 && /duplicated mapping key/i.test(fmParse.error.message)
      if (!isDupReported) {
        // 分诊（2026-10-06-verify-friction-fix task-03）：js-yaml 消息 + 出错行双信号给中文修复
        // 动作——知识源是 taskcard-rules.md，此前只透传英文原文，厚流程实证连撞 6 轮门禁
        const errLineText = (content.split('\n')[fmParse.error.line - 1] || '').replace(/\r$/, '')
        const fmDiag = diagnoseTaskYamlError(fmParse.error.message, errLineText)
        errors.push(
          `${dupTaskId || file}: frontmatter 非法 YAML（${file}:${fmParse.error.line}:${fmParse.error.column} ${fmParse.error.message}）——契约/验收/标量字段全链路不可读，plan 门禁拒绝放行；分诊：${fmDiag}`
        )
      }
    }

    // 1. 必要字段检查
    const taskId = (fm.match(/^id:\s*(.+)/m)?.[1] || '').trim()
    const title = (fm.match(/^title:\s*(.+)/m)?.[1] || '').trim()
    // 复用 parseAllowedPaths（认 inline [x] + 块式两种写法），与 blueprint consistency / design coverage
    // 三处统一，消除「feasibility 只认块式 → inline 写法被误报 allowed_paths 为空」的漂移（transcript 卡 3 轮根因）。
    const allowedPaths = parseAllowedPaths(content)

    if (!taskId) errors.push(fsRule.data.messageId.replaceAll('${id}', file))
    if (!title) errors.push(fsRule.data.messageTitle.replaceAll('${id}', file))
    // title_zh（中文标题）完整性：子代理常为压 plan.js 的 20~40 行硬上限合并 title/title_zh（静默丢失），
    // postcheck 不校验行数（那是 prompt 劝说）但强制 frontmatter 字段齐全（enforcement 优于放宽劝说）。
    // 无对应 manifest 文案，内联（其余字段文案走 fsRule.data.messageXxx）。prompt-control-debt plan-b。
    const titleZh = (fm.match(/^title_zh:\s*(.+)/m)?.[1] || '').trim()
    if (!titleZh) errors.push(`${taskId || file}: frontmatter 缺少 title_zh（中文标题）——不得为压行数合并/删除字段`)
    if (taskId) allTaskIds.push(taskId)

    // 2. allowed_paths 不为空
    if (allowedPaths.length === 0) {
      errors.push(fsRule.data.messageAllowedPaths.replaceAll('${id}', taskId || file))
    }

    // 3. allowed_paths 文件存在或父目录存在（仅在 projectRoot 提供时检查）
    //    F2/F3（R5 对撞实证 2026-09-21，round5/r5-collision-ehs-attribution.md P9/N4）：
    //    ① NEW: 前缀 = 声明待建文件（taskcard.js:129 已定合法格式），plan 时不存在是常态，
    //    照查必假阳性（实证：plan --done 三连卡壳 + agent 读 CLI 源码考古）——跳过；
    //    ② repo≠main 的跨仓 task 路径相对他仓根，用主仓 projectRoot 查 100% 不存在——整卡跳过；
    //    ③ 主仓真缺失仍告警，但文案附逃生通道（教 NEW: 前缀与 repo: 字段），消灭「读源码弄懂
    //    校验规则」的 meta 开销。
    if (projectRoot && allowedPaths.length > 0) {
      const repoField = parseFrontmatterScalar(content, 'repo')
      const crossRepo = repoField != null && repoField !== 'main'
      for (const p of allowedPaths) {
        if (p.startsWith('NEW:')) continue // 待建文件：存在性检查语义不适用
        if (crossRepo) continue // 跨仓路径按对应仓根声明，主仓根下查不到是常态（由该仓自己的执行/verify 把关）
        const fullPath = pJoin(projectRoot, p)
        const parentDir = pJoin(fullPath, '..')
        if (!existsSync(fullPath) && !existsSync(parentDir)) {
          warnings.push(`${taskId}: allowed_paths 中的 ${p} 文件和父目录都不存在——若为本次待建文件请改写为 NEW:${p}；跨仓 task 路径须配 repo: <仓别名> 字段按对应仓根书写（此项主仓存在性检查不适用）`)
        }
      }
    }

    // 4. depends_on 引用存在
    const dependsOn = parseDependsOn(content)
    if (taskId) depMap.set(taskId, dependsOn)

    // 5. body/frontmatter 包含必要字段（TaskCard 格式中这些字段在 frontmatter 内）
    const hasGoal = /^goal:/m.test(fm)
    const hasImplementation = /implementation:/m.test(fm)
    const hasAcceptance = /acceptance:/m.test(fm)
    const hasVerify = /verify:/m.test(fm)
    const hasConstraints = /constraints:/m.test(fm)

    if (!hasGoal) errors.push(fsRule.data.messageGoal.replaceAll('${id}', taskId || file))
    if (!hasImplementation) errors.push(fsRule.data.messageImplementation.replaceAll('${id}', taskId || file))
    if (!hasAcceptance) errors.push(fsRule.data.messageAcceptance.replaceAll('${id}', taskId || file))
    if (!hasVerify) errors.push(fsRule.data.messageVerify.replaceAll('${id}', taskId || file))
    if (!hasConstraints) errors.push(fsRule.data.messageConstraints.replaceAll('${id}', taskId || file))

    // 5b. 骨架占位符拦截（坑 taskcard-placeholder-slip，2026-08-24 用户实证：task 卡留成
    // 空骨架、九字段「存在性」全过，直到人工审计才发现）。占位标记是 taskcard.js 生成的
    // 封闭集合（TASKCARD_PLACEHOLDERS 同源导出），精确匹配；verify 字段的占位命令刻意
    // 不拦（可能是真实 tsc 命令）。占位符视同缺字段，与 9 字段缺失同级 error。
    // 先剥 HTML 注释再匹配——骨架尾部注释自身罗列了占位标记清单（填充指引），不剥会把
    // 已填充卡的注释误判成占位残留。
    const contentNoComments = content.replace(/<!--[\s\S]*?-->/g, '')
    const placeholderHits = TASKCARD_PLACEHOLDERS.filter(p => contentNoComments.includes(p.marker))
    if (placeholderHits.length > 0) {
      errors.push(
        (fsRule.data.messagePlaceholder || '${id}: task 卡仍是未填充的生成骨架')
          .replaceAll('${id}', taskId || file)
          .replaceAll('${fields}', placeholderHits.map(p => p.field).join('、'))
      )
    }

    // 6. acceptance best-effort 字段 grep（D-05 软约束，warning 不阻断）
    // 从 acceptance 文本提取 snake_case/camelCase 标识符，grep allowed_paths 指向的源文件；
    // 找不到 → warning（给 LLM 审查提线索，不阻断 execute）。宁漏不噪，三道降噪门：
    // ① 停用词（格式名词/TaskCard 字段名，ACCEPT_IDENT_STOPWORDS）；
    // ② design.md 已声明的标识符跳过——本次计划新增的字段/函数此刻不在源码里是正常的；
    // ③ 正则天然避开命令（无 _ 或大写）/路径（无 /）/中文；glob allowed_path / 目录 /
    //    不存在文件一律跳过，且至少读到一个源文件才比对（防全读不到 → 全标识符误报）。
    if (projectRoot && hasAcceptance && allowedPaths.length > 0) {
      let acceptanceText = ''
      // 复用步骤 0b 的 fmParse（2026-09-20-taskcard-yaml-hardgate）：不再重复 jsYaml.load；
      // 坏卡已被 0b 阻断，此处 ok=false 仅防御性跳过 best-effort（0 告警不误拦）
      if (fmParse.ok && fmParse.fm) {
        if (typeof fmParse.fm.acceptance === 'string') acceptanceText = fmParse.fm.acceptance
        else if (Array.isArray(fmParse.fm.acceptance)) acceptanceText = fmParse.fm.acceptance.join('\n')
      }
      if (acceptanceText) {
        const IDENT_RE = /(?<![A-Za-z])[a-z]+(?:_[a-z]+)+|(?<![A-Za-z])[a-z]+(?:[A-Z][a-z]+)+/g
        const idents = [...new Set(acceptanceText.match(IDENT_RE) || [])]
        if (idents.length > 0) {
          const readableFiles = []
          for (const ap of allowedPaths) {
            if (ap.includes('*')) continue // glob，跳过（best-effort，不展开）
            try {
              readableFiles.push(readFileSync(pJoin(projectRoot, ap), 'utf8'))
            } catch {
              // 目录 / 不存在 / 不可读 → 跳过（feasibility 3 已对不存在文件提示 warning）
            }
          }
          // 至少读到一个源文件才比对，避免「全没读到 → 全部标识符误报」噪声
          if (readableFiles.length > 0) {
            for (const ident of idents) {
              if (ACCEPT_IDENT_STOPWORDS.has(ident)) continue
              if (designText.includes(ident)) continue // design 已声明 → 本次计划新增，非噪音
              if (!readableFiles.some(c => c.includes(ident))) {
                warnings.push(`${taskId}: acceptance 提到 ${ident} 但 allowed_paths 源文件与 design.md 均未命中`)
              }
            }
          }
        }
      }
    }
  }

  // 4b. depends_on 引用存在性
  for (const [taskId, deps] of depMap) {
    for (const dep of deps) {
      if (!depMap.has(dep)) {
        errors.push(fsRule.data.messageDependsOnMissing.replaceAll('${id}', taskId).replaceAll('${dep}', dep))
      }
    }
  }

  // 5b. depends_on 无环（topoSortWaves 已含循环检测）
  const { error: topoError } = topoSortWaves(depMap)
  if (topoError) {
    errors.push(topoError)
  }

  // 7. task id 连续性
  if (allTaskIds.length > 0) {
    const nums = allTaskIds.map(id => {
      const m = id.match(/task-(\d+)/i)
      return m ? parseInt(m[1], 10) : null
    }).filter(n => n !== null).sort((a, b) => a - b)
    // nums[0]!==1 时跳过 = 兼容旧变更编号不从 1 起（契约同 validatePlanForExecute 检查 3，
    // test/plan-execute-contract.test.mjs Case 10 钉死，勿改）
    if (nums.length > 0 && nums[0] === 1) {
      for (let i = 0; i < nums.length; i++) {
        if (nums[i] !== i + 1) {
          errors.push(getRule('plan.task-id-continuity').failMessage.replaceAll('${expected}', String(i + 1).padStart(2, '0')).replaceAll('${actual}', String(nums[i]).padStart(2, '0')))
          break
        }
      }
    }
  }

  // 9. plan.md 通过 validatePlanForExecute（延迟导入避免循环依赖）
  // 这在 run.js 的 postcheck contract 中已检查，这里不重复

  return { ok: errors.length === 0, errors, warnings }
}

/**
 * taskcard --validate 的 CLI 入口（2026-10-06-verify-friction-fix task-03）：plan 门禁同源规则
 * 的零成本自检面——填卡后、--done 门禁前先跑，把「门禁时一次撞一批」前移成「提交前自检」。
 * 在 validatePlanFeasibility 之上补 target_files 严格形态检查（对账门规则，plan feasibility 不含）。
 * 注意防环：本函数留在 plan-postcheck（其依赖链已有 taskcard-frontmatter/placeholders），
 * taskcard.js 不得反向 import 本模块（taskcard-placeholders.js jsdoc 的 ESM 循环告诫同源）。
 * @param {{ changeDir: string, projectRoot?: string|null }} opts
 * @returns {{ ok: boolean, errors: string[], warnings: string[], files: number }}
 */
export function validateTaskcardsCli({ changeDir, projectRoot = null }) {
  const res = validatePlanFeasibility(changeDir, projectRoot)
  const errors = [...res.errors]
  const warnings = [...res.warnings]
  let files = 0
  try {
    const tasksDir = pJoin(changeDir, 'tasks')
    if (existsSync(tasksDir)) {
      const list = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f)).sort()
      files = list.length
      for (const f of list) {
        const content = _readFileSync(pJoin(tasksDir, f), 'utf8')
        const fmParse = parseTaskFrontmatter(content)
        if (!fmParse.ok) continue // 0b 已报，不双报
        const tf = parseTargetFiles(content)
        if (!tf.missing) {
          const bad = tf.entries.filter(e => e.invalid)
          if (bad.length > 0) {
            const id = (content.match(/^id:\s*(.+)/m)?.[1] || '').trim() || f
            errors.push(`${id}: target_files 形态非法——${bad.map(b => `${b.raw}（${b.invalid}）`).join('；')}`)
          }
        }
        // provides/expects_from 结构校验（坑 taskcard-validate-vs-postcheck-gap，2026-10-10
        // 实证：散文行 `- contract Foo fields [a, b]` 是合法 YAML 字符串数组，--validate 过、
        // 契约解析器静默过滤（无 contract 键即丢）→ plan --done 才报「provider 未声明」。
        // 在填卡自检轮暴露：字符串元素/缺 contract/fields·needs 非数组 = 形态错，给出映射式模板。
        const id2 = (content.match(/^id:\s*(.+)/m)?.[1] || '').trim() || f
        const fm = fmParse.fm || {}
        const _tpl = '映射式：- contract: <名> / fields: [a, b]（expects_from 同构，needs 替 fields）'
        if (Array.isArray(fm.provides)) {
          for (const pe of fm.provides) {
            const bad = typeof pe === 'string'
              || !pe || typeof pe !== 'object'
              || typeof pe.contract !== 'string' || !pe.contract.trim()
              || (pe.fields !== undefined && !Array.isArray(pe.fields))
            if (bad) {
              errors.push(`${id2}: provides 条目形态非法（${typeof pe === 'string' ? `散文行「${pe.slice(0, 40)}」` : '缺 contract 键或 fields 非数组'}）——${_tpl}`)
              break
            }
          }
        } else if (fm.provides !== undefined && fm.provides !== null && typeof fm.provides === 'object') {
          // 映射形态拦截（坑 2026-11-20-taskcard-provides-map-form-silent-then-misleading）：
          // provides 按最自然的契约名→细节映射写（git_submodule_list_rpc: {method,...}）——
          // Array.isArray=false 时上方整段跳过（静默过校验），parseTaskContracts（:401）同口径
          // 返回空列表 → plan --done 报「未声明此契约」与真因完全脱节。此处显性拦。
          const pkeys = Object.keys(fm.provides)
          errors.push(`${id2}: provides 是映射形态（${pkeys.slice(0, 3).join('、')}${pkeys.length > 3 ? ' 等' : ''}）——应为数组：- contract: <名> / fields: [a, b]；契约细节放 YAML 注释（fields 与 needs 做集合包含比对，额外键不读取）`)
        }
        if (fm.expects_from && typeof fm.expects_from === 'object' && !Array.isArray(fm.expects_from)) {
          for (const [prov, contracts] of Object.entries(fm.expects_from)) {
            if (!Array.isArray(contracts)) {
              errors.push(`${id2}: expects_from.${prov} 应为契约数组（映射式：- contract: <名>
  needs: [a, b]）`)
              continue
            }
            for (const ce of contracts) {
              const bad = typeof ce === 'string'
                || !ce || typeof ce !== 'object'
                || typeof ce.contract !== 'string' || !ce.contract.trim()
                || (ce.needs !== undefined && !Array.isArray(ce.needs))
              if (bad) {
                errors.push(`${id2}: expects_from.${prov} 条目形态非法（${typeof ce === 'string' ? `散文行「${ce.slice(0, 40)}」` : '缺 contract 键或 needs 非数组'}）——${_tpl}`)
                break
              }
            }
          }
        }
      }
    }
  } catch {
    // 目录不可读 → 可行性结果原样返回（其 errors/warnings 已如实反映）
  }
  return { ok: errors.length === 0, errors, warnings, files }
}

/**
 * Plan 产物校验：检查 plan.md 和 tasks/ 是否齐全
 * @param {string} changeDir - 变更目录
 * @returns {{ ok: boolean, errors: string[], warnings: string[], planExists: boolean, taskCount: number }}
 */
export function validatePlanArtifacts(changeDir) {
  const errors = []
  const warnings = []

  const planPath = pJoin(changeDir, 'plan.md')
  if (!existsSync(planPath)) {
    return { ok: false, errors: ['plan.md 不存在'], warnings, planExists: false, taskCount: 0 }
  }

  const tasksDir = pJoin(changeDir, 'tasks')
  let taskCount = 0
  if (existsSync(tasksDir)) {
    taskCount = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f)).length
  } else {
    warnings.push('tasks/ 目录不存在（plan_level=none 时可接受）')
  }

  return { ok: true, errors, warnings, planExists: true, taskCount }
}

// ═══════════════════════════════════════════════════════════════
// 执行入口（从 run.js 迁移）
// ═══════════════════════════════════════════════════════════════

/**
 * plan --done 自动生成 module-impact.md 首版（刀②，2026-09-08 轮次经济学）。
 *
 * 文件×模块归属是机械分类（module-map 前缀匹配），此前 plan 审查步 prompt 让 agent 手写
 * 首版——章节标题写变体会被 archive contains_sections 硬拦返工（prompt 自认「agent 只能从
 * gate 报错反推格式」）。改为 --done 时 CLI 用 design 文件变更清单（main 段，代码未写、
 * 无 diff 可取）生成骨架，影响类型列留 <!--TODO--> 由 execute/verify 按实际 diff 回填。
 *
 * 边界：已存在不覆盖；scale=small 豁免（与 stage-contract plan.module-impact.exists 的
 * condition 同判法）；生成失败（无 module-map / 清单为空）不阻断——与旧手写路径行为一致，
 * 由 check 1e 的 validatePlanOutputs 报缺失，agent 按 gate 提示兜底手写。
 *
 * @param {string} changeDir - 变更目录
 * @param {string} cwd - 仓库根
 * @param {string|null} [specRoot] - 规范根（平台模式显式传入）
 * @returns {Promise<{status: 'generated'|'skipped', reason?: string, matchedCount?: number, unmatchedCount?: number}>}
 */
export async function generatePlanModuleImpactFirstVersion(changeDir, cwd, specRoot = null) {
  const designPath = pJoin(changeDir, 'design.md')
  const impactPath = pJoin(changeDir, 'module-impact.md')
  if (!existsSync(designPath)) return { status: 'skipped', reason: 'no-design' }
  if (existsSync(impactPath)) return { status: 'skipped', reason: 'exists' }

  const scale = parseFrontmatterScalar(readFileSync(designPath, 'utf8'), 'scale')
  if (scale === 'small') return { status: 'skipped', reason: 'scale-small' }

  // 声明来源：design 文件变更清单 main 段（跨仓其他段的路径相对各仓根，不入主仓 module-map 归类）
  const { byRepo } = parseDesignCoverageByRepo(designPath)
  const mainFiles = [...(byRepo.get('main') || [])]
  if (mainFiles.length === 0) return { status: 'skipped', reason: 'no-declared-files' }

  const { generateModuleImpactSkeleton } = await import('../module-impact.js')
  const result = generateModuleImpactSkeleton({
    cwd,
    changeName: basename(changeDir),
    specDir: specRoot,
    sourceFiles: mainFiles,
    origin: 'plan --done CLI（design 声明清单 × module-map 前缀匹配）',
  })
  if (!result) return { status: 'skipped', reason: 'no-module-map' }

  writeFileSync(impactPath, result.markdown)
  return { status: 'generated', matchedCount: result.matchedCount, unmatchedCount: result.unmatchedCount }
}

/**
 * Wave 提案验证（2026-09-09-plan-derived FR-01，提案-验证-落盘三段式的验证段）：
 * ①蓝图一致性（validateBlueprintConsistency 经 opts.waves 注入提案分组——读侧注入不改 plan.md）
 * ②逐 Wave allowed_paths 两两交集（topo 只看依赖看不见文件重叠；合并手工安全串行可能收敛出
 * 同 Wave 共享路径冲突——提案必须比它要替换的违规布局更干净才可落盘）。
 * @returns {string[]} 冲突明细（空数组 = 提案干净可写）
 */
function validateWaveProposal(changeDir, waves, repoRegistry = null) {
  const conflicts = []
  try {
    const consistency = validateBlueprintConsistency(changeDir, { repoRegistry, waves })
    for (const e of consistency.errors || []) conflicts.push(`蓝图一致性：${e}`)
  } catch (e) {
    conflicts.push(`蓝图一致性复跑异常：${e?.message || e}`)
  }
  // 逐 Wave allowed_paths 两两交集
  try {
    const tasksDir = pJoin(changeDir, 'tasks')
    if (existsSync(tasksDir)) {
      for (const taskFiles of (waves || [])) {
        const pathsPerTask = []
        for (const tf of taskFiles) {
          const card = readFileSync(pJoin(tasksDir, `${tf}.md`), 'utf8')
          pathsPerTask.push(new Set(parseAllowedPaths(card)))
        }
        for (let i = 0; i < pathsPerTask.length; i++) {
          for (let j = i + 1; j < pathsPerTask.length; j++) {
            const overlap = [...pathsPerTask[i]].filter(x => pathsPerTask[j].has(x))
            if (overlap.length > 0) conflicts.push(`同 Wave ${taskFiles[i]} × ${taskFiles[j]} 共享路径：${overlap.slice(0, 3).join('、')}`)
          }
        }
      }
    }
  } catch { /* 卡片读取失败按无重叠证据 → 冲突留一致性段兜底 */ }
  return conflicts
}

/** plan_level 客观复核阈值单点（2026-09-09-plan-derived FR-03，D-003@v1） */
const PLAN_LEVEL_SIGNALS = { files: 8, modules: 2 }

/**
 * Wave 结构分诊（ql-20260920-010 修复二，对撞三轮 execute 108 分钟串行的收口）：
 * 显式 Wave 排布 vs depends_on 拓扑最小波数的差值判定。判据=**可合并相邻波对**：
 * 相邻 (W_i, W_{i+1}) 之间无依赖边（W_{i+1} 任务不 depends_on W_i 任务）且两波文件面
 * （allowed_paths 并集）无交集 → 合并不破坏任何约束，是纯手工串行化。刻意不用
 * 「波数 ≥5 且平均每波 <2.5」的粗暴启发式——它会误伤真依赖链（task-N 依赖 task-(N-1)
 * 全链波数=N≥5、平均=1，但串行合法必须放行）；可合并对计数对真链恒为 0（拓扑最小波
 * 的每对相邻波间必有依赖边），天然免疫。
 *   - 可合并对 ≥2 → error（伪并行串行链：三轮形态=13 任务 6 波全串行、平均 2.2/波、
 *     Wave 5 单波 30 分钟，并行度归零）；
 *   - 显式波数=拓扑最小（diff=0）且波数 ≥5 → advisory 深链提示（真串行合法放行，
 *     但 depends_on 可能过声明——task-07 只需 task-01 产物却声明依赖 task-06 那种；
 *     阻断归阻断、提示归提示，不混淆）。
 * 文件面交集的相邻对不算可合并（同 Wave 共享文件=双写竞态，分离合法）——与
 * validateWaveProposal 的「卡片读取失败按无重叠证据」同口径，卡片缺/未声明 → 空面。
 * 纯函数（文件面由调用方注入，测试不依赖卡片读盘）。
 * @param {{ existingWaves: string[][], topoWaves: string[][], depMap: Map<string,string[]>, wavePathSets?: (Set<string>|null)[] }} args
 * @returns {{ mergeablePairs: Array<[number,number]>, error: string|null, advisory: string|null }}
 */
export function assessWaveStructure({ existingWaves, topoWaves, depMap, wavePathSets = [] }) {
  const mergeablePairs = []
  for (let i = 0; i + 1 < existingWaves.length; i++) {
    const cur = existingWaves[i]
    const next = existingWaves[i + 1]
    const curSet = new Set(cur)
    const hasDepEdge = next.some(t => (depMap.get(t) || []).some(d => curSet.has(d)))
    if (hasDepEdge) continue
    const a = wavePathSets[i] || new Set()
    const b = wavePathSets[i + 1] || new Set()
    let overlap = false
    for (const p of a) { if (b.has(p)) { overlap = true; break } }
    if (overlap) continue
    mergeablePairs.push([i, i + 1])
  }
  let error = null
  let advisory = null
  if (mergeablePairs.length >= 2) {
    const detail = mergeablePairs.map(([a, b]) => `Wave ${b + 1} 可并入 Wave ${a + 1}`).join('、')
    error = `planPostcheck: Wave 伪并行串行链——${detail}（相邻波间无 depends_on 依赖边且文件面无交集，合并不破坏任何约束），手工排布比依赖拓扑多出 ${mergeablePairs.length} 段纯串行化：同层无依赖的波必须合并（execute 按 Wave 串行推进，碎片化波=并行度归零）；或回 tasks 卡核对 depends_on 是否过声明。sillyspec plan-adopt-waves --change <变更名> 可按 depends_on 拓扑一键重排（重排后同波文件面有交集会被拒绝，需手工拆分）`
  } else if (existingWaves.length >= 5 && existingWaves.length === topoWaves.length) {
    advisory = `Wave 链深 ${existingWaves.length}（与 depends_on 拓扑最小一致，串行合法放行）——若任务间实际没有这么强的依赖，回 tasks 卡核对 depends_on 是否过声明（如 task-07 只需 task-01 的产物却声明依赖 task-06）；砍掉过声明依赖可提升并行度`
  }
  return { mergeablePairs, error, advisory }
}

// ═══════════════════════════════════════════════════════════════
// 并批 advisory（B-③ / FR-01，2026-09-21-r5-efficiency-batch1 task-01）
// ═══════════════════════════════════════════════════════════════

/** task id 归一补零（`task-1` → `task-01`，与卡片/注册表/Wave 引用口径一致，坑 wave-ref-unpadded 家族） */
function padTaskRef(id) {
  return String(id).trim().replace(/^task-(\d+)$/i, (_, n) => `task-${n.padStart(2, '0')}`)
}

/**
 * 解析并批成员串：`task-01+task-02` / `task-01,task-02` / `01+02`（depends_on 式数字简写）。
 * 混合分隔符（+ ＋ , ， ; ；）通吃；返回补零 id 数组（无法解析的 token 丢弃）。
 */
function parseBatchMemberList(text) {
  if (text == null) return []
  return String(text)
    .split(/[+＋,，;；]/)
    .map(s => s.trim().replace(/['"`]/g, ''))
    .filter(Boolean)
    .map(tok => {
      const m = tok.match(/^(?:task-)?(\d+)$/i)
      return m ? `task-${m[1].padStart(2, '0')}` : null
    })
    .filter(Boolean)
}

/**
 * 解析 plan.md Wave 段任务分组 + 批标注行（行扫描口径同 parseTaskWavesFromPlan /
 * execute.js parseWavesFromPlan：`## Wave N` 进段、非 Wave 标题退出段）。
 *
 * 批标注行两形态（规范形态由 plan.js stepGeneratePlan prompt 钉死）：
 *   ① `> batch: task-01+task-02`——Wave 段内 blockquote 行，**不替代** `- task-XX` 纯 ID
 *      引用行（execute 只按纯 ID 行收任务，批标注行对既有解析器全部惰性——零阻断面）；
 *   ② `- task-01 + task-02（batch）`——列表项多 ID `+` 拼接（agent 即兴写法，语义无歧义宽收）。
 *
 * @param {string} planMdText
 * @returns {Array<{waveNo:number, tasks:string[], groups:string[][], batchIntent:boolean, clean:boolean}>}
 *   tasks       补零任务 id（纯 ID 行 + 旧 checkbox 行兼容收，同既有双正则口径）
 *   groups      批标注解析出的成员组（未与 Wave 任务对账，对账归主函数）
 *   batchIntent 有任何并批意图信号（可解析标注 / 含 batch/并批/同批 字样的存疑行）→ 判定①不再提示
 *   clean       无存疑 task 列表行、无 <2 成员的标注 → 判定②才评估（宁缺勿假）
 */
function parseBatchWavesFromPlanText(planMdText) {
  const waves = []
  let cur = null
  for (const line of String(planMdText || '').replace(/\r\n?/g, '\n').split('\n')) {
    const wm = line.match(/^#+\s*Wave\s+(\d+)/i)
    if (wm) {
      cur = { waveNo: parseInt(wm[1], 10), tasks: [], groups: [], batchIntent: false, clean: true }
      waves.push(cur)
      continue
    }
    if (/^#+\s/.test(line)) { cur = null; continue } // 非 Wave 标题退出当前段（同既有解析守卫）
    if (!cur) continue
    // 批标注形态①：`> batch: task-01+task-02`
    const bm = line.match(/^>\s*batch\s*[:：]\s*(.+)$/i)
    if (bm) {
      cur.batchIntent = true
      const members = parseBatchMemberList(bm[1])
      if (members.length >= 2) cur.groups.push(members)
      else cur.clean = false
      continue
    }
    // 批标注形态②：`- task-01 + task-02（batch）`（多 ID `+` 拼接的列表项）
    const lb = line.match(/^[-*]\s+(task-\d+(?:\s*[+＋]\s*task-\d+)+)\s*(?:[（(]\s*batch\s*[）)])?\s*$/i)
    if (lb) {
      cur.batchIntent = true
      const members = parseBatchMemberList(lb[1])
      if (members.length >= 2) cur.groups.push(members)
      else cur.clean = false
      continue
    }
    // 纯 ID 引用行（新契约）与旧 checkbox 行（同 parseTaskWavesFromPlan 双正则口径）
    const tm = line.match(/^[-*]\s+(?:\[[ x]\]\s*)?(task-\d+)\s*[:：\s]*$/i)
      || line.match(/^[-*]\s*\[[ x]\]\s*(task-\d+)\b/i)
    if (tm) { cur.tasks.push(padTaskRef(tm[1])); continue }
    // 含 task id 但不匹配任何已知形态的列表行 → 并批信息存疑（判定②跳过；含并批字样则
    // 同时视为并批意图挡①）。说明文字等非列表行忽略，不参与任务集合与并批判定。
    if (/^[-*]\s+.*task-\d+/i.test(line)) {
      cur.clean = false
      if (/batch|并批|同批/i.test(line)) cur.batchIntent = true
      continue
    }
  }
  return waves
}

/**
 * 汇总单卡并批判定要件（纯函数，复用本文件既有解析器先例——parseTargetFiles / parseAllowedPaths /
 * parseDependsOn / parseTaskContracts / parseTaskFrontmatter）：
 *   fileSet          文件面（parseTargetFiles 优先；缺失回退 parseAllowedPaths——存量卡兼容；两者皆无 → null 不可判）
 *   deps             depends_on（补零）
 *   expectsProviders expects_from 的 provider 任务集（补零；Wave 内命中 = 契约链）
 *   batchMembers     卡 frontmatter `batch:` 字段成员（数组成员或 `task-01+task-02` 串皆收；<2 成员不供信息）
 *
 * M3（2026-09-21-r5-efficiency-batch2 task-03）起导出：execute.js buildWavePrompt 推荐分组
 * 与本文件 checkBatchAdvisory 共用此 facts 收集（单一实现无二源——导出是复用需要，非新逻辑）。
 */
export function collectCardBatchFacts(content) {
  const text = String(content || '')
  let fileSet = null
  const tf = parseTargetFiles(text)
  if (!tf.missing && tf.entries.length > 0) {
    fileSet = new Set(tf.entries.map(e => e.path))
  } else {
    const ap = parseAllowedPaths(text)
    if (ap.length > 0) fileSet = new Set(ap)
  }
  const deps = parseDependsOn(text).map(padTaskRef)
  const { expectsFrom } = parseTaskContracts(text)
  const expectsProviders = Object.keys(expectsFrom || {}).map(padTaskRef)
  let batchMembers = null
  try {
    const parsed = parseTaskFrontmatter(text)
    if (parsed.ok && parsed.fm && parsed.fm.batch != null) {
      const raw = Array.isArray(parsed.fm.batch) ? parsed.fm.batch : [parsed.fm.batch]
      const uniq = [...new Set(raw.flatMap(v => parseBatchMemberList(String(v))))]
      if (uniq.length >= 2) batchMembers = uniq
    }
  } catch { /* 坏卡不供并批信息（fail-open，advisory 面不抛错） */ }
  return { fileSet, deps, expectsProviders, batchMembers }
}

/**
 * recommendWaveGroups —— M3 PLAN 粒度派发默认化的推荐分组纯函数（FR-03 / D-003@v1，
 * 2026-09-21-r5-efficiency-batch2 task-03）。按第 1 批三条件（allowed_paths/target_files
 * 两两正交 / 组内无 provides-expects_from 契约链（含 depends_on，双向）/ 组 ≤3）贪心预计算
 * 分组；checkBatchAdvisory 判定①文案与 execute.js buildWavePrompt 派发段共用本函数（无二源）。
 *
 * 护栏不变式（与 checkBatchAdvisory 两判定同口径：并批后整 Wave 批数 ≥ min(3, 任务数)）：
 * 并批预算 = n − min(3,n)，每把一个 task 并入已有组消耗 1 预算，预算耗尽后余 task 独立成组；
 * n≤3 时预算为 0 恒全单例（任何并批必违反 min(3,N)=N——推荐不得自触判定②）。
 * files=null（卡缺失/字段全无，正交不可判）→ 恒单例（宁缺勿假）。
 *
 * 确定性：按输入序贪心（先开组后补组、组满 3 或不相容即让位），同输入恒同输出；
 * 非数组输入返回 []（纯机械容错，不 throw）。
 *
 * @param {Array<{id:string, files:Iterable<string>|null, deps?:string[], expectsProviders?:string[]}>} tasks
 *   id 接受未补零形态（内部 padTaskRef 归一）；deps/expectsProviders 缺省视为无链。
 * @returns {string[][]} 全量 partition（含单例组，组内按输入序）——调用方以
 *   groups.some(g => g.length >= 2) 判定有无推荐（无则零注入/零文案）。
 */
export function recommendWaveGroups(tasks) {
  if (!Array.isArray(tasks)) return []
  const list = tasks.map(t => ({
    id: padTaskRef(t?.id ?? ''),
    files: t?.files == null ? null : new Set([...t.files].map(String)),
    deps: new Set((t?.deps || []).map(padTaskRef)),
    expects: new Set((t?.expectsProviders || []).map(padTaskRef)),
  }))
  const n = list.length
  let budget = n - Math.min(3, n) // 并批预算：分组后批数 = n - 已消耗预算 ≥ min(3,n) 恒成立
  const chainBetween = (a, b) =>
    a.deps.has(b.id) || b.deps.has(a.id) || a.expects.has(b.id) || b.expects.has(a.id)
  const filesDisjoint = (a, b) => {
    for (const p of a.files) if (b.files.has(p)) return false
    return true
  }
  const groups = []
  for (const t of list) {
    let placed = false
    if (t.files != null && budget > 0) {
      for (const g of groups) {
        if (g.length >= 3) continue // 帽值：组 ≤3
        if (g.some(m => m.files == null || !filesDisjoint(m, t) || chainBetween(m, t))) continue
        g.push(t)
        budget -= 1
        placed = true
        break
      }
    }
    if (!placed) groups.push([t])
  }
  return groups.map(g => g.map(t => t.id))
}

/**
 * checkBatchAdvisory —— plan 并批默认的 postcheck 机械提醒（B-③ / FR-01，warning 级 advisory）。
 *
 * 两判定（同口径不变式：并批后整 Wave 批数 ≥ min(3, 该 Wave 任务数)）：
 *   ① batch_orthogonal_unbundled：Wave 任务两两文件正交（无共享 target_files——缺失回退
 *      allowed_paths 判、无 Wave 内 depends_on 链、无 Wave 内 expects_from 契约链）且无任何
 *      并批信号（plan.md 批标注行 / task 卡 batch 字段）→ 提示默认并批（2–4 任务/批）。
 *      阈值 N≥4：N≤3 时任何并批都违反护栏 min(3,N)=N（未并批已是唯一合规形态），提示只会
 *      制造 ①↔② 打架的 nag 环；B-③ 实证收益场景（R4-S-F）为 5 任务级。
 *   ② wave_inflight_below_floor：有**可解析且无冲突**的并批信息，批数（多成员组数 + 未分组
 *      单任务数）< min(3, 任务数) → 护栏缺口提示（墙钟回退风险，warning 可显式接受）。
 *      解析不出 / 组间冲突 / 越界（成员不在本 Wave）→ 跳过（宁缺勿假，绝不猜批数）。
 *
 * @param {object} opts
 * @param {string} opts.tasksMdText tasks.md 注册表文本（任务唯一真相——声明集非空时过滤 Wave
 *   段里未声明的陈旧引用，防虚增任务数扰动两判定；空/无声明则不过滤）
 * @param {string} opts.planMdText  plan.md 文本（Wave 段分组 + 批标注行）
 * @param {object|Map<string,string>} [opts.taskCards] taskId → 卡片全文（Record 或 Map 皆收）
 * @returns {Array<{level:'warning', code:'batch_orthogonal_unbundled'|'wave_inflight_below_floor', message:string}>}
 *   恒为数组（0..n 条，单次调用多 Wave 可各出一条）；调用方只准并入 warnings 通道——
 *   红线：绝不进 errors（门禁阻断语义零变化）。
 */
export function checkBatchAdvisory({ tasksMdText, planMdText, taskCards } = {}) {
  const advisories = []
  const waves = parseBatchWavesFromPlanText(planMdText)
  if (waves.length === 0) return advisories

  // 注册表过滤（2026-08-20-task-truth-unify：tasks.md 是任务唯一真相）
  const declared = new Set()
  for (const line of String(tasksMdText || '').replace(/\r\n?/g, '\n').split('\n')) {
    const m = line.match(/^[-*]\s*\[[ xX]\]\s*(task-\d+)\b/i)
    if (m) declared.add(padTaskRef(m[1]))
  }

  const cards = new Map()
  const cardEntries = taskCards instanceof Map
    ? [...taskCards.entries()]
    : (taskCards && typeof taskCards === 'object' ? Object.entries(taskCards) : [])
  for (const [id, content] of cardEntries) cards.set(padTaskRef(id), collectCardBatchFacts(content))

  for (const w of waves) {
    const waveTasks = [...new Set(w.tasks)].filter(t => declared.size === 0 || declared.has(t))
    const n = waveTasks.length
    if (n < 2) continue
    const waveSet = new Set(waveTasks)

    // ── 并批信息对账：plan 批标注 × 卡 batch 字段 → 组。越界（成员不在本 Wave——跨 Wave /
    //    幻觉引用）或组间冲突（同任务进两组）→ 本 Wave ②跳过（宁缺勿假）；此时必有并批
    //    意图信号（组来自批标注行或卡 batch 字段），①也不再提示。──
    let conflicted = false
    const rawGroups = []
    const seenKeys = new Set()
    const pushGroup = (members) => {
      const key = [...members].sort().join('+')
      if (seenKeys.has(key)) return // 同组多卡重复声明 / 双源同组 → 去重
      seenKeys.add(key)
      rawGroups.push(members)
    }
    for (const members of w.groups) {
      if (members.some(m => !waveSet.has(m))) { conflicted = true; continue }
      pushGroup(members)
    }
    let cardBatchIntent = false
    for (const t of waveTasks) {
      const c = cards.get(t)
      if (!c || !c.batchMembers) continue
      cardBatchIntent = true
      if (c.batchMembers.some(m => !waveSet.has(m))) { conflicted = true; continue }
      pushGroup(c.batchMembers)
    }
    const owner = new Set()
    let overlap = false
    for (const g of rawGroups) {
      for (const t of g) {
        if (owner.has(t)) { overlap = true; break }
        owner.add(t)
      }
      if (overlap) break
    }
    if (conflicted || overlap) continue

    const batchIntent = w.batchIntent || cardBatchIntent
    const batchCount = rawGroups.length + (n - owner.size)
    const floor = Math.min(3, n)

    // ── 判定①：文件正交但全未并批 ──
    if (!batchIntent && n >= 4) {
      const facts = waveTasks.map(t => cards.get(t) || null)
      const knowable = facts.every(f => f && f.fileSet)
      const chainFree = facts.every(f => f
        && !f.deps.some(d => waveSet.has(d))
        && !f.expectsProviders.some(p => waveSet.has(p)))
      let fileDisjoint = true
      if (knowable && chainFree) {
        outer:
        for (let i = 0; i < facts.length; i++) {
          for (let j = i + 1; j < facts.length; j++) {
            for (const p of facts[i].fileSet) {
              if (facts[j].fileSet.has(p)) { fileDisjoint = false; break outer }
            }
          }
        }
      }
      if (knowable && chainFree && fileDisjoint) {
        // M3（batch2 task-03）：判定①附推荐分组清单——同一纯函数 recommendWaveGroups
        // 无二源（该分支内任务两两正交无链，分组差异只来自帽值与批数护栏预算）。
        const recGroups = recommendWaveGroups(waveTasks.map((t, i) => ({
          id: t,
          files: facts[i].fileSet,
          deps: facts[i].deps,
          expectsProviders: facts[i].expectsProviders,
        })))
        const recLine = recGroups.some(g => g.length >= 2)
          ? `；CLI 预计算推荐分组：${recGroups.map(g => `[${g.join(',')}]`).join(' / ')}`
          : ''
        advisories.push({
          level: 'warning',
          code: 'batch_orthogonal_unbundled',
          message: `Wave ${w.waveNo} 内 ${n} 个任务文件两两正交（无共享 target_files、无 depends_on / provides-expects_from 契约链）` +
            `但全部未并批——默认并批可摊平 execute 扇出的重复上下文重建（B-③）：2–4 任务/批，` +
            `Wave 段内加批标注行（如 "> batch: task-01+task-02"，不替代 - task-XX 纯 ID 引用行），` +
            `并批后整 Wave 批数保持 ≥ min(3, ${n})${recLine}`,
        })
      }
    }

    // ── 判定②：批数护栏缺口（解析不出并批信息时跳过——宁缺勿假）──
    if (batchIntent && w.clean && rawGroups.length > 0 && batchCount < floor) {
      advisories.push({
        level: 'warning',
        code: 'wave_inflight_below_floor',
        message: `Wave ${w.waveNo} 并批后批数 ${batchCount} < min(3, ${n})（该 Wave 任务数）——` +
          `在飞子代理数低于护栏下限，有墙钟回退风险；建议拆为 ≥ ${floor} 批（如 5 任务 → 2+2+1 三批而非 3+2 两批）。` +
          `护栏为 warning 提示可显式接受：S-F 型小任务（token 优先于墙钟）可保持现批并在 plan.md 注明接受`,
      })
    }
  }
  return advisories
}

/**
 * plan_level 第二把尺子（不接管，仅 warning）：design 文件清单数 / 模块跨度 / task 数
 * 与声明档位比对。fail-open（design/map 读取失败 → null 零输出）。
 * @returns {string|null} warning 文案
 */
async function reviewPlanLevelSignal(changeDir, planLevel) {
  try {
    const designPath = pJoin(changeDir, 'design.md')
    if (!existsSync(designPath) || !planLevel) return null
    const { byRepo } = parseDesignCoverageByRepo(designPath)
    const fileList = [...(byRepo.get('main') || [])]
    // 模块跨度：module-map 前缀命中去重（未命中文件不计——防新模块假信号）。
    // map 来源 = parseModuleMapPaths（module-impact.js 同款扫描 docs/<p>/modules/_module-map.yaml，
    // 免 project 名——loadModuleMap(specRoot, null) 会因第二参 null 短路恒返 null，勿用）。
    let moduleIds = new Set()
    try {
      const { parseModuleMapPaths } = await import('../module-impact.js')
      const specRoot = pJoin(changeDir, '..', '..')
      let mapText = null
      try {
        for (const d of readdirSync(pJoin(specRoot, 'docs'), { withFileTypes: true })) {
          if (!d.isDirectory()) continue
          const cand = pJoin(specRoot, 'docs', d.name, 'modules', '_module-map.yaml')
          if (existsSync(cand)) { mapText = readFileSync(cand, 'utf8'); break }
        }
      } catch { /* 无 docs/ → 只用文件数信号 */ }
      if (mapText) {
        const prefixMap = parseModuleMapPaths(mapText)
        for (const f of fileList) {
          const hit = deriveModuleIdFor(f, prefixMap)
          if (hit) moduleIds.add(hit)
        }
      }
    } catch { /* map 不可得 → 只用文件数信号 */ }
    const tasksDir = pJoin(changeDir, 'tasks')
    const taskCount = existsSync(tasksDir) ? readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f)).length : 0
    const big = fileList.length > PLAN_LEVEL_SIGNALS.files || moduleIds.size > PLAN_LEVEL_SIGNALS.modules
    const small = fileList.length <= 2 && moduleIds.size <= 1
    if (planLevel !== 'full' && big) {
      return `plan_level 声明 ${planLevel} 但客观规模信号偏大（design 清单 ${fileList.length} 文件 / ${moduleIds.size} 模块 / ${taskCount} task）——若确属轻量请在 plan.md 附一行理由，否则建议 full（tier=independent 独立审查）`
    }
    if (planLevel === 'full' && small && taskCount <= 2) {
      return `plan_level 声明 full 但信号偏小（${fileList.length} 文件 / ${moduleIds.size} 模块）——可考虑降档 light/none 省审查仪式（advisory）`
    }
    return null
  } catch { return null }
}
function deriveModuleIdFor(filePath, mapYaml) {
  const posix = String(filePath).replace(/\\/g, '/')
  for (const [id, paths] of mapYaml) {
    for (const p of paths) {
      if (p.endsWith('/') ? posix.startsWith(p) : (posix === p || posix.startsWith(p + '/'))) return id
    }
  }
  return null
}

/**
 * Plan postcheck 主函数：Wave 重排 + 一致性校验 + 产物确认
 *
 * @param {{ cwd: string, specRoot?: string, resolveChangeDir: Function, progress?: object }} context
 * @throws {Error} 校验失败时抛出
 */
/**
 * Wave 形态错误自动重排判定（2026-10-07-wave-auto-adopt-review-dedup task-01）：postmortem
 * （provider-model-list）实测 Wave 返工链三轮——同 Wave 冲突/伪并行串行链都是 adopt-waves
 * 机械可解的形态，却要 agent 撞 postcheck 后按文案找命令。此处错误全为 Wave 形态类时自动
 * 跑 plan-adopt-waves 重排并整体复跑 postcheck（预算 1 次，防环）；逃生键 local.yaml
 * plan.auto_adopt_waves: false（缺省 true）。混有非 Wave 类错误不自动重排（行为=现状）——
 * 重排会掩盖真实问题的上下文。
 */
const WAVE_SHAPE_ERROR_RE = /被 Wave \d+ 内 \d+ 个 task 修改|伪并行串行链|Wave 依赖方向违规/
function allWaveShapeErrors(errors) {
  const list = Array.isArray(errors) ? errors : []
  return list.length > 0 && list.every(e => WAVE_SHAPE_ERROR_RE.test(String(e)))
}
function autoAdoptWavesEnabled(specDir) {
  try {
    const p = pJoin(specDir, 'local.yaml')
    if (!existsSync(p)) return true
    const doc = jsYaml.load(_readFileSync(p, 'utf8'))
    return !(doc && doc.plan && doc.plan.auto_adopt_waves === false)
  } catch { return true }
}
async function tryAutoAdoptWaves(errors, changeDir, specDir, budget) {
  if (budget <= 0) return false
  if (!allWaveShapeErrors(errors)) return false
  if (!autoAdoptWavesEnabled(specDir)) return false
  const { adoptPlanWaves } = await import('../plan-adopt-waves.js')
  const res = adoptPlanWaves({ changeDir })
  if (!res || !res.ok) {
    console.warn(`  ⚠️ Wave 自动拓扑重排未成（${res && res.error ? res.error : '未知原因'}）——按原报错处理（手工出口：sillyspec plan-adopt-waves --change <变更名>）`)
    return false
  }
  console.log(`\n🔀 检测到 Wave 形态问题——已自动按 depends_on 拓扑重排 plan.md（plan-adopt-waves，任务总表 W 列同步）并整体复跑校验：`)
  return true
}

export async function executePlanPostcheck(context) {
  return executePlanPostcheckRun(context, { autoAdoptBudget: 1 })
}

async function executePlanPostcheckRun(context, { autoAdoptBudget = 0 } = {}) {
  const { cwd, specRoot, resolveChangeDir, progress } = context

  const specDir = specRoot || pJoin(cwd, '.sillyspec')
  const changesDir = pJoin(specDir, 'changes')
  if (!existsSync(changesDir)) {
    console.warn('  ⚠️ 未找到 changes 目录，跳过 postcheck')
    return
  }

  // 找到当前变更目录（progress 由调用方从 SQLite 读取并传入；.runtime/progress.json 已废弃）
  let changeDir = null
  if (progress) {
    changeDir = resolveChangeDir(cwd, progress, specDir)
  }
  if (!changeDir) {
    // 回退：找最新的变更目录
    const dirs = readdirSync(changesDir)
      .filter(d => existsSync(pJoin(changesDir, d, 'plan.md')))
      .sort().reverse()
    if (dirs.length > 0) changeDir = pJoin(changesDir, dirs[0])
  }
  if (!changeDir) {
    console.warn('  ⚠️ 未找到当前变更目录，跳过 postcheck')
    return
  }

  console.log(`  📂 变更目录: ${changeDir}`)

  // ── 报错聚合（坑6③）：七个检查全部跑完后统一输出全部失败项，一轮 --done 暴露全部问题，
  // 不再「失败一个抛一个、修一个冒一个」的迭代盲盒。各检查相互独立（都只读 changeDir 产物），
  // 前置检查失败不使后续检查失真——唯一例外是 tasks/ 目录缺失时后续检查都无意义，仍提前短路。
  const failures = [] // { name, errors, hint }
  const printSectionWarnings = (label, warnings) => {
    if (warnings.length > 0) {
      console.warn(`\n⚠️  ${label}警告（不阻断）：`)
      for (const w of warnings) console.warn(`   - ${w}`)
    }
  }

  // ── local.yaml 预读（跨仓 repos 注册表 + monorepo modules，一次读两用）──
  // repos 喂检查 1 的 allowed_paths 路径口径校验 + repo: 键注册校验；
  // modules 喂检查 1c-b 的命令存在性校验（monorepo 子包感知）。
  const localYamlPath = pJoin(specDir, 'local.yaml')
  let taskModules = null
  let repoRegistry = null
  if (existsSync(localYamlPath)) {
    const localYamlText = _readFileSync(localYamlPath, 'utf8')
    taskModules = parseLocalYamlModules(localYamlText)
    repoRegistry = parseRepoRegistry(localYamlText)
  }
  // 坑 register-repo-specbase-split-brain（读侧对齐）：平台模式下 specDir=平台 spec 根，此处
  // 读 spec 根 local.yaml 的 repos: 而 execute MultiRepoContext 恒读 <cwd>/.sillyspec/local.yaml
  // ——plan gate 看得到注册、execute 启动却 fail-closed（2026-09-15 wp 会话实证）。项目侧
  // local.yaml 存在时以它为 repos: 权威（register-repo 写侧已对齐项目侧）；不存在（纯平台
  // 项目从未建过项目侧文件）维持 spec 根回退，零回归。
  const projectLocalYamlPath = pJoin(cwd, '.sillyspec', 'local.yaml')
  if (existsSync(projectLocalYamlPath)) {
    try {
      repoRegistry = parseRepoRegistry(_readFileSync(projectLocalYamlPath, 'utf8'))
    } catch { /* 项目侧读失败维持 spec 根结果 */ }
  }

  // ── 1. 一致性校验 ──
  const consistency = validateBlueprintConsistency(changeDir, { repoRegistry })
  if (consistency.errors.length > 0) {
    failures.push({ name: '蓝图一致性校验', errors: consistency.errors, hint: '请修复上述问题后重新完成此步骤。' })
  }
  printSectionWarnings('蓝图一致性', consistency.warnings)

  // ── 1b. 可行性校验 ──
  const feasibility = validatePlanFeasibility(changeDir, context.cwd)
  if (feasibility.errors.length > 0) {
    failures.push({ name: 'Plan 可行性校验', errors: feasibility.errors, hint: null })
  }
  printSectionWarnings('Plan 可行性', feasibility.warnings)

  // ── 1c. 跨任务契约校验 ──
  // 对账 consumer.expects_from ↔ provider.provides，拦截「consumer 期望字段
  // 但 provider 未承诺」的契约断裂（避免到 execute/verify 才暴露成 403/500）
  const crossTask = validateCrossTaskContracts(changeDir)
  if (crossTask.errors.length > 0) {
    failures.push({
      name: '跨任务契约校验（consumer 期望的字段未被 provider 承诺）',
      errors: crossTask.errors,
      hint: '修复方式：要么在 provider task 的 provides.fields 补上缺失字段，要么修正 consumer task 的 expects_from.needs（确认依赖是否真实）。',
    })
  }

  // ── 1c-b. TaskCard 命令存在性校验 ──
  // TaskCard verify/implementation 的 `npm|pnpm|yarn run <script>` 必须在 package.json
  // scripts 中存在（monorepo 子包感知——读 local.yaml modules 块定位）。
  // invalid → error 硬阻断，避免 execute 子代理跑死命令（design D-04 / 问题 3）。
  // modules 块可选：无块时仅查根 package.json（与 scan-postcheck 历史行为一致）。
  // local.yaml 已在检查 1 前预读（taskModules），此处直接消费。
  const taskCmds = validateTaskCommands(changeDir, context.cwd, taskModules, repoRegistry)
  if (taskCmds.errors.length > 0) {
    failures.push({
      name: 'TaskCard 命令存在性校验（verify/implementation 的 npm/pnpm/yarn run <script> 不存在）',
      errors: taskCmds.errors,
      hint: '修复方式：要么在 package.json scripts 补上缺失命令（monorepo 注意子包路径），要么修正 TaskCard 的 verify/implementation（确认命令是否真实、是否需 cd 子包）。',
    })
  }

  // ── 1d. design 文件覆盖对账 ──
  // design.md 清单中的每个源码文件必须被某 task 的 allowed_paths 覆盖，
  // 否则 execute 子代理无权改它 → 漏改（典型表现：「页面还是错的」）。
  const coverage = validateDesignFileCoverage(changeDir)
  for (const w of coverage.warnings) console.warn(`\n  ⚠️  ${w}`)
  if (coverage.errors.length > 0) {
    failures.push({ name: 'design.md 文件覆盖对账（清单中的文件未被任何 task 覆盖）', errors: coverage.errors, hint: null })
  }
  if (coverage.designFiles.length > 0 && coverage.uncovered.length === 0) {
    console.log(`  ✅ design.md ${coverage.designFiles.length} 个文件全部被 task allowed_paths 覆盖`)
  }

  // ── 1e-0. module-impact.md 首版 CLI 自动生成（刀②）──
  // 在 1e 契约校验（plan.module-impact.exists）之前生成，使 scale≠small 的变更
  // 天然通过；生成失败不报错（缺失由 1e 统一报，口径不变）。
  const miGen = await generatePlanModuleImpactFirstVersion(changeDir, cwd, specRoot)
  if (miGen.status === 'generated') {
    console.log(`  ✅ module-impact.md 首版已由 CLI 自动生成（归类 ${miGen.matchedCount} 个文件，未匹配 ${miGen.unmatchedCount} 个；影响类型列由 execute/verify 回填）`)
  } else if (miGen.status === 'skipped' && (miGen.reason === 'no-module-map' || miGen.reason === 'no-declared-files')) {
    // 坑 plan-module-impact-autogen-missing（2026-10-14 实证：指引说勿手写等 CLI 生成，
    // 无 module-map/无声明清单时静默 skip → gate 报缺失空转两轮）。非 small 变更在此显式
    // 告知生成前提缺失 + 逃生口径，agent 不再靠 gate 撞墙才知道。
    console.warn(`  ⚠️ module-impact.md 首版未能自动生成（${miGen.reason === 'no-module-map' ? '本仓无 .sillyspec/docs/<项目>/modules/_module-map.yaml 模块图' : 'design.md 文件变更清单 main 段无声明文件'}）——gate 仍要求该文件在场`)
    console.warn('     逃生口径：按 gate 模板手写骨架（章节标题逐字「## 模块影响矩阵」「## 未匹配文件」+「## 更新结果」表骨架 pending，execute/verify 回填），或先跑 sillyspec run scan 建模块图')
  }

  // ── 1e. 阶段完成产物校验（plan stage contract）──
  // plan 完成 gate 还会跑 stage-contract.validatePlanOutputs；为免「postcheck 通过 →
  // stage gate 又报 module-impact 缺失/entry-point-wiring 未覆盖」的修一层撞一层，
  // 在此把 stage contract 的 error/warning 也聚合进本轮输出。
  const { validatePlanOutputs } = await import('../stage-contract.js')
  if (typeof validatePlanOutputs === 'function') {
    const contract = validatePlanOutputs(context.cwd, basename(changeDir), { specRoot })
    if (contract.errors.length > 0) {
      failures.push({
        name: 'plan 阶段产物契约校验（stage-contract validatePlanOutputs）',
        errors: contract.errors,
        hint: '修复方式：补缺失产物（如 module-impact.md）、在 design.md 明示不改理由、或修正 task allowed_paths 覆盖 design.md 提及的入口文件。',
      })
    }
    if (contract.warnings.length > 0) {
      for (const w of contract.warnings) {
        console.warn(`\n  ⚠️  ${w}`)
      }
    }
  }

  // ── 1f. task 卡 target_files 声明核验（P3a Wave 1）──
  // 对账意图声明的 plan 期机器核验：幻觉路径 / 非法格式 → error 硬拦（消灭「计划动不存在
  // 文件」的幻觉出口）；存量卡缺字段仅每变更一条汇总 WARNING（X-13，不阻断零红门禁）。
  // 核验通过 = task-04 verify 对账的声明侧可信（对账 import parseTargetFiles 同源解析）。
  // 追加在既有 6 项之后，不触碰其语义与顺序；本检查同样独立、只读 changeDir 产物。
  const targetFiles = validateTargetFiles(changeDir, context.cwd)
  if (targetFiles.errors.length > 0) {
    failures.push({
      name: 'task 卡 target_files 声明核验（幻觉路径/非法格式）',
      errors: targetFiles.errors,
      hint: '修复方式：核对仓库真实路径——已存在文件裸写、新建文件加 NEW: 前缀；每条须为仓根相对的精确文件路径（禁 glob/目录前缀/引号/绝对路径）。',
    })
  }
  printSectionWarnings('target_files 声明', targetFiles.warnings)

  // ── 1g. plan_level 客观复核（第二把尺子，warning 不阻断——2026-09-09-plan-derived FR-03）──
  try {
    const planFm = readFileSync(pJoin(changeDir, 'plan.md'), 'utf8').match(/^plan_level:\s*(\w+)/m)
    if (planFm) {
      const levelWarn = await reviewPlanLevelSignal(changeDir, planFm[1])
      if (levelWarn) console.warn(`
  ⚠️  ${levelWarn}`)
    }
  } catch { /* fail-open */ }

  // ── 1h. 并批 advisory（B-③ / FR-01，warning 不阻断——R5 效率批 task-01）──
  // 正交未并批提示 + 批数护栏提示，只进 warnings 输出通道（printSectionWarnings 先例），
  // 绝不进 failures/errors——红线：门禁阻断语义零变化。fail-open：读取/解析异常整体跳过。
  try {
    const batchAdvPlanPath = pJoin(changeDir, 'plan.md')
    if (existsSync(batchAdvPlanPath)) {
      const batchAdvTasksMdPath = pJoin(changeDir, 'tasks.md')
      const batchAdvTasksDir = pJoin(changeDir, 'tasks')
      const batchAdvCards = {}
      if (existsSync(batchAdvTasksDir)) {
        for (const f of readdirSync(batchAdvTasksDir).filter(f => /^task-\d+\.md$/.test(f))) {
          const cardContent = readFileSync(pJoin(batchAdvTasksDir, f), 'utf8')
          const cardId = parseTaskId(cardContent, f)
          if (cardId) batchAdvCards[cardId] = cardContent
        }
      }
      const batchAdvisories = checkBatchAdvisory({
        tasksMdText: existsSync(batchAdvTasksMdPath) ? readFileSync(batchAdvTasksMdPath, 'utf8') : '',
        planMdText: readFileSync(batchAdvPlanPath, 'utf8'),
        taskCards: batchAdvCards,
      })
      printSectionWarnings('并批', batchAdvisories.map(a => `[${a.code}] ${a.message}`))
    }
  } catch { /* fail-open：advisory 面任何异常不阻断 */ }

  // ── 聚合输出：一轮 --done 暴露全部失败项（坑6③）──
  if (failures.length > 0) {
    // Wave 形态自动重排判定（task-01）：唯一失败组是蓝图一致性且错误全为 Wave 形态 → 自动
    // adopt-waves 重排并整体复跑一次（预算 1）。挂统一收口点而非 consistency 单点：混有
    // feasibility/coverage 等其他类错误时不重排（重排会掩盖真实问题上下文，实测 WA4 形态）。
    if (failures.length === 1 && failures[0].name === '蓝图一致性校验') {
      if (await tryAutoAdoptWaves(failures[0].errors, changeDir, specDir, autoAdoptBudget)) {
        return executePlanPostcheckRun(context, { autoAdoptBudget: 0 })
      }
    }
    console.error(`\n❌ plan postcheck 失败（${failures.length} 类问题，已全部列出——一次修复后重跑，无需逐个迭代）：`)
    for (const f of failures) {
      console.error(`\n   【${f.name}】`)
      for (const err of f.errors) console.error(`   - ${err}`)
      if (f.hint) console.error(`   ${f.hint}`)
    }
    throw new Error(`planPostcheck: ${failures.length} 组校验失败（${failures.map(f => f.name).join('；')}）`)
  }

  // ── 2. Wave 重排 ──
  const tasksDir = pJoin(changeDir, 'tasks')
  if (existsSync(tasksDir)) {
    const taskFiles = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f))
    const depMap = collectTaskDepMap(tasksDir)

    const { waves, error: topoError } = topoSortWaves(depMap)
    if (topoError) {
      console.error(`\n❌ Wave 重排失败: ${topoError}`)
      throw new Error('planPostcheck: ' + topoError)
    }

    console.log('\n  📊 Wave 分组（基于 depends_on 拓扑排序）：')
    waves.forEach((wave, i) => {
      console.log(`     Wave ${i + 1}: ${wave.join(', ')}`)
    })

    // 比较 plan.md 现有 Wave 分组 + 依赖方向硬校验（坑 wave-dep-direction-unchecked，
    // 2026-08-24 用户反馈二期：主控手排 Wave 与拓扑比对只警告不阻断，而真正的正确性违规
    // ——depends_on 落同 Wave / 后置 Wave——此前完全没有校验）
    if (taskFiles.length > 0) {
      const planPath = pJoin(changeDir, 'plan.md')
      if (existsSync(planPath)) {
        const planContent = readFileSync(planPath, 'utf8')
        if (/##\s*Wave\s+\d/i.test(planContent)) {
          const existingWaves = []
          const lines = planContent.split('\n')
          let currentWaveTasks = null
          for (const line of lines) {
            const wm = line.match(/^#+\s*Wave\s+(\d+)/i)
            if (wm) {
              if (currentWaveTasks) existingWaves.push(currentWaveTasks)
              currentWaveTasks = []
              continue
            }
            // 非 Wave 标题行（## 自检 等）退出当前 Wave 段，避免自检 checkbox
            // 被混入 task 列表导致 Wave 结构比对误判。
            if (/^#+\s/.test(line)) {
              if (currentWaveTasks) existingWaves.push(currentWaveTasks)
              currentWaveTasks = null
              continue
            }
            // 2026-08-20-task-truth-unify：Wave 段下纯 ID 引用行（- task-NN）；旧 checkbox 行同收。
            // 编号补零对齐卡片口径（坑 wave-ref-unpadded，同 parseTaskWavesFromPlan）
            const tm = line.match(/^[-*]\s+(?:\[[ x]\]\s*)?task-(\d+)\s*[:：\s]*$/i)
              || line.match(/^[-*]\s*\[[ x]\]\s*task-(\d+)/i)
            if (tm && currentWaveTasks) {
              currentWaveTasks.push(`task-${String(tm[1]).padStart(2, '0')}`)
            }
          }
          if (currentWaveTasks) existingWaves.push(currentWaveTasks)

          // ── 依赖方向硬校验 ──
          // Wave 契约（execute.js Wave 要点 1）：同一 Wave 的子代理强制并行；有依赖的 task
          // 必须落在其依赖的后置 Wave。同 Wave / 后置 Wave 引用都是正确性违规（并行破坏依赖
          // / 顺序颠倒），硬拦；仅分组数差异（手工过度串行化）合法，保留下方 warning。
          const waveOf = new Map()
          existingWaves.forEach((ws, i) => { for (const t of ws) waveOf.set(t, i) })
          const directionViolations = []
          for (const [taskId, deps] of depMap) {
            const w = waveOf.get(taskId)
            if (w === undefined) continue // 卡片未列入任何 Wave → 由 validatePlanForExecute 覆盖校验兜底
            for (const dep of deps) {
              const dw = waveOf.get(dep)
              if (dw === undefined) continue // 依赖不存在的 task → feasibility depends_on 引用校验兜底
              if (dw === w) directionViolations.push(`${taskId} depends_on ${dep}，但两者同在 Wave ${w + 1}（同 Wave 强制并行，依赖被破坏）`)
              else if (dw > w) directionViolations.push(`${taskId} depends_on ${dep}，但 ${dep} 在后置 Wave ${dw + 1}（顺序颠倒）`)
            }
          }
          if (directionViolations.length > 0) {
            // ── 2026-09-09-plan-derived FR-01：违规自动修复（提案-验证-落盘三段式）──
            // 拓扑布局方向必然合法 → 产提案（不落盘）→ 双验证（蓝图一致性含 repoRegistry +
            // 逐 Wave allowed_paths 两两交集——topo 只看依赖看不见文件重叠）→ 干净才写。
            // 不干净保留手排原文照旧 throw（真冲突需人裁决：拆 Wave 或补 depends_on）。
            // 提案任何异常回落原 throw 路径（零新阻断面）。
            try {
              const { adoptPlanWaves } = await import('../plan-adopt-waves.js')
              const proposal = adoptPlanWaves({ changeDir, mode: 'proposal' })
              const conflicts = validateWaveProposal(changeDir, proposal.waves, repoRegistry)
              if (proposal.ok && proposal.rewritten && conflicts.length === 0) {
                writeFileSync(planPath, proposal.planMdDraft, 'utf8')
                console.log(`\n  🔧 Wave 依赖方向违规已按 depends_on 拓扑自动修复（${directionViolations.length} 处违规 → ${proposal.waves.length} 段重排，W 列同步 ${proposal.tableRowsUpdated} 行）：`)
                for (const v of directionViolations) console.log(`     · ${v}`)
                console.log('     提案验证通过（蓝图一致性 + 同 Wave 文件面无交集）；原文未被采纳的手工分组已按拓扑归一')
              } else {
                console.error(`\n❌ Wave 依赖方向违规（${directionViolations.length} 处），拓扑提案不可自动采纳（${!proposal.ok ? proposal.error : conflicts.length > 0 ? '同 Wave 文件面重叠' : '提案与现状等价'}）：`)
                for (const v of directionViolations) console.error(`   ${v}`)
                if (conflicts.length > 0) for (const c of conflicts) console.error(`   · 提案冲突：${c}`)
                console.error('   解法：把共享文件的任务拆到不同 Wave，或补 depends_on 使拓扑合法；sillyspec plan-adopt-waves 可预览拓扑分组')
                throw new Error('planPostcheck: Wave 依赖方向违规（depends_on 同 Wave / 后置 Wave）——' + directionViolations.join('；'))
              }
            } catch (e) {
              if (e && e.message && e.message.startsWith('planPostcheck:')) throw e
              // 提案链路异常 → 回落原硬拦（零新阻断面）
              console.error(`\n❌ Wave 依赖方向违规（${directionViolations.length} 处，自动修复提案链路异常：${e?.message || e}）：`)
              for (const v of directionViolations) console.error(`   ${v}`)
              console.error('   解法：sillyspec plan-adopt-waves --change <变更名> 一键按 depends_on 拓扑重排 plan.md Wave 段，或手动调整分组')
              throw new Error('planPostcheck: Wave 依赖方向违规（depends_on 同 Wave / 后置 Wave）——' + directionViolations.join('；'))
            }
          }

          const sameStructure = waves.length === existingWaves.length &&
            waves.every((w, i) => {
              const a = [...w].sort().join(',')
              const b = [...(existingWaves[i] || [])].sort().join(',')
              return a === b
            })

          if (sameStructure) {
            console.log('  ✅ Wave 分组与拓扑排序一致，无需更新 plan.md')
          }
          // 结构不一致但方向合法（手工保守串行）→ 静默放行（2026-09-09-plan-derived：
          // 合法安全模式消每轮提示噪音；手动对齐出口保留 sillyspec plan-adopt-waves）

          // ── 伪并行串行链守卫（ql-20260920-010 修复二）──
          // 「静默放行」被三轮对撞实证穿透：plan 把 13 任务手排 6 波全串行（方向合法）→
          // execute 108 分钟并行度归零。静默放行只对「保守但收敛」的排布安全，对碎片化
          // 串行链是漏门——此处按可合并相邻波对分诊（见 assessWaveStructure）：≥2 可合并
          // → 硬拦；深链（diff=0 且波数≥5）→ advisory 提示核 depends_on，不阻断。
          const wavePathSets = existingWaves.map(ws => {
            const s = new Set()
            for (const t of ws) {
              try {
                for (const p of parseAllowedPaths(readFileSync(pJoin(tasksDir, `${t}.md`), 'utf8'))) s.add(p)
              } catch { /* 卡片缺失/读失败按空面（同 validateWaveProposal 口径） */ }
            }
            return s
          })
          const structure = assessWaveStructure({ existingWaves, topoWaves: waves, depMap, wavePathSets })
          if (structure.advisory) console.warn(`  ⚠️ ${structure.advisory}`)
          if (structure.error) {
            // 伪并行碎片自动重排（task-01）：mergeable 对 ≥2 是 adopt-waves 的标准解
            if (await tryAutoAdoptWaves([structure.error], changeDir, specDir, autoAdoptBudget)) {
              return executePlanPostcheckRun(context, { autoAdoptBudget: 0 })
            }
            console.error(`\n❌ ${structure.error}`)
            throw new Error(structure.error)
          }
        }
      }
    }
  }

  // ── 3. 产物确认 ──
  const artifacts = validatePlanArtifacts(changeDir)
  if (!artifacts.ok) {
    for (const err of artifacts.errors) console.error(`❌ ${err}`)
    throw new Error('planPostcheck: artifact validation failed')
  }
  console.log('\n  ✅ plan.md 存在')

  if (artifacts.taskCount > 0) {
    console.log(`  ✅ tasks/ 目录有 ${artifacts.taskCount} 个 TaskCard 文件`)
  }

  console.log('\n  ✅ Plan postcheck 完成')
}
