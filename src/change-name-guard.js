/**
 * change-name-guard.js — 变更名校验零依赖纯叶子（2026-12-14-delivery-boundary-review task-01，D-008@v2）。
 *
 * 职责：从 src/run/shared.js 原样迁入 `assertSafeChangeName`（路径穿越消毒）与
 * `assertDatedChangeName`（日期前缀门禁），供 `delivery-canonical.js`（B）与
 * `master-apply.js`（C）直接 import——`src/run/shared.js` 顶层静态 import
 * `../stages/execute.js` / `../stages/plan.js`（shared.js:114-115，2026-10-28-stages-cycle-root-fix
 * 记载的 ESM 环形态），若共享底座经 shared.js 间接引用会把 `stages/` 子树拖进
 * 规范化/建包链路的静态依赖面并可能在 stageRegistry 求值期触发 TDZ。
 * 本模块零依赖（仅 Error 构造），`src/run/shared.js` 改为 re-export 保持既有调用方
 * （src/index.js、src/command-registry.js、src/change-delete.js 等约 40 处）零变化。
 *
 * 行为与注释逐字保留（含 2026-10-11 CJK 放行、2026-11-30 usage 标记 exit 2）——本迁移
 * 是定义位置变化，不是语义变化；test/assert-safe-change-name.test.mjs 与
 * test/change-name-date-gate.test.mjs 继续经 `../src/run/shared.js` 导入作为回归锚。
 */

// ── 变更名路径穿越消毒（F6）──
// change 名会被 join 进 .sillyspec/changes/<name>/ 当目录用。若含 ../ 或路径分隔符，
// 会逃出 changes/ 写到任意位置（如 --change ../../etc/x 把 proposal.md 写到 changes 同级之外）。
// 在 --change 解析边界统一消毒，比在每个 join 点守卫更集中。合法名：字母/数字/._-/CJK，
// 禁分隔符与 ..
// 2026-10-11-sync-conflict-tri-fix FR-03：字符集扩 CJK（一-鿿，与下方 assertDatedChangeName
// slug 同集）——本守卫的本职是路径穿越消毒，ASCII 限制是历史误伤：磁盘既有中文名变更
//（实测 2026-10-10-取消LTC宽表校验规则）被拒致 platform sync/resolve 无法操作。
// 新建变更名仍受 assertDatedChangeName 日期前缀门约束，不因本放宽回归。
export function assertSafeChangeName(name, label = '变更名') {
  if (name == null) return
  const s = String(name)
  // 2026-11-30-cli-rejection-matrix：用法错误统一 exit 2——抛错带 usage 标记，main catch 据此
  // 输出 2（原文案与抛出点不变；命令内显式 try/catch 的站点仍自管退出码）。
  const usageError = (msg) => { const e = new Error(msg); e.usage = true; return e }
  if (s === '') throw usageError(`${label}不能为空`)
  // 含路径分隔符 或 父目录穿越段 → 拒绝（Windows 下 \\ 也算）
  if (/[\\/]/.test(s) || /(^|[/\\])\.\.(?=$|[/\\])/.test(s) || s === '..' || s.includes('..')) {
    throw usageError(`${label}「${s}」含路径分隔符或 ..，禁止路径穿越（变更名只能是 .sillyspec/changes/ 下的一个目录名，不能逃出）`)
  }
  if (!/^[\w.\-一-鿿]+$/.test(s)) {
    throw usageError(`${label}「${s}」含非法字符（仅允许字母、数字、._-、中文）`)
  }
}

// ── 变更名日期前缀门禁（brainstorm step6 规则 CLI 化）──
// 规则出处：stages/brainstorm.js step6「变更名格式 YYYY-MM-DD-<简短描述>」此前只是 prompt 约束，
// agent 自拟/重命名丢日期前缀时 CLI 照单全收静默物化（2026-09-11 实证：friction-signal-hint）。
// 语义：只拦「新建/改名」——调用方须先确认名字未物化（无 DB 行、无 changes/ 目录含归档），
// 历史 DB/目录已存在的旧变更不追诉（归档里 auto-flow-optimization 等 10 个无前缀名照常可读）。
// 豁免：quick-<8hex> 会话 key 与 default 兜底 key 是系统生成名，非 agent 自拟描述名。
// 日期只校验形状（月 01-12 日 01-31），不校验「当天」——跨天续跑/次日重命名不应被拦。
// slug 首字符放宽含 CJK（一-鿿，与 flow 族 validateChangeName 同字符集）：flow start 2026-09-28
// 起复用本校验器，中文名（平台键 2026-09-25-中文名-a1b2c3 形态）是 flow 族既有测试特性；
// 上游 assertSafeChangeName 自 2026-10-11-sync-conflict-tri-fix 起同放行 CJK（此前 ASCII
// 限宽拦中文名，属历史误伤，见该守卫注释）。
export const DATED_CHANGE_NAME_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])-[a-zA-Z0-9一-鿿][\w.\-一-鿿]*$/
export function assertDatedChangeName(name, label = '变更名') {
  if (name == null) return
  const s = String(name)
  if (s === 'default' || /^quick-[0-9a-f]{8}$/.test(s)) return
  if (DATED_CHANGE_NAME_RE.test(s)) return
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const example = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-<简短描述>`
  throw new Error(
    `${label}「${s}」缺少日期前缀或格式非法——新变更名必须形如 YYYY-MM-DD-<简短描述>（例如 ${example}）。` +
    `此为 brainstorm step6 既定规则，现由 CLI 强制：格式不合规不予执行。已存在的旧名变更不受影响`
  )
}
