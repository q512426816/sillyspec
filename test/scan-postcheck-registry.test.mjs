/**
 * scan post-check 按 projects/*.yaml 注册表遍历（2026-11-30-scan-postcheck-hardening FR-03）。
 *
 * 锁住：
 * 1. 多项目：B 项目 scan 目录存在但缺文档 → partial_docs_missing FAILED（detail 含 B）；
 * 2. 注册项目无 scan 目录 → unscanned_projects WARNING，不阻断；
 * 3. 无注册回退 basename(cwd)（存量单项目口径）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { runScanPostCheck } from '../src/scan-postcheck.js'
import { SCAN_REQUIRED_DOCS } from '../src/constants.js'

const docContent = (d) => `---\nauthor: t\ncreated_at: 2026-11-30 00:00:00\n---\n# ${d}\n`
const writeDocs = (dir, docs) => {
  mkdirSync(dir, { recursive: true })
  for (const d of docs) writeFileSync(join(dir, d), docContent(d))
}
const register = (specDir, names) => {
  mkdirSync(join(specDir, 'projects'), { recursive: true })
  for (const n of names) writeFileSync(join(specDir, 'projects', `${n}.yaml`), `name: ${n}\npath: ${n}\nstatus: active\n`)
}

test('注册表遍历：B 项目缺文档 → failed 且 detail 含 B', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'scan-reg-src-'))
  const specDir = mkdtempSync(join(tmpdir(), 'scan-reg-spec-'))
  try {
    register(specDir, ['alpha', 'beta'])
    writeDocs(join(specDir, 'docs', 'alpha', 'scan'), SCAN_REQUIRED_DOCS)
    writeDocs(join(specDir, 'docs', 'beta', 'scan'), SCAN_REQUIRED_DOCS.slice(0, 5))
    const r = runScanPostCheck({ cwd, specDir })
    assert.equal(r.status, 'failed_post_check', `实际 ${r.status}`)
    const miss = r.checks.find(c => c.name === 'partial_docs_missing')
    assert.ok(miss, '应有 partial_docs_missing check')
    assert.match(miss.detail, /beta/, `detail 应含项目名 beta，实际 ${miss.detail}`)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
    rmSync(specDir, { recursive: true, force: true })
  }
})

test('注册项目无 scan 目录 → unscanned_projects warning 不 failed', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'scan-reg-src2-'))
  const specDir = mkdtempSync(join(tmpdir(), 'scan-reg-spec2-'))
  try {
    register(specDir, ['alpha', 'gamma'])
    writeDocs(join(specDir, 'docs', 'alpha', 'scan'), SCAN_REQUIRED_DOCS)
    const r = runScanPostCheck({ cwd, specDir })
    assert.notEqual(r.status, 'failed_post_check', `未扫描项目不应 failed，实际 ${r.status}`)
    const warn = r.checks.find(c => c.name === 'unscanned_projects')
    assert.ok(warn, '应有 unscanned_projects warning')
    assert.match(warn.detail, /gamma/, `detail 应含 gamma，实际 ${warn.detail}`)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
    rmSync(specDir, { recursive: true, force: true })
  }
})

test('无注册回退 basename(cwd)', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'scan-reg-src3-'))
  const specDir = mkdtempSync(join(tmpdir(), 'scan-reg-spec3-'))
  try {
    writeDocs(join(specDir, 'docs', basename(cwd), 'scan'), SCAN_REQUIRED_DOCS.slice(0, 4))
    const r = runScanPostCheck({ cwd, specDir })
    assert.equal(r.status, 'failed_post_check', `回退单项目口径缺 3 份应 failed，实际 ${r.status}`)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
    rmSync(specDir, { recursive: true, force: true })
  }
})
