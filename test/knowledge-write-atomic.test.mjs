/**
 * 2026-11-30-knowledge-write-atomic 回归：知识库写入原子化 + 同步锁 + 条目级幂等。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, utimesSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { withSyncFileLock } from '../src/fs-atomic.js'
import { indexRequirements } from '../src/fr-index.js'
import { distillIntoKnowledge } from '../src/decision-distill.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'kb-atomic-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

test('L1 withSyncFileLock：互斥执行、释放后可重取、陈旧锁可接管', () => {
  const dir = mk()
  const lock = join(dir, 'x.lock')
  const order = []
  withSyncFileLock(lock, () => { order.push('a') })
  withSyncFileLock(lock, () => { order.push('b') })
  assert.deepEqual(order, ['a', 'b'], '顺序执行两次均成功')
  assert.equal(existsSync(lock), false, '锁已释放')
  // 陈旧锁（mtime 2 分钟前）→ 接管
  writeFileSync(lock, 'deadpid:stale')
  const old = new Date(Date.now() - 120_000)
  utimesSync(lock, old, old)
  let ran = false
  withSyncFileLock(lock, () => { ran = true }, { staleMs: 60_000 })
  assert.equal(ran, true, '陈旧锁被接管执行')
  assert.equal(existsSync(lock), false, '接管者释放后无残留')
})

function requirementsText(titles) {
  return ['## 功能需求', ...titles.flatMap((t, i) => [`### FR-0${i + 1}: ${t}`, `- 必须实现${t}。`, ''])].join('\n')
}

test('I1 条目级幂等：重跑零新增；新增 FR 只补缺失，多域半写可自愈', () => {
  const base = mk()
  const changeDir = join(base, '.sillyspec', 'changes', '2026-11-30-fr-idem')
  const knowledgeRoot = join(base, '.sillyspec', 'knowledge')
  mkdirSync(changeDir, { recursive: true })
  mkdirSync(knowledgeRoot, { recursive: true })
  writeFileSync(join(changeDir, 'requirements.md'), requirementsText(['甲需求', '乙需求']))

  const r1 = indexRequirements({ changeDir, knowledgeRoot, headHash: 'h1' })
  assert.equal(r1.written.length, 2, `首次应写 2 条（实际 ${JSON.stringify(r1.written)}）`)

  const r2 = indexRequirements({ changeDir, knowledgeRoot, headHash: 'h1' })
  assert.equal(r2.written.length, 0, '重跑条目级幂等零新增')
  assert.ok(r2.skipped && r2.skipped.includes('条目级幂等'), `skipped 说明（实际 ${r2.skipped}）`)

  // 模拟半写自愈：再补第 3 条 → 只写缺失 1 条
  writeFileSync(join(changeDir, 'requirements.md'), requirementsText(['甲需求', '乙需求', '丙需求']))
  const r3 = indexRequirements({ changeDir, knowledgeRoot, headHash: 'h2' })
  assert.equal(r3.written.length, 1, `只补缺失 1 条（实际 ${JSON.stringify(r3.written)}）`)
})

test('A1 原子写源码契约：两模块域文件写入走 writeAtomicSync 且用同步锁', () => {
  const fr = readFileSync(join(ROOT, 'src/fr-index.js'), 'utf8')
  const dd = readFileSync(join(ROOT, 'src/decision-distill.js'), 'utf8')
  assert.ok(/writeAtomicSync\(join\(frDirPath/.test(fr), 'fr-index 域写原子')
  assert.ok(/withSyncFileLock\(join\(frDirPath/.test(fr), 'fr-index 套锁')
  assert.ok(!/writeFileSync\(join\(frDirPath/.test(fr), 'fr-index 无裸域写')
  assert.ok(/writeAtomicSync\(file, nextText\)|writeAtomicSync\(join\(decisionsDir/.test(dd), 'decision-distill 域写原子')
  assert.ok(/withSyncFileLock\(join\(knowledgeRoot, 'decisions'/.test(dd), 'decision-distill 套锁')
  assert.ok(!/writeFileSync\(indexPath/.test(dd), 'INDEX 写原子')
})

test('I2 蒸馏条目级幂等：同决策重跑零新增', () => {
  const base = mk()
  const changeDir = join(base, '2026-11-30-dec-idem')
  const knowledgeRoot = join(base, 'knowledge')
  mkdirSync(changeDir, { recursive: true })
  mkdirSync(knowledgeRoot, { recursive: true })
  writeFileSync(join(changeDir, 'decisions.md'), [
    '# 决策',
    '',
    '## D-001@v1 选型甲',
    '- type: architecture',
    '- status: confirmed',
    '- 模块域: [unmapped]',
    '- 答案: 采用甲方案',
    '',
  ].join('\n'))
  const r1 = distillIntoKnowledge(changeDir, knowledgeRoot, 'h1')
  assert.ok(Array.isArray(r1.written) && r1.written.length >= 1, `首次蒸馏有写入（实际 ${JSON.stringify(r1)}）`)
  const r2 = distillIntoKnowledge(changeDir, knowledgeRoot, 'h1')
  assert.equal(r2.written.length, 0, '同决策重跑零新增（幂等）')
})
