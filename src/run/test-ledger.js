/**
 * test-ledger.js — 测试结果三键指纹账本（P2 / FR-02 / D-001@v1，2026-09-21-r5-efficiency-batch3）
 *
 * 背景（batch2 归档实证）：全量测试 ~100s/次，一个收尾事务跑 7 次（必要 2-3 次）；agent 因怕被
 * --done 拦而恐惧性预跑。本模块按「三键全等才复用」提供 fail-closed 结果账本，消费点=gate
 * verify 的 verify-test / quick --done 实测门 / gate --full（P1）。
 *
 * **fail-closed 三层（红线，D-001@v1）**：
 *   ① 键分量不可得（git 失败/测试面读不到/配置身份不可解析）→ 不记不复用，永远真跑；
 *   ② 失败结果永不缓存——只有通过的结果才落账本（失败走真跑修复路径，缓存失败=假绿源）；
 *   ③ 严格全等——key 为三键分量的 sha256 串比对，无模糊匹配、无时间窗放宽。
 *
 * **三键定义**：
 *   - codeFingerprint：{ head, dirtyDigest }——HEAD commit + 未提交摘要（porcelain 路径行
 *     **加脏文件内容**：git diff HEAD 补丁 + 未跟踪文件内容。2026-11-30-test-ledger-content-ttl：
 *     旧口径只哈希 porcelain 行，同路径内容变化不换键 → test 过、lint 败后改同一脏文件修，
 *     重跑命中旧账本跳过测试直达归档=假绿）。与 verify-quality-scan 的代码指纹同思想（P0-1
 *     先例），本模块独立实现不耦合（quality-scan 是 noAI 步→verify 门单向，本账本多消费点）。
 *   - testSet（**v2**，P0 修正——fr-test-binding 方案 §3.5 立项前置）：{ runPlan, configDigest,
 *     testFaceDigest }——runPlan=[{ runner, files }]（runner=实解命令，resolveTestSetIdentity
 *     经 extractTestCommand 单一解析源解析，调用方不再传字面量；files=段级选中集合，residual
 *     adapter 落地后入键，现一律 null=整目录摘要兜底）；configDigest=local.yaml 原文摘要
 *     （local.yaml 是 gitignore 文件——不进 HEAD 也不进 porcelain，v1 键只含调用方硬编码
 *     'npm test' 字面量，改 commands.test / test_strategy / modules / known_failures 均**不换键**
 *     =两个不同实际执行映射同一键、跨命令误复用旧绿；v2 起配置任何字节变化都换键——宁可
 *     多跑一次，不复用错绿）；testFaceDigest=测试面（整目录或选中集合）内容摘要。测试文件
 *     本身也是代码，改测试=改被测面，必须换键。
 *   - envProfile：结构化探针（布尔/枚举，**禁裸路径入键**）。探针清单不是拍脑袋列举——
 *     cwdInsideWorktree 用 detectCwdInsideWorktree 同源判定（batch2 实证：13 个 worktree-cwd
 *     环境族测试在主 worktree 全挂、在隔离快照全过，其判定信号就是「cwd 路径含
 *     .sillyspec/.runtime/worktrees/<change> 段」——探针必须捕获该信号，worktree 与主仓天然
 *     分键）；另收 node 版本/平台名/行为开关 env 集（SILLYSPEC_STEP_GUIDE 等，P4 翻默认后
 *     直接影响输出形态族）/本地 spec 与平台指针存在性（resolveRuntimeRoot 分流信号）。
 *
 * 账本形态：.runtime/test-ledger-<changeName>.json 单条覆盖写（最近一次通过结果；
 * schemaVersion: 2——v1 旧账 consult 即失效【自然失效，不迁移】，首次通过后按 v2 重建）——
 * quick 会话名=quick-<hex> 天然 per-change 隔离，无并发互写面；写入走 writeAtomicSync
 * （meta.json 并发读先例同款约束）。
 */
import { createHash } from 'crypto'
import { runtimeStatePath } from '../runtime-paths.js'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { join, relative, isAbsolute } from 'path'
import { gitQuiet } from '../git-helper.js'
import { detectCwdInsideWorktree } from './shared.js'
import { writeAtomicSync } from '../fs-atomic.js'
import { extractTestCommand } from '../verify-postcheck.js'

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

/**
 * 账本时效（2026-11-30-test-ledger-content-ttl）：条目超过 TTL 不再复用——防环境/依赖漂移
 * 下的陈旧绿被无限期复用。SILLYSPEC_TEST_LEDGER_TTL_MS 可覆盖（0=禁用时效，仅供逃生）。
 */
export const LEDGER_TTL_MS = 30 * 60 * 1000
/** 未跟踪文件内容摘要单文件上限：超过退化为 size+mtime（防大二进制整读） */
const MAX_UNTRACKED_HASH_BYTES = 2 * 1024 * 1024

function isIgnoredDirtyPath(p, ignore) {
  if (ignore.has(p)) return true
  for (const f of ignore) {
    if (p.startsWith(f.endsWith('/') ? f : f + '/')) return true
    if (p.endsWith('/') && f.startsWith(p)) return true
  }
  return false
}

/**
 * 脏内容摘要：已跟踪变更取 `git diff HEAD --binary` 全文（含暂存+未暂存），未跟踪文件逐文件
 * 内容 sha256（>2MB 用 size+mtime 兜底；账本自污染路径排除）。任一 git 读取失败 → null
 * （fail-closed：键不可得则不复用）。
 * @param {string} projectRoot
 * @param {Set<string>} ignore 账本自身相对路径集合
 * @returns {string|null}
 */
function computeDirtyContentDigest(projectRoot, ignore) {
  const diffText = gitQuiet(projectRoot, ['diff', 'HEAD', '--binary', '--no-color'], { trim: false })
  if (diffText === null) return null
  const untrackedRaw = gitQuiet(projectRoot, ['ls-files', '--others', '--exclude-standard', '-z'])
  if (untrackedRaw === null) return null
  const parts = []
  for (const p of untrackedRaw.split('\0').filter(Boolean).sort()) {
    if (isIgnoredDirtyPath(p, ignore)) continue
    try {
      const abs = join(projectRoot, p)
      const st = statSync(abs)
      if (!st.isFile()) continue
      if (st.size > MAX_UNTRACKED_HASH_BYTES) {
        parts.push(`${p}:large:${st.size}:${Math.floor(st.mtimeMs)}`)
      } else {
        parts.push(`${p}:${sha256(readFileSync(abs))}`)
      }
    } catch {
      parts.push(`${p}:unreadable`)
    }
  }
  return sha256(`${diffText}\n##untracked##\n${parts.join('|')}`)
}

/** 行为开关 env 集（影响测试结果的 SILLYSPEC_* 键——P4 翻默认后 STEP_GUIDE 直接改 stdout 形态） */
const BEHAVIOR_ENV_KEYS = [
  'SILLYSPEC_STEP_GUIDE',
  'SILLYSPEC_VERIFY_GATE_SNAPSHOT_OFF',
  'SILLYSPEC_QUICK_TEST_GATE',
  'SILLYSPEC_VERIFY_QUALITY_SCAN_RERUN',
]

/**
 * 环境探针（键分量③）。任何探针异常 → 整体 null（fail-closed 层①）。
 * @returns {object|null} 结构化探针（JSON 稳定序参与 key）
 */
export function computeEnvProfile({ cwd = process.cwd(), env = process.env } = {}) {
  try {
    const profile = {
      cwdInsideWorktree: detectCwdInsideWorktree(cwd) !== null, // 13 环境族测试的真实判定信号（同源）
      hasLocalSpec: existsSync(join(cwd, '.sillyspec')),
      hasPlatformPointer: existsSync(join(cwd, '.sillyspec-platform.json')),
      nodeVersion: process.version,
      platform: process.platform,
      behaviorEnv: BEHAVIOR_ENV_KEYS.reduce((acc, k) => {
        acc[k] = env[k] === undefined ? null : String(env[k])
        return acc
      }, {}),
    }
    return profile
  } catch { return null }
}

/**
 * 代码指纹（键分量①）：{ head, dirtyDigest }。git 不可达/HEAD 解析失败 → null（fail-closed）。
 * dirtyDigest = porcelain（含 untracked）行集的排序摘要——任何未提交变化换键。
 * ignoreFiles：账本自身路径（runtimeRoot 在仓内时）——**排除自污染**：记账写文件会改
 * porcelain，若不排除，落账瞬间键即漂移、下次查询永 mismatch（自毁键，测试 L1 实证）。
 * @returns {{ head: string, dirtyDigest: string }|null}
 */
export function computeCodeFingerprint(projectRoot, { ignoreFiles = [] } = {}) {
  try {
    const head = gitQuiet(projectRoot, ['rev-parse', 'HEAD'])
    if (!head) return null
    const status = gitQuiet(projectRoot, ['status', '--porcelain'])
    if (status === null) return null
    const ignore = new Set(ignoreFiles)
    const lines = status.split('\n').filter(Boolean)
      .filter(l => {
        const p = l.slice(3).split(' -> ').pop().replace(/^"|"$/g, '')
        // 两种命中：精确路径（展开的 untracked/已跟踪文件）与目录前缀（git 折叠整棵未跟踪
        // 目录成 `?? dir/` 一行——排除须向下匹配；账本自污染实测形态，测试 L1）
        if (ignore.has(p)) return false
        for (const f of ignore) { if (p.endsWith('/') && f.startsWith(p)) return false }
        return true
      })
      .sort()
    // 脏内容摘要（2026-11-30-test-ledger-content-ttl）：干净态零额外 git 调用（porcelain 空
    // ⟺ diff/untracked 皆空）；脏态内容不可读 → null（fail-closed：键不可得则不复用）。
    let dirtyContent = '(clean)'
    if (lines.length > 0) {
      dirtyContent = computeDirtyContentDigest(projectRoot, ignore)
      if (dirtyContent === null) return null
    }
    const dirtyDigest = sha256(`${lines.join('\n')}\n##dirty-content##\n${dirtyContent}`)
    return { head: head.trim(), dirtyDigest }
  } catch { return null }
}

/** runtimeRoot 相对 projectRoot 的账本路径（仓外 runtimeRoot → null，无需排除） */
function ledgerIgnorePath(runtimeRoot, changeName, projectRoot) {
  try {
    const abs = testLedgerPath(runtimeRoot, changeName)
    const rel = relative(projectRoot, abs)
    return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split('\\').join('/') : null
  } catch { return null }
}

/**
 * 测试面摘要（键分量②的输入）：test/ 目录（含一级子目录）文件清单+每文件内容摘要。
 * 深度帽 2 层、文件数帽 2000（run-tests.mjs 同量级），超帽/读失败 → null（fail-closed——
 * 测试面不可全知时复用无意义）。
 * @returns {string|null}
 */
export function computeTestFaceDigest(testRoot, depth = 0) {
  try {
    if (!existsSync(testRoot) || depth > 2) return null
    const names = readdirSync(testRoot).filter(n => !n.startsWith('.')).sort()
    const parts = []
    let count = 0
    for (const n of names) {
      const p = join(testRoot, n)
      const st = statSync(p)
      if (st.isDirectory()) {
        const sub = computeTestFaceDigest(p, depth + 1)
        if (sub === null) return null
        parts.push(n + '/:' + sub)
      } else if (/\.(mjs|js|cjs|json)$/.test(n)) {
        if (++count > 2000) return null
        parts.push(n + ':' + sha256(readFileSync(p)))
      }
    }
    return sha256(parts.join('|'))
  } catch { return null }
}

/**
 * 键②身份解析（v2，P0 修正——fr-test-binding 方案 §3.5 立项前置）：runPlan.runner =
 * 实解命令（extractTestCommand 单一解析源，未配置/unavailable 回退 'npm test'——与
 * runVerifyTestCheck 主路径同口径）；configDigest = local.yaml 原文摘要（换行归一，EOL-only
 * 重写不换键）。specBase 未提供/读取异常 → null（fail-closed 层①：身份不可知则键不可得，
 * 调用方不得回退传字面量命令）。
 * @returns {{ runPlan: Array<{runner: string, files: string[]|null}>, configDigest: string }|null}
 */
export function resolveTestSetIdentity({ specBase } = {}) {
  try {
    if (!specBase) return null
    const yamlPath = join(specBase, 'local.yaml')
    const text = existsSync(yamlPath) ? readFileSync(yamlPath, 'utf8') : null
    const runner = extractTestCommand(text) || 'npm test'
    return {
      // files 段级选中集合：residual adapter 落地后入键；现一律 null = 整目录摘要兜底（保守向）
      runPlan: [{ runner, files: null }],
      configDigest: sha256((text ?? '(no-local.yaml)').replace(/\r\n?/g, '\n')),
    }
  } catch { return null }
}

/**
 * 选中集合摘要（v2 结构位，P0 第三行）：files 非空 → 仅摘要选中文件内容（未选中测试文件
 * 改动不再整目录连坐换键）；任一文件缺失/读失败 → null（fail-closed——选中面不可全知时
 * 复用无意义）。files 空/非数组 → null（调用方走整目录 computeTestFaceDigest 兜底）。
 * @param {string} testRoot
 * @param {string[]|null} files 相对 testRoot 的路径
 * @returns {string|null}
 */
export function computeSelectedTestFaceDigest(testRoot, files) {
  try {
    if (!Array.isArray(files) || files.length === 0) return null
    const parts = []
    for (const f of [...files].sort()) {
      parts.push(f + ':' + sha256(readFileSync(join(testRoot, f))))
    }
    return sha256(parts.join('|'))
  } catch { return null }
}

/**
 * 三键合成（v2）：全部分量就绪才出键；任一 null → null。
 * testSet = { runPlan, configDigest, testFaceDigest }（resolveTestSetIdentity + 面摘要合成）。
 * @returns {string|null} sha256 key
 */
export function computeTestLedgerKey({ projectRoot, testSet, cwd, env, ignoreFiles = [] }) {
  const code = computeCodeFingerprint(projectRoot, { ignoreFiles })
  const profile = computeEnvProfile({ cwd, env })
  if (!code || !testSet || !testSet.testFaceDigest || !profile) return null
  return sha256(JSON.stringify({ code, testSet, env: profile }))
}

/** consult/record 共用键计算（同源防两端口径漂移）。
 * 细分原因（task-05 / FR-05）：face 摘要读失败 → `test-face-unreadable`（区别于身份不可得 /
 * 其他键分量不可得 / 普通键不等）；identity 不可得 → `test-set-identity-unavailable`；
 * code/env 等其他分量不可得 → `key-component-unavailable`。
 * @returns {{ identity: object|null, key: string|null, reason: string|null }}
 */
function ledgerKeyFor({ runtimeRoot, changeName, projectRoot, testRoot, specBase, cwd, env }) {
  const selfIgnore = ledgerIgnorePath(runtimeRoot, changeName, projectRoot)
  const identity = resolveTestSetIdentity({ specBase })
  if (!identity) return { identity: null, key: null, reason: 'test-set-identity-unavailable' }
  // 选中集合摘要（files 非空时）优先；未选中 / 空集合 → 整目录摘要兜底（既有语义）。
  // 任一摘要读取失败（返回 null）→ test-face-unreadable（不再与普通分量不可得混同）。
  const selected = identity.runPlan[0]?.files
  const face = (Array.isArray(selected) && selected.length > 0)
    ? computeSelectedTestFaceDigest(testRoot, selected)
    : computeTestFaceDigest(testRoot)
  if (face === null) return { identity, key: null, reason: 'test-face-unreadable' }
  const key = computeTestLedgerKey({
    projectRoot,
    testSet: { runPlan: identity.runPlan, configDigest: identity.configDigest, testFaceDigest: face },
    cwd, env, ignoreFiles: selfIgnore ? [selfIgnore] : [],
  })
  if (!key) return { identity, key: null, reason: 'key-component-unavailable' }
  return { identity, key, reason: null }
}

/** 账本路径（per-change 单文件） */
export function testLedgerPath(runtimeRoot, changeName) {
  return runtimeStatePath(runtimeRoot, `test-ledger-${changeName}.json`)
}

/**
 * 查询：三键全等且有通过记录 → 复用。任一分量不可得/键不等/账本缺失损坏/版本不符 → 不复用
 * （fail-closed）。runPlan 随命中回放（供消费方如实展示实际命令）。
 *
 * 返回值增量（task-05 / FR-05，向后兼容：只增字段）：
 *   - `reason` 细分：`fail-closed: test-face-unreadable（…）`（测试面摘要读取失败）/
 *     `fail-closed: test-set-identity-unavailable（…）` / `fail-closed: key-component-unavailable（…）` /
 *     `no-ledger` / `key-mismatch` / `ledger-expired` / `ledger-invalid-or-failed-entry` / `ledger-read-error`
 *   - `status`：`reused`（账本命中，复用既有通过证据）| `skipped`（未复用——跳过复用链，由消费方
 *     实跑后在门禁证据投影为 `executed`；三门投影见 gates.js projectTestGateEvidence）
 * @returns {{ reuse: boolean, result?: object, runPlan?: Array<object>|null, reason: string, key?: string, status: 'reused'|'skipped' }}
 */
export function consultTestLedger({ runtimeRoot, changeName, projectRoot, testRoot, specBase, cwd, env }) {
  const { key, reason: keyReason } = ledgerKeyFor({ runtimeRoot, changeName, projectRoot, testRoot, specBase, cwd, env })
  if (!key) {
    const detail = keyReason === 'test-face-unreadable'
      ? '测试面摘要读取失败（test-face-unreadable）'
      : keyReason === 'test-set-identity-unavailable'
        ? '配置测试集身份不可解析（test-set-identity-unavailable）'
        : '键分量不可得（git/环境探针/配置身份任一失败，key-component-unavailable）'
    return { reuse: false, status: 'skipped', reason: `fail-closed: ${detail}`, keyReason: keyReason || null }
  }
  try {
    const p = testLedgerPath(runtimeRoot, changeName)
    if (!existsSync(p)) return { reuse: false, status: 'skipped', reason: 'no-ledger', key }
    const j = JSON.parse(readFileSync(p, 'utf8'))
    if (!j || j.schemaVersion !== 2 || !j.key || !j.result || j.result.pass !== true) {
      return { reuse: false, status: 'skipped', reason: 'ledger-invalid-or-failed-entry', key }
    }
    if (j.key !== key) return { reuse: false, status: 'skipped', reason: 'key-mismatch', key }
    // 时效（2026-11-30-test-ledger-content-ttl）：陈旧绿不复用（环境/依赖漂移防线）
    const ttlRaw = Number(process.env.SILLYSPEC_TEST_LEDGER_TTL_MS)
    const ttlMs = Number.isFinite(ttlRaw) && ttlRaw >= 0 ? ttlRaw : LEDGER_TTL_MS
    const ranAt = Date.parse(String(j.result.ranAt || ''))
    if (!Number.isFinite(ranAt) || Date.now() - ranAt > ttlMs) {
      return { reuse: false, status: 'skipped', reason: 'ledger-expired', key }
    }
    return { reuse: true, status: 'reused', result: j.result, runPlan: Array.isArray(j.runPlan) ? j.runPlan : null, reason: 'match', key }
  } catch {
    return { reuse: false, status: 'skipped', reason: 'ledger-read-error', key }
  }
}

/**
 * 记账：只有通过结果落账（fail-closed 层②——失败永不缓存）。键不可得 → 不记（下次仍真跑）。
 * 返回是否落账。
 */
export function recordTestLedger({ runtimeRoot, changeName, projectRoot, testRoot, specBase, cwd, env, result }) {
  if (!result || result.pass !== true) return false
  const { identity, key } = ledgerKeyFor({ runtimeRoot, changeName, projectRoot, testRoot, specBase, cwd, env })
  if (!identity || !key) return false
  try {
    writeAtomicSync(testLedgerPath(runtimeRoot, changeName), JSON.stringify({
      schemaVersion: 2,
      change: changeName,
      key,
      // runPlan 回放（审计面：账本声称复用的实际执行身份；不参与键——键已含其摘要）
      runPlan: identity.runPlan,
      result: {
        pass: true,
        total: result.total ?? null,
        failed: result.failed ?? [],
        failedFiles: result.failedFiles ?? [],
        durationMs: result.durationMs ?? null,
        strategy: result.strategy ?? null,
        ranAt: new Date().toISOString(),
      },
    }, null, 2) + '\n')
    return true
  } catch { return false }
}
