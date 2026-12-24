import { readFileSync, existsSync } from 'fs'
import { join } from 'node:path'

/**
 * 路径项归一化：去反引号、去行内括号注释（`src/foo.js (新增)` / `src/foo.js（说明）`）、
 * 统一为正斜杠、去首尾空白与尾部斜杠。
 * design 清单 cell 与 task allowed_paths 共用此归一化（两处写法都可能带注释/反引号）。
 * 尾斜杠剥离即目录语义丢失点（2026-12-24-micro-scope-delivery-governance D-004@v2 注记）：
 * `src/` 经本函数成 `src`——pathMatches 的双向无尾斜杠前缀分支（:89）对目录条目本就匹配
 * （既有绿测试 test/design-coverage.test.mjs:101），故 pathMatches 不改；声明面 dirty 门 /
 * 升档 out_of_scope 用 scopeEntryMatches（pathMatches 去 glob）承接两种写法。
 * @param {string} raw
 * @returns {string}
 */
export function normalizePath(raw) {
  if (!raw) return ''
  return raw
    .replace(/`/g, '')
    .replace(/\s*（[^）]*）\s*$/, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    // 未闭合尾括号残片兜底剥除（2026-10-13-declared-paren-strip：冒号剥等上游截断产生的
    // 「路径黏连（交付」形态——闭合剥救不回，缺陷档案 flow-diff-declared-face-paren-pollution）
    .replace(/\s*[（(][^）)]*$/, '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .trim()
}

/**
 * 组合路径单元格拆分（坑 design-combined-cell-mismatch，2026-08-22 实证："router.py + service.py"
 * 一行两文件整体当单路径，字面匹配对账不过）。拆分符：+ 、 ／ | ; ；——每 token 独立校验
 * （looksLikePath 不过的丢弃，防自由文本混入）；无分隔符返回单元素数组（零变化）。
 * 不含空白要求（"a.py+b.py" 与 "a.py + b.py" 都拆）。
 * @param {string} cell 路径单元格（normalizePath 后）
 * @returns {string[]}
 */
function splitCombinedPaths(cell) {
  const raw = String(cell || '').trim()
  if (!raw) return []
  const tokens = raw.split(/\s*[+|；;、]\s*|／/).map(t => t.trim()).filter(Boolean)
  const valid = tokens.filter(t => !isPlaceholder(t) && looksLikePath(t) && !t.startsWith('.sillyspec/'))
  return valid.length > 0 ? valid : (looksLikePath(raw) ? [raw] : [])
}

/**
 * glob → 正则：双星（globstar）跨零或多段目录（含零段，bash 语义）、
 * 单星 → 单段（[^/]*）、问号 → 单字符（[^/]），其余转义。
 * pattern 不含通配符时返回 false（调用方先用完全相等判断）。
 * 不支持字符类（design/allowed_paths 实际不写，遇方括号按字面转义）。
 * @param {string} str
 * @param {string} pattern
 * @returns {boolean}
 */
export function globMatch(str, pattern) {
  if (!/[*?]/.test(pattern)) return false
  let re = '^'
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        // ** 跨零或多段：吞掉紧随的 /，输出 (?:.*/)? 让 src/**/a.js 也能匹配 src/a.js
        if (pattern[i + 2] === '/') { re += '(?:.*/)?'; i += 2 }
        else { re += '.*'; i++ }
      } else {
        re += '[^/]*'
      }
    } else if (ch === '?') {
      re += '[^/]'
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  re += '$'
  try { return new RegExp(re).test(str) } catch { return false }
}

/**
 * 声明面条目 → 叶子文件路径匹配（2026-12-24-micro-scope-delivery-governance D-004@v2，匹配语义
 * 矩阵单点）：pathMatches 去 glob——精确相等 ∪ 尾斜杠目录前缀（`src/`）∪ 无尾斜杠目录前缀
 * （`src` 匹配 `src/a.js`；file 恒为叶子路径，与 pathMatches :89 双向判定等价）。
 * 独立归一：仅反斜杠→正斜杠、首尾空白、剥 `NEW:`、尾斜杠归一为单个——**不复用 normalizePath**
 * （其会剥尾斜杠吞掉目录条目语义并剥括号注记；升档回填 design 清单 `src/` 经其剥成 `src` 后
 * 由无尾斜杠分支承接，目录语义跨升档保留）。glob 字符不参与（D-004@v2：glob 不入 dirty 门 /
 * 升档 out_of_scope；isDeclared 仍走 pathMatches 认 glob——分叉保留）。根目录条目 `/` 不匹配（保守）。
 * 消费点：collectFreezeFiles.inFace / detectPatchDrift / deliveryFaceAnchoredAfter / 夹带 advisory /
 * own 优先 / foreign 排除 / ownership 声明标志 / risk-recheck 清单外信号 / hunk 归属门 / 评审包分类 /
 * evaluateMicroEscalation out_of_scope。
 * @param {string} file 仓根相对叶子文件路径
 * @param {string} entry 声明面条目（design 清单 cell / micro_anchor.scope 条目）
 * @returns {boolean}
 */
export function scopeEntryMatches(file, entry) {
  const f = String(file || '').replace(/\\/g, '/').trim()
  const e = String(entry || '').replace(/\\/g, '/').trim().replace(/^NEW:/, '').replace(/\/+$/, '/')
  if (!f || !e || e === '/') return false
  if (e.endsWith('/')) return f.startsWith(e)
  return f === e || f.startsWith(e + '/')
}

/**
 * 声明面单一源（2026-12-24-micro-scope-delivery-governance D-001@v1 / FR-01）：design「文件变更清单」
 * ∪ `micro_anchor.scope`（仅 `st.mode === 'micro'` 且 scope 为非空数组）。flow done 全部声明面消费点
 * （预检 / 权威门冻结面 / dirty 门 / 漂移 / 锚定 / 夹带 advisory / scopeAudit / design 自证 / 评审包）
 * 统一经本函数取面——此前各自直解析 design.md，micro 下恒空集 → collectFreezeFiles fail-closed 把
 * 范围外 dirty 全算缺口。升档后 mode 已删 → scope 不再并入（design 清单已按 scope 回填，D-004@v2）。
 * - `paths`：剥 NEW:、正斜杠归一、滤 `.sillyspec/`（keepSillyspecDocs=true 保留 `.sillyspec/docs/`）
 *   ——与原七处消费点自解析 `parseFileChangeListDetailed(...).map(...).filter(...)` 口径逐字相等（U01 钉死）；
 *   scope 条目保留尾斜杠目录语义，追加在 design 条目之后（剥尾斜杠键去重）
 * - `detailed:true` 时 `entries`：design 条目原样（含 NEW: / operation / incidental / repo，
 *   keepSillyspecDocs / repoKeys 透传）∪ scope 条目 `{ path, operation:null, incidental:false, repo:null }`
 * - `sources`：'design' | 'micro_anchor' 子集（design 清单解析出任意条目即含 design）
 * @param {{ changeDir: string, st?: object|null, keepSillyspecDocs?: boolean, repoKeys?: string[]|null, detailed?: boolean }} args
 * @returns {{ paths: string[], entries?: Array<object>, sources: string[] }}
 */
export function resolveDeclaredDeliveryFace({ changeDir, st = null, keepSillyspecDocs = false, repoKeys = null, detailed = false } = {}) {
  const designEntries = changeDir
    ? parseFileChangeListDetailed(join(changeDir, 'design.md'), { keepSillyspecDocs, repoKeys })
    : []
  const normEntry = (p) => String(p || '').replace(/\\/g, '/').trim().replace(/^NEW:/, '')
  const keepPath = (p) => Boolean(p) && (!p.startsWith('.sillyspec/') || (keepSillyspecDocs && p.startsWith('.sillyspec/docs/')))
  const paths = designEntries.map((e) => normEntry(e.path)).filter(keepPath)
  const scopeRaw = (st && st.mode === 'micro' && st.micro_anchor && Array.isArray(st.micro_anchor.scope))
    ? st.micro_anchor.scope
    : []
  const scopePaths = scopeRaw.map(normEntry).filter((p) => keepPath(p) && p !== '/')
  const seen = new Set(paths.map((p) => p.replace(/\/+$/, '')))
  const scopeAdded = []
  for (const p of scopePaths) {
    const key = p.replace(/\/+$/, '')
    if (seen.has(key)) continue
    seen.add(key)
    paths.push(p)
    scopeAdded.push(p)
  }
  const sources = [...(designEntries.length > 0 ? ['design'] : []), ...(scopeRaw.length > 0 ? ['micro_anchor'] : [])]
  const entries = detailed
    ? [...designEntries, ...scopeAdded.map((p) => ({ path: p, operation: null, incidental: false, repo: null }))]
    : undefined
  return { paths, entries, sources }
}

/**
 * 双向容差匹配：design 清单文件 vs task allowed_paths（或脏文件 vs 清单）。
 * 命中条件（任一）：完全相等 / 目录前缀包含（双向）/ glob 通配（双向）。
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function pathMatches(a, b) {
  // 坑 platform-sync-progress-rollback-and-db-corruption 坑3：NEW: 前缀（待建文件标记）在
  // 「比对」语义下剥除对齐——design 清单带 NEW: 的待建文件 vs task allowed_paths 裸路径 /
  // 主仓脏文件，比的是目标文件而非「新建意图」，剥后两道门禁（brainstorm 幻觉核验要求加
  // NEW: / plan 覆盖对账按裸路径匹配）不再互斥。仅在比对处剥：存在性核验（design-facts
  // 的 NEW: 豁免）不走本函数、仍见原文前缀；target_files 解析器（plan-postcheck）本就剥。
  a = normalizePath(a).replace(/^NEW:/, '')
  b = normalizePath(b).replace(/^NEW:/, '')
  if (!a || !b) return false
  if (a === b) return true
  if (a.startsWith(b + '/') || b.startsWith(a + '/')) return true
  if (globMatch(a, b) || globMatch(b, a)) return true
  return false
}

/**
 * 「文件变更清单」章节标题同义词（与 src/stage-contract.js 的识别集对齐，
 * 避免两个校验器对「有没有清单」给出矛盾结论）。
 * 容忍可选编号前缀（`## 6. 文件变更清单` / `## 6) 文件变更清单`）——
 * brainstorm Step11 模板鼓励 design 章节带编号，编号前缀不应让 plan-postcheck 解析失败。
 *
 * 标题层级 1～6 级均识别（2026-11-28-design-file-list-h1-heading）：此前只认 2～3 级，
 * design 写一级 `# 文件变更清单` 时整节静默为空，flow done 报交付文件未归因（跨仓实证）。
 * 捕获组 1 = 标题级别（用于节边界判定）。
 */
const FILE_LIST_SECTION_RE = /^(#{1,6})\s*(?:\d+[.)]\s*)?(文件变更清单|变更文件清单|文件清单|File Changes|Files to Change)/im

/**
 * exclude 子标题词集：「不修改/暂缓/保留」类 —— 其下路径从清单移除，不强制 task 覆盖。
 * 用排除集而非白名单：容忍「改动/变更/涉及」等近义 include 写法。
 */
const EXCLUDE_SUBSECTION_RE = /不修改|不变|保留|无变更|未变更|不改动|暂不|暂缓|暂定|待定|后续|未改|无需|不涉及/

/**
 * operation 词→归一化标签。design 清单「操作」列 cell 与分类列表子标题共用。
 * 用途：verify 删除探针对账——声明「新增/修改」却整文件删除 = 高风险信号。
 */
const OP_KEYWORDS = [
  { re: /^(新增|新建|创建|添加|add|new|create)$/i, op: '新增' },
  { re: /^(修改|更新|调整|改动|变更|重写|modify|update|change)$/i, op: '修改' },
  { re: /^(删除|移除|去掉|remove|delete|drop)$/i, op: '删除' },
  { re: /^(重命名|改名|rename|move)$/i, op: '重命名' },
]
function classifyOperation(raw) {
  if (!raw) return null
  const hit = OP_KEYWORDS.find(k => k.re.test(raw.trim()))
  return hit ? hit.op : null
}

/**
 * 分类列表子标题 → operation（`### 删除文件` → '删除'）。不命中返回 null。
 * ⚠️ 调用方必须先判 EXCLUDE_SUBSECTION_RE：「### 不修改文件」含「修改」二字，
 *    会被此处误匹配为「修改」——exclude 永远优先，命中 exclude 不跑 OP 映射。
 */
const OP_SUBSECTION_RE = [
  { re: /新增|新建|创建/, op: '新增' },
  { re: /修改|更新|改动|重写/, op: '修改' },
  { re: /删除|移除|去掉/, op: '删除' },
  { re: /重命名|改名/, op: '重命名' },
]
function classifySubsectionOp(title) {
  const hit = OP_SUBSECTION_RE.find(k => k.re.test(title))
  return hit ? hit.op : null
}

/** 表头列定位：cell 整体匹配操作类列名（与 isPathHeaderCell 对偶，用于定位 operation 列） */
function isOperationHeaderCell(c) {
  return /^(操作|类型|变更类型|改动类型|变更|operation|type|action|op)$/i.test(c)
}

function isPlaceholder(p) {
  return !p || p === '—' || p === '-' || /^(n\/?a|无|none|-+)$/i.test(p)
}

/** 表头列定位：cell 整体匹配路径类词 */
function isPathHeaderCell(c) {
  return /^(文件路径|文件名|文件|路径|filepath|filename|file\s*path|path)$/i.test(c)
}

/**
 * 路径合理性兜底：合法路径必含目录分隔 `/` 或扩展名点；
 * 两者皆无时仅保留纯 ASCII 单词 token（Dockerfile / Makefile / LICENSE 这类无扩展名文件名），
 * 丢弃含空格/中文的脏描述（如 design 表格第二列误写的「frontend 组件测试」「后端逻辑」）。
 * 防止把自由文本当路径计入 fileCount，虚高 review-tier 分级（误推 independent）。
 */
function looksLikePath(p) {
  if (!p) return false
  if (p.includes('/') || p.includes('.')) return true
  return /^[\w@-]+$/.test(p)
}

/**
 * 「顺带修复」标记：design §6 清单里标注的、不属本次变更 task 边界但合规修的预存债文件
 * （CLAUDE.md 规则20 鼓励）。assess 的 allowed_paths 校验对 incidental 文件豁免（坑
 * worktree-execute-apply-friction 坑1/4）。标记载体：表格「说明」列写「顺带修复：xxx」，
 * 或路径 cell / 列表项的括号注释「（顺带修复）」。
 */
const INCIDENTAL_RE = /顺带修复|附带修复|顺带|drive-?by|incidental/i

/**
 * 「<repo-key> 仓变更」段头识别（单一源——2026-10-13-h2-repo-heading-parse 起定义在
 * change-list.js 并导出；原 stages/plan-postcheck.js 模块内常量上移，plan-postcheck 改
 * import 同一符号）。段头为 h2/h3：h3 子段形态由本文件消费（currentRepo 设置器），
 * h2 形态在生态中是既定约定（brainstorm 厚道模板教学、plan-postcheck 覆盖对账
 * parseDesignCoverageByRepo、design-facts/docs-check 存在性核验、评审清单四处按此解析）。
 * 容忍可选编号前缀、（…）备注后缀（全/半角括号）与尾随空白/冒号；捕获组 1 = repo-key
 * （限字母数字._-）；key 是否在注册表由调用方 fail-closed 校验。
 */
export const REPO_SECTION_HEADER_RE = /^#{2,3}\s+(?:\d+[.)]\s*)?([A-Za-z0-9_.\-]+)\s*仓变更(?:\s*[（(][^（）()]*[)）])?\s*[:：]?\s*$/

/**
 * 从清单子段标题 / 路径前缀解析跨仓 repoKey（scope-audit-cross-repo-blindness 改进点 2，
 * 2026-09-15）：多仓变更 design 清单按「main 仓 / sub-xxx / spdemo」分段书写，主仓跑
 * scope-audit 时这些条目不是主仓路径，须识别出来标注「跨仓（本表不含）」而非恒「计划未动」。
 *
 * 两种书写形态：
 *   ① 子段标题含注册 repoKey（`### sub-grid-security`、`### sub-grid-security 新增文件`、
 *      `### spdemo 仓`）——标题 token 化后含 key，或以 key 开头且带「仓/仓库」后缀；
 *   ② 路径 cell 显式前缀 `cross-repo:<repo-key>:`（_module-map.yaml 同款约定）。
 * 只认调用方传入的注册表 repoKeys（local.yaml repos 段）——未注册的 key 不剥前缀不标仓，
 * fail-closed 防把普通路径误判跨仓。repoKeys 缺省 null → 全部按主仓解析（零回归）。
 */
function detectRepoFromSubsection(title, repoKeys) {
  if (!Array.isArray(repoKeys) || repoKeys.length === 0) return null
  const tokens = String(title || '').split(/[\s（）()：:，,、/\\]+/)
  for (const k of repoKeys) {
    if (tokens.includes(k)) return k
    if (new RegExp(`^${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s*仓|\\s*仓库)$`).test(String(title || '').trim())) return k
  }
  return null
}

/** `cross-repo:<key>:` 前缀拆分（key 须在注册表内）；无前缀/未注册 → null */
function splitCrossRepoPrefix(rawPath, repoKeys) {
  if (!Array.isArray(repoKeys) || repoKeys.length === 0) return null
  const m = String(rawPath || '').match(/^cross-repo:([A-Za-z0-9_.\-]+):(.*)$/)
  if (!m) return null
  if (!repoKeys.includes(m[1])) return null
  return { repo: m[1], path: m[2].trim() }
}

/**
 * 从 design.md 解析文件变更清单（含 incidental 标记）。兼容两种真实写法：
 *   ① 表格：`| 操作 | 文件路径 | 说明 |`（brainstorm 模板默认）
 *   ② 分类列表：`### 新增文件` / `### 修改文件` / `### 不修改文件` 下的 `- path`
 * 表头列顺序自适应（定位「文件/路径/file/path」列，列顺序写反时不会把操作名当路径）；
 * 忽略 `.sillyspec/`（keepSillyspecDocs=true 时保留 `.sillyspec/docs/`）与占位符（`—`/`-`/`N/A`/`无`）；「不修改/暂缓」子段下的路径会被排除；
 * CRLF 容错。incidental 嗅探：表格非路径列（说明列）+ 路径 cell 原始值（剥注释前的括号内容）+ 列表项原文。
 * repoKeys 传入时识别跨仓子段 / `cross-repo:` 前缀（detectRepoFromSubsection），命中的条目
 * repo 字段携带 repoKey（默认 null = 主仓）——scope-audit 计划侧跨仓标注的数据源。
 *
 * 内核函数：parseFileChangeList（Set 包装，向后兼容）与 parseFileChangeListDetailed 共用，
 * 单一真相源，避免两处各自重写清单解析漂移。
 * @param {string} designMdPath - design.md 文件路径
 * @param {{ keepSillyspecDocs?: boolean, repoKeys?: string[]|null, audit?: { unparsed: Array<{ line: number, tokens: string[] }> } }} [opts]
 *   - audit（2026-12-18-master-integration-reliability D-021@v1）：传入时收集「被解析器丢弃但含路径样 token」
 *     的行（无表头表格首行 / 编号列表 / 散文行 / 列表项正文不构成路径等），供零交付证据 fail-closed
 *     （解析失败 ≠ 合法空清单）；tokens 仅保留最终未进入清单的路径样 token，正常清单恒空。
 * @returns {Array<{ path: string, operation: string|null, incidental: boolean, repo: string|null }>}（顺序按首次出现，exclude 子段移除）
 */
function _parseFileListDetailed(designMdPath, { keepSillyspecDocs = false, repoKeys = null, audit = null } = {}) {
  if (!designMdPath || !existsSync(designMdPath)) return []

  const section = readFileListSection(designMdPath)
  if (!section) return []
  const lines = section.lines

  // 审计收集器（D-021@v1）：suspect 行先记全部路径样 token，收尾再剔除最终已入清单者
  const suspect = []
  // 显式空声明散文行（r4 独立审查 P2-2）：行首「无/N/A/none/不涉及」（可带代码/源码/文件/交付与改动/变更
  // 后缀）且其后只出现目录样 token（如 `src/`）——契约允许的「显式无」形态，不审计
  const EXPLICIT_NONE_LINE_RE = /^\s*(?:>\s*)?(?:[-*•]\s*)?(?:[（(]\s*)?(?:无(?:代码|源码|文件|交付)?(?:改动|变更|交付|文件)?|n\/?a|none|不涉及)(?=[）)]|[，,。.：:\s（(]|$)/i
  const noteSuspect = (lineNo, text) => {
    if (!audit) return
    // HTML 注释段（模板示例行）不是声明，剥除后再审计
    const stripped = String(text || '').replace(/<!--[\s\S]*?-->/g, ' ')
    const toks = stripped.split(/[\s|,，、`"']+/)
      .map((t) => t.replace(/^(NEW|MOD|DEL|REN):/i, '').replace(/^\(+|\)+$/g, ''))
      .filter(Boolean)
      // 证据/设施文件名与 .sillyspec/ 路径不是交付面声明（与 filterDeliverableFiles 同口径），不入审计
      .filter((t) => !/^(close-receipt\.md|change-patch\.json|meta\.json)$/i.test(t) && !t.startsWith('.sillyspec/'))
    // 审计口径比 looksLikePath 更严：须含目录分隔或扩展名点（裸 ASCII 单词如说明列的 x/y 不算——
    // 审计是「疑似声明被丢」的安全网，宁漏报说明文字不误报；裸词路径形态由解析器本身处理）
    const hits = toks.filter((t) => !isPlaceholder(t) && !isPathHeaderCell(t) && !isOperationHeaderCell(t)
      && !/^(新增|修改|删除|重命名|new|modify|update|delete|create|rename)$/i.test(t) && (t.includes('/') || /\.\w+$/.test(t)))
    if (hits.length === 0) return
    if (EXPLICIT_NONE_LINE_RE.test(stripped) && hits.every((t) => t.endsWith('/'))) return
    suspect.push({ line: lineNo, tokens: hits })
  }
  let headerSkipped = false
  let pathColIdx = 1            // 默认第 2 列；解析表头后可重定位
  let opColIdx = -1             // 操作列下标（表头扫描后定位；-1 = 无操作列 → operation=null）
  let listMode = 'include'      // include | exclude（分类列表子段）
  let currentOp = null          // 分类列表子标题推导的 operation（表格模式不用）
  let currentRepo = null        // 分类列表子标题推导的跨仓 repoKey（detectRepoFromSubsection）
  const entries = new Map()     // path -> { path, operation, incidental, repo }（exclude 子段 delete）

  for (const [lineIdx, line] of lines.entries()) {
    const lineNo = lineIdx + 1
    // 「<key> 仓变更」段头（h2/h3，REPO_SECTION_HEADER_RE）：仓分段切换——key 须在注册表内
    // （fail-closed：未注册含 main → 主仓 repo=null，与 detectRepoFromSubsection 同口径）；
    // 段头重置分类子段态（新分段从 include 起、操作类别清空）。
    const repoHdr = line.match(REPO_SECTION_HEADER_RE)
    if (repoHdr) {
      listMode = 'include'
      currentOp = null
      currentRepo = (Array.isArray(repoKeys) && repoKeys.includes(repoHdr[1])) ? repoHdr[1] : null
      continue
    }
    // 分类列表子标题：### 新增文件 / ### 修改文件 / ### 不修改文件 / ### sub-grid-security（跨仓段）
    const subHeader = line.match(/^###\s+(.+?)\s*$/)
    if (subHeader) {
      // ⚠️ EXCLUDE 优先：「### 不修改文件」含「修改」二字，会被 classifySubsectionOp 误匹配。
      //    先判 exclude 词集，命中则 exclude 且 currentOp=null，绝不跑 OP 映射。
      if (EXCLUDE_SUBSECTION_RE.test(subHeader[1])) {
        listMode = 'exclude'
        currentOp = null
        currentRepo = null
      } else {
        listMode = 'include'
        currentOp = classifySubsectionOp(subHeader[1])
        // 跨仓段识别（scope-audit-cross-repo-blindness 改进点 2）：子段标题含注册 repoKey
        // 或以「<key> 仓/仓库」收尾 → 其下条目标 repo；不含 key 的普通操作子段 → 回主仓。
        currentRepo = detectRepoFromSubsection(subHeader[1], repoKeys)
      }
      continue
    }

    // 表格行
    if (line.startsWith('|')) {
      if (/^\|[-:\s|]+\|$/.test(line)) continue // 分隔行
      const cells = line.split('|').slice(1, -1).map(c => c.trim())
      if (cells.length < 2) { noteSuspect(lineNo, cells.join(' ')); continue }

      if (!headerSkipped) {
        headerSkipped = true
        // 表头列定位：找「文件/路径/file/path」列，找不到保持默认第 2 列
        const idx = cells.findIndex(isPathHeaderCell)
        if (idx >= 0) pathColIdx = idx
        // 操作列定位：非路径列里找操作类列名（「操作/类型/operation」），找不到 opColIdx 保持 -1
        const opIdx = cells.findIndex((c, i) => i !== pathColIdx && isOperationHeaderCell(c))
        if (opIdx >= 0) opColIdx = opIdx
        // 无表头表格（首行既无路径列表头也无操作列表头）：首行按表头跳过会丢数据——审计记其路径样
        // token（D-021@v1），零交付证据据此 fail-closed；解析口径本身不变（列定位仍按默认/表头规则）。
        if (idx < 0 && opIdx < 0) noteSuspect(lineNo, cells.join(' '))
        continue
      }

      const filePathRaw = normalizePath(cells[pathColIdx] || '')
      // 跨仓显式前缀（scope-audit-cross-repo-blindness 改进点 2）：`cross-repo:<key>:` 剥前缀
      // 标 repo；无前缀/未注册 key → 按当前子段 repo（缺省主仓 null）
      const crossRepo = splitCrossRepoPrefix(filePathRaw, repoKeys)
      const filePath = crossRepo ? crossRepo.path : filePathRaw
      const entryRepo = crossRepo ? crossRepo.repo : currentRepo
      // 列定位兜底：取到纯操作词（表头未命中且列顺序异常）→ 跳过，避免把「修改」当路径
      // r4 独立审查 B-1：表格数据行因任何原因被丢弃（操作词落路径列/占位/非交付设施路径）时审计整行
      // 非路径列 token——否则「| 修改 | 无 | 另改 src/app.js |」「| src/util.js | — | 漏写操作列 |」等畸形行
      // 被静默丢弃，零交付证据误判合法空交付。已入清单的 token 由收尾剔除，合法行不误报。
      if (/^(新增|修改|删除|重命名|new|modify|update|delete|create|rename)$/i.test(filePath)) { noteSuspect(lineNo, cells.filter((_, i) => i !== pathColIdx).join(' ')); continue }
      if (isPlaceholder(filePath) || (filePath.startsWith('.sillyspec/') && !(keepSillyspecDocs && filePath.startsWith('.sillyspec/docs/')))) { noteSuspect(lineNo, cells.filter((_, i) => i !== pathColIdx).join(' ')); continue }
      if (!looksLikePath(filePath)) { noteSuspect(lineNo, cells.join(' ')); continue } // 脏描述兜底：丢弃非路径自由文本（防虚高 fileCount）
      // operation：操作列 cell 分类（无操作列 → null）
      const operation = opColIdx >= 0 ? classifyOperation(cells[opColIdx] || '') : null
      // incidental：说明列（非路径列的所有 cell）+ 路径 cell 原始值（剥注释前的括号内容）
      const incidental = cells.some((c, i) => i !== pathColIdx && INCIDENTAL_RE.test(c))
        || INCIDENTAL_RE.test(cells[pathColIdx] || '')
      // 组合路径单元格拆分（坑 design-combined-cell-mismatch，2026-08-22 实证：单元格写
      // "router.py + service.py" 一行两文件——整体当单路径字面匹配对账不过，逼文档写法服务
      // 校验器）。拆分符：+ / ／ / | / 、 / ; / ；——每个 token 独立过校验入表；单路径零变化。
      const pathTokens = splitCombinedPaths(filePath)
      if (listMode === 'exclude') {
        // r4 独立审查 P1-2：exclude 子态持续到下一个 ### 子标题，其间出现的表格行（如排除列表后紧接
        // 真实变更表）被整表 delete 且零审计 → 声明了交付却判空交付。表格行落 exclude 一律审计整行。
        noteSuspect(lineNo, cells.join(' '))
        for (const t of pathTokens) entries.delete(t)
        continue
      }
      for (const t of pathTokens) entries.set(t, { path: t, operation, incidental, repo: entryRepo })
      continue
    }

    // 分类列表项：`- path` / `- \`path\``（2026-12-18 D-021@v1：`*` 项目符号同样识别，CommonMark）
    const listItem = line.match(/^\s*[-*]\s+(.+)/)
    if (listItem) {
      // 跨仓显式前缀（改进点 2，同表格分支口径）须先于「路径：描述」剥离判——
      // `cross-repo:<key>:<path>` 的首个冒号在 key 段内，先剥描述会把整条砍成 `cross-repo`。
      const preCross = splitCrossRepoPrefix(normalizePath(listItem[1]), repoKeys)
      let rawItem = listItem[1]
      // NEW:/MOD:/DEL:/REN: 前缀（与表格分支同口径：入表路径保留前缀，validateDesignFileList 据
      // startsWith('NEW:') 豁免存在性核验）——先暂剥让下方括号/冒号/尾注剥离作用于路径本体，入表前
      // 规范化接回（2026-12-18 D-021@v1：此前 `- NEW: src/x.js` 被冒号剥砍成裸 `NEW` 当路径入表，
      // 真实路径整行丢失）。
      const opPrefix = rawItem.match(/^\s*(NEW|MOD|DEL|REN):\s*/i)
      if (opPrefix) rawItem = rawItem.slice(opPrefix[0].length)
      if (!preCross) {
        // 括号注记剥除前置于冒号剥（2026-10-13-declared-paren-strip，缺陷档案实证：注记
        // 「（交付：说明）」的冒号在括号内，冒号剥先跑把行砍成「路径（交付」未闭合残片——
        // 循环剥行尾完整括号组（嵌套/多组）+ 未闭合残片兜底，路径中段括号不动）。
        let _prev
        do {
          _prev = rawItem
          rawItem = rawItem
            .replace(/\s*[（(][^）)]*[）)]\s*$/, '')
            .replace(/\s*[（(][^）)]*$/, '')
        } while (rawItem !== _prev)
        // 坑 brainstorm-gate-agent-unavailable-and-list-path-parse 坑2：列表项「路径：描述」
        // 整行当路径 existsSync 假阴性（文件存在却报幻觉路径）——剥首个中/英冒号及之后描述。
        // 仅列表分支剥、且冒号前段须 looksLikePath：normalizePath 全局剥会毁 Windows 绝对路径
        // （C:\...），列表项是仓根相对路径无盘符，安全。
        const colonIdx = rawItem.search(/[：:]/)
        if (colonIdx > 0) {
          const head = rawItem.slice(0, colonIdx).trim()
          if (looksLikePath(head)) rawItem = head
        }
        // 「路径 ——尾注」同族（坑 thin-flow-freeze-foreign-declared-hijack 建议1，2026-09-25
        // 实测：`- path ——说明` 整行 looksLikePath 不过被丢弃 → 自声明缺失 → 冻结面被他侧
        // 陈旧声明劫持）。同冒号剥的口径：仅列表分支、前段须 looksLikePath（合法路径不含
        // 双 em-dash，误伤面为零）。
        const dashIdx = rawItem.search(/——/)
        if (dashIdx > 0) {
          const head = rawItem.slice(0, dashIdx).trim()
          if (looksLikePath(head)) rawItem = head
        }
      }
      const itemNorm = normalizePath(rawItem)
      const itemCross = preCross || splitCrossRepoPrefix(itemNorm, repoKeys)
      const barePath = itemCross ? itemCross.path : itemNorm
      const filePath = opPrefix && !itemCross ? `${opPrefix[1].toUpperCase()}:${barePath}` : barePath
      const itemRepo = itemCross ? itemCross.repo : currentRepo
      if (isPlaceholder(barePath) || (barePath.startsWith('.sillyspec/') && !(keepSillyspecDocs && barePath.startsWith('.sillyspec/docs/')))) continue
      if (!looksLikePath(barePath)) { noteSuspect(lineNo, listItem[1]); continue } // 脏描述兜底
      const incidental = INCIDENTAL_RE.test(listItem[1])
      if (listMode === 'exclude') { entries.delete(filePath); continue }
      entries.set(filePath, { path: filePath, operation: currentOp, incidental, repo: itemRepo })
      continue
    }

    // 非表格/非列表的散文行：含路径样 token 即记审计（解析器本不消费此类行；零交付证据据此 fail-closed，
    // 防「本轮涉及 src/x.js」之类声明被静默当作空清单）。纯描述文字（无路径样 token）不产生审计项。
    if (line.trim() && listMode !== 'exclude') noteSuspect(lineNo, line)
  }

  // 审计收尾：剔除最终已入清单的路径样 token（含 NEW:/MOD: 前缀形态与裸路径形态）
  if (audit) {
    const registered = new Set(entries.keys())
    for (const k of registered) { const bare = k.replace(/^(NEW|MOD|DEL|REN):/i, ''); if (bare !== k) registered.add(bare) }
    audit.unparsed = suspect
      .map((s) => ({ line: s.line, tokens: s.tokens.filter((t) => !registered.has(t)) }))
      .filter((s) => s.tokens.length > 0)
  }

  return [...entries.values()]
}

/**
 * design.md「文件变更清单」节体切片（单一源，2026-12-18-master-integration-reliability D-021@v1）——
 * 解析器 / detectFileListSectionIssue / 零交付证据审计共用同一节边界，禁止各处自写正则：
 * 标题 1～6 级 + 可选编号前缀；从标题后截到「同级或更高级」下一节（一～三级标题按 `#{1,2}` 截断保持
 * 既有 `^##` 行为，`### 新增文件` 分类子段不误断；四级及以下按同级截断）；「<repo-key> 仓变更」段头
 * 是本节子分段不截断。CRLF 归一为 LF。
 * @param {string} designMdPath - design.md 文件路径
 * @returns {{ headingLevel: number, headingLine: string, lines: string[] } | null} 无节/文件不存在返回 null
 */
export function readFileListSection(designMdPath) {
  if (!designMdPath || !existsSync(designMdPath)) return null
  const content = readFileSync(designMdPath, 'utf8').replace(/\r\n/g, '\n')
  const allHeads = [...content.matchAll(new RegExp(FILE_LIST_SECTION_RE.source, 'gim'))]
  const sectionMatch = allHeads[0]
  if (!sectionMatch) return null
  const headingLevel = sectionMatch[1].length
  const breakLevel = headingLevel >= 4 ? headingLevel : 2
  const afterSection = content.slice(sectionMatch.index + sectionMatch[0].length)
  const lines = []
  for (const line of afterSection.split('\n')) {
    const h = line.match(/^(#{1,6})\s/)
    if (h && h[1].length <= breakLevel && !REPO_SECTION_HEADER_RE.test(line)) break
    lines.push(line)
  }
  // sectionCount：design 中「文件变更清单」同类标题总数（解析器只读首个节；>1 时零交付证据须 fail-closed，
  // 否则首个「无」节掩盖第二个表格节的交付声明——r4 独立审查 P1-2）
  return { headingLevel, headingLine: sectionMatch[0].trim(), lines, sectionCount: allHeads.length }
}

/**
 * 从 design.md 解析文件变更清单（路径集合，向后兼容）。
 * @param {string} designMdPath - design.md 文件路径
 * @param {string} designMdPath - design.md 文件路径
 * @param {{ keepSillyspecDocs?: boolean, repoKeys?: string[]|null }} [opts] - keepSillyspecDocs=true 时保留 `.sillyspec/docs/`（dogfood 模块文档=交付物，apply gate 需识别；默认 false 跳过全部 .sillyspec/ 保持 fileCount 判档不变）；repoKeys=注册仓 key 清单（local.yaml repos 段）时识别跨仓子段 / `cross-repo:` 前缀
 * @returns {Set<string>} 文件路径集合（相对路径，如 "src/worktree.js"；跨仓前缀已剥）
 */
export function parseFileChangeList(designMdPath, opts) {
  return new Set(_parseFileListDetailed(designMdPath, opts).map(e => e.path))
}

/**
 * 从 design.md 解析文件变更清单（含 operation + incidental 标记）。
 * operation 供 verify 删除探针对账（声明「新增/修改」却整文件删除 = 高风险）；
 * incidental 供 assess allowed_paths 豁免。
 * repo（跨仓标注，scope-audit-cross-repo-blindness 改进点 2）：命中注册跨仓子段标题或
 * `cross-repo:<key>:` 前缀的条目标 repoKey，否则 null（= 主仓）。
 * @param {string} designMdPath - design.md 文件路径
 * @param {{ keepSillyspecDocs?: boolean, repoKeys?: string[]|null, audit?: { unparsed: Array<{ line: number, tokens: string[] }> } }} [opts] - 同 parseFileChangeList；audit（D-021@v1）传入时收集被解析器丢弃但含路径样 token 的行（无表头表格/编号列表/散文行等），供零交付证据 fail-closed
 * @returns {Array<{ path: string, operation: string|null, incidental: boolean, repo: string|null }>}
 */
export function parseFileChangeListDetailed(designMdPath, opts) {
  // micro 极简变更消费者分支（2026-12-21-micro-spec-core）：无 design.md → 返回空集（不抛错）
  if (!designMdPath || !existsSync(designMdPath)) return []
  return _parseFileListDetailed(designMdPath, opts)
}

/**
 * 清单节「在场但解析为空」诊断（2026-11-28-design-file-list-h1-heading）。
 *
 * 供 flow verify-drafts / 批准门提前提示格式问题：design.md 里写了清单节标题，
 * 但 parseFileChangeList 解析不出任何有效路径（表格缺失 / 表头无文件列 / 路径全不合法）。
 * 未写清单节的 design 返回 null（存量变更零影响）。
 *
 * @param {string} designMdPath - design.md 文件路径
 * @returns {{ headingLevel: number, headingLine: string } | null}
 */
export function detectFileListSectionIssue(designMdPath) {
  const section = readFileListSection(designMdPath)
  if (!section) return null
  // keepSillyspecDocs:true（坑 2026-11-29-design-file-list-excludes-sillyspec-docs）：
  // 纯模块文档变更（dogfood 仓交付物在 .sillyspec/docs/**）的清单解析不得走默认过滤
  // ——此前恒空集 → verify-drafts/approve 自查必报「未解析出有效路径」，逼 agent 在清单里
  // 塞一条非 .sillyspec/ 路径绕行。判档过滤（fileCount）与自查口径分离：自查只看清单是否
  // 有合法路径，模块文档路径就是合法交付路径。
  if (parseFileChangeList(designMdPath, { keepSillyspecDocs: true }).size > 0) return null
  return { headingLevel: section.headingLevel, headingLine: section.headingLine }
}
