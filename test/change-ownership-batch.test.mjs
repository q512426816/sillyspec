/**
 * change-ownership 批量读取等价性 + git 调用次数回归（2026-12-24-change-ownership-batch-git）。
 * T01 全量 diff 切分 vs 逐文件 diff 文本等价；T02 cat-file batch vs git show 逐字节；
 * T03 hash-object / ls-files 批量 vs 逐文件；T04 git 调用次数不随脏文件数线性增长；T05 归属语义与 digest。
 * fixture 含：修改 / 新增 / 删除 / staged rename / 已提交 rename / 二进制 / 空格·中文·引号路径 / CRLF /
 * untracked / staged+unstaged 混合。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
delete process.env.CLAUDE_CODE_SESSION_ID
delete process.env.SILLYSPEC_SESSION_ID
const repoRoot = join(here, '..')
const co = await import(pathToFileURL(join(repoRoot, 'src', 'change-ownership.js')).href)
const { safeGit, parseGitStatusZ } = await import(pathToFileURL(join(repoRoot, 'src', 'git-helper.js')).href)

const tmpRoots = []
function mk(prefix) { const d = mkdtempSync(join(tmpdir(), prefix)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

/** fixture 侧 git（spawnSync；带与 safeGit 同款的 quotepath 配置，保证路径输出形态一致）。 */
function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', '-C', cwd, ...args], { encoding: opts.encoding ?? 'utf8', ...(opts.input === undefined ? {} : { input: opts.input }) })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr}`)
  return r.stdout
}

const lines30 = () => Array.from({ length: 30 }, (_, i) => `l${i + 1}`)
const replaceLine = (lines, no, text) => { const out = [...lines]; out[no - 1] = text; return out }
const text = (lines) => lines.join('\n') + '\n'
/** 末尾换行规范化：全量切分的中间段无尾随换行、末段有，逐文件调用恒有——比较前统一剥。 */
const normTail = (s) => String(s == null ? '' : s).replace(/\n+$/, '')

/**
 * 富形态 fixture 仓。返回 { cwd, specBase, base, head }。
 * 已提交侧（base..head）：修改 a.js；rename ren/old.js→ren/new.js；新增 new-c.js；删除 del.txt；修改 bin.dat。
 * 工作区侧：unstaged 修改 b.js / 中文.js / it's #1.js / crlf.js；staged 修改 staged-mod.js；staged rename
 *   "old name.js"→"new name.js"；staged 删除 sdel.txt；staged 新增 bin2.dat 后再改（混合）；mix.js staged+unstaged 混合；
 *   untracked u.js。
 */
function makeRichRepo(prefix = 'co-batch-') {
  const cwd = mk(prefix)
  git(cwd, ['init', '-q'])
  git(cwd, ['config', 'user.email', 't@t.local'])
  git(cwd, ['config', 'user.name', 't'])
  git(cwd, ['config', 'commit.gpgsign', 'false'])
  git(cwd, ['config', 'core.autocrlf', 'false'])
  mkdirSync(join(cwd, 'src'))
  mkdirSync(join(cwd, 'src', 'b')) // 路径含 " b/" 子串——头行对称切分不得被误导
  mkdirSync(join(cwd, 'ren'))
  writeFileSync(join(cwd, 'src', 'a.js'), text(lines30()))
  writeFileSync(join(cwd, 'src', 'b', 'x.js'), 'x1\nx2\nx3\n')
  writeFileSync(join(cwd, 'src', 'b.js'), 'b1\nb2\nb3\n')
  writeFileSync(join(cwd, 'src', 'del.txt'), 'd1\nd2\n')
  writeFileSync(join(cwd, 'src', 'sdel.txt'), 's1\ns2\n')
  writeFileSync(join(cwd, 'src', 'staged-mod.js'), 'm1\nm2\nm3\n')
  writeFileSync(join(cwd, 'src', 'mix.js'), 'x1\nx2\nx3\nx4\n')
  writeFileSync(join(cwd, 'src', 'old name.js'), 'sp1\nsp2\n')
  writeFileSync(join(cwd, 'src', '中文.js'), 'c1\nc2\nc3\n')
  writeFileSync(join(cwd, 'src', "it's #1.js"), 'q1\nq2\nq3\n')
  writeFileSync(join(cwd, 'src', 'crlf.js'), 'r1\r\nr2\r\nr3\r\n')
  writeFileSync(join(cwd, 'bin.dat'), Buffer.from([0, 1, 2, 3, 255, 254, 0, 10]))
  writeFileSync(join(cwd, 'ren', 'old.js'), 'o1\no2\no3\n')
  git(cwd, ['add', '.'])
  git(cwd, ['commit', '-q', '-m', 'base'])
  const base = git(cwd, ['rev-parse', 'HEAD']).trim()
  // 已提交侧
  writeFileSync(join(cwd, 'src', 'a.js'), text(replaceLine(lines30(), 2, 'committed-edit')))
  writeFileSync(join(cwd, 'src', 'new-c.js'), 'n1\nn2\n')
  writeFileSync(join(cwd, 'bin.dat'), Buffer.from([9, 8, 7, 0, 1, 2]))
  git(cwd, ['mv', 'ren/old.js', 'ren/new.js'])
  git(cwd, ['add', '--', 'src/a.js', 'src/new-c.js', 'bin.dat'])
  git(cwd, ['rm', '-q', '--', 'src/del.txt'])
  git(cwd, ['commit', '-q', '-m', 'committed side'])
  const head = git(cwd, ['rev-parse', 'HEAD']).trim()
  // 工作区侧
  writeFileSync(join(cwd, 'src', 'b.js'), 'b1\nB2-unstaged\nb3\n')
  writeFileSync(join(cwd, 'src', '中文.js'), 'c1\nc2-改\nc3\n')
  writeFileSync(join(cwd, 'src', "it's #1.js"), 'q1\nq2-改\nq3\n')
  writeFileSync(join(cwd, 'src', 'crlf.js'), 'r1\r\nR2-unstaged\r\nr3\r\n')
  writeFileSync(join(cwd, 'src', 'b', 'x.js'), 'x1\nX2-unstaged\nx3\n')
  writeFileSync(join(cwd, 'src', 'staged-mod.js'), 'm1\nM2-staged\nm3\n')
  git(cwd, ['add', '--', 'src/staged-mod.js'])
  git(cwd, ['mv', 'src/old name.js', 'src/new name.js'])
  git(cwd, ['rm', '-q', '--', 'src/sdel.txt'])
  writeFileSync(join(cwd, 'bin2.dat'), Buffer.from([1, 2, 3]))
  git(cwd, ['add', '--', 'bin2.dat'])
  writeFileSync(join(cwd, 'bin2.dat'), Buffer.from([1, 2, 3, 4, 5]))
  writeFileSync(join(cwd, 'src', 'mix.js'), 'x1\nX2-staged\nx3\nx4\n')
  git(cwd, ['add', '--', 'src/mix.js'])
  writeFileSync(join(cwd, 'src', 'mix.js'), 'x1\nX2-staged\nx3\nX4-unstaged\n')
  mkdirSync(join(cwd, 'untracked'))
  writeFileSync(join(cwd, 'untracked', 'u.js'), 'u1\nu2\n')
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  return { cwd, specBase, base, head }
}

test('T01：splitUnifiedDiffByFile 全量切分与逐文件 diff 文本等价', () => {
  const r = makeRichRepo('co-batch-t01-')
  const cases = [
    { label: '已提交侧 -M base..HEAD', fullArgs: ['diff', '-U0', '--no-color', '-M', `${r.base}..HEAD`], perFile: (p, orig) => ['diff', '-U0', '--no-color', '-M', `${r.base}..HEAD`, '--', ...(orig ? [orig, p] : [p])] },
    { label: '暂存侧 --cached HEAD', fullArgs: ['diff', '--cached', '-U0', '--no-color', '--no-renames', 'HEAD'], perFile: (p) => ['diff', '--cached', '-U0', '--no-color', 'HEAD', '--', p] },
    { label: '未暂存侧', fullArgs: ['diff', '-U0', '--no-color', '--no-renames'], perFile: (p) => ['diff', '-U0', '--no-color', '--', p] },
  ]
  const committedFiles = git(r.cwd, ['diff', '--name-status', '-z', '-M', `${r.base}..HEAD`]).split('\0').filter(Boolean)
  const committedPaths = []
  for (let i = 0; i < committedFiles.length; i++) {
    const st = committedFiles[i]
    if (st[0] === 'R' || st[0] === 'C') { committedPaths.push({ path: committedFiles[i + 2], orig: committedFiles[i + 1] }); i += 2 }
    else { committedPaths.push({ path: committedFiles[i + 1], orig: null }); i += 1 }
  }
  const statusPaths = parseGitStatusZ(git(r.cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all']))
    .map((s) => ({ path: s.path, orig: s.orig }))
  for (const c of cases) {
    const full = safeGit(r.cwd, c.fullArgs, { trim: false }).value
    assert.ok(typeof full === 'string', `${c.label}：全量 diff 应成功`)
    const map = co.splitUnifiedDiffByFile(full)
    const paths = c.label.startsWith('已提交') ? committedPaths : statusPaths
    let compared = 0
    const compare = (path, perFileArgs) => {
      const perFile = safeGit(r.cwd, perFileArgs, { trim: false }).value
      const seg = map.get(path)
      if (perFile === '' || perFile === null) { assert.equal(seg, undefined, `${c.label}：逐文件无 diff 的 ${path} 不应有段`); return }
      assert.ok(seg != null, `${c.label}：切分应含 ${path}（keys=${[...map.keys()].join(',')}）`)
      assert.equal(normTail(seg), normTail(perFile), `${c.label}：${path} 段文本应与逐文件 diff 一致`)
      compared++
    }
    for (const { path, orig } of paths) {
      compare(path, c.perFile(path, orig))
      // 工作区侧 rename 的旧名在 --no-renames 下是独立删除段，与逐文件单路径口径一致
      if (!c.label.startsWith('已提交') && orig) compare(orig, c.perFile(orig, null))
    }
    assert.ok(compared >= 5, `${c.label}：应至少比较 5 个有 diff 的文件（实际 ${compared}）`)
  }
  // 空输入 / 非 diff 输入 → 空 Map
  assert.equal(co.splitUnifiedDiffByFile('').size, 0)
  assert.equal(co.splitUnifiedDiffByFile(null).size, 0)
  assert.equal(co.splitUnifiedDiffByFile('random text\nno header\n').size, 0)
})

test('T01b：diff.mnemonicPrefix / noprefix 用户配置下切分键仍正确（显式 a/ b/ 前缀口径）', () => {
  const r = makeRichRepo('co-batch-t01b-')
  // 模拟实现口径：显式前缀覆盖用户配置
  const full = safeGit(r.cwd, ['diff', '--cached', '-U0', '--no-color', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', 'HEAD'], { trim: false }).value
  const map = co.splitUnifiedDiffByFile(full)
  for (const p of ['src/staged-mod.js', 'src/new name.js', 'src/sdel.txt', 'bin2.dat', 'src/mix.js']) {
    assert.ok(map.has(p), `staged 面（显式前缀）切分应含 ${p}`)
  }
  // --no-renames 下 staged rename 拆为两段：旧名独立删除段 + 新名全新增段（与逐文件单路径口径一致）
  const oldSeg = map.get('src/old name.js')
  assert.ok(oldSeg != null && /^deleted file mode/m.test(oldSeg), '旧名应为独立删除段')
  const newSeg = map.get('src/new name.js')
  assert.ok(newSeg != null && !/^rename from/m.test(newSeg) && /^new file mode/m.test(newSeg), '新名应为全新增段（无 rename 头）')
})

test('T01c：core.quotepath=true 带引号头行反转义 + 含 " b/" 子串路径对称切分 + 含空格路径 ---/+++ 行尾 tab', () => {
  const r = makeRichRepo('co-batch-t01c-')
  // 带引号形态（quotepath=true 时非 ASCII 整段八进制转义，头行与 ---/+++ 行均带引号）：切分键应还原为原始 UTF-8 路径
  const quotedFull = safeGit(r.cwd, ['-c', 'core.quotepath=true', 'diff', '-U0', '--no-color', '--no-renames'], { trim: false }).value
  assert.ok(/"b\/[^"]*\\[0-7]{3}/.test(quotedFull), '前置：quotepath=true 下中文路径头行应为带引号八进制转义形态')
  const quotedMap = co.splitUnifiedDiffByFile(quotedFull)
  const plainFull = safeGit(r.cwd, ['diff', '-U0', '--no-color', '--no-renames'], { trim: false }).value
  const plainMap = co.splitUnifiedDiffByFile(plainFull)
  assert.ok(quotedMap.has('src/中文.js'), '带引号头行反转义后键应为 src/中文.js')
  const body = (s) => { const i = s.indexOf('@@'); return i === -1 ? '' : normTail(s.slice(i)) }
  assert.equal(body(quotedMap.get('src/中文.js')), body(plainMap.get('src/中文.js')), 'quotepath 两形态切出的 hunk 体应一致（仅头行/---/+++ 行形态不同）')
  // 含 " b/" 子串路径：头行无引号形态按对称切分
  const seg = plainMap.get('src/b/x.js')
  assert.ok(seg != null, '含 " b/" 子串的路径应作为独立键切出')
  assert.equal(normTail(seg), normTail(safeGit(r.cwd, ['diff', '-U0', '--no-color', '--', 'src/b/x.js'], { trim: false }).value))
  // 含空格路径（git 在 ---/+++ 行尾追加 tab）：staged rename 新名段
  const stagedMap = co.splitUnifiedDiffByFile(safeGit(r.cwd, ['diff', '--cached', '-U0', '--no-color', '--no-renames', 'HEAD'], { trim: false }).value)
  const spSeg = stagedMap.get('src/new name.js')
  assert.ok(spSeg != null, '含空格路径应作为独立键切出')
  assert.equal(normTail(spSeg), normTail(safeGit(r.cwd, ['diff', '--cached', '-U0', '--no-color', 'HEAD', '--', 'src/new name.js'], { trim: false }).value))
})

/** 独立通道的逐文件期望值（spawnSync，不经 safeGit）。 */
function rawGit(cwd, args, encoding = 'utf8') {
  return spawnSync('git', ['-C', cwd, ...args], { encoding })
}

test('T02：readCatFileBatch 与 git show 逐字节一致、missing 为 null；readCatFileShaBatch 与 rev-parse 一致', () => {
  const r = makeRichRepo('co-batch-t02-')
  const refs = [
    `HEAD:src/a.js`, `${r.base}:src/a.js`, `HEAD:bin.dat`, `${r.base}:ren/old.js`, `HEAD:ren/new.js`,
    `HEAD:nope.js`, `HEAD:src/中文.js`, `${r.base}:src/old name.js`, `:src/staged-mod.js`, `:src/new name.js`,
    `HEAD:src/a.js`, // 重复 → 去重
  ]
  const { ok, map } = co.readCatFileBatch(r.cwd, refs)
  assert.equal(ok, true, '整批应成功')
  assert.equal(map.size, 10, '重复 ref 应去重')
  for (const ref of [...new Set(refs)]) {
    const got = map.get(ref)
    const expect = rawGit(r.cwd, ['show', ref], 'buffer')
    if (expect.status !== 0) { assert.equal(got, null, `${ref}：show 失败时批量应为 null`); continue }
    assert.ok(Buffer.isBuffer(got), `${ref}：应为 Buffer`)
    assert.equal(Buffer.compare(got, expect.stdout), 0, `${ref}：应与 show 逐字节一致`)
  }
  assert.equal(map.get('HEAD:nope.js'), null)
  assert.equal(map.get('HEAD:bin.dat').length, 6, '二进制内容无损（6 字节）')
  assert.equal(map.get(`HEAD:src/中文.js`).toString('utf8'), 'c1\nc2\nc3\n', '基线版本内容')
  // sha 批量（替代逐文件 rev-parse HEAD:path）
  const shaRefs = ['HEAD:src/a.js', 'HEAD:bin.dat', 'HEAD:nope.js', ':src/staged-mod.js', `HEAD:src/old name.js`]
  const sha = co.readCatFileShaBatch(r.cwd, shaRefs)
  assert.equal(sha.ok, true)
  for (const ref of shaRefs) {
    const rp = rawGit(r.cwd, ['rev-parse', ref])
    assert.equal(sha.map.get(ref), rp.status === 0 ? rp.stdout.trim() : null, `${ref}：sha 应与 rev-parse 一致`)
  }
  // 边界：空输入 ok；含换行 ref 整批不可用（调用方回退逐文件）
  assert.equal(co.readCatFileBatch(r.cwd, []).map.size, 0)
  assert.equal(co.readCatFileBatch(r.cwd, ['HEAD:a\nb']).ok, false)
  assert.equal(co.readCatFileShaBatch(r.cwd, ['HEAD:a\nb']).ok, false)
  // 整批失败防护：非 git 目录 → ok=false
  const notRepo = mk('co-batch-t02-norepo-')
  assert.equal(co.readCatFileBatch(notRepo, ['HEAD:x']).ok, false)
  assert.equal(co.readCatFileShaBatch(notRepo, ['HEAD:x']).ok, false)
})
