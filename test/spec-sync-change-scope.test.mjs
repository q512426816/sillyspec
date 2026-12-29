// 2026-12-29-spec-sync-scope-and-adaptive-timeout FR-02 验收：
//   A. changeName 非空 → spec 树同步只保留该变更自有目录（changes/<名>/ 与
//      changes/archive/<名>/）以及非 changes 共享路径；其它变更目录的 ops 丢弃。
//   B. changeName=null（platform sync 无 --change 全树入口）→ 不滤，全树 ops 照发。
// 隔离：os.tmpdir() 临时目录 + Node http mock server（127.0.0.1 随机端口）。
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import http from 'node:http'
import { syncSpecTree } from '../src/spec-sync.js'

let failures = 0
const assert = (cond, msg) => {
  if (cond) console.log('  ✅ ' + msg)
  else { console.error('  ❌ ' + msg); failures++ }
}

function makeRoot(label) {
  const root = mkdtempSync(join(tmpdir(), `spec-sync-scope-${label}-${process.pid}-`))
  const files = {
    'changes/demo/a.md': 'demo a\n',
    'changes/demo/tasks/t1.md': 'demo task\n',
    'changes/demo2/other.bin': 'other change file\n',
    'changes/archive/demo/old.md': 'demo archived\n',
    'changes/archive/other/x.md': 'other archived\n',
    'knowledge/fr/demo.md': 'fr demo\n',
    'docs/guide.md': 'guide\n',
  }
  for (const [rel, content] of Object.entries(files)) {
    const p = join(root, ...rel.split('/'))
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, content)
  }
  return root
}

function startStub() {
  return new Promise((resolve) => {
    const posted = []
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => {
        if (req.url.includes('/api/changes/-/spec-manifest')) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ spec_version: 1, files: {} }))
          return
        }
        if (req.url.includes('/api/changes/-/spec-sync')) {
          const ops = JSON.parse(body || '{}').ops || []
          for (const op of ops) posted.push(op.path)
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: true, conflict: false, server_versions: {}, platform_deleted: [] }))
          return
        }
        res.writeHead(404)
        res.end()
      })
    })
    server.listen(0, '127.0.0.1', () => resolve({
      server,
      posted,
      url: `http://127.0.0.1:${server.address().port}`,
    }))
  })
}

console.log('\n[spec-sync-change-scope] 2026-12-29：--change 范围过滤')

// ── A. changeName 范围过滤 ──
console.log('\n--- A. changeName 范围过滤 ---')
{
  const specRoot = makeRoot('scoped')
  const { server, posted, url } = await startStub()
  try {
    const result = await syncSpecTree(specRoot, { url, token: 't' }, 'demo')
    const set = new Set(posted)
    assert(result.ok === true, '范围过滤后同步成功（ok:true）')
    assert(set.has('changes/demo/a.md'), '保留该变更活动目录文件 changes/demo/a.md')
    assert(set.has('changes/demo/tasks/t1.md'), '保留该变更子目录文件 changes/demo/tasks/t1.md')
    assert(set.has('changes/archive/demo/old.md'), '保留该变更归档目录文件 changes/archive/demo/old.md')
    assert(set.has('knowledge/fr/demo.md'), '保留非 changes 共享路径 knowledge/fr/demo.md')
    assert(set.has('docs/guide.md'), '保留非 changes 共享路径 docs/guide.md')
    assert(!set.has('changes/demo2/other.bin'), '不得携带其它变更目录 ops（changes/demo2/other.bin）')
    assert(!set.has('changes/archive/other/x.md'), '不得携带其它变更归档目录 ops（changes/archive/other/x.md）')
    assert(posted.length === 5, `共推送 5 个 op（实得 ${posted.length}）`)
  } finally {
    await new Promise((r) => server.close(r))
  }
}

// ── B. changeName=null 全树不滤 ──
console.log('\n--- B. changeName=null 全树不滤 ---')
{
  const specRoot = makeRoot('full')
  const { server, posted, url } = await startStub()
  try {
    const result = await syncSpecTree(specRoot, { url, token: 't' }, null)
    const set = new Set(posted)
    assert(result.ok === true, '全树同步成功（ok:true）')
    assert(set.has('changes/demo2/other.bin'), '全树保留其它变更目录 ops')
    assert(set.has('changes/archive/other/x.md'), '全树保留其它变更归档目录 ops')
    assert(posted.length === 7, `全树共推送 7 个 op（实得 ${posted.length}）`)
  } finally {
    await new Promise((r) => server.close(r))
  }
}

console.log(`\n${failures === 0 ? '✅ 全部通过' : `❌ ${failures} 项失败`}`)
// 用 exitCode 让 Node 自然清空 handle 后退出（Windows 下 process.exit 撞 pending handle 会崩）
process.exitCode = failures === 0 ? 0 : 1
