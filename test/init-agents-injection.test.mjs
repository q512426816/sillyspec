/**
 * init 注入 Agent 指引（全量方案 2026-10-10-init-full-injection：完整模板是唯一注入源，
 * 任何状态都写全文；版本感知幂等三态四分支 + 旧小段迁移）
 * + CLAUDE.md（@AGENTS.md 指针）。直接单测导出的注入器，无需走 cmdInit 重依赖。
 * GEMINI.md/INSTRUCTIONS.md 专属注入面 2026-10-19 下线（gemini/opencode 统一落 AGENTS.md，
 * CLI 层行为见 init-tool-multi Test 5），本套件只留 AGENTS.md/CLAUDE.md 注入器用例。
 */
import { injectAgentsInstructions, injectClaudePointer, getVersion } from '../src/init.js'
import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync, readdirSync } from 'fs'
import { join } from 'path'
import os from 'os'

let passed = 0
let failed = 0
const failures = []
function assert(condition, msg) {
  if (!condition) { failed++; failures.push(msg); console.log(`  ❌ FAIL: ${msg}`) }
  else { passed++; console.log(`  ✅ PASS: ${msg}`) }
}

const VER = getVersion()
const OLDV = '0.0.0-test' // 保证异于当前版本
const REPO_ROOT = join(import.meta.dirname, '..')
// v≤3.32.3 旧小段注入产物（AGENTS.md 追加态受管块 / injectInstructions 写入内容）
const LEGACY_SMALL = `# My Project\n\n自己的规范说明。\n\n## SillySpec — 规范驱动开发\n\n在执行开发任务时，遵循以下规范：\n\n### 代码规范\n- 写代码前先读取 \`.sillyspec/docs/<project>/scan/CONVENTIONS.md\`（代码风格）和 \`.sillyspec/docs/<project>/scan/ARCHITECTURE.md\`（架构）\n- 调用已有方法前，用 grep 确认方法存在，不许编造\n- 遵循 \`.sillyspec/docs/<project>/scan/CONVENTIONS.md\` 中的代码风格\n\n### 工作流程\n- 读取 sillyspec.db 确认当前阶段（使用 \`sillyspec progress show\`）\n- 各阶段产出文件位于 \`.sillyspec/changes/<变更名>/\` 下\n`

function makeTempProject() {
  const root = join(os.tmpdir(), `sillyspec-agents-init-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  mkdirSync(root, { recursive: true })
  return root
}

// 捕获 console.error（升级提示走 stderr）
function withConsoleErrorSpy(fn) {
  const calls = []
  const orig = console.error
  console.error = (...args) => calls.push(args.join(' '))
  try { fn() } finally { console.error = orig }
  return calls
}

console.log('=== init AGENTS.md 注入（三态四分支 + 旧段迁移）+ CLAUDE.md 指针 ===\n')

// ── Case 1: 无文件 → 写完整模板 ──
console.log('--- Case 1: AGENTS.md 无文件 → 写完整模板 + 顶部版本注释 ---')
{
  const root = makeTempProject()
  injectAgentsInstructions(root)
  const p = join(root, 'AGENTS.md')
  assert(existsSync(p), 'AGENTS.md 已生成')
  assert(!existsSync(join(root, 'CLAUDE.md')), '内容注入器不写 CLAUDE.md（指针由 injectClaudePointer 负责）')
  const content = readFileSync(p, 'utf8')
  assert(content.startsWith(`<!-- SillySpec v${VER} — `), '顶部版本注释')
  assert(content.includes('# Agent 指引'), '含模板标题（跨工具通用）')
  assert(content.includes('改代码前说明依据'), '含核心规则（依据先行）')
  // 模板合规：不含个人/dogfood/multi-agent 内容（承 2026-08-02 方案 FR-05）
  assert(!content.includes('爸爸~爸爸~'), '不含 爸爸~爸爸~')
  assert(!content.includes('multi-agent-platform'), '不含 multi-agent-platform')
  assert(!content.includes('文件生命周期文档同步'), '不含文件生命周期段')
  assert(!content.includes('提示词文档同步'), '不含提示词同步段')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 2: 已存在无标记 → 追加完整受管段 ──
console.log('\n--- Case 2: AGENTS.md 已存在无标记 → 追加完整受管段，原文保留 ---')
{
  const root = makeTempProject()
  const original = `# My Project\n\n自定义内容。\n`
  writeFileSync(join(root, 'AGENTS.md'), original)
  injectAgentsInstructions(root)
  const content = readFileSync(join(root, 'AGENTS.md'), 'utf8')
  assert(content.startsWith('# My Project'), '原文保留在前')
  assert(content.includes('自定义内容'), '原文内容字节保留')
  assert(content.includes(`<!-- SillySpec v${VER} START`), '追加态块开始标记')
  assert(content.includes('<!-- SillySpec END -->'), '追加态块结束标记')
  assert(content.includes('# Agent 指引'), '受管块含完整模板标题（全量注入）')
  assert(content.includes('改代码前说明依据'), '受管块含核心规则（完整模板全文）')
  assert(!content.includes('## SillySpec — 规范驱动开发'), '不再注入旧小段标题')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 3: 同版本标记 → 跳过（幂等，不写）──
console.log('\n--- Case 3: AGENTS.md 同版本标记 → 不改写（内容 + mtime 不变）---')
{
  const root = makeTempProject()
  injectAgentsInstructions(root) // 首次写完整态
  const p = join(root, 'AGENTS.md')
  const before = readFileSync(p, 'utf8')
  const beforeMtime = statSync(p).mtimeMs
  injectAgentsInstructions(root) // 同版本重跑
  const after = readFileSync(p, 'utf8')
  const afterMtime = statSync(p).mtimeMs
  assert(after === before, '同版本重跑内容不变')
  assert(afterMtime === beforeMtime, '同版本重跑 mtime 不变（未写文件）')
  assert(after.includes(`<!-- SillySpec v${VER}`), '版本标记仍存在')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 4a: 异版本追加态 → 块刷新（块外内容保留）──
console.log('\n--- Case 4a: AGENTS.md 异版本追加态 → 受管块刷新，块外内容保留 ---')
{
  const root = makeTempProject()
  const head = `# My Project\n自定义头部\n`
  const tail = `\n尾部自定义\n`
  const oldBlock = `<!-- SillySpec v${OLDV} START — 旧 -->\n## SillySpec — 旧内容\n旧规则行\n<!-- SillySpec END -->`
  writeFileSync(join(root, 'AGENTS.md'), head + oldBlock + tail)
  injectAgentsInstructions(root)
  const content = readFileSync(join(root, 'AGENTS.md'), 'utf8')
  assert(content.includes('自定义头部'), '块外前部内容保留')
  assert(content.includes('尾部自定义'), '块外后部内容保留')
  assert(content.includes(`<!-- SillySpec v${VER} START`), '块升级为新版本标记')
  assert(!content.includes(`v${OLDV}`), '旧版本标记已替换')
  assert(!content.includes('旧规则行'), '旧块内容已被新受管段替换')
  assert(content.includes('改代码前说明依据'), '升级后受管块为完整模板全文')
  assert(content.includes('<!-- SillySpec END -->'), '块结束标记保留')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 4b: 异版本完整态 → 不覆盖 + stderr 提示 ──
console.log('\n--- Case 4b: AGENTS.md 异版本完整态 → 不覆盖 + stderr 升级提示 ---')
{
  const root = makeTempProject()
  const fullOld = `<!-- SillySpec v${OLDV} — 由 sillyspec init 生成 -->\n# Agent 指引\n\n用户深度编辑过的内容\n`
  writeFileSync(join(root, 'AGENTS.md'), fullOld)
  const before = readFileSync(join(root, 'AGENTS.md'), 'utf8')
  const errs = withConsoleErrorSpy(() => injectAgentsInstructions(root))
  const after = readFileSync(join(root, 'AGENTS.md'), 'utf8')
  assert(after === before, '完整态升级不覆盖文件（保留用户改动）')
  assert(errs.some(e => e.includes(OLDV) && e.includes(VER) && e.includes('升级')), 'stderr 提示含旧→新版本')
  // 2026-12-24-agent-instructions-refresh：提示改为给出刷新命令（不再建议删文件重跑）
  assert(errs.some(e => e.includes('sillyspec init --refresh-instructions')), 'stderr 提示含刷新命令 --refresh-instructions')
  assert(!errs.some(e => e.includes('备份后删除')), 'stderr 提示不再建议删文件重跑')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 5: CRLF 文件兼容 ──
console.log('\n--- Case 5: AGENTS.md CRLF 已存在无标记 → 追加受管段兼容 ---')
{
  const root = makeTempProject()
  const original = '# My Project\r\n\r\nWindows CRLF content.\r\n'
  writeFileSync(join(root, 'AGENTS.md'), original)
  let threw = false
  try { injectAgentsInstructions(root) } catch { threw = true }
  assert(!threw, 'CRLF 文件不抛错')
  const content = readFileSync(join(root, 'AGENTS.md'), 'utf8')
  assert(content.includes('# My Project'), 'CRLF 原文保留')
  assert(content.includes('Windows CRLF content'), 'CRLF 原文内容保留')
  assert(content.includes(`<!-- SillySpec v${VER} START`), 'CRLF 文件追加块标记成功')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 6: 旧 ## SillySpec 小段（v≤3.32.3 老安装）→ 迁移为完整受管段 ──
console.log('\n--- Case 6: AGENTS.md 含旧 ## SillySpec 段 → 迁移替换，不双段 ---')
{
  const root = makeTempProject()
  // 复刻老方案产物：用户内容 + 旧小段（追加在 EOF）
  writeFileSync(join(root, 'AGENTS.md'), LEGACY_SMALL)
  injectAgentsInstructions(root)
  const content = readFileSync(join(root, 'AGENTS.md'), 'utf8')
  assert(content.startsWith('# My Project'), '用户内容保留在前')
  assert(content.includes('自己的规范说明'), '用户内容字节保留')
  assert(content.includes(`<!-- SillySpec v${VER} START`), '新受管段已追加')
  const headingCount = (content.match(/^## SillySpec — 规范驱动开发$/gm) || []).length
  assert(headingCount === 0, `旧小段标题已截除、新块不含旧标题（got ${headingCount} 份）`)
  assert(content.includes('改代码前说明依据'), '新受管段为完整模板全文')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 6b: 旧段被编辑过/CRLF 漂移（精确匹配失败）→ 标题截除回退 ──
console.log('\n--- Case 6b: 旧段 CRLF 漂移 → 按标题截除回退，仍不双段 ---')
{
  const root = makeTempProject()
  const legacy = '# My Project\r\n\r\n自己的规范说明。\r\n\r\n## SillySpec — 规范驱动开发\r\n\r\n旧段正文（被编辑过）\r\n'
  writeFileSync(join(root, 'AGENTS.md'), legacy)
  injectAgentsInstructions(root)
  const content = readFileSync(join(root, 'AGENTS.md'), 'utf8')
  assert(content.includes('自己的规范说明'), '用户内容保留')
  assert(!content.includes('旧段正文（被编辑过）'), '旧段内容（CRLF 漂移态）已截除')
  assert(content.includes(`<!-- SillySpec v${VER} START`), '新受管段已追加')
  rmSync(root, { recursive: true, force: true })
}

// ══ CLAUDE.md 指针（injectClaudePointer）══

// ── Case 7: 无文件 → 写指针文件 ──
console.log('\n--- Case 7: CLAUDE.md 无文件 → 写 @AGENTS.md 指针文件 ---')
{
  const root = makeTempProject()
  injectClaudePointer(root)
  const p = join(root, 'CLAUDE.md')
  assert(existsSync(p), 'CLAUDE.md 指针已生成')
  const content = readFileSync(p, 'utf8')
  assert(content.startsWith(`<!-- SillySpec v${VER} — `), '顶部版本注释')
  assert(content.includes('@AGENTS.md'), '含 @AGENTS.md 导入行（Claude Code 记忆导入语法）')
  assert(!content.includes('# Agent 指引'), '指针不承载完整模板内容（单源在 AGENTS.md）')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 8: 用户自有文件 → 追加受管指针块 ──
console.log('\n--- Case 8: CLAUDE.md 用户自有文件 → 追加受管指针块，原文保留 ---')
{
  const root = makeTempProject()
  writeFileSync(join(root, 'CLAUDE.md'), `# My Rules\n\n自己的规矩。\n`)
  injectClaudePointer(root)
  const content = readFileSync(join(root, 'CLAUDE.md'), 'utf8')
  assert(content.startsWith('# My Rules'), '原文保留在前')
  assert(content.includes('自己的规矩'), '原文内容字节保留')
  assert(content.includes(`<!-- SillySpec v${VER} START`), '受管指针块开始标记')
  assert(content.includes('@AGENTS.md'), '受管指针块含 @AGENTS.md 导入行')
  assert(content.includes('<!-- SillySpec END -->'), '受管指针块结束标记')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 9: 指针态同版本 → 幂等（不写）──
console.log('\n--- Case 9: CLAUDE.md 指针同版本 → 不改写（内容 + mtime 不变）---')
{
  const root = makeTempProject()
  injectClaudePointer(root)
  const p = join(root, 'CLAUDE.md')
  const before = readFileSync(p, 'utf8')
  const beforeMtime = statSync(p).mtimeMs
  injectClaudePointer(root)
  const after = readFileSync(p, 'utf8')
  assert(after === before, '同版本重跑内容不变')
  assert(statSync(p).mtimeMs === beforeMtime, '同版本重跑 mtime 不变（未写文件）')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 10: 指针态异版本 → 刷新标记版本号 ──
console.log('\n--- Case 10: CLAUDE.md 指针异版本 → 标记版本号刷新 ---')
{
  const root = makeTempProject()
  writeFileSync(join(root, 'CLAUDE.md'), `<!-- SillySpec v${OLDV} — CLAUDE.md 指针：内容统一维护在 AGENTS.md（@ 导入），可自由编辑 -->\n\n@AGENTS.md\n`)
  injectClaudePointer(root)
  const content = readFileSync(join(root, 'CLAUDE.md'), 'utf8')
  assert(!content.includes(`v${OLDV}`), '旧版本标记已刷新')
  assert(content.includes(`<!-- SillySpec v${VER}`), '新版本标记在')
  assert(content.includes('@AGENTS.md'), '@AGENTS.md 导入行保留')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 11: 旧完整态（2026-08-02 方案产物）→ 不动 + stderr 迁移提示 ──
console.log('\n--- Case 11: CLAUDE.md 旧完整态 → 不覆盖 + stderr 迁移提示 ---')
{
  const root = makeTempProject()
  const fullOld = `<!-- SillySpec v${OLDV} — 由 sillyspec init 生成，可自由编辑；重跑 init 同版本不更新 -->\n# Claude Code 指引\n\n用户深度编辑过的完整指引\n`
  writeFileSync(join(root, 'CLAUDE.md'), fullOld)
  const before = readFileSync(join(root, 'CLAUDE.md'), 'utf8')
  const errs = withConsoleErrorSpy(() => injectClaudePointer(root))
  const after = readFileSync(join(root, 'CLAUDE.md'), 'utf8')
  assert(after === before, '旧完整态不覆盖文件（保留用户改动）')
  assert(errs.some(e => e.includes('AGENTS.md') && e.includes('迁移')), 'stderr 提示迁移到 AGENTS.md 单源')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 12: --refresh-instructions 完整态异版本 → 同目录备份后合并刷新、重跑同版本幂等不写（2026-12-24-agent-instructions-refresh）──
console.log('\n--- Case 12: --refresh-instructions 完整态异版本 → 同目录备份后合并刷新、重跑同版本幂等不写 ---')
{
  const root = makeTempProject()
  const fullOld = `<!-- SillySpec v${OLDV} — 由 sillyspec init 生成，可自由编辑；重跑 init 同版本不更新 -->\n# Agent 指引\n\n## 项目说明\n\n旧模板节内容（用户手改，刷新后应被新模板替换）\n\n## 仓特定节\n\n保留我\n`
  writeFileSync(join(root, 'AGENTS.md'), fullOld)
  injectAgentsInstructions(root, { refreshInstructions: true })
  const p = join(root, 'AGENTS.md')
  const after = readFileSync(p, 'utf8')
  assert(after.startsWith(`<!-- SillySpec v${VER} — `), '刷新后顶部为新版本注释')
  assert(!after.includes('旧模板节内容'), '与新模板同名的节取新模板（旧手改被替换）')
  assert(after.includes('## 仓特定节') && after.includes('保留我'), '仓特定节原样保留')
  assert(after.split('# Agent 指引').length - 1 === 1, '一级标题不重复')
  assert(after.includes('改代码前说明依据'), '含当前模板核心规则')
  const baks = readdirSync(root).filter((f) => f.startsWith(`AGENTS.md.bak-v${OLDV}-`))
  assert(baks.length === 1, '同目录备份在场（AGENTS.md.bak-v<旧版>-<时间戳>-<pid>）')
  assert(readFileSync(join(root, baks[0]), 'utf8') === fullOld, '备份为旧文件原文')
  // 幂等：同版本重跑不写（内容 + mtime 不变）、不再备份、无升级提示
  const before = readFileSync(p, 'utf8')
  const beforeMtime = statSync(p).mtimeMs
  const errs = withConsoleErrorSpy(() => injectAgentsInstructions(root, { refreshInstructions: true }))
  assert(readFileSync(p, 'utf8') === before, '同版本重跑内容不变')
  assert(statSync(p).mtimeMs === beforeMtime, '同版本重跑 mtime 不变（未写文件）')
  assert(readdirSync(root).filter((f) => f.startsWith('AGENTS.md.bak-')).length === 1, '幂等重跑不再备份')
  assert(errs.length === 0, '同版本重跑无升级提示')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 13: 刷新产物含智能选道与 Micro 行（以当前包模板为准；2026-12-24-agent-instructions-refresh；
// 锚点随 e090940b 简洁指引稿更新：--micro 命令/触发原话 → --route-basis 选道记录/Micro 优先句）──
console.log('\n--- Case 13: 刷新产物含智能选道 Micro 行与 --route-basis（以当前包模板为准） ---')
{
  const root = makeTempProject()
  writeFileSync(join(root, 'AGENTS.md'), `<!-- SillySpec v${OLDV} — 由 sillyspec init 生成 -->\n# Agent 指引\n\n## 选道（动手前先对号入座）\n\n| 旧选道表 | 无 micro |\n`)
  injectAgentsInstructions(root, { refreshInstructions: true })
  const after = readFileSync(join(root, 'AGENTS.md'), 'utf8')
  assert(after.includes('`--route-basis`'), '刷新产物含 --route-basis 自动选道记录命令')
  assert(after.includes('满足 Micro 条件**必须优先** micro'), '刷新产物含 Micro 优先选道句（现行模板措辞）')
  assert(!after.includes('旧选道表'), '旧选道表被替换')
  assert(!after.includes('爸爸~爸爸~') && !after.includes('multi-agent-platform'), '模板合规：不含 dogfood 内容')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 14（2026-12-24-instruction-capability-sync task-04）：init 全量路径 skills 走清单引擎——带锚 / 幂等 / 手改保护 / --force-cards ──
console.log('\n--- Case 14: init 全量路径 skills 三态（e2e cmdInit） ---')
{
  const { spawnSync } = await import('child_process')
  const CLI = join(REPO_ROOT, 'src', 'index.js')
  const env = { ...process.env, SILLYSPEC_WATCHER: '0', NO_COLOR: '1' }
  const root = makeTempProject()
  const run = (args) => spawnSync(process.execPath, [CLI, 'init', '--tool', 'claude', ...args, '--dir', root], { encoding: 'utf8', env })
  const skillMd = join(root, '.claude', 'skills', 'sillyspec-flow', 'SKILL.md')
  let r = run([])
  assert(existsSync(skillMd), 'init 后 sillyspec-flow/SKILL.md 在场')
  const VER = getVersion()
  assert(new RegExp(`sillyspec-skill: v${VER.replace(/\./g, '\\.')}`).test(readFileSync(skillMd, 'utf8')), '全量路径 skills 带当前版本尾锚')
  const mt1 = statSync(skillMd).mtimeMs
  r = run([])
  assert(statSync(skillMd).mtimeMs === mt1, '同版本重跑 init：SKILL.md mtime 不变（no-op）')
  const edited = readFileSync(skillMd, 'utf8').replace('## 何时使用', '## 何时使用（本地手改）')
  writeFileSync(skillMd, edited)
  r = run([])
  assert(readFileSync(skillMd, 'utf8') === edited, '手改后重跑 init：内容不被覆盖（手改保护，R-01）')
  assert(/手改/.test(r.stdout + r.stderr), 'init 输出含手改跳过警告')
  r = run(['--force-cards'])
  assert(!readFileSync(skillMd, 'utf8').includes('本地手改'), '--force-cards 覆盖手改 skill')
  rmSync(root, { recursive: true, force: true })
}

// ── Case 15：injectClaudePointer 独占行判定——散文提及 @AGENTS.md 的旧完整态不被误判为指针态（D-003@v2）──
console.log('\n--- Case 15: CLAUDE.md 独占行指针判定 ---')
{
  const root = makeTempProject()
  const errSpy = console.error; let errText = ''
  console.error = (s) => { errText += String(s) + '\n' }
  try {
    writeFileSync(join(root, 'CLAUDE.md'), `<!-- SillySpec v${OLDV} — 旧版完整态 -->\n# Claude Code 指引\n\n本仓曾用 @AGENTS.md 导入。\n`)
    injectClaudePointer(root)
    const after = readFileSync(join(root, 'CLAUDE.md'), 'utf8')
    assert(!after.includes(`<!-- SillySpec v${getVersion()}`), '散文提及 @AGENTS.md 不被当作指针态刷版本号（仍走旧完整态提示分支）')
    assert(/旧版完整 CLAUDE\.md/.test(errText) && /--refresh-instructions/.test(errText), '提示文案给刷新命令')
    writeFileSync(join(root, 'CLAUDE.md'), `<!-- SillySpec v${OLDV} — 指针 -->\n\n@AGENTS.md\n`)
    injectClaudePointer(root)
    assert(readFileSync(join(root, 'CLAUDE.md'), 'utf8').includes(`<!-- SillySpec v${getVersion()} — 指针`), '独占行指针态：版本号刷新')
  } finally { console.error = errSpy }
  rmSync(root, { recursive: true, force: true })
}

// ── Case 16：init --refresh-instructions 全入口 e2e——--prune-retired 透传删除退役件 + --no-skills 跳过 skills ──
console.log('\n--- Case 16: --refresh-instructions e2e（prune / no-skills） ---')
{
  const { spawnSync } = await import('child_process')
  const { cpSync, renameSync } = await import('fs')
  const CLI = join(REPO_ROOT, 'src', 'index.js')
  const FIX = join(REPO_ROOT, 'test', 'fixtures', 'instruction-legacy-consumer')
  const env = { ...process.env, SILLYSPEC_WATCHER: '0', NO_COLOR: '1' }
  const mk = () => { const d = makeTempProject(); cpSync(FIX, d, { recursive: true }); renameSync(join(d, 'zcode'), join(d, '.zcode')); return d }
  const run = (args) => spawnSync(process.execPath, [CLI, 'init', '--refresh-instructions', ...args, '--dir', d], { encoding: 'utf8', env })
  let d = mk()
  let r = run([])
  assert(existsSync(join(d, '.claude', 'skills', 'sillyspec-quick')), '默认不删退役件（sillyspec-quick 仍在包内非退役——改验 verify）')
  assert(existsSync(join(d, '.zcode', 'skills', 'sillyspec-verify')), '默认不删退役 skill verify')
  assert(/退役受管件 3 个/.test(r.stdout), '输出退役清单 3 项')
  r = run(['--prune-retired'])
  assert(!existsSync(join(d, '.zcode', 'skills', 'sillyspec-verify')), '--prune-retired 删除退役 skill')
  assert(readdirSync(join(d, '.zcode', 'skills')).some((f) => f.startsWith('sillyspec-verify.bak-vunknown-')), '退役件备份在场')
  assert(!existsSync(join(d, '.claude', 'commands', 'sillyspec', 'run-quick.md')) && !existsSync(join(d, '.zcode', 'commands', 'sillyspec', 'run-verify.md')), '两张退役卡删除')
  assert(/@AGENTS\.md/m.test(readFileSync(join(d, 'CLAUDE.md'), 'utf8')), 'CLAUDE.md 旧完整态迁移为指针')
  assert(/## 完成汇报格式/.test(readFileSync(join(d, 'AGENTS.md'), 'utf8')), 'AGENTS.md 仓特定节保留')
  rmSync(d, { recursive: true, force: true })
  d = mk()
  r = run(['--no-skills'])
  assert(!/sillyspec-skill:/.test(readFileSync(join(d, '.claude', 'skills', 'sillyspec-flow', 'SKILL.md'), 'utf8')), '--no-skills 跳过 skills（flow 未写锚）')
  assert(/退役受管件/.test(r.stdout), '退役扫描不受 --no-skills 影响（在场即扫）')
  rmSync(d, { recursive: true, force: true })
}

// ── 结果 ──
console.log(`\n${'='.repeat(50)}`)
console.log(`✅ 通过: ${passed}  ❌ 失败: ${failed}`)
if (failures.length > 0) { console.log('失败项:'); failures.forEach(f => console.log(`  - ${f}`)) }
console.log('='.repeat(50))
if (failed > 0) process.exit(1)
