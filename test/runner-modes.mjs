/**
 * runner-modes.mjs — runner 输出折叠与冒烟档选择纯函数（2026-12-19-test-silent-smoke）
 *
 * run-tests.mjs 的模式逻辑提纯（对齐 runner-failure-face.mjs 形态：纯函数无 IO 副作用，
 * 打印/读盘/exit 由入口 runner 决定）：
 *   formatFileReport   文件级输出折叠决策——通过且非 verbose 仅一行摘要（成功噪音是
 *                      1035 文件全量透传输出体量的绝大头），失败/verbose 恒 full 全透传
 *                      （失败现场零损失、排查逃生阀常在）；
 *   parseSmokeList     冒烟清单文本解析（# 注释/空行剔除、分隔符归一、去重保序）；
 *   selectSmokeFace    当前文件集 ∩ 清单 → { face, dropped }（与 filterToFailedFace 同构：
 *                      relOf 注入相对路径形态，basename 兜底，失踪项进 dropped 不静默）；
 *   validateModeFlags  --smoke 与 --failed 语义互斥；
 *   validateSmokeList  清单缺席/为空 fail-closed（防误判在跑冒烟实际全量或空跑）。
 */
import { readFileSync, existsSync } from 'node:fs'

/** 清单文本 → 路径数组（# 注释/空行剔除、分隔符归一 /\、去重保序）。 */
export function parseSmokeList(text) {
  const out = []
  const seen = new Set()
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const name = line.replace(/\\/g, '/')
    if (seen.has(name)) continue
    seen.add(name)
    out.push(name)
  }
  return out
}

/**
 * 当前文件集 ∩ 冒烟清单 → { face, dropped }。
 * 匹配双形态：等于 relOf(file)（相对路径，分隔符归一）或 basename 即命中——子目录测试
 * 清单可写 `dispatch/x.test.mjs`（须传 relOf）或仅 `x.test.mjs`（basename 兜底）。
 * face 按当前 files 顺序；dropped=清单中未命中任何文件的名字（调用方 warn 不静默）。
 */
export function selectSmokeFace(files, smokeNames, relOf = null) {
  const wanted = new Set((smokeNames || []).map((n) => String(n).replace(/\\/g, '/')))
  const face = []
  const dropped = []
  const hit = new Set()
  for (const f of files) {
    const basename = f.split(/[\\/]/).pop()
    const rel = relOf ? String(relOf(f)).replace(/\\/g, '/') : null
    if (wanted.has(basename)) {
      face.push(f)
      hit.add(basename)
    } else if (rel && wanted.has(rel)) {
      face.push(f)
      hit.add(rel)
    }
  }
  for (const n of wanted) if (!hit.has(n)) dropped.push(n)
  return { face, dropped }
}

/**
 * 文件级输出折叠决策（纯决策不含输出正文——summary 模式下 stdout/stderr 不进入返回值，
 * 调用方据此丢弃；full 模式调用方维持现状原样 write）。
 * - 通过 && !verbose → { mode: 'summary', line }：一行 `  ✅ <file> (<ms>ms)`
 * - 通过 && verbose  → { mode: 'full' }：现状全透传形态
 * - 失败（任意 verbose）→ { mode: 'full' }：失败现场零损失
 */
export function formatFileReport({ ok, verbose, file, ms }) {
  if (ok && !verbose) {
    return { mode: 'summary', line: `  ✅ ${file} (${ms}ms)` }
  }
  return { mode: 'full' }
}

/** --smoke 与 --failed 语义互斥（冒烟=按清单预防性快跑，failed=按失败清单修复验证——组合态语义混乱）。 */
export function validateModeFlags({ smoke, failed }) {
  if (smoke && failed) {
    return { exitCode: 2, error: '--smoke 与 --failed 互斥：冒烟档按清单选测，--failed 按上次失败清单复跑——请只用其一' }
  }
  return null
}

/** 冒烟清单缺席/为空 → fail-closed exit 2（防误判在跑冒烟实际全量或空跑）。 */
export function validateSmokeList(names) {
  if (!Array.isArray(names) || names.length === 0) {
    return { exitCode: 2, error: '冒烟清单缺席或为空——fail-closed 拒跑（防误判在跑冒烟实际全量/空跑）；请检查 test/smoke-set.txt 或 SILLYSPEC_TEST_SMOKE_LIST' }
  }
  return null
}

/** 读冒烟清单（缺席返回 []，由 validateSmokeList 判 fail-closed）：路径可用 env SILLYSPEC_TEST_SMOKE_LIST 覆写（并行分家，与失败清单同哲学）。 */
export function loadSmokeList(listPath) {
  try {
    if (!existsSync(listPath)) return []
    return parseSmokeList(readFileSync(listPath, 'utf8'))
  } catch {
    return []
  }
}

/**
 * 失败清单路径分家（2026-12-19-test-selection-review-fixes FR-02）：smoke 模式用独立
 * 清单（同目录 test-smoke-last-failures.txt）——冒烟与全量共用一份清单时，一次冒烟全绿
 * 会清掉全量测试留下的失败记录（评审实证缺陷）。envOverride（SILLYSPEC_TEST_SMOKE_FAILURE_LIST）
 * 优先；非 smoke 模式路径原样（全量/--failed 行为零回归）。
 */
export function resolveFailureListPath({ smoke, failureListPath, envOverride = null }) {
  if (!smoke) return failureListPath
  if (envOverride) return envOverride
  // 保留原路径的分隔符形态（Windows join 产物是反斜杠，不被改写）
  const sepMatch = String(failureListPath).match(/([\\/])[^\\/]*$/)
  const sep = sepMatch ? sepMatch[1] : '/'
  const dir = sepMatch ? String(failureListPath).slice(0, sepMatch.index) : '.'
  return `${dir}${sep}test-smoke-last-failures.txt`
}

/**
 * 有效冒烟集合判定（fail-closed）：清单非空但项全部失踪（face 空）→ exit 2——
 * 此前走全量空面早退 exit 0，「0 个文件全绿」是静默空跑假成功（评审复现）。
 */
export function validateSmokeFace({ face, dropped }) {
  if ((!face || face.length === 0) && dropped && dropped.length > 0) {
    return {
      exitCode: 2,
      error: `冒烟清单 ${dropped.length} 项全部失踪（改名/已删）——有效冒烟集合为空，fail-closed 拒跑（防零测试假成功）；请更新清单`,
    }
  }
  return null
}
