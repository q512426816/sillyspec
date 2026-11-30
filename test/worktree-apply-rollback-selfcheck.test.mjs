/**
 * 2026-11-30-worktree-apply-rollback-selfcheck 回归：回滚完整性自证必须真实执行。
 *
 * 旧实现引用未声明 patchFiles → ReferenceError 被状态探测 catch 吞掉 → 自证与二次还原整段
 * 死代码：回滚后残留文件以未提交变更形态阻断后续 apply，措辞却称「已回滚」。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execSync } from 'node:child_process'
import { rollbackApply } from '../src/worktree-apply.js'

const roots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function initRepo() {
  const dir = mk('wt-rollback-')
  execSync('git init -q', { cwd: dir })
  execSync('git config user.email t@t', { cwd: dir })
  execSync('git config user.name t', { cwd: dir })
  writeFileSync(join(dir, 'a.txt'), 'base\n')
  execSync('git add a.txt && git commit -qm init', { cwd: dir })
  return dir
}

test('R1 正常回滚：tracked 还原 + new 删除 + leftovers 空', () => {
  const repo = initRepo()
  writeFileSync(join(repo, 'a.txt'), 'conflicted\n')
  writeFileSync(join(repo, 'new.txt'), 'created by apply\n')
  const r = rollbackApply(repo, ['a.txt'], ['new.txt'], '')
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8').replace(/\r\n/g, '\n'), 'base\n', 'tracked 文件恢复 HEAD 内容（EOL 归一）')
  assert.ok(!existsSync(join(repo, 'new.txt')), 'apply 新建文件被删除')
  assert.deepEqual(r.leftovers, [], '无残留')
})

test('R2 残留自证：删除失败 → leftovers 非空且 error 记录（旧实现恒空）', () => {
  const repo = initRepo()
  // 故意把「新建文件」做成目录：unlink 必失败 → 回滚后 patch 面仍有残留
  mkdirSync(join(repo, 'leftoverdir'), { recursive: true })
  writeFileSync(join(repo, 'leftoverdir', 'x.txt'), 'x')
  const r = rollbackApply(repo, [], ['leftoverdir'], '')
  assert.ok(Array.isArray(r.leftovers) && r.leftovers.length > 0,
    `自证应发现残留（实际 leftovers=${JSON.stringify(r.leftovers)}）`)
  assert.ok(typeof r.error === 'string' && /delete|二次还原/.test(r.error), `error 记录失败原因（实际 ${r.error}）`)
})
