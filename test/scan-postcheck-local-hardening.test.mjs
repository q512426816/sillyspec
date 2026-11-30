/**
 * 本地模式 scan post-check 收紧（2026-11-30-scan-postcheck-hardening FR-01/FR-02）。
 *
 * 锁住：
 * 1. 本地模式（无 specDir）缺必需文档 → failed_post_check（与平台同款）；
 * 2. 文档齐全 → 非 failed；
 * 3. scan 阶段 status=failed_post_check 时 checkTransition 拒绝进入 brainstorm（既有门控链路）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { runScanPostCheck } from '../src/scan-postcheck.js'
import { checkTransition } from '../src/stage-contract.js'
import { SCAN_REQUIRED_DOCS } from '../src/constants.js'

const docContent = (d) => `---\nauthor: t\ncreated_at: 2026-11-30 00:00:00\n---\n# ${d}\n`

test('本地缺文档 → failed_post_check', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'scan-local-'))
  try {
    const scanDir = join(cwd, '.sillyspec', 'docs', basename(cwd), 'scan')
    mkdirSync(scanDir, { recursive: true })
    // 只写 4 份核心文档，缺 INTEGRATIONS/TESTING/CONCERNS
    for (const doc of SCAN_REQUIRED_DOCS.slice(0, 4)) writeFileSync(join(scanDir, doc), docContent(doc))
    const r = runScanPostCheck({ cwd, specDir: null })
    assert.equal(r.status, 'failed_post_check', `本地缺 3 份应 failed，实际 ${r.status}`)
    assert.ok(r.checks.some(c => c.name === 'missing_docs'), '应有 missing_docs check')
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('本地文档齐全 → 非 failed', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'scan-local-ok-'))
  try {
    const scanDir = join(cwd, '.sillyspec', 'docs', basename(cwd), 'scan')
    mkdirSync(scanDir, { recursive: true })
    for (const doc of SCAN_REQUIRED_DOCS) writeFileSync(join(scanDir, doc), docContent(doc))
    const r = runScanPostCheck({ cwd, specDir: null })
    assert.notEqual(r.status, 'failed_post_check', `本地齐全不应 failed，实际 ${r.status}`)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('scan failed_post_check 时 checkTransition 拒绝 brainstorm', () => {
  const r = checkTransition('scan', 'brainstorm', { fromStageData: { status: 'failed_post_check' } })
  assert.equal(r.allowed, false, 'failed_post_check 后应拒绝转阶段')
  assert.match(String(r.reason), /failed_post_check/, `原因应含 failed_post_check，实际 ${r.reason}`)
})
