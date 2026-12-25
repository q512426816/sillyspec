/**
 * contract-reconcile.js — design「接口契约」节动词前缀行对账单一源（2026-11-29-flow-entry-table-acceptance）。
 *
 * 设计锚：D-002@v2（动词前缀四类 + 单 `--` + `-e` + `--untracked` 命令形态；异常不 fail-open——
 * Design Grill 阻断 1/2 实证：双 `--` 使第二个落 pathspec 位成空匹配、缺 --untracked 搜不到未
 * 跟踪新文件）、D-009@v2（删除/改签名排除面 ':!.sillyspec' ':!node_modules' ':!dist' 不排 .md；
 * .md 命中归 manual（用户 B-08 裁决）；测试文件引用算 drift；非 .md 命中 >20 降 manual）、R-13
 * （显式 spawnSync timeout 30s，error/signal/status∉{0,1} → manual 不折叠成 0 命中）。
 *
 * 纯模块——禁止 import flow.js；符号一律 -F -e 传参不拼 pathspec 位（防注入）。
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

/** 契约节动词行正则（动词后接空白或全角冒号——「- 行为：…」形态合法；非动词前缀行原样忽略不拒收）。 */
const CONTRACT_LINE_RE = /^-\s*(新增|删除|改签名|行为)(?:\s+|：)\s*(.*)$/

/** 残留 grep 排除面（D-009@v2：不含 *.md / docs——.md 归人判）。 */
const GREP_EXCLUDES = [':!.sillyspec', ':!node_modules', ':!dist']

/** 短词降人判阈值（非 .md 命中 > 此值判 manual——R-03 grep 符号名碰撞）。 */
const DRIFT_MANUAL_THRESHOLD = 20

/** git grep 超时（毫秒）——R-13。 */
const GREP_TIMEOUT_MS = 30000

/** 动词行提取：`sym` 与 `old` → `new` 与 @path（宽松匹配，提取不到的字段留 undefined 走人判）。 */
function extractSymbols(rest) {
  const out = {}
  // 字符类排除全角标点（坑 2026-11-30-flow-done-contract-path-misjudge）：`\s` 只匹配 ASCII
  // 空白——路径后紧跟的中文注记（`@path（shell 函数）`）里全角括号不终止捕获，path 吞进
  // `xxx.sh（shell` 整段 → existsSync 恒 false → 误报「文件不存在」（坑文归因 shell 符号/
  // monorepo 口径均不对——对账本就是 grep 制，shell 函数/仓根相对路径在 path 正确时可过）。
  const pathMatch = /@([^\s（）【】，、；：！？·""'']+)/.exec(rest)
  if (pathMatch) out.path = pathMatch[1]
  const ticks = [...rest.matchAll(/`([^`]+)`/g)].map((m) => m[1])
  if (ticks.length === 1) out.symbol = ticks[0]
  else if (ticks.length >= 2) { out.oldSymbol = ticks[0]; out.newSymbol = ticks[1]; out.symbol = ticks[0] }
  return out
}

/**
 * 代别判定（对偶 isEntryTableGeneration）：anchor 的 contract 节 lines 任一含「动词前缀」字样才对账
 * （存量 anchor 为自由文本指引 → false 跳过，零影响）。无 anchor 恒 false。
 */
export function isContractFormatGeneration(anchor) {
  if (!anchor || typeof anchor !== 'object') return false
  const dq = anchor.designQuestions
  const sections = dq && Array.isArray(dq.sections) ? dq.sections : null
  if (!sections) return false
  const contract = sections.find((s) => s && s.key === 'contract')
  if (!contract || !Array.isArray(contract.lines)) return false
  return contract.lines.some((l) => String(l || '').includes('动词前缀'))
}

/**
 * 执行 git grep（单 `--` + `-e` + `--untracked`；status 0=命中 / 1=零命中合法）。
 * @returns {{ok: boolean, hits: string[], error?: string}} 异常/超时 ok=false（调用方判 manual——R-13 fail-closed）。
 */
function gitGrep(cwd, symbol, pathspecs) {
  const args = ['grep', '--untracked', '-n', '-F', '-e', symbol, '--', ...pathspecs]
  let r
  try {
    r = spawnSync('git', args, { cwd, timeout: GREP_TIMEOUT_MS, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true })
  } catch (e) {
    return { ok: false, hits: [], error: `spawn 失败:${e.message || e}` }
  }
  if (r.error) return { ok: false, hits: [], error: `git grep 异常:${r.error.code || r.error.message || 'error'}` }
  if (r.signal) return { ok: false, hits: [], error: `git grep 异常:timeout(${r.signal})` }
  if (r.status !== 0 && r.status !== 1) {
    return { ok: false, hits: [], error: `git grep 异常:exit=${r.status}` }
  }
  const hits = String(r.stdout || '').split('\n').filter(Boolean)
  return { ok: true, hits }
}

/** 命中分拣（D-009@v2）：.md → manual；其余按阈值分 done(0)/drift(1..20)/manual(>20)。 */
function classifyHits(hits) {
  const mdHits = hits.filter((h) => /\.md(:|$)/.test(h))
  const codeHits = hits.filter((h) => !/\.md(:|$)/.test(h))
  return { mdHits, codeHits }
}

function manualItem(kind, rest, note) {
  return { kind, symbol: extractSymbols(rest).symbol || rest.slice(0, 60), verdict: 'manual', note }
}

/**
 * 对账主入口。
 * @param {{designText: string, anchor: object, cwd: string}} opts
 * @returns {{enabled: boolean, items: Array<{kind:string, symbol:string, path?:string, verdict:'done'|'drift'|'manual', hits?:string[], note?:string}>}}
 */
export function reconcileContract({ designText, anchor, cwd }) {
  // micro 极简变更消费者分支（2026-12-21-micro-spec-core）：micro_anchor 无 designQuestions 契约节 →
  // 跳过对账（enabled:false；调用方留痕）。合法锚仍按既有代别判定。
  if (anchor && typeof anchor === 'object' && !anchor.designQuestions && typeof anchor.title === 'string' && Array.isArray(anchor.criteria)) {
    return { enabled: false, items: [] }
  }
  if (!isContractFormatGeneration(anchor)) return { enabled: false, items: [] }
  const text = String(designText || '').replace(/\r\n/g, '\n')
  const lines = text.split('\n')
  const hIdx = lines.findIndex((l) => l.trim() === '## 接口契约')
  let end = hIdx === -1 ? -1 : lines.findIndex((l, i) => i > hIdx && /^##\s/.test(l))
  if (end === -1) end = lines.length
  const sectionLines = hIdx === -1 ? [] : lines.slice(hIdx + 1, end)

  const items = []
  for (const raw of sectionLines) {
    const m = CONTRACT_LINE_RE.exec(raw.trim())
    if (!m) continue // 非动词前缀行原样忽略
    const kind = m[1]
    const rest = m[2]
    const syms = extractSymbols(rest)

    if (kind === '行为') {
      items.push(manualItem(kind, rest, '行为类契约需人判（并入验收清单）'))
      continue
    }
    if (!syms.symbol) {
      items.push(manualItem(kind, rest, '未能从行内提取 `sym` 反引号符号——人判'))
      continue
    }

    if (kind === '新增') {
      if (!syms.path) { items.push(manualItem(kind, rest, '未提取到 @path——人判')); continue }
      if (!existsSync(`${cwd}/${syms.path}`)) {
        items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'drift', note: '文件不存在' })
        continue
      }
      const g = gitGrep(cwd, syms.symbol, [syms.path])
      if (!g.ok) { items.push(manualItem(kind, rest, g.error)); continue }
      items.push(g.hits.length > 0
        ? { kind, symbol: syms.symbol, path: syms.path, verdict: 'done' }
        : { kind, symbol: syms.symbol, path: syms.path, verdict: 'drift', note: '符号在声明路径零命中', hits: [] })
      continue
    }

    // 删除 / 改签名：排除面全仓 grep（改签名试两种形态：原样与去空白——调用方书写带不带空格都能命中）
    if (kind === '改签名') {
      // 坑 2026-12-15-contract-check-rename-type-false-positive：无参数签名的裸类型名
      // （单符号、无 `()`、无 `old → new` 新旧对）多为同名类型扩可选字段——旧形态 grep
      // 必命中定义/引用本身而恒保 drift 阻断收口；转 manual 交人判，不再按旧形态 grep。
      const _bareTypeOnly = !syms.newSymbol && !/[()]/.test(String(syms.symbol || ''))
      if (_bareTypeOnly) {
        items.push(manualItem(kind, rest, '裸类型名改签名（无参数签名且无新旧符号对）不做旧形态 grep 判定——同名类型扩字段等请人工确认'))
        continue
      }
      const variants = [...new Set([syms.symbol, syms.symbol.replace(/\s+/g, '')])]
      const results = variants.map((v) => gitGrep(cwd, v, GREP_EXCLUDES))
      const failed = results.find((g) => !g.ok)
      if (failed) { items.push(manualItem(kind, rest, failed.error)); continue }
      const hits = results.flatMap((g) => g.hits)
      const { mdHits, codeHits } = classifyHits(hits)
      if (mdHits.length > 0) {
        items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'manual', hits: mdHits, note: `.md 引用 ${mdHits.length} 处归人判（changelog/归档历史可忽略，现行文档/skills 引用须修）` })
      } else if (codeHits.length === 0) {
        items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'done' })
      } else if (codeHits.length > DRIFT_MANUAL_THRESHOLD) {
        items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'manual', hits: codeHits, note: `命中 ${codeHits.length} 处超阈值 ${DRIFT_MANUAL_THRESHOLD}——短词降人判` })
      } else {
        items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'drift', hits: codeHits, note: '旧形态仍有调用方未适配' })
      }
      continue
    }
    const g = gitGrep(cwd, syms.symbol, GREP_EXCLUDES)
    if (!g.ok) { items.push(manualItem(kind, rest, g.error)); continue }
    const { mdHits, codeHits } = classifyHits(g.hits)
    if (mdHits.length > 0) {
      // .md 命中归人判（用户 B-08 裁决：文档引用多为漂移信号，人判排除 changelog 历史记录）
      items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'manual', hits: mdHits, note: `.md 引用 ${mdHits.length} 处归人判（changelog/归档历史可忽略，现行文档/skills 引用须修）` })
      continue
    }
    if (codeHits.length === 0) {
      items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'done' })
    } else if (codeHits.length > DRIFT_MANUAL_THRESHOLD) {
      items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'manual', hits: codeHits, note: `命中 ${codeHits.length} 处超阈值 ${DRIFT_MANUAL_THRESHOLD}——短词降人判` })
    } else {
      items.push({ kind, symbol: syms.symbol, path: syms.path, verdict: 'drift', hits: codeHits, note: kind === '改签名' ? '旧形态仍有调用方未适配' : '被删符号仍有残留引用' })
    }
  }
  return { enabled: true, items }
}

/**
 * 验收清单「契约需人判」行渲染纯函数（2026-12-03-closeout-guidance-polish FR-04）。
 * kind=行为 的 manual 行与入口表「入口 → 预期行为」语义重叠、且 📋 契约对账段已逐行 🙋 显示过
 * ——验收清单折叠为一行计数（信息不丢、重复消除）；符号类（新增/删除/改签名）照旧逐行，
 * 行形态与旧模板逐字一致（`   ☐ 契约需人判：[kind] symbol——note`）。flow.js 只负责逐行打印。
 * 非 verdict=manual 项与非对象项静默跳过（调用方通常已 filter，此处双保险）。
 * @param {Array<{kind?:string, symbol?:string, verdict?:string, note?:string}>} manualItems
 * @returns {string[]}
 */
export function renderManualContractLines(manualItems) {
  const list = Array.isArray(manualItems) ? manualItems : []
  const lines = []
  let behaviorCount = 0
  for (const m of list) {
    if (!m || typeof m !== 'object' || m.verdict !== 'manual') continue
    if (m.kind === '行为') { behaviorCount++; continue }
    lines.push(`   ☐ 契约需人判：[${m.kind}] ${m.symbol || ''}${m.note ? `——${m.note}` : ''}`)
  }
  if (behaviorCount > 0) lines.push(`   ☐ 行为契约 ${behaviorCount} 条需人判（见上方入口表 / 📋 契约对账段）`)
  return lines
}
