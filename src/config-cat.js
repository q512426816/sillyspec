import { homedir } from 'os'
import { sep } from 'path'
/**
 * config-cat.js — local.yaml 实际值读取的权威路径解析器（`sillyspec config cat` 数据源）。
 *
 * 背景（2026-08-21 root-local-yaml 治理）：`config schema` 只列键不含值，agent 拿实际配置
 * 只能翻文件——worktree 内 `.sillyspec/` 是 checkout 副本，gitignored 的 local.yaml 不随
 * checkout 出现，agent 找不到就漂去项目根乱找甚至乱建。cat 按「文件存在」解析真实路径，
 * agent 不需要知道文件在哪。
 *
 * 候选链（首个「文件存在」者胜）：
 * 1. specBase（--spec-dir / 平台 pointer / resolveSpecDir 祖先链首个 .sillyspec 目录）——
 *    resolveSpecDir 按「目录存在」命中，worktree 内会停在副本目录，文件并不在那里；
 * 2. cwd 祖先链逐级 <dir>/.sillyspec/local.yaml——worktree 副本无此文件会继续向上命中主仓
 *    （sillyspec worktree 恒挂在 <主仓>/.sillyspec/.runtime/worktrees/ 下，祖先链必达）；
 * 3. git common-dir 反推主仓根——用户手动 `git worktree add` 到任意位置时的兜底。
 *
 * 候选链不含项目根 <dir>/local.yaml——那里从来没有这个文件（hook 同步拦写）。
 * 纯只读；平台 pointer 异常由调用方吞掉走祖先链（真实 reader 各自 fail-closed，cat 是
 * 只读便利口，不必加重）。
 */
import { existsSync } from 'fs'
import { join, resolve, dirname } from 'path'
import { gitQuiet } from './git-helper.js'
import { flatKeys } from './config-schema.js'
import { flowSnapshotEnabled } from './flow-snapshot.js'

// 2026-12-30-flow-snapshot-dedup A2：resolveLocalYaml 的 `rev-parse --git-common-dir` 进程内 memo
// （同一 start 归一化路径只查一次；成功值才缓存，失败每次重试=旧行为；SILLYSPEC_FLOW_SNAPSHOT=off 关闭）。
const _gitCommonDirMemo = new Map()

function gitCommonDirMemoized(start) {
  if (!flowSnapshotEnabled()) return gitQuiet(start, ['rev-parse', '--git-common-dir'])
  const key = process.platform === 'win32' ? String(start).toLowerCase() : String(start)
  if (_gitCommonDirMemo.has(key)) return _gitCommonDirMemo.get(key)
  const v = gitQuiet(start, ['rev-parse', '--git-common-dir'])
  if (v !== null && v !== undefined && String(v).trim()) _gitCommonDirMemo.set(key, v)
  return v
}

/**
 * 解析真实 local.yaml 路径。
 * @param {string} dir 起点目录（CLI --dir / cwd）
 * @param {{ specBase?: string|null }} [opts] specBase = resolvePlatformSpecDir 预解析结果（可 null）
 * @returns {{ exists: boolean, path: string|null, source: string|null, searched: string[] }}
 *   searched 为候选链前几个路径（未命中时供人看「找过哪里」，最多 6 条）
 */
export function resolveLocalYaml(dir, opts = {}) {
  const start = resolve(dir || process.cwd())
  const seen = new Set()
  const candidates = []
  const push = (p, source) => {
    const key = resolve(p)
    if (seen.has(key)) return
    seen.add(key)
    candidates.push({ path: key, source })
  }

  // home 拒绝守卫（e4f2855 resolveSpecDir 同款，2026-09-09 补到 local.yaml 候选链）：
  // 起点在 home 子树内（如 Temp 下的测试 fixture）时，祖先链走到 home 层不得命中
  // ~/.sillyspec/local.yaml——那是用户全局配置，不是本项目配置；register-repo 写侧
  // 经 resolveLocalYamlWriteTarget 同链解析，误命中会把项目注册静默写进全局配置
  // （local-register.test.mjs 实证）。
  const home = homedir()
  // 大小写归一比较（批 D-④）：Windows 盘符/路径大小写不敏感，--dir 手输小写形态绕过
  // startsWith 守卫 → 误命中 ~/.sillyspec 全局配置（写侧同链会把项目注册写进全局）
  const ci = (p) => (process.platform === 'win32' ? String(p).toLowerCase() : String(p))
  const originBelowHome = start !== home && ci(start).startsWith(ci(home) + sep)
  if (opts.specBase) push(join(opts.specBase, 'local.yaml'), 'spec 根（--spec-dir/平台 pointer/最近 .sillyspec）')
  let passedHome = false
  for (let d = start; ; d = dirname(d)) {
    // passedHome：经过 home 后不再入候选（resolveSpecDir e4f2855 同款语义）——套件隔离下
    // HOME 与 fixture 可能同根（HOME=suiteTmp、fixture=suiteTmp/x），遍历越过 home 层后
    // 仍会撞真实 home 的 ~/.sillyspec/local.yaml，须整段截断。
    if (!(passedHome || (originBelowHome && ci(d) === ci(home)))) {
      push(join(d, '.sillyspec', 'local.yaml'), 'cwd 祖先链（worktree 内向上命中主仓；home 层受守卫跳过）')
    }
    if (ci(d) === ci(home)) passedHome = true
    const parent = dirname(d)
    if (parent === d) break
  }
  // git 兜底：linked worktree 内 --git-common-dir 指向主仓共享 .git，dirname 即主仓根
  const commonDir = gitCommonDirMemoized(start)
  if (commonDir) {
    const mainRoot = dirname(resolve(start, String(commonDir).trim()))
    push(join(mainRoot, '.sillyspec', 'local.yaml'), 'git common-dir 反推主仓根')
  }

  const hit = candidates.find(c => existsSync(c.path))
  return {
    exists: !!hit,
    path: hit ? hit.path : null,
    source: hit ? hit.source : null,
    searched: candidates.slice(0, 6).map(c => c.path),
  }
}

/**
 * 按 config-schema 的 secret 标记对 local.yaml 文本行级打码（`sillyspec config cat` 输出用）：
 * secret 键（如 platform.token / mcp.token / platform.url / mcp.url）的值替换为 "***"，
 * 保留键名、缩进、注释与其它行——防凭据经 config cat 输出流入会话导出（2026-12-25 实测）。
 * 行级解析只认两段式「顶格段名 + 缩进键」，不引入新依赖；secret 键集合由 schema 驱动。
 */
export function redactLocalYaml(text) {
  if (typeof text !== 'string' || text.length === 0) return text
  const secretPaths = new Set(flatKeys().filter((k) => k.secret === true).map((k) => k.path))
  if (secretPaths.size === 0) return text
  let section = null
  return text.split('\n').map((rawLine) => {
    const cr = rawLine.endsWith('\r') ? '\r' : ''
    const line = cr ? rawLine.slice(0, -1) : rawLine
    const sec = /^([A-Za-z0-9_-]+)\s*:\s*(?:#.*)?\s*$/.exec(line)
    if (sec) { section = sec[1]; return rawLine }
    if (/^\S/.test(line)) { section = null; return rawLine }
    const kv = /^(\s+)([A-Za-z0-9_-]+)\s*:(\s*)(.*)$/.exec(line)
    if (!kv) return rawLine
    const [, indent, key] = kv
    const path = section ? `${section}.${key}` : key
    if (!secretPaths.has(path)) return rawLine
    return `${indent}${key}: "***"${cr}`
  }).join('\n')
}

/**
 * 写侧目标解析（`sillyspec local register-repo` 用）：已存在 local.yaml → 就地更新该文件
 * （含 worktree → 主仓解析）；全不存在 → 取 specBase（或 cwd 链）候选，但候选落在 worktree
 * 副本下（<主仓>/.sillyspec/.runtime/worktrees/ 内）时重定向 git common-dir 主仓根——
 * local.yaml 是 gitignored 不随 worktree checkout，写进副本目录是死配置。
 *
 * @param {string} dir 起点目录
 * @param {{ specBase?: string|null }} [opts]
 * @returns {{ path: string, existed: boolean }}
 */
export function resolveLocalYamlWriteTarget(dir, opts = {}) {
  const r = resolveLocalYaml(dir, opts)
  if (r.exists) return { path: r.path, existed: true }
  const start = resolve(dir || process.cwd())
  const preferred = opts.specBase ? join(opts.specBase, 'local.yaml') : join(start, '.sillyspec', 'local.yaml')
  const posix = resolve(preferred).replace(/\\/g, '/')
  if (posix.includes('/.sillyspec/.runtime/worktrees/')) {
    const commonDir = gitQuiet(start, ['rev-parse', '--git-common-dir'])
    if (commonDir) {
      const mainRoot = dirname(resolve(start, String(commonDir).trim()))
      return { path: join(mainRoot, '.sillyspec', 'local.yaml'), existed: false }
    }
  }
  return { path: resolve(preferred), existed: false }
}

// 2026-12-30-cli-tick-hint-and-review-prompt-slim own 最终态刷新：本文件属 baseline 后他侧 flow-snapshot-dedup 接线面——隔离验证输入快照按本变更 own 物化时需含 HEAD 版（否则 flow-snapshot 等价性断言 A1/A2/A7 在快照内失效）。
