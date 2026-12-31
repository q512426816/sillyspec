// 2026-12-30-init-and-spec-experience-p1-3 FR-01：init 生成本地最小可用 local.yaml
//
// 回归面（验收矩阵：全新空仓初始化后直接立项 / 已有自定义配置的仓重复初始化 / 无平台连接的离线仓立项）：
//   1. fresh init（nodejs 仓）→ .sillyspec/local.yaml 生成（type + 探测到的 commands），无凭据占位，
//      随后离线 flow start 直接成功（不再需要手工抄 local.yaml.example）。
//   2. 已有自定义 local.yaml（含 platform/mcp 凭据段与自定义 commands）→ 重复 init 原样保留。
//   3. 重复 init 幂等：第二次 init 不改写 local.yaml（内容不变）。
//   4. 与 `sillyspec local detect` 骨架同源（同目录结构两次探测产物逐字一致）。
//   5. 探测失败（坏 package.json）fail-soft：init 仍 exit 0 且落通用骨架。
//   6. 生成的 local.yaml 通过 `sillyspec config validate`（零错误）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin', 'sillyspec.js')

const sandboxes = []
function makeSandbox(prefix = 'init-ly-') {
  const root = mkdtempSync(join(tmpdir(), prefix))
  sandboxes.push(root)
  const home = join(root, 'home')
  const tmp = join(root, 'tmp')
  mkdirSync(home, { recursive: true })
  mkdirSync(tmp, { recursive: true })
  const gitcfg = '[user]\n\tname = p13\n\temail = p13@local\n[init]\n\tdefaultBranch = main\n'
  writeFileSync(join(home, '.gitconfig'), gitcfg)
  writeFileSync(join(root, '.gitconfig'), gitcfg)
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    TEMP: tmp,
    TMP: tmp,
    TMPDIR: tmp,
    SILLYSPEC_WATCHER: '0',
    SILLYSPEC_GRAPH_WARM_BG: '0',
    SILLYSPEC_SYNC_BG: '0',
    SILLYSPEC_SESSION_ID: 'p13-init-test',
  }
  delete env.SILLYHUB_PLATFORM_URL
  delete env.SILLYHUB_PLATFORM_TOKEN
  return { root, home, tmp, env, work: join(home, 'work') }
}

function makeRepo(sb, name, files = {}) {
  const repo = join(sb.work, name)
  mkdirSync(repo, { recursive: true })
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
  git('init', '-q')
  const base = { '.gitignore': '.sillyspec/\n', 'README.md': 'init\n', ...files }
  for (const [rel, content] of Object.entries(base)) {
    const p = join(repo, rel)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, content)
  }
  git('add', '.')
  git('commit', '-q', '-m', 'base')
  return repo
}

function cli(sb, repo, args, timeout = 120_000) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd: repo, env: sb.env, encoding: 'utf8', timeout })
}

test.onFinish?.(() => { for (const s of sandboxes) { try { rmSync(s, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* best-effort */ } } })

test('init 生成最小 local.yaml 并可离线立项', () => {
  const sb = makeSandbox()
  const repo = makeRepo(sb, 'repo-fresh', {
    'package.json': JSON.stringify({ name: 'x', scripts: { test: 'node -e "0"', lint: 'node -e "0"' } }),
  })
  const init = cli(sb, repo, ['init', '--no-skills'])
  assert.equal(init.status, 0, `init 应成功: ${init.stderr}`)
  const ly = join(repo, '.sillyspec', 'local.yaml')
  assert.equal(existsSync(ly), true, 'init 后 .sillyspec/local.yaml 在场（不再只有 example）')
  const text = readFileSync(ly, 'utf8')
  assert.match(text, /project:\s*\n\s+type: nodejs/, '探测到 nodejs 项目类型')
  assert.match(text, /^\s+test: "npm test"/m, '探测到 commands.test')
  assert.match(text, /^\s+lint: "npm run lint"/m, '探测到 commands.lint')
  assert.equal(/^\s*(platform|mcp)\s*:/m.test(text), false, '不写 platform/mcp 段（绝不复制 example 的占位凭据）')
  assert.equal(/token\s*:/i.test(text), false, '不含任何凭据键')

  // 离线仓（未 platform connect）直接立项
  const r = cli(sb, repo, ['flow', 'start', '--change', '2026-12-30-init-demo-a', '--input', '离线仓初始化后直接立项\n\n成功标准：\n- flow start 成功'])
  assert.equal(r.status, 0, `init 后应可直接 flow start: ${r.stderr}`)
  assert.equal(existsSync(join(repo, '.sillyspec', 'changes', '2026-12-30-init-demo-a', 'flow-state.yaml')), true, '变更落盘')

  // 产物过 config validate
  const v = cli(sb, repo, ['config', 'validate'])
  assert.equal(v.status, 0, `init 生成的 local.yaml 应通过 config validate: ${v.stdout}\n${v.stderr}`)
})

test('已有自定义 local.yaml 不覆盖且重复 init 幂等', () => {
  const sb = makeSandbox()
  const repo = makeRepo(sb, 'repo-custom')
  mkdirSync(join(repo, '.sillyspec'), { recursive: true })
  const custom = '# 我的自定义配置\nproject:\n  type: generic\ncommands:\n  test: "node custom.js"\nplatform:\n  url: "http://127.0.0.1:9"\n  token: "shpsync_keep_me"\n'
  writeFileSync(join(repo, '.sillyspec', 'local.yaml'), custom)
  const i1 = cli(sb, repo, ['init', '--no-skills'])
  assert.equal(i1.status, 0, `init#1: ${i1.stderr}`)
  assert.equal(readFileSync(join(repo, '.sillyspec', 'local.yaml'), 'utf8'), custom, '已有 local.yaml 原样保留（自定义命令与凭据段不被覆盖）')
  const i2 = cli(sb, repo, ['init', '--no-skills'])
  assert.equal(i2.status, 0, `init#2: ${i2.stderr}`)
  assert.equal(readFileSync(join(repo, '.sillyspec', 'local.yaml'), 'utf8'), custom, '重复 init 仍不改写')
})

test('重复 init 对自生成骨架幂等（内容不变）', () => {
  const sb = makeSandbox()
  const repo = makeRepo(sb, 'repo-idem', { 'package.json': JSON.stringify({ scripts: { test: 'node -e "0"' } }) })
  assert.equal(cli(sb, repo, ['init', '--no-skills']).status, 0)
  const first = readFileSync(join(repo, '.sillyspec', 'local.yaml'), 'utf8')
  assert.equal(cli(sb, repo, ['init', '--no-skills']).status, 0)
  assert.equal(readFileSync(join(repo, '.sillyspec', 'local.yaml'), 'utf8'), first, '二次 init 骨架逐字不变')
})

test('init 骨架与 local detect 同源（同结构仓产物一致）', () => {
  const sb = makeSandbox()
  const files = { 'package.json': JSON.stringify({ scripts: { test: 'node -e "0"' } }) }
  const repoA = makeRepo(sb, 'repo-a', files)
  const repoB = makeRepo(sb, 'repo-b', files)
  assert.equal(cli(sb, repoA, ['init', '--no-skills']).status, 0)
  const d = cli(sb, repoB, ['local', 'detect'])
  assert.equal(d.status, 0, `local detect: ${d.stderr}`)
  const a = readFileSync(join(repoA, '.sillyspec', 'local.yaml'), 'utf8')
  const b = readFileSync(join(repoB, '.sillyspec', 'local.yaml'), 'utf8')
  assert.equal(a, b, 'init 缺省骨架与 local detect 产物逐字一致（单一序列化源）')
})

test('探测失败 fail-soft：坏 package.json 仍可 init 且落通用骨架', () => {
  const sb = makeSandbox()
  const repo = makeRepo(sb, 'repo-bad', { 'package.json': '{ not json' })
  const r = cli(sb, repo, ['init', '--no-skills'])
  assert.equal(r.status, 0, `坏 package.json 不应阻断 init: ${r.stderr}`)
  const ly = join(repo, '.sillyspec', 'local.yaml')
  assert.equal(existsSync(ly), true, '仍生成 local.yaml')
  assert.match(readFileSync(ly, 'utf8'), /type: generic/, '回退通用类型骨架')
})
