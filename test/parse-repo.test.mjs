/**
 * parse-repo.test.mjs — task-02 跨仓 frontmatter 字段解析 + local.yaml repos 段 parser
 *
 * 覆盖 design §7.2（task 卡 frontmatter 协议扩展）+ §7.3（local.yaml repos schema）：
 *   - parseRepo(content)         → string|null（缺省=null，由调用方按 main 处理）
 *   - parseBaseCommit(content)   → string|null
 *   - parseHeadCommit(content)   → string|null
 *   - parseRepoRegistry(yaml)    → Map<repoKey, absolutePath>（无 repos 段 → 空 Map）
 *
 * 向后兼容：既有 task 卡（无 repo: / base_commit / head_commit）三函数均返 null。
 * local.yaml 无 repos: 段（单仓 change）parseRepoRegistry 返空 Map。
 *
 * 解析复用 parseTaskContracts 同源 js-yaml frontmatter 提取模式（见 plan-postcheck.js:114）。
 */
import { parseRepo, parseBaseCommit, parseHeadCommit, parseRepoRegistry, parseRepoWorktreePlacements, parseRepoRegistryWithDiagnostics } from '../src/stages/plan-postcheck.js'

let total = 0, failed = 0
function assert(cond, msg) {
  total++
  if (!cond) { failed++; console.log(`  ❌ FAIL: ${msg}`) }
  else console.log(`  ✅ PASS: ${msg}`)
}
function eq(actual, expected, msg) {
  total++
  const ok = actual === expected || (actual === null && expected === null)
  if (!ok) { failed++; console.log(`  ❌ FAIL: ${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`) }
  else console.log(`  ✅ PASS: ${msg}`)
}

// ─────────────────────────────────────────────────────────────
// parseRepo
// ─────────────────────────────────────────────────────────────
console.log('=== parseRepo ===\n')

// 1. 跨仓 task 显式声明 repo
console.log('--- 场景 1：显式 repo: sillyspec ---')
{
  const content = [
    '---',
    'id: task-03',
    'title: 跨仓改 sillyspec',
    'repo: sillyspec',
    'allowed_paths:',
    '  - src/task-review.js',
    'goal: 改 sillyspec',
    '---',
    '',
  ].join('\n')
  eq(parseRepo(content), 'sillyspec', '解析 repo: sillyspec')
}

// 2. 旧 task 卡无 repo 字段 → null（向后兼容，调用方视 main）
console.log('\n--- 场景 2：旧 task 卡无 repo: → null（向后兼容）---')
{
  const content = [
    '---',
    'id: task-01',
    'title: 单仓 task',
    'allowed_paths:',
    '  - src/app.js',
    'goal: 改主仓',
    '---',
    '',
  ].join('\n')
  eq(parseRepo(content), null, '无 repo 字段返 null（向后兼容，调用方视 main）')
}

// 3. repo 字段带引号
console.log('\n--- 场景 3：repo: "sillyspec"（带引号）---')
{
  const content = [
    '---',
    'id: task-03',
    'repo: "sillyspec"',
    'goal: x',
    '---',
    '',
  ].join('\n')
  eq(parseRepo(content), 'sillyspec', '带引号 repo 去引号')
}

// 4. 无 frontmatter → null
console.log('\n--- 场景 4：无 frontmatter → null ---')
{
  eq(parseRepo('正文无 frontmatter'), null, '无 frontmatter 返 null')
}

// 5. repo: 为空 → null（视为缺省）
console.log('\n--- 场景 5：repo: 空值 → null ---')
{
  const content = [
    '---',
    'id: task-03',
    'repo:',
    'goal: x',
    '---',
    '',
  ].join('\n')
  eq(parseRepo(content), null, 'repo: 空值返 null')
}

// ─────────────────────────────────────────────────────────────
// parseBaseCommit / parseHeadCommit
// ─────────────────────────────────────────────────────────────
console.log('\n=== parseBaseCommit / parseHeadCommit ===\n')

// 6. 双锡点字段存在
console.log('--- 场景 6：base_commit + head_commit 均存在 ---')
{
  const content = [
    '---',
    'id: task-03',
    'repo: sillyspec',
    'base_commit: abc123def4567890abcdef1234567890abcdef12',
    'head_commit: fedcba0987654321fedcba0987654321fedcba09',
    'goal: x',
    '---',
    '',
  ].join('\n')
  eq(parseBaseCommit(content), 'abc123def4567890abcdef1234567890abcdef12', '解析 base_commit')
  eq(parseHeadCommit(content), 'fedcba0987654321fedcba0987654321fedcba09', '解析 head_commit')
}

// 7. 旧 task 卡无 base/head → null（向后兼容）
console.log('\n--- 场景 7：旧 task 卡无 base/head → null（向后兼容）---')
{
  const content = [
    '---',
    'id: task-01',
    'allowed_paths:',
    '  - src/app.js',
    'goal: x',
    '---',
    '',
  ].join('\n')
  eq(parseBaseCommit(content), null, '无 base_commit 返 null')
  eq(parseHeadCommit(content), null, '无 head_commit 返 null')
}

// 8. 仅有 base（派发后回收前中间态）
console.log('\n--- 场景 8：仅 base_commit（head 未回收）→ head=null ---')
{
  const content = [
    '---',
    'id: task-03',
    'repo: sillyspec',
    'base_commit: aaa111',
    'goal: x',
    '---',
    '',
  ].join('\n')
  eq(parseBaseCommit(content), 'aaa111', '仅 base 存在')
  eq(parseHeadCommit(content), null, 'head 未落盘 → null')
}

// 9. 带引号
console.log('\n--- 场景 9：base_commit 带引号 ---')
{
  const content = [
    '---',
    'id: task-03',
    "base_commit: 'abc123'",
    'goal: x',
    '---',
    '',
  ].join('\n')
  eq(parseBaseCommit(content), 'abc123', '带引号 base_commit 去引号')
}

// ─────────────────────────────────────────────────────────────
// parseRepoRegistry（local.yaml repos: 段）
// ─────────────────────────────────────────────────────────────
console.log('\n=== parseRepoRegistry ===\n')

// 10. 标准 repos 段
console.log('--- 场景 10：local.yaml 含 repos: 段 ---')
{
  const yaml = [
    'modules:',
    '  backend: { path: "backend/" }',
    'repos:',
    '  sillyspec: C:/Users/qinyi/IdeaProjects/sillyspec',
    '  frontend: D:/code/myapp',
    '',
  ].join('\n')
  const reg = parseRepoRegistry(yaml)
  assert(reg instanceof Map, '返回 Map')
  eq(reg.size, 2, '两个 repo 条目')
  eq(reg.get('sillyspec'), 'C:/Users/qinyi/IdeaProjects/sillyspec', 'sillyspec 路径')
  eq(reg.get('frontend'), 'D:/code/myapp', 'frontend 路径')
}

// 11. 无 repos 段（单仓 change）→ 空 Map
console.log('\n--- 场景 11：local.yaml 无 repos: 段 → 空 Map（向后兼容）---')
{
  const yaml = [
    'modules:',
    '  backend: { path: "backend/" }',
    '',
  ].join('\n')
  const reg = parseRepoRegistry(yaml)
  assert(reg instanceof Map, '返回 Map')
  eq(reg.size, 0, '无 repos 段 → 空 Map')
}

// 12. 空 yaml / null → 空 Map
console.log('\n--- 场景 12：空 / null yaml → 空 Map ---')
{
  assert(parseRepoRegistry('') instanceof Map && parseRepoRegistry('').size === 0, '空字符串 → 空 Map')
  assert(parseRepoRegistry(null) instanceof Map && parseRepoRegistry(null).size === 0, 'null → 空 Map')
  assert(parseRepoRegistry(undefined) instanceof Map && parseRepoRegistry(undefined).size === 0, 'undefined → 空 Map')
}

// 13. repos 段在文件末尾后紧跟非缩进顶层 key（终止边界）
console.log('\n--- 场景 13：repos 段后跟新顶层 key 正确终止 ---')
{
  const yaml = [
    'repos:',
    '  sillyspec: C:/sillyspec',
    'other_section:',
    '  foo: bar',
    '',
  ].join('\n')
  const reg = parseRepoRegistry(yaml)
  eq(reg.size, 1, '只读 repos 段，新顶层 key 终止')
  eq(reg.get('sillyspec'), 'C:/sillyspec', 'sillyspec 路径')
}

// 14. repos 段为空（repos: 下无条目）→ 空 Map
console.log('\n--- 场景 14：repos: 段为空 → 空 Map ---')
{
  const yaml = [
    'repos:',
    'modules:',
    '  backend: { path: "backend/" }',
    '',
  ].join('\n')
  const reg = parseRepoRegistry(yaml)
  eq(reg.size, 0, '空 repos 段 → 空 Map')
}

// 15. 路径带反斜杠（Windows 绝对路径）+ 末尾注释
console.log('\n--- 场景 15：Windows 反斜杠路径 + 行内注释 ---')
{
  const yaml = [
    'repos:',
    '  sillyspec: C:\\Users\\qinyi\\IdeaProjects\\sillyspec',
    '  # 这是注释行，应跳过',
    '',
  ].join('\n')
  const reg = parseRepoRegistry(yaml)
  eq(reg.size, 1, '注释行不计入')
  eq(reg.get('sillyspec'), 'C:\\Users\\qinyi\\IdeaProjects\\sillyspec', 'Windows 反斜杠路径保留')
}

// 16. 对象条目双形态（块式 + inline）——registry 值恒取 path，'path'/'worktree' 键名不污染 Map
console.log('\n--- 场景 16：对象条目块式 + inline（repo-inline-worktree-placement）---')
{
  const yaml = [
    'repos:',
    '  plain: /mnt/e/plain',
    '  block:',
    '    path: /mnt/e/block-repo',
    '    worktree: /mnt/e/wt-block',
    '  inline: {path: /mnt/e/inline-repo, worktree: /mnt/e/wt-inline}',
    '  quoted:',
    '    path: "/mnt/e/quoted"   # 尾注释',
    'other:',
    '  x: 1',
  ].join('\n')
  const reg = parseRepoRegistry(yaml)
  eq(reg.size, 4, `registry 四条目（无 path/worktree 键名污染）: ${JSON.stringify([...reg])}`)
  eq(reg.get('plain'), '/mnt/e/plain', '字符串条目零回归')
  eq(reg.get('block'), '/mnt/e/block-repo', '块式对象取 path')
  eq(reg.get('inline'), '/mnt/e/inline-repo', 'inline 对象取 path')
  eq(reg.get('quoted'), '/mnt/e/quoted', '块式带引号+尾注释清洗')
  eq(reg.get('path'), undefined, "'path' 键名不入 Map")
  eq(reg.get('worktree'), undefined, "'worktree' 键名不入 Map")

  const pl = parseRepoWorktreePlacements(yaml)
  eq(pl.size, 2, `placements 只收对象条目: ${JSON.stringify([...pl])}`)
  eq(pl.get('block'), '/mnt/e/wt-block', '块式 worktree 子键')
  eq(pl.get('inline'), '/mnt/e/wt-inline', 'inline worktree 子键')
  eq(pl.get('plain'), undefined, '字符串条目无落位语义')
}

// 17. 块式对象后随下一条目（子块消费边界）
console.log('\n--- 场景 17：块式条目后紧跟下一条目 ---')
{
  const yaml = [
    'repos:',
    '  a:',
    '    path: /repo-a',
    '  b: /repo-b',
    '  c:',
    '    worktree: /wt-c',
  ].join('\n')
  const reg = parseRepoRegistry(yaml)
  eq(reg.get('a'), '/repo-a', '块式 a 取 path')
  eq(reg.get('b'), '/repo-b', '块式后的字符串条目 b 正常')
  eq(reg.get('c'), undefined, '块式 c 无 path 不入 registry')
  eq(reg.size, 2, `registry 恰两条: ${JSON.stringify([...reg])}`)
}

// ─────────────────────────────────────────────────────────────
// parseRepoRegistryWithDiagnostics（2026-12-14-runtime-capability-facts FR-01）
// 同源诊断：复用同一解析过程输出诊断，原 Map 接口/条目顺序/重复键行为不变。
// ─────────────────────────────────────────────────────────────
console.log('\n=== parseRepoRegistryWithDiagnostics（同源诊断，A 包 FR-01）===\n')

// 18. 与旧接口同源：registry 与 parseRepoRegistry 逐项一致（含顺序），section 标 present
console.log('--- 场景 18：诊断结果的 registry 与旧 Map 逐项同源 ---')
{
  const yaml = [
    'repos:',
    '  zeta: /mnt/e/zeta',
    '  alpha: /mnt/e/alpha',
    '  block:',
    '    path: /mnt/e/block-repo',
    '    worktree: /mnt/e/wt-block',
    '  inline: {path: /mnt/e/inline-repo, worktree: /mnt/e/wt-inline}',
    'other:',
    '  x: 1',
  ].join('\n')
  const d = parseRepoRegistryWithDiagnostics(yaml)
  const legacy = parseRepoRegistry(yaml)
  assert(d.registry instanceof Map, 'registry 仍为 Map')
  eq(d.section, 'present', '段头在场 → section=present')
  eq(JSON.stringify([...d.registry]), JSON.stringify([...legacy]), 'registry 条目与顺序同旧 Map（同源）')
  eq(d.diagnostics.length, 0, `无异常 → 零诊断: ${JSON.stringify(d.diagnostics)}`)
  assert(d.registry.get('alpha') !== undefined && d.registry.get('zeta') === '/mnt/e/zeta', '旧值逐项保留')
}

// 19. 段头三分：缺失 / 可确认空段 / 可疑段头——均不改旧 Map（空 Map）
console.log('\n--- 场景 19：段头三态（缺失 / 空段 / 可疑段头）---')
{
  const missing = parseRepoRegistryWithDiagnostics(['modules:', '  backend: { path: "backend/" }', ''].join('\n'))
  eq(missing.section, 'missing', '无 repos 段头 → section=missing')
  eq(missing.diagnostics.length, 1, '缺失 → 恰一条诊断')
  eq(missing.diagnostics[0].reason, 'section-missing', 'reason=section-missing')
  assert(missing.diagnostics[0].line === null || missing.diagnostics[0].line === undefined, '缺失无行号')

  const empty = parseRepoRegistryWithDiagnostics(['repos:', 'modules:', '  backend: { path: "backend/" }', ''].join('\n'))
  eq(empty.section, 'present', '段头在场 → section=present')
  eq(empty.diagnostics.length, 1, `空段 → 恰一条诊断: ${JSON.stringify(empty.diagnostics)}`)
  eq(empty.diagnostics[0].reason, 'section-empty', 'reason=section-empty')
  eq(empty.diagnostics[0].line, 1, '诊断带逻辑行号（段头行）')

  const blank = parseRepoRegistryWithDiagnostics('') // 空文本与 null 同口径
  eq(blank.section, 'missing', '空文本 → section=missing')
  eq(blank.diagnostics[0].reason, 'section-missing', '空文本 → section-missing（与无段头同口径）')

  const suspicious = parseRepoRegistryWithDiagnostics(['repos :', '  a: /x', ''].join('\n'))
  eq(suspicious.section, 'suspicious', 'repos 冒号前带空格 → section=suspicious')
  eq(suspicious.diagnostics[0].reason, 'section-suspicious-header', 'reason=section-suspicious-header')
  eq(suspicious.diagnostics[0].line, 1, '可疑段头行号')
  eq(suspicious.registry.size, 0, '可疑段头 → 旧口径空 Map（不改旧行为）')

  const inlineMap = parseRepoRegistryWithDiagnostics('repos: {a: /x, b: /y}\n')
  eq(inlineMap.section, 'suspicious', 'repos: {inline map} 不被识别 → suspicious')
  eq(inlineMap.diagnostics.filter((x) => x.reason === 'section-suspicious-header').length, 1, 'inline map 段头记一条可疑')
}

// 20. 条目级异常：重复键 / 缺路径 / 不支持的值 / 嵌套可疑 / 无法解释行——有效项保留
console.log('\n--- 场景 20：条目级异常混合，有效项保留 ---')
{
  const yaml = [
    'repos:',
    '  good: /mnt/e/good',
    '  dup: /mnt/e/dup-first',
    '  dup: /mnt/e/dup-second',
    '  nopath:',
    '    worktree: /mnt/e/wt-only',
    '  badval: {half-inline',
    '  deep:',
    '    path: /mnt/e/deep',
    '      nested: /mnt/e/should-not-matter',
    '  "quoted key": /mnt/e/quoted',
    'other:',
    '  x: 1',
  ].join('\n')
  const d = parseRepoRegistryWithDiagnostics(yaml)
  const legacy = parseRepoRegistry(yaml)
  eq(JSON.stringify([...d.registry]), JSON.stringify([...legacy]), '混合异常下 registry 仍与旧 Map 同源（不修正旧行为）')
  eq(d.registry.get('good'), '/mnt/e/good', '无歧义有效项保留')
  const reasons = d.diagnostics.map((x) => x.reason)
  assert(reasons.includes('entry-duplicate-key'), `重复键记诊断: ${JSON.stringify(reasons)}`)
  const dupDiag = d.diagnostics.find((x) => x.reason === 'entry-duplicate-key')
  eq(dupDiag.key, 'dup', '重复键诊断带 key')
  eq(dupDiag.line, 4, '重复键诊断行号指向第二次出现')
  assert(reasons.includes('entry-missing-path'), `缺路径记诊断: ${JSON.stringify(reasons)}`)
  const nopathDiag = d.diagnostics.find((x) => x.reason === 'entry-missing-path')
  eq(nopathDiag.key, 'nopath', '缺路径诊断带 key')
  assert(reasons.includes('entry-value-unsupported'), `不支持值记诊断: ${JSON.stringify(reasons)}`)
  const badDiag = d.diagnostics.find((x) => x.reason === 'entry-value-unsupported')
  eq(badDiag.key, 'badval', '不支持值诊断带 key')
  assert(reasons.includes('entry-nested-suspicious'), `可疑嵌套记诊断: ${JSON.stringify(reasons)}`)
  assert(reasons.includes('entry-unparsed-line'), `无法解释行记诊断: ${JSON.stringify(reasons)}`)
  const unparsed = d.diagnostics.find((x) => x.reason === 'entry-unparsed-line')
  eq(unparsed.line, 11, '无法解释行行号')
  // 诊断不带原文：序列化后不得出现任何路径值或原始行文本
  const serialized = JSON.stringify(d.diagnostics)
  assert(!serialized.includes('/mnt/e/'), `诊断不带原文路径: ${serialized}`)
  assert(!serialized.includes('quoted'), `诊断不带原始 key 文本（非法 key 不回显）: ${serialized}`)
}

// 21. worktree 子键解析同源不受影响（ placements 取 .registry 不改行为）
console.log('\n--- 场景 21：worktree 子键解析零回归 ---')
{
  const yaml = [
    'repos:',
    '  block:',
    '    path: /mnt/e/block-repo',
    '    worktree: /mnt/e/wt-block',
    '  inline: {path: /mnt/e/inline-repo, worktree: /mnt/e/wt-inline}',
    '  plain: /mnt/e/plain',
  ].join('\n')
  const legacyPl = parseRepoWorktreePlacements(yaml)
  assert(legacyPl instanceof Map, 'placements 仍返回 Map')
  eq(legacyPl.size, 2, `placements 条目数不变: ${JSON.stringify([...legacyPl])}`)
  eq(legacyPl.get('block'), '/mnt/e/wt-block', '块式 worktree 子键不变')
  eq(legacyPl.get('inline'), '/mnt/e/wt-inline', 'inline worktree 子键不变')
  // 同一内核：诊断接口在 subkey='path' 下不产出与 worktree 相关的伪诊断
  const d = parseRepoRegistryWithDiagnostics(yaml)
  eq(d.diagnostics.length, 0, `合法对象条目零诊断: ${JSON.stringify(d.diagnostics)}`)
  eq(d.registry.size, 3, '三形态条目全部入 registry')
}

// 22. 更多边缘诊断：repos: {} / repos: [] / CRLF 混合异常 / 重复键不改变旧 Map 覆写优先级 / 块式重复 path
console.log('\n--- 场景 22：显式空表 {} / []、CRLF 混合、重复键优先级、块式异常 ---')
{
  const explicitEmpty = parseRepoRegistryWithDiagnostics('repos: {}\n')
  eq(explicitEmpty.section, 'present', 'repos: {} 识别为显式空表（非未知）')
  eq(explicitEmpty.registry.size, 0, 'repos: {} 旧 Map 为空')
  eq(explicitEmpty.diagnostics.length, 1, `repos: {} 仅一条 section-empty 诊断: ${JSON.stringify(explicitEmpty.diagnostics)}`)
  eq(explicitEmpty.diagnostics[0].reason, 'section-empty', 'repos: {} → section-empty')

  const explicitList = parseRepoRegistryWithDiagnostics('repos: []\n')
  eq(explicitList.section, 'suspicious', 'repos: [] 非映射类型 → suspicious')
  eq(explicitList.diagnostics[0].reason, 'section-suspicious-header', 'repos: [] → section-suspicious-header')

  const crlf = 'repos:\r\n  first: /a\r\n  first: /b\r\n  ok: "/c" # 注释\r\n'
  const crlfDiag = parseRepoRegistryWithDiagnostics(crlf)
  const crlfLegacy = parseRepoRegistry(crlf)
  eq(JSON.stringify([...crlfDiag.registry]), JSON.stringify([...crlfLegacy]), 'CRLF 下 registry 同旧 Map')
  eq(crlfDiag.registry.get('first'), '/b', '重复键保持原后写覆盖语义')
  eq(crlfDiag.registry.get('ok'), '/c', 'CRLF 带引号尾注释有效项正常')
  eq(crlfDiag.diagnostics.length, 1, 'CRLF 重复键恰记一条诊断')
  eq(crlfDiag.diagnostics[0].reason, 'entry-duplicate-key', 'CRLF 重复键原因码')
  eq(crlfDiag.diagnostics[0].line, 3, 'CRLF 行号准确')

  const dupInline = parseRepoRegistryWithDiagnostics('repos:\n  a: /first\n  a:\n    path: /second\n')
  eq(dupInline.registry.get('a'), '/first', '块式后续重复键保持原 !reg.has(key) 语义不覆盖')
  eq(dupInline.diagnostics.some((x) => x.reason === 'entry-duplicate-key' && x.key === 'a'), true, '标量+块式重复键记 entry-duplicate-key')

  const badInlinePair = parseRepoRegistryWithDiagnostics('repos:\n  bad: {path: /ok, stray}\n')
  eq(badInlinePair.diagnostics.some((x) => x.reason === 'entry-value-unsupported' && x.key === 'bad'), true, 'inline 对象残缺片段记 entry-value-unsupported')

  const emptyBlock = parseRepoRegistryWithDiagnostics('repos:\n  orphan:\n  valid: /ok\n')
  eq(emptyBlock.registry.get('valid'), '/ok', '空块后紧跟有效项仍保留')
  eq(emptyBlock.diagnostics.some((x) => x.reason === 'entry-missing-path' && x.key === 'orphan'), true, '空块记 entry-missing-path')
}

console.log('\n==================================================')
console.log(`✅ 通过: ${total - failed}  ❌ 失败: ${failed}`)
console.log('==================================================')
if (failed > 0) process.exit(1)
