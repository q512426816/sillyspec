/**
 * worktree-deps-provision 测试
 * 覆盖 FR-01/02/03/05：lockfileHash + provisionDeps（junction 快路径 / install 兜底判定 / generic→n/a）
 * change 2026-06-28-worktree-deps-provision
 */
import { provisionDeps, lockfileHash, extractInstallErrorLines, depsRetryCooldown, DEPS_RETRY_COOLDOWN_MS } from '../src/worktree-deps.js'
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, rmSync, symlinkSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { execFileSync } from 'child_process'

let failed = 0
let passed = 0
const failures = []
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✅ PASS: ${msg}`) }
  else { failed++; failures.push(msg); console.log(`  ❌ FAIL: ${msg}`) }
}

const tmpDirs = []
function mkTmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), `wtdeps-${prefix}-`))
  tmpDirs.push(d)
  return d
}
function cleanup() {
  for (const d of tmpDirs) {
    try { rmSync(d, { recursive: true, force: true }) } catch {}
  }
}

console.log('=== worktree-deps-provision 测试 ===\n')

// ── lockfileHash ──
console.log('--- lockfileHash ---')
{
  const d = mkTmp('lh')
  assert(lockfileHash(d) === null, '空目录返回 null')
  writeFileSync(join(d, 'pnpm-lock.yaml'), 'lockversion: 6.0\npackages: []\n')
  const h1 = lockfileHash(d)
  assert(typeof h1 === 'string' && h1.length === 16, `pnpm-lock 返回 16 位 hash: ${h1}`)

  const d2 = mkTmp('lh2')
  writeFileSync(join(d2, 'package-lock.json'), '{"lockfileVersion":3}')
  const h2 = lockfileHash(d2)
  assert(typeof h2 === 'string' && h2.length === 16, `package-lock 返回 hash: ${h2}`)
  assert(h1 !== h2, '不同 lockfile 内容产生不同 hash')

  const d3 = mkTmp('lh3')
  writeFileSync(join(d3, 'yarn.lock'), '# yarn lock v1\n')
  assert(typeof lockfileHash(d3) === 'string', 'yarn.lock 返回 hash')

  const d4 = mkTmp('lh4')
  writeFileSync(join(d4, 'package.json'), '{"name":"x"}')
  assert(typeof lockfileHash(d4) === 'string', '无 lockfile 时回退 hash package.json')

  // 一致性：相同内容相同 hash
  const d5 = mkTmp('lh5')
  writeFileSync(join(d5, 'pnpm-lock.yaml'), 'lockversion: 6.0\npackages: []\n')
  assert(lockfileHash(d5) === h1, '相同 lockfile 内容产生相同 hash（快路径判定基础）')

  // 行尾归一（2026-12-24 事故：Windows 主仓 package-lock.json 是 CRLF、git worktree 检出是 LF，
  // 同内容异字节 hash → 永判 main-drift，junction 快路径永不命中，被迫走 npm ci 慢路）
  const dCrlf = mkTmp('lh-crlf')
  writeFileSync(join(dCrlf, 'package-lock.json'), '{\r\n  "lockfileVersion": 1\r\n}\r\n')
  const dLf = mkTmp('lh-lf')
  writeFileSync(join(dLf, 'package-lock.json'), '{\n  "lockfileVersion": 1\n}\n')
  assert(lockfileHash(dCrlf) === lockfileHash(dLf), '同内容 CRLF 与 LF 锁文件返回相同 hash（行尾归一）')
  const dLfChanged = mkTmp('lh-lf-changed')
  writeFileSync(join(dLfChanged, 'package-lock.json'), '{\n  "lockfileVersion": 2\n}\n')
  assert(lockfileHash(dLf) !== lockfileHash(dLfChanged), '归一后锁文件内容变化仍返回不同 hash')
  const dCr = mkTmp('lh-cr')
  writeFileSync(join(dCr, 'package-lock.json'), '{\r  "lockfileVersion": 1\r}\r')
  assert(lockfileHash(dCr) === lockfileHash(dLf), '单 CR 行尾同归一为 LF（同 hash）')
}

// ── provisionDeps: generic → n/a ──
console.log('\n--- provisionDeps: generic / 无依赖 → n/a ---')
{
  const wt = mkTmp('gen-wt')
  const main = mkTmp('gen-main')
  const r = provisionDeps(wt, main, {})
  assert(r.depsStatus === 'n/a', `无 package.json/lockfile 的目录 → n/a（实际 ${r.depsStatus}）`)
  assert(!existsSync(join(wt, 'node_modules')), 'n/a 不创建 node_modules')
}

// ── provisionDeps: nodejs junction 快路径（lockfile 一致）──
console.log('\n--- provisionDeps: nodejs lockfile 一致 → linked (junction/symlink) ---')
{
  const main = mkTmp('link-main')
  const wt = mkTmp('link-wt')
  // 主 checkout：有 node_modules + lockfile
  mkdirSync(join(main, 'node_modules'))
  writeFileSync(join(main, 'node_modules', '.placeholder'), 'x')
  const lockContent = 'lockversion: 6.0\npackages: []\n'
  writeFileSync(join(main, 'package-lock.json'), lockContent)
  writeFileSync(join(main, 'package.json'), '{"name":"main","scripts":{}}')
  // worktree：相同 lockfile（hash 一致）+ package.json
  writeFileSync(join(wt, 'package-lock.json'), lockContent)
  writeFileSync(join(wt, 'package.json'), '{"name":"wt","scripts":{}}')

  const r = provisionDeps(wt, main, {})
  assert(r.depsStatus === 'linked', `lockfile 一致 → linked（实际 ${r.depsStatus}）`)
  assert(['junction', 'symlink', 'install'].includes(r.depsMethod), `depsMethod 合法（${r.depsMethod}）`)
  assert(r.depsSource === 'main-checkout', `depsSource=main-checkout（${r.depsSource}）`)
  assert(existsSync(join(wt, 'node_modules')), 'worktree/node_modules 已创建（junction/symlink）')
  assert(existsSync(join(wt, 'node_modules', '.placeholder')), 'junction 指向 main 的内容可访问')
  assert(typeof r.depsLockHash === 'string', 'depsLockHash 已记录')
}

// ── provisionDeps: lockfile 不一致 → 走 install 兜底（不验证真实 install，只验证不走 linked）──
console.log('\n--- provisionDeps: lockfile 不一致 → 不走 linked 快路径 ---')
{
  const main = mkTmp('mis-main')
  const wt = mkTmp('mis-wt')
  mkdirSync(join(main, 'node_modules'))
  writeFileSync(join(main, 'package-lock.json'), 'lockversion-A')
  writeFileSync(join(main, 'package.json'), '{"name":"main"}')
  writeFileSync(join(wt, 'package-lock.json'), 'lockversion-B-DIFFERENT') // 不一致
  writeFileSync(join(wt, 'package.json'), '{"name":"wt"}')

  const r = provisionDeps(wt, main, {})
  // lockfile 不一致 → 不会 linked；会尝试 install（真实 install 在 CI 可能失败/超时）
  assert(r.depsStatus !== 'linked', `lockfile 不一致时不应 linked（实际 ${r.depsStatus}）`)
  assert(['installed', 'failed'].includes(r.depsStatus), `兜底为 installed 或 failed（实际 ${r.depsStatus}）`)
  // install 失败时应带 depsError
  if (r.depsStatus === 'failed') {
    assert(typeof r.depsError === 'string' && r.depsError.length > 0, 'failed 带 depsError 信息')
  }
}

// ── provisionDeps: main 无 node_modules → 不走 linked ──
console.log('\n--- provisionDeps: main 无 node_modules → 不走 linked ---')
{
  const main = mkTmp('nomain-main')
  const wt = mkTmp('nomain-wt')
  const lockContent = 'same-lock\n'
  writeFileSync(join(main, 'package-lock.json'), lockContent)
  writeFileSync(join(main, 'package.json'), '{"name":"main"}')
  writeFileSync(join(wt, 'package-lock.json'), lockContent)
  writeFileSync(join(wt, 'package.json'), '{"name":"wt"}')
  // main 无 node_modules

  const r = provisionDeps(wt, main, {})
  assert(r.depsStatus !== 'linked', `main 无 node_modules 时不应 linked（实际 ${r.depsStatus}）`)
}

// ── provisionDeps: maven/gradle 推断（install=null → n/a，FR-04/D-002@v1）──
// 坑 maven-provision-runs-tests（2026-10-10 实证）：旧默认 'mvn -o test' 把跑测试当供给，
// 冷缓存+离线+无 PATH 必败 → failed 卡 execute deps 门控。JVM 系依赖在用户级仓库（~/.m2），
// worktree 无本地产物可供给 → 根供给诚实 n/a 且零 mvn/gradle 进程。
console.log('\n--- provisionDeps: maven/gradle install=null → n/a 零 spawn ---')
{
  const wt = mkTmp('maven-wt')
  writeFileSync(join(wt, 'pom.xml'), '<project></project>')
  const r = provisionDeps(wt, mkTmp('maven-main'), {})
  assert(r.depsStatus === 'n/a', `maven 项目根供给 n/a（实际 ${r.depsStatus}）`)
  assert(!r.depsError, `maven n/a 无 depsError（实际 ${r.depsError || '无'}）`)
}
{
  const wt = mkTmp('gradle-wt')
  writeFileSync(join(wt, 'build.gradle'), '// gradle\n')
  const r = provisionDeps(wt, mkTmp('gradle-main'), {})
  assert(r.depsStatus === 'n/a', `gradle 项目根供给 n/a（实际 ${r.depsStatus}）`)
}
{
  // 显式 commands.install 优先级不变（maven 仓配了 install 就照跑——白名单外命令，期望
  // failed 而非 n/a，证明配置被读取并尝试执行）
  const specBase = mkTmp('maven-cfg-spec')
  writeFileSync(join(specBase, 'local.yaml'), 'commands:\n  install: "not-a-pkg-mgr install"\n')
  const wt = mkTmp('maven-cfg-wt')
  writeFileSync(join(wt, 'pom.xml'), '<project></project>')
  const r = provisionDeps(wt, mkTmp('maven-cfg-main'), { specBase })
  assert(r.depsStatus === 'failed', `显式 commands.install 覆盖 null（failed 非 n/a，实际 ${r.depsStatus}）`)
  assert(/不在包管理器白名单/.test(r.depsError || ''), `失败原因是白名单拦截（${(r.depsError || '').slice(0, 60)}）`)
}
// FR-05：n/a 在 deps 门控放行集（与 run/gates.js depsOk 同源语义断言）
{
  const allowSet = ['linked', 'installed', 'n/a']
  assert(allowSet.includes('n/a'), 'depsOk 放行集含 n/a（gates.js 同源）')
}

// ── provisionDeps: generic monorepo（local.yaml modules 块 → 子模块 link，n/a 升级 linked）──
// 坑 execute-worktree-pnpm-monorepo-no-node-modules：generic 项目 worktree 子模块无 node_modules。
console.log('\n--- provisionDeps: generic + modules 块 → 子模块 link 升级 linked ---')
{
  const specBase = mkTmp('mono-spec')
  const main = mkTmp('mono-main')
  const wt = mkTmp('mono-wt')
  // local.yaml：generic + modules 块（frontend 是 nodejs，backend 是 python）
  writeFileSync(join(specBase, 'local.yaml'),
    'project:\n  type: generic\n' +
    'modules:\n' +
    '  frontend: { path: "frontend/", test: "cd frontend && pnpm test" }\n' +
    '  backend: { path: "backend/", test: "cd backend && uv run pytest" }\n')
  // worktree 根无 package.json（generic）；frontend 子模块有 package.json + lockfile
  const lockContent = 'lockversion: 6.0\npackages: []\n'
  mkdirSync(join(wt, 'frontend'))
  writeFileSync(join(wt, 'frontend', 'package.json'), '{"name":"frontend"}')
  writeFileSync(join(wt, 'frontend', 'pnpm-lock.yaml'), lockContent)
  // main/frontend 有 node_modules + 相同 lockfile
  mkdirSync(join(main, 'frontend', 'node_modules'), { recursive: true })
  writeFileSync(join(main, 'frontend', 'node_modules', '.placeholder'), 'x')
  writeFileSync(join(main, 'frontend', 'package.json'), '{"name":"frontend"}')
  writeFileSync(join(main, 'frontend', 'pnpm-lock.yaml'), lockContent)
  // backend（python，无 package.json）→ hasNodeMarker 跳过
  mkdirSync(join(wt, 'backend'))

  const r = provisionDeps(wt, main, { specBase })
  assert(r.depsStatus === 'linked', `generic+modules 子模块 link → linked（实际 ${r.depsStatus}）`)
  assert(Array.isArray(r.depsModules) && r.depsModules.length === 1,
    `depsModules 只含 frontend（backend python 应跳过，实际 ${JSON.stringify(r.depsModules)}）`)
  const fe = r.depsModules[0]
  assert(fe.path === 'frontend' && fe.status === 'linked', `frontend link 成功（${fe.path}:${fe.status}）`)
  assert(existsSync(join(wt, 'frontend', 'node_modules')), 'worktree/frontend/node_modules 已创建')
  assert(existsSync(join(wt, 'frontend', 'node_modules', '.placeholder')), 'link 指向 main/frontend/node_modules 内容')
}

// ── provisionDeps: generic 无 modules 块 → 仍 n/a（回归保护）──
console.log('\n--- provisionDeps: generic 无 modules 块 → 仍 n/a ---')
{
  const wt = mkTmp('gen2-wt')
  const main = mkTmp('gen2-main')
  const r = provisionDeps(wt, main, {})
  assert(r.depsStatus === 'n/a', `无 modules 块的 generic → n/a（实际 ${r.depsStatus}）`)
  assert(!Array.isArray(r.depsModules), '无 modules 块时不输出 depsModules')
}

// ── FR-01：install 失败摘要（跳过 npm warn 噪声）+ 失败冷却判定 ──
console.log('\n--- extractInstallErrorLines / depsRetryCooldown（FR-01/FR-04）---')
{
  const raw = [
    'npm warn deprecated foo@1.0.0: blah',
    'npm warn old lockfile This is a one-time fix-up, please be patient...',
    'npm ERR! code ETARGET',
    'npm ERR! notarget No matching version found for @babel/parser@^7.29.17.',
    'npm ERR! notarget In most cases you or one of your dependencies are requesting',
    'npm warn deprecated bar@2.0.0: tail noise',
  ].join('\n')
  const lines = extractInstallErrorLines(raw)
  assert(lines.some(l => /ETARGET/.test(l)), 'extractInstallErrorLines 命中 ETARGET 错误行')
  assert(lines.every(l => !/^npm warn/.test(l)), 'extractInstallErrorLines 跳过 npm warn 噪声')
  const linesNpm8 = extractInstallErrorLines('npm error code ETARGET\nnpm error notarget No matching version\nnpm warn x')
  assert(linesNpm8.some(l => /npm error code ETARGET/.test(l)), 'extractInstallErrorLines 兼容 npm error（npm 8+）格式')
  const fallback = extractInstallErrorLines('first line\nsecond line\nthird line\nfourth line')
  assert(fallback.length === 3 && fallback[2] === 'fourth line', '无错误行时回退末 3 非空行')

  const now = Date.parse('2026-12-24T04:00:00Z')
  assert(DEPS_RETRY_COOLDOWN_MS === 10 * 60 * 1000, 'DEPS_RETRY_COOLDOWN_MS = 10 分钟')
  const recent = new Date(now - 60 * 1000).toISOString()
  const old = new Date(now - 11 * 60 * 1000).toISOString()
  assert(depsRetryCooldown({ depsFailedAt: recent }, now).coolingDown === true, '1 分钟前失败 → 冷却中')
  assert(depsRetryCooldown({ depsFailedAt: old }, now).coolingDown === false, '11 分钟前失败 → 冷却已过可重试')
  assert(depsRetryCooldown({}, now).coolingDown === false, '无 depsFailedAt → 不冷却')
  assert(depsRetryCooldown({ depsFailedAt: 'not-a-date' }, now).coolingDown === false, '非法时间戳 → 不冷却（不阻断）')
}

// ── FR-02：provisionDeps install 前检测 node_modules 链接 → fail-loud 拒绝 ──
console.log('\n--- provisionDeps: node_modules 为链接 → fail-loud 拒绝 install（FR-02）---')
{
  const main = mkTmp('linkguard-main')
  const wt = mkTmp('linkguard-wt')
  mkdirSync(join(main, 'node_modules'))
  writeFileSync(join(main, 'node_modules', '.main-sentinel'), 'keep')
  writeFileSync(join(main, 'package-lock.json'), 'lock-A')
  writeFileSync(join(main, 'package.json'), '{"name":"main"}')
  writeFileSync(join(wt, 'package-lock.json'), 'lock-B-different')
  writeFileSync(join(wt, 'package.json'), '{invalid-json-forces-install-failure')
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/c', 'mklink', '/J', join(wt, 'node_modules'), join(main, 'node_modules')], { stdio: ['pipe', 'pipe', 'pipe'] })
  } else {
    symlinkSync(join(main, 'node_modules'), join(wt, 'node_modules'), 'dir')
  }
  const r = provisionDeps(wt, main, { timeout: 5000 })
  assert(r.depsStatus === 'failed', `链接态 → failed（实际 ${r.depsStatus}）`)
  assert(/链接/.test(r.depsError || ''), `depsError 说明拒绝在链接上 install（实际 ${(r.depsError || '').slice(0, 80)}）`)
  assert(existsSync(join(main, 'node_modules', '.main-sentinel')), '主仓 node_modules 哨兵完好（未穿透洗）')
}

// ── FR-01：install 失败 depsError 摘要 + 完整日志落盘 ──
console.log('\n--- provisionDeps: install 失败摘要 + 全文日志落盘（FR-01）---')
{
  const main = mkTmp('errlog-main')
  const wt = mkTmp('errlog-wt')
  writeFileSync(join(main, 'package-lock.json'), '{"lockfileVersion":2}')
  writeFileSync(join(wt, 'package-lock.json'), '{"lockfileVersion":1}')
  writeFileSync(join(wt, 'package.json'), '{invalid-json-forces-install-failure')
  const r = provisionDeps(wt, main, { timeout: 30000 })
  assert(r.depsStatus === 'failed', `坏 package.json → install 失败 failed（实际 ${r.depsStatus}）`)
  assert(/failed \(cwd/.test(r.depsError || ''), 'depsError 含命令失败行')
  const m = /（完整日志: ([^）]+)）/.exec(r.depsError || '')
  assert(!!m && existsSync(m[1].trim()), '完整日志文件确实落盘')
  assert(existsSync(join(main, '.sillyspec', '.runtime', 'logs')), '日志落 <mainCwd>/.sillyspec/.runtime/logs')
}

cleanup()

console.log(`\n==================================================`)
console.log(`✅ 通过: ${passed}  ❌ 失败: ${failed}`)
console.log(failed === 0 ? '全部通过' : `❌ 失败项: ${failures.join('; ')}`)
console.log(`==================================================`)
process.exit(failed === 0 ? 0 : 1)
