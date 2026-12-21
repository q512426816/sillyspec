/**
 * docs-check — 文档行号引用校验核心（change: 2026-08-15-docs-check-productize）
 *
 * 从 dogfood 私有测试 test/doc-ref-check.test.mjs 抽离产品化（design D-001~D-008）：
 *   层1 存在性（所有引用必查）：文件存在 + 行号 ≥1 且 ≤ 总行数（范围引用查 end）
 *   层2 关键词断言（keywordAssert 可配，缺省开）：引用所在文档行内的反引号代码符号 token，
 *       断言源文件 [start-2, end+5] 窗口（实现期口径，非对称——文档行号常指向块起始行
 *       而 token 在体首几行）内含任一 token。多候选宽容：裸文件名多命中时任一候选全过即通过。
 *
 * 纯函数（collectDocRefs/looksLikeCodeSymbol/validateRefLines/extractExpectedTokensFromLine）
 * 无 fs 依赖可单测；resolveCandidates/walkGlob/runDocsCheck 是 IO 面。
 * 校验链路只读（不修改任何被校验文件）；applyFixes 是唯一写回面（--fix 显式触发，design §9：
 * 文档非多进程竞争的运行时文件，普通 writeFileSync）；纯 Node 内置模块零依赖（D-008：glob 手写 walker，
 * 仅「目录递归」「目录单层」「字面路径」三形态）；Windows 路径归一化；兼容 CRLF/LF。
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve as pathResolve, relative as pathRelative, sep as pathSep } from 'node:path'
import { execFileSync } from 'node:child_process'
import jsYaml from 'js-yaml'
import { parseModuleMapSimple } from './modules.js'
import { unquoteYamlScalar } from './yaml-scalar-unquote.js'
import { buildDecisionHeaderRegex } from './knowledge-id.js'

// ── HEAD 模式内容解析层（坑 docs-gate-shared-worktree-parallel-block，2026-09-08 实证）──
// pre-push gate 校验的语义对象是「被推送的提交树」，而磁盘工作区混有并行会话的未提交
// 改动——活文档锚点被在途编辑瞬时漂移，任何会话此时推送都被拦（移动靶，5→7 波动实证）。
// --against HEAD 模式：文档与源码内容一律取 HEAD 版本——干净文件磁盘直读（与 HEAD
// 逐字节一致，零额外开销）、脏文件（M/D/R）git show 取 HEAD 内容、未跟踪（??）视为
// 不存在（不随推送走，本就不该校验）。已知边界（接受并留档）：工作区未提交删除的
// tracked 文档不出现在磁盘 doc 枚举里（walkGlob 扫盘）——其 HEAD 版本确属推送树，
// 此边角漏检远轻于移动靶误拦；裸名引用仅命中「工作区已删」源文件时层1 找不到候选。
// 模块级 active reader（set/try/finally restore，quicklog setQuickFileNotes 同款先例）：
// readLines / resolveCandidates / runDocsCheck / collectInvalidDocRefs 的读统一经此层，
// reader 未激活时行为与磁盘直读逐字节等价（既有调用方/单测零感知）。
let _headReader = null
/** 测试与 runDocsCheck 内部使用：激活/恢复 HEAD reader（返回前值供 finally 还原）。 */
export function _setHeadReaderForCheck(reader) {
  const prev = _headReader
  _headReader = reader
  return prev
}

function _rdText(absPath) {
  if (!_headReader) {
    try { return readFileSync(absPath, 'utf8') } catch { return null }
  }
  return _headReader.readText(absPath)
}

function _rdExists(absPath) {
  if (!_headReader) return existsSync(absPath)
  return _headReader.existsAt(absPath)
}

/**
 * 构造 HEAD 模式 reader。非 git 仓 / projectRoot 非 git 根（porcelain 路径相对仓根，
 * 归一失配）/ git 调用失败 → 返回 null（调用方回退磁盘模式并 warn）。
 * git status 只列差异文件：不在 status 里的 tracked 文件 = 干净（磁盘读即 HEAD 读）；
 * ?? 未跟踪 → HEAD 无此文件（existsAt=false, readText=null）；M/D/R → HEAD 仍在
 * （existsAt=true），内容经 git show（带缓存，脏文件数量级 = 并行会话在途编辑数）。
 *
 * 未跟踪目录前缀匹配（2026-11-13 实证）：git status 对整目录未跟踪只输出一条
 * `?? dir/`（尾斜杠、不展开子文件），精确路径匹配会让目录下所有文件误走「干净：
 * 磁盘即 HEAD」分支——pre-push docs gate 因此把进行中变更目录的在途文档失效计入
 * 计数，共享仓推送到处误拦（--against HEAD 形同虚设）。故先收集未跟踪目录前缀，
 * 其下任意文件按「HEAD 无此文件」处理。
 *
 * gitignore 条目（2026-12-17-docs-gate-gitignored-changes-dir-counted）：被忽略的
 * 未跟踪文件/目录不会出现在普通 `git status --porcelain` 中，只有 `--ignored` 才以
 * `!!` 列出（porcelain 目录条目带尾斜杠）——不采集时会被误走「干净：磁盘即 HEAD」
 * 分支而把 `.sillyspec/changes/**` 等忽略文档计入失效。故同批采集 `!!` 条目（目录
 * 记前缀、单文件记精确路径），在普通 status 无记录时按「HEAD 无此文件」处理；已被
 * 跟踪且在忽略目录内的文件仍由普通 status 的 M/D/R 条目覆盖（原判定不变）。
 */
export function createHeadReader(projectRoot, ref = 'HEAD') {
  const root = pathResolve(projectRoot)
  const git = (args) => execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  })
  let toplevel
  try { toplevel = git(['rev-parse', '--show-toplevel']).trim() } catch { return null }
  if (toplevel.split(/[\\/]/).join('/') !== root.split(/[\\/]/).join('/')) return null
  const status = new Map() // rel(正斜杠) → 'M' | 'D' | 'U'
  const ignoredPaths = new Set() // gitignore 未跟踪单文件（精确路径）
  const ignoredDirPrefixes = [] // gitignore 未跟踪目录（porcelain 条目带尾斜杠）
  try {
    for (const line of git(['status', '--porcelain', '--ignored', '--', '.']).split(/\r?\n/)) {
      if (!line) continue
      const code = line.slice(0, 2)
      let p = line.slice(3)
      if (code.includes('R')) p = p.split(' -> ').pop() // 重命名记新路径
      p = p.replace(/^"|"$/g, '')
      if (code === '!!') {
        if (p.endsWith('/')) ignoredDirPrefixes.push(p)
        else ignoredPaths.add(p)
        continue
      }
      const st = code.includes('?') ? 'U' : code.includes('D') ? 'D' : 'M'
      status.set(p, st)
    }
  } catch { return null }
  // 未跟踪目录前缀（porcelain 目录条目带尾斜杠）：其下任意文件 HEAD 均无。
  const untrackedDirPrefixes = [...status.keys()].filter((k) => k.endsWith('/') && status.get(k) === 'U')
  const isUnderUntrackedDir = (rel) => untrackedDirPrefixes.some((d) => rel.startsWith(d))
  const isIgnored = (rel) => ignoredPaths.has(rel) || ignoredDirPrefixes.some((d) => rel.startsWith(d))
  const showCache = new Map()
  const relOf = (abs) => pathRelative(root, pathResolve(abs)).split(pathSep).join('/')
  return {
    ref,
    readText(absPath) {
      const rel = relOf(absPath)
      const st = status.get(rel)
      if (st === undefined && isIgnored(rel)) return null // gitignore 未跟踪：HEAD 无此文件
      if (st === undefined && isUnderUntrackedDir(rel)) return null // 未跟踪目录内：HEAD 无此文件
      if (st === undefined) {
        try { return readFileSync(absPath, 'utf8') } catch { return null } // 干净：磁盘即 HEAD
      }
      if (st === 'U') return null // 未跟踪：HEAD 无此文件
      if (showCache.has(rel)) return showCache.get(rel)
      let text = null
      try { text = git(['show', `${ref}:${rel}`]) } catch { text = null }
      showCache.set(rel, text)
      return text
    },
    existsAt(absPath) {
      const rel = relOf(absPath)
      const st = status.get(rel)
      if (st === undefined && isIgnored(rel)) return false // gitignore 未跟踪 → HEAD 不存在
      if (st === undefined && isUnderUntrackedDir(rel)) return false // 未跟踪目录内 → HEAD 不存在
      if (st === 'U') return false // 未跟踪 → HEAD 不存在
      if (st === 'D' || st === 'M') return true // 工作区删/改 → HEAD 仍在
      return existsSync(absPath)
    },
  }
}

/** 提取 file.js:line / file.js:start-end 引用（反引号包裹与裸文本均命中，全文扫描 D-006）。
 * 扩展名覆盖（archify 借鉴 P1b，2026-09-04）：js/mjs/cjs/ts/tsx/jsx/py/java/go——
 * scan 产物面向任意技术栈项目（如 SillyHub = Python + TypeScript），只认 .js 会让
 * 非 JS 项目的文档引用全部漏检。注意：扩展会让存量文档中此前被忽略的引用新进入核验范围，
 * 而 docs-gate ratchet 只拦增量不吸收增量（基线 0 时新失效必红 gate）——存量失效必须
 * 在同一变更内消化（本仓 2026-09-04 已消化：跨仓 .py 引用改 repo:// 前缀、示例记法改写）。
 * repo:// 前缀（2026-08-20）：跨仓引用显式标记——`repo://<仓库名>/<路径>.js:行`。
 * 不同设备兄弟仓库位置不同，未配映射时默认跳过本地校验（防跨设备误报）；
 * 在本机 .sillyspec/local.yaml 的 docs-check.cross_repo_roots 配
 * `<仓库名>: <本机绝对路径>` 后，走与本地引用完全相同的层1（行号边界）+ 层2（关键词窗口）校验。
 * 正则组：1=仓库名（可选），2=文件，3=start，4=end，5=纯位置锚标记（可选尾 `?`）。
 * 纯位置锚 `file.js:123?`（2026-09-11 用户实证 docs gate 误伤：跨文件引用+反话论述——锚 A
 * 文件而行内反引号 token 全是 B 概念，层 2 必失败，被迫删行号绕开）：`?` 显式声明本锚只做
 * 定位不做关键词断言，层 1（存在性+行界）照校——论述语境锚的一等语法，替代行号化绕开。
 * 文件段展开循环形（D-006，2026-09-08-docs-fix-capability；圆/方并列 2026-09-17-docs-bracket-reanchor）：
 * 普通段可选 + 零或多个「闭合括号段（圆/方同权）+普通段」迭代——Next.js 路由组 (dashboard) 与
 * 动态路由 [id]/[cid] 一等公民（D-001：完整开闭同形括号对并列，[ ] 不进普通段字符类）；markdown
 * 链接 [t](foo.js:12) 的 [t] 匹配方括号段后遇 `(` 截止——后续圆括号段要求 `)` 先于 `:` 闭合、
 * 扩展名组要求 `.` 均失败，回溯放弃 [t] 段回落提取 foo.js:12（与圆括号段同族回落，零回归）；嵌套
 * ((x)) 与 [[x]]/[[...slug]] 内容含 `(`/`[` 不属括号段字符类 → 段不成立，部分提取残段（与旧正则
 * 逐字节一致）。⚠ 不用原子序列 (?:A+|B+)+——经典嵌套量词 ReDoS（Grill 实证 n=30 长 token 73.8s），
 * 展开循环每次迭代必含完整开闭同形括号对 → 划分唯一 → 线性。 */
const REF_RE = /(?:repo:\/\/([A-Za-z0-9_.\-]+)\/)?([A-Za-z0-9_.\-\/]{0,256}(?:(?:\([A-Za-z0-9_.\-\/]{1,256}\)|\[[A-Za-z0-9_.\-\/]{1,256}\])[A-Za-z0-9_.\-\/]{0,256})*\.(?:js|mjs|cjs|ts|tsx|jsx|py|java|go)):(\d+)(?:-(\d+))?(\?)?/g
// 长度帽（2026-11-30-refs-length-cap）：段内量词 {0,256}/{1,256}——字符类含 "." 时无限长 run
// 的逐字符回退是二次方（32k 连续字符实测 1.4s）；帽后每起始位置成本常数，正常路径名远小于帽。

/** 缺省扫描范围：docs/ + .sillyspec/docs/（scan/modules 产物同是文档，失效即该暴露；2026-08-16 用户裁决改缺省，见 doc-consistency-debt.md §八）
 * + .sillyspec/changes/ + .sillyspec/knowledge/（P1-1，noai-ir-roadmap §4：最活跃、最易产生
 * 漂移引用的变更目录与决策库此前零校验——纳入后 verify/archive 收尾的 autoReanchorDocRefs
 * 同时覆盖变更文档（archive/ 路径段与 doc_type: snapshot 双通道豁免不变，归档件不回检）。 */
export const DEFAULT_DOC_PATHS = ['docs/**/*.md', '.sillyspec/docs/**/*.md', '.sillyspec/changes/**/*.md', '.sillyspec/knowledge/**/*.md']

/**
 * 读 local.yaml 的 docs-check 段（best-effort，绝不抛；缺文件/无段 → 全缺省）。
 * @param {string} projectRoot 源码仓根（local.yaml 在 <root>/.sillyspec/local.yaml）
 * @returns {{ paths?: string[], skip: string[], keywordAssert: boolean, crossRepoRoots: Record<string, string> }}
 */
export function readDocsCheckConfig(projectRoot) {
  const fallback = { paths: null, skip: [], keywordAssert: true, crossRepoRoots: {} }
  try {
    const p = join(projectRoot, '.sillyspec', 'local.yaml')
    if (!existsSync(p)) return fallback
    const doc = jsYaml.load(readFileSync(p, 'utf8'))
    if (!doc || typeof doc !== 'object') return fallback
    const dc = doc['docs-check']
    if (!dc || typeof dc !== 'object') return fallback
    const crr = dc['cross_repo_roots']
    return {
      paths: Array.isArray(dc.paths) ? dc.paths.filter(s => typeof s === 'string') : null,
      skip: Array.isArray(dc.skip) ? dc.skip.filter(s => typeof s === 'string') : [],
      keywordAssert: typeof dc.keywordAssert === 'boolean' ? dc.keywordAssert : true,
      // repo://<name> → 本机仓库根（每台设备各自配；local.yaml 是 gitignored，绝对路径不入库）
      crossRepoRoots: crr && typeof crr === 'object' && !Array.isArray(crr)
        ? Object.fromEntries(
            Object.entries(crr).filter(([, v]) => typeof v === 'string' && v.trim() !== ''),
          )
        : {},
    }
  } catch {
    return fallback
  }
}

/** 配置错误（glob 形态不支持等）→ CLI exit 2 */
export class DocsCheckConfigError extends Error {}

/**
 * 符号锚正则（P1-2，noai-ir-roadmap §4）：`file.js::symbol` 形态——校验时解析符号定义行，
 * 天然免疫行号漂移（重锚从「每次代码移动」降为「仅改名时」）。文件段与 REF_RE 同款（含
 * repo:// 跨仓前缀与括号路径组展开；2026-09-17-docs-bracket-reanchor 起圆/方括号段并列
 * 同权——动态路由 app/[lang]/layout.tsx 类路径可符号锚），`::` 后只认 ASCII 标识符（自然语言/
 * 中文括注不触发，QUICKLOG file-notes 的 `path::注` 约定因注解非标识符而天然互斥）。
 * 与 REF_RE 互斥：`::ident` 无数字不匹配行号式；`file.js:12` 无 `::` 不匹配符号式。
 */
const SYMBOL_REF_RE = /(?:repo:\/\/([A-Za-z0-9_.\-]+)\/)?([A-Za-z0-9_.\-\/]{0,256}(?:(?:\([A-Za-z0-9_.\-\/]{1,256}\)|\[[A-Za-z0-9_.\-\/]{1,256}\])[A-Za-z0-9_.\-\/]{0,256})*\.(?:js|mjs|cjs|ts|tsx|jsx|py|java|go))::([A-Za-z_$][A-Za-z0-9_$]*)/g

/**
 * 符号定义行定位（与 classifyFix 的 defRe 同款形态，单一判定口径）：function/const/let/
 * class/def（含 export/async 前缀）后的精确符号名。命中返回 1-based 行号；文件内仅
 * 「使用」未「定义」（import 消费/注释提及）不算命中——符号锚指向定义文件。
 * @param {string[]} lines 源文件行数组
 * @param {string} symbol 符号名（须为合法标识符）
 * @returns {number|null}
 */
export function findSymbolDefLine(lines, symbol) {
  if (!Array.isArray(lines) || !symbol || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(symbol)) return null
  const defRe = new RegExp(`(?:export\\s+)?(?:async\\s+)?(?:function\\*?\\s+|class\\s+|(?:const|let|var)\\s+|def\\s+)${escapeReLocal(symbol)}\\b`)
  for (let i = 0; i < lines.length; i++) {
    if (defRe.test(lines[i])) return i + 1
  }
  return null
}

/**
 * 纯函数：从 markdown 全文提取全部 file:line 引用。
 * @param {string} md 文档全文
 * @returns {Array<{ ref, file, start, end, docLine }>} docLine 为 1-based 文档行号
 */
export function collectDocRefs(md) {
  if (!md || typeof md !== 'string') return []
  // 2026-11-30-docs-refs-linear：按行/token 切分 + 锚定全匹配（回退 token 内 matchAll）——
  // 旧全文正则虽有长度帽，长行每起始位置仍扫常数窗口（2000 锚长行实测秒级）；锚定后单起点
  // O(段长)，只对含 ':' 的 token 做匹配（无冒号不可能成引用）。全形态等价由金标准语料钉住。
  const REF_FULL = new RegExp('^' + REF_RE.source + '$')
  const SYMBOL_FULL = new RegExp('^' + SYMBOL_REF_RE.source + '$')
  const refs = []
  const lines = md.split(/\r?\n/)
  for (let li = 0; li < lines.length; li++) {
    const docLine = li + 1
    for (const raw of lines[li].split(/[ \t\r\f\v`"'<>|（）【】「」《》，。；;、]+/)) {
      if (!raw || !raw.includes(':')) continue
      let m = REF_FULL.exec(raw)
      if (m) {
        refs.push({
          ref: m[0],
          repo: m[1] !== undefined ? m[1] : null,
          file: m[2],
          start: parseInt(m[3], 10),
          end: m[4] !== undefined ? parseInt(m[4], 10) : parseInt(m[3], 10),
          kwSkip: m[5] === '?',
          docLine,
        })
        continue
      }
      m = SYMBOL_FULL.exec(raw)
      if (m) {
        refs.push({
          ref: m[0],
          repo: m[1] !== undefined ? m[1] : null,
          file: m[2],
          symbol: m[3],
          kind: 'symbol',
          start: null,
          end: null,
          docLine,
        })
        continue
      }
      // 回退：token 内嵌引用（markdown 链接 [t](foo.js:12)、相邻引号包夹等）——token 有界，
      // 两次 matchAll 成本受 token 长度约束。
      for (const mm of raw.matchAll(REF_RE)) {
        refs.push({
          ref: mm[0],
          repo: mm[1] !== undefined ? mm[1] : null,
          file: mm[2],
          start: parseInt(mm[3], 10),
          end: mm[4] !== undefined ? parseInt(mm[4], 10) : parseInt(mm[3], 10),
          kwSkip: mm[5] === '?',
          docLine,
        })
      }
      for (const mm of raw.matchAll(SYMBOL_REF_RE)) {
        refs.push({
          ref: mm[0],
          repo: mm[1] !== undefined ? mm[1] : null,
          file: mm[2],
          symbol: mm[3],
          kind: 'symbol',
          start: null,
          end: null,
          docLine,
        })
      }
    }
  }
  return refs
}

/**
 * 豁免判定双通道（FR-3 / D-003，2026-09-08-docs-fix-capability）：
 * ①路径段：POSIX 归一后任一路径段 === archive 或 finished（历史快照/归档文档天然过时）；
 * ②frontmatter：文件头 --- 块内行 `doc_type: snapshot`（机械精确匹配——容忍行内注释与首尾
 * 空白，带引号 doc_type: "snapshot" 不识别，不做 YAML 解析）。
 * 拆两函数：路径段判免 IO（readFileSync 前）；frontmatter 判需文件内容。
 * @param {string} relPath 文档相对路径（POSIX 或 Windows 反斜杠均可）
 * @returns {boolean}
 */
export function isExemptDocPath(relPath) {
  if (typeof relPath !== 'string' || relPath === '') return false
  const segs = relPath.replace(/\\/g, '/').split('/')
  return segs.some(s => s === 'archive' || s === 'finished')
}

/**
 * frontmatter 通道：文件头 --- 块内机械扫描 `doc_type: snapshot` 行。
 * @param {string} mdText 文档全文（已读取）
 * @returns {boolean}
 */
export function isExemptDocFrontmatter(mdText) {
  if (typeof mdText !== 'string' || !mdText.startsWith('---')) return false
  const end = mdText.indexOf('\n---', 3)
  if (end === -1) return false
  const block = mdText.slice(3, end)
  return /^[ \t]*doc_type:[ \t]*snapshot[ \t]*(?:#.*)?$/m.test(block)
}

/**
 * 双通道合并（调用方便利包装）。
 * @param {string} relPath 文档相对路径
 * @param {string} [mdText] 文档全文（路径段命中时可省——调用方先判路径段免 IO）
 * @returns {boolean}
 */
export function isExemptDoc(relPath, mdText) {
  return isExemptDocPath(relPath) || (mdText !== undefined && isExemptDocFrontmatter(mdText))
}

/**
 * 纯函数：判定 token 是否「像代码符号」：首字符字母/_/$，且含大写字母/下划线/点/$ 之一。
 * 纯小写英文单词（local/platform/abort）→ false（自然语言，跳过断言防误报）。
 */
export function looksLikeCodeSymbol(token) {
  if (!/^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(token)) return false
  return /[A-Z_$.]/.test(token)
}

/**
 * 纯函数：层1 行号边界校验。
 * @param {number} totalLines 源文件总行数
 * @param {number} start 1-based 起始行
 * @param {number} end 1-based 结束行（单行引用 = start）
 * @returns {{ ok: boolean, reasons: string[] }}
 */
export function validateRefLines(totalLines, start, end) {
  const reasons = []
  if (start < 1 || start > totalLines) reasons.push(`行号超界（start=${start} > 总行数 ${totalLines}）`)
  if (end < start || end > totalLines) reasons.push(`范围 end=${end} 超界（总行数 ${totalLines}）`)
  return { ok: reasons.length === 0, reasons }
}

/**
 * 纯函数：层2 token 提取——引用所在的文档行内所有反引号 token 中的代码符号。
 * token 归一：①剥函数括号（getDispatchMode()）；②点分名拆段（syncMod.checkApproval → 两段）。
 * 空数组 = 纯位置引用，跳过层2。
 * @param {string} line 引用所在的文档行全文
 * @returns {string[]} token 列表
 */
export function extractExpectedTokensFromLine(line) {
  if (!line || typeof line !== 'string') return []
  const tokens = new Set()
  for (const mm of line.matchAll(/`([^`\n]{1,60})`/g)) {
    const t = mm[1].split('(')[0].trim()
    if (!looksLikeCodeSymbol(t)) continue
    tokens.add(t)
    if (t.includes('.')) {
      for (const seg of t.split('.')) {
        if (looksLikeCodeSymbol(seg)) tokens.add(seg)
      }
    }
  }
  return [...tokens]
}

/** 递归收集 dir 下与 baseName 同名的文件（相对 dir 的 POSIX 路径数组；排除 node_modules/.git）。
 *  treeCache 给定时按 baseName 复用全树扫描结果（N 条裸名引用同一文件免 N 次 walk） */
function findInTree(dir, baseName, rel = '', treeCache = null) {
  if (treeCache && rel === '') {
    const hit = treeCache.get(baseName)
    if (hit) return hit
    const result = findInTree(dir, baseName, '', null)
    treeCache.set(baseName, result)
    return result
  }
  const out = []
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === '.git') continue
    const relPath = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...findInTree(join(dir, e.name), baseName, relPath))
    else if (e.name === baseName) out.push(relPath)
  }
  return out
}

/**
 * 解析引用文件 → 候选绝对路径数组。文档写法三种混用（首跑实证）：
 * ①仓库根相对（src/sync.js / docs/...）→ 直拼；②src/ 内部相对（dispatch/probe.js）→
 * src/ 前缀重试；③裸中缀（backends/sillyhub-mcp.js）→ src/ 树内按路径后缀匹配。
 * 空数组 = 不存在。treeCache（Map basename→findInTree 结果）给定时透传复用全树扫描。
 */
export function resolveCandidates(projectRoot, refFile, treeCache = null) {
  if (refFile.includes('/')) {
    const direct = join(projectRoot, refFile)
    if (_rdExists(direct)) return [direct]
    const inSrc = join(projectRoot, 'src', refFile)
    if (_rdExists(inSrc)) return [inSrc]
    const slash = refFile.lastIndexOf('/')
    const baseName = slash === -1 ? refFile : refFile.slice(slash + 1)
    return findInTree(join(projectRoot, 'src'), baseName, '', treeCache)
      .filter((rel) => ('src/' + rel).endsWith('/' + refFile) || 'src/' + rel === 'src/' + refFile)
      .map((rel) => join(projectRoot, 'src', rel))
      .filter((abs) => _rdExists(abs)) // HEAD 模式：未跟踪源文件不进推送树，不作候选
  }
  return findInTree(join(projectRoot, 'src'), refFile, '', treeCache)
    .map((rel) => join(projectRoot, 'src', rel))
    .filter((abs) => _rdExists(abs))
}

/**
 * 联合核验一组文档的全部 file:line 引用（archify 借鉴，2026-09-04）：
 * 层1（resolveCandidates 可解析 + validateRefLines 行号边界）+ 层2（引用行反引号 token
 * 在源文件 [start-2, end+5] 窗口内命中，窗口与 runDocsCheck 共用 keywordWindowText 单一源）。
 * 任一候选通过即有效。scan-postcheck（scan_doc_ref_invalid）与 workflow ref_exists 检查共用。
 * 与 runDocsCheck 的已知差异：repo:// 跨仓引用一律跳过（不读 cross_repo_roots 映射）；
 * 层2 无条件执行（不读 keywordAssert 配置）——需要降噪时在调用方处理。
 * 单文档不可读（如路径是目录）降级跳过并计入 readFailures，不废整批。
 * @param {string} projectRoot 引用解析锚点（源码项目根）
 * @param {Array<{name: string, absPath: string}>} docEntries 文档标识与绝对路径
 * @returns {{ invalid: Array<{doc: string, ref: string, reason: string}>, totalRefs: number, skippedCrossRepo: number, readFailures: number }}
 */
export function collectInvalidDocRefs(projectRoot, docEntries) {
  const invalid = []
  let totalRefs = 0
  let skippedCrossRepo = 0
  let readFailures = 0
  const treeCache = new Map()
  const linesCache = new Map()
  for (const { name, absPath } of docEntries) {
    let content
    content = _rdText(absPath)
    if (content === null) {
      readFailures++
      continue
    }
    const docLines = content.split(/\r?\n/)
    for (const ref of collectDocRefs(content)) {
      if (ref.repo !== null) { skippedCrossRepo++; continue }
      totalRefs++
      const candidates = resolveCandidates(projectRoot, ref.file, treeCache)
      if (candidates.length === 0) {
        invalid.push({ doc: name, ref: ref.ref, reason: '文件不存在' })
        continue
      }
      const tokens = ref.kwSkip ? [] : extractExpectedTokensFromLine(docLines[ref.docLine - 1] || '')
      const infos = candidates.map(abs => ({ lines: readLines(abs, linesCache) }))
      const ok = infos.some(({ lines }) => {
        if (!lines || lines.length === 0) return false
        if (!validateRefLines(lines.length, ref.start, ref.end).ok) return false
        if (tokens.length === 0) return true // 纯位置引用（行内无可断言符号），只做层1
        return tokens.some(t => keywordWindowText(lines, ref.start, ref.end).includes(t))
      })
      if (!ok) {
        const readable = infos.some(({ lines }) => lines && lines.length > 0)
        const inBounds = readable && infos.some(({ lines }) => lines && validateRefLines(lines.length, ref.start, ref.end).ok)
        const reason = !readable
          ? (infos.some(({ lines }) => lines && lines.length === 0) ? '空文件（无可引用内容）' : '文件不可读')
          : !inBounds ? '行号超界' : '关键词未命中（引用行附近不含所述符号）'
        invalid.push({ doc: name, ref: ref.ref, reason })
      }
    }
  }
  return { invalid, totalRefs, skippedCrossRepo, readFailures }
}

/** 层2 关键词窗口文本（1-based 闭区间 [start-2, end+5]，含端点）。runDocsCheck 与
 *  collectInvalidDocRefs 共用——此前两处手写 slice 相差一行（off-by-one），此函数即窗口单一语义源。 */
function keywordWindowText(lines, start, end) {
  return lines.slice(Math.max(0, start - 3), Math.min(lines.length, end + 5)).join('\n')
}

/** 读文件行数组（CRLF/LF 归一：split(/\r?\n/)，层2 只做子串查找不污染原文）。
 *  尾换行产生的「幻影 N+1 行」剥除（编辑器口径 N 行 = split 后去掉一个尾部空元素）；
 *  空文件返回 []（length 0）——:1 引用按超界判失效，不再因 [''] 假长度通过。
 *  linesCache 给定时按绝对路径复用（同文件被 N 条引用消费免 N 次读盘+split） */
function readLines(absPath, linesCache = null) {
  if (linesCache) {
    if (linesCache.has(absPath)) return linesCache.get(absPath)
    const lines = readLines(absPath)
    linesCache.set(absPath, lines)
    return lines
  }
  try {
    const text = _rdText(absPath)
    if (text === null) return null
    const lines = text.split(/\r?\n/)
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    return lines
  } catch { return null }
}

/** 简单通配匹配（skip 排除用，仅 * 单段） */
function matchSimple(text, pattern) {
  const parts = pattern.split('*')
  let idx = 0
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === '') continue
    const found = text.indexOf(parts[i], idx)
    if (found === -1) return false
    if (i === 0 && found !== 0) return false
    idx = found + parts[i].length
  }
  return true
}

/**
 * glob walker（D-008：手写不引依赖）。仅支持三形态：
 *   - `dir/「递归」*.ext` 递归收集（maxDepth 12 兜底防符号链接环）
 *   - `dir/*.ext` 单层
 *   - 字面路径直传（存在才返回）
 * 其他形态（?、{a,b}、多层 * 混合等）抛 DocsCheckConfigError → CLI exit 2。
 * @param {string} projectRoot 锚点（平台模式也锚源码仓根，design §3.3）
 * @param {string} pattern glob 模式
 * @param {string[]} skip 排除 glob（前缀或单 * 简单匹配）
 * @returns {string[]} 命中文件的 POSIX 相对路径
 */
export function walkGlob(projectRoot, pattern, skip = []) {
  const norm = (p) => p.replace(/\\/g, '/')
  const isSkipped = (rel) => skip.some((s) => {
    const sn = norm(s).replace(/\/$/, '')
    return rel === sn || rel.startsWith(sn + '/') ||
      (sn.includes('*') && matchSimple(rel, sn))
  })
  const matchExt = (name, ext) => name.endsWith(ext)
  // 形态 0：**/*.ext（根级递归，无 base 前缀——B11b：原被形态 2 误解析为字面目录 `**` 静默 0 命中）
  let m0 = norm(pattern).match(/^\*\*\/\*(\.[A-Za-z0-9]+)$/)
  if (m0) {
    const [, ext] = m0
    const out = []
    const rec = (dir, rel, depth) => {
      if (depth > 12) return
      let entries
      try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        if (e.name === 'node_modules' || e.name === '.git') continue
        const relPath = rel ? `${rel}/${e.name}` : e.name
        if (isSkipped(relPath)) continue
        if (e.isDirectory()) rec(join(dir, e.name), relPath, depth + 1)
        else if (matchExt(e.name, ext)) out.push(relPath)
      }
    }
    rec(projectRoot, '', 0)
    return out
  }
  // 形态 1：**/*.ext
  let m = norm(pattern).match(/^(.+?)\/\*\*\/\*(\.[A-Za-z0-9]+)$/)
  if (m) {
    const [, baseDir, ext] = m
    const out = []
    const rec = (dir, rel, depth) => {
      if (depth > 12) return
      let entries
      try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        if (e.name === 'node_modules' || e.name === '.git') continue
        const relPath = rel ? `${rel}/${e.name}` : e.name
        if (isSkipped(relPath)) continue
        if (e.isDirectory()) rec(join(dir, e.name), relPath, depth + 1)
        else if (matchExt(e.name, ext)) out.push(relPath)
      }
    }
    rec(join(projectRoot, baseDir), baseDir, 0)
    return out
  }
  // 形态 2：dir/*.ext（单层）
  m = norm(pattern).match(/^(.+?)\/\*(\.[A-Za-z0-9]+)$/)
  if (m) {
    const [, baseDir, ext] = m
    const out = []
    let entries
    try { entries = readdirSync(join(projectRoot, baseDir), { withFileTypes: true }) } catch { return out }
    for (const e of entries) {
      if (!e.isFile()) continue
      const relPath = `${baseDir}/${e.name}`
      if (isSkipped(relPath)) continue
      if (matchExt(e.name, ext)) out.push(relPath)
    }
    return out
  }
  // 形态 3：字面路径（不含任何通配元字符才直传；含 ?、{ }、[ ] 等不支持形态落 error）
  if (!/[*?{}\[\]]/.test(pattern)) {
    const abs = join(projectRoot, pattern)
    if (!existsSync(abs)) return []
    // B11b：目录字面量抛配置错误（原直传 readFileSync 撞 EISDIR 裸崩 exit 1；契约应 exit 2）
    if (statSync(abs).isDirectory()) {
      throw new DocsCheckConfigError(`路径是目录不是文档：${pattern}（文档路径应为 .md 文件或 glob 形态 **/*.ext / dir/**/*.ext / dir/*.ext）`)
    }
    return [norm(pattern)]
  }
  throw new DocsCheckConfigError(`不支持的 glob 形态：${pattern}（当前仅支持 dir/**/*.ext、dir/*.ext、字面路径）`)
}

/** 候选路径 → 相对 projectRoot 显示（失败信息用；Windows 反斜杠归一） */
function relDisplay(absPath, projectRoot) {
  return absPath
    .replace(/\\/g, '/')
    .replace(projectRoot.replace(/\\/g, '/') + '/', '')
}

/**
 * IO 入口：跑一次完整校验。
 * @param {{ projectRoot: string, docs?: string[], paths?: string[], skip?: string[], keywordAssert?: boolean, crossRepoRoots?: Record<string, string> }} opts
 *   projectRoot 源码仓根（候选解析与 glob 的锚点，平台模式也传源码仓根）
 *   docs 显式文档相对路径列表（优先于 paths glob 展开结果）
 *   crossRepoRoots repo://<仓库名> → 本机仓库根映射（未映射的跨仓引用跳过不计失效）
 * @returns {{ ok: boolean, total: number, invalid: Array<{doc, docLine, ref, reason, suggest?: number[], fix: {fixable: boolean, newLine?: number, reason: string}}>, warnings: string[], kwChecked: number, crossRepoSkipped: number }}
 * @throws {DocsCheckConfigError} glob 形态不支持
 */
export function runDocsCheck(opts) {
  // --against <ref>（坑 docs-gate-shared-worktree-parallel-block）：pre-push gate 校验
  // 「被推送的提交树」而非工作区——激活 HEAD reader 隔离并行会话在途编辑（移动靶）。
  // 非 git 仓/子目录/git 异常 → 回退磁盘模式并附 warning。--fix 路径不经此（applyFixes
  // 恒操作工作区磁盘内容，against 对 fix 无意义，CLI 层已拒绝组合）。
  const against = opts && opts.against ? String(opts.against) : null
  if (!against) return _runDocsCheckCore(opts)
  const reader = createHeadReader(opts.projectRoot, against)
  if (!reader) {
    const r = _runDocsCheckCore(opts)
    r.warnings = [...(r.warnings || []),
      `--against ${against} 不可用（非 git 仓 / 非 git 根子目录 / git 异常），已回退磁盘模式——并行在途编辑可能造成移动靶误拦`]
    return r
  }
  const prev = _setHeadReaderForCheck(reader)
  try {
    return _runDocsCheckCore(opts)
  } finally {
    _setHeadReaderForCheck(prev)
  }
}

function _runDocsCheckCore(opts) {
  // paths/docs 显式传 null（readDocsCheckConfig 无 local.yaml 段时的回退值）须落回缺省 glob，
  // 解构默认值只挡 undefined 不挡 null——docs-check 无配置裸跑曾因此 null.flatMap 崩溃。
  const {
    projectRoot, docs = null, paths: rawPaths = DEFAULT_DOC_PATHS, skip = [],
    keywordAssert = true, crossRepoRoots = {}, exempt = true,
  } = opts || {}
  const paths = Array.isArray(rawPaths) && rawPaths.length > 0 ? rawPaths : DEFAULT_DOC_PATHS
  const warnings = []
  if (keywordAssert === false) warnings.push('关键词断言已关闭（keywordAssert=false），仅做存在性校验')
  const docFiles = docs && docs.length > 0
    ? docs
    : [...new Set(paths.flatMap((p) => walkGlob(projectRoot, p, skip)))].sort()

  const invalid = []
  let total = 0
  let kwChecked = 0
  // repo:// 跨仓引用：未配映射被跳过的数量（不计入 total/invalid，跨设备零误报）
  let crossRepoSkipped = 0
  // 豁免文档数（archive/finished 路径段或 frontmatter doc_type: snapshot，不计 invalid——FR-3）
  let skippedExempt = 0
  // 模糊路径引用数（含 `...` 省略号，跳过校验——FR-1.2）
  let skippedFuzzy = 0
  // 符号锚（P1-2）命中数（计入 total，单独计数供可见性）
  let symbolChecked = 0
  // per-call 缓存：裸名引用的 src/ 全树扫描结果 + 候选文件行数组——100 文档 × 10 裸名引用
  // 此前 = 1000 次全树 walk + 同文件 N 次重读（2026-08-21 性能审查 PERF-5）。仅本次调用
  // 生命周期内有效，不跨调用（防测试流程中途改树后读到陈旧结果）
  const treeCache = new Map()
  const linesCache = new Map()

  for (const docRel of docFiles) {
    const docAbs = join(projectRoot, docRel)
    // HEAD 模式：未跟踪文档（walkGlob 扫盘枚举到但不随推送走）静默跳过——不是失效，
    // 也不该以「文档不存在」入 invalid（它存在于工作区，只是不属于被推送的提交树）。
    if (_headReader && !_rdExists(docAbs)) { skippedExempt++; continue }
    if (!_rdExists(docAbs)) {
      invalid.push({
        doc: docRel, docLine: 0, ref: '', reason: '文档不存在',
        fix: { fixable: false, reason: '文档不存在，无法自动定位' },
      })
      continue
    }
    // 豁免双通道（FR-3 / D-003）：路径段判定免 IO（readFileSync 前）；
    // frontmatter 判定需读文件（读取后）。豁免文档整体跳过不计 invalid。
    if (exempt && isExemptDocPath(docRel)) { skippedExempt++; continue }
    const md = _rdText(docAbs)
    if (md === null) {
      // HEAD 模式下未跟踪文档（不随推送走，walkGlob 扫盘枚举到此）——不计失效不报警
      if (_headReader) { skippedExempt++; continue }
      invalid.push({
        doc: docRel, docLine: 0, ref: '', reason: '文档不可读',
        fix: { fixable: false, reason: '文档不可读（权限/路径异常）' },
      })
      continue
    }
    if (exempt && isExemptDocFrontmatter(md)) { skippedExempt++; continue }
    const refs = collectDocRefs(md)
    const mdLines = md.split(/\r?\n/)

    for (const r of refs) {
      // 模糊路径（含 `...` 省略号）：跳过校验（FR-1.2，宁漏不误报——文档作者明示意图非精确路径）
      if (r.file.includes('...')) { skippedFuzzy++; continue }
      // repo:// 跨仓引用：未配映射 → 跳过（不同设备仓库位置不同，不按本仓解析误报）；
      // 配了映射 → 以映射根为唯一候选，走与本地引用相同的层1+层2 校验。
      let candidates
      if (r.repo) {
        const repoRoot = crossRepoRoots && typeof crossRepoRoots[r.repo] === 'string'
          ? crossRepoRoots[r.repo]
          : null
        if (!repoRoot) {
          crossRepoSkipped++
          continue
        }
        const abs = join(repoRoot, r.file)
        if (!existsSync(abs)) {
          total++
          invalid.push({
            doc: docRel, docLine: r.docLine, ref: r.ref,
            reason: `跨仓 repo://${r.repo} → 文件不存在（cross_repo_roots 映射根：${repoRoot}）`,
            fix: { fixable: false, reason: '跨仓引用无法自动定位' },
          })
          continue
        }
        candidates = [abs]
      } else {
        candidates = resolveCandidates(projectRoot, r.file, treeCache)
      }
      total++
      if (candidates.length === 0) {
        // FR-4（candidates JSON）：带 / 路径的文件不存在引用，basename 树扫非空 → 附同名文件候选
        // （机械数据供脚本消费；裸文件名引用 resolveCandidates 已全树扫返回空时重扫恒空，无意义——Grill 修正）
        const fixEntry = { fixable: false, reason: '文件不存在，无法自动定位' }
        if (r.file.includes('/')) {
          const baseName = r.file.slice(r.file.lastIndexOf('/') + 1)
          const sameName = findInTree(join(projectRoot, 'src'), baseName, '', treeCache)
          if (sameName.length > 0) {
            fixEntry.candidates = sameName.map(rel => ({ file: 'src/' + rel }))
          }
        }
        invalid.push({
          doc: docRel, docLine: r.docLine, ref: r.ref,
          reason: '文件不存在（含 / 按仓库根解析；裸文件名在 src/ 递归）',
          fix: fixEntry,
        })
        continue
      }
      // 符号锚（P1-2）：按「候选文件内存在符号定义行」判定——不校验行号（校验时解析，
      // 行漂移天然免疫），层 2 关键词断言由符号本身命中自动满足。失效只可能是符号拼错/
      // 文件归属错/符号被删改名——均非重锚能修，fix 显式不可自动。
      if (r.kind === 'symbol') {
        let hit = false
        for (const candAbs of candidates) {
          const lines = readLines(candAbs, linesCache)
          if (lines === null) continue
          if (findSymbolDefLine(lines, r.symbol) !== null) { hit = true; break }
        }
        if (hit) { symbolChecked++; continue }
        invalid.push({
          doc: docRel, docLine: r.docLine, ref: r.ref,
          reason: `符号锚未命中：候选文件内无 \`${r.symbol}\` 的定义行（function/const/let/var/class/def 形态）——符号锚不随行号漂移，失效即符号拼错/归属错/已删改名`,
          fix: { fixable: false, reason: '符号锚失效非重锚可修：核对符号拼写或文件归属（改名请同步文档符号）' },
        })
        continue
      }
      // 多候选宽容：逐候选跑层1+层2，任一全过即通过
      const tokens = (keywordAssert && !r.kwSkip)
        ? extractExpectedTokensFromLine(mdLines[r.docLine - 1] || '')
        : []
      const candidateFails = []
      let passedAny = false
      for (const candAbs of candidates) {
        const lines = readLines(candAbs, linesCache)
        if (lines === null) { candidateFails.push(`${relDisplay(candAbs, projectRoot)}: 读取失败`); continue }
        const v = validateRefLines(lines.length, r.start, r.end)
        // 层2：token 任一在 [start-2, end+5] 窗口命中即过（窗口与 collectInvalidDocRefs 共用 keywordWindowText）
        let kwOk = true
        if (tokens.length > 0) {
          kwOk = tokens.some((t) => keywordWindowText(lines, r.start, r.end).includes(t))
        }
        if (v.ok && kwOk) { passedAny = true; break }
        const reasons = [...v.reasons]
        if (!kwOk) reasons.push(`关键词缺失：期望任一「${tokens.join(' / ')}」在 [start-2, end+5] 窗口内`)
        candidateFails.push(`${relDisplay(candAbs, projectRoot)}: ${reasons.join('；')}`)
      }
      if (tokens.length > 0) kwChecked++
      if (!passedAny) {
        // 跨仓校验失败的 reason 加 repo:// 前缀，用户一眼区分「改外部仓引用」还是「改本仓引用」
        const repoPrefix = r.repo ? `跨仓 repo://${r.repo} → ` : ''
        invalid.push({
          doc: docRel, docLine: r.docLine, ref: r.ref,
          reason: repoPrefix + (candidateFails.length > 1 ? `多候选全失败 → ${candidateFails.join(' | ')}` : candidateFails[0]) + (candidateFails.some(f => f.includes('关键词缺失')) ? '（跨文件引用/论述语境的纯位置锚：行号后加 ? 跳过关键词断言，层1 行界仍校验——勿删行号）' : ''),
          // 建议行号（--suggest）：token 在首个候选文件的全量命中行，供人工确认改锚——不自动改文件
          suggest: suggestLines(candidates, tokens, linesCache),
          // 修复分类（--fix 判定依据）：全量候选 token 命中打分——唯一命中或选优严格领先可自动重锚
          fix: classifyFix(candidates, tokens, r.start, linesCache, projectRoot),
        })
      }
    }
  }

  return { ok: invalid.length === 0, total, invalid, warnings, kwChecked, crossRepoSkipped, skippedExempt, skippedFuzzy, symbolChecked }
}

/**
 * 建议行号计算（--suggest）：对失效引用，在候选文件里找 token 全量命中行。
 * 无 token（纯行号断言）时返回空数组——没有符号线索无法定位，只能人工看。
 */
function suggestLines(candidates, tokens, linesCache = null) {
  if (tokens.length === 0) return []
  try {
    const lines = readLines(candidates[0], linesCache)
    if (lines === null) return []
    const out = []
    lines.forEach((l, i) => { if (tokens.some((t) => l.includes(t))) out.push(i + 1) })
    return out.slice(0, 8)
  } catch { return [] }
}

/**
 * 修复分类（--fix 判定依据）：对 resolveCandidates 全量候选跑 token 命中统计，跨候选合并行号后——
 *   唯一命中 → fixable=true + newLine（自动重锚唯一解）；
 *   多命中 → 打分选优（2026-08-21 docs-ref-auto-pick，替代 D-006 一律人工）：top1 严格优于
 *   top2（分数差 > 0）自动重锚，同分仍人工。实证：一次大改 34 处漂移只有 2 处唯一命中，
 *   32 处人工逐个挑——多命中不代表歧义，行号漂移多为单次编辑的单调位移。
 * 打分信号（全部来自现有数据，不新增 IO）：
 *   - 距离：|命中行 - 文档旧行号|（权重封顶 400）——最近的命中大概率是原锚点漂移后的位置
 *   - 定义行模式 +50：function/const/let/class/def/export 关键词**紧跟** token（引用锚通常指
 *     定义起始行而非调用点；「keyword 后 60 字符内出现」的宽松口径会把调用点误判为定义）
 *   - 注释行 -30（// * # -- 开头）
 *   - 含最长 token（点分整串）+10，优于只含拆段
 * 与 suggestLines 的差异：suggest 只查首个候选（candidates[0]），本函数查全量候选（design §12 自审存疑 +
 * R-01——多候选同名文件场景下防止定位到另一文件的同名符号）。合并口径按「去重后的行号集合」：
 * 重锚写回的目标是行号，多个候选命中同一行号仍是唯一改写目标。
 * 纯增量分类，不参与层1/层2 判定（D-004 兼容红线）。
 * @param {string[]} candidates resolveCandidates 返回的全量候选绝对路径
 * @param {string[]} tokens 层2 提取的期望 token（keywordAssert=false 时为空数组）
 * @param {number|null} [refStart] 文档引用的旧行号（打分用距离信号；范围引用取 start）
 * @param {string} [projectRootHint] candidates 相对路径显示锚（tie candidates 的 file 字段用）
 * @returns {{ fixable: boolean, newLine?: number, candidates?: Array<{file?: string, line: number}>, reason: string }}
 */
function escapeReLocal(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function classifyFix(candidates, tokens, refStart = null, linesCache = null, projectRootHint = '') {
  if (tokens.length === 0) {
    return { fixable: false, reason: '无 token 符号线索（纯位置引用或关键词断言关闭），无法自动定位' }
  }
  const longest = tokens.reduce((a, b) => (b.length > a.length ? b : a), '')
  const defToken = longest.includes('.') ? longest.split('.').pop() : longest
  const defRe = new RegExp(`(?:export\\s+)?(?:async\\s+)?(?:function|const|let|class|def)\\s+${escapeReLocal(defToken)}\\b`)
  const byLine = new Map()
  for (const candAbs of candidates) {
    const lines = readLines(candAbs, linesCache)
    if (lines === null) continue
    lines.forEach((l, i) => {
      if (!tokens.some((t) => l.includes(t))) return
      const lineNo = i + 1
      let score = 0
      if (/^(\/\/|\*|#|--)/.test(l.trim())) score -= 30
      if (defRe.test(l)) score += 50
      if (l.includes(longest)) score += 10
      if (refStart != null && Number.isFinite(refStart)) score -= Math.min(Math.abs(lineNo - refStart), 400)
      // 同一行跨候选取最高分（合并口径不变：重锚目标是行号）
      if (score > (byLine.get(lineNo) ?? -Infinity)) byLine.set(lineNo, score)
    })
  }
  if (byLine.size === 0) {
    return { fixable: false, reason: 'token 在全量候选文件零命中，无法自动定位' }
  }
  if (byLine.size === 1) {
    return { fixable: true, newLine: [...byLine.keys()][0], reason: 'token 在全量候选唯一命中，可自动重锚' }
  }
  const ranked = [...byLine.entries()].sort((a, b) => (b[1] - a[1]) || (a[0] - b[0]))
  const [topLine, topScore] = ranked[0]
  const [runLine, runScore] = ranked[1]
  if (topScore > runScore) {
    return {
      fixable: true,
      newLine: topLine,
      reason: `多命中自动选优：picked=${topLine}（${topScore} 分）runnerUp=${runLine}（${runScore} 分，严格落后才自动改）`,
    }
  }
  const shown = ranked.slice(0, 8).map(([l]) => l).join('、') + (ranked.length > 8 ? '…' : '')
  // FR-4（candidates JSON）：tie 歧义时附机械候选行号数组（供 --json 消费，无置信度——D-001 边界）。
  // file 字段仅在单候选文件时有意义（多候选同分行号已合并，行号不区分文件归属）。
  const tieCandidates = ranked.slice(0, 8).map(([l]) =>
    candidates.length === 1 ? { file: relDisplay(candidates[0], projectRootHint), line: l } : { line: l }
  )
  return {
    fixable: false,
    candidates: tieCandidates,
    reason: `token 多处命中且最优两行同分（候选行号：${shown}），歧义需人工确认（D-006 保守默认）`,
  }
}

/**
 * 将可确定性修复的失效引用写回文档（--fix 消费面，design §7 接口逐字）。
 * 纯机械定点替换：按 docLine + ref 串在该行内的字符偏移替换为 newRef，不解析行号语义、
 * 不改引用文件名与 token（D-003：ref/newRef 一致性由调用方保证）；候选定位全部依赖调用方
 * 传入（不读 local.yaml 不解析配置）。范围引用（src/a.js:3-8）newRef 同样由调用方给全串。
 * 同一行多个 fix 按行内偏移从后往前（降序）替换，防前序替换挤偏后序偏移（R-04）；
 * 其余字节不动：行内容只动命中片段，行结束符按原文（\r\n / \n 整文件统一口径）原样 join（R-05）。
 * @param {string} projectRoot 源码仓根（doc 相对路径的锚点）
 * @param {Array<{doc: string, docLine: number, ref: string, newRef: string}>} fixes
 *   doc 为相对 projectRoot 的文档路径；ref 旧引用串（如 src/a.js:6），newRef 新引用串（如 src/a.js:1）
 * @param {{dryRun?: boolean}} opts dryRun 为真时不写盘仅返回将应用列表
 * @returns {{applied: number, skipped: Array<{ref: string, reason: string}>}}
 *   dryRun 时 applied 为「将应用」计数；skipped 条目含 ref 与可读 reason（文档不存在/docLine 越界/
 *   行内找不到 ref 串），跳过不中断批量
 */
export function applyFixes(projectRoot, fixes, opts = {}) {
  const dryRun = opts.dryRun === true
  let applied = 0
  const skipped = []
  if (!Array.isArray(fixes) || fixes.length === 0) return { applied, skipped }

  // 按 doc 分组，每文档一次读改写（design §9：普通 writeFileSync，文档非运行时竞争文件）
  const byDoc = new Map()
  for (const f of fixes) {
    if (!f || typeof f !== 'object' || typeof f.doc !== 'string' || typeof f.docLine !== 'number' ||
      typeof f.ref !== 'string' || typeof f.newRef !== 'string') {
      skipped.push({ ref: f && typeof f.ref === 'string' ? f.ref : '(条目缺失)', reason: 'fix 条目字段不完整（doc/docLine/ref/newRef）' })
      continue
    }
    if (!byDoc.has(f.doc)) byDoc.set(f.doc, [])
    byDoc.get(f.doc).push(f)
  }

  for (const [docRel, docFixes] of byDoc) {
    const docAbs = join(projectRoot, docRel)
    if (!existsSync(docAbs)) {
      for (const f of docFixes) skipped.push({ ref: f.ref, reason: `文档不存在：${docRel}` })
      continue
    }
    const raw = readFileSync(docAbs, 'utf8')
    // 行结束符检测整文件统一口径（R-05）：原文含 \r\n 则 CRLF join，否则 LF——与 readLines 归一逻辑一致
    const eol = raw.includes('\r\n') ? '\r\n' : '\n'
    const lines = raw.split(/\r?\n/)
    let dirty = false

    // 同一 docLine 的多 fix 按行内偏移从后往前替换（R-04）：先按 docLine 分组，
    // 组内按 ref 在该行内的命中偏移降序逐个定点替换
    const byLine = new Map()
    for (const f of docFixes) {
      if (!byLine.has(f.docLine)) byLine.set(f.docLine, [])
      byLine.get(f.docLine).push(f)
    }
    for (const [docLine, lineFixes] of byLine) {
      if (!Number.isInteger(docLine) || docLine < 1 || docLine > lines.length) {
        for (const f of lineFixes) skipped.push({ ref: f.ref, reason: `docLine=${docLine} 越界（文档共 ${lines.length} 行）` })
        continue
      }
      const li = docLine - 1
      const located = []
      let cursor = 0
      for (const f of lineFixes) {
        // 找不到 ref 串、或两次命中同一偏移（重复 fix），该条目跳过不中断批量
        const at = lines[li].indexOf(f.ref, cursor)
        if (at === -1) {
          skipped.push({ ref: f.ref, reason: `docLine=${docLine} 行内未找到引用串` })
        } else {
          located.push({ at, f })
          cursor = at + f.ref.length
        }
      }
      located.sort((a, b) => b.at - a.at) // 降序：后位先替换，前序替换不挤偏后序偏移
      let line = lines[li]
      for (const { at, f } of located) {
        line = line.slice(0, at) + f.newRef + line.slice(at + f.ref.length)
        applied++
      }
      if (located.length > 0) {
        lines[li] = line
        dirty = true
      }
    }

    if (dirty && !dryRun) writeFileSync(docAbs, lines.join(eol))
  }

  return { applied, skipped }
}

// ---------------------------------------------------------------------------
// 决策规则族（advisory，change: 2026-08-23-adopt-harness-practices task-05，FR-06 / D-003@v1）
// 2026-11-30-misc-loose-ends-sweep：⚠️ 未接线——当前生产零调用（仅 decisions-lifecycle 测试覆盖）。
// 接线前注意：每条 implemented 决策起 3 个 git 子进程（log -1 ×2 + rev-list），全库数百决策即数十秒；
// 应先批量取时间戳/按域缓存后再挂 docs check 或收口面。
//
// 校验对象：knowledge/decisions/<模块域>.md 的 D-xxx@vN 条目（producer = decision-distill
// 归档提炼，条目字段行 状态/锚点/最近确认 是本处的机械解析契约）。两项规则：
//   1) 锚点校验：implemented 条目「锚点：src/…」路径存在性（锚点：未记录 → 补录提示，非失效）；
//   2) behind 复核：锚定模块源码在「最近确认」commit 后的前进数超阈值 → 决策待复核提示
//      （computeModuleBehind 复用 docs-debt 既有 git 口径，C-10）。
// 铁律（docs-consistency 模块卡）：advisory 只 warn 不进 runDocsCheck 的 invalid 阻断链——
// ok/invalid 判定与 docs gate 阻断行为不受影响；校验链路只读零写盘；无 decisions 库 /
// 无超阈 → findings 空（无信号零输出）。豁免走 known_failures 新键 decisions.* 命名空间
// （C-17：条目级语义键匹配，不复用 docs-gate 的 baseline ratchet）。
// ---------------------------------------------------------------------------

/** behind 复核缺省阈值（local.yaml decisions.behind_threshold 可调；schema 注册归 task-11，
 *  本处读键按「存在则读、不存在用缺省」容错，不依赖 schema 注册）。dogfood 校准前取 10。 */
export const DECISIONS_DEFAULT_BEHIND_THRESHOLD = 10

/**
 * known_failures 键提取——读法逐字对齐 verify-postcheck.extractKnownFailures（块式 + 流式，
 * 剥引号/行内注释，CRLF 归一；注释互指防两处口径漂移）。此处独立复刻不 import
 * verify-postcheck（重模块静态依赖；本模块仅消费 decisions.* 前缀键，见 isDecisionExempt）。
 * @param {string} yamlText local.yaml 全文
 * @returns {string[]} 键列表；无声明返回 []
 */
export function extractKnownFailureKeys(yamlText) {
  if (!yamlText) return []
  const yaml = String(yamlText).replace(/\r\n?/g, '\n')
  // 贪婪 .* 同 verify-postcheck.extractKnownFailures（坑 known-failures-inline-nested-bracket：
  // 值内 ] 使 [^\]]* 截断、整表静默清空；两处复刻必须同口径互指）。条目规范化三读侧统一走
  // yaml-scalar-unquote（2026-10-21-known-failures-unescape：双引号反转义——写侧按 YAML 规范
  // 转义的 \\. 读侧不还原会把豁免键留成字面双反斜杠）
  const inline = yaml.match(/^known_failures:\s*\[(.*)\]\s*(?:#.*)?$/m)
  if (inline) {
    return inline[1].split(',').map(s => unquoteYamlScalar(s)).filter(Boolean)
  }
  // 坑 verify-known-failures-comment-line-truncation → verify-known-failures-block-fragile-chain
  // （与 verify-postcheck.extractKnownFailures 口径互指对齐，逐字同步）：块式捕获曾要求
  // 「- 项行 / 注释行 / 空行」连续成链，手改残留的缩进杂行/空项断链 → 其后键静默丢失。
  // 改为逐行扫描：块 = 头之后连续的「缩进行 / 注释行（任意缩进含列首）/ 空行」，列首正文行
  // 收块；块内杂行容忍不提取但不断链，`- ` 项行无论隔着什么都提取。
  // 行尾注释须 # 前有空白（裸 # 不截）；引号值原样保留。
  const lines = yaml.split('\n')
  const headIdx = lines.findIndex(l => /^known_failures:\s*(?:#.*)?$/.test(l))
  if (headIdx === -1) return []
  const itemRe = /^[ \t]+-[ \t]+(.+)$/
  const items = []
  for (let i = headIdx + 1; i < lines.length; i++) {
    const l = lines[i]
    if (l.trim() === '') continue // 空行：块内分隔，放行
    if (/^[ \t]*#/.test(l)) continue // 注释行（任意缩进含列首）：段头/归因注记，放行
    if (!/^[ \t]/.test(l)) break // 列首正文行：下一个顶层键，收块
    const m = l.match(itemRe) // 其余缩进行一律留在块内；项行才提取（杂行不提取但不断链）
    if (m) items.push(m[1])
  }
  return items
    .map(s => {
      const item = s.trim()
      const full = item.match(/^(['"])(.*)\1$/)
      // 引号值经 unquoteYamlScalar 反转义（与流式/verify-postcheck 三读侧同口径）；裸值照旧剥行尾注释
      if (full) return unquoteYamlScalar(item)
      const stripped = item.replace(/[ \t]+#.*$/, '').trim()
      const q2 = stripped.match(/^(['"])(.*)\1$/)
      return q2 ? unquoteYamlScalar(stripped) : stripped
    })
    .filter(Boolean)
}

/**
 * 读 local.yaml 的决策规则配置（best-effort 绝不抛；读取模式与 readDocsCheckConfig 一致：
 * 缺文件/无段 → 全缺省）。decisions.behind_threshold 存在则读（数值校验），不存在用缺省 10
 * ——schema 注册（config-schema.js）归 task-11，本处不依赖。
 * @param {string} projectRoot 源码仓根（local.yaml 在 <root>/.sillyspec/local.yaml）
 * @returns {{ behindThreshold: number, knownFailures: string[] }}
 */
export function readDecisionRulesConfig(projectRoot) {
  const fallback = { behindThreshold: DECISIONS_DEFAULT_BEHIND_THRESHOLD, knownFailures: [] }
  try {
    const p = join(projectRoot, '.sillyspec', 'local.yaml')
    if (!existsSync(p)) return fallback
    const raw = readFileSync(p, 'utf8')
    // knownFailures 用容错行扫描提取（与 verify-postcheck.extractKnownFailures 同款），且先于
    // jsYaml——YAML 整体不合法（如 known_failures 块内手改残迹行）时 jsYaml 抛错不能连带丢掉
    // 豁免键（坑 verify-known-failures-block-fragile-chain：曾整段 catch 回 fallback、键静默丢）。
    // jsYaml 只供 behind_threshold，单独兜底；豁免键在任何形态下存活。
    const knownFailures = extractKnownFailureKeys(raw)
    let doc = null
    try {
      doc = jsYaml.load(raw)
    } catch { doc = null }
    if (!doc || typeof doc !== 'object') return { ...fallback, knownFailures }
    const d = doc['decisions']
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { ...fallback, knownFailures }
    const t = d['behind_threshold']
    return {
      behindThreshold: typeof t === 'number' && Number.isFinite(t) && t > 0 ? t : fallback.behindThreshold,
      knownFailures,
    }
  } catch {
    return fallback
  }
}

/** 豁免键匹配（键匹配非子串）：域限定键 `decisions.<域>/<id>.<kind>`（规则级精确）与
 *  `decisions.<域>/<id>`（条目级伞形）——2026-10-14-decision-id-p2-hardening：裸键无域限定，
 *  一条 decisions.<id> 可静默豁免全库同号条目（D-001@v1 ×296 潜伏面），域限定键收窄命中面；
 *  裸键 `decisions.<id>[.<kind>]` 保留兼容（消费仓既有配置不失效）。id 与 originId（原编号，
 *  2026-10-14-decision-legacy-renumber）双匹配——存量迁移后旧号键继续命中。
 *  无 decisions. 前缀的键不参与。导出（测试面先例 anchorFilePath）。 */
export function isDecisionExempt(knownFailures, entryId, kind, domain = null, originId = null) {
  const ids = originId ? [entryId, originId] : [entryId]
  const keys = []
  for (const id of ids) {
    keys.push(`decisions.${id}.${kind}`, `decisions.${id}`)
    if (domain) keys.push(`decisions.${domain}/${id}.${kind}`, `decisions.${domain}/${id}`)
  }
  return knownFailures.some(k => keys.includes(k))
}

/**
 * 纯函数：解析 knowledge/decisions/<域>.md 的 D-xxx@vN 条目（与 decision-distill.renderBlockLines
 * 的写入契约对偶：producer=decision-distill → consumer=本规则族；字段行非列表项，顶层
 * 「状态：/锚点：/最近确认：」标签精确匹配，防误吞正文）。旧格式字段缺失容错为 null。
 * @param {string} md 域文件全文
 * @returns {Array<{ id: string, title: string, status: string|null, anchor: string|null, lastConfirmed: string|null, change: string|null }>}
 */
export function parseDecisionEntries(md) {
  const entries = []
  let cur = null
  const flush = () => { if (cur) entries.push(cur) }
  for (const line of String(md || '').replace(/\r\n?/g, '\n').split('\n')) {
    const h = line.match(buildDecisionHeaderRegex())
    if (h) {
      flush()
      const version = h[2] ? parseInt(h[2], 10) : 1
      cur = { id: `${h[1]}@v${version}`, title: h[3].trim(), status: null, anchor: null, lastConfirmed: null, change: null, originId: null }
      continue
    }
    if (!cur) continue
    // 变更/来源/原编号：标签读入（变更：2026-10-14-supersedes-mislink-and-change-display 加法字段——
    // docs-debt 触碰事实行渲染变更名限定词消歧需读入；来源：2026-10-14-decision-id-p2-hardening legacy
    // 兜底——变更行无条件覆盖在前、来源仅补缺；原编号：2026-10-14-decision-legacy-renumber——存量迁移
    // 后条目 id 为全局号，消费仓旧豁免键（decisions.D-002@vN）经原编号继续命中；旧条目缺行容错 null）
    const f = line.match(/^(状态|锚点|最近确认|变更|来源|原编号)\s*[：:]\s*(.*)$/)
    if (!f) continue
    if (f[1] === '状态') cur.status = f[2].trim().split(/[\s（(]/)[0] || null
    else if (f[1] === '锚点') cur.anchor = f[2].trim()
    else if (f[1] === '变更') cur.change = f[2].trim() || null
    else if (f[1] === '来源') cur.change = cur.change || (f[2].trim() || null)
    else if (f[1] === '原编号') cur.originId = f[2].trim() || null
    else cur.lastConfirmed = f[2].trim()
  }
  flush()
  return entries
}

/** 锚点值 → 源码路径：剥「:行号 / :行号-行号 / :符号」后缀（锚点契约 `<src 路径>:<行号或符号>`；
 *  旧条目可能只写路径）。「未记录」/空 → null（补录提示路径，非失效）。
 *  export（2026-08-24-decision-touch-cli-drift task-01）：docs-debt.computeDecisionTouches
 *  复用同一剥离口径（勿复刻正则防两处漂移）；仅加关键字，行为不变。 */
export function anchorFilePath(anchor) {
  const a = String(anchor || '').trim()
  if (!a || a === '未记录') return null
  return a.replace(/:(?:\d+(?:-\d+)?|[A-Za-z_$][A-Za-z0-9_$]*)$/, '').replace(/\\/g, '/') || null
}

/** specBase/docs 下任一项目的 modules/_module-map.yaml 尽力发现（对齐
 *  decision-distill.discoverModuleIndex 口径：首个命中；失败 → null，域模块源码集退化为锚点文件兜底）。 */
function discoverModuleMapIndex(specBase) {
  try {
    const docsDir = join(specBase, 'docs')
    if (!existsSync(docsDir)) return null
    for (const d of readdirSync(docsDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      const mapPath = join(docsDir, d.name, 'modules', '_module-map.yaml')
      if (existsSync(mapPath)) return parseModuleMapSimple(readFileSync(mapPath, 'utf8'))
    }
  } catch { /* 尽力而为，失败归 null */ }
  return null
}

/**
 * IO 入口（advisory）：跑一次决策规则族。只产出 findings（warn 语义），不进 runDocsCheck 的
 * invalid 阻断链、不写任何文件——无 decisions 库 / 无信号 → findings 空（零输出）。
 * computeModuleBehind 经动态 import 取自 docs-debt（本模块被 docs-debt 静态 import，静态互引
 * 成 ESM 环——对齐 run/shared.js 对 docs-debt 的动态 import 先例）。
 * @param {{ projectRoot: string, specBase?: string, behindThreshold?: number, knownFailures?: string[], moduleIndex?: object|null }} opts
 *   projectRoot 源码仓根（锚点解析与 git 锚）；specBase 缺省 = <projectRoot>/.sillyspec；
 *   behindThreshold / knownFailures 缺省读 local.yaml（decisions.behind_threshold / known_failures）；
 *   moduleIndex 缺省按 specBase/docs 下任一项目的 modules/_module-map.yaml 尽力发现
 * @returns {Promise<{ empty: boolean, domains: number, entries: number, implemented: number,
 *   threshold: number, findings: Array<{ id: string, domain: string, file: string,
 *   kind: 'anchor'|'behind', behind?: number|null, threshold?: number, anchor?: string|null,
 *   message: string }>, exempted: Array<{ key: string, id: string, kind: string }> }>}
 *   empty=true = decisions 库不存在（冷启动，R-02 由 doctor 层提示）；exempted 为经
 *   known_failures decisions.* 键豁免的条目（披露不隐藏）
 */
export async function runDecisionRules(opts) {
  const { projectRoot, specBase, behindThreshold = null, knownFailures = null, moduleIndex = null } = opts || {}
  const emptyResult = (threshold) => ({ empty: true, domains: 0, entries: 0, implemented: 0, threshold, findings: [], exempted: [] })
  if (!projectRoot) return emptyResult(DECISIONS_DEFAULT_BEHIND_THRESHOLD)

  const cfg = readDecisionRulesConfig(projectRoot)
  const threshold = typeof behindThreshold === 'number' && Number.isFinite(behindThreshold) && behindThreshold > 0
    ? behindThreshold
    : cfg.behindThreshold
  const failures = Array.isArray(knownFailures) ? knownFailures : cfg.knownFailures

  const kb = specBase || join(projectRoot, '.sillyspec')
  const decisionsDir = join(kb, 'knowledge', 'decisions')
  let domainFiles = []
  try {
    domainFiles = readdirSync(decisionsDir).filter(f => f.endsWith('.md')).sort()
  } catch {
    return emptyResult(threshold) // 库不存在 → 零信号（doctor 层另行提示空库）
  }

  // 模块域 → 源码路径集（module-map paths∪core_files；未命中 map 的域退化为锚点文件兜底）
  const mapIndex = moduleIndex || discoverModuleMapIndex(kb)
  const flatIndex = mapIndex && mapIndex.modules ? mapIndex.modules : mapIndex
  const { computeModuleBehind } = await import('./docs-debt.js')

  const findings = []
  const exempted = []
  let entriesTotal = 0
  let implementedTotal = 0
  const treeCache = new Map() // resolveCandidates 全树扫描复用（同 docs check 主链路口径）

  const emit = (id, domain, file, kind, extra, message, originId = null) => {
    if (isDecisionExempt(failures, id, kind, domain, originId)) {
      exempted.push({ key: `decisions.${id}.${kind}`, id, kind })
      return
    }
    findings.push({ id, domain, file, kind, ...extra, message })
  }

  for (const f of domainFiles) {
    const domain = f.replace(/\.md$/, '')
    const rel = `knowledge/decisions/${f}`
    let entries
    try { entries = parseDecisionEntries(readFileSync(join(decisionsDir, f), 'utf8')) } catch { continue }
    for (const e of entries) {
      entriesTotal++
      if ((e.status || '').toLowerCase() !== 'implemented') continue // rejected/未知状态不做锚点与 behind 校验
      implementedTotal++
      const anchorPath = anchorFilePath(e.anchor)
      // 规则 1：锚点存在性（未记录 → 补录提示；路径不存在 → 失效提示）
      if (!anchorPath) {
        emit(e.id, domain, rel, 'anchor', { anchor: e.anchor || null },
          `「${e.id}」锚点未记录（${rel}）——旧格式条目，补「锚点：src/…」后可机械校验（advisory）`, e.originId)
      } else if (resolveCandidates(projectRoot, anchorPath, treeCache).length === 0) {
        emit(e.id, domain, rel, 'anchor', { anchor: e.anchor },
          `「${e.id}」锚点文件不存在：${anchorPath}（${rel}）——决策落点已漂移，人工复核（advisory）`, e.originId)
      }
      // 规则 2：behind 复核（「最近确认」后锚定模块源码前进数超阈值 → 决策待复核；
      // 「最近确认」未记录/域无源码集（无 map 无锚点）→ 无法计算，静默跳过——advisory 不产噪声）
      if (!e.lastConfirmed || !/^[0-9a-f]{4,40}$/i.test(e.lastConfirmed)) continue
      let srcPaths = null
      const m = flatIndex && typeof flatIndex === 'object' ? flatIndex[domain] : null
      if (m) srcPaths = [...(Array.isArray(m.paths) ? m.paths : []), ...(Array.isArray(m.core_files) ? m.core_files : [])]
      if ((!srcPaths || srcPaths.length === 0) && anchorPath) srcPaths = [anchorPath]
      if (!srcPaths || srcPaths.length === 0) continue
      const { behind } = computeModuleBehind(domain, e.lastConfirmed, { projectRoot, srcPaths })
      if (behind !== null && behind > threshold) {
        emit(e.id, domain, rel, 'behind', { behind, threshold },
          `「${e.id}」决策待复核：锚定模块 ${domain} 在最近确认 ${e.lastConfirmed} 后源码已前进 ${behind} commit，超阈值 ${threshold}（${rel}）——复核后更新「最近确认」`, e.originId)
      }
    }
  }

  findings.sort((a, b) => a.file.localeCompare(b.file) || a.id.localeCompare(b.id))
  exempted.sort((a, b) => a.key.localeCompare(b.key))
  return { empty: false, domains: domainFiles.length, entries: entriesTotal, implemented: implementedTotal, threshold, findings, exempted }
}

// ---------------------------------------------------------------------------
// 变更名提名规则族（advisory，2026-08-31 变更关联审计 P2）
//
// 校验对象：文档正文里提名的变更名 token（`2026-NN-NN-<slug>`）。背景实测：变更间关联
// 的真实形态是散文提名（全仓 265 处他者提名，85% 属实质依赖/溯源/叙事），而非路径链接
// 或声明式字段；提名当前完全不受校验——拼错、归档改名（历史 3 单）后静默烂掉没人发现。
// 规则单一：提名的名字在「活跃 ∪ 归档」变更名单中存在；不存在 = 悬空。
// 铁律（与决策规则族同款，docs-consistency 模块卡）：advisory 只 warn 不进 runDocsCheck
// 的 invalid 阻断链——ok/invalid 判定、exit code、docs gate 阻断行为均不受影响；只读零写盘。
// 豁免走 known_failures `change-name.<名字>` 键（decisions.* 同款机制）：prompt 模板示例名、
// 跨仓变更名（repo:// 语义但散文书写）按名豁免，披露不隐藏。
// 结构化排除（非豁免，正则层面）：
//   - lookbehind [A-Za-z0-9-]：x- 前缀化合物不拆半名（review-2026-08-08.md 文档名、
//     brainstorm-review-2026-08-23-205426 run-id 时间戳、双日期前缀目录名整体不命中）；
//   - slug 字母开头：纯数字 slug（HHMMSS 时间戳类）不命中；
//   - ql-* quicklog id 不是变更目录名，天然不命中（quick 关联另有 CLI 悬空守卫）。
// ---------------------------------------------------------------------------

/** 缺省扫描集：主链路 docs 两侧 + 变更文档。强制 skip 追加 archive/（归档文档是冻结
 *  历史事实，当时提名不追改）与 docs/prompt/（agent 指令模板，示例变更名 by-design 虚构） */
export const CHANGE_NAME_DEFAULT_PATHS = ['docs/**/*.md', '.sillyspec/docs/**/*.md', '.sillyspec/changes/**/*.md']
const CHANGE_NAME_FORCED_SKIP = ['.sillyspec/changes/archive', 'docs/prompt']

/** 变更名 token：日期前缀 + 字母开头 slug（≥3 字符） */
const CHANGE_NAME_TOKEN_RE = /(?<![A-Za-z0-9-])(\d{4}-\d{2}-\d{2}-[a-z][a-z0-9-]{2,})/g

/**
 * 纯函数：提取文本里的变更名提名 token（matchAll 对共享 /g 正则内部克隆，无 lastIndex 竞态）。
 * 紧随 `.md` 的 token 排除——那是文件名提及（.sillyspec/plans/ 计划快照、他仓 docs 路径），
 * 不是变更目录提名（目录提名后随 `/` 或独立成词）。
 * @param {string} text 行文本或全文
 * @returns {string[]} 名字列表（含重复，调用方自行聚合计数）
 */
export function collectChangeNameTokens(text) {
  const md = String(text || '')
  return [...md.matchAll(CHANGE_NAME_TOKEN_RE)]
    .filter(m => md.slice(m.index + m[0].length, m.index + m[0].length + 3).toLowerCase() !== '.md')
    .map(m => m[1])
}

/**
 * 变更名单收集：活跃目录 ∪ 归档目录（+ 调用方注入额 extraNames，如 DB 名单——DB 与目录
 * 历史上曾分叉，并集口径防假阳性）。目录缺失 → 跳过不抛。
 * @param {string} specBase 规范根（<root>/.sillyspec 或平台 specRoot）
 * @param {string[]} [extraNames]
 * @returns {Set<string>}
 */
export function collectKnownChangeNames(specBase, extraNames = []) {
  const names = new Set()
  for (const sub of ['changes', join('changes', 'archive')]) {
    try {
      for (const e of readdirSync(join(specBase, sub), { withFileTypes: true })) {
        if (e.isDirectory()) names.add(e.name)
      }
    } catch { /* 目录缺失 → 跳过 */ }
  }
  for (const n of extraNames) if (n && typeof n === 'string') names.add(n)
  return names
}

/**
 * IO 入口（advisory）：扫文档集报告悬空的变更名提名。不进 invalid 阻断链、不写盘。
 * @param {{ projectRoot: string, specBase?: string|null, paths?: string[]|null, skip?: string[]|null,
 *   knownFailures?: string[]|null, extraNames?: string[] }} opts
 *   paths 缺省 CHANGE_NAME_DEFAULT_PATHS（与主链路不同：多扫 .sillyspec/changes/——变更
 *   design/proposal 是实质依赖提名的主阵地）；skip 缺省读 local.yaml 并强制追加
 *   .sillyspec/changes/archive；knownFailures 缺省读 local.yaml known_failures
 * @returns {{ empty: boolean, scannedDocs: number, mentions: number, uniqueNames: number,
 *   findings: Array<{ doc: string, docLine: number, name: string, message: string }>,
 *   exempted: Array<{ key: string, name: string }> }}
 */
export function runChangeNameAdvisory(opts) {
  const { projectRoot, specBase = null, paths = null, skip = null, knownFailures = null, extraNames = [] } = opts || {}
  const emptyResult = { empty: true, scannedDocs: 0, mentions: 0, uniqueNames: 0, findings: [], exempted: [] }
  if (!projectRoot) return emptyResult

  const cfg = readDocsCheckConfig(projectRoot)
  const globs = paths || cfg.paths || CHANGE_NAME_DEFAULT_PATHS
  const skipList = [...(skip || cfg.skip || []), ...CHANGE_NAME_FORCED_SKIP]
  let failures = knownFailures
  if (!Array.isArray(failures)) {
    try {
      failures = extractKnownFailureKeys(readFileSync(join(projectRoot, '.sillyspec', 'local.yaml'), 'utf8'))
    } catch { failures = [] }
  }

  // 名单口径：本仓活跃∪归档 ∪ 调用方注入（如 DB 名）∪ 跨仓根（docs-check.cross_repo_roots
  // 已配置的兄弟仓——散文跨仓提名无 repo:// 标记，出现在任一已配置根的变更名录即有效；
  // 未配置根不参与，与 repo:// 行号校验的「未配映射跳过」同语义）
  const known = collectKnownChangeNames(specBase || join(projectRoot, '.sillyspec'), extraNames)
  for (const root of Object.values(cfg.crossRepoRoots || {})) {
    for (const n of collectKnownChangeNames(join(root, '.sillyspec'))) known.add(n)
  }

  const docs = new Set()
  for (const g of globs) for (const rel of walkGlob(projectRoot, g, skipList)) docs.add(rel)

  const findings = []
  const exempted = []
  const seenNames = new Set()
  let mentions = 0
  let scanned = 0
  for (const rel of [...docs].sort()) {
    let lines
    try { lines = readFileSync(join(projectRoot, rel), 'utf8').replace(/\r\n?/g, '\n').split('\n') } catch { continue }
    scanned++
    lines.forEach((line, i) => {
      for (const name of collectChangeNameTokens(line)) {
        mentions++
        seenNames.add(name)
        if (known.has(name)) continue
        if (failures.includes(`change-name.${name}`)) {
          exempted.push({ key: `change-name.${name}`, name })
          continue
        }
        findings.push({
          doc: rel, docLine: i + 1, name,
          message: `[${rel}:L${i + 1}] 提名「${name}」在活跃∪归档变更名单中不存在——拼错 / 改名未同步 / 他仓变更？确认后修正，或在 local.yaml known_failures 加 "change-name.${name}" 豁免（advisory 不阻断）`,
        })
      }
    })
  }
  findings.sort((a, b) => a.doc.localeCompare(b.doc) || a.docLine - b.docLine || a.name.localeCompare(b.name))
  return { empty: scanned === 0, scannedDocs: scanned, mentions, uniqueNames: seenNames.size, findings, exempted }
}

/**
 * 行号漂移自动重锚（quick --done 接线面，2026-09-08 用户反馈②）：活文档 file:line 硬编码
 * 随任何源码插入失效，每回手跑 `docs check --fix` 是机械活。本函数 = --fix 主链路的编程化
 * 封装：对给定文档集跑一次失效收集 → 取分类器判定确定性的条目（fixable 唯一/优选命中，
 * 与 index.js --fix 同源构造 fixes）→ applyFixes 写回 → 同口径复跑得回执。
 *
 * 边界（与 --fix 的既定红线一致）：歧义/零命中条目不动（无 --force 逃生口）；仅改写
 * fixable 条目的行号段，文件名与 token 原样。任何异常上抛由调用方 fail-open。
 *
 * @param {string} projectRoot 源码仓根
 * @param {string[]} docs 本次改动文档的相对路径列表（audit 口径：changedFiles 中的 .md）
 * @param {{ crossRepoRoots?: string[] }} [cfg] docs-check 配置（readDocsCheckConfig 产物）
 * @returns {{ applied: number, invalidBefore: number, invalidAfter: number, remaining: number }}
 *   applied=0 时 invalidBefore/After 同值（无可自动修条目，调用方维持纯 advisory）
 */
export function autoReanchorDocRefs(projectRoot, docs, cfg = {}) {
  // 与 index.js --fix 完全同口径（skip/keywordAssert 透传；undefined 时 runDocsCheck 解构
  // 默认值兜底：paths 缺省 glob、keywordAssert=true、exempt=true）
  const scope = { projectRoot, docs, skip: cfg.skip, keywordAssert: cfg.keywordAssert, crossRepoRoots: cfg.crossRepoRoots };
  const before = runDocsCheck(scope);
  const fixes = [];
  for (const inv of before.invalid) {
    if (inv.fix && inv.fix.fixable === true && Number.isInteger(inv.fix.newLine)) {
      fixes.push({ doc: inv.doc, docLine: inv.docLine, ref: inv.ref, newRef: inv.ref.replace(/(\d+)(?:-\d+)?$/, String(inv.fix.newLine)) });
    }
  }
  if (fixes.length === 0) {
    return { applied: 0, invalidBefore: before.invalid.length, invalidAfter: before.invalid.length, remaining: before.invalid.length };
  }
  const applied = applyFixes(projectRoot, fixes);
  const after = runDocsCheck(scope);
  return { applied: applied.applied, invalidBefore: before.invalid.length, invalidAfter: after.invalid.length, remaining: after.invalid.length };
}
