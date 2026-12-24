/**
 * doctor-instruction-freshness.test.mjs — doctor 指引版本新鲜度维度（2026-12-24-agent-instructions-refresh）。
 * 四态：落后 WARNING 带修复命令 / 当前 PASSED / 无指引跳过 / CLAUDE.md 旧完整态（legacy-full）WARNING。
 * 依据：消费仓 AGENTS.md 停在旧版缺 micro 选道行，升级后无任何发现点。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { detectInstructionFreshness, runDoctorDiagnostics } from '../src/doctor-diagnostics.js'
import { CHECK_SEVERITY } from '../src/constants.js'
import { getVersion } from '../src/version.js'

const VER = getVersion()

function makeRepo() {
  const cwd = join(tmpdir(), `dif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
  mkdirSync(cwd, { recursive: true })
  return cwd
}

test('T01：detectInstructionFreshness——落后 WARNING 带修复命令 / 当前 PASSED / 无指引跳过 / legacy-full WARNING', () => {
  // 无指引文件 → 跳过（pass，severity null）
  const empty = makeRepo()
  try {
    const d = detectInstructionFreshness(empty)
    assert.equal(d.name, 'instruction_freshness')
    assert.equal(d.pass, true)
    assert.equal(d.severity, null)
    assert.match(d.findings.join('\n'), /跳过/)
  } finally { rmSync(empty, { recursive: true, force: true }) }

  // AGENTS.md 落后 + CLAUDE.md 指针态落后 → WARNING，findings 点名两文件与版本，safe_action 含刷新命令
  const stale = makeRepo()
  try {
    writeFileSync(join(stale, 'AGENTS.md'), '<!-- SillySpec v0.0.0-old — 由 sillyspec init 生成 -->\n# Agent 指引\n')
    writeFileSync(join(stale, 'CLAUDE.md'), '<!-- SillySpec v0.0.0-old — 指针 -->\n\n@AGENTS.md\n')
    const d = detectInstructionFreshness(stale)
    assert.equal(d.pass, false)
    assert.equal(d.severity, CHECK_SEVERITY.WARNING)
    assert.match(d.findings.join('\n'), /AGENTS\.md 指引头版本 v0\.0\.0-old/)
    assert.match(d.findings.join('\n'), /CLAUDE\.md 指引头版本 v0\.0\.0-old/)
    assert.match(d.findings.join('\n'), new RegExp(`当前 CLI v${VER.replace(/\./g, '\\.')}`))
    assert.ok(d.safe_actions.some((a) => /sillyspec init --refresh-instructions/.test(a.action) && /备份/.test(a.action)), '修复动作含刷新命令与备份说明')
    assert.ok(!d.safe_actions.some((a) => /迁移为 @AGENTS\.md 指针/.test(a.action)), '指针态落后不给迁移动作')
  } finally { rmSync(stale, { recursive: true, force: true }) }

  // 全部当前 → PASSED
  const fresh = makeRepo()
  try {
    writeFileSync(join(fresh, 'AGENTS.md'), `<!-- SillySpec v${VER} — 由 sillyspec init 生成 -->\n# Agent 指引\n`)
    writeFileSync(join(fresh, 'CLAUDE.md'), `<!-- SillySpec v${VER} — 指针 -->\n\n@AGENTS.md\n`)
    const d = detectInstructionFreshness(fresh)
    assert.equal(d.pass, true)
    assert.equal(d.severity, CHECK_SEVERITY.PASSED)
  } finally { rmSync(fresh, { recursive: true, force: true }) }

  // CLAUDE.md 旧完整态（无 @AGENTS.md）→ legacy-full WARNING + 迁移指引（risk medium）
  const legacy = makeRepo()
  try {
    writeFileSync(join(legacy, 'AGENTS.md'), `<!-- SillySpec v${VER} — 由 sillyspec init 生成 -->\n# Agent 指引\n`)
    writeFileSync(join(legacy, 'CLAUDE.md'), '<!-- SillySpec v0.0.0-old — 由 sillyspec init 生成 -->\n# Claude Code 指引\n')
    const d = detectInstructionFreshness(legacy)
    assert.equal(d.pass, false)
    assert.equal(d.severity, CHECK_SEVERITY.WARNING)
    assert.match(d.findings.join('\n'), /旧版完整态/)
    assert.ok(d.safe_actions.some((a) => /sillyspec init --refresh-instructions/.test(a.action) && /自动迁移/.test(a.action) && a.risk === 'low'), 'legacy-full 由 refresh 自动迁移（D-003@v2，取代手动迁移指引）')
    assert.ok(!d.safe_actions.some((a) => /迁移为 @AGENTS\.md 指针：备份后/.test(a.action)), '不再给手动迁移步骤')
  } finally { rmSync(legacy, { recursive: true, force: true }) }

  // 无标记用户自有指引：不算落后（PASSED），findings 提示
  const own = makeRepo()
  try {
    writeFileSync(join(own, 'AGENTS.md'), '# 我自己的指引\n')
    const d = detectInstructionFreshness(own)
    assert.equal(d.pass, true)
    assert.match(d.findings.join('\n'), /无 SillySpec 版本标记/)
  } finally { rmSync(own, { recursive: true, force: true }) }
})

test('T02：runDoctorDiagnostics 已注册 instruction_freshness 维度', async () => {
  const cwd = makeRepo()
  try {
    writeFileSync(join(cwd, 'AGENTS.md'), '<!-- SillySpec v0.0.0-old — 由 sillyspec init 生成 -->\n# Agent 指引\n')
    const r = await runDoctorDiagnostics({ cwd })
    const dim = r.dimensions.find((d) => d.name === 'instruction_freshness')
    assert.ok(dim, '维度已注册')
    assert.equal(dim.severity, CHECK_SEVERITY.WARNING)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
