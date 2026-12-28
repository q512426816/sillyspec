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
  writeFileSync(join(cwd, 'bin2.dat'), Buffer.from([1, 0, 3])) // 含 NUL → git 判二进制
  git(cwd, ['add', '--', 'bin2.dat'])
  writeFileSync(join(cwd, 'bin2.dat'), Buffer.from([1, 0, 3, 4, 5]))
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

test('T03：hashObjectsBatch 与逐文件 hash-object 一致（含 clean filter / 缺失 → null）；lsFilesStageBatch 与逐文件 ls-files -s 首行一致（分块 / unmerged 取 stage 1）', () => {
  const r = makeRichRepo('co-batch-t03-')
  // clean filter 场景：.gitattributes 把 *.lf.js 规范为 LF——hash-object 对工作区 CRLF 文件应用 filter 后得 index 口径 blob
  writeFileSync(join(r.cwd, '.gitattributes'), '*.lf.js text eol=lf\n')
  writeFileSync(join(r.cwd, 'src', 'k.lf.js'), 'k1\r\nk2\r\n')
  const paths = [
    'src/a.js', 'src/b.js', 'src/中文.js', "src/it's #1.js", 'src/new name.js', 'bin2.dat', 'untracked/u.js', 'src/k.lf.js',
    'src/sdel.txt', // staged 删除：工作区不存在 → null（与逐文件 hash-object 失败同向）
    'src/nope.js', // 从未存在 → null
    'src/a.js', // 重复 → 去重
  ]
  const h = co.hashObjectsBatch(r.cwd, paths)
  assert.equal(h.ok, true)
  assert.equal(h.map.size, 10, '重复路径应去重')
  for (const p of [...new Set(paths)]) {
    const one = safeGit(r.cwd, ['hash-object', '--', p]).value
    assert.equal(h.map.get(p), one || null, `${p}：应与逐文件 hash-object 一致`)
  }
  assert.equal(h.map.get('src/sdel.txt'), null)
  assert.equal(h.map.get('src/nope.js'), null)
  // clean filter 生效证据：工作区 CRLF 文件的 blob == LF 规范内容的 blob
  const lfBlob = safeGit(r.cwd, ['hash-object', '--stdin'], { input: 'k1\nk2\n' }).value
  assert.equal(h.map.get('src/k.lf.js'), lfBlob, 'hash-object --stdin-paths 应与命令行同款应用 .gitattributes filter')
  // ls-files 批量：index blob sha 与逐文件首行一致
  git(r.cwd, ['add', '--', 'src/k.lf.js', '.gitattributes'])
  const lsPaths = ['src/a.js', 'src/staged-mod.js', 'src/new name.js', "src/it's #1.js", 'bin2.dat', 'src/k.lf.js', 'untracked/u.js', 'src/sdel.txt', 'src/old name.js', 'src/nope.js']
  const ls = co.lsFilesStageBatch(r.cwd, lsPaths)
  assert.equal(ls.ok, true)
  for (const p of lsPaths) {
    const one = safeGit(r.cwd, ['ls-files', '-s', '--', p]).value
    const m = one ? /^(\d+) ([0-9a-f]+) (\d+)\t/.exec(one) : null
    assert.equal(ls.map.get(p), m ? m[2] : null, `${p}：index blob 应与逐文件 ls-files 首行一致`)
  }
  assert.equal(ls.map.get('untracked/u.js'), null)
  assert.equal(ls.map.get('src/sdel.txt'), null)
  // 分块：70 个 staged 文件（chunk 64）全部正确
  mkdirSync(join(r.cwd, 'many'))
  const many = []
  for (let i = 0; i < 70; i++) { const p = `many/f${i}.js`; writeFileSync(join(r.cwd, 'many', `f${i}.js`), `v${i}\n`); many.push(p) }
  git(r.cwd, ['add', '--', 'many'])
  const manyLs = co.lsFilesStageBatch(r.cwd, many)
  assert.equal(manyLs.ok, true)
  for (const p of many) {
    const one = safeGit(r.cwd, ['ls-files', '-s', '--', p]).value
    assert.equal(manyLs.map.get(p), /^(\d+) ([0-9a-f]+) (\d+)\t/.exec(one)[2])
  }
  assert.equal(manyLs.map.size, 70)
  // unmerged：merge 冲突文件 ls-files 多 stage 行 → 取首行（stage 1），与逐文件正则首行一致
  const m = mk('co-batch-t03-merge-')
  git(m, ['init', '-q']); git(m, ['config', 'user.email', 't@t.local']); git(m, ['config', 'user.name', 't'])
  writeFileSync(join(m, 'c.js'), 'a\nb\nc\n'); git(m, ['add', '.']); git(m, ['commit', '-qm', 'base'])
  git(m, ['checkout', '-q', '-b', 'side'])
  writeFileSync(join(m, 'c.js'), 'a\nSIDE\nc\n'); git(m, ['commit', '-qam', 'side'])
  git(m, ['checkout', '-q', 'master'])
  writeFileSync(join(m, 'c.js'), 'a\nMAIN\nc\n'); git(m, ['commit', '-qam', 'main'])
  const merge = spawnSync('git', ['-C', m, 'merge', 'side'], { encoding: 'utf8' })
  assert.notEqual(merge.status, 0, '前置：应产生合并冲突')
  const un = co.lsFilesStageBatch(m, ['c.js'])
  assert.equal(un.ok, true)
  const one = safeGit(m, ['ls-files', '-s', '--', 'c.js']).value
  assert.equal(un.map.get('c.js'), /^(\d+) ([0-9a-f]+) (\d+)\t/.exec(one)[2], 'unmerged 多 stage 应取首行（stage 1）')
  assert.equal(/^[0-7]{6} [0-9a-f]+ 1\t/.test(one), true, '前置：首行为 stage 1')
  // 边界：空输入 ok；含换行路径整批不可用；非 git 目录 ok=false
  assert.equal(co.hashObjectsBatch(r.cwd, []).map.size, 0)
  assert.equal(co.lsFilesStageBatch(r.cwd, []).map.size, 0)
  assert.equal(co.hashObjectsBatch(r.cwd, ['a\nb']).ok, false)
  assert.equal(co.lsFilesStageBatch(r.cwd, ['a\nb']).ok, false)
  const notRepo = mk('co-batch-t03-norepo-')
  writeFileSync(join(notRepo, 'x.js'), 'x\n')
  // hash-object 不需要仓库即可计算（逐文件口径在仓外同样成功）——批量须与之一致；ls-files 需要仓库 → 整批不可用
  assert.equal(co.hashObjectsBatch(notRepo, ['x.js']).ok, true)
  assert.equal(co.hashObjectsBatch(notRepo, ['x.js']).map.get('x.js'), safeGit(notRepo, ['hash-object', '--', 'x.js']).value)
  assert.equal(co.lsFilesStageBatch(notRepo, ['x.js']).ok, false)
})

/** 简单仓 + N 个脏文件（staged / unstaged / untracked 轮转）+ 登记变更（baseline=base）。 */
function makeDirtyRepo(prefix, n) {
  const cwd = mk(prefix)
  git(cwd, ['init', '-q'])
  git(cwd, ['config', 'user.email', 't@t.local'])
  git(cwd, ['config', 'user.name', 't'])
  git(cwd, ['config', 'commit.gpgsign', 'false'])
  mkdirSync(join(cwd, 'd'))
  for (let i = 0; i < n; i++) writeFileSync(join(cwd, 'd', `f${i}.js`), `v${i}\n`)
  git(cwd, ['add', '.'])
  git(cwd, ['commit', '-qm', 'base'])
  const base = git(cwd, ['rev-parse', 'HEAD']).trim()
  for (let i = 0; i < n; i++) {
    const p = `d/f${i}.js`
    const kind = i % 3
    if (kind === 0) { writeFileSync(join(cwd, p), `V${i}-staged\n`); git(cwd, ['add', '--', p]) }
    else if (kind === 1) writeFileSync(join(cwd, p), `V${i}-unstaged\n`)
    else writeFileSync(join(cwd, 'd', `u${i}.js`), `u${i}\n`) // untracked
  }
  const specBase = join(cwd, '.sillyspec')
  const dir = join(specBase, 'changes', '2026-12-19-own-change')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${base}\n`)
  return { cwd, specBase, base }
}

/** 统计一次调用期间 git-helper 经 execFileSync 发起的 git 子进程数（syncBuiltinESMExports 更新 live binding）。 */
async function countGitCalls(fn) {
  const cp = (await import('node:child_process')).default
  const { syncBuiltinESMExports } = await import('node:module')
  const orig = cp.execFileSync
  let n = 0
  cp.execFileSync = (...args) => { n++; return orig(...args) }
  syncBuiltinESMExports()
  try { await fn(); return n } finally { cp.execFileSync = orig; syncBuiltinESMExports() }
}

test('T04：git 调用次数不随脏文件数线性增长（40 文件 vs 8 文件差 ≤ 6；70 文件仅多 1 次 ls-files 分块）', async () => {
  const run = (r) => countGitCalls(() => co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: '2026-12-19-own-change', sessionId: 's1' }))
  const r8 = makeDirtyRepo('co-batch-t04-8-', 8)
  const r40 = makeDirtyRepo('co-batch-t04-40-', 40)
  const r70 = makeDirtyRepo('co-batch-t04-70-', 70)
  const c8 = await run(r8)
  const c40 = await run(r40)
  const c70 = await run(r70)
  assert.ok(c8 >= 8, `前置：计数应生效（8 文件实际 ${c8}）`)
  assert.ok(c40 <= c8 + 6, `40 文件（${c40}）相比 8 文件（${c8}）调用次数应只差常数`)
  assert.ok(c70 <= c8 + 6 + 1, `70 文件（${c70}）仅应多 1 次 ls-files 分块（≤64/块）`)
  assert.ok(c40 < 60, `40 文件调用次数应远低于逐文件口径（约 5×N），实际 ${c40}`)
})

test('T05：批量化快照归属语义不变——三侧 hunk/staged 标记/blob 指纹与独立 git 一致，digest 稳定', async () => {
  const r = makeRichRepo('co-batch-t05-')
  const dir = join(r.specBase, 'changes', '2026-12-19-own-change')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${r.base}\n`)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: '2026-12-19-own-change', sessionId: 's1' })
  assert.equal(snap.legacyFallback, false)
  assert.equal(snap.baseline, r.base)
  assert.equal(snap.head, r.head)
  const entry = (p) => { const f = snap.files.find((x) => x.path === p); assert.ok(f, `快照应含 ${p}`); return f }
  const sides = (f) => f.hunks.map((h) => h.side)
  const addedN = (h) => h.anchors.filter((a) => a.change === 'added').length
  const removedN = (h) => h.anchors.filter((a) => a.change === 'removed').length
  // 已提交侧：修改（1 committed hunk）/ 删除（1 hunk 全 removed）/ rename（无 hunk → file-level）/ 新增（1 hunk 全 added）/ 二进制（file-level degraded）
  assert.deepEqual(sides(entry('src/a.js')), ['committed'])
  const del = entry('src/del.txt'); assert.equal(del.hunks.length, 1); assert.equal(addedN(del.hunks[0]), 0); assert.ok(removedN(del.hunks[0]) > 0)
  assert.equal(entry('ren/new.js').renamedFrom, 'ren/old.js')
  const nc = entry('src/new-c.js'); assert.equal(nc.hunks.length, 1); assert.equal(removedN(nc.hunks[0]), 0)
  const bin = entry('bin.dat'); assert.ok(bin.degraded && bin.degradedReasons.includes('file-level'), '二进制已提交变更应 file-level 降级')
  // 工作区侧：混合 staged+unstaged / 纯 unstaged / 纯 staged / staged rename 新旧名 / untracked / 二进制 staged+unstaged
  assert.deepEqual(sides(entry('src/mix.js')), ['staged', 'unstaged'])
  assert.deepEqual(sides(entry('src/b.js')), ['unstaged'])
  assert.deepEqual(sides(entry('src/staged-mod.js')), ['staged'])
  const rnNew = entry('src/new name.js'); assert.deepEqual(sides(rnNew), ['staged']); assert.equal(rnNew.renamedFrom, 'src/old name.js'); assert.equal(rnNew.staged, true)
  // status 的 rename 为单条（新名 + orig）：旧名不单独入快照（既有口径）；新名 staged hunk 为全新增（--no-renames 全量段与逐文件单路径一致）
  assert.equal(snap.files.find((x) => x.path === 'src/old name.js'), undefined)
  assert.equal(removedN(rnNew.hunks[0]), 0); assert.equal(addedN(rnNew.hunks[0]), 2)
  const sd = entry('src/sdel.txt'); assert.deepEqual(sides(sd), ['staged']); assert.equal(addedN(sd.hunks[0]), 0)
  const un = entry('untracked/u.js'); assert.deepEqual(sides(un), ['unstaged']); assert.equal(un.staged, false)
  // 2026-12-28-ownership-snapshot-slim：非声明面 untracked 行锚点省略（hunk 元数据保留）
  assert.equal(addedN(un.hunks[0]), 0); assert.equal(un.hunks[0].anchorsOmitted, true); assert.equal(un.hunks[0].patchHash.length, 64)
  assert.deepEqual(sides(entry("src/it's #1.js")), ['unstaged'])
  assert.deepEqual(sides(entry('src/b/x.js')), ['unstaged'])
  const b2 = entry('bin2.dat'); assert.equal(b2.hunks.length, 0, '二进制（staged 新增 + 工作区再改）无 hunk'); assert.ok(b2.degraded && b2.degradedReasons.includes('file-level'), '二进制工作区侧应 file-level 降级')
  assert.equal(b2.blobs === undefined, true) // blobs 在归并阶段并入 snapshot 后删除（既有口径）
  // blob 指纹与独立 git 口径一致（index=ls-files 首行、worktree=hash-object、HEAD=rev-parse）
  for (const p of ['src/mix.js', 'src/b.js', 'src/new name.js', 'untracked/u.js', 'bin2.dat', 'src/a.js']) {
    const ls = safeGit(r.cwd, ['ls-files', '-s', '--', p]).value
    assert.equal(snap.snapshot.index[p], ls ? /^(\d+) ([0-9a-f]+) (\d+)\t/.exec(ls)[2] : null, `${p} index blob`)
    const ho = safeGit(r.cwd, ['hash-object', '--', p]).value
    assert.equal(snap.snapshot.worktree[p], ho || null, `${p} worktree blob`)
  }
  // hunk 范围与锚点行号：与 git diff -U0 的 hunk 头一致（staged mix.js：-2,1 +2,1；unstaged：-4 +4）
  const mixHunks = entry('src/mix.js').hunks
  assert.deepEqual(mixHunks[0].oldRange, [2, 1]); assert.deepEqual(mixHunks[0].newRange, [2, 1])
  assert.equal(addedN(mixHunks[0]), 1); assert.equal(removedN(mixHunks[0]), 1)
  assert.deepEqual(mixHunks[1].oldRange, [4, 1]); assert.deepEqual(mixHunks[1].newRange, [4, 1]); assert.equal(addedN(mixHunks[1]), 1); assert.equal(removedN(mixHunks[1]), 1)
  // 锚点行号取新文本坐标（added=新侧行号，removed=旧侧行号）与逐文件口径同构
  assert.equal(mixHunks[0].anchors.find((a) => a.change === 'added').lineNo, 2)
  assert.equal(mixHunks[0].anchors.find((a) => a.change === 'removed').lineNo, 2)
  // digest 稳定 + 可用面
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: '2026-12-19-own-change', sessionId: 's1' })
  assert.equal(snap2.digest, snap.digest)
  assert.match(snap.digest, /^[0-9a-f]{64}$/)
  assert.deepEqual(co.dirtyGapEntries(snap).ambiguous.filter((p) => !p.startsWith('.sillyspec/')).sort(), snap.files.filter((f) => f.working && !f.path.startsWith('.sillyspec/')).map((f) => f.path).sort())
})
