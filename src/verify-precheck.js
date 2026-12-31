/**
 * verify-precheck.js — 嵌套验证外供证据（2026-12-30-verify-plan-dedup-and-reuse FR-02）。
 *
 * 背景：动态子集命中测试文件内部真实 spawn 全量 lint（如 test/lint-parallel.test.mjs L2 跑
 * `node test/check-syntax.mjs`），同轮外层独立 lint 门又会跑同一命令 —— 同轮 2 次完整 lint。
 *
 * 协议：测试进程真实运行完毕后调用 `recordPrecheckEvidence` 把结构化结果原子写入
 * `<specBase>/.runtime/verify-precheck/<name>.json`；同轮独立 lint 门在 `runVerifyLintCheck`
 * 顶部调用 `consumePrecheckEvidence` 做 fail-closed 校验——同 name、command 归一相等、cwd 归一
 * 相等、exitCode === 0、schema 合法、未过期（默认 10 分钟）全满足才命中并一次性消费（读完即删）；
 * 任一不满足（缺文件/损坏/schema 不符/命令或 cwd 不等/失败结果/过期）→ miss，走原路真跑。
 * 隔离快照 cwd 与主仓 cwd 不等 → 不命中真跑（不跨执行环境采信）。
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { normalizeCommand } from './eval-report.js'
import { computeCodeDirtyFace } from './verify-plan.js'
import { computeCodeTreeHash } from './verify-code-identity.js'

export const PRECHECK_SCHEMA = 'sillyspec-verify-precheck-v1'
const DEFAULT_MAX_AGE_MS = 10 * 60 * 1000
const FUTURE_TOLERANCE_MS = 60 * 1000

const sha256Hex = (text) => createHash('sha256').update(text).digest('hex')

/** 当前代码面指纹（内容级）：head=代码树内容指纹（HEAD^{tree}）、dirty=脏代码面内容哈希。
 *  同轮内测试跑完到 lint 门执行之间代码未变 → 一致可消费；代码被改 → 不等不消费（防假绿）。 */
function currentFace(cwd) {
  try {
    return { head: computeCodeTreeHash({ cwd }), dirty: computeCodeDirtyFace({ cwd }).dirtyFaceHash }
  } catch {
    return { head: null, dirty: null }
  }
}

/** 外供证据文件路径：`<specBase>/.runtime/verify-precheck/<name>.json`（name 净化成文件名安全段）。 */
export function precheckFilePath({ specBase, name }) {
  const safe = String(name || 'precheck').replace(/[^a-zA-Z0-9._-]+/g, '_')
  return join(specBase, '.runtime', 'verify-precheck', `${safe}.json`)
}

/** cwd 归一：realpath 解析（符号链接/相对路径统一）+ 正斜杠 + 去尾斜杠 + Windows 小写。 */
function normCwd(p) {
  if (!p) return ''
  let r = String(p)
  try { r = realpathSync(r) } catch { r = resolve(r) }
  r = r.replace(/\\/g, '/').replace(/\/+$/, '')
  if (process.platform === 'win32') r = r.toLowerCase()
  return r
}

/**
 * 测试侧记录：真实运行完目标命令后调用（成功/失败都记录，失败记录不会被消费）。
 * @returns {string|null} 写入路径（失败 null）
 */
export function recordPrecheckEvidence({ specBase, name, command, cwd, exitCode, durationMs, stdout, stderr, now = Date.now() } = {}) {
  try {
    if (!specBase || !name || !command || !cwd) return null
    const dir = join(specBase, '.runtime', 'verify-precheck')
    mkdirSync(dir, { recursive: true })
    const fp = precheckFilePath({ specBase, name })
    const outText = String(stdout ?? '')
    const errText = String(stderr ?? '')
    const record = {
      schema: PRECHECK_SCHEMA,
      name: String(name),
      command: String(command),
      commandNorm: normalizeCommand(command),
      cwd: String(cwd),
      cwdNorm: normCwd(cwd),
      exitCode: typeof exitCode === 'number' ? exitCode : null,
      durationMs: typeof durationMs === 'number' ? durationMs : null,
      stdoutTail: outText.length > 4000 ? outText.slice(-4000) : outText,
      stderrTail: errText.length > 2000 ? errText.slice(-2000) : errText,
      stdoutSha256: sha256Hex(outText),
      face: currentFace(cwd),
      createdAt: now,
    }
    const tmp = `${fp}.tmp-${process.pid}-${Math.floor(Math.random() * 1e9)}`
    writeFileSync(tmp, JSON.stringify(record, null, 2))
    renameSync(tmp, fp)
    return fp
  } catch {
    return null
  }
}

/**
 * 门禁侧消费：fail-closed 全量校验后命中（一次性消费，读完即删）。
 * @returns {{ hit: boolean, reason?: string, evidence?: object }}
 */
export function consumePrecheckEvidence({ specBase, name, command, cwd, maxAgeMs = DEFAULT_MAX_AGE_MS, now = Date.now() } = {}) {
  try {
    if (!specBase || !name || !command || !cwd) return { hit: false, reason: 'args_missing' }
    const fp = precheckFilePath({ specBase, name })
    if (!existsSync(fp)) return { hit: false, reason: 'no_evidence' }
    let ev
    try {
      ev = JSON.parse(readFileSync(fp, 'utf8'))
    } catch {
      return { hit: false, reason: 'corrupt_evidence' }
    }
    if (!ev || typeof ev !== 'object' || ev.schema !== PRECHECK_SCHEMA) return { hit: false, reason: 'schema_mismatch' }
    if (ev.name !== name) return { hit: false, reason: 'name_mismatch' }
    if (ev.commandNorm !== normalizeCommand(command)) return { hit: false, reason: 'command_mismatch' }
    if (ev.cwdNorm !== normCwd(cwd)) return { hit: false, reason: 'cwd_mismatch' }
    if (ev.exitCode !== 0) return { hit: false, reason: 'not_passed' }
    // 代码面一致校验（fail-closed）：证据必须绑定当前代码内容（tree + dirty 面）——代码被改后不复用，
    // 防止「早先真实跑过 lint，改代码引入错误后消费旧证据」的假绿。
    const cur = currentFace(cwd)
    if (!ev.face || !ev.face.head || !ev.face.dirty || ev.face.head !== cur.head || ev.face.dirty !== cur.dirty) {
      return { hit: false, reason: 'face_mismatch' }
    }
    const age = now - Number(ev.createdAt)
    if (!Number.isFinite(age) || age < -FUTURE_TOLERANCE_MS || age > maxAgeMs) return { hit: false, reason: 'expired' }
    try { rmSync(fp, { force: true }) } catch { /* 删除失败仍按命中返回（证据已校验；下次 TTL 内可能再命中一次，风险可忽略） */ }
    return { hit: true, evidence: ev }
  } catch (e) {
    return { hit: false, reason: `consume_error:${(e && e.message) || e}` }
  }
}
