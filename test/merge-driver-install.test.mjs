/**
 * test/merge-driver-install.test.mjs — merge driver 安装 / 幂等 / 路径含空格 / doctor 三查
 * （2026-12-14-sillyspec-c1-c3-knowledge task-05；D-003 / D-009）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import {
  installMergeDriver, checkMergeDriverStatus, MERGE_DRIVER_RULES, MERGE_DRIVER_CONFIGS,
  ruleLine, buildDriverCommand, defaultBinPath, extractBinFromCommand,
} from '../src/merge-driver-install.js'
import { detectMergeDriverRegistered } from '../src/doctor-diagnostics.js'
import { cmdSetup } from '../src/setup.js'

const roots = []
const mkDir = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
const mkRepo = (p) => { const d = mkDir(p); execFileSync('git', ['init', '-q'], { cwd: d }); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const gitGet = (repo, key) => {
  try { return execFileSync('git', ['config', '--local', '--get', key], { cwd: repo, encoding: 'utf8' }).trim() } catch { return null }
}

test('首次安装：.gitattributes 四条规则追加且原行逐字保留；git config 三条 driver 绝对路径命令串（含空格加引号）', () => {
  const repo = mkRepo('mdi-first-')
  writeFileSync(join(repo, '.gitattributes'), '# 原注释\n* text=auto eol=lf\n')
  const binWithSpace = join(repo, 'my tools', 'bin', 'sillyspec.js')
  const r = installMergeDriver({ repoRoot: repo, binPath: binWithSpace })
  assert.equal(r.attributesChanged, true)
  const attr = readFileSync(join(repo, '.gitattributes'), 'utf8')
  assert.ok(attr.startsWith('# 原注释\n* text=auto eol=lf\n'), '既有行逐字保留')
  for (const rule of MERGE_DRIVER_RULES) assert.ok(attr.includes(ruleLine(rule) + '\n'), `规则在场：${ruleLine(rule)}`)
  // 四条规则具体形态
  assert.ok(attr.includes('.sillyspec/knowledge/decisions/*.md merge=sillyspec-knowledge'))
  assert.ok(attr.includes('.sillyspec/knowledge/fr/*.md merge=sillyspec-knowledge'))
  assert.ok(attr.includes('.sillyspec/knowledge/INDEX.md merge=sillyspec-index'))
  assert.ok(attr.includes('**/modules/*.changelog.md merge=sillyspec-changelog'))
  for (const cfg of MERGE_DRIVER_CONFIGS) {
    const got = gitGet(repo, `merge.${cfg.name}.driver`)
    assert.equal(got, buildDriverCommand({ binPath: binWithSpace, kind: cfg.kind }), `${cfg.name} 命令串`)
    assert.ok(got.includes('"') && got.includes('my tools'), '路径含空格加双引号')
    assert.ok(got.includes(`merge-driver ${cfg.kind} %O %A %B %P`), '命令串形态')
  }
  assert.equal(r.attributesOk, true); assert.equal(r.configOk, true); assert.equal(r.pathOk, true); assert.equal(r.stalePath, false)
  // doctor 三查同口径（用同一 binPath 校验）
  const st = checkMergeDriverStatus({ repoRoot: repo, binPath: binWithSpace })
  assert.equal(st.pathOk, true)
})

test('重复安装零 diff（幂等）：.gitattributes 与 .git/config 字节不变', () => {
  const repo = mkRepo('mdi-idem-')
  writeFileSync(join(repo, '.gitattributes'), '* text=auto eol=lf\n')
  const r1 = installMergeDriver({ repoRoot: repo })
  assert.equal(r1.attributesChanged, true)
  const attr1 = readFileSync(join(repo, '.gitattributes'), 'utf8')
  const cfg1 = readFileSync(join(repo, '.git/config'), 'utf8')
  const r2 = installMergeDriver({ repoRoot: repo })
  assert.equal(r2.attributesChanged, false, '重复运行不重写 .gitattributes')
  assert.deepEqual(r2.configChanged, [], '重复运行不重写 git config')
  assert.equal(readFileSync(join(repo, '.gitattributes'), 'utf8'), attr1, '.gitattributes 零 diff')
  assert.equal(readFileSync(join(repo, '.git/config'), 'utf8'), cfg1, '.git/config 零 diff')
})

test('升级后过期路径被识别：stalePath=true / pathOk=false；重装刷新路径恢复三态', () => {
  const repo = mkRepo('mdi-stale-')
  const oldBin = join(repo, 'v1', 'bin', 'sillyspec.js')
  const newBin = join(repo, 'v2', 'bin', 'sillyspec.js')
  installMergeDriver({ repoRoot: repo, binPath: oldBin })
  const stale = checkMergeDriverStatus({ repoRoot: repo, binPath: newBin })
  assert.equal(stale.configOk, true)
  assert.equal(stale.pathOk, false, '旧路径 → pathOk=false')
  assert.equal(stale.stalePath, true, '旧路径 → stalePath=true')
  assert.ok(extractBinFromCommand(gitGet(repo, 'merge.sillyspec-knowledge.driver')).includes('/v1/'), '提取注册路径')
  const re = installMergeDriver({ repoRoot: repo, binPath: newBin })
  assert.equal(re.configChanged.length, 3, '三条 driver 路径全刷新')
  assert.equal(re.pathOk, true); assert.equal(re.stalePath, false)
})

test('doctor merge_driver_registered：未安装/路径过期给 sillyspec setup 指引；安装后三态正常；非 git 仓 skipped', () => {
  const repo = mkRepo('mdi-doc-')
  mkdirSync(join(repo, '.sillyspec', 'knowledge'), { recursive: true })
  const before = detectMergeDriverRegistered(repo)
  assert.equal(before.name, 'merge_driver_registered')
  assert.equal(before.pass, false, '未安装 → doctor 报出')
  assert.ok(before.findings.some((f) => f.includes('attributes_missing') && f.includes('sillyspec setup')), '规则缺失 + setup 指引')
  assert.ok(before.findings.some((f) => f.includes('config_missing') && f.includes('sillyspec setup')), 'driver 未注册 + setup 指引')
  installMergeDriver({ repoRoot: repo })
  const after = detectMergeDriverRegistered(repo)
  assert.equal(after.pass, true, `安装后三态正常（实际 ${JSON.stringify(after.findings)}）`)
  assert.ok(after.findings[0].includes('三态正常'))
  // 路径过期：把注册命令串指向另一个 bin 路径
  execFileSync('git', ['config', '--local', 'merge.sillyspec-index.driver', buildDriverCommand({ binPath: join(repo, 'old', 'sillyspec.js'), kind: 'index' })], { cwd: repo })
  const stale = detectMergeDriverRegistered(repo)
  assert.equal(stale.pass, false, '路径过期 → doctor 报出')
  assert.ok(stale.findings.some((f) => f.includes('path_stale') && f.includes('sillyspec setup')), '路径过期 + setup 指引')
  // 非 git 目录：fail-soft skipped
  const plain = mkDir('mdi-nogit-')
  const ng = detectMergeDriverRegistered(plain)
  assert.equal(ng.pass, true); assert.equal(ng.skipped, true)
  // 未启用知识库面的全新 git 仓：跳过不告警（保护既有「干净仓 doctor exit 0」契约）
  const freshRepo = mkRepo('mdi-fresh-')
  const fresh = detectMergeDriverRegistered(freshRepo)
  assert.equal(fresh.pass, true); assert.equal(fresh.skipped, true)
  const inst = installMergeDriver({ repoRoot: plain })
  assert.equal(inst.skipped, 'not_git_repo', '非 git 仓安装 fail-soft 跳过')
  assert.equal(defaultBinPath().endsWith(join('bin', 'sillyspec.js')) || defaultBinPath().endsWith('bin/sillyspec.js'), true, '默认 bin 由模块位置推导')
})

test('setup 接入：非交互 setup --json 也幂等安装 merge driver', async () => {
  const repo = mkRepo('mdi-setup-')
  const lines = []
  const orig = console.log
  console.log = (...a) => lines.push(a.join(' '))
  try { await cmdSetup(repo, { json: true }) } finally { console.log = orig }
  const jsonLine = lines.find((l) => l.trim().startsWith('{'))
  const parsed = JSON.parse(jsonLine)
  assert.equal(parsed.mergeDriver.configOk, true, 'setup 非交互路径完成 driver 配置')
  assert.equal(parsed.mergeDriver.attributesOk, true, '.gitattributes 规则在场')
  assert.ok(gitGet(repo, 'merge.sillyspec-knowledge.driver'), 'driver 已注册')
  const attr = readFileSync(join(repo, '.gitattributes'), 'utf8')
  assert.equal(attr.split('\n').filter((l) => l.includes('merge=sillyspec-')).length, 4, '恰四条规则（无重复）')
})
