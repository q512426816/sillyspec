/**
 * _static-lint.mjs — lint 门第二阶段：ESLint 静态缺陷小集（2026-11-30-lint-undef-gate）
 *
 * 背景：node --check 只做语法解析、不做作用域解析——未声明变量被 fail-soft catch 吞成
 * 死功能的形态（2026-11-30 审计 4 处实证）结构上测不到。本模块经 npx eslint@9.39.5
 * （版本锁死保证多机判定一致；不进 devDependencies——保持极简依赖面）扫指定目录，
 * 规则面见仓根 eslint.config.mjs（error 级零误报小集）。
 *
 * 退出语义（check-syntax 聚合面）：
 * - eslint exit 0  → 通过（返回 { code: 0 }）
 * - eslint exit 1  → 真违规（返回 { code: 1, output }——lint 门阻断）
 * - eslint exit ≥2 / spawn error / 超时 → 工具不可用（返回 { code: null, reason }——
 *   warn 留痕跳过，fail-soft 与 local.yaml commands.lint 标 unavailable 同语义；
 *   离线/受限网不误伤既有语法门）
 */
import { spawn } from 'node:child_process'

export const ESLINT_VERSION = '9.39.5'

/**
 * @param {string[]} dirs 待扫目录（相对 cwd，如 ['src', 'bin']）
 * @param {{ cwd?: string, timeoutMs?: number, extraArgs?: string[] }} [opts]
 * @returns {Promise<{ code: number|null, output: string, reason?: string }>}
 */
export function runStaticLint(dirs, { cwd = process.cwd(), timeoutMs = 300_000, extraArgs = [] } = {}) {
  return new Promise((resolve) => {
    const child = spawn('npx', ['--yes', `eslint@${ESLINT_VERSION}`, '-c', 'eslint.config.mjs', '--format', 'stylish', ...(dirs || []), ...extraArgs], {
      cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      shell: process.platform === 'win32', // Windows npx 是 .cmd 垫片，spawn 需 shell 解析（eslint 参数为固定字面量，无注入面）
      timeout: timeoutMs,
    })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { out += d })
    child.on('close', (code, signal) => {
      if (signal) return resolve({ code: null, output: out, reason: `eslint 超时/被信号终止（${signal}）` })
      if (code === 0 || code === 1) return resolve({ code, output: out })
      return resolve({ code: null, output: out, reason: `eslint 退出码 ${code}（工具/配置问题，非源码违规）` })
    })
    child.on('error', (e) => resolve({ code: null, output: out, reason: `eslint 启动失败：${e.message}` }))
  })
}
