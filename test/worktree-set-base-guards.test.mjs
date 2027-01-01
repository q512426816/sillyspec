/**
 * setBase / setEvidenceBase 写前校验、备份外移、审计与 CLI 契约测试
 * （2026-12-28-mm-t3-worktree-evidence task-02 / FR-02 / D-007@v1）
 *
 * 锁死契约：
 *   - 写前校验五类拒改（meta 不落盘）：reason 必填 / 变更归属（他会话活跃拒绝）/
 *     实际 HEAD 漂移 / 分支缺失 / 非祖先 / 探测失败
 *   - 备份落 <main>/.sillyspec/.runtime/worktree-backups/<change>/（不在 worktree 内）+
 *     同目录 .audit.json + meta.baseSetAudit / evidenceBaseAudit（{previous,next,operator,reason,at}）
 *   - setEvidenceBase 只写 evidenceBase/evidenceBaseAudit，不动 baseHash/actualBaseHash/baselineCommit
 *   - CLI：--set-base 缺 --reason exit 1（不写 meta）；--set-base 与 --set-evidence-base 互斥 exit 1
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { WorktreeManager } from '../src/worktree.js'
import { ProgressManager } from '../src/progress.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const binCLI = join(repoRoot, 'bin', 'sillyspec.js')

const roots = []
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return { code: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim() }
}

function makeRepo() {
  const d = mkdtempSync(join(tmpdir(), 'sbg-'))
  roots.push(d)
  git(d, ['init', '-q', '-b', 'main'])
  git(d, ['config', 'user.email', 't@t.local'])
  git(d, ['config', 'user.name', 't'])
  git(d, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(d, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(d, 'base.js'), 'base\n')
  git(d, ['add', '.'])
  git(d, ['commit', '-q', '-m', 'base'])
  return d
}

function runCLI(args, { cwd }) {
  const env = { ...process.env }
  delete env.SILLYSPEC_SESSION_ID
  const r = spawnSync(process.execPath, [binCLI, ...args], { cwd, env, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] })
  return { status: r.status, combined: (r.stdout || '') + (r.stderr || '') }
}

test('reason 必填：缺 reason 拒改且 meta 不落盘；operator 缺省取 git config user.name', async () => {
  const d = makeRepo()
  const cn = '2026-12-28-sbg-reason'
  const wm = new WorktreeManager({ cwd: d })
  wm.create(cn)
  const before = JSON.stringify(wm.getMeta(cn))
  await assert.rejects(() => wm.setBase(cn, 'HEAD'), /reason 必填/, 'setBase 缺 reason 抛错')
  await assert.rejects(() => wm.setEvidenceBase(cn, 'HEAD'), /reason 必填/, 'setEvidenceBase 缺 reason 抛错')
  assert.equal(JSON.stringify(wm.getMeta(cn)), before, '缺 reason 时 meta 未变')

  const branchTip = git(d, ['rev-parse', `sillyspec/${cn}`]).out
  const r = await wm.setBase(cn, branchTip, { reason: '操作者缺省测试' })
  const meta = wm.getMeta(cn)
  const last = meta.baseSetAudit[meta.baseSetAudit.length - 1]
  assert.equal(last.operator, 't', 'operator 缺省取 git config user.name')
  assert.equal(last.reason, '操作者缺省测试')
  assert.equal(r.baseHash, branchTip)
})

test('变更归属：他会话活跃持有 → 拒绝改写；本会话持有 → 放行', async () => {
  const d = makeRepo()
  const cn = '2026-12-28-sbg-owner'
  const wm = new WorktreeManager({ cwd: d })
  wm.create(cn)
  const pm = new ProgressManager({ specDir: join(d, '.sillyspec') })
  pm.registerChange(d, cn)
  pm.setChangeOwner(d, cn, 'other-session-guard-xyz')
  const before = JSON.stringify(wm.getMeta(cn))
  const branchTip = git(d, ['rev-parse', `sillyspec/${cn}`]).out

  await assert.rejects(() => wm.setBase(cn, branchTip, { reason: '归属拒绝测试' }), /正被其他会话持有/, '他会话活跃 → 拒改')
  assert.equal(JSON.stringify(wm.getMeta(cn)), before, '归属拒绝时 meta 未落盘')

  // 本会话（显式 session 与 owner 相等）→ 放行
  const r = await wm.setBase(cn, branchTip, { reason: '本会话放行', session: 'other-session-guard-xyz' })
  assert.equal(r.baseHash, branchTip, 'owner === selfSession 放行改写')
})

test('实际 HEAD 漂移：worktree HEAD 非 meta 记录（actualBaseHash / 分支 tip）→ 拒改', async () => {
  const d = makeRepo()
  const cn = '2026-12-28-sbg-drift'
  const wm = new WorktreeManager({ cwd: d })
  wm.create(cn)
  const wtPath = wm.getMeta(cn).worktreePath
  // 主仓新增一笔提交（非 worktree 分支 tip），把 worktree HEAD detach 过去 → HEAD 既非
  // actualBaseHash 也非分支 tip → 漂移
  writeFileSync(join(d, 'main-side.js'), 'm\n')
  git(d, ['add', 'main-side.js'])
  git(d, ['commit', '-q', '-m', 'main side'])
  const mainHead = git(d, ['rev-parse', 'HEAD']).out
  const ck = git(wtPath, ['checkout', '-q', '--detach', mainHead])
  assert.equal(ck.code, 0, `detach 成功（${ck.out}）`)
  const before = JSON.stringify(wm.getMeta(cn))
  await assert.rejects(() => wm.setBase(cn, mainHead, { reason: '漂移测试' }), /漂移|不一致/, 'HEAD 漂移 → 拒改')
  assert.equal(JSON.stringify(wm.getMeta(cn)), before, '漂移拒改时 meta 未落盘')
})

test('分支缺失 / 分支不可解析 → fail-closed 拒改（报错含用法提示）', async () => {
  const d = makeRepo()
  const cn = '2026-12-28-sbg-nobranch'
  const wm = new WorktreeManager({ cwd: d })
  wm.create(cn)
  const metaPath = join(wm.getMeta(cn).worktreePath, 'meta.json')
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'))

  // meta.branch 缺失 → 拒改（旧行为跳过祖先校验放行，本次收紧）
  const noBranch = { ...meta }
  delete noBranch.branch
  writeFileSync(metaPath, JSON.stringify(noBranch, null, 2) + '\n')
  await assert.rejects(() => wm.setBase(cn, 'HEAD', { reason: '分支缺失测试' }), (e) => /meta\.branch 缺失/.test(e.message) && /用法|sillyspec worktree meta/.test(e.message), '分支缺失报错含用法提示')

  // meta.branch 指向不存在分支 → 探测失败 fail-closed
  writeFileSync(metaPath, JSON.stringify({ ...meta, branch: 'sillyspec/no-such-branch-xyz' }, null, 2) + '\n')
  await assert.rejects(() => wm.setBase(cn, 'HEAD', { reason: '分支不可解析测试' }), /探测失败/, '分支不可解析 fail-closed')
})

test('非祖先 rev → 拒改；工作树缺失 → 拒改（探测失败 fail-closed）', async () => {
  const d = makeRepo()
  const cn = '2026-12-28-sbg-ancestor'
  const wm = new WorktreeManager({ cwd: d })
  wm.create(cn)
  // 主仓前进一笔 → 非 worktree 分支祖先
  writeFileSync(join(d, 'main-side.js'), 'm\n')
  git(d, ['add', 'main-side.js'])
  git(d, ['commit', '-q', '-m', 'main side'])
  const mainHead = git(d, ['rev-parse', 'HEAD']).out
  await assert.rejects(() => wm.setBase(cn, mainHead, { reason: '非祖先测试' }), /祖先/, '非祖先拒改')
  assert.notEqual(wm.getMeta(cn).baseHash, mainHead, 'meta 未落盘')

  // 目标 worktree 目录不存在 → 拒改
  const metaPath = join(wm.getMeta(cn).worktreePath, 'meta.json')
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
  writeFileSync(metaPath, JSON.stringify({ ...meta, worktreePath: join(d, 'no-such-dir-xyz') }, null, 2) + '\n')
  await assert.rejects(() => wm.setBase(cn, 'HEAD', { reason: '目标树缺失测试' }), /worktree 目录不存在/, '目标树缺失 fail-closed')
})

test('备份外移 + 审计：备份落 worktree-backups/<change>/ 不在 worktree 内；baseSetAudit 字段齐全', async () => {
  const d = makeRepo()
  const cn = '2026-12-28-sbg-backup'
  const wm = new WorktreeManager({ cwd: d })
  wm.create(cn)
  const wtPath = wm.getMeta(cn).worktreePath
  const branchTip = git(d, ['rev-parse', `sillyspec/${cn}`]).out
  const r = await wm.setBase(cn, branchTip, { reason: '备份外移测试', operator: 'op-1' })

  assert.ok(r.backupPath.includes(join('.runtime', 'worktree-backups', cn)), `备份路径在 worktree-backups/<change>/（实际 ${r.backupPath}）`)
  assert.ok(existsSync(r.backupPath), '备份文件存在')
  assert.ok(!r.backupPath.startsWith(wtPath), '备份不在 worktree 内')
  assert.equal(readdirSync(wtPath).some(f => f.startsWith('meta.json.bak-')), false, 'worktree 内不产生 meta.json.bak-* 遗留')
  assert.ok(existsSync(r.auditPath), '同目录 .audit.json 存在')
  const auditRows = JSON.parse(readFileSync(r.auditPath, 'utf8'))
  assert.ok(Array.isArray(auditRows) && auditRows.length >= 1, '.audit.json 为追加式数组')
  const row = auditRows[auditRows.length - 1]
  for (const k of ['previous', 'next', 'operator', 'reason', 'at']) assert.ok(k in row, `audit 行含 ${k}`)
  assert.equal(row.next, branchTip)
  assert.equal(row.operator, 'op-1')
  assert.equal(row.reason, '备份外移测试')

  const meta = wm.getMeta(cn)
  assert.ok(Array.isArray(meta.baseSetAudit) && meta.baseSetAudit.length === 1, 'meta.baseSetAudit 追加一条')
  const entry = meta.baseSetAudit[0]
  for (const k of ['previous', 'next', 'operator', 'reason', 'at']) assert.ok(k in entry, `baseSetAudit 含 ${k}`)
  assert.equal(meta.baseHash, branchTip)
  assert.equal(meta.actualBaseHash, branchTip)
})

test('setEvidenceBase：只写 evidenceBase/evidenceBaseAudit，不动 baseHash/actualBaseHash/baselineCommit', async () => {
  const d = makeRepo()
  const cn = '2026-12-28-sbg-evidence'
  const wm = new WorktreeManager({ cwd: d })
  wm.create(cn)
  const before = wm.getMeta(cn)
  const branchTip = git(d, ['rev-parse', `sillyspec/${cn}`]).out
  const r1 = await wm.setEvidenceBase(cn, branchTip, { reason: '证据起点测试', operator: 'op-2' })
  let meta = wm.getMeta(cn)
  assert.equal(r1.evidenceBase, branchTip, 'setEvidenceBase 返回 evidenceBase')
  assert.equal(r1.previousEvidenceBase, null, '首次 previousEvidenceBase 为 null')
  assert.equal(meta.evidenceBase, branchTip, 'meta.evidenceBase 已写')
  assert.equal(meta.baseHash, before.baseHash, 'baseHash 未动')
  assert.equal(meta.actualBaseHash, before.actualBaseHash, 'actualBaseHash 未动')
  assert.equal(meta.baselineCommit, before.baselineCommit, 'baselineCommit 未动')
  assert.ok(Array.isArray(meta.evidenceBaseAudit) && meta.evidenceBaseAudit.length === 1, 'evidenceBaseAudit 追加一条')
  assert.equal(meta.evidenceBaseAudit[0].previous, '')
  assert.equal(meta.evidenceBaseAudit[0].operator, 'op-2')
  assert.equal(meta.evidenceBaseAudit[0].reason, '证据起点测试')

  // 二次设置：previous 反映前值，审计数组追加
  const r2 = await wm.setEvidenceBase(cn, branchTip, { reason: '证据起点二次设置' })
  meta = wm.getMeta(cn)
  assert.equal(r2.previousEvidenceBase, branchTip, '第二次 previousEvidenceBase=前值')
  assert.equal(meta.evidenceBaseAudit.length, 2, 'evidenceBaseAudit 追加为两条')
  const auditRows = JSON.parse(readFileSync(r2.auditPath, 'utf8'))
  assert.ok(auditRows.length >= 2, '.audit.json 追加保留历史')
})

test('CLI 契约：--set-base 缺 --reason exit 1 不写 meta；与 --set-evidence-base 互斥 exit 1', async () => {
  const d = makeRepo()
  const cn = '2026-12-28-sbg-cli'
  const wm = new WorktreeManager({ cwd: d })
  wm.create(cn)
  const branchTip = git(d, ['rev-parse', `sillyspec/${cn}`]).out
  const metaPath = join(wm.getMeta(cn).worktreePath, 'meta.json')
  const before = readFileSync(metaPath, 'utf8')

  const r1 = runCLI(['worktree', 'meta', cn, '--set-base', branchTip], { cwd: d })
  assert.equal(r1.status, 1, `缺 --reason exit 1（实际 ${r1.status}）`)
  assert.ok(r1.combined.includes('--reason'), `报错提示 --reason 必填（${r1.combined.slice(0, 200)}）`)
  assert.equal(readFileSync(metaPath, 'utf8'), before, '缺 --reason 不写 meta')

  const r2 = runCLI(['worktree', 'meta', cn, '--set-base', branchTip, '--set-evidence-base', branchTip, '--reason', 'x'], { cwd: d })
  assert.equal(r2.status, 1, `互斥参数 exit 1（实际 ${r2.status}）`)
  assert.ok(r2.combined.includes('互斥'), '报错说明互斥')

  const r3 = runCLI(['worktree', 'meta', cn, '--set-base', branchTip, '--reason', 'CLI 改写', '--operator', 'cli-op'], { cwd: d })
  assert.equal(r3.status, 0, `带 --reason 成功（${r3.combined.slice(0, 300)}）`)
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
  assert.equal(meta.baseSetAudit[meta.baseSetAudit.length - 1].operator, 'cli-op', 'CLI --operator 落审计')
})
