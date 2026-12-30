/**
 * flow-replay.mjs — flow start 场景隔离回放夹具（2026-12-30-init-and-spec-experience-p1-3 FR-06）
 *
 * 定位：开发/测试/调查用的可复用小工具（eval/ 已被 .npmignore 排除，不进 npm 包、不是生产 CLI）。
 * 目标：一次准备（沙箱 + 模板仓）跑多种立项场景，返回结构化结果（档位/警告/阻断/输出字符数），
 * 且不污染正式变更目录、Git 工作区、平台同步、知识库与用户全局状态：
 *   - 沙箱 HOME/USERPROFILE/TEMP/TMP/TMPDIR 全部指向 mkdtemp 临时目录；
 *   - 清空平台凭据 env；SILLYSPEC_WATCHER=0 + 关闭后台图谱预热/同步/知识上报；
 *   - 每个场景独立 change 名；manual 路由场景临时改 local.yaml 后还原。
 *
 * 用法（程序内）：
 *   import { createSandbox, makeRepo, runStartMatrix, checkExpectations } from './eval/replay/lib/flow-replay.mjs'
 *   const sb = createSandbox()
 *   try { const results = runStartMatrix(sb); ... } finally { sb.cleanup() }
 */
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
export const BIN = join(ROOT, 'bin', 'sillyspec.js')
export const LOCAL_YAML_DEFAULT = 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\n'

/** 创建隔离沙箱（环境变量、HOME、TEMP 与 cleanup）。 */
export function createSandbox({ prefix = 'sillyspec-replay-' } = {}) {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const home = join(root, 'home')
  const tmp = join(root, 'tmp')
  mkdirSync(home, { recursive: true })
  mkdirSync(tmp, { recursive: true })
  const gitcfg = '[user]\n\tname = replay\n\temail = replay@local\n[init]\n\tdefaultBranch = main\n'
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
    SILLYSPEC_KNOWLEDGE_VECTOR: 'off',
    SILLYSPEC_HITS_PUSH: '0',
    SILLYSPEC_AGENT_LOG_PUSH: '0',
    SILLYSPEC_GREEN_CACHE_OFF: '1',
    SILLYSPEC_GRAPH_WARM_BG: '0',
    SILLYSPEC_SYNC_BG: '0',
    SILLYSPEC_SESSION_ID: 'replay-fixture',
  }
  delete env.SILLYHUB_PLATFORM_URL
  delete env.SILLYHUB_PLATFORM_TOKEN
  delete env.NODE_TEST_CONTEXT
  return {
    root,
    home,
    tmp,
    work: join(home, 'work'),
    env,
    cleanup() {
      try { rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }) } catch { /* best-effort（Windows 句柄延迟） */ }
    },
  }
}

/** 在沙箱内建一个最小 git 仓（默认带 local.yaml；localYaml:false 用于缺配置场景）。 */
export function makeRepo(sandbox, name, { localYaml = true, files = {} } = {}) {
  const repo = join(sandbox.work, name)
  mkdirSync(repo, { recursive: true })
  const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
  git('init', '-q')
  // 始终建 .sillyspec/（已初始化仓语义）：localYaml:false 仅表示「已 init 但缺 local.yaml」
  mkdirSync(join(repo, '.sillyspec'), { recursive: true })
  if (localYaml) {
    writeFileSync(join(repo, '.sillyspec', 'local.yaml'), typeof localYaml === 'string' ? localYaml : LOCAL_YAML_DEFAULT)
  }
  writeFileSync(join(repo, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(repo, 'README.md'), 'replay\n')
  writeFileSync(join(repo, 'base.txt'), 'base\n')
  for (const [rel, content] of Object.entries(files)) writeFileSync(join(repo, rel), content)
  git('add', '.')
  git('commit', '-q', '-m', 'base')
  return repo
}

/** 运行 CLI 子进程（沙箱 env 隔离）。 */
export function runCli(sandbox, repo, args, { timeout = 120_000 } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: repo, env: sandbox.env, encoding: 'utf8', timeout })
  const stdout = r.stdout || ''
  const stderr = r.stderr || ''
  return { status: r.status, stdout, stderr, combined: stdout + stderr }
}

/** 读 flow-state.yaml（不存在/坏 YAML → null）。 */
export function readFlowState(repo, change) {
  const p = join(repo, '.sillyspec', 'changes', change, 'flow-state.yaml')
  if (!existsSync(p)) return null
  try { return yaml.load(readFileSync(p, 'utf8')) || null } catch { return null }
}

/** 输出文本行为类提取（阻断/警告，供结构化断言）。 */
export function classifyOutput(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  return {
    blockers: lines.filter((l) => /^(❌|❓|⛔)/.test(l)),
    warnings: lines.filter((l) => /^(⚠️|⚠)/.test(l)),
  }
}

/** 单场景结果结构化（档位 × 警告 × 阻断 × 落盘）。 */
export function summarize(name, args, res, { repo, change }) {
  const st = change ? readFlowState(repo, change) : null
  const { blockers, warnings } = classifyOutput(res.combined)
  return {
    name,
    argv: args,
    change: change || null,
    exit: res.status,
    outputChars: res.stdout.length + res.stderr.length,
    tier: st?.tier ?? null,
    mode: st?.mode ?? null,
    review_force: st && Object.prototype.hasOwnProperty.call(st, 'review_force') ? st.review_force : null,
    turbo: st && st.turbo !== undefined ? st.turbo : null,
    doc_protocol: st?.doc_protocol ?? null,
    routing: st?.routing
      ? { decided_by: st.routing.decided_by ?? null, basis: st.routing.basis ?? null, authorization: st.routing.authorization ?? null }
      : null,
    flowStatePresent: st !== null,
    warnings,
    blockers,
    stdoutTail: res.stdout.slice(-300),
    stderrTail: res.stderr.slice(-300),
  }
}

const inputFor = (title) => `${title}\n\n成功标准：\n- 回放场景通过`

/**
 * 默认立项场景矩阵（一次准备、共享模板仓；multi_missing 单独无 local.yaml 仓）。
 * expect 为断言函数（返回 boolean），供 checkExpectations 校对。
 */
export function buildStartMatrix() {
  const S = (name, change, args, expect, opts = {}) => ({ name, change, args, expect, opts })
  return [
    S('plain_ok', '2026-12-30-rp-plain', ['flow', 'start', '--change', '2026-12-30-rp-plain', '--input', inputFor('普通轻量回放立项')],
      (r) => r.exit === 0 && r.tier === 'thin' && r.mode === null && r.review_force === null),
    S('no_review', '2026-12-30-rp-noreview', ['flow', 'start', '--no-review', '--change', '2026-12-30-rp-noreview', '--input', inputFor('免评审档位回放立项')],
      (r) => r.exit === 0 && r.review_force === false),
    S('review', '2026-12-30-rp-review', ['flow', 'start', '--review', '--change', '2026-12-30-rp-review', '--input', inputFor('指定评审档位回放立项')],
      (r) => r.exit === 0 && r.review_force === true),
    S('turbo', '2026-12-30-rp-turbo', ['flow', 'start', '--turbo', '--change', '2026-12-30-rp-turbo', '--input', inputFor('极速档位回放立项')],
      (r) => r.exit === 0 && r.turbo === true),
    S('micro_auto', '2026-12-30-rp-micro-auto', ['flow', 'start', '--micro', '--route-basis', '回放场景局部改动范围明确无取舍', '--change', '2026-12-30-rp-micro-auto', '--input', inputFor('微变更自动选道回放立项')],
      (r) => r.exit === 0 && r.mode === 'micro' && r.routing?.decided_by === 'auto' && r.routing?.basis === '回放场景局部改动范围明确无取舍' && r.routing?.authorization === 'auto-default'),
    S('micro_no_basis', '2026-12-30-rp-micro-nobasis', ['flow', 'start', '--micro', '--change', '2026-12-30-rp-micro-nobasis', '--input', inputFor('微变更漏参回放立项')],
      (r) => r.exit === 0 && r.mode === 'micro' && r.routing?.basis === null && r.routing?.decided_by === 'auto' && r.routing?.authorization === 'auto-default'
        && r.warnings.some((w) => w.includes('未带 --route-basis'))),
    S('micro_authorized', '2026-12-30-rp-micro-auth', ['flow', 'start', '--micro', '--authorized', '用户原话说走极简变更', '--change', '2026-12-30-rp-micro-auth', '--input', inputFor('微变更用户授权回放立项')],
      (r) => r.exit === 0 && r.mode === 'micro' && r.routing?.decided_by === 'user' && r.routing?.authorization === 'user-instruction'),
    S('micro_mutex', '2026-12-30-rp-micro-mutex', ['flow', 'start', '--micro', '--route-basis', '依据', '--authorized', '授权原话', '--change', '2026-12-30-rp-micro-mutex', '--input', inputFor('微变更互斥参数回放立项')],
      (r) => r.exit === 2 && r.flowStatePresent === false && r.blockers.some((b) => b.includes('互斥'))),
    S('manual_micro_warn', '2026-12-30-rp-manual', ['flow', 'start', '--micro', '--change', '2026-12-30-rp-manual', '--input', inputFor('手动路由微变更回放立项')],
      (r) => r.exit === 0 && r.mode === 'micro' && r.warnings.some((w) => w.includes('已关闭智能选道')),
      { localYaml: 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\nrouting: manual\n' }),
    S('title_short', '2026-12-30-rp-title-short', ['flow', 'start', '--change', '2026-12-30-rp-title-short', '--input', inputFor('演示普通轻量立项')],
      (r) => r.exit === 0 && r.flowStatePresent === true && r.warnings.some((w) => w.includes('建议区间'))),
    S('title_long', '2026-12-30-rp-title-long', ['flow', 'start', '--change', '2026-12-30-rp-title-long', '--input', inputFor('多标签页并发操作同一会话存储键时后写者覆盖先写者的活动状态导致随机登出需要重新设计处理方案')],
      (r) => r.exit === 0 && r.flowStatePresent === true),
    S('title_english', '2026-12-30-rp-title-en', ['flow', 'start', '--change', '2026-12-30-rp-title-en', '--input', inputFor('Fix login session bug')],
      (r) => r.exit === 0 && r.flowStatePresent === true),
    S('multi_missing', '2026-12-30-rp-multi', ['flow', 'start', '--route-by', 'bogus', '--change', '2026-12-30-rp-multi'],
      (r) => r.exit === 2 && r.flowStatePresent === false
        && r.blockers.some((b) => b.includes('local.yaml 不存在'))
        && r.blockers.some((b) => b.includes('需求不够清晰'))
        && r.blockers.some((b) => b.includes('--route-by 取值非法')),
      { noLocalYamlRepo: true }),
  ]
}

/**
 * 运行默认矩阵（一次准备：模板仓 + 缺配置仓）。
 * @returns {Array<object>} 每个场景 summarize 结果（expectOk 字段标出预期是否满足）
 */
export function runStartMatrix(sandbox, { scenarios = buildStartMatrix() } = {}) {
  const repo = makeRepo(sandbox, 'matrix-repo')
  const bareRepo = makeRepo(sandbox, 'matrix-no-yaml-repo', { localYaml: false })
  const out = []
  for (const sc of scenarios) {
    const target = sc.opts?.noLocalYamlRepo ? bareRepo : repo
    if (sc.opts?.localYaml) writeFileSync(join(target, '.sillyspec', 'local.yaml'), sc.opts.localYaml)
    const res = runCli(sandbox, target, sc.args)
    if (sc.opts?.localYaml) writeFileSync(join(target, '.sillyspec', 'local.yaml'), LOCAL_YAML_DEFAULT)
    const row = summarize(sc.name, sc.args, res, { repo: target, change: sc.change })
    row.expectOk = typeof sc.expect === 'function' ? Boolean(sc.expect(row)) : true
    out.push(row)
  }
  return out
}

/** 断言面：返回未通过期望的场景名列表（空数组=全过）。 */
export function checkExpectations(results) {
  return results.filter((r) => r.expectOk !== true).map((r) => r.name)
}

/** 沙箱落盘隔离核查：列出沙箱外是否被本次运行写入（粗粒度：检查给定路径是否都在 sandbox.root 下）。 */
export function isInsideSandbox(sandbox, p) {
  const rr = resolve(p)
  const root = resolve(sandbox.root)
  return rr === root || rr.startsWith(root + sep)
}
