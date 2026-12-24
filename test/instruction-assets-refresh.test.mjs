// instruction-assets-refresh.test.mjs — 受管资产清单 + 刷新引擎回归（2026-12-24-instruction-capability-sync）
// task-02 段：清单枚举 / 落点单源 / BAK_EXCLUDE_RE / SKILL_ANCHOR_RE / skillTreeSha 聚合 sha
// task-03 段（追加）：四 writer 三态 / legacy-full 迁移 / 退役检测与 prune / 幂等 / 手改保护 / 真实副本 fixture 回归
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, statSync } from 'node:fs'
import { join, resolve, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { INSTRUCTION_TARGETS, BAK_EXCLUDE_RE, SKILL_ANCHOR_RE, SKILL_PREFIX, listInstructionAssets, skillTreeSha, formatSkillAnchor, stripSkillAnchor, syncInstruction, POINTER_LINE_RE, CARD_ANCHOR_RE } from '../src/instruction-assets.js'

const PKG = resolve(import.meta.dirname, '..')
const tmp = (prefix = 'ia-') => mkdtempSync(join(tmpdir(), prefix))
const write = (p, content) => { mkdirSync(resolve(p, '..'), { recursive: true }); writeFileSync(p, content) }

// ───────────── task-02：清单与聚合 sha ─────────────

test('listInstructionAssets：skill 项数 = 包内 sillyspec-* 目录数、card 项数 = assets/command-cards/*.md 数，instruction/pointer 各 1', () => {
  const assets = listInstructionAssets({ packageRoot: PKG })
  const skills = assets.filter((a) => a.kind === 'skill')
  const cards = assets.filter((a) => a.kind === 'card')
  const dirs = readdirSync(join(PKG, '.claude', 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.startsWith(SKILL_PREFIX) && !BAK_EXCLUDE_RE.test(d.name))
  assert.equal(SKILL_PREFIX, 'sillyspec-')
  const cardFiles = readdirSync(join(PKG, 'assets', 'command-cards')).filter((f) => f.endsWith('.md'))
  assert.equal(skills.length, dirs.length, `skill 项数应等于 sillyspec-* 目录数（${dirs.length}）`)
  assert.equal(cards.length, cardFiles.length, `card 项数应等于 .md 卡数（${cardFiles.length}）`)
  assert.equal(assets.filter((a) => a.kind === 'instruction').length, 1)
  assert.equal(assets.filter((a) => a.kind === 'pointer').length, 1)
  const flow = skills.find((a) => a.name === 'sillyspec-flow')
  assert.ok(flow, 'sillyspec-flow 应在清单')
  assert.equal(flow.sourcePath, join(PKG, '.claude', 'skills', 'sillyspec-flow'))
  assert.deepEqual(flow.toolTargets.map((t) => t.tool), Object.keys(INSTRUCTION_TARGETS.skill), 'skill 落点来自 INSTRUCTION_TARGETS.skill 单源')
  const flowCard = cards.find((a) => a.name === 'flow')
  assert.deepEqual(flowCard.toolTargets.map((t) => t.tool), Object.keys(INSTRUCTION_TARGETS.card), 'card 落点来自 INSTRUCTION_TARGETS.card 单源')
  assert.equal(INSTRUCTION_TARGETS.card.claude, '.claude/commands/sillyspec')
  assert.equal(INSTRUCTION_TARGETS.skill.claude, '.claude/skills')
})

test('listInstructionAssets：.bak-v 备份目录与文件不入选（D-011@v1）', () => {
  const root = tmp('ia-bak-')
  try {
    write(join(root, 'templates', 'agents-instruction.md'), '# t\n')
    write(join(root, 'assets', 'command-cards', 'flow.md'), 'card\n')
    write(join(root, 'assets', 'command-cards', 'old.bak-v3-20260101-000000-1.md'), 'old\n')
    write(join(root, '.claude', 'skills', 'sillyspec-a', 'SKILL.md'), 'a\n')
    write(join(root, '.claude', 'skills', 'sillyspec-a.bak-v3-20260101-000000-1', 'SKILL.md'), 'bak\n')
    const assets = listInstructionAssets({ packageRoot: root })
    assert.deepEqual(assets.filter((a) => a.kind === 'skill').map((a) => a.name), ['sillyspec-a'])
    assert.deepEqual(assets.filter((a) => a.kind === 'card').map((a) => a.name), ['flow'])
    assert.ok(BAK_EXCLUDE_RE.test('sillyspec-a.bak-v3-20260101-000000-1'))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('listInstructionAssets：缺失目录不抛错（仅剩代码生成的 pointer 项）', () => {
  const root = tmp('ia-empty-')
  try {
    const assets = listInstructionAssets({ packageRoot: root })
    assert.deepEqual(assets.map((a) => a.kind), ['pointer'])
    assert.equal(assets[0].sourcePath, null)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('skillTreeSha：聚合 sha 覆盖目录全部 .md（含 references/），CRLF 归一，剥尾锚后计算', () => {
  const root = tmp('ia-sha-')
  try {
    const a = join(root, 'a')
    write(join(a, 'SKILL.md'), '---\nname: x\n---\n\nbody\n')
    write(join(a, 'references', 'r.md'), 'ref\n')
    const s1 = skillTreeSha(a)
    assert.equal(s1.files, 2)
    assert.match(s1.sha, /^[0-9a-f]{64}$/)
    // CRLF 副本同 sha
    const b = join(root, 'b')
    write(join(b, 'SKILL.md'), '---\r\nname: x\r\n---\r\n\r\nbody\r\n')
    write(join(b, 'references', 'r.md'), 'ref\r\n')
    assert.equal(skillTreeSha(b).sha, s1.sha, 'CRLF/LF 同内容应同 sha')
    // 带尾锚再算 = 不带锚（剥源锚）
    const c = join(root, 'c')
    write(join(c, 'SKILL.md'), '---\nname: x\n---\n\nbody\n' + formatSkillAnchor('9.9.9', 'f'.repeat(64), 2))
    write(join(c, 'references', 'r.md'), 'ref\n')
    assert.equal(skillTreeSha(c).sha, s1.sha, '尾锚不参与聚合 sha')
    // 只改 references/ → sha 变化（D-001@v2 传播前提）
    write(join(c, 'references', 'r.md'), 'ref changed\n')
    assert.notEqual(skillTreeSha(c).sha, s1.sha)
    // 非 .md 文件不计入
    const d = join(root, 'd')
    write(join(d, 'SKILL.md'), '---\nname: x\n---\n\nbody\n')
    write(join(d, 'references', 'r.md'), 'ref\n')
    write(join(d, 'references', 'img.png'), 'bin')
    assert.equal(skillTreeSha(d).files, 2)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('SKILL_ANCHOR_RE：匹配带/不带 files 段的尾锚，对无尾换行与多空行稳定；stripSkillAnchor 剥锚', () => {
  const sha = 'a'.repeat(64)
  assert.ok(SKILL_ANCHOR_RE.test(`body\n<!-- sillyspec-skill: v1.2.3 sha256=${sha} files=3 -->`))
  assert.ok(SKILL_ANCHOR_RE.test(`body\n<!-- sillyspec-skill: v1.2.3 sha256=${sha} -->\n\n`))
  const m = SKILL_ANCHOR_RE.exec(`body\n<!-- sillyspec-skill: v1.2.3 sha256=${sha} files=3 -->\n`)
  assert.equal(m[1], '1.2.3'); assert.equal(m[2], sha); assert.equal(m[3], '3')
  const m2 = SKILL_ANCHOR_RE.exec(`body\n<!-- sillyspec-skill: v1.2.3 sha256=${sha} -->`)
  assert.equal(m2[3], undefined, 'files 段可选')
  assert.ok(!SKILL_ANCHOR_RE.test(`body\n<!-- sillyspec-skill: v1.2.3 sha256=short -->`), 'sha 非 64 hex 不匹配')
  assert.equal(stripSkillAnchor(`body\n<!-- sillyspec-skill: v1.2.3 sha256=${sha} -->\n`), 'body\n', '剥锚保留正文')
  assert.equal(stripSkillAnchor('body\n'), 'body\n', '无锚原样')
})

// ───────────── task-03：四 writer 三态 / 退役检测 / 刷新引擎（真实副本 fixture 回归） ─────────────
import { cpSync, renameSync } from 'node:fs'
import { getVersion } from '../src/version.js'
import { injectAgentsInstructions } from '../src/init.js'
import { injectCommandCards } from '../src/command-cards.js'
import { syncPointer, syncSkill, detectRetired, pruneRetiredItem, refreshInstructionAssets } from '../src/instruction-assets.js'

const FIXTURE = join(PKG, 'test', 'fixtures', 'instruction-legacy-consumer')
const TOOLS = ['claude', 'codex', 'zcode']
const esc = (s) => s.replace(/\./g, '\\.')
/** 测试注入：与 init.js copyDirSync 同语义（递归、只复制 .md）。 */
const copyMdTree = (src, dst) => { mkdirSync(dst, { recursive: true }); for (const e of readdirSync(src, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === '.git') continue; const s = join(src, e.name), d = join(dst, e.name); if (e.isDirectory()) copyMdTree(s, d); else if (e.name.endsWith('.md')) writeFileSync(d, readFileSync(s)) } }
/** 真实副本 → 临时消费仓（zcode/ → .zcode/，D-013@v1）。 */
const consumer = () => { const d = tmp('ia-consumer-'); cpSync(FIXTURE, d, { recursive: true }); renameSync(join(d, 'zcode'), join(d, '.zcode')); return d }
const refresh = (dir, extra = {}) => refreshInstructionAssets({ projectDir: dir, tools: TOOLS, version: getVersion(), copyDir: copyMdTree, injectAgents: injectAgentsInstructions, injectCommandCards, ...extra })
const quiet = async (fn) => { const log = console.log; console.log = () => {}; try { return await fn() } finally { console.log = log } }
const mt = (p) => statSync(p).mtimeMs
const BAK_RE = /\.bak-v(v?\d[\d.]*|unknown)-\d{8}-\d{6}-\d+$/

test('真实副本首次刷新：AGENTS.md 节级合并含 micro 行且仓特定节逐字保留 + 备份；CLAUDE.md legacy-full 迁移为指针 + 备份；两落点 skills 带当前版本锚且 flow 含 micro；退役件只报告未删', async () => {
  const d = consumer()
  try {
    const legacySection = readFileSync(join(d, 'AGENTS.md'), 'utf8').split('\n## 完成汇报格式')[1]
    const r = await quiet(() => refresh(d))
    const agents = readFileSync(join(d, 'AGENTS.md'), 'utf8')
    assert.ok(agents.startsWith(`<!-- SillySpec v${getVersion()}`), 'AGENTS.md 刷到当前版本')
    assert.ok(agents.includes('--micro'), 'AGENTS.md 含 micro 选道行')
    assert.equal(agents.split('\n## 完成汇报格式')[1], legacySection, '仓特定节「完成汇报格式」逐字保留')
    const rootBaks = readdirSync(d).filter((f) => BAK_RE.test(f))
    assert.ok(rootBaks.some((f) => f.startsWith('AGENTS.md.bak-v3.33.1-')), 'AGENTS.md 备份在场（旧版本号）')
    assert.ok(rootBaks.some((f) => f.startsWith('CLAUDE.md.bak-v3.26.9-')), 'CLAUDE.md 备份在场')
    const claude = readFileSync(join(d, 'CLAUDE.md'), 'utf8')
    assert.ok(/^\s*@AGENTS\.md\s*$/m.test(claude), 'CLAUDE.md 含独占行 @AGENTS.md')
    assert.ok(!claude.includes('## 核心规则'), '旧模板同名节被替换')
    const pm = r.results.find((x) => x.kind === 'pointer')
    assert.equal(pm.action, 'migrated'); assert.match(pm.detail, /替换模板同名节 2 个/, '摘要列出被替换节数')
    const c1 = SKILL_ANCHOR_RE.exec(readFileSync(join(d, '.claude', 'skills', 'sillyspec-flow', 'SKILL.md'), 'utf8'))
    const c2 = SKILL_ANCHOR_RE.exec(readFileSync(join(d, '.codex', 'skills', 'sillyspec-flow', 'SKILL.md'), 'utf8'))
    assert.equal(c1[1], getVersion()); assert.equal(c1[2], c2[2], '.claude 与 .codex 两落点锚 sha 一致')
    assert.ok(readFileSync(join(d, '.claude', 'skills', 'sillyspec-flow', 'SKILL.md'), 'utf8').includes('--micro'), 'flow skill 含 micro')
    assert.ok(readdirSync(join(d, '.claude', 'skills')).some((f) => /^sillyspec-flow\.bak-vunknown-/.test(f)), '无锚旧复制件整目录备份在场')
    assert.equal(r.results.filter((x) => x.kind === 'skill' && x.action === 'backup-and-replaced').length, 3, 'flow 两落点 + quick@claude 走 backup-and-replaced（quick skill 仍在包内，非退役件）')
    assert.equal(r.results.filter((x) => x.kind === 'card' && x.action === 'written').length, 13, 'written 13 = claude 落点 6 张新卡 + zcode 落点 7 张（fixture 的 zcode 无 flow.md，flow 在该落点为新写）')
    assert.ok(r.results.some((x) => x.kind === 'card' && x.action === 'warning' && /flow：正文与锚行记录不符/.test(x.detail)), 'flow 卡：消费仓 HEAD 实证锚 sha 与正文不符（历史手改态）→ 既有三态判手改跳过并警告（需 --force-cards）')
    assert.ok(!r.results.some((x) => x.kind === 'card' && x.action === 'updated' && x.target === 'flow'), 'flow 卡未被覆盖（手改保护）')
    const names = r.retired.map((x) => `${x.tool}:${basename(x.path)}`).sort()
    assert.deepEqual(names, ['claude:run-quick.md', 'zcode:run-verify.md', 'zcode:sillyspec-verify'], '退役清单三项（verify skill + 两张退役卡，含 zcode 落点）')
    for (const x of r.retired) assert.ok(existsSync(x.path), '默认不删退役件')
    assert.equal(r.pruned.length, 0)
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('二次刷新幂等：全部 kept，目标 mtime 不变，备份数不增', async () => {
  const d = consumer()
  try {
    await quiet(() => refresh(d))
    const files = [join(d, 'AGENTS.md'), join(d, 'CLAUDE.md'), join(d, '.claude', 'skills', 'sillyspec-flow', 'SKILL.md'), join(d, '.codex', 'skills', 'sillyspec-flow', 'SKILL.md'), join(d, '.claude', 'commands', 'sillyspec', 'flow.md')]
    const before = files.map(mt)
    const baks = (dir) => readdirSync(dir).filter((f) => f.includes('.bak-v')).length
    const baksBefore = baks(d) + baks(join(d, '.claude', 'skills')) + baks(join(d, '.codex', 'skills'))
    const r = await quiet(() => refresh(d))
    for (const x of r.results.filter((y) => y.kind === 'skill' || y.kind === 'pointer')) assert.equal(x.action, 'kept', `${x.target} 应 kept（${x.detail}）`)
    assert.ok(!r.results.some((x) => x.kind === 'card' && x.action === 'updated'), '卡无更新')
    assert.deepEqual(files.map(mt), before, 'mtime 全部不变')
    assert.equal(baks(d) + baks(join(d, '.claude', 'skills')) + baks(join(d, '.codex', 'skills')), baksBefore, '备份数不增')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('--prune-retired：退役件先备份后删除，再跑一次退役清单为空（.bak-v 排除，链一轮收敛）', async () => {
  const d = consumer()
  try {
    const r1 = await quiet(() => refresh(d, { pruneRetired: true }))
    assert.equal(r1.pruned.length, 3); assert.ok(r1.pruned.every((p) => p.backupPath), '三件均备份')
    for (const p of r1.pruned) { assert.ok(!existsSync(p.path), '原件已删'); assert.ok(existsSync(p.backupPath), '备份在场') }
    const r2 = await quiet(() => refresh(d, { pruneRetired: true }))
    assert.equal(r2.retired.length, 0, 'prune 后退役清单为空')
    assert.equal(r2.pruned.length, 0)
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('手改保护：同版本改正文 → skipped 不丢改动；跨版本（锚版本旧 + 改正文）同样 skipped；--force-cards 覆盖', async () => {
  const d = consumer()
  try {
    await quiet(() => refresh(d))
    const f = join(d, '.claude', 'skills', 'sillyspec-flow', 'SKILL.md')
    const edited = readFileSync(f, 'utf8').replace('## 何时使用', '## 何时使用（本地手改）')
    writeFileSync(f, edited)
    const r1 = await quiet(() => refresh(d))
    const s1 = r1.results.find((x) => x.kind === 'skill' && x.tool === 'claude' && x.name === 'sillyspec-flow')
    assert.equal(s1.action, 'skipped'); assert.match(s1.detail, /手改/)
    assert.equal(readFileSync(f, 'utf8'), edited, '手改内容未被覆盖')
    writeFileSync(f, readFileSync(f, 'utf8').replace(/sillyspec-skill: v\S+ sha256=/, 'sillyspec-skill: v0.0.1 sha256='))
    const r2 = await quiet(() => refresh(d))
    assert.equal(r2.results.find((x) => x.kind === 'skill' && x.tool === 'claude' && x.name === 'sillyspec-flow').action, 'skipped', '跨版本手改同样 skipped（版本号不作保护判定）')
    const r3 = await quiet(() => refresh(d, { force: true }))
    assert.equal(r3.results.find((x) => x.kind === 'skill' && x.tool === 'claude' && x.name === 'sillyspec-flow').action, 'updated')
    assert.ok(!readFileSync(f, 'utf8').includes('本地手改'), 'force 后恢复源内容')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('只改 references/ 的版本可传播：同版本、SKILL.md 不变、references 改动 → updated（D-001@v2）；包删件时目标残留被清理、不误判手改（D-015@v1）', () => {
  const root = tmp('ia-ref-')
  try {
    const pkg = join(root, 'pkg'); write(join(pkg, '.claude', 'skills', 'sillyspec-x', 'SKILL.md'), 'x\n'); write(join(pkg, '.claude', 'skills', 'sillyspec-x', 'references', 'r.md'), 'v1\n'); write(join(pkg, '.claude', 'skills', 'sillyspec-x', 'references', 'old.md'), 'to be removed\n')
    const proj = join(root, 'proj'); const asset = { name: 'sillyspec-x', sourcePath: join(pkg, '.claude', 'skills', 'sillyspec-x') }
    assert.equal(syncSkill({ projectDir: proj, tool: 'claude', asset, version: '1.0.0', copyDir: copyMdTree }).action, 'written')
    assert.ok(existsSync(join(proj, '.claude', 'skills', 'sillyspec-x', 'references', 'old.md')), '首装含 old.md')
    // 包删件：old.md 不再在源；SKILL.md 不变 → 仍应 updated 且残留被清理
    rmSync(join(pkg, '.claude', 'skills', 'sillyspec-x', 'references', 'old.md'))
    const b = syncSkill({ projectDir: proj, tool: 'claude', asset, version: '1.0.0', copyDir: copyMdTree })
    assert.equal(b.action, 'updated', '包删件触发更新')
    assert.ok(!existsSync(join(proj, '.claude', 'skills', 'sillyspec-x', 'references', 'old.md')), '目标残留 old.md 被清理')
    assert.equal(syncSkill({ projectDir: proj, tool: 'claude', asset, version: '1.0.0', copyDir: copyMdTree }).action, 'kept', '清理后再跑 kept（不会被误判手改）')
    // 只改 references 内容
    write(join(pkg, '.claude', 'skills', 'sillyspec-x', 'references', 'r.md'), 'v2 changed\n')
    assert.equal(syncSkill({ projectDir: proj, tool: 'claude', asset, version: '1.0.0', copyDir: copyMdTree }).action, 'updated', 'references 改动触发更新')
    assert.equal(readFileSync(join(proj, '.claude', 'skills', 'sillyspec-x', 'references', 'r.md'), 'utf8'), 'v2 changed\n')
    assert.equal(syncSkill({ projectDir: proj, tool: 'claude', asset, version: '1.0.0', copyDir: copyMdTree }).action, 'kept')
    // 用户自放的非 .md 文件不被清理
    write(join(proj, '.claude', 'skills', 'sillyspec-x', 'references', 'notes.txt'), 'mine')
    write(join(pkg, '.claude', 'skills', 'sillyspec-x', 'references', 'r.md'), 'v3\n')
    assert.equal(syncSkill({ projectDir: proj, tool: 'claude', asset, version: '1.0.0', copyDir: copyMdTree }).action, 'updated')
    assert.ok(existsSync(join(proj, '.claude', 'skills', 'sillyspec-x', 'references', 'notes.txt')), '非 .md 用户文件零触碰')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('source==target 守卫（D-011@v1）：dogfood 形态包源即目标 → kept、零写零备份', async () => {
  const r = await refreshInstructionAssets({ projectDir: PKG, tools: ['claude'], version: getVersion(), copyDir: copyMdTree })
  const skills = r.results.filter((x) => x.kind === 'skill')
  assert.ok(skills.length > 0)
  for (const x of skills) { assert.equal(x.action, 'kept'); assert.match(x.detail, /source==target/) }
  assert.ok(!readdirSync(join(PKG, '.claude', 'skills')).some((f) => f.includes('.bak-v')), '包源目录无 .bak 生成')
})

test('--no-skills 跳过 skill 类', async () => {
  const d = consumer()
  try {
    const r = await quiet(() => refresh(d, { noSkills: true }))
    assert.ok(!r.results.some((x) => x.kind === 'skill'), '--no-skills 无 skill 结果')
    assert.ok(!SKILL_ANCHOR_RE.test(readFileSync(join(d, '.claude', 'skills', 'sillyspec-flow', 'SKILL.md'), 'utf8')), 'flow skill 未被写锚')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('完好旧版卡（锚 sha 与正文一致、资产已变）→ updated 到当前版本；--force-cards 可覆盖手改卡', async () => {
  const root = tmp('ia-card-')
  try {
    // 旧版完好卡：正文 + 对应锚（sha 自洽）
    const oldBody = '---\nname: sillyspec:flow\ndescription: 旧版\n---\n旧正文\n'
    const oldSha = createHash('sha256').update(oldBody, 'utf8').digest('hex')
    write(join(root, '.claude', 'commands', 'sillyspec', 'flow.md'), oldBody + `<!-- sillyspec-card: v3.0.0 sha256=${oldSha} -->\n`)
    const r1 = await injectCommandCards(root, { tools: ['claude'], version: getVersion() })
    assert.deepEqual(r1.updated, ['flow'], '完好旧版卡 updated')
    assert.ok(readFileSync(join(root, '.claude', 'commands', 'sillyspec', 'flow.md'), 'utf8').includes(`sillyspec-card: v${getVersion()}`))
    // 手改卡：改正文后锚不符 → 跳过警告；force 覆盖
    write(join(root, '.claude', 'commands', 'sillyspec', 'flow.md'), readFileSync(join(root, '.claude', 'commands', 'sillyspec', 'flow.md'), 'utf8').replace('name: sillyspec:flow', 'name: sillyspec:flow-local'))
    const landed = readFileSync(join(root, '.claude', 'commands', 'sillyspec', 'flow.md'), 'utf8')
    const r2 = await injectCommandCards(root, { tools: ['claude'], version: getVersion() })
    assert.ok(r2.skipped.includes('flow') && r2.warnings.some((w) => /flow/.test(w)), '手改卡跳过并警告')
    assert.equal(readFileSync(join(root, '.claude', 'commands', 'sillyspec', 'flow.md'), 'utf8'), landed)
    const r3 = await injectCommandCards(root, { tools: ['claude'], version: getVersion(), force: true })
    assert.deepEqual(r3.updated, ['flow'], 'force 覆盖')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('散文提及 @AGENTS.md 的 legacy-full 不是指针态：迁移而非仅改版本号；指针态同版本 kept / 异版本刷版本号（D-003@v2）', () => {
  const root = tmp('ia-pointer-')
  try {
    write(join(root, 'CLAUDE.md'), '<!-- SillySpec v3.0.0 — 旧版完整态 -->\n# Claude Code 指引\n\n## 项目说明\n本仓从前用 @AGENTS.md 导入，后来改回完整文件。\n\n## 自定义节\n保留我\n')
    const r = syncPointer({ projectDir: root, version: '4.0.1', refresh: true, templatePath: join(PKG, 'templates', 'agents-instruction.md') })
    assert.equal(r.action, 'migrated', '散文提及不算指针态')
    const out = readFileSync(join(root, 'CLAUDE.md'), 'utf8')
    assert.ok(/^\s*@AGENTS\.md\s*$/m.test(out))
    assert.ok(out.includes('## 自定义节') && out.includes('保留我'), '仓特定节保留')
    assert.ok(!out.includes('## 项目说明'), '模板同名节被替换')
    assert.ok(existsSync(r.backupPath))
    assert.equal(syncPointer({ projectDir: root, version: '4.0.1', refresh: true }).action, 'kept')
    assert.equal(syncPointer({ projectDir: root, version: '4.0.2', refresh: true }).action, 'updated')
    assert.match(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), new RegExp(`SillySpec v${esc('4.0.2')} — CLAUDE\\.md 指针`))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('pruneRetiredItem 对不存在路径留痕不抛；detectRetired 跳过无锚外来卡与 .bak-v', () => {
  const r = pruneRetiredItem(join(tmpdir(), 'ia-not-exist-' + process.pid))
  assert.ok(r.error && !r.backupPath, '失败留痕')
  const root = tmp('ia-retired-')
  try {
    write(join(root, '.claude', 'skills', 'sillyspec-verify', 'SKILL.md'), 'old\n')
    write(join(root, '.claude', 'skills', 'sillyspec-verify.bak-vunknown-1-1', 'SKILL.md'), 'bak\n')
    write(join(root, '.claude', 'commands', 'sillyspec', 'foreign.md'), 'no anchor\n')
    write(join(root, '.claude', 'commands', 'sillyspec', 'run-quick.md'), 'x\n<!-- sillyspec-card: v3.32.0 sha256=' + 'a'.repeat(64) + ' -->\n')
    const retired = detectRetired({ projectDir: root })
    assert.deepEqual(retired.map((x) => x.kind), ['skill', 'card'])
    assert.ok(!retired.some((x) => x.path.includes('.bak-v')), '备份目录不列为退役')
    assert.ok(!retired.some((x) => x.path.includes('foreign')), '无锚外来卡不算退役')
    // 指针态 / 卡锚判据常量与注入语义（供 init.js 复用）
    assert.ok(POINTER_LINE_RE.test('x\n@AGENTS.md\n') && !POINTER_LINE_RE.test('见 @AGENTS.md 文件'))
    assert.ok(CARD_ANCHOR_RE.test('b\n<!-- sillyspec-card: v1 sha256=' + 'a'.repeat(64) + ' -->\n'))
    let called = null
    assert.equal(syncInstruction({ projectDir: root, injectAgents: (dir, o) => { called = { dir, o } } }).action, 'synced')
    assert.deepEqual(called, { dir: root, o: { refreshInstructions: true } })
    assert.equal(syncInstruction({ projectDir: root }).action, 'skipped', '未注入 → skipped 留 detail')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
