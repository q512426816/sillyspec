/**
 * config cat secret 键打码测试（2026-12-25-workspace-bootstrap-consistency FR-03）
 *
 * 背景（2026-12-25 新工作区实测）：`sillyspec config cat` 原文输出 local.yaml，把
 * platform.token / mcp.token 明文带进会话导出（实测日志中出现 53 字符 token）。
 * 修复：按 config-schema flatKeys() 的 secret===true 键集合，对文本与 --json 的
 * content 行级打码为 "***"，不改变其它键与结构。
 *
 * 覆盖：
 * 1. 文本输出：secret 键值打码，明文 token/url 不出现；非 secret 键与段落照常输出；
 * 2. --json 输出：content 同样打码，JSON 结构不变；
 * 3. redactLocalYaml 单元：保留注释/缩进/非 secret 行，仅替换命中键值。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { redactLocalYaml } from '../src/config-cat.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

const PLAT_TOKEN = 'plat-secret-token-0123456789abcdef'
const MCP_TOKEN = 'mcp-secret-token-0123456789abcdef'
const PLAT_URL = 'https://platform.example.com'
const MCP_URL = 'https://mcp.example.com'

const YAML = [
  '# 本机配置（含凭据，勿提交）',
  'project:',
  '  type: generic',
  'platform:',
  `  url: ${PLAT_URL}`,
  `  token: ${PLAT_TOKEN}`,
  '  user: qinyi',
  'mcp:',
  `  url: ${MCP_URL}`,
  `  token: ${MCP_TOKEN}`,
  'changes:',
  '  doc_tracking: platform',
  '',
].join('\n')

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'cat-redact-'))
  execFileSync('git', ['init', '-q'], { cwd, stdio: 'pipe' })
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), YAML)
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

test('config cat 文本与 --json 输出对 secret 键打码且不出现明文', () => {
  const cwd = makeRepo()
  try {
    const r = cli(cwd, ['config', 'cat'])
    assert.equal(r.status, 0, `config cat exit 0（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    for (const secret of [PLAT_TOKEN, MCP_TOKEN, PLAT_URL, MCP_URL]) {
      assert.equal(r.stdout.includes(secret), false, `文本输出不出现明文：${secret.slice(0, 10)}…`)
    }
    assert.match(r.stdout, /"\*\*\*"/, '打码标记在场')
    assert.match(r.stdout, /user: qinyi/, '非 secret 内容照常输出')
    assert.match(r.stdout, /doc_tracking: platform/, '非 secret 内容照常输出')
    assert.match(r.stdout, /# 本机配置（含凭据，勿提交）/, '行注释保留')

    const rj = cli(cwd, ['config', 'cat', '--json'])
    assert.equal(rj.status, 0, `config cat --json exit 0（实际 ${rj.status}）`)
    let parsed = null
    try { parsed = JSON.parse(rj.stdout) } catch {}
    assert.ok(parsed && parsed.exists === true, '--json 合法且 exists=true')
    assert.equal(typeof parsed.content, 'string', 'content 字段在场')
    for (const secret of [PLAT_TOKEN, MCP_TOKEN, PLAT_URL, MCP_URL]) {
      assert.equal(parsed.content.includes(secret), false, `--json content 不出现明文：${secret.slice(0, 10)}…`)
    }
    assert.match(parsed.content, /"\*\*\*"/, '--json content 同样打码')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('redactLocalYaml 仅替换 secret 键值，保留缩进/注释/其它行', () => {
  const out = redactLocalYaml(YAML)
  assert.equal(out.includes(PLAT_TOKEN), false)
  assert.equal(out.includes(MCP_TOKEN), false)
  assert.equal(out.includes(PLAT_URL), false)
  assert.equal(out.includes(MCP_URL), false)
  assert.match(out, /^ {2}token: "\*\*\*"$/m, 'token 键保留缩进并打码')
  assert.match(out, /^ {2}url: "\*\*\*"$/m, 'url 键（schema 标 secret）同样打码')
  assert.match(out, /^ {2}user: qinyi$/m, '非 secret 键原样保留')
  assert.match(out, /^ {2}type: generic$/m, '非 secret 键原样保留')
  assert.match(out, /^# 本机配置（含凭据，勿提交）$/m, '注释行保留')
  assert.equal(redactLocalYaml('project:\n  type: generic\n'), 'project:\n  type: generic\n', '无 secret 文本零改动')
})
