/**
 * 2026-12-03-file-guard-write-only 回归：乐观锁写前校验面收窄到 Write。
 *
 * 动机：dogfood 实证并行 Edit 同一文件连环被 stale-read 拦（Post(Edit₁) 落基线前 Pre(Edit₂)
 * 已跑），每次拦截都要重读整文件，一篇 design 来回写 7 次。Edit/MultiEdit 的 old_string
 * 须在当前盘面唯一匹配，自带「快照旧即失败」语义——写前不再校验；Write（整文件覆盖）
 * 保护面不降级（W2 用例语义）。
 *
 * 断言面（hook 子进程级 + 源码守卫）：
 *   Y1 读基线→他人改写→Edit exit 0 无拦截文案；同前提 Write 仍 exit 2
 *   Y2 同前提 MultiEdit exit 0
 *   Y3 Post(Edit) 推进基线后同文件 Write exit 0（recordWrite 语义不变）
 *   Y4 源码守卫：pre hook 乐观锁块条件仅 Write；file-guard.js 口径注释同源
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PRE_HOOK = join(ROOT, 'src', 'hooks', 'claude-pre-tool-use.cjs')
const POST_HOOK = join(ROOT, 'src', 'hooks', 'claude-post-tool-use.cjs')

const roots = []
function fixture(label) {
  const repoRoot = mkdtempSync(join(tmpdir(), `fg-write-only-${label}-`))
  roots.push(repoRoot)
  // findSpecRoot 要求 .sillyspec 与 .git 同目录（项目边界）
  mkdirSync(join(repoRoot, '.git'), { recursive: true })
  const specRoot = join(repoRoot, '.sillyspec')
  mkdirSync(join(specRoot, 'changes', 'c1'), { recursive: true })
  mkdirSync(join(specRoot, '.runtime', 'state'), { recursive: true })
  const doc = join(specRoot, 'changes', 'c1', 'design.md')
  writeFileSync(doc, 'v1\n')
  return { repoRoot, doc }
}
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function runHook(hook, payload, cwd) {
  const r = spawnSync(process.execPath, [hook], { input: JSON.stringify(payload), cwd, encoding: 'utf8', timeout: 20000 })
  return { status: r.status, stderr: String(r.stderr || '') }
}
const readVia = (repoRoot, doc, sid) => runHook(POST_HOOK, { session_id: sid, tool_name: 'Read', cwd: repoRoot, tool_input: { file_path: doc } }, repoRoot)
const BLOCK_MARKERS = ['请重读后再写', 'stale-read blocked']

test('Y1 读后被他人改写：Edit 放行（exit 0 零拦截文案）；同前提 Write 仍拦（exit 2）', () => {
  const { repoRoot, doc } = fixture('y1')
  const sid = 'y1-sid'
  assert.equal(readVia(repoRoot, doc, sid).status, 0, 'PostToolUse(Read) exit 0')
  writeFileSync(doc, 'written-by-other\n') // 他方改写：盘面 hash ≠ 本会话基线

  const edit = runHook(PRE_HOOK, { session_id: sid, tool_name: 'Edit', cwd: repoRoot, tool_input: { file_path: doc, old_string: 'v1', new_string: 'v2' } }, repoRoot)
  assert.equal(edit.status, 0, `Edit 写前放行 exit 0（实得 ${edit.status}，stderr：${edit.stderr.slice(0, 200)}）`)
  for (const m of BLOCK_MARKERS) assert.ok(!edit.stderr.includes(m), `Edit 路径 stderr 不含「${m}」`)

  const write = runHook(PRE_HOOK, { session_id: sid, tool_name: 'Write', cwd: repoRoot, tool_input: { file_path: doc, content: 'overwrite\n' } }, repoRoot)
  assert.equal(write.status, 2, `Write 写前仍拦 exit 2（实得 ${write.status}）`)
  assert.ok(write.stderr.includes('请重读后再写'), 'Write 拦截文案在场')
})

test('Y2 读后被他人改写：MultiEdit 放行（exit 0 零拦截文案）', () => {
  const { repoRoot, doc } = fixture('y2')
  const sid = 'y2-sid'
  assert.equal(readVia(repoRoot, doc, sid).status, 0)
  writeFileSync(doc, 'written-by-other\n')
  const r = runHook(PRE_HOOK, {
    session_id: sid, tool_name: 'MultiEdit', cwd: repoRoot,
    tool_input: { file_path: doc, edits: [{ old_string: 'v1', new_string: 'v2' }, { old_string: 'x', new_string: 'y' }] },
  }, repoRoot)
  assert.equal(r.status, 0, `MultiEdit 写前放行 exit 0（实得 ${r.status}）`)
  for (const m of BLOCK_MARKERS) assert.ok(!r.stderr.includes(m), `MultiEdit 路径 stderr 不含「${m}」`)
})

test('Y3 Post(Edit) 写后推进基线不变：Edit 落盘→重记→同文件 Write 放行', () => {
  const { repoRoot, doc } = fixture('y3')
  const sid = 'y3-sid'
  assert.equal(readVia(repoRoot, doc, sid).status, 0)
  writeFileSync(doc, 'v2-after-edit\n') // 模拟 Edit 工具落盘
  // 若 Post 未跑，Write 必被拦（基线仍是 v1）——先钉这一半，证明后一半放行确由重记带来
  const before = runHook(PRE_HOOK, { session_id: sid, tool_name: 'Write', cwd: repoRoot, tool_input: { file_path: doc, content: 'x' } }, repoRoot)
  assert.equal(before.status, 2, 'Post(Edit) 未跑前 Write 按旧基线拦（保护在）')
  const post = runHook(POST_HOOK, { session_id: sid, tool_name: 'Edit', cwd: repoRoot, tool_input: { file_path: doc, old_string: 'v1', new_string: 'v2-after-edit' } }, repoRoot)
  assert.equal(post.status, 0, 'PostToolUse(Edit) 恒 exit 0')
  const after = runHook(PRE_HOOK, { session_id: sid, tool_name: 'Write', cwd: repoRoot, tool_input: { file_path: doc, content: 'x' } }, repoRoot)
  assert.equal(after.status, 0, `写后基线推进 → 同文件 Write 放行（实得 ${after.status}）`)
})

test('Y4 源码守卫：pre hook 乐观锁块仅 Write；file-guard.js 口径注释同源', () => {
  const pre = readFileSync(PRE_HOOK, 'utf8')
  assert.ok(pre.includes("if (mappedTool === 'Write' && opts.filePath) {"), '乐观锁块条件仅 mappedTool === \'Write\'')
  assert.ok(!pre.includes("mappedTool === 'Write' || mappedTool === 'Edit'"), '不残留 Write||Edit||MultiEdit 三查旧口径')
  const fg = readFileSync(join(ROOT, 'src', 'file-guard.js'), 'utf8')
  assert.ok(fg.includes('写前只校验 Write'), 'file-guard.js 口径段写明「写前只校验 Write」')
  assert.ok(!fg.includes('PreToolUse(Write|Edit|MultiEdit) 消费'), 'checkBeforeWrite JSDoc 不残留旧消费面口径')
})
