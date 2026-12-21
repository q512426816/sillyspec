/**
 * merge-driver-install.js — 知识库 merge driver 安装与注册状态（2026-12-14-sillyspec-c1-c3-knowledge task-05）
 *
 * 让 merge driver 随本包发布即生效（D-003 / D-009）：
 *  · .gitattributes 幂等追加四条规则（已存在跳过，原文件内容逐字保留）：
 *      .sillyspec/knowledge/decisions/*.md merge=sillyspec-knowledge
 *      .sillyspec/knowledge/fr/*.md        merge=sillyspec-knowledge
 *      .sillyspec/knowledge/INDEX.md       merge=sillyspec-index
 *      **‌/modules/*.changelog.md          merge=sillyspec-changelog
 *  · git config --local 写三条 merge.<名>.driver 命令串（node "<bin 绝对路径>" merge-driver <kind> %O %A %B %P；
 *    路径含空格加引号，每次 setup/init 幂等刷新以跟随升级）。
 *  · checkMergeDriverStatus 返回 { attributesOk, configOk, pathOk, stalePath } 供 doctor 三查。
 *
 * 约定：`sillyspec-knowledge` 一条 driver 覆盖 decisions 与 fr 两 kind——命令串传 kind=knowledge，
 * 由 CLI 入口按 %P 路径（/decisions/ → decision，/fr/ → fr）分派到 runMergeDriver 对应 kind。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeAtomicSync } from './fs-atomic.js'
import { git, gitQuiet } from './git-helper.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

/** .gitattributes 四条规则（pattern + driver 名） */
export const MERGE_DRIVER_RULES = [
  { pattern: '.sillyspec/knowledge/decisions/*.md', driver: 'sillyspec-knowledge' },
  { pattern: '.sillyspec/knowledge/fr/*.md', driver: 'sillyspec-knowledge' },
  { pattern: '.sillyspec/knowledge/INDEX.md', driver: 'sillyspec-index' },
  { pattern: '**/modules/*.changelog.md', driver: 'sillyspec-changelog' },
]

/** git config 三条 driver（name → CLI kind） */
export const MERGE_DRIVER_CONFIGS = [
  { name: 'sillyspec-knowledge', kind: 'knowledge' },
  { name: 'sillyspec-index', kind: 'index' },
  { name: 'sillyspec-changelog', kind: 'changelog' },
]

export const ruleLine = (r) => `${r.pattern} merge=${r.driver}`

/** 当前 CLI 入口 bin 绝对路径（由本模块位置推导 src/../bin/sillyspec.js） */
export function defaultBinPath() {
  return resolve(join(__dirname, '..', 'bin', 'sillyspec.js'))
}

const normPath = (p) => String(p || '').replace(/\\/g, '/')
const samePath = (a, b) => process.platform === 'win32'
  ? normPath(a).toLowerCase() === normPath(b).toLowerCase()
  : normPath(a) === normPath(b)

/** driver 命令串：node "<bin 绝对路径>" merge-driver <kind> %O %A %B %P（路径含空格靠双引号保护） */
export function buildDriverCommand({ binPath, kind }) {
  return `node "${normPath(binPath)}" merge-driver ${kind} %O %A %B %P`
}

/** 从已注册命令串提取 bin 路径（优先双引号形态，退化到 node 后首个 token） */
export function extractBinFromCommand(cmd) {
  const s = String(cmd || '').trim()
  if (!s) return null
  const q = /"([^"]+)"/.exec(s)
  if (q) return q[1]
  const m = /^node\s+(\S+)\s+merge-driver\b/.exec(s)
  return m ? m[1] : null
}

function isGitRepo(repoRoot) {
  return gitQuiet(repoRoot, ['rev-parse', '--is-inside-work-tree']) === 'true'
}

/**
 * 幂等安装 merge driver。
 * @param {{ repoRoot: string, binPath?: string }} opts
 * @returns {{ skipped?: string, repoRoot: string, binPath: string, attributesChanged: boolean, configChanged: string[],
 *   attributesOk: boolean, configOk: boolean, pathOk: boolean, stalePath: boolean }}
 */
export function installMergeDriver({ repoRoot, binPath = defaultBinPath() } = {}) {
  const root = resolve(repoRoot || process.cwd())
  const bin = normPath(resolve(binPath))
  const base = { repoRoot: root, binPath: bin, attributesChanged: false, configChanged: [] }
  if (!isGitRepo(root)) {
    return { ...base, skipped: 'not_git_repo', attributesOk: false, configOk: false, pathOk: false, stalePath: false }
  }

  // 1) .gitattributes 幂等追加（已存在的规则行跳过；不改动既有行）
  const attrPath = join(root, '.gitattributes')
  const existing = existsSync(attrPath) ? readFileSync(attrPath, 'utf8') : ''
  const present = new Set(existing.split(/\r?\n/).map((l) => l.trim()))
  const missing = MERGE_DRIVER_RULES.filter((r) => !present.has(ruleLine(r)))
  if (missing.length > 0) {
    let next = existing
    if (next && !next.endsWith('\n')) next += '\n'
    next += missing.map(ruleLine).join('\n') + '\n'
    writeAtomicSync(attrPath, next)
    base.attributesChanged = true
  }

  // 2) git config --local 三条 driver 命令串（值相同则不重写，重复运行零 diff）
  for (const cfg of MERGE_DRIVER_CONFIGS) {
    const key = `merge.${cfg.name}.driver`
    const want = buildDriverCommand({ binPath: bin, kind: cfg.kind })
    const cur = gitQuiet(root, ['config', '--local', '--get', key])
    if (cur === want) continue
    git(root, ['config', '--local', key, want])
    base.configChanged.push(key)
  }

  return { ...base, ...checkMergeDriverStatus({ repoRoot: root, binPath: bin }) }
}

/**
 * 安装状态三查（doctor 消费）：规则在场 / driver 已注册 / 注册路径与当前 bin 一致。
 * attributesOk 只查规则在场，不查 knowledge 目录是否被 git 跟踪（盲区 #3 接受）。
 * @param {{ repoRoot: string, binPath?: string }} opts
 * @returns {{ attributesOk: boolean, configOk: boolean, pathOk: boolean, stalePath: boolean,
 *   missingRules?: string[], missingConfigs?: string[], registeredPaths?: Record<string,string|null>, expectedBin?: string }}
 */
export function checkMergeDriverStatus({ repoRoot, binPath = defaultBinPath() } = {}) {
  const root = resolve(repoRoot || process.cwd())
  const expected = normPath(resolve(binPath))
  if (!isGitRepo(root)) {
    return { attributesOk: false, configOk: false, pathOk: false, stalePath: false, expectedBin: expected, notGitRepo: true }
  }
  const attrPath = join(root, '.gitattributes')
  const lines = existsSync(attrPath) ? new Set(readFileSync(attrPath, 'utf8').split(/\r?\n/).map((l) => l.trim())) : new Set()
  const missingRules = MERGE_DRIVER_RULES.filter((r) => !lines.has(ruleLine(r))).map(ruleLine)
  const attributesOk = missingRules.length === 0

  const missingConfigs = []
  const registeredPaths = {}
  let stalePath = false
  for (const cfg of MERGE_DRIVER_CONFIGS) {
    const key = `merge.${cfg.name}.driver`
    const cur = gitQuiet(root, ['config', '--local', '--get', key])
    registeredPaths[cfg.name] = cur || null
    if (!cur) { missingConfigs.push(key); continue }
    const bin = extractBinFromCommand(cur)
    if (!bin || !samePath(bin, expected)) stalePath = true
  }
  const configOk = missingConfigs.length === 0
  const pathOk = configOk && !stalePath
  return { attributesOk, configOk, pathOk, stalePath, missingRules, missingConfigs, registeredPaths, expectedBin: expected }
}

export default { MERGE_DRIVER_RULES, MERGE_DRIVER_CONFIGS, installMergeDriver, checkMergeDriverStatus, defaultBinPath, buildDriverCommand, extractBinFromCommand }
