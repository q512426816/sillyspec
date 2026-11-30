/**
 * 2026-11-30-sync-tails-background 回归：命令入口同步尾巴后台化。
 *
 * 1) agent-log 推送入队不阻塞（平台黑洞不再每条命令 +5s），失败走噪音闸；
 * 2) stepStart 优先后台子进程（spawned/coalesced 零内联），spawn 异常降级内联。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { enqueueAgentLogPush, recordAgentLogInvocation, AGENT_LOG_ENV_OVERRIDE, AGENT_LOG_ARTIFACT_FILENAME } from '../src/agent-session-log.js'
import { triggerStepStartSync } from '../src/run/shared.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'tails-bg-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

test('T1 agent-log 推送入队非阻塞：挂起 fetch 也不拖住调用方', async () => {
  const started = Date.now()
  let captured = null
  const r = enqueueAgentLogPush({
    specBase: '/x', env: {}, payload: { entries: [] },
    pushImpl: () => { captured = true; return new Promise(() => {}) }, // 永不 resolve（模拟平台黑洞）
  })
  const elapsed = Date.now() - started
  assert.equal(r.scheduled, true)
  assert.ok(elapsed < 100, `入队应立即返回（实际 ${elapsed}ms）`)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(captured, true, 'push 已发起（异步）')
})

test('T1b record(background:true) 端口：入队不阻塞且本地留底已落盘', async () => {
  const cwd = mk()
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'platform:\n  url: http://hub.test\n  token: tok\n')
  const home = mk()
  const log = join(home, 'a.jsonl')
  writeFileSync(log, '{}\n')
  const savedFetch = globalThis.fetch
  globalThis.fetch = () => new Promise(() => {}) // 平台黑洞
  try {
    const t0 = Date.now()
    const r = await recordAgentLogInvocation({ cwd, specBase, homeDir: home, env: { [AGENT_LOG_ENV_OVERRIDE]: log }, background: true })
    const elapsed = Date.now() - t0
    assert.equal(r && r.reason, 'background', 'background 端口返回 reason=background')
    assert.ok(elapsed < 800, `登记不阻塞（实际 ${elapsed}ms）`)
    assert.ok(existsSync(join(specBase, '.runtime', AGENT_LOG_ARTIFACT_FILENAME)), '本地留底已落盘')
  } finally {
    globalThis.fetch = savedFetch
  }
})

test('T2 stepStart：bg spawned/coalesced 零内联；spawn 异常降级内联一次', async () => {
  const cwd = mk()
  mkdirSync(join(cwd, '.sillyspec', 'changes', 'c1'), { recursive: true })
  let inline = 0
  const syncImpl = async () => { inline++; return {} }
  const base = { specBase: join(cwd, '.sillyspec'), syncImpl }

  const spawned = await triggerStepStartSync(cwd, 'c1', {}, { bgImpl: async () => ({ status: 'spawned' }), ...base })
  assert.equal(inline, 0, `spawned 不应内联（实际 ${inline}）`)
  assert.equal(spawned, undefined)

  await triggerStepStartSync(cwd, 'c1', {}, { bgImpl: async () => ({ status: 'coalesced' }), ...base })
  assert.equal(inline, 0, 'coalesced 不应内联')

  await triggerStepStartSync(cwd, 'c1', {}, { bgImpl: async () => { throw new Error('spawn fail') }, ...base })
  assert.equal(inline, 1, 'spawn 异常应降级内联一次（best-effort 契约不变）')

  await triggerStepStartSync(cwd, 'c1', {}, { bgImpl: async () => ({ status: 'not-connected' }), ...base })
  assert.equal(inline, 2, 'not-connected 落回内联（本地存续语义不变）')
})
