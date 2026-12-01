// 2026-11-04-junction-guard-rename-content——两护栏：跨仓错绑告警（FR-01）与 rename op
// 带内容（FR-02）。背景：2026-11-04 跨工作区污染事故（平台 workspace junction 错绑
// sillyspec 仓，CLI 忠实跟随零提示）+ 归档 rename 无内容被服务端 422 拒整批（5 连败）。
// 2026-12-01-knowledge-backflow-guard FR-02：跨仓告警升级默认 fail-closed（supersede 11-04
// D-001@v1）——T1 改阻断断言，T1a 逃生阀 env 降 warn，T1b 三零形态逐字保留。

import { readFileSync, writeFileSync, mkdirSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

const root = join(fileURLToPath(import.meta.url), '..', '..')
const { resolvePlatformSpecDir, guardCrossRepoSpecRoot, crossRepoEscapeHatchOn } = await import(pathToFileURL(join(root, 'src', 'progress.js')).href)
const { computeSpecOps } = await import(pathToFileURL(join(root, 'src', 'spec-sync.js')).href)

let passed = 0, failed = 0
function ok(cond, msg) {
  if (cond) { console.log(`  ✅ PASS: ${msg}`); passed++ }
  else { console.log(`  ❌ FAIL: ${msg}`); failed++ }
}
/** 捕获 console.warn 跑 fn，返回 warn 行拼接。 */
function captureWarn(fn) {
  const lines = []
  const orig = console.warn
  console.warn = (...a) => lines.push(a.join(' '))
  try { fn() } finally { console.warn = orig }
  return lines.join('\n')
}

// fixture 根避开系统 temp 目录（pointer specRoot 在 temp 下会触发既有的 temp 残留告警，
// 干扰跨仓告警断言）——用仓内 .runtime/test-fixture 沙箱。
const FIXTURE_ROOT = join(root, 'test', '.fixtures-jgr')

function mkRepo(name) {
  const d = join(FIXTURE_ROOT, name)
  rmSync(d, { recursive: true, force: true })
  mkdirSync(join(d, '.git'), { recursive: true })
  mkdirSync(join(d, '.sillyspec'), { recursive: true })
  return d
}

// ── FR-01（11-04 告警）→ 2026-12-01-knowledge-backflow-guard FR-02 升级：跨仓默认阻断 / 逃生阀降 warn / 三零形态 ──
console.log('\n=== T1: 跨仓错绑默认阻断（fail-closed） ===')
{
  const repoA = mkRepo('a')
  const repoB = mkRepo('b')
  const pointer = join(repoA, '.sillyspec-platform.json')
  try {
    // 事故形态：仓 A 的 pointer 直接指向仓 B 的 .sillyspec（junction 已被 realpath 坍缩的等价形态）
    writeFileSync(pointer, JSON.stringify({ specRoot: join(repoB, '.sillyspec'), workspaceId: null }))
    delete process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT
    let thrown = null
    let resolved = ''
    captureWarn(() => {
      try { resolved = resolvePlatformSpecDir(repoA) } catch (e) { thrown = e }
    })
    ok(thrown !== null, '默认抛错（不再 warn 放行）')
    ok(thrown?.name === 'PointerUnreachableError', 'name 保持父类 PointerUnreachableError（顶层 catch 按 name 渲染，不落 stack noise）')
    ok(/不同 git 仓/.test(thrown?.message ?? ''), 'message 含「不同 git 仓」')
    ok(thrown?.message?.includes(repoA) && thrown?.message?.includes(repoB), 'message 含两仓路径')
    ok(thrown?.message?.includes('junction') && thrown?.message?.includes('pointer --cleanup'), 'message 含 junction 核对与 pointer --cleanup 修复指引')
    ok(thrown?.message?.includes('SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT'), 'message 含逃生阀指引')
    ok(thrown?.cwdRoot === repoA && thrown?.specRootGit === repoB, '错误实例携带 cwdRoot / specRootGit 字段')
    ok(resolved === '', '未返回解析结果（零副作用退出）')

    console.log('\n=== T1a: 逃生阀 env 降 warn 放行（临时跨仓只读诉求） ===')
    for (const v of ['1', 'true', 'YES']) {
      process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT = v
      resolved = ''
      const warns = captureWarn(() => { resolved = resolvePlatformSpecDir(repoA) })
      ok(warns.includes('不同 git 仓') && warns.includes('junction') && warns.includes('pointer --cleanup'), `env=${v}：跨仓告警文案逐字保留`)
      ok(resolved === join(repoB, '.sillyspec'), `env=${v}：返回值不受告警影响（放行）`)
    }
    // 非真值不放行
    process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT = '0'
    thrown = null
    captureWarn(() => { try { resolvePlatformSpecDir(repoA) } catch (e) { thrown = e } })
    ok(thrown?.name === 'PointerUnreachableError', 'env=0 非真值 → 仍阻断')
    // 真值判定函数直测（钉死大小写不敏感 + 非真值集合）
    ok(['1', 'true', 'TRUE', 'Yes', ' yes '].every(v => crossRepoEscapeHatchOn({ SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT: v })), 'crossRepoEscapeHatchOn：1/true/yes 大小写不敏感且容忍空白')
    ok(['', '0', 'false', 'no', 'on'].every(v => !crossRepoEscapeHatchOn({ SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT: v })) && !crossRepoEscapeHatchOn({}), 'crossRepoEscapeHatchOn：空/0/false/no/on/未设 均非真值')
    delete process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT

    console.log('\n=== T1b: 同仓 / 无 git / 显式 specDir 三零形态（逐字保留） ===')
    // 同仓：pointer 指回本仓 .sillyspec
    writeFileSync(pointer, JSON.stringify({ specRoot: join(repoA, '.sillyspec') }))
    let warns = captureWarn(() => resolvePlatformSpecDir(repoA))
    ok(!warns.includes('不同 git 仓'), '同仓零告警零阻断')

    // specRoot 无 .git（裸快照目录）——置系统 temp（无 .git 祖先；temp 指向警示文案不含断言词）
    const bare = join(tmpdir(), 'jgr-bare')
    rmSync(bare, { recursive: true, force: true })
    mkdirSync(bare, { recursive: true })
    writeFileSync(pointer, JSON.stringify({ specRoot: bare }))
    warns = captureWarn(() => resolvePlatformSpecDir(repoA))
    ok(!warns.includes('不同 git 仓'), 'specRoot 无 .git 零告警零阻断（gitRootOf 向上找不到 .git → 不比对）')
    rmSync(bare, { recursive: true, force: true })

    // 显式 specDir：早返回不经守卫
    writeFileSync(pointer, JSON.stringify({ specRoot: join(repoB, '.sillyspec'), workspaceId: null }))
    warns = captureWarn(() => resolvePlatformSpecDir(repoA, join(repoB, '.sillyspec')))
    ok(!warns.includes('不同 git 仓'), '显式 specDir 覆盖零告警零阻断（用户意志豁免，跨仓形态亦放行）')
  } finally {
    delete process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT
    rmSync(FIXTURE_ROOT, { recursive: true, force: true })
  }
}

console.log('\n=== T1c: junction 路径形态（runCommand 回填 daemon junction 路径；guard 内 realpath 坍缩） ===')
{
  const repoA = mkRepo('a2')
  const repoB = mkRepo('b2')
  // 模拟 ~/.sillyhub/daemon/specs/<wsId> junction：链接本身无 .git 祖先，gitRootOf 沿其向上找不到仓
  const link = join(FIXTURE_ROOT, 'ws-junction')
  symlinkSync(join(repoB, '.sillyspec'), link, 'junction')
  try {
    const pointer = join(repoA, '.sillyspec-platform.json')
    writeFileSync(pointer, JSON.stringify({ specRoot: link, workspaceId: null }))
    delete process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT
    let thrown = null
    captureWarn(() => { try { resolvePlatformSpecDir(repoA) } catch (e) { thrown = e } })
    ok(thrown?.name === 'PointerUnreachableError' && /不同 git 仓/.test(thrown?.message ?? ''), 'resolvePlatformSpecDir：junction 路径形态识别为跨仓并阻断')
    ok(thrown?.message?.includes(repoB), 'message 的 specRoot 仓为 junction 真实目标仓（非链接路径）')
    // runCommand 接入点形态：调用方传裸 junction 路径、不经 realpath——2026-12-01 E2E 实证此处曾静默放行
    thrown = null
    try { guardCrossRepoSpecRoot(repoA, link, pointer) } catch (e) { thrown = e }
    ok(thrown?.name === 'PointerUnreachableError', 'guardCrossRepoSpecRoot 对裸 junction 路径同样阻断（函数内自 realpath，回归锚）')
  } finally {
    delete process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT
    unlinkSync(link) // junction 只解链（rmSync recursive 会穿透删目标仓）
    rmSync(FIXTURE_ROOT, { recursive: true, force: true })
  }
}

console.log('\n=== T1d: runCommand 恢复链级 E2E（真 CLI status，pointer→他仓） ===')
{
  const repoA = mkRepo('a3')
  const repoB = mkRepo('b3')
  const pointer = join(repoA, '.sillyspec-platform.json')
  writeFileSync(pointer, JSON.stringify({ specRoot: join(repoB, '.sillyspec'), workspaceId: null }))
  const CLI = join(root, 'src', 'index.js')
  // spawnSync 同时取 stdout/stderr（console.warn 走 stderr；execFileSync 成功路径只返回 stdout）
  const runCli = (extraEnv = {}) => {
    const r = spawnSync('node', [CLI, 'status'], { cwd: repoA, encoding: 'utf8', timeout: 60_000, env: { ...process.env, ...extraEnv } })
    return { rc: r.status ?? 1, out: String(r.stdout || '') + String(r.stderr || '') }
  }
  try {
    delete process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT
    const r1 = runCli()
    ok(r1.rc === 1 && r1.out.includes('不同 git 仓') && r1.out.includes('拒绝写入他仓'), `真 CLI status 在 pointer→他仓形态下 exit 1 并打修复引导（rc=${r1.rc}）`)
    ok(!r1.out.includes('平台模式参数文件读取失败'), '指针错误穿透恢复链通用 catch，不被误包装为「文件读取失败」exit 2')
    const r2 = runCli({ SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT: '1' })
    ok(r2.rc === 0 && r2.out.includes('不同 git 仓'), `逃生阀 env 下 exit 0 且打跨仓告警（rc=${r2.rc}）`)
  } finally {
    delete process.env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT
    // status 子进程派生的后台 spec-sync 可能仍持有 fixture 句柄（Windows EBUSY）——best-effort 重试
    for (let i = 0; i < 3; i++) {
      try { rmSync(FIXTURE_ROOT, { recursive: true, force: true }); break } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300) }
    }
  }
}

// ── FR-02：rename op 携带 content ──
console.log('\n=== T2: rename 带 base64 content ===')
{
  const content = '# 设计记录\n\n## 做法概述\n\n事故叙事正文。'
  const buf = Buffer.from(content, 'utf8')
  const local = [{ path: 'changes/archive/2026-11-04-x/design.md', hash: 'H1', mtime: 100, buf }]
  const server = { 'changes/2026-11-04-x/design.md': { hash: 'H1', version: 3, exists: true } }
  const ops = computeSpecOps(server, local)
  const ren = ops.find(o => o.op === 'rename')
  ok(ren, 'rename op 生成')
  ok(ren && Buffer.from(ren.content, 'base64').toString('utf8') === content, 'content 为新路径文件内容 base64（可解码还原）')
  ok(ren && ren.new_path === 'changes/archive/2026-11-04-x/design.md', 'new_path 不变')
  ok(ren && ren.base_version === 3, 'base_version 取旧行 version（零回归）')
  ok(ren && ren.path === 'changes/2026-11-04-x/design.md', 'path 为旧路径（形态不变）')
  // 源行缺失形态：另一工作区视角（server 无该路径任何行）+ 本地 archive 文件 → add 而非坏 rename
  const ops2 = computeSpecOps({}, local)
  ok(ops2.length === 1 && ops2[0].op === 'add' && ops2[0].content, '源行缺失且无匹配 hash 行 → add 带内容（不再产坏 rename）')
}

console.log(`\n结果: ${passed} passed, ${failed} failed`)
process.exit(failed > 0 ? 1 : 0)
