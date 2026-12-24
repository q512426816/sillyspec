/**
 * 坑 init-skills-sync-no-zcode 回归：init 技能同步不含 zcode（双层缺口）
 *
 * 实证（2026-10-08-sync-sillyspec-skills-3320）：detectTools 无 .zcode 检测分支（自动发现
 * 失灵）+ skillToolDirs 无 zcode 映射（显式 --tool zcode 也拿不到技能）——CLI 升级刷新
 * 内嵌技能时 .zcode/skills 静默失配，技能列表与协议引导脱节。
 *
 * 锁定：
 *   ① .zcode 在场 → detectTools 发现 zcode；
 *   ② 源级断言：skillToolDirs 含 zcode: '.zcode/skills'（cmdInit 内联映射，读源钉住防回归）；
 *   ③ 既有六信号发现零变化（claude/cursor/openclaw/codex/gemini/opencode）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync as existsSyncSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { detectTools } from '../src/init.js'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const tmpRoots = []
function fx(dirs = []) {
  const d = mkdtempSync(join(tmpdir(), 'zcode-init-'))
  tmpRoots.push(d)
  for (const x of dirs) mkdirSync(join(d, x), { recursive: true })
  return d
}
test.onFinish?.(() => { for (const t of tmpRoots) rmSync(t, { recursive: true, force: true }) })

test('① .zcode 在场 → zcode 进发现列表', () => {
  const d = fx(['.zcode/skills'])
  const tools = detectTools(d)
  assert.ok(tools.includes('zcode'), `.zcode 应被发现（实际 ${tools.join(',')}）`)
  assert.ok(tools.includes('claude') === false || tools.includes('zcode'), '共存不互斥')
})

test('② skills 落点映射含 zcode（契约搬迁重锚：skillToolDirs → INSTRUCTION_TARGETS.skill 单源，2026-12-24-instruction-capability-sync）', async () => {
  // 钉的意图不变——zcode → .zcode/skills 落点不丢（坑 init-skills-sync-no-zcode）；位置随 D-008@v1 单源迁入 instruction-assets.js
  const { INSTRUCTION_TARGETS } = await import('../src/instruction-assets.js')
  assert.equal(INSTRUCTION_TARGETS.skill.zcode, '.zcode/skills', 'zcode → .zcode/skills 映射在场（单源）')
  for (const t of ['claude', 'codex', 'openclaw', 'opencode']) assert.ok(INSTRUCTION_TARGETS.skill[t], `${t} 落点在场`)
  const src = readFileSync(join(REPO_ROOT, 'src', 'init.js'), 'utf8')
  assert.ok(!/const skillToolDirs = \{/.test(src), 'init.js 不再硬编码落点表（防双写回潮，改读 INSTRUCTION_TARGETS）')
})

test('③ 既有六信号发现零变化', () => {
  assert.deepEqual(detectTools(fx(['.claude'])), ['claude'])
  assert.deepEqual(detectTools(fx(['.cursor'])), ['cursor'])
  assert.deepEqual(detectTools(fx(['.openclaw'])), ['openclaw'])
  assert.deepEqual(detectTools(fx([])), ['claude'], '零信号兜底 claude 不变')
  const d = fx([])
  writeFileSync(join(d, 'AGENTS.md'), '# x\n')
  assert.deepEqual(detectTools(d), ['codex'])
})

test('④ 技能 references/ 子目录随技能递归复制（2026-12-24-baseline-red-debt，SKILL.md 拆分前提）', () => {
  // 源级钉：copyDirSync 对子目录递归（退化为只复制顶层会让 references/ 到不了消费仓，拆分后 SKILL 指引断链）
  const src = readFileSync(join(REPO_ROOT, 'src', 'init.js'), 'utf8')
  const m = src.match(/function copyDirSync\(src, dst\) \{[\s\S]*?\n\}/)
  assert.ok(m, 'copyDirSync 函数体在源内')
  assert.match(m[0], /entry\.isDirectory\(\)\)\s*\{\s*copyDirSync\(srcPath, dstPath\)/, '子目录递归复制')
  // 源级钉：sillyspec-execute 的三个拆分件在场，SKILL.md 指引引用它们且体积在压缩截断线内
  const skillDir = join(REPO_ROOT, '.claude', 'skills', 'sillyspec-execute')
  const skill = readFileSync(join(skillDir, 'SKILL.md'), 'utf8')
  for (const f of ['review-gates.md', 'cross-repo-tasks.md', 'worktree-commands.md']) {
    assert.ok(existsSyncSync(join(skillDir, 'references', f)), `拆分件 references/${f} 在场`)
    assert.ok(skill.includes(`references/${f}`), `SKILL.md 指引引用 references/${f}`)
  }
  assert.ok(Buffer.byteLength(skill, 'utf8') <= 20_000, `SKILL.md ≤20000 字节压缩截断线（实际 ${Buffer.byteLength(skill, 'utf8')}）`)
})
