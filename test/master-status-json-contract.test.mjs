/**
 * 2026-12-22-master-session-auto-takeover task-09（D-008@v3 / D-007@v3）：
 * `master status --json` 结构化错误契约 + 快照字段四形态单测。
 *
 * 形态：
 *  - 无活跃 MASTER → stdout 结构化错误 `{ok:false, error:{code:'no_active_master'}}`（exit 1）
 *  - 多活跃 MASTER → stdout 结构化错误 `multiple_active_masters` + candidates[{parentId,revision,digest}]
 *  - 单 MASTER 且联验有效 → 快照 `integrationBranches[].name/mainHead` + `joint:{valid:true,acceptedAt,digest}`
 *  - 联验无效 → `joint:{valid:false,reason}` 不带 acceptedAt / digest
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'

function gitExec(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function initRepo(prefix = 'master-status-json-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitExec(cwd, ['init', '-q', '-b', 'main'])
  gitExec(cwd, ['config', 'user.email', 't@example.com'])
  gitExec(cwd, ['config', 'user.name', 't'])
  gitExec(cwd, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitExec(cwd, ['add', '.'])
  gitExec(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: test-proj\n')
  return { cwd, specBase }
}

function cleanup(repo) {
  try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* Windows 句柄占用时留痕 */ }
}

function writeParent(repo, { parentId = PARENT } = {}) {
  const dir = join(repo.specBase, 'changes', parentId)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = {
    schemaVersion: 1, project: PROJECT, parentId, revision: 1, maxSeenRevision: 1,
    active: {
      project: PROJECT, parentId, revision: 1, digest: DIGEST,
      items: [], children: [], dependencies: [], contracts: [],
    },
    pending: null, intent: null, history: [],
  }
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  return dir
}

function runCli(repo) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, 'master', 'status', '--json'], {
    cwd: repo.cwd, encoding: 'utf8',
    env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-status-json-contract-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

test('no-active-master-structured-error', () => {
  const repo = initRepo()
  try {
    const r = runCli(repo)
    assert.equal(r.status, 1)
    const parsed = JSON.parse(r.stdout)
    assert.deepEqual(parsed, { ok: false, error: { code: 'no_active_master' } })
    assert.ok(r.stderr.includes('未找到含 master.json 的父包'))
  } finally { cleanup(repo) }
})

test('multiple-active-masters-candidates', () => {
  const repo = initRepo()
  try {
    writeParent(repo, { parentId: PARENT })
    writeParent(repo, { parentId: '2026-12-11-parent-b' })
    const r = runCli(repo)
    assert.equal(r.status, 1)
    const parsed = JSON.parse(r.stdout)
    assert.equal(parsed.ok, false)
    assert.equal(parsed.error.code, 'multiple_active_masters')
    assert.ok(Array.isArray(parsed.error.candidates))
    assert.equal(parsed.error.candidates.length, 2)
    for (const c of parsed.error.candidates) {
      assert.equal(typeof c.parentId, 'string')
      assert.equal(c.revision, 1)
      assert.equal(c.digest, DIGEST)
    }
  } finally { cleanup(repo) }
})

test('single-master-joint-acceptedat-digest', () => {
  const repo = initRepo()
  try {
    const pdir = writeParent(repo)
    const head = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
    const branch = `sillyspec/master/${PARENT}`
    gitExec(repo.cwd, ['branch', branch, head])
    writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify({
      schemaVersion: 1, parentId: PARENT,
      branches: [{ repo: 'main', name: branch, base: head, tip: head, baseBindings: [], integrated: [] }],
    }, null, 2))
    writeFileSync(join(pdir, 'joint-acceptance.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: PARENT,
      current: {
        revision: 1, digest: DIGEST, acceptedAt: '2026-12-22T10:00:00.000Z',
        parentQaRef: 'qa.json', parentQaSha256: 'b'.repeat(64),
        acceptanceReportRefs: [{ path: 'report.md', sha256: 'c'.repeat(64) }],
        childDeliveries: [],
        verdict: { ok: true, status: 'accepted', requiredChildren: 0, deliveredChildren: 0, checkedAt: '2026-12-22T10:00:00.000Z' },
      },
      history: [],
    }, null, 2))
    const r = runCli(repo)
    assert.equal(r.status, 0, r.stderr)
    const parsed = JSON.parse(r.stdout)
    assert.equal(parsed.joint.valid, true)
    assert.equal(parsed.joint.acceptedAt, '2026-12-22T10:00:00.000Z')
    assert.equal(parsed.joint.digest, DIGEST)
    assert.equal(parsed.integrationBranches.length, 1)
    const b = parsed.integrationBranches[0]
    assert.equal(b.name, branch)
    assert.equal(b.mainHead, head)
    assert.equal(b.tip, head)
  } finally { cleanup(repo) }
})

test('joint-invalid-no-acceptedat', () => {
  const repo = initRepo()
  try {
    const pdir = writeParent(repo)
    writeFileSync(join(pdir, 'joint-acceptance.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: PARENT,
      current: {
        revision: 1, digest: 'f'.repeat(64), acceptedAt: '2026-12-22T10:00:00.000Z',
        parentQaRef: 'qa.json', parentQaSha256: 'b'.repeat(64),
        acceptanceReportRefs: [{ path: 'report.md', sha256: 'c'.repeat(64) }],
        childDeliveries: [],
        verdict: { ok: true, status: 'accepted', requiredChildren: 0, deliveredChildren: 0, checkedAt: '2026-12-22T10:00:00.000Z' },
      },
      history: [],
    }, null, 2))
    const r = runCli(repo)
    assert.equal(r.status, 0, r.stderr)
    const parsed = JSON.parse(r.stdout)
    assert.equal(parsed.joint.valid, false)
    assert.ok(!('acceptedAt' in parsed.joint))
    assert.ok(!('digest' in parsed.joint))
  } finally { cleanup(repo) }
})
