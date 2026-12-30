/**
 * verify-plan-dedup.js — 同轮统一验证计划覆盖合并（2026-12-30-verify-plan-dedup-and-reuse FR-01）。
 *
 * 背景：统一验证计划的去重键是六维完整命令（repo/cwd/command/env/timeoutMs/shell 全等才合并）。
 * 显式 `--verify` 命令与动态子集 inferred 命令文件集合部分/完全重叠但命令串不同（如 --verify
 * `node --test f1..f15` 与动态子集 `node --test --test-reporter=... f1 x y`）→ 同轮重复执行。
 *
 * 原则（可证明等价才合并，否则 fail-closed 原样不裁剪）：
 * 1. 只解析「已知测试 runner + 纯文件列表」形态——`node --test` / `pytest` /
 *    `vitest run` / `jest`；含 shell 控制字符（&& || ; | > < 反引号 $() 换行）或未知 runner →
 *    null（不可证明等价）。
 * 2. 等价判定：同 repo / cwd / env（六维比较）+ 同 runner + 语义 flag 集合完全相等；
 *    仅豁免「输出格式类中性 flag」白名单差异（node: --test-reporter / --test-reporter-destination；
 *    pytest: -q/--quiet/--tb=；vitest: --reporter=）。
 * 3. 合并方向：required 项（ad-hoc / named，恒执行、失败必阻断）作为覆盖者；inferred-only 且
 *    非 required 项作为被覆盖者。被覆盖者整项转 presetStatus=skipped（presetReason 留原因），
 *    未覆盖的剩余文件并入覆盖者 command 尾部一次执行（覆盖者自身文件原样保留）。
 * 4. 多项覆盖者 / 多项被覆盖者：逐个尝试，选第一个可等价且相交的覆盖者；同一覆盖者可多次追加。
 * 5. 合并后重算 dedupKey（makeVerifyDedupKey）与 planHash（canonicalVerifyPlanHash）——
 *    与 buildVerifyPlan 同源算法，保证对账（expected_items 投影）一致。
 */
import { makeVerifyDedupKey, canonicalVerifyPlanHash } from './verify-plan.js'

/** 中性输出格式 flag（不改变测试执行/筛选语义，仅影响输出形态）。 */
const NODE_FORMAT_FLAG_PREFIXES = ['--test-reporter=', '--test-reporter-destination=']
const PYTEST_FORMAT_FLAG_NAMES = new Set(['-q', '--quiet'])

/** 命令 tokenize：空白分隔 + 单/双引号包裹；引号外出现 shell 控制字符 → null（不可证明等价）。 */
function tokenizeCommand(command) {
  const s = String(command || '')
  const out = []
  let i = 0
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++
    if (i >= s.length) break
    const start = i
    let value = ''
    while (i < s.length && !/\s/.test(s[i])) {
      const ch = s[i]
      if (ch === '"' || ch === "'") {
        const q = ch
        i++
        while (i < s.length && s[i] !== q) { value += s[i]; i++ }
        if (i >= s.length) return null // 未闭合引号
        i++
      } else {
        if ('&|;><`$()\n\r'.includes(ch)) return null
        value += ch
        i++
      }
    }
    out.push({ raw: s.slice(start, i), value })
  }
  return out.length > 0 ? out : null
}

const normalizeFile = (v) => String(v).replace(/\\/g, '/').replace(/^\.\//, '')

/**
 * 解析「已知测试 runner + 纯文件列表」命令；不可证明/不认识 → null。
 * @param {{ command?: string }} opts
 * @returns {{ runner: string, fileTokens: Array<{raw:string, value:string}>, nonFileTokens: string[], semanticFlags: string[], formatFlags: string[] } | null}
 */
export function parseTestRunnerCommand({ command = '' } = {}) {
  const tokens = tokenizeCommand(command)
  if (!tokens) return null
  const v = tokens.map((t) => t.value)
  if (v.length < 2) return null

  let runner = null
  let prefixEnd = -1
  if (v[0] === 'node' && v.includes('--test')) runner = 'node-test'
  else if (v[0] === 'pytest') { runner = 'pytest'; prefixEnd = 0 }
  else if ((v[0] === 'python' || v[0] === 'python3') && v[1] === '-m' && v[2] === 'pytest') { runner = 'pytest'; prefixEnd = 2 }
  else if (v[0] === 'uv' && v[1] === 'run' && v[2] === 'pytest') { runner = 'pytest'; prefixEnd = 2 }
  else if (v[0] === 'vitest') runner = 'vitest'
  else if (v[0] === 'jest') runner = 'jest'
  if (!runner) return null

  const nonFileTokens = []
  const fileTokens = []
  const semanticFlags = []
  const formatFlags = []
  const semanticSet = new Map() // 归一语义 flag 多重集合（排序后比较）
  const pushSemantic = (flag) => semanticSet.set(flag, (semanticSet.get(flag) || 0) + 1)

  if (runner === 'node-test') {
    nonFileTokens.push(tokens[0].raw)
    let sawTest = false
    for (let i = 1; i < tokens.length; i++) {
      const tk = tokens[i]
      const val = tk.value
      if (val === '--test') { sawTest = true; nonFileTokens.push(tk.raw); continue }
      if (val.startsWith('--test-reporter=') || val.startsWith('--test-reporter-destination=')) {
        formatFlags.push(val); nonFileTokens.push(tk.raw); continue
      }
      if (val === '--test-reporter' || val === '--test-reporter-destination') {
        if (i + 1 >= tokens.length) return null
        const nxt = tokens[i + 1]
        formatFlags.push(`${val}=${nxt.value}`)
        nonFileTokens.push(tk.raw, nxt.raw)
        i++
        continue
      }
      if (val.startsWith('-')) {
        // 值型/布尔型无法区分的 flag（无 = 且非中性格式白名单）→ fail-closed 不解析：
        // 如 `--env-file .env` / `--import tsx` 的取值 token 会被误当测试文件（且不同取值会被误判等价）。
        if (!val.includes('=')) return null
        pushSemantic(val); semanticFlags.push(val); nonFileTokens.push(tk.raw); continue
      }
      fileTokens.push(tk)
    }
    if (!sawTest) return null
  } else if (runner === 'pytest') {
    for (let i = 0; i <= prefixEnd; i++) nonFileTokens.push(tokens[i].raw)
    for (let i = prefixEnd + 1; i < tokens.length; i++) {
      const tk = tokens[i]
      const val = tk.value
      if (PYTEST_FORMAT_FLAG_NAMES.has(val)) { formatFlags.push(val); nonFileTokens.push(tk.raw); continue }
      if (val.startsWith('--tb=')) { formatFlags.push(val); nonFileTokens.push(tk.raw); continue }
      if (val === '--tb' && i + 1 < tokens.length) { formatFlags.push(`--tb=${tokens[i + 1].value}`); nonFileTokens.push(tk.raw, tokens[i + 1].raw); i++; continue }
      if (val.startsWith('-')) {
        // 未知 flag（如 `-k foo` 空格取值 / `-x` 布尔）无法判类 → fail-closed 不解析
        if (!val.includes('=')) return null
        pushSemantic(val); semanticFlags.push(val); nonFileTokens.push(tk.raw); continue
      }
      fileTokens.push(tk)
    }
  } else if (runner === 'vitest') {
    nonFileTokens.push(tokens[0].raw)
    let start = 1
    if (v[1] === 'run') { nonFileTokens.push(tokens[1].raw); start = 2 }
    for (let i = start; i < tokens.length; i++) {
      const tk = tokens[i]
      const val = tk.value
      if (val.startsWith('--reporter=')) { formatFlags.push(val); nonFileTokens.push(tk.raw); continue }
      if (val === '--reporter' && i + 1 < tokens.length) { formatFlags.push(`--reporter=${tokens[i + 1].value}`); nonFileTokens.push(tk.raw, tokens[i + 1].raw); i++; continue }
      if (val.startsWith('-')) {
        if (!val.includes('=')) return null // 未知 flag 可能空格取值（如 -t name）→ fail-closed
        pushSemantic(val); semanticFlags.push(val); nonFileTokens.push(tk.raw); continue
      }
      fileTokens.push(tk)
    }
  } else if (runner === 'jest') {
    nonFileTokens.push(tokens[0].raw)
    for (let i = 1; i < tokens.length; i++) {
      const tk = tokens[i]
      const val = tk.value
      if (val.startsWith('--reporters=')) { formatFlags.push(val); nonFileTokens.push(tk.raw); continue }
      if (val === '--reporters' && i + 1 < tokens.length) { formatFlags.push(`--reporters=${tokens[i + 1].value}`); nonFileTokens.push(tk.raw, tokens[i + 1].raw); i++; continue }
      if (val.startsWith('-')) {
        if (!val.includes('=')) return null // 未知 flag 可能空格取值（如 --testPathPattern dir）→ fail-closed
        pushSemantic(val); semanticFlags.push(val); nonFileTokens.push(tk.raw); continue
      }
      fileTokens.push(tk)
    }
  }
  if (fileTokens.length === 0) return null // 无文件列表（如 node --test 全量）→ 不参与等价合并
  return {
    runner,
    fileTokens,
    nonFileTokens,
    semanticFlags: [...semanticSet.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([f, n]) => `${f}×${n}`),
    formatFlags: [...formatFlags].sort(),
  }
}

/**
 * 两项是否可证明「同一测试执行语义」（用于同轮覆盖合并）：
 * 同 repo/cwd/env、同 runner、语义 flag 多重集合完全相等（中性格式 flag 忽略）。
 * @returns {{ equivalent: boolean, reasons: string[] }}
 */
export function sameRunnerEquivalent({ a = null, b = null } = {}) {
  const reasons = []
  if (!a || !b) return { equivalent: false, reasons: ['unparseable'] }
  if ((a.repo ?? 'main') !== (b.repo ?? 'main')) reasons.push('repo_mismatch')
  if ((a.cwd ?? '') !== (b.cwd ?? '')) reasons.push('cwd_mismatch')
  if (JSON.stringify(a.env ?? null) !== JSON.stringify(b.env ?? null)) reasons.push('env_mismatch')
  if (a.runner !== b.runner) reasons.push('runner_mismatch')
  if (JSON.stringify(a.semanticFlags || []) !== JSON.stringify(b.semanticFlags || [])) reasons.push('flags_mismatch')
  return { equivalent: reasons.length === 0, reasons }
}

function parseItem(item) {
  const p = parseTestRunnerCommand({ command: item.command })
  if (!p) return null
  return { ...p, repo: item.repo ?? 'main', cwd: item.cwd ?? '', env: item.env ?? null }
}

/**
 * 同轮覆盖合并：inferred-only 非 required 项被 required（ad-hoc/named）等价命令覆盖时，
 * 整项转 skipped 并把未覆盖文件并入覆盖者 command；不可证明等价 → 原样不裁剪。
 * @param {{ items?: Array<object>, inferred?: Array<object> | null }} opts
 * @returns {{ items: Array<object>, inferred: Array<object>, decisions: Array<object>, changed: boolean, planHash: string }}
 */
export function applySameRoundCoverage({ items = [], inferred = null } = {}) {
  const list = Array.isArray(items) ? items.map((it) => ({ ...it })) : []
  const inferredCopy = Array.isArray(inferred) ? inferred.map((e) => (e && typeof e === 'object' ? { ...e } : e)) : []
  const decisions = []
  let changed = false

  const covers = []
  const targets = []
  for (const it of list) {
    if (!it || typeof it.command !== 'string' || !it.command.trim()) continue
    const sources = Array.isArray(it.sources) ? it.sources : []
    if (it.required === true) {
      const p = parseItem(it)
      covers.push({ it, p })
    } else if (sources.length > 0 && sources.every((s) => s === 'inferred') && it.presetStatus !== 'skipped') {
      targets.push(it)
    }
  }

  for (const target of targets) {
    const tp = parseItem(target)
    if (!tp) { decisions.push({ name: target.name, action: 'kept', reason: 'target_unparseable' }); continue }
    const targetFileSet = new Set(tp.fileTokens.map((t) => normalizeFile(t.value)))
    let merged = null
    for (const cov of covers) {
      if (!cov.p) continue
      const eq = sameRunnerEquivalent({ a: cov.p, b: tp })
      if (!eq.equivalent) continue
      const coverFiles = new Set(cov.p.fileTokens.map((t) => normalizeFile(t.value)))
      const remaining = tp.fileTokens.filter((t) => !coverFiles.has(normalizeFile(t.value)))
      const coveredCount = targetFileSet.size - new Set(remaining.map((t) => normalizeFile(t.value))).size
      if (coveredCount <= 0) continue
      merged = { cov, remaining, coverFiles }
      break
    }
    if (!merged) { decisions.push({ name: target.name, action: 'kept', reason: 'no_equivalent_required_cover' }); continue }
    const { cov, remaining, coverFiles } = merged
    // 命令长度守门（design 风险节：合并后命令长度超阈则放弃合并；保守 7000 < Windows cmd 8191 上限）
    if (remaining.length > 0) {
      const prospectiveLen = [...cov.p.nonFileTokens, ...cov.p.fileTokens.map((t) => t.raw), ...remaining.map((t) => t.raw)].join(' ').length
      if (prospectiveLen > 7000) { decisions.push({ name: target.name, action: 'kept', reason: 'command_too_long' }); continue }
    }
    // 目标项整项 skipped（被覆盖文件已在覆盖者命令里，剩余文件并入覆盖者命令）
    const coveredList = tp.fileTokens.filter((t) => coverFiles.has(normalizeFile(t.value))).map((t) => normalizeFile(t.value))
    target.presetStatus = 'skipped'
    target.presetReason = remaining.length === 0
      ? `同轮覆盖：${target.name} 的全部 ${targetFileSet.size} 个文件已由 ${cov.it.name}（${(cov.it.sources || []).join('/')}）等价命令覆盖——不重复执行`
      : `同轮覆盖：${target.name} 的 ${coveredList.length}/${targetFileSet.size} 个文件已由 ${cov.it.name}（${(cov.it.sources || []).join('/')}）覆盖，剩余 ${remaining.length} 个文件并入其命令一次执行`
    if (remaining.length > 0) {
      const nextFileTokens = [...cov.p.fileTokens, ...remaining]
      const nextCommand = [...cov.p.nonFileTokens, ...nextFileTokens.map((t) => t.raw)].join(' ')
      cov.it.command = nextCommand
      cov.it.dedupKey = makeVerifyDedupKey({
        repo: cov.it.repo ?? 'main',
        cwd: cov.it.cwd ?? '',
        command: nextCommand,
        env: cov.it.env,
        timeoutMs: cov.it.timeoutMs,
        shell: cov.it.shell,
      })
      cov.p = { ...cov.p, fileTokens: nextFileTokens, command: nextCommand }
      decisions.push({ name: target.name, action: 'covered-merged', coveredBy: cov.it.name, coveredFiles: coveredList, mergedFiles: remaining.map((t) => normalizeFile(t.value)) })
    } else {
      decisions.push({ name: target.name, action: 'covered-skipped', coveredBy: cov.it.name, coveredFiles: coveredList })
    }
    // 同步 inferred entries：gate 的 precomputedRoles 依赖 entry.presetStatus === 'skipped'
    if (inferredCopy.length > 0) {
      for (const ent of inferredCopy) {
        if (!ent || typeof ent !== 'object') continue
        if (ent.name === target.name) {
          ent.presetStatus = 'skipped'
          ent.presetReason = target.presetReason
        }
      }
    }
    changed = true
  }

  return {
    items: list,
    inferred: inferredCopy,
    decisions,
    changed,
    planHash: canonicalVerifyPlanHash(list),
  }
}
