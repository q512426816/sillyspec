/**
 * config-cat 测试 — `sillyspec config cat` 的 local.yaml 真实路径解析（2026-08-21 root-local-yaml 治理）。
 *
 * 覆盖：
 * 1. 直接命中：<dir>/.sillyspec/local.yaml（cwd 祖先链来源）。
 * 2. specBase 优先：显式 spec 根候选排在祖先链之前。
 * 3. 根目录 local.yaml 永不命中——候选链不含 <dir>/local.yaml（项目根没有这个文件）。
 * 4. sillyspec 标准布局 worktree（挂在 <主仓>/.sillyspec/.runtime/worktrees/ 下）：worktree 的
 *    .sillyspec 是 checkout 副本无 local.yaml（gitignored）→ 祖先链向上命中主仓（真实 git worktree add）。
 * 5. 外置 linked worktree（用户手动 git worktree add 到任意位置）→ git common-dir 兜底命中主仓。
 * 6. CLI 集成：cat / cat --json / 未找到退出码 / worktree cwd 下解析到主仓。
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, renameSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { execFileSync, spawnSync } from 'child_process'
import { tmpdir, homedir } from 'os'

import { resolveLocalYaml } from '../src/config-cat.js'
import { pathEq } from './_path-eq.mjs'

const testDir = dirname(fileURLToPath(import.meta.url))
const binPath = join(testDir, '..', 'bin', 'sillyspec.js')

let failed = 0
let total = 0
function assert(condition, msg) {
  total++
  if (!condition) { failed++; console.log(`  ❌ FAIL: ${msg}`) }
  else console.log(`  ✅ PASS: ${msg}`)
}

function sh(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

// ── 隔离：临时备份真实 home 的 .sillyspec/local.yaml，防止污染测试 ──
const homeSpecDir = join(homedir(), '.sillyspec')
const homeLocalYaml = join(homeSpecDir, 'local.yaml')
const homeLocalYamlBak = homeLocalYaml + '.test-bak'
let hadHomeLocalYaml = false
if (existsSync(homeLocalYaml)) {
  hadHomeLocalYaml = true
  try { renameSync(homeLocalYaml, homeLocalYamlBak) } catch {}
}

// ── fixture：真实 git 仓 + 主仓 .sillyspec/local.yaml + 两种布局的 linked worktree ──
const base = mkdtempSync(join(tmpdir(), 'sillyspec-configcat-'))
const main = join(base, 'main')
const YAML = 'mcp:\n  url: http://hub.local\n  token: secret\n'
try {
  mkdirSync(join(main, '.sillyspec'), { recursive: true })
  writeFileSync(join(main, '.sillyspec', 'local.yaml'), YAML)
  writeFileSync(join(main, '.gitignore'), '.sillyspec/local.yaml\n')
  sh(['init', '-q'], main)
  sh(['config', 'user.email', 't@t.local'], main)
  sh(['config', 'user.name', 't'], main)
  writeFileSync(join(main, 'README.md'), 'x\n')
  sh(['add', '.'], main)
  sh(['commit', '-qm', 'init'], main)
  // sillyspec 标准布局：worktree 挂主仓 .sillyspec/.runtime/worktrees/ 下
  const stdWt = join(main, '.sillyspec', '.runtime', 'worktrees', 'demo-change')
  sh(['worktree', 'add', '-q', stdWt, '-b', 'demo-change'], main)
  // 外置布局：用户手动挂到任意位置（主仓的兄弟目录，祖先链不可达，只能靠 git 兜底）
  const extWt = join(base, 'external-wt')
  sh(['worktree', 'add', '-q', extWt, '-b', 'external'], main)

  // ── 1. 直接命中 ──
  console.log('\n--- 1. 主仓直接命中 ---')
  {
    const r = resolveLocalYaml(main)
    assert(r.exists === true, '主仓内命中 local.yaml')
    assert(pathEq(r.path, join(main, '.sillyspec', 'local.yaml')), `路径=<主仓>/.sillyspec/local.yaml（实际 ${r.path}）`)
    assert(typeof r.source === 'string' && r.source.length > 0, 'source 非空')
  }

  // ── 2. specBase 优先 ──
  console.log('\n--- 2. specBase 候选最先 ---')
  {
    const other = join(base, 'other-spec')
    mkdirSync(other, { recursive: true })
    writeFileSync(join(other, 'local.yaml'), 'x: 1\n')
    const r = resolveLocalYaml(main, { specBase: other })
    assert(r.exists === true && pathEq(r.path, join(other, 'local.yaml')), 'specBase 候选最先命中')
    assert(r.source.includes('spec 根'), 'source 标注 spec 根')
  }

  // ── 3. 根目录 local.yaml 永不命中 ──
  console.log('\n--- 3. 根级 local.yaml 不进候选链 ---')
  {
    const rootOnly = join(base, 'rootonly')
    mkdirSync(rootOnly, { recursive: true })
    writeFileSync(join(rootOnly, 'local.yaml'), 'legacy: 1\n')
    const r = resolveLocalYaml(rootOnly)
    assert(r.exists === false, '只有根级 local.yaml 时 exists=false')
    assert(!r.searched.some(p => p === join(rootOnly, 'local.yaml')), 'searched 不含根级 local.yaml')
  }

  // ── 4. 标准布局 worktree：祖先链命中主仓 ──
  console.log('\n--- 4. worktree（sillyspec 标准布局）→ 主仓 ---')
  {
    const r = resolveLocalYaml(stdWt)
    assert(r.exists === true, 'worktree 内命中（local.yaml 不随 checkout 出现）')
    assert(pathEq(r.path, join(main, '.sillyspec', 'local.yaml')), `解析到主仓配置（实际 ${r.path}）`)
  }

  // ── 5. 外置 worktree：git common-dir 兜底 ──
  console.log('\n--- 5. 外置 worktree → git 兜底主仓 ---')
  {
    const r = resolveLocalYaml(extWt)
    assert(r.exists === true, '外置 worktree 内命中')
    assert(pathEq(r.path, join(main, '.sillyspec', 'local.yaml')), `git 兜底解析到主仓（实际 ${r.path}）`)
    assert(r.source.includes('git common-dir'), 'source 标注 git 兜底')
  }

  // ── 6. CLI 集成 ──
  console.log('\n--- 6. CLI 集成（sillyspec config cat …） ---')
  function runCli(args, cwd) {
    // spawnSync 双流捕获：锚定警告走 stderr（console.warn，2026-10-20-cli-worktree-cwd-anchor）
    const r = spawnSync(process.execPath, [binPath, 'config', ...args], {
      cwd, encoding: 'utf8', timeout: 60_000,
    })
    return { code: r.status ?? 1, out: (r.stdout || '') + (r.stderr || '') }
  }
  {
    const r = runCli(['cat'], main)
    assert(r.code === 0, `主仓 config cat 退出 0（实际 ${r.code}）`)
    assert(r.out.includes(join(main, '.sillyspec', 'local.yaml')), 'cat 输出真实路径')
    assert(r.out.includes('"***"'), 'cat 输出 secret 键（mcp.url/mcp.token）已打码')
    assert(!r.out.includes('http://hub.local'), 'cat 输出不出现明文 secret 值')
  }
  {
    // 2026-10-20-cli-worktree-cwd-anchor 改钉：worktree cwd 由 exit 2 硬拦改为锚定主仓根执行
    // （坑 cli-cwd-coupling 拦→导）；显式 --allow-worktree-cwd 放行后，git common-dir 兜底仍解析到主仓配置（原意图保留）
    const r = runCli(['cat'], stdWt)
    assert(r.code === 0, `worktree cwd 锚定后 cat 以主仓口径退出 0（实际 ${r.code}）`)
    assert(r.out.includes('已自动锚定主仓根'), `锚定警告可见（实际：${r.out.slice(-160)}）`)
    assert(r.out.includes(join(main, '.sillyspec', 'local.yaml')), '锚定后解析到主仓配置（写入/读取单源）')
    const r2 = runCli(['--allow-worktree-cwd', 'cat'], stdWt)
    assert(r2.code === 0, `--allow-worktree-cwd 放行后退出 0（实际 ${r2.code}）`)
    assert(r2.out.includes(join(main, '.sillyspec', 'local.yaml')), '放行后 worktree cwd 仍解析到主仓配置')
  }
  {
    const r = runCli(['cat', '--json'], main)
    let parsed = null
    try { parsed = JSON.parse(r.out) } catch {}
    assert(parsed !== null && parsed.exists === true, 'cat --json 输出合法 JSON 且 exists=true')
    assert(parsed !== null && String(parsed.content || '').includes('"***"'), 'cat --json content 含 content 且 secret 已打码')
    assert(parsed !== null && !String(parsed.content || '').includes('http://hub.local'), 'cat --json content 不出现明文 secret 值')
  }
  {
    const empty = join(base, 'empty')
    mkdirSync(empty, { recursive: true })
    const r = runCli(['cat'], empty)
    assert(r.code === 1, `无 local.yaml 时退出 1（实际 ${r.code}）`)
    assert(r.out.includes('未找到'), '未找到提示可见')
    assert(r.out.includes('.sillyspec'), '提示含 .sillyspec 指路')
  }
} finally {
  // 恢复真实 home 的 local.yaml
  if (hadHomeLocalYaml && existsSync(homeLocalYamlBak)) {
    try { renameSync(homeLocalYamlBak, homeLocalYaml) } catch {}
  }
  // git worktree 持有主仓 .git 锁文件句柄，Windows 下先 prune 释放再删
  try { sh(['worktree', 'remove', '--force', join(base, 'external-wt')], main) } catch {}
  try { sh(['worktree', 'remove', '--force', join(main, '.sillyspec', '.runtime', 'worktrees', 'demo-change')], main) } catch {}
  try { rmSync(base, { recursive: true, force: true }) } catch {}
}

console.log('\n==================================================')
console.log(`✅ 通过: ${total - failed}  ❌ 失败: ${failed}`)
console.log('==================================================')
if (failed > 0) process.exit(1)
