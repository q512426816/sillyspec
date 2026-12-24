// instruction-entry-hook.test.mjs — 全局入口钩子 / --out-file 静默 / fail-open（2026-12-24-instruction-capability-sync task-05）
// 发现点前移（D-012@v1）：非 init 命令在 dir 锚定后、分发前，指引落后 → stderr 恰一行；--out-file 模式整体静默。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, cpSync, renameSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { getVersion } from '../src/version.js'
import { injectAgentsInstructions } from '../src/init.js'
import { injectCommandCards } from '../src/command-cards.js'
import { refreshInstructionAssets } from '../src/instruction-assets.js'

const PKG = resolve(import.meta.dirname, '..')
const CLI = join(PKG, 'src', 'index.js')
const FIXTURE = join(PKG, 'test', 'fixtures', 'instruction-legacy-consumer')
const HINT_RE = /⚠️ \[sillyspec\] 本仓指引落后于 CLI/
const run = (args, opts = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, SILLYSPEC_WATCHER: '0', NO_COLOR: '1' }, ...opts })
const legacyConsumer = () => { const d = mkdtempSync(join(tmpdir(), 'hook-')); cpSync(FIXTURE, d, { recursive: true }); renameSync(join(d, 'zcode'), join(d, '.zcode')); return d }
const countHint = (s) => (s.match(/⚠️ \[sillyspec\] 本仓指引落后于 CLI/g) || []).length

test('钩子：过期仓跑非 init 命令（status）→ stderr 恰一行提示含刷新命令与多入口摘要；stdout 与退出码不受影响', () => {
  const d = legacyConsumer()
  try {
    const r = run(['status', '--dir', d])
    assert.equal(r.status, 0, `status 退出码应为 0（实际 ${r.status}）`)
    assert.equal(countHint(r.stderr), 1, 'stderr 恰一行提示')
    assert.ok(/sillyspec init --refresh-instructions/.test(r.stderr), '含刷新命令')
    assert.ok(/skills \d+ 个无版本锚/.test(r.stderr), '摘要含 skills 无锚计数')
    assert.ok(!HINT_RE.test(r.stdout), 'stdout 不含提示')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('钩子：--out-file 模式整体静默——产物与 stderr 均不含催修行；--json 的 stdout 不含提示', () => {
  const d = legacyConsumer()
  try {
    const out = join(d, 'out.json')
    const r = run(['status', '--dir', d, '--out-file', out])
    assert.equal(r.status, 0)
    assert.equal(countHint(r.stderr), 0, '--out-file 下 stderr 零催修')
    const artefact = existsSync(out) ? readFileSync(out, 'utf8') : ''
    assert.equal(countHint(artefact), 0, '--out-file 产物不含催修行')
    const j = run(['status', '--dir', d, '--json'])
    assert.equal(countHint(j.stdout), 0, '--json stdout 不含提示')
    assert.equal(countHint(j.stderr), 1, '--json 下提示仍走 stderr')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('钩子：无指引目录零输出零报错；init 命令不触发；刷新到当前版本后提示消失', async () => {
  const empty = mkdtempSync(join(tmpdir(), 'hook-empty-'))
  try {
    const r = run(['status', '--dir', empty])
    assert.equal(countHint(r.stderr), 0, '无指引目录不提示')
    assert.ok(r.status === 0 || r.status === 2, `status 可正常退出或走既有未初始化引导（实际 ${r.status}）`)
  } finally { rmSync(empty, { recursive: true, force: true }) }
  const d = legacyConsumer()
  try {
    const i = run(['init', '--refresh-instructions', '--dir', d])
    assert.equal(countHint(i.stderr), 0, 'init 命令不触发钩子')
    // 用引擎刷到当前版本（force 覆盖消费仓实证的手改 flow 卡）→ 全 current → 提示消失
    const copyMdTree = (src, dst) => { mkdirSync(dst, { recursive: true }); for (const e of readdirSync(src, { withFileTypes: true })) { const s = join(src, e.name), t = join(dst, e.name); if (e.isDirectory()) copyMdTree(s, t); else if (e.name.endsWith('.md')) writeFileSync(t, readFileSync(s)) } }
    const log = console.log; console.log = () => {}
    try { await refreshInstructionAssets({ projectDir: d, tools: ['claude', 'codex', 'zcode'], version: getVersion(), force: true, copyDir: copyMdTree, injectAgents: injectAgentsInstructions, injectCommandCards }) } finally { console.log = log }
    const r2 = run(['status', '--dir', d])
    assert.equal(countHint(r2.stderr), 0, `刷新到当前版本后不再提示（stderr：${r2.stderr.slice(-400)}）`)
  } finally { rmSync(d, { recursive: true, force: true }) }
})
