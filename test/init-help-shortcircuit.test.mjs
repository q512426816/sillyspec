/**
 * sillyspec init --help / -h 短路测试（2026-12-25-workspace-bootstrap-consistency FR-02）
 *
 * 背景（2026-12-25 新工作区实测）：`sillyspec init --help` 未被当作帮助请求处理，直接进入
 * cmdInit 执行了真实初始化——改写 AGENTS.md / CLAUDE.md 指引版本并同步 .claude/skills，
 * 查询意图带出写盘副作用。修复：init 分支入口对 --help/-h 短路，仅打印 init 用法（与
 * `sillyspec help init` 同卡）后 exit 0，不进入 cmdInit。
 *
 * 覆盖：
 * 1. init --help 输出用法，退出 0，仓库文件零变更、不创建 .sillyspec；
 * 2. init -h 同样短路（零副作用）；
 * 3. 与 `sillyspec help init` 输出同卡。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'init-help-'))
  execFileSync('git', ['init', '-q'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['config', 'user.email', 't@t'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['config', 'user.name', 't'], { cwd, stdio: 'pipe' })
  writeFileSync(join(cwd, 'AGENTS.md'), '# old agents\n')
  writeFileSync(join(cwd, 'CLAUDE.md'), '# old claude\n')
  mkdirSync(join(cwd, '.claude', 'skills', 'demo'), { recursive: true })
  writeFileSync(join(cwd, '.claude', 'skills', 'demo', 'SKILL.md'), 'old skill\n')
  return cwd
}

function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
}

function snapshot(cwd) {
  return {
    agents: readFileSync(join(cwd, 'AGENTS.md'), 'utf8'),
    claude: readFileSync(join(cwd, 'CLAUDE.md'), 'utf8'),
    skill: readFileSync(join(cwd, '.claude', 'skills', 'demo', 'SKILL.md'), 'utf8'),
    specExists: existsSync(join(cwd, '.sillyspec')),
  }
}

test('init --help 输出用法 exit 0 且仓库文件零变更', () => {
  const cwd = makeRepo()
  try {
    const before = snapshot(cwd)
    const r = cli(cwd, ['init', '--help'])
    assert.equal(r.status, 0, `init --help 应 exit 0（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    assert.match(r.stdout, /sillyspec init/, '输出 init 用法')
    assert.match(r.stdout, /用法：/, '输出含用法行')
    const after = snapshot(cwd)
    assert.deepEqual(after, before, '仓库文件与 .sillyspec 零变更')
    assert.equal(after.specExists, false, '未创建 .sillyspec')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('init -h 同样短路且在未初始化目录不创建 .sillyspec', () => {
  const cwd = makeRepo()
  try {
    const before = snapshot(cwd)
    const r = cli(cwd, ['init', '-h'])
    assert.equal(r.status, 0, `init -h 应 exit 0（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    assert.match(r.stdout, /sillyspec init/, '-h 输出 init 用法')
    assert.deepEqual(snapshot(cwd), before, '-h 零副作用')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('init --help 与 help init 输出同卡', () => {
  const cwd = makeRepo()
  try {
    const a = cli(cwd, ['init', '--help'])
    const b = cli(cwd, ['help', 'init'])
    assert.equal(a.status, 0)
    assert.equal(b.status, 0)
    assert.equal(a.stdout, b.stdout, '两条通道输出一致')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
