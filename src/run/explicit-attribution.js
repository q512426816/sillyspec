/**
 * explicit-attribution.js — 显式验证项失败归属编排（2026-12-30-closeout-evidence-head-drift-immunity FR-03）。
 *
 * 背景（真实案例：平台仓 micro 变更 2026-12-30-pinned-sessions-visible-on-list-homepage）：
 * `flow done --verify "cd frontend && pnpm exec tsc --noEmit"` 的 ad-hoc 项走 runShellItem 在**主仓 cwd**
 * 直接执行，不经隔离快照、不走 A–F 归属——7 个类型错误全在并行会话已提交的他侧文件，却被判「本变更
 * 显式验证项非零」阻断；去掉 --verify 又撞「验证不充分」。P0-9 v2 的 revert-own 因果对照只覆盖推断项
 * （test/lint）与隔离路径，显式项缺席。
 *
 * 本模块只做编排，不新造分类规则——复用 P0-9/P0-4 单源：
 *   - 读失败输出（evidence.logPath 全文）→ extractFailureSignatures（lint + test 两种签名合并）；
 *   - 对照序（仅失败路径付费）：subject' = HEAD 最终态主干快照（含 own、不含他侧未提交脏改）内执行同命令
 *     → passed ⇒ 他侧未提交脏改引入，判 C（捷径，需无 unseparableFiles）；failed ⇒ 基线-only 对照 +
 *     revert-own 对照 → classifyVerifyFailure({isolated: subject', baseline, revertOwn})；
 *   - 对照命令 cwd 映射到快照（空 / 相对 / 主仓内绝对路径；其余 unavailable → fail-closed）；
 *   - 结论落盘 verify-runs/<ts>/attribution.json（persistAttribution 既有路径）。
 * 输出无可解析签名 / 快照构建失败 / cwd 无法映射 / 对照不可执行一律 fail-closed（F/D），禁止凭失败文件位置放行。
 * 纯 ESM；对照构建器与命令执行器可经 impl 注入（测试缝），缺省走 createVerificationInput + 子进程 shell。
 */
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { extractFailureSignatures, classifyVerifyFailure, persistAttribution } from './verify-attribution.js'

const norm = (p) => String(p || '').replace(/\\/g, '/')

/**
 * 把计划项 cwd 映射到快照根下的等效路径。
 * 空 → 快照根；相对 → 快照根下拼接；绝对且在主仓 cwd 下 → 替换前缀为快照根；其余 → null（unavailable）。
 * 不对快照外路径做任何重写（对照命令有副作用时不得写到主仓）。
 */
export function mapItemCwdToSnapshot(itemCwd, snapshotRoot, mainRoot) {
  if (!snapshotRoot) return null
  const c = typeof itemCwd === 'string' ? itemCwd.trim() : ''
  if (!c) return snapshotRoot
  if (!isAbsolute(c)) {
    const joined = resolve(snapshotRoot, c)
    const rel = relative(snapshotRoot, joined)
    if (rel.startsWith('..') || isAbsolute(rel)) return null
    return joined
  }
  if (!mainRoot) return null
  const relToMain = relative(resolve(mainRoot), resolve(c))
  if (relToMain.startsWith('..') || isAbsolute(relToMain)) return null
  // buildVerifyPlan 的 ad-hoc/named 项缺省 cwd = 主仓根绝对路径（itemCwd = item.cwd || cwd）——相等时映射到快照根
  return relToMain ? join(snapshotRoot, relToMain) : snapshotRoot
}

/** 显式项输出签名：lint 型（`文件 :: 消息`，含 tsc 归一）与 test 型（`test:用例名`）合并去重。 */
export function extractExplicitSignatures(opts) {
  return extractExplicitSignaturesWithLocated(opts).signatures
}

/** 同上并返回 test 型签名的文件定位 `located`（2026-12-31-verify-own-test-attribution-guard：own 面守卫入参）。 */
export function extractExplicitSignaturesWithLocated({ output = '', exitCode = null, cwd = null } = {}) {
  const lint = extractFailureSignatures({ kind: 'lint', output, exitCode, cwd })
  const test = extractFailureSignatures({ kind: 'test', output, exitCode, cwd })
  const seen = new Set()
  for (const s of [...lint.signatures, ...test.signatures]) if (s) seen.add(s)
  return { signatures: [...seen], located: Array.isArray(test.located) ? test.located : [] }
}

/** 主仓 cwd 下执行显式项命令（子进程 shell；env 合并 item.env；超时按 item.timeoutMs）。 */
function runExplicitCommand({ command, cwd, env = null, timeoutMs = 600000 }) {
  try {
    const r = spawnSync(command, [], {
      cwd, env: env ? { ...process.env, ...env } : process.env, shell: true, encoding: 'utf8',
      timeout: Math.max(1, Number(timeoutMs) || 600000), windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
    })
    const output = `${r.stdout || ''}\n${r.stderr || ''}`
    if (r.error && /ETIMEDOUT|timeout/i.test(String(r.error.message || r.error))) {
      return { status: 'unavailable', exitCode: null, output, reason: '对照命令超时' }
    }
    const code = typeof r.status === 'number' ? r.status : (r.error ? null : 1)
    if (code === null) return { status: 'unavailable', exitCode: null, output, reason: String((r.error && r.error.message) || '对照命令异常') }
    return { status: code === 0 ? 'passed' : 'failed', exitCode: code, output }
  } catch (e) {
    return { status: 'unavailable', exitCode: null, output: '', reason: String((e && e.message) || e) }
  }
}

function infoOf(run, cwd) {
  if (!run || run.status === 'unavailable') {
    return { status: 'unavailable', signatures: [], parseable: false, reason: (run && run.reason) || '对照不可执行' }
  }
  if (run.status === 'passed') return { status: 'passed', signatures: [], parseable: true }
  const { signatures: sigs, located } = extractExplicitSignaturesWithLocated({ output: run.output || '', exitCode: run.exitCode, cwd })
  return { status: 'failed', signatures: sigs, parseable: sigs.length > 0, ...(located.length > 0 ? { located } : {}), ...(run.reason ? { reason: String(run.reason) } : {}) }
}

const TEST_DIR_SEGMENT_RE = /(^|\/)(?:test|tests|__tests__)\//
/** own 面中的测试文件（ownTestFiles 守卫入参；与 quick-audit ownTestFilesOf 同口径）。 */
function ownTestFilesOf(files) {
  return (Array.isArray(files) ? files : [])
    .map((f) => String(f).replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter((p) => TEST_DIR_SEGMENT_RE.test(p) || /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(p))
}

/**
 * 显式 shell 验证项失败归属。
 * @param {{
 *   cwd: string, specBase: string, runtimeRoot?: string|null, changeName: string,
 *   baselineCommit?: string|null, ownership?: object|null, freezeDirty?: boolean, files?: string[],
 *   acceptedGapFiles?: string[],
 *   item: { name?: string, command: string, cwd?: string, env?: object, timeoutMs?: number },
 *   evidence: { status: string, exitCode?: number|null, output?: string, logPath?: string|null },
 *   testResultPath?: string|null, persist?: boolean,
 *   impl?: { createInput?: Function, runCommand?: Function }|null,
 * }} opts
 * @returns {Promise<{ attempted: boolean, attribution: object|null, signatures: string[] }>}
 */
export async function attributeExplicitVerifyFailure(opts = {}) {
  const {
    cwd, specBase, runtimeRoot = null, changeName, baselineCommit = null, ownership = null, freezeDirty = false,
    acceptedGapFiles = [],
    files = [], item = null, evidence = null, testResultPath = null, persist = true, impl = null,
  } = opts
  if (!item || typeof item.command !== 'string' || !item.command.trim()) return { attempted: false, attribution: null, signatures: [] }
  if (!evidence || evidence.status !== 'failed') return { attempted: false, attribution: null, signatures: [] }
  const itemName = String(item.name || 'explicit')
  const itemMeta = { name: itemName, command: item.command, cwd: item.cwd || '' }
  const finish = (attribution, signatures = []) => {
    if (!attribution) return { attempted: true, attribution: null, signatures }
    const out = { ...attribution, item: itemMeta, change: changeName || null }
    let evidencePath = null
    if (persist && specBase) {
      try { evidencePath = persistAttribution({ specBase, changeName, testResultPath, attribution: out }) } catch { evidencePath = null }
    }
    if (evidencePath) out.evidencePath = evidencePath
    return { attempted: true, attribution: out, signatures }
  }
  // 1. 失败输出与签名
  let output = typeof evidence.output === 'string' ? evidence.output : ''
  if (!output && typeof evidence.logPath === 'string' && evidence.logPath && existsSync(evidence.logPath)) {
    try { output = readFileSync(evidence.logPath, 'utf8') } catch { output = '' }
  }
  const exitCode = typeof evidence.exitCode === 'number' ? evidence.exitCode : 1
  const { signatures: subjSigs, located: subjLocated } = extractExplicitSignaturesWithLocated({ output, exitCode, cwd })
  const done = (a) => finish(a, subjSigs)
  const subjectMain = { status: 'failed', signatures: subjSigs, parseable: subjSigs.length > 0, ...(subjLocated.length > 0 ? { located: subjLocated } : {}) }
  if (subjSigs.length === 0) {
    return done({
      verdict: 'F', allowed: false, item: itemMeta,
      reason: '显式验证项失败输出无可解析的结构化失败签名——证据不足，未决（禁止伪绿）',
      evidence: { subject: 'main', main: subjectMain, isolated: null, baseline: null, revertOwn: null, drift: null, env: null, unseparableFiles: [] },
      subjectRole: 'main',
    })
  }
  // 2. 对照构建器 / 执行器（缺省走 verify-input + 子进程；测试可注入）
  let createVerificationInput = null
  if (!(impl && typeof impl.createInput === 'function')) {
    ;({ createVerificationInput } = await import('./verify-input.js'))
  }
  const createInput = impl && typeof impl.createInput === 'function'
    ? impl.createInput
    : (args) => createVerificationInput({ cwd, specBase, changeName, runtimeRoot, ...args })
  const runCommand = impl && typeof impl.runCommand === 'function'
    ? impl.runCommand
    : (args) => runExplicitCommand({ command: args.command, cwd: args.cwd, env: item.env, timeoutMs: item.timeoutMs ?? 600000 })
  const runIn = (input) => {
    const mapped = mapItemCwdToSnapshot(item.cwd, input.snapshotRoot, cwd)
    if (!mapped) return { status: 'unavailable', signatures: [], parseable: false, reason: `对照命令 cwd 无法映射到快照（item.cwd=${item.cwd}）` }
    return infoOf(runCommand({ command: item.command, cwd: mapped, snapshotRoot: input.snapshotRoot }), mapped)
  }
  let viSubject = null
  try {
    // 3. subject'：HEAD 最终态主干快照（含 own、不含他侧未提交脏改）
    viSubject = createInput({ baselineCommit, files, ownership, freezeDirty, acceptedGapFiles })
    if (!viSubject || !viSubject.ok) {
      return done({
        verdict: 'D', allowed: false, item: itemMeta,
        reason: `对照快照构建失败：${viSubject && Array.isArray(viSubject.reasons) ? viSubject.reasons.join('；') : 'subject 快照不可用'}`,
        evidence: { subject: 'main', main: subjectMain, isolated: null, baseline: null, revertOwn: null, drift: null, env: { failed: true, reasons: viSubject && Array.isArray(viSubject.reasons) ? viSubject.reasons : ['快照构建失败'] }, unseparableFiles: [] },
        subjectRole: 'main',
      })
    }
    const unseparable = Array.isArray(viSubject.unseparableFiles) ? viSubject.unseparableFiles : []
    const subjIso = runIn(viSubject)
    if (subjIso.status === 'unavailable') {
      return done({
        verdict: 'F', allowed: false, item: itemMeta,
        reason: `subject 对照不可执行：${subjIso.reason || '未知'}`,
        evidence: { subject: 'isolated', main: subjectMain, isolated: subjIso, baseline: null, revertOwn: null, drift: null, env: null, unseparableFiles: unseparable },
        subjectRole: 'isolated',
      })
    }
    // 2026-12-30 评审 P1 修复：捷径 guard——subject' 快照按 snapshot 模式过滤 own 面，ambiguous 脏文件被剔除后
    // 快照通过可能掩盖「本变更未声明脏改引入」的失败 → 只有被剔文件全部为明确他侧（evidence 模式同样剔除）时
    // 才允许捷径判 C；存在不可归属被剔文件（或 unseparable 非空）时不走捷径，改以主仓 subject 走基线/revert-own 因果对照。
    const skippedSnap = Array.isArray(viSubject.skippedForeignFiles) ? viSubject.skippedForeignFiles : []
    let uncertainSkipped = []
    if (skippedSnap.length > 0) {
      try {
        const { filterOwnFaceFiles } = await import('./verify-input.js')
        const explicitForeign = new Set(filterOwnFaceFiles(skippedSnap, ownership, { mode: 'evidence' }).skippedForeignFiles)
        uncertainSkipped = skippedSnap.filter((f) => !explicitForeign.has(f))
      } catch { uncertainSkipped = skippedSnap.slice() } // 无法判定按不确定处理（fail-closed）
    }
    const shortcutOk = unseparable.length === 0 && uncertainSkipped.length === 0
    if (subjIso.status === 'passed' && shortcutOk) {
      // 捷径：主仓失败、HEAD 主干快照（own 已含）通过 ⇒ 差异只可能是并行未提交脏改（快照剔除面皆为明确他侧）
      return done({
        verdict: 'C', allowed: true, item: itemMeta,
        reason: '主仓显式验证失败而在 HEAD 最终态主干快照（含本变更 own、不含并行未提交脏改）通过——他侧未提交改动引入',
        evidence: { subject: 'isolated', main: subjectMain, isolated: subjIso, baseline: null, revertOwn: null, drift: null, env: null, unseparableFiles: unseparable },
        subjectRole: 'isolated', snapshotPassed: true,
      })
    }
    const shortcutBlocked = subjIso.status === 'passed' && !shortcutOk
    // 4. 基线-only 对照 + revert-own 对照 → classifyVerifyFailure（规则单源）
    // 2026-12-31-verify-own-test-attribution-guard FR-05：基线-only 对照排除本变更 own 面（own 验收测试不得拷入基线对照）；
    // 快照实际混入的 own 面文件（他侧测试依赖闭包）回传 ownContamination 供守卫兜底。
    let baselineInfo = null
    let baselineOwnFiles = []
    let viBase = null
    try {
      viBase = createInput({ baselineCommit, files: [], ownership: null, excludeOwnFiles: files })
      baselineInfo = (viBase && viBase.ok)
        ? runIn(viBase)
        : { status: 'unavailable', signatures: [], parseable: false, reason: (viBase && Array.isArray(viBase.reasons) ? viBase.reasons.join('；') : '基线对照快照构建失败') }
      baselineOwnFiles = (viBase && viBase.ok && Array.isArray(viBase.ownContamination)) ? viBase.ownContamination : []
    } catch (e) {
      baselineInfo = { status: 'unavailable', signatures: [], parseable: false, reason: `基线对照执行异常：${(e && e.message) || e}` }
    } finally { try { viBase && viBase.cleanup && viBase.cleanup() } catch { /* 清理失败留账本 */ } }
    let revertOwnInfo = null
    if (baselineInfo.status !== 'unavailable') {
      let viRo = null
      try {
        viRo = createInput({ baselineCommit, files, ownership, revertOwn: true, acceptedGapFiles })
        revertOwnInfo = (viRo && viRo.ok)
          ? runIn(viRo)
          : { status: 'unavailable', signatures: [], parseable: false, reason: (viRo && Array.isArray(viRo.reasons) ? viRo.reasons.join('；') : 'revert-own 对照快照构建失败') }
      } catch (e) {
        revertOwnInfo = { status: 'unavailable', signatures: [], parseable: false, reason: `revert-own 对照执行异常：${(e && e.message) || e}` }
      } finally { try { viRo && viRo.cleanup && viRo.cleanup() } catch { /* 清理失败留账本 */ } }
    }
    // shortcutBlocked（subject' 通过但存在不可归属被剔文件 / unseparable）：不得把 subject' 作为 isolated
    // 传入（classify 会把 passed 当放行）——改以主仓 subject 走基线-only + revert-own 因果对照（revert-own
    // 通过 ⇒ A 本变更引入；对照同失败覆盖 ⇒ C 他侧；其余 F）。
    const attribution = classifyVerifyFailure({
      isolated: shortcutBlocked ? null : subjIso,
      main: shortcutBlocked ? subjectMain : null,
      baseline: baselineInfo, revertOwn: revertOwnInfo,
      drift: null, env: null, unseparableFiles: unseparable,
      // FR-01/FR-03：own 面测试文件内失败用例 → 强制 A；基线混入 own 测试且不可定位 → F
      ownTestFiles: ownTestFilesOf(files),
      baselineOwnFiles,
    })
    attribution.evidence = {
      ...(attribution.evidence || {}), main: subjectMain,
      ...(shortcutBlocked ? { shortcutBlocked: { uncertainSkipped, unseparableFiles: unseparable } } : {}),
    }
    if (shortcutBlocked) attribution.reason = `${attribution.reason}（subject 快照虽通过但存在不可归属被剔文件/不可隔离文件——不走捷径，按主仓对照判定）`
    attribution.item = itemMeta
    return done(attribution)
  } finally {
    try { viSubject && viSubject.cleanup && viSubject.cleanup() } catch { /* 清理失败留账本 */ }
  }
}

export default { mapItemCwdToSnapshot, extractExplicitSignatures, extractExplicitSignaturesWithLocated, attributeExplicitVerifyFailure }
