/**
 * 2026-12-31-404-release-packaging 回归：npm 包清单（npm pack --dry-run --json）边界。
 *
 * 背景：.npmignore 黑名单遗漏本机多工具技能副本（.codex/.opencode）与指引刷新备份（AGENTS.md.bak-v* 等），
 * 本地 pack 442 文件比 7eda15e6 干净导出多 102 个本地文件（含 50 个备份），随发布泄漏进 npm 包。
 *
 * 锁定：
 *   ① 包内不得出现 .codex/ .opencode/ 与 *.bak-v* / *.bak 备份文件；
 *   ② 包内每个文件必须是 git 跟踪文件（防本机未跟踪/忽略文件再次漏网）；
 *   ③ init 所需的正式技能、模板与命令卡（.claude/skills/、templates/、assets/command-cards/、.claude/commands/）仍在包内；
 *   ④ 全部 .claude/skills/sillyspec-* 正式技能均在包内（排除 .bak-v* 备份目录）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')

function packFiles() {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const r = spawnSync(npm, ['pack', '--dry-run', '--json'], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, shell: process.platform === 'win32', windowsHide: true,
  })
  assert.equal(r.status, 0, `npm pack --dry-run 失败：${(r.stderr || '').slice(-400)}`)
  const data = JSON.parse(r.stdout)
  const entry = Array.isArray(data) ? data[0] : Object.values(data)[0]
  return entry.files.map((f) => f.path)
}

test('npm 包清单：无本地技能副本与备份文件、全为 git 跟踪文件，且 init 所需正式资产齐备', () => {
  const paths = packFiles()
  assert.ok(paths.length > 0, '包清单非空')

  // ① 本地副本 / 备份不得入包
  const bad = paths.filter((p) => /^\.codex\//.test(p) || /^\.opencode\//.test(p) || /\.bak(-v|\.|$)/i.test(p))
  assert.deepEqual(bad.slice(0, 10), [], '包内不应含 .codex/.opencode 或 .bak-v* 备份文件')

  // ② 包内文件必须是被 git 跟踪的（未跟踪/忽略的本地文件不得混入）
  const g = spawnSync('git', ['-C', ROOT, 'ls-files', '-z'], { encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 })
  assert.equal(g.status, 0, 'git ls-files 失败')
  const tracked = new Set(g.stdout.split('\0').filter(Boolean))
  const untracked = paths.filter((p) => !tracked.has(p))
  assert.deepEqual(untracked.slice(0, 10), [], '包内不应含未跟踪本地文件（.npmignore 需补排除）')

  // ③ init 所需正式资产在场
  const required = [
    'package.json', 'bin/sillyspec.js', 'src/index.js',
    'templates/agents-instruction.md', 'templates/prompts/testcase-design.md',
    '.claude/skills/sillyspec-flow/SKILL.md',
    '.claude/skills/sillyspec-execute/SKILL.md',
    '.claude/skills/sillyspec-execute/references/worktree-commands.md',
    'assets/command-cards/flow.md', '.claude/commands/sillyspec/flow.md',
  ]
  for (const p of required) assert.ok(paths.includes(p), `包内缺少 init 所需文件：${p}`)

  // ④ 全部正式技能目录（非 .bak-v*）均在包内
  const skills = readdirSync(join(ROOT, '.claude', 'skills')).filter((d) => d.startsWith('sillyspec-') && !/\.bak/.test(d))
  assert.ok(skills.length >= 20, `正式技能目录数异常：${skills.length}`)
  for (const d of skills) assert.ok(paths.includes(`.claude/skills/${d}/SKILL.md`), `包内缺少技能 ${d}/SKILL.md`)
})
