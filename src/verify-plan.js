/**
 * verify-plan.js — 统一验证计划执行器（2026-12-21-micro-spec-core Phase 0）。
 *
 * 三源同一执行器（父包 D-021@v2）：动态测试推断面 inferred ∪ local.yaml checks named ∪
 * flow done --verify 临时项 ad-hoc。去重键 = sha256(规范化 JSON 六维：repo / cwd / command /
 * env / timeoutMs / shell)（父包 D-019@v2：任一维不同即不同项）；同键合并 sources 并集、
 * required 取或（任一来源为 named / ad-hoc 即 true）。合并项执行通道优先序
 * ad-hoc > named > inferred：命中 named / ad-hoc 的合并项在主仓 cwd 以子进程 shell 执行，
 * 不走可能在隔离快照中运行的 inferred 适配器；仅 inferred 来源的项走 runner 适配器。
 *
 * 证据四元组 meta（父包 D-020@v2）：planHash / codeVersion（head + patchSha256 | dirtyFaceHash）/
 * anchorHash / checksConfigHash——实质漂移使旧证据失效（revalidateVerifyEvidence），非实质漂移
 * （时间戳、日志路径）不在 meta 内自然不失效。
 *
 * 充分性判定（父包 D-018@v2，仅 micro 调用方启用）：executed 且 exit 0 的项数为 0 → 不充分。
 * 本模块只给纯函数与执行器，不做模式门控——门控在调用方（flow done ledger 子步）。
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync, readFileSync, statSync, existsSync, readdirSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { readGitStatusZ } from './git-helper.js'
import { evaluateVerifyEvidence as evaluateVerifyEvidenceShared, compareVerifyEvidenceMeta } from './flow-state.js'
import { buildVerifyFailureDiagnosis } from './verify-diagnosis.js'

export { evaluateVerifyEvidence } from './flow-state.js'

const sha256Hex = (text) => createHash('sha256').update(text).digest('hex')

function sortShallow(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj
  const out = {}
  for (const k of Object.keys(obj).sort()) out[k] = obj[k]
  return out
}

function resolveItemCwd(baseCwd, itemCwd) {
  if (!itemCwd) return baseCwd || ''
  return join(baseCwd || '', String(itemCwd))
}

/** 六维去重键（父包 D-019@v2）：任一一维不同即不同项，不得仅按命令串去重。 */
function makeDedupKey({ repo, cwd, command, env, timeoutMs, shell }) {
  return sha256Hex(JSON.stringify({
    repo: repo ?? 'main',
    cwd: cwd ?? '',
    command: command ?? '',
    env: env ? sortShallow(env) : null,
    timeoutMs: timeoutMs ?? null,
    shell: shell ?? null,
  }))
}

function canonicalPlanItems(items) {
  return (items || [])
    .map((it) => ({
      name: it.name,
      sources: [...(it.sources || [])].sort(),
      required: it.required === true,
      repo: it.repo ?? 'main',
      cwd: it.cwd ?? '',
      command: it.command ?? '',
      env: it.env ? sortShallow(it.env) : null,
      timeoutMs: it.timeoutMs ?? null,
      shell: it.shell ?? null,
      dedupKey: it.dedupKey ?? '',
      execChannel: it.execChannel ?? 'shell',
      presetStatus: it.presetStatus ?? null,
    }))
    .sort((a, b) => String(a.dedupKey).localeCompare(String(b.dedupKey)))
}

function canonicalPlanHash(items) {
  return sha256Hex(JSON.stringify(canonicalPlanItems(items)))
}

/**
 * 归一三源为去重后的验证计划（纯函数）。
 * @param {{ inferred?: Array<object>, checksConfig?: object, adHoc?: Array<string|object>, cwd?: string }} opts
 * @returns {{ items: Array<object>, errors: string[], planHash: string }}
 */
export function buildVerifyPlan({ inferred = [], checksConfig = {}, adHoc = [], cwd = '' } = {}) {
  const errors = []
  const merged = new Map()

  const add = (raw, source) => {
    const command = typeof raw.command === 'string' ? raw.command : ''
    if (!command.trim()) {
      errors.push(`${source} 项「${raw.name || '(unnamed)'}」缺少可执行 command 字符串`)
      return
    }
    const repo = raw.repo || 'main'
    const itemCwd = resolveItemCwd(cwd, raw.cwd)
    const env = raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env) ? sortShallow(raw.env) : undefined
    const timeoutMs = raw.timeoutMs ?? raw.timeout_ms ?? undefined
    const shell = raw.shell ?? undefined
    const dedupKey = makeDedupKey({ repo, cwd: itemCwd, command, env, timeoutMs, shell })
    const prev = merged.get(dedupKey)
    if (prev) {
      if (!prev.sources.includes(source)) prev.sources.push(source)
      if (source !== 'inferred') {
        prev.required = true
        prev.execChannel = 'shell'
      }
      return
    }
    merged.set(dedupKey, {
      name: raw.name || `${source}-${merged.size + 1}`,
      sources: [source],
      required: source === 'named' || source === 'ad-hoc',
      repo,
      cwd: itemCwd,
      command,
      ...(env ? { env } : {}),
      ...(timeoutMs != null ? { timeoutMs } : {}),
      ...(shell != null ? { shell } : {}),
      dedupKey,
      execChannel: source === 'inferred' ? 'adapter' : 'shell',
      ...(raw.presetStatus === 'skipped' ? { presetStatus: 'skipped', ...(raw.presetReason ? { presetReason: String(raw.presetReason) } : {}) } : {}),
    })
  }

  // 通道优先序 ad-hoc > named > inferred：先加高优先来源，同键合并后 name / execChannel 取高优先
  const adHocList = Array.isArray(adHoc) ? adHoc : []
  adHocList.forEach((entry, i) => {
    if (typeof entry === 'string') add({ name: `ad-hoc-${i + 1}`, command: entry }, 'ad-hoc')
    else if (entry && typeof entry === 'object') add({ ...entry, name: entry.name || `ad-hoc-${i + 1}` }, 'ad-hoc')
    else errors.push(`ad-hoc 第 ${i + 1} 条不可解析（需命令字符串或对象）`)
  })

  if (checksConfig && typeof checksConfig === 'object' && !Array.isArray(checksConfig)) {
    for (const [name, def] of Object.entries(checksConfig)) {
      if (!def || typeof def !== 'object' || typeof def.command !== 'string') {
        errors.push(`named 项「checks.${name}」不可解析：command 缺失或非字符串`)
        continue
      }
      add({ name, command: def.command, cwd: def.cwd, env: def.env, timeoutMs: def.timeout_ms ?? def.timeoutMs, repo: def.repo }, 'named')
    }
  } else if (checksConfig != null) {
    errors.push('checksConfig 必须是 名称→配置 的键值映射')
  }

  for (const entry of Array.isArray(inferred) ? inferred : []) {
    if (!entry || typeof entry !== 'object') {
      errors.push('inferred 项不可解析（需对象）')
      continue
    }
    add({ ...entry, name: entry.name || 'inferred' }, 'inferred')
  }

  const items = [...merged.values()]
  return { items, errors, planHash: canonicalPlanHash(items) }
}

function sanitizeName(name) {
  return String(name || 'item').replace(/[^a-zA-Z0-9._-]+/g, '_')
}

function runShellItem({ item, cwd, changeName, limit }) {
  return new Promise((resolve) => {
    const started = Date.now()
    const itemCwd = item.cwd || cwd || process.cwd()
    const isWin = process.platform === 'win32'
    const base = {
      name: item.name,
      sources: [...(item.sources || [])],
      required: item.required === true,
      repo: item.repo ?? 'main',
      cwd: itemCwd,
      command: item.command,
      dedupKey: item.dedupKey ?? '',
      presetStatus: item.presetStatus ?? null,
    }
    let child
    try {
      child = spawn(item.command, [], {
        cwd: itemCwd,
        env: { ...process.env, ...(item.env || {}) },
        shell: true,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      const errMsg = String(e?.message || e)
      const dur = Date.now() - started
      let diagnosis = null
      try {
        diagnosis = buildVerifyFailureDiagnosis({
          change: changeName, ranAt: new Date().toISOString(),
          items: [{ name: item.name, kind: 'shell', command: item.command, cwd: itemCwd, exitCode: null, durationMs: dur, status: 'failed', output: '', error: errMsg }],
        })
      } catch { diagnosis = null }
      resolve({ ...base, exitCode: null, durationMs: dur, outputSha256: null, logPath: null, status: 'failed', error: errMsg, ...(diagnosis ? { diagnosis } : {}) })
      return
    }
    const chunks = []
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      try {
        if (isWin && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
        else child.kill('SIGKILL')
      } catch { /* best-effort kill */ }
    }, Math.max(1, Number(limit) || 600000))
    const finish = (extra) => {
      clearTimeout(timer)
      const buf = Buffer.concat(chunks)
      let logPath = null
      try {
        const logDir = join(cwd || itemCwd, '.sillyspec', '.runtime', 'logs')
        mkdirSync(logDir, { recursive: true })
        logPath = join(logDir, `verify-plan-${sanitizeName(changeName)}-${sanitizeName(item.name)}.log`)
        writeFileSync(logPath, buf)
      } catch { logPath = null }
      const durationMs = Date.now() - started
      const status = extra && extra.status ? extra.status : (extra && extra.exitCode === 0 ? 'executed' : 'failed')
      // 失败诊断（2026-12-30-verify-failure-diagnosis）：失败时由全量输出生成诊断（成功不增字段）
      let diagnosis = null
      if (status === 'failed') {
        try {
          diagnosis = buildVerifyFailureDiagnosis({
            change: changeName, ranAt: new Date().toISOString(),
            items: [{
              name: item.name, kind: 'shell', command: item.command, cwd: itemCwd,
              exitCode: extra && extra.exitCode != null ? extra.exitCode : null,
              signal: extra && extra.signal ? extra.signal : null,
              timedOut: !!(extra && extra.timedOut), durationMs, status: 'failed',
              output: buf.toString('utf8'), logPath, error: extra && extra.error ? extra.error : null,
            }],
          })
        } catch { diagnosis = null }
      }
      resolve({ ...base, durationMs, outputSha256: sha256Hex(buf), logPath, ...extra, ...(diagnosis ? { diagnosis } : {}) })
    }
    child.stdout.on('data', (d) => chunks.push(Buffer.from(d)))
    child.stderr.on('data', (d) => chunks.push(Buffer.from(d)))
    child.on('error', (err) => finish({ exitCode: null, status: 'failed', error: String(err?.message || err) }))
    child.on('close', (code, signal) => {
      const ok = !timedOut && code === 0
      finish({
        exitCode: timedOut ? null : code,
        status: ok ? 'executed' : 'failed',
        ...(timedOut ? { timedOut: true } : {}),
        ...(signal ? { signal } : {}),
      })
    })
  })
}

/**
 * 执行验证计划。named / ad-hoc 合并项走子进程 shell（主仓 cwd）；仅 inferred 项走 runner 适配器。
 * @param {{ items: Array<object> } | Array<object>} plan
 * @param {{ cwd?: string, timeoutMs?: number, runner?: Function|null, testStrategy?: string|null, changeName?: string }} opts
 * @returns {Promise<Array<object>>} VerifyEvidence[]
 */
export async function runVerifyPlan(plan, { cwd = '', timeoutMs = 600000, runner = null, testStrategy = null, changeName = 'change', precomputedCommands = null, reusableEvidence = null } = {}) {
  const items = Array.isArray(plan) ? plan : (plan?.items || [])
  const out = []
  let itemIndex = -1
  for (const item of items) {
    itemIndex += 1
    const itemCwd = item.cwd || cwd || ''
    // 跨轮按项复用（2026-12-25-agent-efficiency-review-fix FR-03，D-005@v2）：五条件满足的既有证据直接产出（reused:true），
    // 顺序先于同轮 precomputedCommands 与真执行；不传 reusableEvidence 时逐字旧逻辑。
    const reusable = reusableEvidence && typeof reusableEvidence === 'object' ? reusableEvidence[itemIndex] : null
    if (reusable && reusable.reused === true && reusable.status === 'executed' && reusable.exitCode === 0) {
      out.push({
        name: item.name,
        sources: [...(item.sources || [])],
        required: item.required === true,
        repo: item.repo ?? 'main',
        cwd: itemCwd,
        command: item.command,
        dedupKey: item.dedupKey ?? '',
        presetStatus: item.presetStatus ?? null,
        exitCode: reusable.exitCode,
        durationMs: typeof reusable.durationMs === 'number' ? reusable.durationMs : 0,
        outputSha256: reusable.outputSha256 || null,
        logPath: reusable.logPath || null,
        status: 'executed',
        reused: true,
        reusedFrom: reusable.reusedFrom || null,
      })
      continue
    }
    // 策略跳过只作用于非 required 的 inferred-only 项（父包 D-018@v2：显式项不被 skip 覆盖）
    const inferredOnly = (item.sources || []).every((s) => s === 'inferred')
    if (testStrategy === 'skip' && item.required !== true && inferredOnly) {
      out.push({
        name: item.name,
        sources: [...(item.sources || [])],
        required: false,
        repo: item.repo ?? 'main',
        cwd: itemCwd,
        command: item.command,
        dedupKey: item.dedupKey ?? '',
        presetStatus: item.presetStatus ?? null,
        exitCode: null,
        durationMs: 0,
        outputSha256: null,
        logPath: null,
        status: 'skipped',
      })
      continue
    }
    // 预解析即判定跳过（P0-1）：沿用真实 skipped 状态，不得伪造为 executed
    if (item.presetStatus === 'skipped') {
      out.push({
        name: item.name,
        sources: [...(item.sources || [])],
        required: item.required === true,
        repo: item.repo ?? 'main',
        cwd: itemCwd,
        command: item.command,
        dedupKey: item.dedupKey ?? '',
        presetStatus: 'skipped',
        exitCode: null,
        durationMs: 0,
        outputSha256: null,
        logPath: null,
        status: 'skipped',
        ...(item.presetReason ? { reason: String(item.presetReason) } : {}),
      })
      continue
    }
    // 已预计算命令结果（如 archive 门复用已跑缓存 test/lint 结果且 merged 项同一命令 → 不再重复执行）
    if (precomputedCommands && item.execChannel === 'shell' && typeof item.command === 'string' && Object.prototype.hasOwnProperty.call(precomputedCommands, item.command)) {
      const pre = precomputedCommands[item.command] || {}
      const preStatus = ['executed', 'skipped', 'failed'].includes(pre.status) ? pre.status : 'executed'
      out.push({
        name: item.name,
        sources: [...(item.sources || [])],
        required: item.required === true,
        repo: item.repo ?? 'main',
        cwd: itemCwd,
        command: item.command,
        dedupKey: item.dedupKey ?? '',
        presetStatus: item.presetStatus ?? null,
        exitCode: typeof pre.exitCode === 'number' ? pre.exitCode : (preStatus === 'executed' ? 0 : null),
        durationMs: typeof pre.durationMs === 'number' ? pre.durationMs : 0,
        outputSha256: pre.outputSha256 || null,
        logPath: pre.logPath || null,
        status: preStatus,
        ...(pre.reason ? { reason: String(pre.reason) } : {}),
      })
      continue
    }
    if (item.execChannel === 'adapter') {
      const started = Date.now()
      const base = {
        name: item.name,
        sources: [...(item.sources || [])],
        required: item.required === true,
        repo: item.repo ?? 'main',
        cwd: itemCwd,
        command: item.command,
        dedupKey: item.dedupKey ?? '',
        presetStatus: item.presetStatus ?? null,
      }
      if (typeof runner !== 'function') {
        out.push({ ...base, exitCode: null, durationMs: Date.now() - started, outputSha256: null, logPath: null, status: 'failed', error: 'runner_missing' })
        continue
      }
      try {
        // 第二参透传已执行证据：混合通道（inferred 角色合入 shell 后另角色走 adapter）gate 需据此免重复执行
        const r = (await runner(item, { evidence: out })) || {}
        const exitCode = typeof r.exitCode === 'number' ? r.exitCode : null
        const output = typeof r.output === 'string' ? r.output : `${r.stdout || ''}${r.stderr || ''}`
        const outputSha256 = typeof r.outputSha256 === 'string' ? r.outputSha256 : (output ? sha256Hex(output) : null)
        // P0-1：runner 返回的真实执行状态优先（执行中 / 跳过 / 失败），不得把 skipped 当 executed。
        let status = ['executed', 'skipped', 'failed'].includes(r.status) ? r.status : null
        if (!status) status = exitCode === 0 ? 'executed' : 'failed'
        if (status === 'executed' && exitCode !== 0) status = 'failed'
        const exitOut = status === 'executed' ? (exitCode ?? 0) : exitCode
        out.push({
          ...base,
          ...(typeof r.command === 'string' && r.command.trim() ? { command: r.command } : {}),
          exitCode: exitOut,
          durationMs: typeof r.durationMs === 'number' ? r.durationMs : Date.now() - started,
          outputSha256,
          logPath: r.logPath || null,
          status,
          ...(r.reason ? { reason: String(r.reason) } : {}),
          ...(r.diagnosis ? { diagnosis: r.diagnosis } : {}),
        })
      } catch (e) {
        out.push({ ...base, exitCode: null, durationMs: Date.now() - started, outputSha256: null, logPath: null, status: 'failed', error: String(e?.message || e) })
      }
      continue
    }
    const limit = item.timeoutMs ?? timeoutMs ?? 600000
    out.push(await runShellItem({ item, cwd, changeName, limit }))
  }
  return out
}

/**
 * 验证充分性（父包 D-018@v2）：executed 且 exit 0 计数为 0 → 不充分（仅 micro 调用方启用硬门）。
 * 任一 failed 项（含非 required 的 inferred test / lint）→ 不充分——一红一绿不得由「另有通过项」凑出 sufficient（B-01）。
 */
export function assessVerifySufficiency(evidence) {
  const list = Array.isArray(evidence) ? evidence : []
  const failed = list.filter((e) => e && e.status === 'failed')
  const executedPassed = list.filter((e) => e && e.status === 'executed' && e.exitCode === 0).length
  if (failed.length > 0) {
    return { sufficient: false, executedPassed, reason: `验证不充分：存在失败项（${failed.map((e) => e.name || '?').join('、')}）` }
  }
  if (executedPassed > 0) return { sufficient: true, executedPassed }
  return { sufficient: false, executedPassed: 0, reason: '验证不充分：无 executed 且 exit 0 的验证项（零项 / 全 skipped / 全失败）' }
}

/** checks 段配置快照哈希（local.yaml checks 段 → meta.checksConfigHash 单一算法）。 */
export function digestChecksConfig(checksConfig) {
  return sha256Hex(JSON.stringify(checksConfig && typeof checksConfig === 'object' ? sortShallow(checksConfig) : {}))
}

/** 依赖清单指纹（2026-12-25-agent-efficiency-review-fix FR-03，D-005@v2）：根目录依赖清单存在者内容 sha256 聚合；无清单 → 'none'。 */
const DEPS_MANIFESTS = ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'requirements.txt', 'requirements-dev.txt', 'pyproject.toml', 'uv.lock', 'go.mod', 'go.sum', 'Cargo.toml', 'Cargo.lock', 'pom.xml', 'build.gradle', 'build.gradle.kts']
export function computeDepsFingerprint({ cwd = '' } = {}) {
  const root = cwd || process.cwd()
  const parts = []
  for (const name of DEPS_MANIFESTS) {
    const p = join(root, name)
    if (!existsSync(p)) continue
    try { parts.push(`${name}:${sha256Hex(readFileSync(p))}`) } catch { /* 不可读按缺席 */ }
  }
  let names = []
  try { names = readdirSync(root) } catch { return 'none' /* 根目录不可读按无清单（fail-open 仅影响复用判定：depsHash 'none' 恒等不触发漂移） */ }
  for (const name of names) {
    if (/^requirements-.*\.txt$/.test(name) && !DEPS_MANIFESTS.includes(name)) {
      try { parts.push(`${name}:${sha256Hex(readFileSync(join(root, name)))}`) } catch { /* 不可读按缺席 */ }
    }
  }
  if (parts.length === 0) return 'none'
  return sha256Hex(parts.sort().join('\n'))
}

/** 证据四元组（父包 D-020@v2）：planHash / codeVersion / anchorHash / checksConfigHash；depsHash（2026-12-25 FR-03 依赖指纹分量，写入 verify_plan.meta）；inputManifestSha（P0-4 验证输入清单摘要）。 */
export function bindVerifyEvidenceMeta({ plan, head = null, patchSha256 = null, dirtyFaceHash = null, anchorHash = null, checksConfigHash = null, depsHash = null, inputManifestSha = null } = {}) {
  const items = Array.isArray(plan) ? plan : (plan?.items || [])
  const planHash = (plan && !Array.isArray(plan) && typeof plan.planHash === 'string' && plan.planHash) || canonicalPlanHash(items)
  return {
    planHash,
    codeVersion: { head: head ?? null, patchSha256: patchSha256 ?? null, dirtyFaceHash: dirtyFaceHash ?? null },
    anchorHash: anchorHash ?? null,
    checksConfigHash: checksConfigHash ?? null,
    depsHash: depsHash ?? null,
    inputManifestSha: inputManifestSha ?? null,
  }
}

/** 四元组复验：任一实质分量漂移即失效（时间戳 / 日志路径不在 meta 内，非实质漂移自然不失效）。 */
export function revalidateVerifyEvidence(metaNow, metaStored) {
  return compareVerifyEvidenceMeta(metaNow, metaStored)
}

/**
 * 实际代码面内容指纹（P0-2 返修）：dirty / untracked 代码文件按「路径:内容 sha256」聚合
 * （不只用路径列表）——同文件二次修改内容变化即令 dirtyFaceHash 漂移。
 * 过滤面与既有口径一致：.sillyspec/、docs/ 与 *.md 文档不计入代码版本面。
 * git 不可用 → { dirtyFaceHash: null }（调用方按缺省处理）。
 */
export function computeCodeDirtyFace({ cwd = '' } = {}) {
  const status = readGitStatusZ(cwd || process.cwd(), { timeout: 30000 })
  if (status === null) return { dirtyFaceHash: null, files: [] }
  const entries = []
  for (const entry of status) {
    const p = entry && typeof entry.path === 'string' ? entry.path : ''
    if (!p || p.startsWith('.sillyspec/') || p.startsWith('docs/') || /\.md$/i.test(p)) continue
    let content = 'deleted'
    try {
      const abs = join(cwd || process.cwd(), p)
      if (statSync(abs).isFile()) content = sha256Hex(readFileSync(abs))
    } catch { /* 删除/不可读 → deleted 标记 */ }
    entries.push(`${p}:${content}`)
  }
  entries.sort()
  return { dirtyFaceHash: sha256Hex(entries.join('\n')), files: entries }
}

/**
 * checks 能力定义 vs 本次选择（P1-1 返修）：local.yaml `checks` 是能力目录；本次选择来自
 * `--check`（selectedNames）；项目强制项在定义上以 `required: true` 单独标注（恒入计划）。
 * 只把「选中 ∪ 强制」的项交给 buildVerifyPlan——未选择的配置项不得被隐式执行。
 * @returns {{ effective: object, errors: string[], selectedNames: string[], mandatoryNames: string[] }}
 */
export function resolveChecksSelection({ checksConfig = {}, selectedNames = [] } = {}) {
  const cfg = checksConfig && typeof checksConfig === 'object' && !Array.isArray(checksConfig) ? checksConfig : {}
  const errors = []
  const effective = {}
  const selected = [...new Set((Array.isArray(selectedNames) ? selectedNames : []).filter((n) => typeof n === 'string' && n))]
  for (const name of selected) {
    const def = cfg[name]
    if (!def || typeof def !== 'object' || typeof def.command !== 'string' || !def.command.trim()) {
      errors.push(`--check ${name} 不在 local.yaml checks 能力定义中（缺失或 command 未配置）`)
      continue
    }
    effective[name] = def
  }
  const mandatoryNames = []
  for (const [name, def] of Object.entries(cfg)) {
    if (!def || typeof def !== 'object' || def.required !== true) continue
    if (typeof def.command !== 'string' || !def.command.trim()) {
      errors.push(`项目强制项 checks.${name} 不可解析：command 缺失`)
      continue
    }
    if (!effective[name]) mandatoryNames.push(name)
    effective[name] = def
  }
  return { effective, errors, selectedNames: selected, mandatoryNames }
}

/**
 * 幂等补勾 / 断点复验唯一依据（统一为 evaluateVerifyEvidence）：verify_plan 结构有效、
 * 全部 required executed ∧ exit 0、无 failed、至少一项 executed ∧ exit 0、sufficiency === sufficient
 * 且 meta 四元组一致；gate_summary 仅展示，不参与本判定。
 */
export function shouldAutoTickFromEvidence({ verifyPlan, metaNow, expectedPlan = null } = {}) {
  const r = evaluateVerifyEvidenceShared({ verifyPlan, metaNow, expectedPlan })
  return { ok: r.ok, reasons: r.reasons }
}

// 同轮覆盖合并（2026-12-30-verify-plan-dedup-and-reuse FR-01）：合并改变 command 后按同源算法
// 重算 dedupKey 与 planHash——verify-plan-dedup.js 消费（与 buildVerifyPlan 内部算法单一源）。
export { makeDedupKey as makeVerifyDedupKey, canonicalPlanHash as canonicalVerifyPlanHash }
