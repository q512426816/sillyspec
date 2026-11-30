/**
 * 2026-11-30-apply-batch-git 回归：apply 链逐文件 git 改批量后的产出等价性。
 *
 * 覆盖（FR-01~FR-04）：
 *  ① batchCatFileContent 与逐文件 git show 等价（文本/中文与空格路径/二进制字节）
 *  ② batchCatFileContent：missing ref → null；空列表 → 空 Map；整批失败（非 git 目录）→ 全 null
 *  ③ writeApplyManifest 批量指纹路径（staged 命中 / miss→readFile approx 回退 / 删除面跳过）
 *     ——经 batchStageBlobSha256 直测（该工具既有测试外的 staged/miss 两态锚定）
 *  ④ checkoutFilesBatched：多文件一次恢复（内容等价）；坏 pathspec 混入 → 其余仍恢复 + errors 聚合
 *  ⑤ dirtyPathsBatched：dirty/untracked/rename/干净四态归因与逐文件 status 等价
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, readFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { batchCatFileContent, batchStageBlobSha256, git } from '../src/git-helper.js'
import { checkoutFilesBatched, dirtyPathsBatched } from '../src/worktree-apply.js'

const tmpRoots = []
function mkTmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  tmpRoots.push(d)
  return d
}
function cleanup() {
  for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }) } catch { /* Windows 句柄 */ } }
}
function gx(dir, args, opts = {}) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
}

/** 造仓：base commit + 指定文件集（含中文/空格路径与二进制） */
function makeRepo() {
  const d = mkTmp('bgp-')
  gx(d, ['init', '-q'])
  gx(d, ['config', 'user.email', 't@t'])
  gx(d, ['config', 'user.name', 't'])
  mkdirSync(join(d, 'dir with space'), { recursive: true })
  writeFileSync(join(d, 'plain.txt'), 'line1\nline2\n')
  writeFileSync(join(d, 'dir with space', '中文 文件.md'), '# 中文内容\n## 第二节\n')
  writeFileSync(join(d, 'bin.dat'), Buffer.from([0x00, 0x01, 0xff, 0xfe, 0x0a, 0x00, 0x42]))
  gx(d, ['add', '.'])
  gx(d, ['commit', '-qm', 'chore: base'])
  const sha = gx(d, ['rev-parse', 'HEAD']).trim()
  return { d, sha }
}

test('① batchCatFileContent 与逐文件 git show 字节等价（文本/中文空格路径/二进制）', () => {
  const { d, sha } = makeRepo()
  const files = ['plain.txt', 'dir with space/中文 文件.md', 'bin.dat']
  const refs = files.map((f) => `${sha}:${f}`)
  const m = batchCatFileContent(d, refs)
  for (let i = 0; i < files.length; i++) {
    const expected = gx(d, ['show', `${sha}:${files[i]}`]) // buffer 版由 git() 等价产出
    const expectedBuf = execFileSync('git', ['show', `${sha}:${files[i]}`], { cwd: d, maxBuffer: 1024 * 1024 })
    assert.ok(Buffer.isBuffer(m.get(refs[i])), `${files[i]} 应返回 Buffer`)
    assert.ok(m.get(refs[i]).equals(Buffer.from(expectedBuf)), `${files[i]} 内容字节不等价`)
    assert.ok(typeof expected === 'string')
  }
})

test('② batchCatFileContent：missing→null；空列表→空 Map；非 git 目录→全 null', () => {
  const { d, sha } = makeRepo()
  const m = batchCatFileContent(d, [`${sha}:plain.txt`, `${sha}:no/such/file.txt`])
  assert.ok(m.get(`${sha}:plain.txt`) != null, '存在的文件非 null')
  assert.equal(m.get(`${sha}:no/such/file.txt`), null, 'missing ref → null')
  assert.equal(batchCatFileContent(d, []).size, 0, '空列表 → 空 Map')
  const nonRepo = mkTmp('bgp-norepo-')
  const m2 = batchCatFileContent(nonRepo, [`${sha}:plain.txt`])
  // 空 Map（整批 catch）的 get 为 undefined——与 null 同为「查表 miss」，生产侧统一 `== null` 宽松判定
  assert.ok(m2.get(`${sha}:plain.txt`) == null, '整批失败 → 查表 miss（fail-soft 同向）')
})

test('③ batchStageBlobSha256：staged 命中与 miss 两态（manifest 批量指纹的判定源）', () => {
  const { d } = makeRepo()
  writeFileSync(join(d, 'new-staged.txt'), 'staged content\n')
  writeFileSync(join(d, 'new-unstaged.txt'), 'unstaged content\n')
  gx(d, ['add', 'new-staged.txt'])
  const m = batchStageBlobSha256(d, ['plain.txt', 'new-staged.txt', 'new-unstaged.txt', 'gone.txt'])
  // plain.txt 在 base commit 已暂存态（HEAD 即 index）——命中；new-staged 已 add——命中；
  // new-unstaged 未 add——miss(null)；gone 不存在——miss(null)
  assert.ok(typeof m.get('plain.txt') === 'string' && m.get('plain.txt').length === 64, 'plain.txt staged 命中')
  assert.ok(typeof m.get('new-staged.txt') === 'string', '已 add 文件命中')
  assert.equal(m.get('new-unstaged.txt'), null, '未 add 文件 miss → approx 回退源')
  assert.equal(m.get('gone.txt'), null, '不存在文件 miss')
})

test('④ checkoutFilesBatched：多文件恢复内容等价；坏 pathspec 混入回退聚合', () => {
  const { d, sha } = makeRepo()
  // 弄脏三个文件（其一为 HEAD 中不存在的「坏 pathspec」模拟：tracked 文件名单里混入已删路径）
  writeFileSync(join(d, 'plain.txt'), 'dirty version\n')
  writeFileSync(join(d, 'dir with space', '中文 文件.md'), '# 脏版\n')
  const files = ['plain.txt', 'dir with space/中文 文件.md', 'no/such/tracked.txt']
  const r = checkoutFilesBatched(d, 'HEAD', files)
  // 两个合法文件恢复为 HEAD 内容（autocrlf 环境检出为 CRLF——归一比较，等价目标是
  // 「与 HEAD 检出一致」而非行尾字节形态）
  const norm = (s) => s.replace(/\r\n/g, '\n')
  assert.equal(norm(readFileSync(join(d, 'plain.txt'), 'utf8')), 'line1\nline2\n', 'plain.txt 恢复 HEAD 内容')
  assert.equal(norm(readFileSync(join(d, 'dir with space', '中文 文件.md'), 'utf8')), '# 中文内容\n## 第二节\n', '中文空格路径恢复')
  // 坏 pathspec 聚合进 errors；合法文件在 ok
  assert.ok(r.ok.includes('plain.txt') && r.ok.includes('dir with space/中文 文件.md'), '合法文件进 ok')
  assert.ok(!r.ok.includes('no/such/tracked.txt'), '坏 pathspec 不进 ok')
  assert.equal(r.errors.length, 1, '坏 pathspec 错误聚合')
  assert.ok(r.errors[0].includes('no/such/tracked.txt'), '错误点名坏 pathspec')
})

test('⑤ dirtyPathsBatched：dirty/untracked/rename/干净四态归因与逐文件等价', () => {
  const { d, sha } = makeRepo()
  // dirty：改 tracked；untracked：新文件；rename：git mv；干净：不动
  writeFileSync(join(d, 'plain.txt'), 'dirty\n')
  writeFileSync(join(d, 'untracked-new.txt'), 'new\n')
  gx(d, ['mv', 'bin.dat', 'bin-renamed.dat'])
  const probe = ['plain.txt', 'dir with space/中文 文件.md', 'bin.dat', 'untracked-new.txt']
  const dirty = dirtyPathsBatched(d, probe)
  // 与逐文件 status --porcelain -- <f> 判定等价
  for (const f of probe) {
    const perFile = String(gx(d, ['status', '--porcelain', '--', f]) || '').trim() // -c core.quotepath=false
    const expectDirty = perFile !== ''
    assert.equal(dirty.has(f), expectDirty, `${f} 归因（批量=${dirty.has(f)} 逐文件=${expectDirty}）`)
  }
})

process.on('exit', cleanup)
